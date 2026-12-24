import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { TripStatus } from '@prisma/client';
import { randomUUID } from 'crypto';
import { PrismaService } from '../common/prisma/prisma.service';
import { RedisService } from '../common/redis/redis.service';
import { RedisKeys } from '../common/redis/redis.keys';
import { RealtimeService } from '../realtime/realtime.service';
import { SupportService } from '../support/support.service';
import { BlocksService } from '../blocks/blocks.service';
import { NotificationsService } from '../notifications/notifications.service';
import { CHAT_REPORT_REASONS } from './dto/report-chat.dto';

const REASON_LABEL: Record<(typeof CHAT_REPORT_REASONS)[number], string> = {
  harassment: 'Harassment or bullying',
  threats: 'Threats or violence',
  sexual: 'Sexual or inappropriate messages',
  hate: 'Hate or discrimination',
  spam: 'Spam or scam',
  other: 'Something else',
};

const MAX_LEN = 500;
const HISTORY_CAP = 200;
const TTL_SECONDS = 24 * 60 * 60;
/** Chat stays open this long after the trip completes (lost item, etc.). */
export const POST_COMPLETION_GRACE_MS = 15 * 60 * 1000;
/** Trip states in which the rider and driver are actually paired. */
const CHAT_OPEN_STATUSES: ReadonlySet<TripStatus> = new Set([
  TripStatus.accepted,
  TripStatus.arrived,
  TripStatus.in_progress,
]);
/** Per-sender send limit: a fixed window of RATE_LIMIT messages per RATE_WINDOW_S. */
const RATE_LIMIT = 10;
const RATE_WINDOW_S = 10;

export interface ChatMessage {
  id: string;
  tripId: string;
  from: string;
  text: string;
  ts: number;
}

/**
 * In-trip chat between the rider and their driver. Messages are ephemeral —
 * stored in a capped, TTL'd Redis list per trip (hot path, no Postgres) — and
 * broadcast to both participants over Socket.IO.
 */
