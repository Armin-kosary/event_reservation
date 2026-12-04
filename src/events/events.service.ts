import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { randomUUID } from 'crypto';
import { DataSource, MoreThan, Repository } from 'typeorm';
import { EventStatus, SeatStatus } from '../common/types';
import { CreateEventDto } from './dto/create-event.dto';
import { Event } from './event.entity';
import { eventStatus, isEventPast } from './event-time';
import { Seat } from './seat.entity';

export interface EventSummary {
  id: string;
  title: string;
  venue: string;
  startsAt: Date;
  status: EventStatus;
  totalSeats: number;
  reservedSeats: number;
}

const MAX_SEATS_PER_EVENT = 300;
const MIN_LEAD_TIME_MS = 5 * 60 * 1000;

@Injectable()
export class EventsService {
  constructor(
    @InjectRepository(Event)
    private readonly events: Repository<Event>,
    @InjectRepository(Seat)
    private readonly seats: Repository<Seat>,
    private readonly dataSource: DataSource,
  ) {}

  async listUpcoming(): Promise<EventSummary[]> {
    const events = await this.events.find({
      where: { startsAt: MoreThan(new Date()) },
      order: { startsAt: 'ASC' },
    });
    return this.withCounts(events);
  }

  async listAll(): Promise<EventSummary[]> {
    const events = await this.events.find({ order: { startsAt: 'ASC' } });
    return this.withCounts(events);
  }

  async createEvent(dto: CreateEventDto): Promise<EventSummary> {
    const startsAt = new Date(dto.startsAt);
    if (Number.isNaN(startsAt.getTime())) {
      throw new BadRequestException('زمان شروع معتبر نیست.');
    }
    if (startsAt.getTime() < Date.now() + MIN_LEAD_TIME_MS) {
      throw new BadRequestException(
        'زمان شروع باید حداقل ۵ دقیقه بعد از الان باشد.',
      );
    }

    const totalSeats = dto.rows * dto.cols;
    if (totalSeats > MAX_SEATS_PER_EVENT) {
      throw new BadRequestException(
        `حداکثر ${MAX_SEATS_PER_EVENT} صندلی در هر رویداد مجاز است.`,
      );
    }

    const eventId = randomUUID();
    const title = dto.title.trim();
    const venue = dto.venue.trim();

    await this.dataSource.transaction(async (manager) => {
      await manager.insert(Event, { id: eventId, title, venue, startsAt });

      const seats: Array<Partial<Seat>> = [];
      for (let row = 0; row < dto.rows; row += 1) {
        const rowLabel = String.fromCharCode(65 + row);
        for (let col = 0; col < dto.cols; col += 1) {
          seats.push({
            id: randomUUID(),
            eventId,
            rowIndex: row,
            rowLabel,
            colIndex: col,
            colLabel: String(col + 1),
            status: SeatStatus.AVAILABLE,
          });
        }
      }
      await manager.insert(Seat, seats);
    });

    return {
      id: eventId,
      title,
      venue,
      startsAt,
      status: EventStatus.UPCOMING,
      totalSeats,
      reservedSeats: 0,
    };
  }

  async getSeats(eventId: string) {
    const event = await this.events.findOne({ where: { id: eventId } });
    // Past events are hidden from regular users entirely.
    if (!event || isEventPast(event.startsAt)) {
      throw new NotFoundException('رویداد پیدا نشد.');
    }

    const seats = await this.seats.find({
      where: { eventId },
      order: { rowIndex: 'ASC', colIndex: 'ASC' },
    });

    return {
      event: {
        id: event.id,
        title: event.title,
        venue: event.venue,
        startsAt: event.startsAt,
        status: eventStatus(event.startsAt),
      },
      seats: seats.map((seat) => ({
        id: seat.id,
        row: seat.rowIndex,
        rowLabel: seat.rowLabel,
        col: seat.colIndex,
        colLabel: seat.colLabel,
        status: seat.status,
      })),
    };
  }

  private async withCounts(events: Event[]): Promise<EventSummary[]> {
    if (events.length === 0) {
      return [];
    }

    const ids = events.map((event) => event.id);
    const counts = await this.seats
      .createQueryBuilder('seat')
      .select('seat.event_id', 'eventId')
      .addSelect('COUNT(*)', 'total')
      .addSelect(
        "SUM(CASE WHEN seat.status = 'RESERVED' THEN 1 ELSE 0 END)",
        'reserved',
      )
      .where('seat.event_id IN (:...ids)', { ids })
      .groupBy('seat.event_id')
      .getRawMany<{ eventId: string; total: string; reserved: string }>();

    const byEvent = new Map(counts.map((row) => [row.eventId, row]));

    return events.map((event) => ({
      id: event.id,
      title: event.title,
      venue: event.venue,
      startsAt: event.startsAt,
      status: eventStatus(event.startsAt),
      totalSeats: Number(byEvent.get(event.id)?.total ?? 0),
      reservedSeats: Number(byEvent.get(event.id)?.reserved ?? 0),
    }));
  }
}
