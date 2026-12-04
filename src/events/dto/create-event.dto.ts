import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsInt,
  IsISO8601,
  IsString,
  Length,
  Max,
  Min,
} from 'class-validator';

export class CreateEventDto {
  @ApiProperty({ example: 'کنسرت گروه آوا' })
  @IsString()
  @Length(3, 100, { message: 'عنوان باید بین ۳ تا ۱۰۰ کاراکتر باشد.' })
  title: string;

  @ApiProperty({ example: 'سالن اصلی' })
  @IsString()
  @Length(2, 60, { message: 'محل برگزاری باید بین ۲ تا ۶۰ کاراکتر باشد.' })
  venue: string;

  @ApiProperty({ example: '2026-12-20T19:00:00.000Z' })
  @IsISO8601({}, { message: 'زمان شروع معتبر نیست.' })
  startsAt: string;

  @ApiProperty({ example: 6, minimum: 1, maximum: 20 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(20)
  rows: number;

  @ApiProperty({ example: 10, minimum: 1, maximum: 30 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(30)
  cols: number;
}
