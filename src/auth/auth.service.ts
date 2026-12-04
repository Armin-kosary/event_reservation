import {
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import { compare, hash } from 'bcryptjs';
import { randomUUID } from 'crypto';
import { Repository } from 'typeorm';
import { UserRole } from '../common/types';
import { User } from '../users/user.entity';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';

export interface AuthResponse {
  accessToken: string;
  user: {
    id: string;
    name: string;
    email: string;
    role: UserRole;
  };
}

@Injectable()
export class AuthService {
  constructor(
    @InjectRepository(User)
    private readonly users: Repository<User>,
    private readonly jwtService: JwtService,
    private readonly config: ConfigService,
  ) {}

  async register(dto: RegisterDto): Promise<AuthResponse> {
    const existing = await this.users.findOne({
      where: { email: dto.email },
    });
    if (existing) {
      throw new ConflictException('این ایمیل قبلاً ثبت شده است.');
    }

    const user = this.users.create({
      id: randomUUID(),
      name: dto.name,
      email: dto.email,
      passwordHash: await hash(dto.password, this.bcryptRounds()),
      role: UserRole.USER,
    });
    await this.users.save(user);
    return this.buildAuthResponse(user);
  }

  async login(dto: LoginDto): Promise<AuthResponse> {
    const user = await this.users.findOne({ where: { email: dto.email } });
    const valid = user
      ? await compare(dto.password, user.passwordHash)
      : false;

    if (!user || !valid) {
      throw new UnauthorizedException('ایمیل یا رمز عبور اشتباه است.');
    }

    return this.buildAuthResponse(user);
  }

  private bcryptRounds(): number {
    const rounds = Number(this.config.get('BCRYPT_ROUNDS', 10));
    return Number.isFinite(rounds) && rounds >= 4 ? rounds : 10;
  }

  private buildAuthResponse(user: User): AuthResponse {
    const accessToken = this.jwtService.sign({
      sub: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
    });

    return {
      accessToken,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
      },
    };
  }
}
