import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { PasswordService } from '../auth/password.service.js';
import { MediaModule } from '../media/media.module.js';
import { RoomsController } from './rooms.controller.js';
import { RoomsService } from './rooms.service.js';
import { WaitingRoomService } from './waiting-room.service.js';

@Module({
  imports: [AuthModule, MediaModule],
  controllers: [RoomsController],
  providers: [RoomsService, WaitingRoomService, PasswordService],
  exports: [RoomsService, WaitingRoomService],
})
export class RoomsModule {}
