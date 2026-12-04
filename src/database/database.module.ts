import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { mkdirSync } from 'fs';
import { dirname, resolve } from 'path';
import { Event } from '../events/event.entity';
import { Seat } from '../events/seat.entity';
import { IdempotencyKey } from '../idempotency/idempotency-key.entity';
import { ReservationSeat } from '../reservations/reservation-seat.entity';
import { Reservation } from '../reservations/reservation.entity';
import { User } from '../users/user.entity';
import { SeedService } from './seed.service';

@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const database = config.get<string>('DB_PATH', './data/seatly.db');
        if (database !== ':memory:') {
          mkdirSync(dirname(resolve(database)), { recursive: true });
        }

        return {
          type: 'better-sqlite3' as const,
          database,
          entities: [
            User,
            Event,
            Seat,
            Reservation,
            ReservationSeat,
            IdempotencyKey,
          ],
          // SQLite keeps the demo a single-file, zero-setup project.
          // A production deployment would switch to migrations.
          synchronize: true,
          logging: false,
        };
      },
    }),
  ],
  providers: [SeedService],
})
export class DatabaseModule {}
