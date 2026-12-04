# Seatly — Atomic Seat Reservation

**English** · [فارسی](README.fa.md)

A complete mini project built with **NestJS + TypeORM + SQLite** for seat booking:
sign up / log in, pick seats on a hall map, reserve them under your name, and cancel later.

This is not just CRUD. The core problem is making sure **two users never book the
same seat**, and a multi-seat reservation is never saved half-way.

| Seat map | My reservations | Admin panel |
|---|---|---|
| ![Seat map](docs/seat-map.jpeg) | ![My reservations](docs/my-reservations.jpeg) | ![Admin panel](docs/admin-panel.jpeg) |

---

## ✨ Features

- Email / password authentication with JWT and bcrypt-hashed passwords
- **Admin** role and an event-creation panel with automatic seat generation
- Jalali (Persian) start date/time picker with day / month / year dropdowns
- Live seat map per event (available / reserved)
- Reserve 1–6 seats per request, **atomic and all-or-nothing**
- No double booking, even under concurrent load
- `Idempotency-Key` support, so double clicks and retries are safe
- "My reservations" page and ownership-checked cancellation
- Past events are hidden from regular users; admins still see them
- Automatic demo data and accounts on first run
- Swagger at `/docs`
- Unit and e2e tests, including a 20-parallel-request concurrency test

## 🧱 Tech stack

| Layer | Choice |
|---|---|
| Framework | NestJS 11 |
| ORM | TypeORM 0.3 |
| Database | SQLite (`better-sqlite3`) — no service to install |
| Auth | JWT + bcryptjs |
| Validation | class-validator / class-transformer |
| API docs | Swagger |
| Tests | Jest + Supertest |
| Frontend | Plain HTML/CSS/JS (no build step) |

## 🚀 Getting started

Prerequisite: **Node.js 20 or newer**. No Postgres, Redis, or Docker required.

```bash
npm install
npm run start:dev
```

Then open <http://localhost:3000>.

- API docs: <http://localhost:3000/docs>
- Health check: <http://localhost:3000/health>

On first run, the database `data/seatly.db` is created and three events, their seats,
and the demo accounts are seeded automatically.

**Demo accounts**

| Role | Email | Password |
|---|---|---|
| User | `demo@seatly.dev` | `demo1234` |
| Admin | `admin@seatly.dev` | `admin1234` |

### Scripts

```bash
npm run start:dev   # dev server with watch
npm run build       # production build
npm run start:prod  # run the build
npm test            # unit tests
npm run test:e2e    # end-to-end tests
npm run typecheck   # TypeScript check
npm run db:reset    # delete the SQLite data so the next run seeds again
```

To start from scratch, run `npm run db:reset` (or delete `data/seatly.db`).

## 🔌 API

| Method | Path | Description |
|---|---|---|
| `POST` | `/auth/register` | Register and receive a token |
| `POST` | `/auth/login` | Log in and receive a token |
| `GET` | `/auth/me` | Current user |
| `GET` | `/events` | Upcoming events + capacity |
| `GET` | `/events/:id/seats` | Seat map and statuses |
| `POST` | `/reservations` | Reserve seats (Bearer required) |
| `GET` | `/reservations/me` | My reservations |
| `DELETE` | `/reservations/:id` | Cancel a reservation |
| `POST` | `/admin/events` | Create an event + generate seats (admin only) |
| `GET` | `/admin/events` | All events, including past ones (admin only) |

Example reservation:

```bash
curl -X POST http://localhost:3000/reservations \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: $(uuidgen)" \
  -d '{
    "eventId": "EVENT_ID",
    "seatIds": ["SEAT_ID_1", "SEAT_ID_2"],
    "attendeeName": "Sara Mohammadi"
  }'
```

If one of the seats is already taken (messages are localized in Persian):

```json
{
  "statusCode": 409,
  "message": "Some of the selected seats are no longer available.",
  "takenSeats": ["A3", "A4"]
}
```

## 🕒 Past events

Event status is derived from `startsAt`, so there is no cron job or status column and it
can never go stale.

- `GET /events` returns upcoming events only.
- `GET /events/:id/seats` returns `404` for a past event — it does not exist for users.
- Booking or cancelling after an event has started returns `409` (checked inside the transaction).
- `/admin/events` returns all events with a `UPCOMING` or `PAST` status.
- Past reservations stay in "My reservations" with a "past" badge and no cancel button.

## 🏗 Architecture

```mermaid
flowchart LR
  B[Browser: HTML + fetch] -->|REST + JWT| A[NestJS API]
  A --> Q[WriteQueue]
  Q --> T[(SQLite)]
  A --> S[SeedService]
  S --> T
```

### Atomic booking

A reservation is made in one transaction with a **single conditional UPDATE**:

