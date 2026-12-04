import { Injectable } from '@nestjs/common';

/**
 * SQLite allows a single writer and TypeORM keeps one connection per data
 * source. Running write transactions through this queue prevents nested
 * `BEGIN` statements and turns "who wins the seat" into a deterministic,
 * strictly ordered decision instead of a timing accident.
 */
@Injectable()
export class WriteQueue {
  private tail: Promise<unknown> = Promise.resolve();

  run<T>(task: () => Promise<T>): Promise<T> {
    const result = this.tail.then(task, task);
    this.tail = result.catch(() => undefined);
    return result;
  }
}
