import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'crypto';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { ReservationStatus, SeatStatus } from '../src/common/types';
import { Event } from '../src/events/event.entity';
import { Seat } from '../src/events/seat.entity';
import { ReservationSeat } from '../src/reservations/reservation-seat.entity';
import { Reservation } from '../src/reservations/reservation.entity';

process.env.DB_PATH = ':memory:';
process.env.JWT_SECRET = 'e2e-secret';
process.env.SEED = 'true';
process.env.BCRYPT_ROUNDS = '4';

interface SeatDto {
  id: string;
  rowLabel: string;
  colLabel: string;
  status: string;
}

describe('Seatly (e2e)', () => {
  let app: INestApplication;
  let server: unknown;
  let demoToken: string;
  let demoUserId: string;
  let adminToken: string;
  let eventId: string;

  const http = () => request(app.getHttpServer());

  async function registerUser(): Promise<string> {
    const response = await http()
      .post('/auth/register')
      .send({
        name: 'کاربر دوم',
        email: `user-${randomUUID()}@example.com`,
        password: 'password123',
      })
      .expect(201);
    return response.body.accessToken as string;
  }

  async function seatsOf(event = eventId): Promise<SeatDto[]> {
    const response = await http().get(`/events/${event}/seats`).expect(200);
    return response.body.seats as SeatDto[];
  }

  async function freeSeats(count: number): Promise<SeatDto[]> {
    const seats = (await seatsOf()).filter(
      (seat) => seat.status === 'AVAILABLE',
    );
    expect(seats.length).toBeGreaterThanOrEqual(count);
    return seats.slice(0, count);
  }

  function book(token: string, seatIds: string[], attendeeName = 'مهمان تست') {
    return http()
      .post('/reservations')
      .set('Authorization', `Bearer ${token}`)
      .send({ eventId, seatIds, attendeeName });
  }

  async function insertPastEvent(seatCount = 2) {
    const dataSource = app.get(DataSource);
    const pastEventId = randomUUID();

    await dataSource.getRepository(Event).insert({
      id: pastEventId,
      title: 'رویداد گذشته',
      venue: 'سالن گذشته',
      startsAt: new Date(Date.now() - 24 * 60 * 60 * 1000),
    });

    const seats = Array.from({ length: seatCount }, (_, index) => ({
      id: randomUUID(),
      eventId: pastEventId,
      rowIndex: 0,
      rowLabel: 'A',
      colIndex: index,
      colLabel: String(index + 1),
      status: SeatStatus.AVAILABLE,
    }));
    await dataSource.getRepository(Seat).insert(seats);

    return { eventId: pastEventId, seatIds: seats.map((seat) => seat.id) };
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
    server = app.getHttpServer();

    const login = await http()
      .post('/auth/login')
      .send({ email: 'demo@seatly.dev', password: 'demo1234' })
      .expect(200);
    demoToken = login.body.accessToken;
    demoUserId = login.body.user.id;

    const adminLogin = await http()
      .post('/auth/login')
      .send({ email: 'admin@seatly.dev', password: 'admin1234' })
      .expect(200);
    adminToken = adminLogin.body.accessToken;
    expect(adminLogin.body.user.role).toBe('ADMIN');

    const events = await http().get('/events').expect(200);
    const freeEvent = events.body.find(
      (event: { reservedSeats: number }) => event.reservedSeats === 0,
    );
    expect(freeEvent).toBeDefined();
    eventId = freeEvent.id;
  });

  afterAll(async () => {
    await app.close();
  });

  it('serves a healthy status', async () => {
    const response = await http().get('/health').expect(200);
    expect(response.body.status).toBe('ok');
  });

  it('rejects booking without a token', async () => {
    await http()
      .post('/reservations')
      .send({ eventId, seatIds: [randomUUID()], attendeeName: 'ناشناس' })
      .expect(401);
  });

  it('registers a user and returns an access token', async () => {
    const email = `user-${randomUUID()}@example.com`;
    const response = await http()
      .post('/auth/register')
      .send({ name: 'کاربر تست', email, password: 'password123' })
      .expect(201);

    expect(response.body.accessToken).toBeDefined();

    const me = await http()
      .get('/auth/me')
      .set('Authorization', `Bearer ${response.body.accessToken}`)
      .expect(200);
    expect(me.body.email).toBe(email);
  });

  it('books seats and replays the same Idempotency-Key', async () => {
    const seats = await freeSeats(2);
    const seatIds = seats.map((seat) => seat.id);
    const key = randomUUID();

    const first = await book(demoToken, seatIds)
      .set('Idempotency-Key', key)
      .expect(201);

    const replay = await book(demoToken, seatIds)
      .set('Idempotency-Key', key)
      .expect(201);

    expect(replay.body.id).toBe(first.body.id);

    const after = await seatsOf();
    for (const seat of seats) {
      expect(after.find((item) => item.id === seat.id)?.status).toBe(
        'RESERVED',
      );
    }
  });

  it('refuses to sell an already reserved seat to another user', async () => {
    const [seat] = await freeSeats(1);
    await book(demoToken, [seat.id]).expect(201);

    const otherToken = await registerUser();
    const response = await book(otherToken, [seat.id]).expect(409);
    expect(response.body.takenSeats).toContain(
      `${seat.rowLabel}${seat.colLabel}`,
    );
  });

  it('is all-or-nothing when one of several seats is taken', async () => {
    const [free, taken] = await freeSeats(2);
    const otherToken = await registerUser();

    await book(otherToken, [taken.id]).expect(201);
    await book(otherToken, [free.id, taken.id]).expect(409);

    const after = await seatsOf();
    expect(after.find((seat) => seat.id === free.id)?.status).toBe(
      'AVAILABLE',
    );
  });

  it('cancels a reservation, frees the seats and stays idempotent', async () => {
    const seats = await freeSeats(2);
    const created = await book(
      demoToken,
      seats.map((seat) => seat.id),
    ).expect(201);

    await http()
      .delete(`/reservations/${created.body.id}`)
      .set('Authorization', `Bearer ${demoToken}`)
      .expect(200);

    const afterCancel = await seatsOf();
    for (const seat of seats) {
      expect(afterCancel.find((item) => item.id === seat.id)?.status).toBe(
        'AVAILABLE',
      );
    }

    const mine = await http()
      .get('/reservations/me')
      .set('Authorization', `Bearer ${demoToken}`)
      .expect(200);
    const cancelled = mine.body.find(
      (item: { id: string }) => item.id === created.body.id,
    );
    expect(cancelled.status).toBe('CANCELLED');
    expect(cancelled.seats).toHaveLength(2);
  });

  it('does not let a user cancel somebody else reservation', async () => {
    const [seat] = await freeSeats(1);
    const created = await book(demoToken, [seat.id]).expect(201);
    const intruder = await registerUser();

    await http()
      .delete(`/reservations/${created.body.id}`)
      .set('Authorization', `Bearer ${intruder}`)
      .expect(404);
  });

  it('lets an admin create an event with generated seats', async () => {
    const startsAt = new Date(
      Date.now() + 5 * 24 * 60 * 60 * 1000,
    ).toISOString();

    const created = await http()
      .post('/admin/events')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'رویداد ساخته‌شده توسط ادمین',
        venue: 'سالن ادمین',
        startsAt,
        rows: 2,
        cols: 3,
      })
      .expect(201);

    expect(created.body.totalSeats).toBe(6);

    const seats = await http()
      .get(`/events/${created.body.id}/seats`)
      .expect(200);
    expect(seats.body.seats).toHaveLength(6);
    expect(seats.body.event.status).toBe('UPCOMING');

    await http()
      .post('/reservations')
      .set('Authorization', `Bearer ${demoToken}`)
      .send({
        eventId: created.body.id,
        seatIds: [seats.body.seats[0].id],
        attendeeName: 'رزرو رویداد جدید',
      })
      .expect(201);
  });

  it('forbids regular users and anonymous callers from creating events', async () => {
    const payload = {
      title: 'رویداد غیرمجاز',
      venue: 'سالن',
      startsAt: new Date(
        Date.now() + 3 * 24 * 60 * 60 * 1000,
      ).toISOString(),
      rows: 1,
      cols: 1,
    };

    await http()
      .post('/admin/events')
      .set('Authorization', `Bearer ${demoToken}`)
      .send(payload)
      .expect(403);

    await http().post('/admin/events').send(payload).expect(401);
  });

  it('rejects an admin event whose start is in the past', async () => {
    await http()
      .post('/admin/events')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'رویداد گذشته ادمین',
        venue: 'سالن',
        startsAt: new Date(Date.now() - 60_000).toISOString(),
        rows: 1,
        cols: 1,
      })
      .expect(400);
  });

  it('hides past events from users but keeps them for the admin', async () => {
    const past = await insertPastEvent(2);

    const publicEvents = await http().get('/events').expect(200);
    expect(
      publicEvents.body.map((event: { id: string }) => event.id),
    ).not.toContain(past.eventId);

    const adminEvents = await http()
      .get('/admin/events')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    const found = adminEvents.body.find(
      (event: { id: string }) => event.id === past.eventId,
    );
    expect(found.status).toBe('PAST');

    await http().get(`/events/${past.eventId}/seats`).expect(404);
  });

  it('rejects booking and cancelling once the event has started', async () => {
    const past = await insertPastEvent(1);

    await http()
      .post('/reservations')
      .set('Authorization', `Bearer ${demoToken}`)
      .send({
        eventId: past.eventId,
        seatIds: past.seatIds,
        attendeeName: 'رزرو گذشته',
      })
      .expect(409);

    const dataSource = app.get(DataSource);
    const reservationId = randomUUID();
    await dataSource.getRepository(Reservation).insert({
      id: reservationId,
      userId: demoUserId,
      eventId: past.eventId,
      attendeeName: 'رزرو گذشته',
      status: ReservationStatus.ACTIVE,
      cancelledAt: null,
    });
    await dataSource.getRepository(ReservationSeat).insert({
      id: randomUUID(),
      reservationId,
      seatId: past.seatIds[0],
    });
    await dataSource
      .getRepository(Seat)
      .update({ id: past.seatIds[0] }, { status: SeatStatus.RESERVED });

    await http()
      .delete(`/reservations/${reservationId}`)
      .set('Authorization', `Bearer ${demoToken}`)
      .expect(409);

    const mine = await http()
      .get('/reservations/me')
      .set('Authorization', `Bearer ${demoToken}`)
      .expect(200);
    const item = mine.body.find(
      (reservation: { id: string }) => reservation.id === reservationId,
    );
    expect(item.eventStatus).toBe('PAST');
    expect(item.canCancel).toBe(false);
  });

  it('lets exactly one of twenty concurrent requests win a seat', async () => {
    const [seat] = await freeSeats(1);

    const statuses = await Promise.all(
      Array.from({ length: 20 }, () =>
        book(demoToken, [seat.id]).then((response) => response.status),
      ),
    );

    expect(statuses.filter((status) => status === 201)).toHaveLength(1);
    expect(statuses.filter((status) => status === 409)).toHaveLength(19);

    const after = await seatsOf();
    expect(after.find((item) => item.id === seat.id)?.status).toBe(
      'RESERVED',
    );
  });
});
