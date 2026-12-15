import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  UnauthorizedException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import { AuthService } from './auth.service';

/**
 * Unit tests for AuthService with hand-rolled mocks (no Nest DI container).
 * Redis is simulated with an in-memory Map so the OTP round-trip is real.
 */
function sha256(input: string): string {
  return createHash('sha256').update(input).digest('hex');
}

describe('AuthService', () => {
  let service: AuthService;
  let store: Map<string, string>;
  let counters: Map<string, number>;
  let sentOtp: { phone: string; code: string } | null;

  const prisma = {
    user: {
      upsert: jest.fn(
        async ({
          where,
          create,
        }: {
          where: { phone?: string; email?: string };
          create: { role?: string };
        }) => ({
        id: 'user-1',
        phone: where.phone ?? null,
        email: where.email ?? null,
        fullName: null,
        photoUrl: null,
        role: create.role ?? 'rider',
        ratingAvg: 5,
        ratingCount: 0,
      })),
      findUniqueOrThrow: jest.fn(),
      findUnique: jest.fn(),
    },
    refreshToken: {
      create: jest.fn(async () => ({ id: 'rt-1' })),
      deleteMany: jest.fn(async () => ({ count: 0 })),
      findFirst: jest.fn(),
      updateMany: jest.fn(async () => ({ count: 1 })),
    },
  };

  const redis = {
    get: jest.fn(async (k: string) => store.get(k) ?? null),
    setEx: jest.fn(async (k: string, v: string) => {
      store.set(k, v);
    }),
    del: jest.fn(async (k: string) => {
      store.delete(k);
    }),
    incrWithTtl: jest.fn(async (k: string) => {
      const next = (counters.get(k) ?? 0) + 1;
      counters.set(k, next);
      return next;
    }),
  };

  const jwt = {
    signAsync: jest.fn(async (payload: object) => `signed:${JSON.stringify(payload)}`),
    verifyAsync: jest.fn(),
  };

  const config = {
    get: jest.fn((key: string) => {
      switch (key) {
        case 'otp':
          return otpCfg;
        case 'jwt':
          return {
            accessSecret: 'a',
            refreshSecret: 'r',
            accessTtl: '15m',
            refreshTtlDays: 30,
          };
        case 'nodeEnv':
          return 'development';
        case 'loginChannels':
          return channels;
        case 'emailOtpDevEcho':
          return emailEcho;
        case 'adminEmails':
          return ['boss@example.com'];
        case 'adminPhones':
          return ['+15550000001'];
        default:
          return undefined;
      }
    }),
  };

  let channels: string[];
  let otpCfg: Record<string, unknown>;
  let emailEcho: boolean;
  let sentEmail: { to: string; code: string } | null;
  let emailFails: boolean;
  const email = {
    sendSignInCode: jest.fn(async (to: string, code: string) => {
      if (emailFails) throw new Error('smtp down');
      sentEmail = { to, code };
    }),
  };

  const sms = {
    sendOtp: jest.fn(async (phone: string, code: string) => {
      sentOtp = { phone, code };
    }),
  };

  beforeEach(() => {
    store = new Map();
    counters = new Map();
    sentOtp = null;
    sentEmail = null;
    emailFails = false;
    channels = ['email', 'phone'];
    emailEcho = true;
    otpCfg = { ttlSeconds: 300, length: 6, maxAttempts: 5, devEcho: true };
    prisma.user.findUnique.mockResolvedValue(null);
    jest.clearAllMocks();
    service = new AuthService(
      prisma as never,
      redis as never,
      jwt as never,
      config as never,
      sms as never,
      email as never,
    );
  });

  describe('email sign-in', () => {
    it('emails a code, echoes it only in dev, and signs in by email', async () => {
      const res = await service.requestEmailOtp('  Rider@Example.COM ');
      expect(sentEmail).toEqual({ to: 'rider@example.com', code: res.devCode });
      expect(res.devCode).toMatch(/^\d{6}$/);

      const out = await service.verifyEmailOtp('rider@example.com', res.devCode!);
      expect(prisma.user.upsert).toHaveBeenCalledWith(
        expect.objectContaining({ where: { email: 'rider@example.com' } }),
      );
      expect(out.user.email).toBe('rider@example.com');
      expect(out.user.phone).toBeNull();
      expect(out.accessToken).toBeTruthy();
    });

    it('never echoes the code with a real email provider', async () => {
      emailEcho = false;
      const res = await service.requestEmailOtp('a@b.co');
      expect(res.devCode).toBeUndefined();
      expect(sentEmail?.code).toMatch(/^\d{6}$/);
    });

    it('rejects a wrong code and burns the code after too many attempts', async () => {
      await service.requestEmailOtp('a@b.co');
      await expect(service.verifyEmailOtp('a@b.co', '000000')).rejects.toThrow(
        BadRequestException,
      );
      for (let i = 0; i < 4; i++) {
        await service.verifyEmailOtp('a@b.co', '000000').catch(() => undefined);
      }
      await expect(service.verifyEmailOtp('a@b.co', sentEmail!.code)).rejects.toThrow(
        HttpException,
      );
    });

    it('a code issued to one address does not sign in another', async () => {
      await service.requestEmailOtp('a@b.co');
      await expect(service.verifyEmailOtp('c@d.co', sentEmail!.code)).rejects.toThrow(
        /expired or not requested/i,
      );
    });

    it('rate-limits code requests per address', async () => {
      for (let i = 0; i < 5; i++) await service.requestEmailOtp('a@b.co');
      await expect(service.requestEmailOtp('A@B.co')).rejects.toThrow(/too many/i);
    });

    it('reports a failed email and leaves no usable code behind', async () => {
      emailFails = true;
      await expect(service.requestEmailOtp('a@b.co')).rejects.toThrow(/couldn't send/i);
      expect([...store.keys()].some((k) => k.startsWith('otp:email:'))).toBe(false);
    });

    it('promotes ADMIN_EMAILS to admin', async () => {
      const res = await service.requestEmailOtp('Boss@Example.com');
      const out = await service.verifyEmailOtp('boss@example.com', res.devCode!);
      expect(out.user.role).toBe('admin');
    });

    it('LOGIN_CHANNELS switches each method off', async () => {
      channels = ['email'];
      await expect(service.requestOtp('+10000000000')).rejects.toThrow(ForbiddenException);
      await expect(service.verifyOtp('+10000000000', '123456')).rejects.toThrow(
        ForbiddenException,
      );
      channels = ['phone'];
      await expect(service.requestEmailOtp('a@b.co')).rejects.toThrow(ForbiddenException);
    });
  });

  describe('requestOtp', () => {
    it('generates a 6-digit code, stores its hash, and sends it', async () => {
      const res = await service.requestOtp('+19876543210');

      expect(sentOtp).not.toBeNull();
      expect(sentOtp!.code).toMatch(/^\d{6}$/);
      // Dev mode echoes the code back.
      expect(res.devCode).toBe(sentOtp!.code);
      // Stored value is the hash, never the plaintext.
      expect(store.get('otp:+19876543210')).toBe(sha256(sentOtp!.code));
    });

    describe('over the public edge', () => {
      const get = config.get as jest.Mock;
      const original = get.getMockImplementation();
      afterEach(() => get.mockImplementation(original));
      const withEcho = (phones: string[]) =>
        get.mockImplementation((key: string) => {
          if (key === 'otp') {
            return { ttlSeconds: 300, length: 6, maxAttempts: 5, devEcho: true, publicEchoPhones: phones };
          }
          if (key === 'adminPhones') return ['+19900000001'];
          return undefined;
        });

      it('shows the code only for listed numbers', async () => {
        withEcho(['+919000000001']);
        expect((await service.requestOtp('+919000000001', true)).devCode).toMatch(/^\d{6}$/);
        expect((await service.requestOtp('+919812345678', true)).devCode).toBeUndefined();
      });

      it('"*" shows it for any number — except the admin\'s', async () => {
        withEcho(['*']);
        expect((await service.requestOtp('+919812345678', true)).devCode).toMatch(/^\d{6}$/);
        expect((await service.requestOtp('+19900000001', true)).devCode).toBeUndefined();
      });
    });

    it('rate-limits after 5 requests in the window', async () => {
      for (let i = 0; i < 5; i++) {
        await service.requestOtp('+11111111111');
      }
      await expect(service.requestOtp('+11111111111')).rejects.toThrow(
        /too many otp requests/i,
      );
    });
  });

  describe('verifyOtp', () => {
    it('accepts the correct code, upserts the user, and issues tokens', async () => {
      const { devCode } = await service.requestOtp('+19876543210');
      const result = await service.verifyOtp('+19876543210', devCode!);

      expect(result.user.phone).toBe('+19876543210');
      expect(result.accessToken).toContain('signed:');
      expect(result.refreshToken).toContain('signed:');
      expect(prisma.refreshToken.create).toHaveBeenCalledTimes(1);
      // OTP is burned after success.
      expect(store.get('otp:+19876543210')).toBeUndefined();
    });

    it('rejects an incorrect code', async () => {
      const { devCode } = await service.requestOtp('+19876543210');
      const wrong = devCode === '0000' ? '1111' : '0000';
      await expect(service.verifyOtp('+19876543210', wrong)).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });

    it('rejects when no OTP was requested', async () => {
      await expect(service.verifyOtp('+10000000000', '1234')).rejects.toThrow(
        /expired or not requested/i,
      );
    });
  });

  describe('refresh', () => {
    const future = new Date(Date.now() + 60_000);
    const activeUser = { id: 'user-1', role: 'rider', isActive: true };

    beforeEach(() => {
      jwt.verifyAsync.mockResolvedValue({ sub: 'user-1', jti: 'j1' });
      prisma.user.findUnique.mockResolvedValue(activeUser);
      prisma.refreshToken.updateMany.mockResolvedValue({ count: 1 });
    });

    it('rotates a valid token: conditional revoke, then a new pair', async () => {
      prisma.refreshToken.findFirst.mockResolvedValue({
        id: 'rt-old', revoked: false, expiresAt: future,
      });
      const tokens = await service.refresh('old');
      expect(tokens.accessToken).toContain('signed:');
      // The revoke is conditional on revoked:false so a concurrent refresh can't
      // also succeed.
      expect(prisma.refreshToken.updateMany).toHaveBeenCalledWith({
        where: { id: 'rt-old', revoked: false },
        data: { revoked: true },
      });
      expect(prisma.refreshToken.create).toHaveBeenCalledTimes(1);
      // Expired rows for this user are pruned opportunistically.
      expect(prisma.refreshToken.deleteMany).toHaveBeenCalledWith({
        where: { userId: 'user-1', expiresAt: { lt: expect.any(Date) } },
      });
    });

    it('replaying a revoked token revokes ALL of the user\'s tokens (reuse detection)', async () => {
      prisma.refreshToken.findFirst.mockResolvedValue({
        id: 'rt-old', revoked: true, expiresAt: future,
      });
      await expect(service.refresh('replayed')).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
      expect(prisma.refreshToken.updateMany).toHaveBeenCalledWith({
        where: { userId: 'user-1', revoked: false },
        data: { revoked: true },
      });
      expect(prisma.refreshToken.create).not.toHaveBeenCalled();
    });

    it('losing the concurrent-claim race is treated as reuse', async () => {
      prisma.refreshToken.findFirst.mockResolvedValue({
        id: 'rt-old', revoked: false, expiresAt: future,
      });
      // First updateMany = the conditional claim → someone else got there.
      prisma.refreshToken.updateMany
        .mockResolvedValueOnce({ count: 0 })
        .mockResolvedValueOnce({ count: 2 });
      await expect(service.refresh('raced')).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
      expect(prisma.refreshToken.updateMany).toHaveBeenNthCalledWith(2, {
        where: { userId: 'user-1', revoked: false },
        data: { revoked: true },
      });
      expect(prisma.refreshToken.create).not.toHaveBeenCalled();
    });

    it('rejects an expired token without issuing', async () => {
      prisma.refreshToken.findFirst.mockResolvedValue({
        id: 'rt-old', revoked: false, expiresAt: new Date(Date.now() - 1000),
      });
      await expect(service.refresh('expired')).rejects.toThrow(/expired or revoked/i);
      expect(prisma.refreshToken.create).not.toHaveBeenCalled();
    });

    it('rejects a deactivated user even with a valid token', async () => {
      prisma.refreshToken.findFirst.mockResolvedValue({
        id: 'rt-old', revoked: false, expiresAt: future,
      });
      prisma.user.findUnique.mockResolvedValue({ ...activeUser, isActive: false });
      await expect(service.refresh('ok')).rejects.toThrow(/not active/i);
      expect(prisma.refreshToken.create).not.toHaveBeenCalled();
    });

    it('rejects a token whose signature does not verify', async () => {
      jwt.verifyAsync.mockRejectedValue(new Error('bad sig'));
      await expect(service.refresh('garbage')).rejects.toThrow(/invalid refresh token/i);
      expect(prisma.refreshToken.findFirst).not.toHaveBeenCalled();
    });
  });

  describe('logout', () => {
    it('revokes only the presented token when one is given', async () => {
      prisma.refreshToken.updateMany.mockResolvedValue({ count: 1 });
      const res = await service.logout('user-1', 'the-token');
      expect(res).toEqual({ ok: true, revoked: 1 });
      expect(prisma.refreshToken.updateMany).toHaveBeenCalledWith({
        where: { userId: 'user-1', tokenHash: sha256('the-token'), revoked: false },
        data: { revoked: true },
      });
    });

    it('revokes every token (all devices) when no token is given', async () => {
      prisma.refreshToken.updateMany.mockResolvedValue({ count: 3 });
      const res = await service.logout('user-1');
      expect(res.revoked).toBe(3);
      expect(prisma.refreshToken.updateMany).toHaveBeenCalledWith({
        where: { userId: 'user-1', revoked: false },
        data: { revoked: true },
      });
    });
  });

  describe('store-review login', () => {
    const review = (extra: Record<string, unknown> = {}) => {
      otpCfg = {
        ...otpCfg,
        reviewEmails: ['review@fairsvia.test'],
        reviewPhones: ['+15550000099'],
        reviewCode: '424242',
        ...extra,
      };
    };

    it('email: sends nothing, echoes nothing, accepts the fixed code', async () => {
      review();
      const res = await service.requestEmailOtp('Review@FAIRSVIA.test');
      expect(sentEmail).toBeNull();
      expect(res.devCode).toBeUndefined();
      const out = await service.verifyEmailOtp('review@fairsvia.test', '424242');
      expect(out.user.email).toBe('review@fairsvia.test');
    });

    it('phone: sends no SMS and accepts the fixed code', async () => {
      review();
      const res = await service.requestOtp('+15550000099');
      expect(sentOtp).toBeNull();
      expect(res.devCode).toBeUndefined();
      const out = await service.verifyOtp('+15550000099', '424242');
      expect(out.user.phone).toBe('+15550000099');
    });

    it('is still attempt-limited: a wrong code is refused', async () => {
      review();
      await service.requestEmailOtp('review@fairsvia.test');
      await expect(service.verifyEmailOtp('review@fairsvia.test', '000000')).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });

    it('is still rate-limited', async () => {
      review();
      for (let i = 0; i < 5; i++) await service.requestEmailOtp('review@fairsvia.test');
      await expect(service.requestEmailOtp('review@fairsvia.test')).rejects.toBeInstanceOf(
        HttpException,
      );
    });

    it('other accounts still get a real, random code', async () => {
      review();
      const res = await service.requestEmailOtp('someone@example.com');
      expect(sentEmail?.to).toBe('someone@example.com');
      expect(sentEmail?.code).not.toBe('424242');
      expect(res.devCode).toBe(sentEmail?.code);
    });

    it('never applies to an admin (env list or database role)', async () => {
      review({ reviewEmails: ['boss@example.com', 'promoted@example.com'], reviewPhones: ['+15550000001'] });
      await service.requestEmailOtp('boss@example.com');
      expect(sentEmail?.to).toBe('boss@example.com'); // a real code was sent instead
      await service.requestOtp('+15550000001');
      expect(sentOtp?.phone).toBe('+15550000001');
      prisma.user.findUnique.mockResolvedValue({ role: 'admin' });
      await service.requestEmailOtp('promoted@example.com');
      expect(email.sendSignInCode).toHaveBeenLastCalledWith('promoted@example.com', expect.any(String), 5);
    });

    it('is off when the code is the wrong length', async () => {
      review({ reviewCode: '1234' });
      await service.requestEmailOtp('review@fairsvia.test');
      expect(sentEmail?.to).toBe('review@fairsvia.test');
    });
  });
});
