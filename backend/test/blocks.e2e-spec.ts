import { INestApplication, RequestMethod, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/common/prisma/prisma.service';
import { RedisService } from '../src/common/redis/redis.service';
import { BlocksService } from '../src/blocks/blocks.service';

/** Report a chat and block the other person (Play UGC policy), over HTTP. */
describe('Chat reports and blocking (e2e)', () => {
  let app: INestApplication;
  let server: ReturnType<INestApplication['getHttpServer']>;
  let prisma: PrismaService;
  let redis: RedisService;
  const userIds: string[] = [];

  const login = async (phone: string) => {
    await redis.del(`otp:rate:${phone}`);
    const r1 = await request(server).post('/api/v1/auth/otp/request').send({ phone });
    const r2 = await request(server)
      .post('/api/v1/auth/otp/verify')
      .send({ phone, code: r1.body.devCode });
    expect(r2.status).toBe(200);
    userIds.push(r2.body.user.id);
    return { auth: { Authorization: `Bearer ${r2.body.accessToken}` }, id: r2.body.user.id as string };
  };
  const phone = () => `+1997${Math.floor(1e6 + Math.random() * 8e6)}`;
  const trip = (riderId: string, driverId: string, status = 'accepted') =>
    prisma.trip.create({
      data: {
        riderId,
        driverId,
        status: status as never,
        acceptedAt: new Date(),
        pickupLat: 25.76,
        pickupLng: -80.19,
        dropoffLat: 25.77,
        dropoffLng: -80.19,
      },
    });

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1', { exclude: [{ path: 'metrics', method: RequestMethod.GET }] });
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    server = app.getHttpServer();
    prisma = app.get(PrismaService);
    redis = app.get(RedisService);
  });

  afterAll(async () => {
    await prisma.userBlock.deleteMany({
      where: { OR: [{ blockerId: { in: userIds } }, { blockedId: { in: userIds } }] },
    });
    await prisma.supportTicket.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.trip.deleteMany({ where: { riderId: { in: userIds } } });
    await prisma.driverProfile.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await app.close();
  }, 60_000);

  it('reporting a chat files a safety ticket with the transcript', async () => {
    const rider = await login(phone());
    const driver = await login(phone());
    const t = await trip(rider.id, driver.id);
    await request(server)
      .post(`/api/v1/trips/${t.id}/messages`)
      .set(driver.auth)
      .send({ text: 'send me your number' })
      .expect(201);

    const res = await request(server)
      .post(`/api/v1/trips/${t.id}/messages/report`)
      .set(rider.auth)
      .send({ reason: 'harassment', note: 'kept messaging' });
    expect(res.status).toBe(201);
    expect(res.body.blocked).toBe(false);

    const ticket = await prisma.supportTicket.findUnique({
      where: { id: res.body.ticketId },
      include: { messages: true },
    });
    expect(ticket?.category).toBe('safety');
    expect(ticket?.tripId).toBe(t.id);
    expect(ticket?.messages[0].body).toContain('Driver: send me your number');
    expect(ticket?.messages[0].body).toContain('Note: kept messaging');
  });

  it('rejects an unknown reason and outsiders', async () => {
    const rider = await login(phone());
    const driver = await login(phone());
    const outsider = await login(phone());
    const t = await trip(rider.id, driver.id);
    await request(server)
      .post(`/api/v1/trips/${t.id}/messages/report`)
      .set(rider.auth)
      .send({ reason: 'bad-reason' })
      .expect(400);
    await request(server)
      .post(`/api/v1/trips/${t.id}/messages/report`)
      .set(outsider.auth)
      .send({ reason: 'spam' })
      .expect(403);
  });

  it('report + block in one step; listed, keeps both apart, and can be undone', async () => {
    const rider = await login(phone());
    const driver = await login(phone());
    await prisma.user.update({ where: { id: driver.id }, data: { fullName: 'Dana Block' } });
    const t = await trip(rider.id, driver.id, 'completed');

    const res = await request(server)
      .post(`/api/v1/trips/${t.id}/messages/report`)
      .set(driver.auth)
      .send({ reason: 'threats', block: true })
      .expect(201);
    expect(res.body.blocked).toBe(true);

    // Blocking works either way round: the rider is kept apart from the driver.
    const blocks = app.get(BlocksService);
    expect(await blocks.keptApart(rider.id)).toEqual(new Set([driver.id]));

    // The rider blocks too, straight from the trip; their list shows the driver.
    await request(server).post(`/api/v1/trips/${t.id}/block`).set(rider.auth).expect(201);
    const list = await request(server).get('/api/v1/users/me/blocks').set(rider.auth).expect(200);
    expect(list.body).toEqual([
      expect.objectContaining({ userId: driver.id, name: 'Dana Block', role: 'driver' }),
    ]);

    // A blocked driver can't be made a favourite.
    await prisma.driverProfile.create({ data: { userId: driver.id } });
    await request(server)
      .post(`/api/v1/drivers/${driver.id}/favorite`)
      .set(rider.auth)
      .expect(409);

    // Each side undoes only their own block.
    await request(server).delete(`/api/v1/users/me/blocks/${driver.id}`).set(rider.auth).expect(200);
    expect(await blocks.isBlockedEitherWay(rider.id, driver.id)).toBe(true); // driver's block stands
    await request(server).delete(`/api/v1/users/me/blocks/${rider.id}`).set(driver.auth).expect(200);
    expect(await blocks.isBlockedEitherWay(rider.id, driver.id)).toBe(false);
  });
});
