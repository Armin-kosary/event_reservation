import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { WriteQueue } from '../common/db/write-queue';
import { Event } from '../events/event.entity';
import { Seat } from '../events/seat.entity';
import { IdempotencyKey } from '../idempotency/idempotency-key.entity';
import { IdempotencyInterceptor } from '../idempotency/idempotency.interceptor';
import { ReservationSeat } from './reservation-seat.entity';
import { Reservation } from './reservation.entity';
import { ReservationsController } from './reservations.controller';
import { ReservationsService } from './reservations.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Reservation,
      ReservationSeat,
      Seat,
      Event,
      IdempotencyKey,
    ]),
  ],
  controllers: [ReservationsController],
  providers: [ReservationsService, WriteQueue, IdempotencyInterceptor],
})
export class ReservationsModule {}
