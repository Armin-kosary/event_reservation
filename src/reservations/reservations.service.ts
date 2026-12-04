import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { randomUUID } from 'crypto';
import { DataSource, In, Repository } from 'typeorm';
import { WriteQueue } from '../common/db/write-queue';
import {
  AuthUser,
  EventStatus,
  ReservationStatus,
  SeatStatus,
} from '../common/types';
import { eventStatus, isEventPast } from '../events/event-time';
import { Event } from '../events/event.entity';
import { Seat } from '../events/seat.entity';
import { CreateReservationDto, MAX_SEATS_PER_RESERVATION } from './dto/create-reservation.dto';
import { ReservationSeat } from './reservation-seat.entity';
import { Reservation } from './reservation.entity';

function toSeatSummary(seat: Seat) {
  return {
    id: seat.id,
    rowLabel: seat.rowLabel,
    colLabel: seat.colLabel,
  };
}

@Injectable()
export class ReservationsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly writeQueue: WriteQueue,
    @InjectRepository(Reservation)
    private readonly reservations: Repository<Reservation>,
    @InjectRepository(ReservationSeat)
    private readonly reservationSeats: Repository<ReservationSeat>,
    @InjectRepository(Seat)
    private readonly seats: Repository<Seat>,
    @InjectRepository(Event)
    private readonly events: Repository<Event>,
  ) {}

  async create(user: AuthUser, dto: CreateReservationDto) {
    if (dto.seatIds.length > MAX_SEATS_PER_RESERVATION) {
      throw new BadRequestException(
        `حداکثر ${MAX_SEATS_PER_RESERVATION} صندلی در هر رزرو مجاز است.`,
      );
    }

    const seatIds = [...new Set(dto.seatIds)];
    if (seatIds.length !== dto.seatIds.length) {
      throw new BadRequestException('صندلی تکراری در درخواست وجود دارد.');
    }

    return this.writeQueue.run(() =>
      this.dataSource.transaction(async (manager) => {
        const event = await manager.findOne(Event, {
          where: { id: dto.eventId },
        });
        if (!event) {
          throw new NotFoundException('رویداد پیدا نشد.');
        }
        if (isEventPast(event.startsAt)) {
          throw new ConflictException(
            'این رویداد برگزار شده و امکان رزرو ندارد.',
          );
        }

        const seats = await manager.find(Seat, {
          where: { id: In(seatIds), eventId: dto.eventId },
          order: { rowIndex: 'ASC', colIndex: 'ASC' },
        });
        if (seats.length !== seatIds.length) {
          throw new BadRequestException(
            'برخی از صندلی‌های انتخاب‌شده متعلق به این رویداد نیستند.',
          );
        }

        const taken = seats.filter(
          (seat) => seat.status !== SeatStatus.AVAILABLE,
        );
        if (taken.length > 0) {
          throw this.seatConflict(taken);
        }

        const reservationId = randomUUID();

        // Single conditional statement: either every requested seat is
        // claimed in this transaction, or the whole request is rolled back.
        const update = await manager
          .createQueryBuilder()
          .update(Seat)
          .set({ status: SeatStatus.RESERVED })
          .where('id IN (:...seatIds)', { seatIds })
          .andWhere('event_id = :eventId', { eventId: dto.eventId })
          .andWhere('status = :available', { available: SeatStatus.AVAILABLE })
          .execute();

        if ((update.affected ?? 0) !== seatIds.length) {
          const refreshed = await manager.find(Seat, {
            where: { id: In(seatIds) },
          });
          throw this.seatConflict(
            refreshed.filter((seat) => seat.status !== SeatStatus.AVAILABLE),
          );
        }

        const reservation = manager.create(Reservation, {
          id: reservationId,
          userId: user.id,
          eventId: dto.eventId,
          attendeeName: dto.attendeeName.trim(),
          status: ReservationStatus.ACTIVE,
          cancelledAt: null,
        });
        await manager.save(reservation);

        await manager.insert(
          ReservationSeat,
          seats.map((seat) => ({
            id: randomUUID(),
            reservationId,
            seatId: seat.id,
          })),
        );

        return {
          id: reservation.id,
          eventId: reservation.eventId,
          attendeeName: reservation.attendeeName,
          status: reservation.status,
          createdAt: reservation.createdAt ?? new Date(),
          seats: seats.map(toSeatSummary),
        };
      }),
    );
  }

  async listMine(user: AuthUser) {
    const reservations = await this.reservations.find({
      where: { userId: user.id },
      order: { createdAt: 'DESC' },
    });
    if (reservations.length === 0) {
      return [];
    }

    const links = await this.reservationSeats.find({
      where: { reservationId: In(reservations.map((item) => item.id)) },
    });
    const seatIds = [...new Set(links.map((link) => link.seatId))];
    const seats = seatIds.length
      ? await this.seats.find({ where: { id: In(seatIds) } })
      : [];
    const eventIds = [...new Set(reservations.map((item) => item.eventId))];
    const events = await this.events.find({ where: { id: In(eventIds) } });

    const seatsById = new Map(seats.map((seat) => [seat.id, seat]));
    const eventsById = new Map(events.map((event) => [event.id, event]));
    const seatsByReservation = new Map<string, Seat[]>();

    for (const link of links) {
      const seat = seatsById.get(link.seatId);
      if (!seat) {
        continue;
      }
      const list = seatsByReservation.get(link.reservationId) ?? [];
      list.push(seat);
      seatsByReservation.set(link.reservationId, list);
    }

    return reservations.map((reservation) => {
      const event = eventsById.get(reservation.eventId);
      const past = event ? isEventPast(event.startsAt) : true;
      const reservationSeats = (
        seatsByReservation.get(reservation.id) ?? []
      ).sort(
        (a, b) => a.rowIndex - b.rowIndex || a.colIndex - b.colIndex,
      );

      return {
        id: reservation.id,
        status: reservation.status,
        attendeeName: reservation.attendeeName,
        createdAt: reservation.createdAt,
        cancelledAt: reservation.cancelledAt,
        eventStatus: past ? EventStatus.PAST : EventStatus.UPCOMING,
        canCancel: reservation.status === ReservationStatus.ACTIVE && !past,
        event: event
          ? {
              id: event.id,
              title: event.title,
              venue: event.venue,
              startsAt: event.startsAt,
            }
          : null,
        seats: reservationSeats.map(toSeatSummary),
      };
    });
  }

  async cancel(user: AuthUser, reservationId: string) {
    return this.writeQueue.run(() =>
      this.dataSource.transaction(async (manager) => {
        const reservation = await manager.findOne(Reservation, {
          where: { id: reservationId },
        });
        if (!reservation || reservation.userId !== user.id) {
          throw new NotFoundException('رزرو پیدا نشد.');
        }

        if (reservation.status === ReservationStatus.CANCELLED) {
          return {
            id: reservation.id,
            status: reservation.status,
            cancelledAt: reservation.cancelledAt,
            alreadyCancelled: true,
          };
        }

        const event = await manager.findOne(Event, {
          where: { id: reservation.eventId },
        });
        if (!event || isEventPast(event.startsAt)) {
          throw new ConflictException(
            'امکان لغو رزرو رویداد برگزارشده وجود ندارد.',
          );
        }

        reservation.status = ReservationStatus.CANCELLED;
        reservation.cancelledAt = new Date();
        await manager.save(reservation);

        const links = await manager.find(ReservationSeat, {
          where: { reservationId: reservation.id },
        });
        const seatIds = links.map((link) => link.seatId);

        if (seatIds.length > 0) {
          await manager
            .createQueryBuilder()
            .update(Seat)
            .set({ status: SeatStatus.AVAILABLE })
            .where('id IN (:...seatIds)', { seatIds })
            .andWhere('status = :reserved', { reserved: SeatStatus.RESERVED })
            .execute();
        }

        return {
          id: reservation.id,
          status: reservation.status,
          cancelledAt: reservation.cancelledAt,
          alreadyCancelled: false,
        };
      }),
    );
  }

  private seatConflict(seats: Seat[]): ConflictException {
    return new ConflictException({
      statusCode: 409,
      error: 'Conflict',
      message: 'بعضی از صندلی‌های انتخابی دیگر آزاد نیستند.',
      takenSeats: seats.map((seat) => `${seat.rowLabel}${seat.colLabel}`),
    });
  }
}
