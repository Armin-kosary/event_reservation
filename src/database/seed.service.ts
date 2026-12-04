import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { hash } from 'bcryptjs';
import { randomUUID } from 'crypto';
import { DataSource, In } from 'typeorm';
import {
  ReservationStatus,
  SeatStatus,
  UserRole,
} from '../common/types';
import { Event } from '../events/event.entity';
import { Seat } from '../events/seat.entity';
import { ReservationSeat } from '../reservations/reservation-seat.entity';
import { Reservation } from '../reservations/reservation.entity';
import { User } from '../users/user.entity';

const ROW_LABELS = ['A', 'B', 'C', 'D', 'E', 'F'];
const SEATS_PER_ROW = 10;

const EVENT_SEEDS = [
  { title: 'کنسرت شب موسیقی', venue: 'سالن اصلی', daysFromNow: 7 },
  { title: 'نمایش کمدی «شب طولانی»', venue: 'سالن ۲', daysFromNow: 10 },
  { title: 'اکران ویژه فیلم برگزیده', venue: 'سالن ۳', daysFromNow: 14 },
];

const DEMO_ACCOUNT = {
  email: 'demo@seatly.dev',
  password: 'demo1234',
  name: 'کاربر دمو',
  role: UserRole.USER,
};

const ADMIN_ACCOUNT = {
  email: 'admin@seatly.dev',
  password: 'admin1234',
  name: 'مدیر سیستم',
  role: UserRole.ADMIN,
};

@Injectable()
export class SeedService implements OnApplicationBootstrap {
  private readonly logger = new Logger(SeedService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly config: ConfigService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    if (String(this.config.get('SEED', 'true')) === 'false') {
      return;
    }

    // Accounts are ensured on every boot so an existing database created
    // before roles existed still gets an admin.
    const demo = await this.ensureUser(DEMO_ACCOUNT);
    await this.ensureUser(ADMIN_ACCOUNT);

    const eventCount = await this.dataSource.getRepository(Event).count();
    if (eventCount > 0) {
      return;
    }

    await this.seedEvents(demo);
    this.logger.log(
      'Demo data seeded. user: demo@seatly.dev/demo1234 · admin: admin@seatly.dev/admin1234',
    );
  }

  private async ensureUser(account: {
    email: string;
    password: string;
    name: string;
    role: UserRole;
  }): Promise<User> {
    const repository = this.dataSource.getRepository(User);
    const existing = await repository.findOne({
      where: { email: account.email },
    });

    if (existing) {
      if (existing.role !== account.role) {
        existing.role = account.role;
        await repository.save(existing);
      }
      return existing;
    }

    const user = repository.create({
      id: randomUUID(),
      name: account.name,
      email: account.email,
      passwordHash: await hash(account.password, this.bcryptRounds()),
      role: account.role,
    });
    await repository.save(user);
    return user;
  }

  private bcryptRounds(): number {
    const rounds = Number(this.config.get('BCRYPT_ROUNDS', 10));
    return Number.isFinite(rounds) && rounds >= 4 ? rounds : 10;
  }

  private async seedEvents(demo: User): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const eventRepository = manager.getRepository(Event);
      const seatRepository = manager.getRepository(Seat);
      const reservationRepository = manager.getRepository(Reservation);
      const reservationSeatRepository =
        manager.getRepository(ReservationSeat);

      const now = new Date();
      let firstEventId: string | null = null;

      for (const seed of EVENT_SEEDS) {
        const eventId = randomUUID();
        firstEventId ??= eventId;

        const startsAt = new Date(now);
        startsAt.setDate(startsAt.getDate() + seed.daysFromNow);
        startsAt.setHours(19, 0, 0, 0);

        await eventRepository.save(
          eventRepository.create({
            id: eventId,
            title: seed.title,
            venue: seed.venue,
            startsAt,
          }),
        );

        const seats: Seat[] = [];
        for (let row = 0; row < ROW_LABELS.length; row += 1) {
          for (let col = 0; col < SEATS_PER_ROW; col += 1) {
            seats.push(
              seatRepository.create({
                id: randomUUID(),
                eventId,
                rowIndex: row,
                rowLabel: ROW_LABELS[row],
                colIndex: col,
                colLabel: String(col + 1),
                status: SeatStatus.AVAILABLE,
              }),
            );
          }
        }
        await seatRepository.insert(seats);
      }

      // One reservation for the demo account so "my reservations" is not empty.
      if (firstEventId) {
        const reservationId = randomUUID();
        await reservationRepository.save(
          reservationRepository.create({
            id: reservationId,
            userId: demo.id,
            eventId: firstEventId,
            attendeeName: demo.name,
            status: ReservationStatus.ACTIVE,
            cancelledAt: null,
          }),
        );

        const demoSeats = await seatRepository.find({
          where: { eventId: firstEventId, rowLabel: 'A' },
          order: { colIndex: 'ASC' },
          take: 2,
        });

        if (demoSeats.length > 0) {
          await seatRepository.update(
            { id: In(demoSeats.map((seat) => seat.id)) },
            { status: SeatStatus.RESERVED },
          );
          await reservationSeatRepository.insert(
            demoSeats.map((seat) => ({
              id: randomUUID(),
              reservationId,
              seatId: seat.id,
            })),
          );
        }
      }
    });
  }
}
