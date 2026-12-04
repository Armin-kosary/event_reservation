import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { AuthUser, UserRole } from '../types';

interface JwtPayload {
  sub: string;
  email: string;
  name: string;
  role?: string;
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(private readonly jwtService: JwtService) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest();
    const header: unknown = request.headers?.authorization;

    if (typeof header !== 'string' || !header.startsWith('Bearer ')) {
      throw new UnauthorizedException('برای این کار باید وارد حساب کاربری شوید.');
    }

    try {
      const payload = this.jwtService.verify<JwtPayload>(header.slice(7));
      if (!payload.sub) {
        throw new Error('missing subject');
      }
      const user: AuthUser = {
        id: payload.sub,
        email: payload.email,
        name: payload.name,
        role:
          payload.role === UserRole.ADMIN ? UserRole.ADMIN : UserRole.USER,
      };
      request.user = user;
      return true;
    } catch {
      throw new UnauthorizedException('توکن نامعتبر یا منقضی شده است.');
    }
  }
}
