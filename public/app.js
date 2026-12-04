(() => {
  const app = document.getElementById('app');
  const nav = document.getElementById('nav');
  const guestActions = document.getElementById('guest-actions');
  const userChip = document.getElementById('user-chip');
  const toastEl = document.getElementById('toast');

  const MAX_SEATS = 6;

  const state = {
    token: localStorage.getItem('seatly_token'),
    user: safeParse(localStorage.getItem('seatly_user')),
    selected: new Set(),
    idemKey: null,
    attendeeName: '',
    pendingHash: null,
    seatsData: null,
    adminStart: null,
  };

  const dateFormatter = new Intl.DateTimeFormat('fa-IR', {
    dateStyle: 'full',
    timeStyle: 'short',
  });
  const numberFormatter = new Intl.NumberFormat('fa-IR');

  /* ------------------------------ helpers ------------------------------ */

  function safeParse(value) {
    if (!value) return null;
    try {
      return JSON.parse(value);
    } catch {
      return null;
    }
  }

  function esc(value) {
    return String(value ?? '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#39;');
  }

  function toFa(value) {
    return numberFormatter.format(Number(value) || 0);
  }

  function formatDate(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    try {
      const parts = dateFormatter.formatToParts(date);
      const get = (type) =>
        parts.find((part) => part.type === type)?.value || '';
      return `${get('weekday')} ${get('day')} ${get('month')} ${get('year')} · ${toFaTimePart(date.getHours())}:${toFaTimePart(date.getMinutes())}`;
    } catch {
      return date.toISOString();
    }
  }

  function notify(message, type = 'info') {
    toastEl.textContent = message;
    toastEl.classList.toggle('error', type === 'error');
    toastEl.classList.add('show');
    window.clearTimeout(notify.timer);
    notify.timer = window.setTimeout(
      () => toastEl.classList.remove('show'),
      3800,
    );
  }

  function extractMessage(data) {
    if (!data) return null;
    if (typeof data.message === 'string') return data.message;
    if (Array.isArray(data.message)) return data.message.join(' ');
    return null;
  }

  async function api(path, options = {}) {
    const headers = { ...(options.headers || {}) };
    if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    if (state.token) {
      headers.Authorization = `Bearer ${state.token}`;
    }

    const response = await fetch(path, { ...options, headers });
    const text = await response.text();
    let data = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = null;
      }
    }

    if (!response.ok) {
      if (response.status === 401 && state.token) {
        clearSession();
        notify('نشست شما منقضی شد؛ دوباره وارد شوید.', 'error');
      }
      const error = new Error(
        extractMessage(data) || 'درخواست با خطا مواجه شد.',
      );
      error.status = response.status;
      error.data = data;
      throw error;
    }

    return data;
  }

  function setSession(payload) {
    state.token = payload.accessToken;
    state.user = payload.user;
    localStorage.setItem('seatly_token', state.token);
    localStorage.setItem('seatly_user', JSON.stringify(state.user));
    updateChrome();
  }

  function clearSession() {
    state.token = null;
    state.user = null;
    state.selected.clear();
    state.seatsData = null;
    state.idemKey = null;
    localStorage.removeItem('seatly_token');
    localStorage.removeItem('seatly_user');
    updateChrome();
  }

  function updateChrome() {
    const loggedIn = Boolean(state.token && state.user);
    const isAdmin = loggedIn && state.user.role === 'ADMIN';
    nav.hidden = !loggedIn;
    guestActions.hidden = loggedIn;
    userChip.textContent = state.user?.name || '';

    const adminLink = document.getElementById('admin-link');
    if (adminLink) adminLink.hidden = !isAdmin;

    const path = location.hash.replace(/^#/, '') || '/';
    document.querySelectorAll('[data-nav]').forEach((link) => {
      const key = link.dataset.nav;
      const active =
        key === 'my'
          ? path.startsWith('/my')
          : key === 'admin'
            ? path.startsWith('/admin')
            : path === '/' || path.startsWith('/events');
      link.classList.toggle('active', active);
    });
  }

  /* ------------------------------- views ------------------------------- */

  async function renderHome() {
    state.seatsData = null;
    app.innerHTML = `
      <section class="hero">
        <h1>صندلی‌ات را انتخاب کن، بقیه‌اش با ما</h1>
        <p>
          نقشهٔ سالن را ببین، چند صندلی را انتخاب کن و به نام خودت رزرو کن.
          رزروها اتمیک ثبت می‌شوند؛ حتی اگر چند نفر هم‌زمان یک صندلی را
          انتخاب کنند، فقط یک نفر برنده می‌شود.
        </p>
        <div class="hero-badges">
          <span>بدون رزرو تکراری</span>
          <span>لغو رزرو با یک کلیک</span>
          <span>حساب کاربری امن</span>
        </div>
      </section>

      <div class="section-head">
        <h2>رویدادهای پیش‌رو</h2>
        <span class="muted">یک رویداد را انتخاب کن</span>
      </div>
      <div class="events-grid" id="events-grid">
        <div class="skeleton"></div>
        <div class="skeleton"></div>
        <div class="skeleton"></div>
      </div>
    `;

    try {
      const events = await api('/events');
      const grid = document.getElementById('events-grid');
      if (!grid) return;

      if (!events.length) {
        const isAdmin = state.user?.role === 'ADMIN';
        grid.innerHTML = `
          <div class="empty-state">
            <strong>در حال حاضر رویدادی برای رزرو نیست</strong>
            ${
              isAdmin
                ? 'از پنل مدیریت یک رویداد جدید بساز.'
                : 'به‌زودی رویدادهای جدید اضافه می‌شوند.'
            }
            ${
              isAdmin
                ? '<div style="margin-top:16px"><a class="btn btn-primary" href="#/admin">پنل مدیریت</a></div>'
                : ''
            }
          </div>`;
        return;
      }

      grid.innerHTML = events.map(eventCard).join('');
    } catch (error) {
      const grid = document.getElementById('events-grid');
      if (grid) {
        grid.innerHTML = `<div class="empty-state"><strong>بارگذاری رویدادها ناموفق بود</strong>${esc(error.message)}</div>`;
      }
    }
  }

  function eventCard(event) {
    const total = Number(event.totalSeats) || 0;
    const reserved = Number(event.reservedSeats) || 0;
    const percent = total ? Math.round((reserved / total) * 100) : 0;

    return `
      <article class="event-card">
        <div class="event-top">
          <span class="badge">${esc(event.venue)}</span>
          <span class="event-date">${esc(formatDate(event.startsAt))}</span>
        </div>
        <h3>${esc(event.title)}</h3>
        <div class="capacity">
          <div class="bar"><span style="width:${percent}%"></span></div>
          <span class="muted">
            ${toFa(reserved)} از ${toFa(total)} صندلی رزرو شده
          </span>
        </div>
        <a class="btn btn-primary" href="#/events/${encodeURIComponent(event.id)}">
          انتخاب صندلی
        </a>
      </article>
    `;
  }

  async function renderSeats(eventId) {
    app.innerHTML = '<div class="loading">در حال بارگذاری نقشهٔ صندلی…</div>';

    try {
      const data = await api(`/events/${encodeURIComponent(eventId)}/seats`);
      state.seatsData = data;
      pruneSelection();

      const total = data.seats.length;
      const reserved = data.seats.filter(
        (seat) => seat.status !== 'AVAILABLE',
      ).length;

      app.innerHTML = `
        <div class="seat-layout">
          <section class="panel">
            <div class="panel-head">
              <div>
                <h2>${esc(data.event.title)}</h2>
                <span class="muted">
                  ${esc(data.event.venue)} · ${esc(formatDate(data.event.startsAt))}
                </span>
              </div>
              <span class="badge">
                ${toFa(total - reserved)} صندلی آزاد
              </span>
            </div>
            <div class="seat-map-wrap">
              <div class="stage">صـحـنـه</div>
              <div class="seat-map" id="seat-map">
                ${seatRowsHtml(data.seats)}
              </div>
              <div class="legend">
                <span><i></i> آزاد</span>
                <span><i class="selected"></i> انتخاب‌شده</span>
                <span><i class="taken"></i> رزروشده</span>
              </div>
            </div>
          </section>

          <aside class="panel summary">
            <h3>خلاصهٔ رزرو</h3>
            <div class="event-meta">${esc(data.event.venue)} · ${esc(formatDate(data.event.startsAt))}</div>

            <div class="chips" id="selected-chips"></div>

            <div class="field">
              <label for="attendee-name">نام روی رزرو</label>
              <input
                id="attendee-name"
                type="text"
                maxlength="50"
                autocomplete="name"
                placeholder="مثلاً سارا محمدی"
                value="${esc(state.attendeeName || state.user?.name || '')}"
              />
            </div>

            <button class="btn btn-primary" id="submit-reservation" type="button" data-action="submit" disabled>
              ثبت رزرو
            </button>
            <div class="hint">
              حداکثر ${toFa(MAX_SEATS)} صندلی در هر رزرو · لغو رزرو هر زمان ممکن است
            </div>
          </aside>
        </div>
      `;

      updateSelectionUI();
    } catch (error) {
      app.innerHTML = `
        <div class="empty-state">
          <strong>نقشهٔ صندلی در دسترس نیست</strong>
          ${esc(error.message)}
          <div style="margin-top:14px"><a class="btn btn-ghost" href="#/">بازگشت به رویدادها</a></div>
        </div>`;
    }
  }

  function seatRowsHtml(seats) {
    const rows = new Map();
    for (const seat of seats) {
      if (!rows.has(seat.row)) rows.set(seat.row, []);
      rows.get(seat.row).push(seat);
    }

    return [...rows.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([, rowSeats]) => {
        const sorted = [...rowSeats].sort((a, b) => a.col - b.col);
        const label = sorted[0]?.rowLabel ?? '';
        return `
          <div class="seat-row">
            <span class="row-label">${esc(label)}</span>
            <div class="seats">
              ${sorted
                .map((seat) => {
                  const taken = seat.status !== 'AVAILABLE';
                  return `
                    <button
                      type="button"
                      class="seat"
                      data-action="seat"
                      data-id="${esc(seat.id)}"
                      data-label="${esc(seat.rowLabel + seat.colLabel)}"
                      aria-pressed="false"
                      aria-label="ردیف ${esc(seat.rowLabel)} صندلی ${esc(seat.colLabel)}"
                      ${taken ? 'disabled' : ''}
                    >${esc(seat.colLabel)}</button>
                  `;
                })
                .join('')}
            </div>
          </div>`;
      })
      .join('');
  }

  function pruneSelection() {
    if (!state.seatsData) {
      state.selected.clear();
      return;
    }
    const available = new Set(
      state.seatsData.seats
        .filter((seat) => seat.status === 'AVAILABLE')
        .map((seat) => seat.id),
    );
    for (const id of [...state.selected]) {
      if (!available.has(id)) state.selected.delete(id);
    }
  }

  function selectedSeats() {
    if (!state.seatsData) return [];
    return state.seatsData.seats
      .filter((seat) => state.selected.has(seat.id))
      .sort((a, b) => a.row - b.row || a.col - b.col);
  }

  function updateSelectionUI() {
    document.querySelectorAll('.seat[data-id]').forEach((button) => {
      const isSelected = state.selected.has(button.dataset.id);
      button.classList.toggle('selected', isSelected);
      button.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
    });

    const chips = document.getElementById('selected-chips');
    if (chips) {
      const seats = selectedSeats();
      chips.innerHTML = seats.length
        ? seats
            .map(
              (seat) => `<span class="chip">${esc(seat.rowLabel + seat.colLabel)}</span>`,
            )
            .join('')
        : '<span class="chip empty">هنوز صندلی‌ای انتخاب نشده</span>';
    }

    const submit = document.getElementById('submit-reservation');
    if (submit) submit.disabled = state.selected.size === 0;
  }

  function toggleSeat(id) {
    const seat = state.seatsData?.seats.find((item) => item.id === id);
    if (!seat || seat.status !== 'AVAILABLE') return;

    if (state.selected.has(id)) {
      state.selected.delete(id);
    } else {
      if (state.selected.size >= MAX_SEATS) {
        notify(`حداکثر ${toFa(MAX_SEATS)} صندلی در هر رزرو مجاز است.`, 'error');
        return;
      }
      state.selected.add(id);
    }

    // A changed selection is a different request: never reuse its key.
    state.idemKey = null;
    updateSelectionUI();
  }

  async function submitReservation() {
    if (!state.seatsData) return;
    const input = document.getElementById('attendee-name');
    const attendeeName = (input?.value || '').trim();

    if (!state.token) {
      state.attendeeName = attendeeName;
      state.pendingHash = location.hash;
      location.hash = '#/auth?mode=login';
      notify('برای ثبت رزرو ابتدا وارد حساب شوید.');
      return;
    }

    if (state.selected.size === 0) {
      notify('حداقل یک صندلی انتخاب کنید.', 'error');
      return;
    }
    if (attendeeName.length < 2) {
      notify('نام روی رزرو را کامل وارد کنید.', 'error');
      return;
    }

    const button = document.getElementById('submit-reservation');
    if (button) {
      button.disabled = true;
      button.textContent = 'در حال ثبت…';
    }
    if (!state.idemKey) state.idemKey = crypto.randomUUID();

    try {
      await api('/reservations', {
        method: 'POST',
        headers: { 'Idempotency-Key': state.idemKey },
        body: JSON.stringify({
          eventId: state.seatsData.event.id,
          seatIds: [...state.selected],
          attendeeName,
        }),
      });

      state.selected.clear();
      state.idemKey = null;
      state.attendeeName = '';
      state.pendingHash = null;
      notify('رزرو با موفقیت ثبت شد.');
      location.hash = '#/my';
    } catch (error) {
      state.idemKey = null;
      const taken = error.data?.takenSeats;
      if (Array.isArray(taken) && taken.length > 0) {
        notify(`صندلی ${taken.join('، ')} دیگر آزاد نیست.`, 'error');
        const eventId = state.seatsData.event.id;
        state.selected.clear();
        await renderSeats(eventId);
      } else {
        notify(error.message, 'error');
        if (button) {
          button.disabled = false;
          button.textContent = 'ثبت رزرو';
        }
      }
    }
  }

  async function renderMy() {
    if (!state.token) {
      state.pendingHash = '#/my';
      location.hash = '#/auth?mode=login';
      return;
    }

    app.innerHTML = '<div class="loading">در حال خواندن رزروها…</div>';

    try {
      const reservations = await api('/reservations/me');

      if (!reservations.length) {
        app.innerHTML = `
          <div class="empty-state">
            <strong>هنوز رزروی نداری</strong>
            یک رویداد انتخاب کن و اولین صندلی‌ات را رزرو کن.
            <div style="margin-top:16px">
              <a class="btn btn-primary" href="#/">مشاهدهٔ رویدادها</a>
            </div>
          </div>`;
        return;
      }

      app.innerHTML = `
        <div class="section-head">
          <h2>رزروهای من</h2>
          <span class="muted">${toFa(reservations.length)} رزرو</span>
        </div>
        <div class="reservation-list">
          ${reservations.map(reservationCard).join('')}
        </div>
      `;
    } catch (error) {
      app.innerHTML = `<div class="empty-state"><strong>خواندن رزروها ناموفق بود</strong>${esc(error.message)}</div>`;
    }
  }

  function reservationCard(reservation) {
    const active = reservation.status === 'ACTIVE';
    const past = reservation.eventStatus === 'PAST';
    const canCancel = Boolean(reservation.canCancel);
    const seats = reservation.seats ?? [];
    const event = reservation.event;

    return `
      <article class="reservation-card">
        <div class="reservation-main">
          <div class="status-row">
            <span class="status ${active ? 'active' : 'cancelled'}">
              ${active ? 'فعال' : 'لغوشده'}
            </span>
            ${past ? '<span class="status past">برگزار شده</span>' : ''}
          </div>
          <h3>${esc(event?.title ?? 'رویداد حذف‌شده')}</h3>
          <div class="meta-row">
            <span>${esc(event?.venue ?? '')}</span>
            <span>${esc(event ? formatDate(event.startsAt) : '')}</span>
            <span>به نام: ${esc(reservation.attendeeName)}</span>
          </div>
          <div class="chips">
            ${seats
              .map(
                (seat) => `<span class="chip">${esc(seat.rowLabel + seat.colLabel)}</span>`,
              )
              .join('')}
          </div>
        </div>
        <div class="reservation-side">
          <div class="meta-row">
            <span>ثبت: ${esc(formatDate(reservation.createdAt))}</span>
          </div>
          ${
            canCancel
              ? `<button class="btn btn-danger" type="button" data-action="cancel" data-id="${esc(reservation.id)}">
                   لغو رزرو
                 </button>`
              : ''
          }
        </div>
      </article>
    `;
  }

  async function cancelReservation(id) {
    if (!window.confirm('این رزرو لغو شود؟ صندلی‌ها برای دیگران آزاد می‌شوند.')) {
      return;
    }
    try {
      await api(`/reservations/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      notify('رزرو لغو شد و صندلی‌ها آزاد شدند.');
      await renderMy();
    } catch (error) {
      notify(error.message, 'error');
    }
  }

  /* ------------------------------- admin ------------------------------- */

  const JALALI_MONTHS = [
    'فروردین',
    'اردیبهشت',
    'خرداد',
    'تیر',
    'مرداد',
    'شهریور',
    'مهر',
    'آبان',
    'آذر',
    'دی',
    'بهمن',
    'اسفند',
  ];
  const PLAIN_NUMBER = new Intl.NumberFormat('fa-IR', {
    useGrouping: false,
  });
  const PERSIAN_CALENDAR = new Intl.DateTimeFormat('en-US-u-ca-persian', {
    timeZone: 'UTC',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
  });

  function toFaPlain(value) {
    return PLAIN_NUMBER.format(Number(value) || 0);
  }

  function toFaTimePart(value) {
    return String(value)
      .padStart(2, '0')
      .replace(/\d/g, (digit) => '۰۱۲۳۴۵۶۷۸۹'[Number(digit)]);
  }

  // Conversion is delegated to the platform's Persian calendar, so leap
  // years and month lengths always match what Intl renders for fa-IR.
  function toJalali(gy, gm, gd) {
    const parts = PERSIAN_CALENDAR.formatToParts(
      new Date(Date.UTC(gy, gm - 1, gd, 12)),
    );
    const num = (type) =>
      Number(
        (parts.find((part) => part.type === type)?.value || '').replace(
          /[^\d]/g,
          '',
        ),
      );
    return { jy: num('year'), jm: num('month'), jd: num('day') };
  }

  function jalaliKey(jy, jm, jd) {
    return jy * 10000 + jm * 100 + jd;
  }

  function fromJalali(jy, jm, jd) {
    const target = jalaliKey(jy, jm, jd);
    let lo = Date.UTC(jy + 621, 2, 1);
    let hi = Date.UTC(jy + 622, 3, 1);

    while (lo < hi) {
      const mid = lo + Math.floor((hi - lo) / 2 / 86400000) * 86400000;
      if (mid === lo) break;
      const date = new Date(mid);
      const parts = toJalali(
        date.getUTCFullYear(),
        date.getUTCMonth() + 1,
        date.getUTCDate(),
      );
      if (jalaliKey(parts.jy, parts.jm, parts.jd) < target) {
        lo = mid + 86400000;
      } else {
        hi = mid;
      }
    }

    let date = new Date(lo);
    const parts = toJalali(
      date.getUTCFullYear(),
      date.getUTCMonth() + 1,
      date.getUTCDate(),
    );
    if (jalaliKey(parts.jy, parts.jm, parts.jd) < target) {
      date = new Date(lo + 86400000);
    }
    return date;
  }

  function jalaliMonthLength(jy, jm) {
    const next = jm === 12 ? { jy: jy + 1, jm: 1 } : { jy, jm: jm + 1 };
    const diff = fromJalali(next.jy, next.jm, 1) - fromJalali(jy, jm, 1);
    return Math.round(diff / 86400000);
  }

  function jalaliOf(date) {
    return toJalali(date.getFullYear(), date.getMonth() + 1, date.getDate());
  }

  function defaultAdminStart() {
    const date = new Date();
    date.setDate(date.getDate() + 7);
    date.setHours(19, 0, 0, 0);
    return date;
  }

  function formatEventDateTime(date) {
    const parts = new Intl.DateTimeFormat('fa-IR', {
      dateStyle: 'full',
    }).formatToParts(date);
    const get = (type) =>
      parts.find((part) => part.type === type)?.value || '';
    return `${get('weekday')} ${get('day')} ${get('month')} ${get('year')} · ${toFaTimePart(date.getHours())}:${toFaTimePart(date.getMinutes())}`;
  }

  function updateDateTrigger() {
    const label = document.getElementById('date-trigger-label');
    if (label && state.adminStart) {
      label.textContent = formatEventDateTime(state.adminStart);
    }
  }

  function renderDatePicker() {
    const picker = document.getElementById('date-picker');
    if (!picker || !state.adminStart) return;

    const selected = jalaliOf(state.adminStart);
    const today = jalaliOf(new Date());
    const currentYear = today.jy;

    const yearSelect = document.getElementById('picker-year');
    if (yearSelect) {
      const years = [];
      for (let year = currentYear; year <= currentYear + 10; year += 1) {
        years.push(year);
      }
      if (!years.includes(selected.jy)) {
        years.push(selected.jy);
        years.sort((a, b) => a - b);
      }
      yearSelect.innerHTML = years
        .map((year) => `<option value="${year}">${toFaPlain(year)}</option>`)
        .join('');
      yearSelect.value = String(selected.jy);
    }

    const monthSelect = document.getElementById('picker-month');
    if (monthSelect) {
      monthSelect.innerHTML = JALALI_MONTHS.map((name, index) => {
        const month = index + 1;
        const disabled =
          selected.jy === currentYear && month < today.jm ? ' disabled' : '';
        return `<option value="${month}"${disabled}>${name}</option>`;
      }).join('');
      monthSelect.value = String(selected.jm);
    }

    const daySelect = document.getElementById('picker-day');
    if (daySelect) {
      const length = jalaliMonthLength(selected.jy, selected.jm);
      const isCurrentMonth =
        selected.jy === today.jy && selected.jm === today.jm;
      daySelect.innerHTML = Array.from({ length }, (_, index) => index + 1)
        .map((day) => {
          const disabled =
            isCurrentMonth && day < today.jd ? ' disabled' : '';
          return `<option value="${day}"${disabled}>${toFaPlain(day)}</option>`;
        })
        .join('');
      daySelect.value = String(selected.jd);
    }

    const hourSelect = document.getElementById('picker-hour');
    const minuteSelect = document.getElementById('picker-minute');
    if (hourSelect) hourSelect.value = String(state.adminStart.getHours());
    if (minuteSelect) {
      minuteSelect.value = String(
        state.adminStart.getMinutes() -
          (state.adminStart.getMinutes() % 5),
      );
    }

    updateDateTrigger();
  }

  function updateAdminPreview() {
    const rows = Number(document.getElementById('admin-rows')?.value || 0);
    const cols = Number(document.getElementById('admin-cols')?.value || 0);
    const preview = document.getElementById('admin-preview');
    if (!preview) return;

    const total = rows * cols;
    const datePart = state.adminStart
      ? formatEventDateTime(state.adminStart)
      : '';
    preview.textContent = `${toFa(total)} صندلی${datePart ? ` · ${datePart}` : ''}`;
    if (total > 300) {
      preview.textContent += ' — بیش از حد مجاز (۳۰۰)';
    }
  }

  function updateAdminStartTime() {
    const hourSelect = document.getElementById('picker-hour');
    const minuteSelect = document.getElementById('picker-minute');
    if (!state.adminStart || !hourSelect || !minuteSelect) return;

    const next = new Date(state.adminStart);
    next.setHours(Number(hourSelect.value), Number(minuteSelect.value), 0, 0);
    state.adminStart = next;
    updateDateTrigger();
    updateAdminPreview();
  }

  function openDatePicker() {
    const picker = document.getElementById('date-picker');
    if (!picker || !state.adminStart) return;

    renderDatePicker();
    picker.hidden = false;

    const trigger = document.querySelector('.date-trigger');
    if (trigger) trigger.setAttribute('aria-expanded', 'true');
  }

  function closeDatePicker() {
    const picker = document.getElementById('date-picker');
    if (!picker) return;
    picker.hidden = true;

    const trigger = document.querySelector('.date-trigger');
    if (trigger) trigger.setAttribute('aria-expanded', 'false');
  }

  function toggleDatePicker() {
    const picker = document.getElementById('date-picker');
    if (!picker) return;
    if (picker.hidden) openDatePicker();
    else closeDatePicker();
  }

  function applyJalaliDate(jy, jm, jd) {
    if (!state.adminStart) return;
    const utc = fromJalali(jy, jm, jd);
    state.adminStart = new Date(
      utc.getUTCFullYear(),
      utc.getUTCMonth(),
      utc.getUTCDate(),
      state.adminStart.getHours(),
      state.adminStart.getMinutes(),
      0,
      0,
    );
    renderDatePicker();
    updateAdminPreview();
  }

  function onPickerDateChange() {
    const yearSelect = document.getElementById('picker-year');
    const monthSelect = document.getElementById('picker-month');
    const daySelect = document.getElementById('picker-day');
    if (!state.adminStart || !yearSelect || !monthSelect || !daySelect) {
      return;
    }

    let jy = Number(yearSelect.value);
    let jm = Number(monthSelect.value);
    let jd = Number(daySelect.value);

    const today = jalaliOf(new Date());
    const todayKey = jalaliKey(today.jy, today.jm, today.jd);
    const length = jalaliMonthLength(jy, jm);
    if (jd > length) {
      jd = length;
    }

    if (jalaliKey(jy, jm, jd) < todayKey) {
      if (jy === today.jy && jm === today.jm) {
        jd = today.jd;
      } else {
        jy = today.jy;
        jm = today.jm;
        jd = today.jd;
      }
    }

    applyJalaliDate(jy, jm, jd);
  }

  function selectToday() {
    const today = jalaliOf(new Date());
    applyJalaliDate(today.jy, today.jm, today.jd);

    // If today's retained time is already in the past, move to the next hour.
    if (state.adminStart.getTime() < Date.now() + 5 * 60 * 1000) {
      const soon = new Date(Date.now() + 60 * 60 * 1000);
      soon.setSeconds(0, 0);
      soon.setMinutes(Math.ceil(soon.getMinutes() / 5) * 5);
      state.adminStart = soon;
      renderDatePicker();
      updateAdminPreview();
    }
  }

  async function renderAdmin() {
    if (!state.token) {
      state.pendingHash = '#/admin';
      location.hash = '#/auth?mode=login';
      return;
    }

    if (state.user?.role !== 'ADMIN') {
      app.innerHTML = `
        <div class="empty-state">
          <strong>دسترسی ندارید</strong>
          این بخش فقط برای مدیر سیستم است.
          <div style="margin-top:16px">
            <a class="btn btn-ghost" href="#/">بازگشت به رویدادها</a>
          </div>
        </div>`;
      return;
    }

    if (!state.adminStart) {
      state.adminStart = defaultAdminStart();
    }
    const selected = jalaliOf(state.adminStart);
    state.calendar = { jy: selected.jy, jm: selected.jm };

    const hourOptions = Array.from(
      { length: 24 },
      (_, hour) => `<option value="${hour}">${toFa(hour)}</option>`,
    ).join('');
    const minuteOptions = Array.from(
      { length: 12 },
      (_, index) => index * 5,
    )
      .map(
        (minute) =>
          `<option value="${minute}">${toFaTimePart(minute)}</option>`,
      )
      .join('');

    app.innerHTML = `
      <div class="section-head">
        <h2>پنل مدیریت</h2>
        <span class="muted">ساخت رویداد و مشاهدهٔ وضعیت</span>
      </div>

      <section class="panel admin-panel">
        <h3>رویداد جدید</h3>
        <form id="admin-event-form" class="admin-form">
          <div class="admin-grid">
            <div class="field">
              <label for="admin-title">عنوان رویداد</label>
              <input id="admin-title" name="title" type="text" minlength="3" maxlength="100" required placeholder="مثلاً کنسرت گروه آوا" />
            </div>
            <div class="field">
              <label for="admin-venue">محل برگزاری</label>
              <input id="admin-venue" name="venue" type="text" minlength="2" maxlength="60" required placeholder="مثلاً سالن اصلی" />
            </div>
            <div class="field date-field" id="date-field">
              <label for="date-trigger">تاریخ و ساعت شروع</label>
              <button
                type="button"
                class="date-trigger"
                id="date-trigger"
                data-action="toggle-picker"
                aria-haspopup="dialog"
                aria-expanded="false"
              >
                <span class="date-trigger-icon">🗓️</span>
                <span id="date-trigger-label"></span>
                <span class="date-trigger-caret">⌄</span>
              </button>

              <div
                class="date-picker"
                id="date-picker"
                role="dialog"
                aria-label="انتخاب تاریخ و ساعت شروع"
                hidden
              >
                <div class="picker-selects">
                  <div class="picker-field">
                    <label for="picker-day">روز</label>
                    <select id="picker-day"></select>
                  </div>
                  <div class="picker-field">
                    <label for="picker-month">ماه</label>
                    <select id="picker-month"></select>
                  </div>
                  <div class="picker-field">
                    <label for="picker-year">سال</label>
                    <select id="picker-year"></select>
                  </div>
                </div>

                <div class="picker-time">
                  <span class="picker-time-label">ساعت</span>
                  <select id="picker-hour" aria-label="ساعت">
                    ${hourOptions}
                  </select>
                  <span class="time-sep">:</span>
                  <select id="picker-minute" aria-label="دقیقه">
                    ${minuteOptions}
                  </select>
                </div>

                <div class="picker-actions">
                  <button
                    type="button"
                    class="btn btn-ghost"
                    data-action="picker-today"
                  >امروز</button>
                  <button
                    type="button"
                    class="btn btn-primary"
                    data-action="picker-done"
                  >تأیید</button>
                </div>
              </div>
            </div>
            <div class="field">
              <label for="admin-rows">تعداد ردیف</label>
              <input id="admin-rows" name="rows" type="number" min="1" max="20" value="6" required />
            </div>
            <div class="field">
              <label for="admin-cols">صندلی در هر ردیف</label>
              <input id="admin-cols" name="cols" type="number" min="1" max="30" value="10" required />
            </div>
          </div>
          <div class="admin-preview" id="admin-preview"></div>
          <button class="btn btn-primary" type="submit" id="admin-submit">
            ساخت رویداد
          </button>
        </form>
      </section>

      <div class="section-head" style="margin-top:28px">
        <h2>رویدادها</h2>
        <span class="muted" id="admin-count"></span>
      </div>
      <div id="admin-events">
        <div class="loading">در حال خواندن رویدادها…</div>
      </div>
    `;

    renderDatePicker();
    updateAdminPreview();

    try {
      const events = await api('/admin/events');
      renderAdminEvents(events);
    } catch (error) {
      const container = document.getElementById('admin-events');
      if (container) {
        container.innerHTML = `<div class="empty-state"><strong>خواندن رویدادها ناموفق بود</strong>${esc(error.message)}</div>`;
      }
    }
  }

  function renderAdminEvents(events) {
    const container = document.getElementById('admin-events');
    if (!container) return;

    const count = document.getElementById('admin-count');
    if (count) count.textContent = `${toFa(events.length)} رویداد`;

    const upcoming = events.filter((event) => event.status === 'UPCOMING');
    const past = events
      .filter((event) => event.status === 'PAST')
      .slice()
      .reverse();

    container.innerHTML = `
      ${adminEventSection('پیش رو', upcoming, true)}
      ${adminEventSection('گذشته', past, false)}
    `;
  }

  function adminEventSection(title, events, linkable) {
    if (!events.length) return '';

    return `
      <div class="admin-section">
        <h3 class="admin-section-title">
          ${esc(title)} <span class="muted">(${toFa(events.length)})</span>
        </h3>
        <div class="reservation-list">
          ${events.map((event) => adminEventCard(event, linkable)).join('')}
        </div>
      </div>`;
  }

  function adminEventCard(event, linkable) {
    const reserved = Number(event.reservedSeats) || 0;
    const total = Number(event.totalSeats) || 0;
    const upcoming = event.status === 'UPCOMING';

    return `
      <article class="reservation-card">
        <div class="reservation-main">
          <div class="status-row">
            <span class="status ${upcoming ? 'active' : 'past'}">
              ${upcoming ? 'پیش رو' : 'برگزار شده'}
            </span>
          </div>
          <h3>${esc(event.title)}</h3>
          <div class="meta-row">
            <span>${esc(event.venue)}</span>
            <span>${esc(formatDate(event.startsAt))}</span>
            <span>${toFa(reserved)} از ${toFa(total)} صندلی رزرو شده</span>
          </div>
        </div>
        <div class="reservation-side">
          ${
            linkable
              ? `<a class="btn btn-ghost" href="#/events/${encodeURIComponent(event.id)}">مشاهدهٔ نقشه</a>`
              : ''
          }
        </div>
      </article>`;
  }

  async function submitAdminEvent(form) {
    const data = new FormData(form);
    const startsAt = state.adminStart;

    if (!startsAt || Number.isNaN(startsAt.getTime())) {
      notify('تاریخ و ساعت شروع را انتخاب کنید.', 'error');
      return;
    }
    if (startsAt.getTime() < Date.now() + 5 * 60 * 1000) {
      notify('زمان شروع باید حداقل ۵ دقیقه بعد از الان باشد.', 'error');
      return;
    }

    const rows = Number(data.get('rows'));
    const cols = Number(data.get('cols'));
    if (rows * cols > 300) {
      notify('حداکثر ۳۰۰ صندلی در هر رویداد مجاز است.', 'error');
      return;
    }

    const payload = {
      title: String(data.get('title') || '').trim(),
      venue: String(data.get('venue') || '').trim(),
      startsAt: startsAt.toISOString(),
      rows,
      cols,
    };

    const button = document.getElementById('admin-submit');
    if (button) {
      button.disabled = true;
      button.textContent = 'در حال ساخت…';
    }

    try {
      const created = await api('/admin/events', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      state.adminStart = null;
      notify('رویداد ساخته شد.');
      location.hash = `#/events/${created.id}`;
    } catch (error) {
      notify(error.message, 'error');
      if (button) {
        button.disabled = false;
        button.textContent = 'ساخت رویداد';
      }
    }
  }

  function renderAuth(mode) {
    const isRegister = mode === 'register';

    app.innerHTML = `
      <section class="auth-wrap">
        <div class="auth-card">
          <div class="auth-tabs">
            <a href="#/auth?mode=login" class="${isRegister ? '' : 'active'}">ورود</a>
            <a href="#/auth?mode=register" class="${isRegister ? 'active' : ''}">ثبت‌نام</a>
          </div>

          <h2>${isRegister ? 'ساخت حساب جدید' : 'خوش برگشتی'}</h2>
          <p>${isRegister ? 'برای رزرو صندلی یک حساب بساز.' : 'وارد شو تا رزروهایت را ببینی.'}</p>

          <p class="form-error" id="auth-error"></p>

          <form id="auth-form" data-mode="${isRegister ? 'register' : 'login'}">
            ${
              isRegister
                ? `<div class="field">
                     <label for="name">نام و نام خانوادگی</label>
                     <input id="name" name="name" type="text" maxlength="50" autocomplete="name" required />
                   </div>`
                : ''
            }
            <div class="field">
              <label for="email">ایمیل</label>
              <input id="email" name="email" type="email" autocomplete="email" required />
            </div>
            <div class="field">
              <label for="password">رمز عبور</label>
              <input id="password" name="password" type="password" minlength="8" autocomplete="current-password" required />
            </div>

            <button class="btn btn-primary" type="submit" id="auth-submit">
              ${isRegister ? 'ثبت‌نام و ورود' : 'ورود'}
            </button>
          </form>

          <div class="demo-note">
            <div>
              دمو: <code>demo@seatly.dev</code> / <code>demo1234</code><br />
              ادمین: <code>admin@seatly.dev</code> / <code>admin1234</code>
            </div>
            <div class="demo-actions">
              <button class="link-btn" type="button" data-action="fill-demo">دمو</button>
              <button class="link-btn" type="button" data-action="fill-admin">ادمین</button>
            </div>
          </div>
        </div>
      </section>
    `;
  }

  async function submitAuth(form) {
    const mode = form.dataset.mode;
    const errorBox = document.getElementById('auth-error');
    const button = document.getElementById('auth-submit');
    const formData = new FormData(form);

    const payload = {
      email: String(formData.get('email') || '').trim(),
      password: String(formData.get('password') || ''),
    };
    if (mode === 'register') {
      payload.name = String(formData.get('name') || '').trim();
    }

    errorBox.classList.remove('show');
    button.disabled = true;
    button.textContent = 'لطفاً صبر کنید…';

    try {
      const path = mode === 'register' ? '/auth/register' : '/auth/login';
      const data = await api(path, {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      setSession(data);
      notify(
        mode === 'register' ? 'حساب ساخته شد. خوش آمدی!' : 'خوش برگشتی!',
      );

      const target = state.pendingHash || '#/';
      state.pendingHash = null;
      if (location.hash === target) {
        render();
      } else {
        location.hash = target;
      }
    } catch (error) {
      errorBox.textContent = error.message;
      errorBox.classList.add('show');
      button.disabled = false;
      button.textContent = mode === 'register' ? 'ثبت‌نام و ورود' : 'ورود';
    }
  }

  /* ------------------------------ routing ------------------------------ */

  function render() {
    updateChrome();

    const raw = location.hash.replace(/^#/, '') || '/';
    const [pathPart, queryPart] = raw.split('?');
    const query = new URLSearchParams(queryPart || '');
    const parts = pathPart.split('/').filter(Boolean);

    if (parts.length === 0) {
      renderHome();
      return;
    }
    if (parts[0] === 'auth') {
      renderAuth(query.get('mode') === 'register' ? 'register' : 'login');
      return;
    }
    if (parts[0] === 'events' && parts[1]) {
      renderSeats(decodeURIComponent(parts[1]));
      return;
    }
    if (parts[0] === 'my') {
      renderMy();
      return;
    }
    if (parts[0] === 'admin') {
      renderAdmin();
      return;
    }

    renderHome();
  }

  /* ------------------------------ events ------------------------------- */

  app.addEventListener('click', (event) => {
    const target = event.target.closest('[data-action]');
    if (!target) return;

    const action = target.dataset.action;
    if (action === 'seat') {
      toggleSeat(target.dataset.id);
    } else if (action === 'submit') {
      submitReservation();
    } else if (action === 'cancel') {
      cancelReservation(target.dataset.id);
    } else if (action === 'fill-demo') {
      const email = document.getElementById('email');
      const password = document.getElementById('password');
      if (email) email.value = 'demo@seatly.dev';
      if (password) password.value = 'demo1234';
    } else if (action === 'fill-admin') {
      const email = document.getElementById('email');
      const password = document.getElementById('password');
      if (email) email.value = 'admin@seatly.dev';
      if (password) password.value = 'admin1234';
    } else if (action === 'toggle-picker') {
      toggleDatePicker();
    } else if (action === 'picker-today') {
      selectToday();
    } else if (action === 'picker-done') {
      closeDatePicker();
    }
  });

  app.addEventListener('input', (event) => {
    if (event.target.id === 'attendee-name') {
      state.attendeeName = event.target.value;
    }
    if (event.target.closest('#admin-event-form')) {
      updateAdminPreview();
    }
  });

  app.addEventListener('change', (event) => {
    if (
      event.target.id === 'picker-hour' ||
      event.target.id === 'picker-minute'
    ) {
      updateAdminStartTime();
    } else if (
      event.target.id === 'picker-year' ||
      event.target.id === 'picker-month' ||
      event.target.id === 'picker-day'
    ) {
      onPickerDateChange();
    }
  });

  app.addEventListener('submit', (event) => {
    if (event.target.id === 'auth-form') {
      event.preventDefault();
      submitAuth(event.target);
    }
    if (event.target.id === 'admin-event-form') {
      event.preventDefault();
      submitAdminEvent(event.target);
    }
  });

  document.getElementById('logout-btn').addEventListener('click', () => {
    clearSession();
    notify('از حساب خارج شدید.');
    if (location.hash === '#/' || location.hash === '') {
      render();
    } else {
      location.hash = '#/';
    }
  });

  window.addEventListener('hashchange', render);

  document.addEventListener('click', (event) => {
    const picker = document.getElementById('date-picker');
    if (!picker || picker.hidden) return;
    if (event.target.closest('.date-field')) return;
    closeDatePicker();
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeDatePicker();
  });

  if (!location.hash) {
    history.replaceState(null, '', '#/');
  }
  render();
})();