```sql
BEGIN;

UPDATE seats
   SET status = 'RESERVED'
 WHERE id IN (:seatIds)
   AND event_id = :eventId
   AND status = 'AVAILABLE';

-- If affected rows != requested seat count:
ROLLBACK;  -- nothing is reserved (all-or-nothing)

INSERT INTO reservations (...) VALUES (...);
INSERT INTO reservation_seats (...) VALUES (...);

COMMIT;
```

So even if 20 requests hit the same seat at once, only one conditional `UPDATE` passes
and the rest receive `409`. This is asserted directly in the e2e suite.

### Why `WriteQueue`?

SQLite has a single writer and TypeORM keeps one connection to it. Write transactions go
through an in-process queue so that:

1. there is no `cannot start a transaction within a transaction` error;
2. the seat winner is deterministic and reproducible, not a timing accident.

The queue lives in `src/common/db/write-queue.ts` and has its own unit test.

### Idempotency

If the client retries a reservation with the same `Idempotency-Key`, the previous response
is replayed and no second reservation is created. Reusing the key with a different body
returns `409`. Implementation: `src/idempotency/`.

### Security

- Passwords are bcrypt-hashed; emails are unique.
- Reservation routes are protected by `JwtAuthGuard`.
- Cancellation is scoped with `WHERE user_id = ?`; another user cannot even tell that the
  reservation exists (`404`).
- `ValidationPipe` with `whitelist` and `forbidNonWhitelisted` rejects unexpected fields.
- Global rate limiting, with a stricter limit on `/auth/login`.

## 🗃 Data model

```text
users(id, name, email UNIQUE, password_hash, created_at)

events(id, title, venue, starts_at)

seats(id, event_id, row_index, row_label, col_index, col_label, status)
      UNIQUE(event_id, row_label, col_label)

reservations(id, user_id, event_id, attendee_name, status, created_at, cancelled_at)

reservation_seats(id, reservation_id, seat_id)   -- permanent history
      UNIQUE(reservation_id, seat_id)

idempotency_keys(id, user_id, key, request_hash, status_code, response_json)
      UNIQUE(user_id, key)
```

Seat status lives on the `seats` row itself so the conditional `UPDATE` stays atomic.
`reservation_seats` is independent of the current seat state, so cancelled reservations
keep their seat history.

## 🧪 Tests

```bash
npm test          # unit: write-queue behavior
npm run test:e2e  # 14 end-to-end scenarios
```

Key e2e scenarios:

- Booking without a token → `401`
- Replaying the same `Idempotency-Key` → the same reservation, no duplicate
- Booking a seat taken by another user → `409` with the seat labels
- Booking two seats when one is taken → neither is booked
- Cancelling → seats are freed and history is kept
- Cancelling another user's reservation → `404`
- Admin can create an event and the seats are generated correctly
- Regular user creating an event → `403`; anonymous → `401`
- Past events are absent from the user list but present in the admin panel
- Booking or cancelling a started event → `409`
- **20 concurrent requests for one seat → exactly one winner**

## ⚖️ Trade-offs and limitations

- **SQLite over Postgres:** zero setup, one-command run, and a good fit for a demo.
  At higher write volume it serializes writes; the migration path is to replace the
  `WriteQueue` with `SELECT ... FOR UPDATE SKIP LOCKED` in Postgres. Booking logic is
  concentrated in `ReservationsService` to keep that swap cheap.
- **Roles in the JWT:** `role` is signed into the token at login and `RolesGuard`
  protects `/admin/*`. A role change does not apply until the token expires.
- **Jalali calendar without a dependency:** date conversion uses the browser's built-in
  Persian calendar (`Intl.DateTimeFormat` with `ca-persian`), so leap years and month
  lengths always match `fa-IR` rendering and no calendar library is added.
- **Past events are derived from time:** deliberately no status column or cron, so the
  state is never stale. The only caveat is that it relies on the server clock.
- **No event editing/deletion yet:** the admin panel can create and list events only.
- **`synchronize: true`:** fine for the demo; production should use migrations.
- **Token in localStorage:** simple and understandable; production should use a refresh
  token in an `httpOnly` cookie.
- **No real payment or waiting room:** the project deliberately focuses on booking
  correctness and concurrency.

### Next steps

- Real payment gateway + a `PENDING_PAYMENT` state
- Event editing/deletion and venue management
- Refresh tokens and logout-all-devices
- Postgres migration and a k6 load test
- WebSocket updates for a live seat map

## 💼 Resume highlights

- "Seat booking API with **zero double-booking**; multi-seat reservations are atomic and
  all-or-nothing, verified by a 20-request concurrency test with exactly one winner."
- "Role-based admin panel (RBAC) for creating events with automatically generated seats;
  past events are hidden from users but visible to admins."
- "Idempotent reservation and cancellation endpoints that survive double clicks and client
  retries."
- "JWT authentication with hashed passwords and ownership checks on cancellation
  (IDOR-safe)."
- "One-command local setup with SQLite and zero external services; documented migration
  path to Postgres."

---

Built by [Armin Kosari](https://github.com/armin-kosary).
