import { Column, Entity, PrimaryColumn, Unique } from 'typeorm';
import { SeatStatus } from '../common/types';

@Entity('seats')
@Unique('uq_seat_position', ['eventId', 'rowLabel', 'colLabel'])
export class Seat {
  @PrimaryColumn('text')
  id: string;

  @Column('text', { name: 'event_id' })
  eventId: string;

  @Column('integer', { name: 'row_index' })
  rowIndex: number;

  @Column('text', { name: 'row_label' })
  rowLabel: string;

  @Column('integer', { name: 'col_index' })
  colIndex: number;

  @Column('text', { name: 'col_label' })
  colLabel: string;

  @Column('text', { default: SeatStatus.AVAILABLE })
  status: SeatStatus;
}
