import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

@Entity('events')
export class Event {
  @PrimaryColumn('text')
  id: string;

  @Column('text')
  title: string;

  @Column('text')
  venue: string;

  @Index('idx_events_starts_at')
  @Column({ type: 'datetime', name: 'starts_at' })
  startsAt: Date;
}
