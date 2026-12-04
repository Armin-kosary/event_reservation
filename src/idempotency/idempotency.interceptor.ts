import {
  BadRequestException,
  CallHandler,
  ConflictException,
  ExecutionContext,
  HttpStatus,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { createHash, randomUUID } from 'crypto';
import { lastValueFrom, Observable, of } from 'rxjs';
import { Repository } from 'typeorm';
import { AuthUser } from '../common/types';
import { IdempotencyKey } from './idempotency-key.entity';

/**
 * Retries and double clicks must not create a second reservation.
 * The first successful response is stored against the caller's key and
 * replayed verbatim; reusing the key with a different payload is a 409.
 */
@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {
  constructor(
    @InjectRepository(IdempotencyKey)
    private readonly keys: Repository<IdempotencyKey>,
  ) {}

  async intercept(
    context: ExecutionContext,
    next: CallHandler,
  ): Promise<Observable<unknown>> {
    const http = context.switchToHttp();
    const request = http.getRequest();
    const response = http.getResponse();
    const user = request.user as AuthUser | undefined;
    const rawKey: unknown = request.headers?.['idempotency-key'];

    if (!user || rawKey === undefined) {
      return next.handle();
    }

    const key = Array.isArray(rawKey) ? String(rawKey[0]) : String(rawKey);
    if (key.length < 8 || key.length > 128) {
      throw new BadRequestException(
        'هدر Idempotency-Key باید بین ۸ تا ۱۲۸ کاراکتر باشد.',
      );
    }

    const requestHash = createHash('sha256')
      .update(
        JSON.stringify({
          method: request.method,
          url: request.originalUrl ?? request.url,
          body: request.body ?? null,
        }),
      )
      .digest('hex');

    const existing = await this.keys.findOne({
      where: { userId: user.id, key },
    });

    if (existing) {
      if (existing.requestHash !== requestHash) {
        throw new ConflictException(
          'این Idempotency-Key قبلاً برای درخواست دیگری استفاده شده است.',
        );
      }
      response.status(existing.statusCode);
      return of(JSON.parse(existing.responseJson));
    }

    const result = await lastValueFrom(next.handle());

    try {
      await this.keys.insert({
        id: randomUUID(),
        userId: user.id,
        key,
        requestHash,
        statusCode: HttpStatus.CREATED,
        responseJson: JSON.stringify(result ?? null),
      });
    } catch {
      // A concurrent request with the same key won the unique constraint.
    }

    return of(result);
  }
}
