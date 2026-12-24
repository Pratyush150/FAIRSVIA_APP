import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createTransport } from 'nodemailer';
import { signAwsRequest } from '../common/aws/aws-sigv4';

export type ProviderMode = 'real' | 'mock' | 'stub';

type SmtpSettings = { host: string; port: number; secure: boolean; user: string; pass: string; from: string };

export interface ProbeResult {
  key: string;
  feature: string;
  configured: boolean;
  /** true = live call succeeded, false = failed, null = not probed (mock/no key) */
  ok: boolean | null;
  detail: string;
  latencyMs?: number;
}

export interface ProviderStatus {
  /** stable key, e.g. 'maps' */
  key: string;
  /** human feature name */
  feature: string;
  /** which real service would be used */
  service: string;
  mode: ProviderMode;
  /** are the credentials present so the real provider is active? */
  configured: boolean;
  /** true when the real provider is active (not mock/stub) */
  ready: boolean;
  /** env vars the operator sets to turn this real */
  envVars: string[];
  note: string;
}

export interface DiagnosticsSnapshot {
  generatedAt: string;
  summary: { real: number; notReal: number; total: number };
  providers: ProviderStatus[];
}

/**
 * Operator-facing "is every external API wired?" check. After pasting a key
 * into .env and restarting, hit GET /admin/diagnostics to confirm the provider
 * flipped from mock → real. Reports configuration state only — it does NOT make
 * billable calls to the providers (that would cost money on every check); a true
 * end-to-end test is "send yourself an OTP / complete a ride", noted per row.
 */
@Injectable()
export class DiagnosticsService implements OnModuleInit {
  private readonly logger = new Logger('Diagnostics');

  constructor(private readonly config: ConfigService) {}

  onModuleInit(): void {
    // Startup checkpoint: one consolidated line per provider so the logs show
    // exactly what's live on boot.
    for (const p of this.snapshot().providers) {
      const tag = p.ready ? 'REAL' : p.mode.toUpperCase();
      this.logger.log(`[provider] ${p.key.padEnd(11)} → ${tag} (${p.service})`);
    }
  }

  snapshot(): DiagnosticsSnapshot {
    const providers = [
      this.maps(),
      this.payments(),
      this.sms(),
      this.email(),
      this.push(),
      this.background(),
    ];
    const real = providers.filter((p) => p.ready).length;
    return {
      generatedAt: new Date().toISOString(),
      summary: { real, notReal: providers.length - real, total: providers.length },
      providers,
    };
  }

  /**
   * LIVE probe — actually calls each configured provider with a harmless,
   * read-only request and reports OK or the exact error. Safe: it never sends
   * an SMS/email or charges a card. Hit GET /admin/diagnostics/probe whenever
   * something breaks to see instantly which API failed and why.
   */
  async probe(): Promise<{ generatedAt: string; results: ProbeResult[] }> {
    const results: ProbeResult[] = [
      await this.probeMaps(),
      await this.probeStripe(),
    ];
    const aws = await this.probeAws();
    results.push({ ...aws, key: 'sms', feature: 'SMS (Amazon SNS)' });
    results.push(
      this.config.get<string>('emailProvider') === 'smtp'
        ? await this.probeSmtp()
        : { ...aws, key: 'email', feature: 'Email (Amazon SES)' },
    );
    results.push(
      this.configOnly(
        'push',
        'Push (Firebase FCM)',
        this.has(this.config.get<string>('fcmServiceAccountJson')),
      ),
    );
    const checkr = this.config.get<{ apiKey: string }>('checkr');
    results.push(
      this.configOnly('background', 'Background (Checkr)', this.has(checkr?.apiKey)),
    );
    return { generatedAt: new Date().toISOString(), results };
  }

  /** SMTP: connect and log in (transport.verify), never sends a message. */
  private async probeSmtp(): Promise<ProbeResult> {
    const smtp = this.config.get<SmtpSettings>('smtp');
    const feature = 'Email (SMTP)';
    if (!smtp?.host || !smtp.user || !smtp.pass) {
      return { key: 'email', feature, configured: false, ok: null, detail: 'SMTP_* not set' };
    }
    const started = Date.now();
    try {
      await createTransport({
        host: smtp.host,
        port: smtp.port,
        secure: smtp.secure,
        requireTLS: !smtp.secure,
        auth: { user: smtp.user, pass: smtp.pass },
        connectionTimeout: 6000,
      }).verify();
      return {
        key: 'email',
        feature,
        configured: true,
        ok: true,
        detail: `logged in to ${smtp.host}:${smtp.port} as ${smtp.user}`,
        latencyMs: Date.now() - started,
      };
    } catch (e) {
      return {
        key: 'email',
        feature,
        configured: true,
        ok: false,
        detail: (e as Error).message,
        latencyMs: Date.now() - started,
      };
    }
  }

