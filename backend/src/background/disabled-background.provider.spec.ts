import { ConfigService } from '@nestjs/config';
import { backgroundProviderFor } from './background.module';
import { CheckrBackgroundProvider } from './checkr-background.provider';
import { DisabledBackgroundProvider } from './disabled-background.provider';
import { MockBackgroundProvider } from './mock-background.provider';

describe('DisabledBackgroundProvider', () => {
  const p = new DisabledBackgroundProvider();

  it('orders nothing and never reports clear', async () => {
    await expect(
      p.createCandidate({ firstName: 'A', lastName: 'B', email: 'a@b.co' }),
    ).rejects.toThrow('not available');
    await expect(p.createReport('c')).rejects.toThrow('not available');
    await expect(p.getReport('r')).resolves.toEqual({ status: 'pending' });
  });
});

describe('backgroundProviderFor', () => {
  const config = (apiKey: string) =>
    ({ get: () => ({ apiKey, packageSlug: 'driver_standard', baseUrl: 'http://x' }) }) as unknown as ConfigService;

  it('production without a Checkr key never gets the auto-clearing mock', () => {
    expect(backgroundProviderFor(config(''), 'production')).toBeInstanceOf(
      DisabledBackgroundProvider,
    );
  });

  it('dev and test keep the mock; a key selects Checkr everywhere', () => {
    expect(backgroundProviderFor(config(''), 'test')).toBeInstanceOf(MockBackgroundProvider);
    expect(backgroundProviderFor(config('k'), 'production')).toBeInstanceOf(
      CheckrBackgroundProvider,
    );
  });
});
