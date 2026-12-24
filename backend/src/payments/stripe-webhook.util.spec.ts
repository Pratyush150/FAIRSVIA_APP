import {
  signStripePayload,
  verifyStripeSignature,
  verifyStripeSignatureAny,
  WebhookVerificationError,
} from './stripe-webhook.util';

describe('verifyStripeSignature', () => {
  const secret = 'whsec_test_123';
  const body = JSON.stringify({
    id: 'evt_1',
    type: 'payment_intent.succeeded',
    data: { object: { id: 'pi_1' } },
  });

  it('accepts a correctly signed payload and returns the event', () => {
    const header = signStripePayload(body, secret);
    const event = verifyStripeSignature(body, header, secret);
    expect(event.id).toBe('evt_1');
    expect(event.type).toBe('payment_intent.succeeded');
    expect(event.data.object.id).toBe('pi_1');
  });

  it('rejects a missing signature header', () => {
    expect(() => verifyStripeSignature(body, undefined, secret)).toThrow(
      WebhookVerificationError,
    );
  });

  it('rejects a tampered body (signature mismatch)', () => {
    const header = signStripePayload(body, secret);
    const tampered = body.replace('pi_1', 'pi_evil');
    expect(() => verifyStripeSignature(tampered, header, secret)).toThrow(
      /mismatch/i,
    );
  });

  it('rejects the wrong secret', () => {
    const header = signStripePayload(body, secret);
    expect(() => verifyStripeSignature(body, header, 'whsec_other')).toThrow(
      /mismatch/i,
    );
  });

  it('rejects a stale timestamp outside tolerance', () => {
    const ts = 1_000_000; // ancient
    const header = signStripePayload(body, secret, ts);
    // "now" far in the future relative to the signed timestamp.
    expect(() =>
      verifyStripeSignature(body, header, secret, 300, ts + 10_000),
    ).toThrow(/tolerance/i);
  });

  it('rejects a malformed header', () => {
    expect(() => verifyStripeSignature(body, 'garbage', secret)).toThrow(
      /malformed/i,
    );
  });
});

describe('verifyStripeSignatureAny (platform + connected-account destinations)', () => {
  const body = JSON.stringify({ id: 'evt_2', type: 'account.updated', data: { object: {} } });
  const platform = 'whsec_platform';
  const connect = 'whsec_connect';
  const both = ` ${platform} , ${connect} `;

  it('accepts an event signed by either configured secret', () => {
    expect(verifyStripeSignatureAny(body, signStripePayload(body, platform), both).id).toBe('evt_2');
    expect(verifyStripeSignatureAny(body, signStripePayload(body, connect), both).id).toBe('evt_2');
  });

  it('still accepts a single secret (the existing configuration)', () => {
    expect(verifyStripeSignatureAny(body, signStripePayload(body, platform), platform).id).toBe('evt_2');
  });

  it('rejects a signature from an unlisted secret', () => {
    expect(() =>
      verifyStripeSignatureAny(body, signStripePayload(body, 'whsec_attacker'), both),
    ).toThrow(/mismatch/i);
  });

  it('rejects when no secret is configured', () => {
    expect(() => verifyStripeSignatureAny(body, signStripePayload(body, platform), ' , ')).toThrow(
      /No webhook secret/,
    );
  });
});
