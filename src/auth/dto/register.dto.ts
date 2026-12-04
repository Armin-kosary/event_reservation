import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEmail, IsString, Length, MaxLength } from 'class-validator';

export class RegisterDto {
  @ApiProperty({ example: 'سارا محمدی' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(2, 50, { message: 'نام باید بین ۲ تا ۵۰ کاراکتر باشد.' })
  name: string;

  @ApiProperty({ example: 'sara@example.com' })
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsEmail({}, { message: 'ایمیل معتبر نیست.' })
  @MaxLength(120)
  email: string;

  @ApiProperty({ example: 'password123' })
  @IsString()
  @Length(8, 72, { message: 'رمز عبور باید بین ۸ تا ۷۲ کاراکتر باشد.' })
  password: string;
}