  private configOnly(key: string, feature: string, configured: boolean): ProbeResult {
    return {
      key,
      feature,
      configured,
      ok: null,
      detail: configured
        ? 'configured (real) — live send not probed to avoid side effects'
        : 'mock (no key)',
    };
  }

  private fetchT(url: string, init?: RequestInit): Promise<Response> {
    return fetch(url, { ...init, signal: AbortSignal.timeout(6000) });
  }

  private async probeMaps(): Promise<ProbeResult> {
    const key = this.config.get<string>('googleMapsApiKey');
    if (!this.has(key))
      return { key: 'maps', feature: 'Google Maps', configured: false, ok: null, detail: 'stub/OSM (no key)' };
    const t = Date.now();
    try {
      const d = (await (
        await this.fetchT(
          `https://maps.googleapis.com/maps/api/geocode/json?address=Orlando,FL&key=${key}`,
        )
      ).json()) as { status?: string; error_message?: string };
      const ok = d.status === 'OK';
      return {
        key: 'maps',
        feature: 'Google Maps',
        configured: true,
        ok,
        detail: ok ? 'Geocoding OK' : `${d.status}${d.error_message ? ' — ' + d.error_message : ''}`,
        latencyMs: Date.now() - t,
      };
    } catch (e) {
      return { key: 'maps', feature: 'Google Maps', configured: true, ok: false, detail: (e as Error).message, latencyMs: Date.now() - t };
    }
  }

  private async probeStripe(): Promise<ProbeResult> {
    const key = this.config.get<string>('stripeSecretKey');
    if (!this.has(key))
      return { key: 'payments', feature: 'Stripe', configured: false, ok: null, detail: 'mock (no key)' };
    const t = Date.now();
    try {
      const r = await this.fetchT('https://api.stripe.com/v1/balance', {
        headers: { Authorization: `Bearer ${key}` },
      });
      const d = (await r.json()) as { object?: string; livemode?: boolean; error?: { message?: string } };
      const ok = !!d.object;
      return {
        key: 'payments',
        feature: 'Stripe',
        configured: true,
        ok,
        detail: ok ? `authenticated (livemode=${d.livemode})` : `${d.error?.message ?? 'auth failed'}`,
        latencyMs: Date.now() - t,
      };
    } catch (e) {
      return { key: 'payments', feature: 'Stripe', configured: true, ok: false, detail: (e as Error).message, latencyMs: Date.now() - t };
    }
  }

  /** One AWS creds check (STS GetCallerIdentity) — proves SNS + SES auth. */
  private async probeAws(): Promise<ProbeResult> {
    const aws = this.config.get<{ region: string; accessKeyId: string; secretAccessKey: string }>('aws');
    if (!this.has(aws?.accessKeyId) || !this.has(aws?.secretAccessKey))
      return { key: 'aws', feature: 'AWS', configured: false, ok: null, detail: 'mock (no AWS keys)' };
    const t = Date.now();
    try {
      const signed = signAwsRequest({
        creds: aws!,
        service: 'sts',
        method: 'POST',
        path: '/',
        body: 'Action=GetCallerIdentity&Version=2011-06-15',
        contentType: 'application/x-www-form-urlencoded',
      });
      const txt = await (await this.fetchT(signed.url, { method: 'POST', headers: signed.headers, body: signed.body })).text();
      const arn = /<Arn>(.*?)<\/Arn>/.exec(txt)?.[1];
      const err = /<Message>(.*?)<\/Message>/.exec(txt)?.[1];
      return {
        key: 'aws',
        feature: 'AWS',
        configured: true,
        ok: !!arn,
        detail: arn ? `creds OK (${arn}); delivery needs SES/SNS verification` : `${err ?? 'auth failed'}`,
        latencyMs: Date.now() - t,
      };
    } catch (e) {
      return { key: 'aws', feature: 'AWS', configured: true, ok: false, detail: (e as Error).message, latencyMs: Date.now() - t };
    }
  }

  private has(v: unknown): boolean {
    return typeof v === 'string' && v.trim().length > 0;
  }

  private maps(): ProviderStatus {
    const google = this.has(this.config.get<string>('googleMapsApiKey'));
    const osm =
      this.has(this.config.get<string>('osrmBaseUrl')) &&
      this.has(this.config.get<string>('nominatimBaseUrl'));
    const service = google ? 'Google Maps' : osm ? 'Self-hosted OSM' : 'Stub';
    const mode: ProviderMode = google || osm ? 'real' : 'stub';
    return {
      key: 'maps',
      feature: 'Maps / routing / geocoding',
      service,
      mode,
      configured: google || osm,
      ready: mode === 'real',
      envVars: ['GOOGLE_MAPS_API_KEY', '(or OSRM_BASE_URL + NOMINATIM_BASE_URL)'],
      note: google
        ? 'Using Google. Verify: GET /places/autocomplete returns real results.'
        : osm
          ? 'Using self-hosted OSM (OSRM+Nominatim).'
          : 'STUB straight-line routes — set GOOGLE_MAPS_API_KEY for real maps.',
    };
  }

