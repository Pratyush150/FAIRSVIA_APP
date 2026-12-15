import { Module } from '@nestjs/common';
import { ChatService } from './chat.service';
import { ChatController } from './chat.controller';
import { SupportModule } from '../support/support.module';

/// In-trip chat. Uses the global Prisma/Redis/Realtime providers; exports
/// ChatService so the Socket.IO gateway can post messages sent over the socket.
@Module({
  imports: [SupportModule],
  controllers: [ChatController],
  providers: [ChatService],
  exports: [ChatService],
})
export class ChatModule {}
