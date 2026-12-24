import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../common/prisma/prisma.service';

export interface BlockedPerson {
  userId: string;
  name: string;
  /** What the blocked person was to you on the trip you blocked them from. */
  role: 'rider' | 'driver' | 'user';
  blockedAt: string;
}

/**
 * Blocking between riders and drivers. A block is made from a trip the two
 * shared (so neither needs the other's id), works in both directions for
 * matching, and is undone only by the person who made it.
 */
@Injectable()
export class BlocksService {
  constructor(private readonly prisma: PrismaService) {}

  /** Block the other party of [tripId]. Idempotent. Also drops a favourite
   *  either way, so a blocked driver is never preferred again. */
  async blockFromTrip(userId: string, tripId: string): Promise<BlockedPerson> {
    const trip = await this.prisma.trip.findUnique({
      where: { id: tripId },
      select: { riderId: true, driverId: true },
    });
    if (!trip) throw new NotFoundException('Trip not found');
    if (userId !== trip.riderId && userId !== trip.driverId) {
      throw new ForbiddenException('Not a participant of this trip');
    }
    const otherId = userId === trip.riderId ? trip.driverId : trip.riderId;
    if (!otherId) throw new BadRequestException('No driver was assigned to this trip.');

    const [block] = await this.prisma.$transaction([
      this.prisma.userBlock.upsert({
        where: { blockerId_blockedId: { blockerId: userId, blockedId: otherId } },
        create: { blockerId: userId, blockedId: otherId, tripId },
        update: {},
      }),
      this.prisma.favoriteDriver.deleteMany({
        where: {
          OR: [
            { riderId: userId, driverId: otherId },
            { riderId: otherId, driverId: userId },
          ],
        },
      }),
    ]);
    const other = await this.prisma.user.findUnique({
      where: { id: otherId },
      select: { fullName: true },
    });
    return {
      userId: otherId,
      name: other?.fullName ?? (otherId === trip.driverId ? 'Driver' : 'Rider'),
      role: otherId === trip.driverId ? 'driver' : 'rider',
      blockedAt: block.createdAt.toISOString(),
    };
  }

  /** People [userId] has blocked, newest first. */
  async list(userId: string): Promise<BlockedPerson[]> {
    const rows = await this.prisma.userBlock.findMany({
      where: { blockerId: userId },
      orderBy: { createdAt: 'desc' },
    });
    if (rows.length === 0) return [];
    const tripIds = rows.map((r) => r.tripId).filter((id): id is string => !!id);
    const [users, trips] = await Promise.all([
      this.prisma.user.findMany({
        where: { id: { in: rows.map((r) => r.blockedId) } },
        select: { id: true, fullName: true, role: true },
      }),
      tripIds.length
        ? this.prisma.trip.findMany({
            where: { id: { in: tripIds } },
            select: { id: true, riderId: true, driverId: true },
          })
        : Promise.resolve([]),
    ]);
    const byId = new Map(users.map((u) => [u.id, u]));
    const tripById = new Map(trips.map((t) => [t.id, t]));
    return rows.map((r) => {
      const u = byId.get(r.blockedId);
      // What they were on the trip the block came from: one account can both
      // ride and drive, so the account's role alone can be wrong.
      const t = r.tripId ? tripById.get(r.tripId) : undefined;
      const role: BlockedPerson['role'] =
        t?.driverId === r.blockedId
          ? 'driver'
          : t?.riderId === r.blockedId
            ? 'rider'
            : u?.role === 'driver'
              ? 'driver'
              : u?.role === 'rider'
                ? 'rider'
                : 'user';
      return {
        userId: r.blockedId,
        name: u?.fullName ?? (role === 'driver' ? 'Driver' : role === 'rider' ? 'Rider' : 'User'),
        role,
        blockedAt: r.createdAt.toISOString(),
      };
    });
  }

  /** Undo a block [userId] made. Idempotent. */
  async unblock(userId: string, blockedId: string): Promise<{ unblocked: true }> {
    await this.prisma.userBlock.deleteMany({ where: { blockerId: userId, blockedId } });
    return { unblocked: true };
  }

  /** Everyone [userId] must not be matched with: people they blocked and
   *  people who blocked them. One indexed query per dispatch. */
  async keptApart(userId: string): Promise<Set<string>> {
    const rows = await this.prisma.userBlock.findMany({
      where: { OR: [{ blockerId: userId }, { blockedId: userId }] },
      select: { blockerId: true, blockedId: true },
    });
    const out = new Set<string>();
    for (const r of rows) out.add(r.blockerId === userId ? r.blockedId : r.blockerId);
    return out;
  }

  /** True when either has blocked the other. */
  async isBlockedEitherWay(a: string, b: string): Promise<boolean> {
    const n = await this.prisma.userBlock.count({
      where: {
        OR: [
          { blockerId: a, blockedId: b },
          { blockerId: b, blockedId: a },
        ],
      },
    });
    return n > 0;
  }
}
