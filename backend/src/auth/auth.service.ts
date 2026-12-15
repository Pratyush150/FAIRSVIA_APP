import {
  Injectable,
  Inject,
  Logger,
  BadRequestException,
  UnauthorizedException,
  ForbiddenException,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { UserRole } from '@prisma/client';
import { createHash, randomInt, randomUUID } from 'node:crypto';
import { PrismaService } from '../common/prisma/prisma.service';
import { RedisService } from '../common/redis/redis.service';
import { SMS_PROVIDER, SmsProvider } from './sms/sms-provider.interface';
import { EmailService } from '../email/email.service';

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
}

export interface AuthResult extends AuthTokens {
  user: PublicUser;
}

export interface PublicUser {
  id: string;
  phone: string | null;
  email: string | null;
  fullName: string | null;
  photoUrl: string | null;
  role: string;
  ratingAvg: number;
  ratingCount: number;
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    @Inject(SMS_PROVIDER) private readonly sms: SmsProvider,
    private readonly email: EmailService,
  ) {}

  /** Refuse a sign-in method that LOGIN_CHANNELS has switched off. */
  private assertChannel(channel: 'email' | 'phone'): void {
    const channels = this.config.get<string[]>('loginChannels') ?? ['email', 'phone'];
    if (!channels.includes(channel)) {
      throw new ForbiddenException(
        channel === 'phone'
          ? 'Sign-in by phone is not available. Sign in with your email.'
          : 'Sign-in by email is not available.',
      );
    }
  }

  /** Emails compare case-insensitively: one stored form, lowercase + trimmed. */
  static normalizeEmail(email: string): string {
    return email.trim().toLowerCase();
  }

  /** Redis keys for an email sign-in live under their own prefix. */
  private emailKey(email: string): string {
    return `email:${email}`;
  }

  /**
   * Email sign-in, step 1: generate a code and email it. Rate-limited per
   * address exactly like the phone flow. The code is echoed back only with the
   * mock email provider outside production (tests / local dev).
   */
  async requestEmailOtp(rawEmail: string): Promise<{ requestId: string; devCode?: string }> {
    this.assertChannel('email');
    const email = AuthService.normalizeEmail(rawEmail);
    const key = this.emailKey(email);
    const otpCfg = this.config.get<{ ttlSeconds: number; length: number }>('otp')!;

    const attempts = await this.redis.incrWithTtl(this.otpRateKey(key), otpCfg.ttlSeconds);
    if (attempts > 5) {
      throw new HttpException(
        'Too many code requests. Try again later.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    // Store-review account: the fixed code from the review notes, no email
    // (the inbox isn't one the reviewer can read). Rate- and attempt-limited
    // like any other sign-in; the code is never echoed.
    const review = await this.reviewCodeFor('email', email);
    const code = review ?? this.generateNumericCode(otpCfg.length);
    await this.redis.setEx(this.otpKey(key), this.sha256(code), otpCfg.ttlSeconds);
    await this.redis.del(this.otpAttemptsKey(key));
    if (review) {
      this.logger.log(`sign-in code for store-review account ${email}: fixed code, no email sent`);
      return { requestId: randomUUID() };
    }

    try {
      await this.email.sendSignInCode(email, code, Math.round(otpCfg.ttlSeconds / 60));
    } catch (e) {
      // Nothing was delivered: drop the code so it can't be guessed at, and
      // tell the person rather than leaving them waiting for an email.
      await this.redis.del(this.otpKey(key));
      this.logger.error(`sign-in email to ${email} failed: ${(e as Error).message}`);
      throw new HttpException(
        "We couldn't send the email. Check the address and try again.",
        HttpStatus.BAD_GATEWAY,
      );
    }

    const requestId = randomUUID();
    const echo = this.config.get<boolean>('emailOtpDevEcho') ?? false;
    return echo ? { requestId, devCode: code } : { requestId };
  }

  /** Email sign-in, step 2: verify the code; create the account on first sign-in. */
  async verifyEmailOtp(rawEmail: string, code: string): Promise<AuthResult> {
    this.assertChannel('email');
    const email = AuthService.normalizeEmail(rawEmail);
    await this.consumeCode(this.emailKey(email), code);

    // Bootstrap: emails listed in ADMIN_EMAILS get (and keep) the admin role.
    const isAdmin = (this.config.get<string[]>('adminEmails') ?? []).includes(email);
    const user = await this.prisma.user.upsert({
      where: { email },
      create: { email, role: isAdmin ? UserRole.admin : undefined },
      update: isAdmin ? { role: UserRole.admin } : {},
    });

    const tokens = await this.issueTokens(user.id, user.role);
    return { ...tokens, user: this.toPublicUser(user) };
  }

  /**
   * Check a code against the stored hash, counting wrong attempts; burn it on
   * success. Shared by the phone and email flows.
   */
  private async consumeCode(key: string, code: string): Promise<void> {
    const otpCfg = this.config.get<{ maxAttempts: number }>('otp')!;
    const storedHash = await this.redis.get(this.otpKey(key));
    if (!storedHash) {
      throw new BadRequestException('Code expired or not requested. Request a new code.');
    }

    const attempts = await this.redis.incrWithTtl(this.otpAttemptsKey(key), 300);
    if (attempts > otpCfg.maxAttempts) {
      await this.redis.del(this.otpKey(key));
      throw new HttpException(
        'Too many incorrect attempts. Request a new code.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    if (this.sha256(code) !== storedHash) {
      throw new BadRequestException('Incorrect code.');
    }

    await this.redis.del(this.otpKey(key));
    await this.redis.del(this.otpAttemptsKey(key));
  }

  private sha256(input: string): string {
    return createHash('sha256').update(input).digest('hex');
  }

  private otpKey(phone: string): string {
    return `otp:${phone}`;
  }

  private otpAttemptsKey(phone: string): string {
    return `otp:attempts:${phone}`;
  }

  private otpRateKey(phone: string): string {
    return `otp:rate:${phone}`;
  }

  /** Step 1: generate + "send" an OTP. Rate-limited per phone. */
  async requestOtp(
    phone: string,
    viaPublicEdge = false,
  ): Promise<{ requestId: string; devCode?: string }> {
    this.assertChannel('phone');
    const otpCfg = this.config.get<{
      ttlSeconds: number;
      length: number;
      devEcho: boolean;
      publicEchoPhones?: string[];
    }>('otp')!;

    // Rate limit: at most 5 requests per OTP TTL window per phone.
    const attempts = await this.redis.incrWithTtl(this.otpRateKey(phone), otpCfg.ttlSeconds);
    if (attempts > 5) {
      throw new HttpException(
        'Too many OTP requests. Try again later.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const review = await this.reviewCodeFor('phone', phone);
    const code = review ?? this.generateNumericCode(otpCfg.length);
    await this.redis.setEx(this.otpKey(phone), this.sha256(code), otpCfg.ttlSeconds);
    await this.redis.del(this.otpAttemptsKey(phone));
    if (review) {
      this.logger.log(`OTP for store-review account ${phone}: fixed code, no SMS sent`);
      return { requestId: randomUUID() };
    }

    await this.sms.sendOtp(phone, code);

    const requestId = randomUUID();
    // Echo the code back only when explicitly allowed (mock provider + non-prod)
    // so tests can log in without reading logs; never in production.
    // Over the public edge, only the pilot's demo accounts get it.
    // "*" in the list = every number except the admin's (pilot testers use
    // their own phones; nobody can read the admin's code from the internet).
    const allowed = otpCfg.publicEchoPhones ?? [];
    const admins = this.config.get<string[]>('adminPhones') ?? [];
    const echo =
      otpCfg.devEcho &&
      (!viaPublicEdge ||
        allowed.includes(phone) ||
        (allowed.includes('*') && !admins.includes(phone)));
    return echo ? { requestId, devCode: code } : { requestId };
  }

  /** The fixed review code for this email/phone, or null when it is not a
   *  store-review account (or the feature is off or misconfigured). */
  private async reviewCodeFor(kind: 'email' | 'phone', id: string): Promise<string | null> {
    const otpCfg = this.config.get<{
      length: number;
      reviewEmails?: string[];
      reviewPhones?: string[];
      reviewCode?: string;
    }>('otp')!;
    const list = (kind === 'email' ? otpCfg.reviewEmails : otpCfg.reviewPhones) ?? [];
    const code = otpCfg.reviewCode ?? '';
    if (!code || !list.includes(id)) return null;
    if (!new RegExp(`^\\d{${otpCfg.length}}$`).test(code)) {
      this.logger.warn(`REVIEW_LOGIN_CODE must be ${otpCfg.length} digits; review login disabled`);
      return null;
    }
    // An admin must never be reachable with a code printed in a store
    // listing's review notes: not one named in ADMIN_*, nor one promoted in
    // the database.
    const admins = this.config.get<string[]>(kind === 'email' ? 'adminEmails' : 'adminPhones') ?? [];
    if (admins.includes(id)) return null;
    const existing = await this.prisma.user.findUnique({
      where: kind === 'email' ? { email: id } : { phone: id },
      select: { role: true },
    });
    if (existing?.role === UserRole.admin) return null;
    return code;
  }

  private generateNumericCode(length: number): string {
    let code = '';
    for (let i = 0; i < length; i++) {
      code += randomInt(0, 10).toString();
    }
    return code;
  }

  /** Step 2: verify the OTP; create the user on first login; issue tokens. */
  async verifyOtp(phone: string, code: string): Promise<AuthResult> {
    this.assertChannel('phone');
    await this.consumeCode(phone, code);

    // Bootstrap: phones listed in ADMIN_PHONES get (and keep) the admin role.
    const adminPhones = this.config.get<string[]>('adminPhones') ?? [];
    const isAdmin = adminPhones.includes(phone);
    const user = await this.prisma.user.upsert({
      where: { phone },
      create: { phone, role: isAdmin ? UserRole.admin : undefined },
      update: isAdmin ? { role: UserRole.admin } : {},
    });

    const tokens = await this.issueTokens(user.id, user.role);
    return { ...tokens, user: this.toPublicUser(user) };
  }

  /**
   * Rotate a refresh token: verify, revoke old, issue a new pair.
   *
   * Reuse detection: a refresh token is single-use. If a token that was already
   * rotated (revoked) is presented again, either the legitimate client replayed
   * it after a lost response or an attacker copied it — we can't tell which, so
   * every refresh token of that user is revoked and both parties must log in
   * again. The revoke is a conditional `updateMany` so two concurrent refreshes
   * with the same token can't both win the race.
   */
  async refresh(refreshToken: string): Promise<AuthTokens> {
    const jwtCfg = this.config.get<{ refreshSecret: string }>('jwt')!;
    let payload: { sub: string; jti: string };
    try {
      payload = await this.jwt.verifyAsync(refreshToken, { secret: jwtCfg.refreshSecret });
    } catch {
      throw new UnauthorizedException('Invalid refresh token.');
    }

    const tokenHash = this.sha256(refreshToken);
    const record = await this.prisma.refreshToken.findFirst({
      where: { tokenHash, userId: payload.sub },
    });
    if (!record) {
      throw new UnauthorizedException('Refresh token expired or revoked.');
    }
    if (record.revoked) {
      // A rotated token presented again is usually NOT theft: the client's
      // refresh reply was lost (dead zone, app suspended mid-request) and it
      // retried with the only token it still has. Replay the pair we issued
      // for it, so a flaky network never logs anyone out. Outside that short
      // window it is treated as reuse.
      const replay = await this.replayRotation<AuthTokens>(tokenHash);
      if (replay) return replay;
      await this.onRefreshTokenReuse(payload.sub, record.id);
    }
    if (record.expiresAt < new Date()) {
      throw new UnauthorizedException('Refresh token expired or revoked.');
    }

    // Rotation: atomically claim the token. count === 0 means another request
    // revoked it between our read and this write — treat that as reuse too.
    const claimed = await this.prisma.refreshToken.updateMany({
      where: { id: record.id, revoked: false },
      data: { revoked: true },
    });
    if (claimed.count === 0) {
      // Another in-flight refresh won the race a moment ago; hand this caller
      // the same pair rather than logging the device out.
      const replay = await this.replayRotation<AuthTokens>(tokenHash);
      if (replay) return replay;
      await this.onRefreshTokenReuse(payload.sub, record.id);
    }

    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      select: { id: true, role: true, isActive: true },
    });
    if (!user || !user.isActive) {
      throw new UnauthorizedException('Account is not active.');
    }
    const issued = await this.issueTokens(user.id, user.role);
    // Remember what this token rotated into, briefly, so a retry of the same
    // request gets the same answer instead of a forced logout.
    await this.rememberRotation(tokenHash, issued);
    return issued;
  }

  /** How long a rotated refresh token can be replayed by its own client. */
  private static readonly rotationReplayTtlS = 120;

  private rotationKey(tokenHash: string): string {
    return `auth:rotated:${tokenHash}`;
  }

  private async rememberRotation(
    tokenHash: string,
    issued: unknown,
  ): Promise<void> {
    try {
      await this.redis.setEx(
        this.rotationKey(tokenHash),
        JSON.stringify(issued),
        AuthService.rotationReplayTtlS,
      );
    } catch {
      // Best effort: without it the caller simply falls back to reuse handling.
    }
  }

  private async replayRotation<T>(tokenHash: string): Promise<T | null> {
    try {
      const raw = await this.redis.client.get(this.rotationKey(tokenHash));
      return raw ? (JSON.parse(raw) as T) : null;
    } catch {
      return null;
    }
  }

  /** Revoke every refresh token for the user and reject the request. */
  private async onRefreshTokenReuse(userId: string, tokenId: string): Promise<never> {
    const res = await this.prisma.refreshToken.updateMany({
      where: { userId, revoked: false },
      data: { revoked: true },
    });
    this.logger.warn(
      `Refresh token reuse detected for user ${userId} (token ${tokenId}); ` +
        `revoked ${res.count} active token(s).`,
    );
    throw new UnauthorizedException('Refresh token expired or revoked.');
  }

  /**
   * Sign out: revoke the presented refresh token (if the body carries one and
   * it belongs to the caller) or, with no token, every refresh token the caller
   * has — i.e. sign out of all devices. Access tokens stay valid until they
   * expire (≤15 min); the JwtStrategy's per-request DB check covers deactivation.
   */
  async logout(
    userId: string,
    refreshToken?: string,
  ): Promise<{ ok: true; revoked: number }> {
    const where = refreshToken
      ? { userId, tokenHash: this.sha256(refreshToken), revoked: false }
      : { userId, revoked: false };
    const res = await this.prisma.refreshToken.updateMany({
      where,
      data: { revoked: true },
    });
    return { ok: true, revoked: res.count };
  }

  /** Sign an access JWT and a rotating refresh JWT (hash persisted for revocation). */
  private async issueTokens(userId: string, role: string): Promise<AuthTokens> {
    const jwtCfg = this.config.get<{
      accessSecret: string;
      refreshSecret: string;
      accessTtl: string;
      refreshTtlDays: number;
    }>('jwt')!;

    const jti = randomUUID();
    // expiresIn accepts a vercel/ms string ('15m', '30d') or seconds; cast the
    // config strings to satisfy @nestjs/jwt's narrow StringValue typing.
    const accessToken = await this.jwt.signAsync(
      { sub: userId, role },
      { secret: jwtCfg.accessSecret, expiresIn: jwtCfg.accessTtl as unknown as number },
    );
    const refreshToken = await this.jwt.signAsync(
      { sub: userId, jti },
      {
        secret: jwtCfg.refreshSecret,
        expiresIn: `${jwtCfg.refreshTtlDays}d` as unknown as number,
      },
    );

    const expiresAt = new Date(Date.now() + jwtCfg.refreshTtlDays * 24 * 60 * 60 * 1000);
    await this.prisma.refreshToken.create({
      data: { userId, tokenHash: this.sha256(refreshToken), expiresAt },
    });
    // Opportunistic cleanup (there is no scheduler in this codebase): drop this
    // user's tokens whose JWT has already expired. Revoked-but-unexpired rows
    // are kept on purpose — they're what makes reuse detection possible.
    await this.prisma.refreshToken
      .deleteMany({ where: { userId, expiresAt: { lt: new Date() } } })
      .catch((e) => this.logger.warn(`refresh-token cleanup failed: ${e}`));

    return { accessToken, refreshToken };
  }

  private toPublicUser(user: {
    id: string;
    phone: string | null;
    email: string | null;
    fullName: string | null;
    photoUrl: string | null;
    role: string;
    ratingAvg: unknown;
    ratingCount: number;
  }): PublicUser {
    return {
      id: user.id,
      phone: user.phone,
      email: user.email,
      fullName: user.fullName,
      photoUrl: user.photoUrl,
      role: user.role,
      ratingAvg: Number(user.ratingAvg),
      ratingCount: user.ratingCount,
    };
  }
}
