import { Controller, Get, Param } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { EventsService } from './events.service';

@ApiTags('events')
@Controller('events')
export class EventsController {
  constructor(private readonly eventsService: EventsService) {}

  @Get()
  list() {
    return this.eventsService.listUpcoming();
  }

  @Get(':id/seats')
  seats(@Param('id') id: string) {
    return this.eventsService.getSeats(id);
  }
}
