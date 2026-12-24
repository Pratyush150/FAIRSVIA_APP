import {
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { AuthUser } from '../auth/strategies/jwt.strategy';
import { BlocksService } from './blocks.service';

@Controller()
@UseGuards(JwtAuthGuard)
export class BlocksController {
  constructor(private readonly blocks: BlocksService) {}

  /** Block the other person on this trip (rider blocks driver or vice versa). */
  @Post('trips/:tripId/block')
  block(@CurrentUser() user: AuthUser, @Param('tripId', ParseUUIDPipe) tripId: string) {
    return this.blocks.blockFromTrip(user.userId, tripId);
  }

  @Get('users/me/blocks')
  list(@CurrentUser() user: AuthUser) {
    return this.blocks.list(user.userId);
  }

  @Delete('users/me/blocks/:userId')
  unblock(@CurrentUser() user: AuthUser, @Param('userId', ParseUUIDPipe) blockedId: string) {
    return this.blocks.unblock(user.userId, blockedId);
  }
}
