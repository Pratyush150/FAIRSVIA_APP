import { INestApplication, RequestMethod } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';

/** Google Play needs a web URL where users delete their account. */
describe('Public account-deletion page (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1', { exclude: [{ path: 'metrics', method: RequestMethod.GET }] });
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  }, 60_000);

  it('is public HTML, locked down, and drives the same endpoints the app uses', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/public/delete-account');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/html/);
    expect(res.headers['content-security-policy']).toContain("default-src 'none'");
    expect(res.headers['content-security-policy']).toContain("connect-src 'self'");
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.text).toContain('Delete your FAIRSVIA account');
    // Same flow as in-app sign-in and deletion: a code by email (the e2e env
    // enables email), then DELETE /users/me.
    expect(res.text).toContain("'/auth/email/request'");
    expect(res.text).toContain("'/auth/email/verify'");
    expect(res.text).toContain("call('/users/me',{method:'DELETE'");
    // Says what is kept and why (Play requires it).
    expect(res.text).toMatch(/What is kept, and why/);
    expect(res.text).toMatch(/removed from our payment processor, Stripe/);
  });
});
