import { Module } from '@nestjs/common';
import { RolesGuard } from '../common/guards/roles.guard';
import { EventsModule } from '../events/events.module';
import { AdminController } from './admin.controller';

@Module({
  imports: [EventsModule],
  controllers: [AdminController],
  providers: [RolesGuard],
})
export class AdminModule {}
