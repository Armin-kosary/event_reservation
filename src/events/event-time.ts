import { EventStatus } from '../common/types';

export function isEventPast(
  startsAt: Date | string,
  now: Date = new Date(),
): boolean {
  return new Date(startsAt).getTime() <= now.getTime();
}

export function eventStatus(
  startsAt: Date | string,
  now: Date = new Date(),
): EventStatus {
  return isEventPast(startsAt, now)
    ? EventStatus.PAST
    : EventStatus.UPCOMING;
}