@Injectable()
export class ChatService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly realtime: RealtimeService,
    @Optional() private readonly support?: SupportService,
    @Optional() private readonly blocks?: BlocksService,
    @Optional() private readonly notifications?: NotificationsService,
  ) {}

  async postMessage(
    senderId: string,
    tripId: string,
    text: string,
  ): Promise<ChatMessage> {
    const clean = (text ?? '').trim().slice(0, MAX_LEN);
    if (!clean) throw new BadRequestException('Message cannot be empty');

    const trip = await this.participantTrip(senderId, tripId);
    if (!this.isChatOpen(trip)) {
      throw new ForbiddenException('Chat is closed for this trip');
    }
    await this.assertSendAllowance(senderId);

    const msg: ChatMessage = {
      id: randomUUID(),
      tripId,
      from: senderId,
      text: clean,
      ts: Date.now(),
    };

    const key = RedisKeys.tripChat(tripId);
    const length = await this.redis.client.rpush(key, JSON.stringify(msg));
    await this.redis.client.ltrim(key, -HISTORY_CAP, -1);
    // Set the TTL once, when the list is created (rpush returned length 1), so
    // a chatty thread can't keep itself alive forever.
    if (length === 1) await this.redis.client.expire(key, TTL_SECONDS);

    // Deliver to both parties (the sender's echo confirms delivery).
    this.realtime.emitToUser(trip.riderId, 'trip:message', msg);
    if (trip.driverId) this.realtime.emitToUser(trip.driverId, 'trip:message', msg);

    // And a push to the other person: a driver navigating in a maps app, or a
    // rider with the phone in a pocket, otherwise never sees "I'm by the blue
    // door" until they open the app. The apps show nothing for a push while
    // they are open, so this does not double up with the socket message.
    const fromRider = senderId === trip.riderId;
    const recipient = fromRider ? trip.driverId : trip.riderId;
    if (recipient && this.notifications) {
      void this.notifications.push(recipient, {
        title: fromRider ? 'Message from your rider' : 'Message from your driver',
        body: clean.length > 120 ? `${clean.slice(0, 119)}…` : clean,
        data: { kind: 'chat', tripId },
      });
    }

    return msg;
  }

  async history(userId: string, tripId: string): Promise<ChatMessage[]> {
    await this.participantTrip(userId, tripId);
    const raw = await this.redis.client.lrange(RedisKeys.tripChat(tripId), 0, -1);
    return raw.map((r) => JSON.parse(r) as ChatMessage);
  }

  /** Messages may be posted while the parties are paired (accepted → in
   *  progress) and for a short grace period after completion. */
  isChatOpen(
    trip: { status: TripStatus; completedAt: Date | null },
    now: number = Date.now(),
  ): boolean {
    if (CHAT_OPEN_STATUSES.has(trip.status)) return true;
    if (trip.status === TripStatus.completed && trip.completedAt) {
      return now - trip.completedAt.getTime() <= POST_COMPLETION_GRACE_MS;
    }
    return false;
  }

  /** Per-user send rate limit (shared by the REST and socket paths). */
  private async assertSendAllowance(userId: string): Promise<void> {
    const sent = await this.redis.incrWithTtl(
      RedisKeys.chatRate(userId),
      RATE_WINDOW_S,
    );
    if (sent > RATE_LIMIT) {
      throw new HttpException(
        'You are sending messages too quickly.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  /**
   * Report this trip's chat: opens a safety ticket for the ops team carrying
   * the transcript as it is now (chat expires after 24 h, so the report keeps
   * the evidence), and optionally blocks the other person. Allowed whether or
   * not the chat is still open, so a message read later can still be reported.
   */
  async report(
    userId: string,
    tripId: string,
    reason: (typeof CHAT_REPORT_REASONS)[number],
    note?: string,
    block = false,
  ): Promise<{ ticketId: string; blocked: boolean }> {
    if (!this.support) throw new BadRequestException('Reporting is not available.');
    const trip = await this.participantTrip(userId, tripId);
    const raw = await this.redis.client.lrange(RedisKeys.tripChat(tripId), 0, -1);
    const msgs = raw.map((r) => JSON.parse(r) as ChatMessage);
    const role = (id: string) => (id === trip.riderId ? 'Rider' : id === trip.driverId ? 'Driver' : 'Unknown');
    const reporter = role(userId);
    const transcript = msgs.length
      ? msgs.map((m) => `[${new Date(m.ts).toISOString()}] ${role(m.from)}: ${m.text}`).join('\n')
      : '(no messages left: chat is kept for 24 hours)';
    const body =
      `Chat report from the ${reporter.toLowerCase()} on trip ${tripId}.\n` +
      `Reason: ${REASON_LABEL[reason]}\n` +
      (note?.trim() ? `Note: ${note.trim()}\n` : '') +
      (block ? 'The reporter also blocked the other person.\n' : '') +
      `\nTranscript (${msgs.length} message${msgs.length === 1 ? '' : 's'}):\n${transcript}`;
    const ticket = await this.support.create(userId, {
      subject: `Chat report: ${REASON_LABEL[reason]}`,
      message: body,
      category: 'safety',
      tripId,
    });
    let blocked = false;
    if (block && this.blocks && trip.driverId) {
      await this.blocks.blockFromTrip(userId, tripId);
      blocked = true;
    }
    return { ticketId: (ticket as { id: string }).id, blocked };
  }

  /** Loads the trip and asserts the user is its rider or driver. */
  private async participantTrip(userId: string, tripId: string) {
    const trip = await this.prisma.trip.findUnique({
      where: { id: tripId },
      select: { riderId: true, driverId: true, status: true, completedAt: true },
    });
    if (!trip) throw new NotFoundException('Trip not found');
    if (userId !== trip.riderId && userId !== trip.driverId) {
      throw new ForbiddenException('Not a participant of this trip');
    }
    return trip;
  }
}
