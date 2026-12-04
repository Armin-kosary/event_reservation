export enum UserRole {
  USER = 'USER',
  ADMIN = 'ADMIN',
}

export enum EventStatus {
  UPCOMING = 'UPCOMING',
  PAST = 'PAST',
}

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
}

export enum SeatStatus {
  AVAILABLE = 'AVAILABLE',
  RESERVED = 'RESERVED',
}

export enum ReservationStatus {
  ACTIVE = 'ACTIVE',
  CANCELLED = 'CANCELLED',
}
