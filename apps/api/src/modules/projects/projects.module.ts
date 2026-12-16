import { Module } from '@nestjs/common';
import { ProjectBookingWebhookController, ProjectsController } from './projects.controller';
import { ProjectsService } from './projects.service';
import { ProjectBookingsService } from './project-bookings.service';

@Module({ controllers: [ProjectsController, ProjectBookingWebhookController], providers: [ProjectsService, ProjectBookingsService] })
export class ProjectsModule {}
