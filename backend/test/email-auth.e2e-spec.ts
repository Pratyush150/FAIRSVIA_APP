import { INestApplication, RequestMethod, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/common/prisma/prisma.service';
import { RedisService } from '../src/common/redis/redis.service';
import { EMAIL_PROVIDER, EmailMessage } from '../src/email/email-provider.interface';

/**
 * Email sign-in end to end: the code is read from the email that was "sent"
 * (a capturing provider), never from an echo, so this holds with any
 * EMAIL_PROVIDER configured on the box.
 */
describe('Email sign-in (e2e)', () => {
  let app: INestApplication;
  let server: ReturnType<INestApplication['getHttpServer']>;
  let prisma: PrismaService;
  let redis: RedisService;
  const outbox: EmailMessage[] = [];
  const userIds: string[] = [];

  const address = () => `e2e.${Date.now()}.${Math.floor(Math.random() * 1e6)}@example.test`;
  const codeFor = (to: string) => {
    const msg = [...outbox].reverse().find((m) => m.to === to);
    return msg?.subject.match(/^(\d{6}) /)?.[1];
  };
  const signIn = async (email: string) => {
    await redis.del(`otp:rate:email:${email.toLowerCase()}`);
    const r1 = await request(server).post('/api/v1/auth/email/request').send({ email });
    expect(r1.status).toBe(200);
    const r2 = await request(server)
      .post('/api/v1/auth/email/verify')
      .send({ email, code: codeFor(email.toLowerCase()) });
    expect(r2.status).toBe(200);
    userIds.push(r2.body.user.id);
    return r2.body as {
      accessToken: string;
      user: { id: string; email: string; phone: string | null };
    };
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(EMAIL_PROVIDER)
      .useValue({ send: async (m: EmailMessage) => void outbox.push(m) })
      .compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1', {
      exclude: [{ path: 'metrics', method: RequestMethod.GET }],
    });
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.init();
    server = app.getHttpServer();
    prisma = app.get(PrismaService);
    redis = app.get(RedisService);
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await app.close();
  }, 60_000);

  it('emails a 6-digit code and signs a new account in with no phone', async () => {
    const email = address();
    const out = await signIn(email);
    expect(out.accessToken).toBeTruthy();
    expect(out.user.email).toBe(email);
    expect(out.user.phone).toBeNull();
    const me = await request(server)
      .get('/api/v1/users/me')
      .set('Authorization', `Bearer ${out.accessToken}`);
    expect(me.status).toBe(200);
    expect(me.body.email).toBe(email);
  });

  it('is case-insensitive: the same address in capitals is the same account', async () => {
    const email = address();
    const first = await signIn(email);
    const again = await signIn(email.toUpperCase());
    expect(again.user.id).toBe(first.user.id);
    expect(again.user.email).toBe(email);
  });

  it('rejects a wrong code and an invalid address', async () => {
    const email = address();
    await request(server).post('/api/v1/auth/email/request').send({ email });
    const wrong = await request(server)
      .post('/api/v1/auth/email/verify')
      .send({ email, code: '000000' });
    expect(wrong.status).toBe(400);
    const bad = await request(server)
      .post('/api/v1/auth/email/request')
      .send({ email: 'not-an-email' });
    expect(bad.status).toBe(400);
  });

  it('profile: sign-in email is locked, contact phone can be set and cleared', async () => {
    const email = address();
    const { accessToken } = await signIn(email);
    const auth = { Authorization: `Bearer ${accessToken}` };

    const change = await request(server)
      .patch('/api/v1/users/me')
      .set(auth)
      .send({ email: address() });
    expect(change.status).toBe(400);

    const phone = `+9198${Math.floor(1e7 + Math.random() * 8e7)}`;
    const set = await request(server).patch('/api/v1/users/me').set(auth).send({ phone });
    expect(set.status).toBe(200);
    expect(set.body.phone).toBe(phone);

    const other = await signIn(address());
    const clash = await request(server)
      .patch('/api/v1/users/me')
      .set({ Authorization: `Bearer ${other.accessToken}` })
      .send({ phone });
    expect(clash.status).toBe(409);

    const cleared = await request(server).patch('/api/v1/users/me').set(auth).send({ phone: '' });
    expect(cleared.status).toBe(200);
    expect(cleared.body.phone).toBeNull();
  });
});
