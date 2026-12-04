import { WriteQueue } from './write-queue';

describe('WriteQueue', () => {
  it('runs tasks one at a time, in submission order', async () => {
    const queue = new WriteQueue();
    const events: string[] = [];
    let active = 0;
    let maxActive = 0;

    const task = (label: string, delay: number) => () =>
      new Promise<void>((resolve) => {
        active += 1;
        maxActive = Math.max(maxActive, active);
        events.push(`start:${label}`);
        setTimeout(() => {
          events.push(`end:${label}`);
          active -= 1;
          resolve();
        }, delay);
      });

    await Promise.all([
      queue.run(task('a', 20)),
      queue.run(task('b', 1)),
      queue.run(task('c', 5)),
    ]);

    expect(maxActive).toBe(1);
    expect(events).toEqual([
      'start:a',
      'end:a',
      'start:b',
      'end:b',
      'start:c',
      'end:c',
    ]);
  });

  it('keeps processing after a task rejects', async () => {
    const queue = new WriteQueue();

    await expect(
      queue.run(() => Promise.reject(new Error('boom'))),
    ).rejects.toThrow('boom');

    await expect(queue.run(() => Promise.resolve(42))).resolves.toBe(42);
  });
});
