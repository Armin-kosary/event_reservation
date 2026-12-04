import { ApiProperty } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsString,
  IsUUID,
  Length,
} from 'class-validator';

export const MAX_SEATS_PER_RESERVATION = 6;

export class CreateReservationDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4', { message: 'شناسه رویداد معتبر نیست.' })
  eventId: string;

  @ApiProperty({ type: [String], format: 'uuid' })
  @IsArray()
  @ArrayMinSize(1, { message: 'حداقل یک صندلی انتخاب کنید.' })
  @ArrayMaxSize(MAX_SEATS_PER_RESERVATION, {
    message: `حداکثر ${MAX_SEATS_PER_RESERVATION} صندلی در هر رزرو مجاز است.`,
  })
  @ArrayUnique({ message: 'صندلی تکراری در درخواست وجود دارد.' })
  @IsUUID('4', { each: true, message: 'شناسه صندلی معتبر نیست.' })
  seatIds: string[];

  @ApiProperty({ example: 'سارا محمدی' })
  @IsString()
  @Length(2, 50, { message: 'نام باید بین ۲ تا ۵۰ کاراکتر باشد.' })
  attendeeName: string;
}
