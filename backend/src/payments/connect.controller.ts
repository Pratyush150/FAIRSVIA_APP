import {
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { AuthUser } from '../auth/strategies/jwt.strategy';
import { PaymentsService } from './payments.service';

/** Where this controller's routes live, as the outside world sees it. */
export function connectPagesBaseUrl(req: Request): string {
  // Behind nginx, `trust proxy` (production) makes req.protocol honour
  // X-Forwarded-Proto, so this is the public https URL.
  return `${req.protocol}://${req.get('host')}/api/v1/drivers/connect`;
}

/**
 * Driver Stripe Connect Express onboarding + payout readiness. Auth-only (like
 * the rest of the drivers API — the JWT role can still be `rider` right after
 * onboarding); the connected account is keyed to the driver's own profile.
 */
@Controller('drivers/connect')
@UseGuards(JwtAuthGuard)
export class ConnectController {
  constructor(private readonly payments: PaymentsService) {}

  /** Create (or resume) the connected account and return a hosted onboarding link. */
  @Post('onboard')
  @HttpCode(HttpStatus.OK)
  onboard(@CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.payments.connectOnboard(user.userId, connectPagesBaseUrl(req));
  }

  /** Current payout readiness (polled by the app after onboarding returns). */
  @Get('status')
  status(@CurrentUser() user: AuthUser) {
    return this.payments.connectStatus(user.userId);
  }
}

const page = (title: string, body: string, cta: string, link: string) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} · FAIRSVIA Driver</title>
<style>
body{font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;margin:0;
background:#f5f7fb;color:#0d1b3d;display:flex;min-height:100vh;align-items:center;justify-content:center}
main{max-width:420px;padding:32px 24px;text-align:center}
h1{font-size:24px;margin:0 0 12px}p{font-size:16px;line-height:1.5;color:#44506b;margin:0 0 28px}
a{display:inline-block;background:#1B4FD8;color:#fff;text-decoration:none;font-weight:600;
padding:14px 28px;border-radius:999px}
</style></head><body><main>
<h1>${title}</h1><p>${body}</p><a href="${link}">${cta}</a>
</main></body></html>`;

/**
 * Public landing pages for Stripe's account-link return_url / refresh_url.
 * Stripe needs real web URLs there; these tell the driver what happened and
 * hand back to the app (it re-checks status itself on "Check status").
 * No auth: Stripe redirects the browser here without our token, and the pages
 * carry no account data.
 */
@Controller('drivers/connect')
export class ConnectPagesController {
  @Get('return')
  @Header('Content-Type', 'text/html; charset=utf-8')
  @Header('Cache-Control', 'no-store')
  returned() {
    return page(
      'Payout details sent',
      'Go back to FAIRSVIA Driver and tap “Check status”. Stripe may take a few minutes to verify your details.',
      'Open FAIRSVIA Driver',
      'fairsviaapp-driver://connect/return',
    );
  }

  @Get('refresh')
  @Header('Content-Type', 'text/html; charset=utf-8')
  @Header('Cache-Control', 'no-store')
  refresh() {
    return page(
      'This link has expired',
      'Go back to FAIRSVIA Driver and tap “Set up payouts” again to get a fresh link.',
      'Open FAIRSVIA Driver',
      'fairsviaapp-driver://connect/refresh',
    );
  }
}
