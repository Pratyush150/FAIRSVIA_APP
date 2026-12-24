import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  EMAIL_PROVIDER,
  EmailMessage,
  EmailProvider,
} from './email-provider.interface';
import { BRAND_NAME } from '../common/brand';
import { formatMoney } from '../common/money';

/**
 * Application-facing email API. Wraps the configured provider (SES or mock) and
 * is deliberately best-effort: a delivery failure is logged, never thrown into
 * the caller's flow — an unsendable receipt must not fail a completed ride.
 */
@Injectable()
export class EmailService {
  private readonly logger = new Logger('EmailService');

  constructor(@Inject(EMAIL_PROVIDER) private readonly provider: EmailProvider) {}

  async send(msg: EmailMessage): Promise<void> {
    try {
      await this.provider.send(msg);
    } catch (e) {
      this.logger.warn(`email send failed: ${(e as Error).message}`);
    }
  }

  /**
   * The sign-in code. Unlike receipts this one THROWS on failure: a code that
   * never arrives must surface as an error to the person waiting for it.
   */
  async sendSignInCode(to: string, code: string, ttlMinutes: number): Promise<void> {
    await this.provider.send({
      to,
      subject: `${code} is your ${BRAND_NAME} sign-in code`,
      html:
        `<div style="font-family:sans-serif;max-width:420px">` +
        `<h2 style="margin:0 0 12px">Your ${BRAND_NAME} sign-in code</h2>` +
        `<p style="font-size:32px;letter-spacing:6px;font-weight:700;margin:8px 0">${code}</p>` +
        `<p>It expires in ${ttlMinutes} minutes.</p>` +
        `<p style="color:#666">If you didn't try to sign in, you can ignore this email. ` +
        `Never share this code with anyone, including ${BRAND_NAME} staff.</p>` +
        `</div>`,
      text:
        `Your ${BRAND_NAME} sign-in code is ${code}. It expires in ${ttlMinutes} minutes. ` +
        `If you didn't try to sign in, ignore this email. Never share this code with anyone.`,
    });
  }

  /** Trip receipt email. No-op-safe if the rider has no email on file. */
  async sendReceipt(
    to: string | null | undefined,
    tripId: string,
    amount: number,
    currency: string,
  ): Promise<void> {
    if (!to) return;
    const money = formatMoney(amount, currency);
    await this.send({
      to,
      subject: `Your ${BRAND_NAME} receipt — ${money}`,
      html:
        `<h2 style="font-family:sans-serif">Thanks for riding with ${BRAND_NAME}</h2>` +
        `<p style="font-family:sans-serif">Trip <strong>${tripId}</strong></p>` +
        `<p style="font-family:sans-serif">Total charged: <strong>${money}</strong></p>`,
      text: `Thanks for riding with ${BRAND_NAME}. Trip ${tripId}. Total charged: ${money}.`,
    });
  }
}
