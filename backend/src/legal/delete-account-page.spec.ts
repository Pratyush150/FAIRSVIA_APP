import { deleteAccountPageHtml } from './delete-account-page';

describe('deleteAccountPageHtml', () => {
  it('email-only (production): email form, email endpoints, no phone form', () => {
    const html = deleteAccountPageHtml({ email: true, phone: false, codeLength: 6 });
    expect(html).toContain('id="email"');
    expect(html).not.toContain('id="phone"');
    expect(html).toContain("'/auth/email/request'");
    expect(html).toContain("'/auth/email/verify'");
    expect(html).toContain("call('/users/me',{method:'DELETE'");
    expect(html).not.toContain('id="switch"');
  });

  it('both channels: email first, with a switch to phone', () => {
    const html = deleteAccountPageHtml({ email: true, phone: true, codeLength: 6 });
    expect(html).toContain('id="email"');
    expect(html).toContain('<div id="by-phone" class="hidden">');
    expect(html).toContain('id="switch"');
  });

  it('never renders without a way in', () => {
    const html = deleteAccountPageHtml({ email: false, phone: false, codeLength: 6 });
    expect(html).toContain('id="email"');
  });

  it('uses the configured code length', () => {
    const html = deleteAccountPageHtml({ email: true, phone: false, codeLength: 4 });
    expect(html).toContain('4-digit code');
    expect(html).toContain('maxlength="4"');
    expect(html).toContain('LEN = 4');
  });

  it('links the privacy policy only over https, with no markup injection', () => {
    expect(deleteAccountPageHtml({ email: true, phone: false, codeLength: 6, privacyUrl: 'http://x' }))
      .not.toContain('Privacy Policy</a>');
    const html = deleteAccountPageHtml({
      email: true, phone: false, codeLength: 6, privacyUrl: 'https://fairsvia.com/privacy"><script>',
    });
    expect(html).toContain('href="https://fairsvia.com/privacyscript"');
  });
});
