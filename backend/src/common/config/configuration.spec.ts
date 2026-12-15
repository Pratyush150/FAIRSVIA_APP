import loadConfig from './configuration';

/** Snapshot & restore process.env around each case. */
function withEnv(env: Record<string, string | undefined>, fn: () => void) {
  const saved = { ...process.env };
  try {
    for (const [k, v] of Object.entries(env)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    fn();
  } finally {
    process.env = saved;
  }
}

const STRONG_A = 'a'.repeat(40);
const STRONG_B = 'b'.repeat(40);

describe('configuration production guard', () => {
  it('throws when JWT secrets are unset in production', () => {
    withEnv(
      {
        NODE_ENV: 'production',
        JWT_ACCESS_SECRET: undefined,
        JWT_REFRESH_SECRET: undefined,
        DATABASE_URL: 'postgres://x',
        SMS_PROVIDER: 'twilio',
      },
      () => expect(() => loadConfig()).toThrow(/JWT_ACCESS_SECRET/),
    );
  });

  it('throws on a "change_me" placeholder secret', () => {
    withEnv(
      {
        NODE_ENV: 'production',
        JWT_ACCESS_SECRET: 'change_me_to_a_long_random_string_here',
        JWT_REFRESH_SECRET: STRONG_B,
        DATABASE_URL: 'postgres://x',
        SMS_PROVIDER: 'twilio',
      },
      () => expect(() => loadConfig()).toThrow(/placeholder/),
    );
  });

  it('throws when SMS_PROVIDER is mock in production with phone sign-in on', () => {
    withEnv(
      {
        NODE_ENV: 'production',
        JWT_ACCESS_SECRET: STRONG_A,
        JWT_REFRESH_SECRET: STRONG_B,
        DATABASE_URL: 'postgres://x',
        SMS_PROVIDER: 'mock',
        LOGIN_CHANNELS: 'phone',
      },
      () => expect(() => loadConfig()).toThrow(/SMS_PROVIDER/),
    );
  });

  /** A complete, valid production env; individual cases knock one value out. */
  const PROD_OK = {
    NODE_ENV: 'production',
    JWT_ACCESS_SECRET: STRONG_A,
    JWT_REFRESH_SECRET: STRONG_B,
    DATABASE_URL: 'postgres://x',
    SMS_PROVIDER: 'twilio',
    STRIPE_SECRET_KEY: 'sk_live_x',
    STRIPE_WEBHOOK_SECRET: 'whsec_x',
    DRIVER_AUTO_VERIFY: 'false',
    EMAIL_PROVIDER: 'smtp',
    SMTP_HOST: 'smtp.example.com',
    SMTP_USER: 'support@example.com',
    SMTP_PASS: 'abcd efgh ijkl mnop',
    SMTP_FROM: 'FAIRSVIA <support@example.com>',
  };

  it('defaults to email-only sign-in in production and strips app-password spaces', () => {
    withEnv({ ...PROD_OK, LOGIN_CHANNELS: undefined, SMS_PROVIDER: 'mock' }, () => {
      const c = loadConfig();
      expect(c.loginChannels).toEqual(['email']);
      expect(c.emailOtpDevEcho).toBe(false);
      expect(c.smtp.pass).toBe('abcdefghijklmnop');
    });
  });

  it('refuses email sign-in in production with the mock email provider', () => {
    withEnv({ ...PROD_OK, EMAIL_PROVIDER: 'mock' }, () =>
      expect(() => loadConfig()).toThrow(/EMAIL_PROVIDER/),
    );
  });

  it('refuses EMAIL_PROVIDER=smtp in production without SMTP settings', () => {
    withEnv({ ...PROD_OK, SMTP_PASS: '' }, () =>
      expect(() => loadConfig()).toThrow(/SMTP_HOST, SMTP_USER, SMTP_PASS and SMTP_FROM/),
    );
  });

  it('dev defaults: both sign-in methods, email code echoed only with the mock', () => {
    withEnv({ NODE_ENV: 'development', LOGIN_CHANNELS: undefined, EMAIL_PROVIDER: undefined }, () => {
      const c = loadConfig();
      expect(c.loginChannels).toEqual(['email', 'phone']);
      expect(c.emailOtpDevEcho).toBe(true);
    });
    withEnv({ NODE_ENV: 'development', EMAIL_PROVIDER: 'smtp' }, () => {
      expect(loadConfig().emailOtpDevEcho).toBe(false);
    });
  });

  it('boots with valid production config and disables the OTP echo', () => {
    withEnv(PROD_OK, () => {
      const c = loadConfig();
      expect(c.otp.devEcho).toBe(false);
      expect(c.otp.length).toBe(6);
      expect(c.driverAutoVerify).toBe(false);
      expect(c.stripeSecretKey).toBe('sk_live_x');
    });
  });

  it('refuses to boot in production without STRIPE_SECRET_KEY (mock provider = free rides)', () => {
    withEnv({ ...PROD_OK, STRIPE_SECRET_KEY: undefined }, () =>
      expect(() => loadConfig()).toThrow(/STRIPE_SECRET_KEY/),
    );
    withEnv({ ...PROD_OK, STRIPE_SECRET_KEY: '' }, () =>
      expect(() => loadConfig()).toThrow(/STRIPE_SECRET_KEY/),
    );
  });

  it('refuses to boot in production without STRIPE_WEBHOOK_SECRET', () => {
    withEnv({ ...PROD_OK, STRIPE_WEBHOOK_SECRET: undefined }, () =>
      expect(() => loadConfig()).toThrow(/STRIPE_WEBHOOK_SECRET/),
    );
  });

  it('refuses to boot in production when drivers would auto-verify', () => {
    withEnv({ ...PROD_OK, DRIVER_AUTO_VERIFY: 'true' }, () =>
      expect(() => loadConfig()).toThrow(/DRIVER_AUTO_VERIFY/),
    );
    // Unset defaults to false in production (explicit "false" also fine).
    withEnv({ ...PROD_OK, DRIVER_AUTO_VERIFY: undefined }, () =>
      expect(loadConfig().driverAutoVerify).toBe(false),
    );
  });

  it('keeps the dev defaults: mock payments and driver auto-verify', () => {
    withEnv(
      {
        NODE_ENV: 'development',
        STRIPE_SECRET_KEY: undefined,
        STRIPE_WEBHOOK_SECRET: undefined,
        DRIVER_AUTO_VERIFY: undefined,
      },
      () => {
        const c = loadConfig();
        expect(c.stripeSecretKey).toBe('');
        expect(c.driverAutoVerify).toBe(true);
      },
    );
    withEnv(
      { NODE_ENV: 'development', DRIVER_AUTO_VERIFY: 'false' },
      () => expect(loadConfig().driverAutoVerify).toBe(false),
    );
  });

  it('echoes the OTP only with the mock provider in a non-prod env', () => {
    withEnv(
      { NODE_ENV: 'development', SMS_PROVIDER: 'mock' },
      () => expect(loadConfig().otp.devEcho).toBe(true),
    );
    withEnv(
      { NODE_ENV: 'development', SMS_PROVIDER: 'twilio' },
      () => expect(loadConfig().otp.devEcho).toBe(false),
    );
  });
});

describe('configuration defaults', () => {
  it('Stripe Connect deep links default to the driver app URL scheme', () => {
    withEnv(
      { NODE_ENV: 'development', STRIPE_CONNECT_RETURN_URL: undefined, STRIPE_CONNECT_REFRESH_URL: undefined },
      () => {
        const cfg = loadConfig();
        expect(cfg.stripeConnectReturnUrl).toBe('fairsviaapp-driver://connect/return');
        expect(cfg.stripeConnectRefreshUrl).toBe('fairsviaapp-driver://connect/refresh');
      },
    );
  });

  it('arrival geofence radius defaults to 150 m and honours ARRIVAL_RADIUS_M', () => {
    withEnv({ NODE_ENV: 'development', ARRIVAL_RADIUS_M: undefined }, () =>
      expect(loadConfig().arrivalRadiusM).toBe(150),
    );
    withEnv({ NODE_ENV: 'development', ARRIVAL_RADIUS_M: '80' }, () =>
      expect(loadConfig().arrivalRadiusM).toBe(80),
    );
  });
});
