import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';
import { ReservationStatus } from '../common/types';

@Entity('reservations')
export class Reservation {
  @PrimaryColumn('text')
  id: string;

  @Column('text', { name: 'user_id' })
  userId: string;

  @Column('text', { name: 'event_id' })
  eventId: string;

  @Column('text', { name: 'attendee_name' })
  attendeeName: string;

  @Column('text', { default: ReservationStatus.ACTIVE })
  status: ReservationStatus;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @Column({ type: 'datetime', name: 'cancelled_at', nullable: true })
  cancelledAt: Date | null;
}
