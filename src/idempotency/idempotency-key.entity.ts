import { Column, CreateDateColumn, Entity, PrimaryColumn, Unique } from 'typeorm';

@Entity('idempotency_keys')
@Unique('uq_idempotency_user_key', ['userId', 'key'])
export class IdempotencyKey {
  @PrimaryColumn('text')
  id: string;

  @Column('text', { name: 'user_id' })
  userId: string;

  @Column('text')
  key: string;

  @Column('text', { name: 'request_hash' })
  requestHash: string;

  @Column('integer', { name: 'status_code' })
  statusCode: number;

  @Column('text', { name: 'response_json' })
  responseJson: string;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
