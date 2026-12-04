import { Column, Entity, PrimaryColumn, Unique } from 'typeorm';

/**
 * Immutable history of "which seats belonged to which reservation".
 * Seat availability lives on the Seat row itself, so cancelling frees the
 * seat while this table keeps the cancelled reservation readable.
 */
@Entity('reservation_seats')
@Unique('uq_reservation_seat', ['reservationId', 'seatId'])
export class ReservationSeat {
  @PrimaryColumn('text')
  id: string;

  @Column('text', { name: 'reservation_id' })
  reservationId: string;

  @Column('text', { name: 'seat_id' })
  seatId: string;
}
