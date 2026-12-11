import { Logger } from '@nestjs/common';
import { createTransport, Transporter } from 'nodemailer';
import { EmailMessage, EmailProvider } from './email-provider.interface';

export interface SmtpSettings {
  host: string;
  port: number;
  /** Implicit TLS (port 465). Otherwise STARTTLS is required. */
  secure: boolean;
  user: string;
  pass: string;
  /** The From header, e.g. `FAIRSVIA <support@example.com>`. */
  from: string;
}

/**
 * Sends email through any SMTP relay (Gmail / Google Workspace with an app
 * password, Brevo, Zoho, SES SMTP...). Selected by EMAIL_PROVIDER=smtp.
 * Throws on failure; EmailService decides whether a caller may ignore that.
 */
export class SmtpEmailProvider implements EmailProvider {
  private readonly logger = new Logger('SmtpEmail');
  private readonly transport: Transporter;

  constructor(
    private readonly settings: SmtpSettings,
    // Injectable for tests (nodemailer's JSON / stream transports).
    transport?: Transporter,
  ) {
    this.transport =
      transport ??
      createTransport({
        host: settings.host,
        port: settings.port,
        secure: settings.secure,
        // Never send credentials or codes over an unencrypted connection.
        requireTLS: !settings.secure,
        auth: { user: settings.user, pass: settings.pass },
        connectionTimeout: 10_000,
        greetingTimeout: 10_000,
        socketTimeout: 20_000,
      });
    this.logger.log(`Using SMTP email provider (${settings.host}:${settings.port})`);
  }

  async send(msg: EmailMessage): Promise<void> {
    await this.transport.sendMail({
      from: this.settings.from,
      to: msg.to,
      subject: msg.subject,
      html: msg.html,
      text: msg.text,
    });
  }
}
