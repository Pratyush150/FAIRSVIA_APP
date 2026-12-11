import { createTransport } from 'nodemailer';
import { EmailService } from './email.service';
import { SmtpEmailProvider } from './smtp-email.provider';

const SETTINGS = {
  host: 'smtp.example.com',
  port: 587,
  secure: false,
  user: 'support@example.com',
  pass: 'x',
  from: 'FAIRSVIA <support@example.com>',
};

describe('SmtpEmailProvider', () => {
  it('sends with the configured From, subject, html and text', async () => {
    // jsonTransport builds the full message without any network.
    const transport = createTransport({ jsonTransport: true });
    const spy = jest.spyOn(transport, 'sendMail');
    const provider = new SmtpEmailProvider(SETTINGS, transport);

    await provider.send({ to: 'a@b.co', subject: 'Hi', html: '<b>x</b>', text: 'x' });

    expect(spy).toHaveBeenCalledWith({
      from: 'FAIRSVIA <support@example.com>',
      to: 'a@b.co',
      subject: 'Hi',
      html: '<b>x</b>',
      text: 'x',
    });
  });

  it('propagates a delivery failure to the caller', async () => {
    const transport = createTransport({ jsonTransport: true });
    (jest.spyOn(transport, 'sendMail') as jest.SpyInstance).mockRejectedValue(
      new Error('535 auth failed'),
    );
    const provider = new SmtpEmailProvider(SETTINGS, transport);
    await expect(provider.send({ to: 'a@b.co', subject: 's', html: 'h' })).rejects.toThrow(
      /535/,
    );
  });
});

describe('EmailService.sendSignInCode', () => {
  it('puts the code in the subject and body, and throws if delivery fails', async () => {
    const sent: { subject: string; html: string; text?: string }[] = [];
    const ok = new EmailService({ send: async (m) => void sent.push(m) });
    await ok.sendSignInCode('a@b.co', '123456', 5);
    expect(sent[0].subject).toBe('123456 is your FAIRSVIA sign-in code');
    expect(sent[0].html).toContain('123456');
    expect(sent[0].text).toContain('expires in 5 minutes');

    const broken = new EmailService({
      send: async () => {
        throw new Error('down');
      },
    });
    await expect(broken.sendSignInCode('a@b.co', '1', 5)).rejects.toThrow('down');
  });
});
