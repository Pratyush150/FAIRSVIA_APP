import { Logger, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { BackgroundService } from './background.service';
import {
  BackgroundController,
  BackgroundAdminController,
} from './background.controller';
import {
  BACKGROUND_CHECK_PROVIDER,
  BackgroundCheckProvider,
} from './background-check.interface';
import { DisabledBackgroundProvider } from './disabled-background.provider';
import { MockBackgroundProvider } from './mock-background.provider';
import { CheckrBackgroundProvider } from './checkr-background.provider';

/** Real Checkr when CHECKR_API_KEY is set. Without it: the auto-clearing mock
 *  in dev/test, and in production a provider that orders nothing, because a
 *  clear check verifies the driver and the mock clears everyone. */
export function backgroundProviderFor(
  config: ConfigService,
  nodeEnv: string | undefined,
): BackgroundCheckProvider {
  const c = config.get<{
    apiKey: string;
    packageSlug: string;
    baseUrl: string;
  }>('checkr')!;
  if (c.apiKey && c.apiKey.length > 0) {
    Logger.log('Using Checkr background-check provider', 'BackgroundModule');
    return new CheckrBackgroundProvider(c.apiKey, c.packageSlug, c.baseUrl);
  }
  if (nodeEnv === 'production') {
    Logger.warn(
      'CHECKR_API_KEY unset: background checks disabled; drivers are verified by an admin',
      'BackgroundModule',
    );
    return new DisabledBackgroundProvider();
  }
  return new MockBackgroundProvider();
}

@Module({
  controllers: [BackgroundController, BackgroundAdminController],
  providers: [
    BackgroundService,
    {
      provide: BACKGROUND_CHECK_PROVIDER,
      useFactory: (config: ConfigService) =>
        backgroundProviderFor(config, process.env.NODE_ENV),
      inject: [ConfigService],
    },
  ],
  exports: [BackgroundService],
})
export class BackgroundModule {}
