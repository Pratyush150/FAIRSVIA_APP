import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { AuthUser } from '../auth/strategies/jwt.strategy';
import { ChatService } from './chat.service';
import { SendMessageDto } from './dto/send-message.dto';
import { ReportChatDto } from './dto/report-chat.dto';

@Controller('trips/:tripId/messages')
@UseGuards(JwtAuthGuard)
export class ChatController {
  constructor(private readonly chat: ChatService) {}

  @Get()
  history(
    @CurrentUser() user: AuthUser,
    @Param('tripId', ParseUUIDPipe) tripId: string,
  ) {
    return this.chat.history(user.userId, tripId);
  }

  @Post()
  send(
    @CurrentUser() user: AuthUser,
    @Param('tripId', ParseUUIDPipe) tripId: string,
    @Body() dto: SendMessageDto,
  ) {
    return this.chat.postMessage(user.userId, tripId, dto.text);
  }

  /** Report this trip's chat to the safety team (and optionally block). */
  @Post('report')
  report(
    @CurrentUser() user: AuthUser,
    @Param('tripId', ParseUUIDPipe) tripId: string,
    @Body() dto: ReportChatDto,
  ) {
    return this.chat.report(user.userId, tripId, dto.reason, dto.note, dto.block ?? false);
  }
}