  private payments(): ProviderStatus {
    const configured = this.has(this.config.get<string>('stripeSecretKey'));
    return {
      key: 'payments',
      feature: 'Card payments + driver payouts',
      service: 'Stripe',
      mode: configured ? 'real' : 'mock',
      configured,
      ready: configured,
      envVars: ['STRIPE_SECRET_KEY', 'STRIPE_PUBLISHABLE_KEY', 'STRIPE_WEBHOOK_SECRET'],
      note: configured
        ? 'Using Stripe. Verify: run a test card through the rider app.'
        : 'MOCK payments — set STRIPE_SECRET_KEY (sk_test_… is fine) to go real.',
    };
  }

  private sms(): ProviderStatus {
    const provider = this.config.get<string>('smsProvider');
    const aws = this.config.get<{ accessKeyId: string; secretAccessKey: string }>('aws');
    const twilio = this.config.get<{ accountSid: string; authToken: string; fromNumber: string }>(
      'twilio',
    );
    const snsReady =
      provider === 'sns' && this.has(aws?.accessKeyId) && this.has(aws?.secretAccessKey);
    const twilioReady =
      provider === 'twilio' &&
      this.has(twilio?.accountSid) &&
      this.has(twilio?.authToken) &&
      this.has(twilio?.fromNumber);
    const ready = snsReady || twilioReady;
    return {
      key: 'sms',
      feature: 'Login-code (OTP) texts',
      service: provider === 'twilio' ? 'Twilio' : 'Amazon SNS',
      mode: ready ? 'real' : 'mock',
      configured: ready,
      ready,
      envVars: ['SMS_PROVIDER=sns', 'AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY', 'AWS_REGION'],
      note: ready
        ? 'Using a real SMS provider. Verify: request an OTP to a verified number.'
        : 'MOCK SMS (code echoed in dev). Set SMS_PROVIDER=sns + AWS creds to send real texts.',
    };
  }

  private email(): ProviderStatus {
    if (this.config.get<string>('emailProvider') === 'smtp') {
      const smtp = this.config.get<SmtpSettings>('smtp');
      const ready =
        this.has(smtp?.host) && this.has(smtp?.user) && this.has(smtp?.pass) && this.has(smtp?.from);
      return {
        key: 'email',
        feature: 'Transactional email (sign-in codes, receipts)',
        service: 'SMTP relay',
        mode: ready ? 'real' : 'mock',
        configured: ready,
        ready,
        envVars: ['EMAIL_PROVIDER=smtp', 'SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS', 'SMTP_FROM'],
        note: ready
          ? `Using SMTP (${smtp!.host}:${smtp!.port}). Verify: request a sign-in code by email.`
          : 'EMAIL_PROVIDER=smtp but SMTP_HOST/USER/PASS/FROM are incomplete.',
      };
    }
    const aws = this.config.get<{ accessKeyId: string; secretAccessKey: string }>('aws');
    const ready =
      this.config.get<string>('emailProvider') === 'ses' &&
      this.has(aws?.accessKeyId) &&
      this.has(aws?.secretAccessKey) &&
      this.has(this.config.get<string>('sesFrom'));
    return {
      key: 'email',
      feature: 'Transactional email (receipts)',
      service: 'Amazon SES',
      mode: ready ? 'real' : 'mock',
      configured: ready,
      ready,
      envVars: ['EMAIL_PROVIDER=ses', 'AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY', 'SES_FROM'],
      note: ready
        ? 'Using SES. Verify: complete a ride → receipt email to a verified address.'
        : 'MOCK email. Set EMAIL_PROVIDER=ses + AWS creds + SES_FROM to send real email.',
    };
  }

  private push(): ProviderStatus {
    const configured = this.has(this.config.get<string>('fcmServiceAccountJson'));
    return {
      key: 'push',
      feature: 'Push notifications',
      service: 'Firebase FCM',
      mode: configured ? 'real' : 'mock',
      configured,
      ready: configured,
      envVars: ['FCM_SERVICE_ACCOUNT_JSON'],
      note: configured
        ? 'Using FCM HTTP v1. Verify: trip milestone push reaches a registered device.'
        : 'MOCK push. Set FCM_SERVICE_ACCOUNT_JSON (service-account JSON) to go real.',
    };
  }

  private background(): ProviderStatus {
    const checkr = this.config.get<{ apiKey: string }>('checkr');
    const configured = this.has(checkr?.apiKey);
    return {
      key: 'background',
      feature: 'Driver background checks',
      service: 'Checkr',
      mode: configured ? 'real' : 'mock',
      configured,
      ready: configured,
      envVars: ['CHECKR_API_KEY'],
      note: configured
        ? 'Using Checkr. Verify: initiate a check → status transitions from pending.'
        : 'MOCK background checks (auto-clear). Set CHECKR_API_KEY to go real.',
    };
  }
}
