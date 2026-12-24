import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { BlocksService } from './blocks.service';

describe('BlocksService', () => {
  const rows: { blockerId: string; blockedId: string; tripId: string | null; createdAt: Date }[] = [];
  const prisma = {
    trip: {
      findUnique: jest.fn(),
      findMany: jest.fn(async () => [{ id: 'trip-1', riderId: 'rider-1', driverId: 'driver-1' }]),
    },
    user: {
      findUnique: jest.fn(async ({ where }: { where: { id: string } }) => ({
        fullName: where.id === 'driver-1' ? 'Dana Driver' : 'Riley Rider',
      })),
      findMany: jest.fn(async ({ where }: { where: { id: { in: string[] } } }) =>
        where.id.in.map((id) => ({
          id,
          fullName: id === 'driver-1' ? 'Dana Driver' : null,
          role: id === 'driver-1' ? 'driver' : 'rider',
        })),
      ),
    },
    userBlock: {
      upsert: jest.fn(async ({ create }: { create: { blockerId: string; blockedId: string; tripId: string } }) => {
        let r = rows.find((x) => x.blockerId === create.blockerId && x.blockedId === create.blockedId);
        if (!r) {
          r = { ...create, createdAt: new Date('2026-12-15T10:00:00Z') };
          rows.push(r);
        }
        return r;
      }),
      findMany: jest.fn(async ({ where }: { where: Record<string, unknown> }) => {
        if ('blockerId' in where) return rows.filter((r) => r.blockerId === where.blockerId);
        const id = ((where.OR as { blockerId?: string }[])[0].blockerId)!;
        return rows.filter((r) => r.blockerId === id || r.blockedId === id);
      }),
      deleteMany: jest.fn(async ({ where }: { where: { blockerId: string; blockedId: string } }) => {
        const i = rows.findIndex((r) => r.blockerId === where.blockerId && r.blockedId === where.blockedId);
        if (i >= 0) rows.splice(i, 1);
        return { count: i >= 0 ? 1 : 0 };
      }),
      count: jest.fn(async ({ where }: { where: { OR: { blockerId: string; blockedId: string }[] } }) =>
        rows.filter((r) => where.OR.some((o) => o.blockerId === r.blockerId && o.blockedId === r.blockedId)).length,
      ),
    },
    favoriteDriver: { deleteMany: jest.fn(async () => ({ count: 1 })) },
    $transaction: jest.fn(async (ops: Promise<unknown>[]) => Promise.all(ops)),
  };
  const svc = new BlocksService(prisma as never);

  beforeEach(() => {
    rows.length = 0;
    jest.clearAllMocks();
    prisma.trip.findUnique.mockResolvedValue({ riderId: 'rider-1', driverId: 'driver-1' });
  });

  it('a rider blocks the driver of their trip, and the favourite is dropped', async () => {
    const out = await svc.blockFromTrip('rider-1', 'trip-1');
    expect(out).toMatchObject({ userId: 'driver-1', name: 'Dana Driver', role: 'driver' });
    expect(rows).toEqual([expect.objectContaining({ blockerId: 'rider-1', blockedId: 'driver-1', tripId: 'trip-1' })]);
    expect(prisma.favoriteDriver.deleteMany).toHaveBeenCalled();
  });

  it('a driver blocks the rider; it keeps them apart in both directions', async () => {
    await svc.blockFromTrip('driver-1', 'trip-1');
    expect(await svc.keptApart('rider-1')).toEqual(new Set(['driver-1']));
    expect(await svc.keptApart('driver-1')).toEqual(new Set(['rider-1']));
    expect(await svc.isBlockedEitherWay('rider-1', 'driver-1')).toBe(true);
  });

  it('is idempotent, listed, and undone only by the blocker', async () => {
    await svc.blockFromTrip('rider-1', 'trip-1');
    await svc.blockFromTrip('rider-1', 'trip-1');
    const list = await svc.list('rider-1');
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ userId: 'driver-1', name: 'Dana Driver', role: 'driver' });
    await svc.unblock('driver-1', 'rider-1'); // not theirs to undo
    expect(await svc.isBlockedEitherWay('rider-1', 'driver-1')).toBe(true);
    await svc.unblock('rider-1', 'driver-1');
    expect(await svc.isBlockedEitherWay('rider-1', 'driver-1')).toBe(false);
  });

  it('refuses outsiders, unknown trips and trips with no driver', async () => {
    await expect(svc.blockFromTrip('someone', 'trip-1')).rejects.toBeInstanceOf(ForbiddenException);
    prisma.trip.findUnique.mockResolvedValueOnce(null);
    await expect(svc.blockFromTrip('rider-1', 'nope')).rejects.toBeInstanceOf(NotFoundException);
    prisma.trip.findUnique.mockResolvedValueOnce({ riderId: 'rider-1', driverId: null });
    await expect(svc.blockFromTrip('rider-1', 'trip-2')).rejects.toBeInstanceOf(BadRequestException);
  });
});
