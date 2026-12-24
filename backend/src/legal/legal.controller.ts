import { Controller, Get, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Response } from 'express';
import { DELETE_PAGE_CSP, deleteAccountPageHtml } from './delete-account-page';
import { LEGAL_PAGE_CSP, LegalDoc, legalPageHtml } from './legal-page';

/** Public pages the stores require outside the app. No login. */
@Controller('public')
export class LegalController {
  constructor(private readonly config: ConfigService) {}

  /** Google Play's account-deletion URL: GET /api/v1/public/delete-account */
  @Get('delete-account')
  deleteAccount(@Res() res: Response): void {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Security-Policy', DELETE_PAGE_CSP);
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const channels = this.config.get<string[]>('loginChannels') ?? ['email'];
    res.status(200).send(
      deleteAccountPageHtml({
        // Offer only the sign-in methods the server accepts (production: email).
        email: channels.includes('email'),
        phone: channels.includes('phone'),
        codeLength: this.config.get<{ length: number }>('otp')?.length ?? 6,
        privacyUrl: process.env.PRIVACY_URL,
      }),
    );
  }

  /** Privacy policy (Play listing + in-app link): GET /api/v1/public/privacy */
  @Get('privacy')
  privacy(@Res() res: Response): void {
    this.sendLegal(res, 'privacy');
  }

  /** Terms of service: GET /api/v1/public/terms */
  @Get('terms')
  terms(@Res() res: Response): void {
    this.sendLegal(res, 'terms');
  }

  private sendLegal(res: Response, doc: LegalDoc): void {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.setHeader('Content-Security-Policy', LEGAL_PAGE_CSP);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.status(200).send(legalPageHtml(doc));
  }
}
