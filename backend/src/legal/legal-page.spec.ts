import { readFileSync } from 'fs';
import { join } from 'path';
import { legalPageHtml } from './legal-page';

describe('public legal pages', () => {
  it.each(['privacy', 'terms'] as const)('%s: published text, not the internal draft note', (doc) => {
    const html = legalPageHtml(doc);
    expect(html).toMatch(/^<!doctype html>/);
    expect(html).not.toMatch(/DRAFT|counsel review|\[EFFECTIVE DATE\]/);
    expect(html).toMatch(/Effective date:<\/strong> \w+ \d+, \d{4}/);
    expect(html).not.toMatch(/<script/i);
  });

  it('privacy names the data the apps collect', () => {
    const html = legalPageHtml('privacy');
    expect(html).toContain('<table>');
    for (const s of ['Email address', 'Stripe', 'location', 'delete']) expect(html).toContain(s);
  });

  it('contact address survives Cloudflare Email Obfuscation (no script on these pages)', () => {
    for (const doc of ['privacy', 'terms'] as const) {
      const html = legalPageHtml(doc);
      const bare = html.replace(/<!--email_off-->[^<]*<!--\/email_off-->/g, '');
      expect(html).toContain('<!--email_off-->support@ridevela.com<!--/email_off-->');
      expect(bare).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.-]+/);
    }
  });

  it('generated file matches docs/legal (run tools/legal/build-legal-pages.mjs)', () => {
    // Same content check as `build-legal-pages.mjs --check`, when docs/ is present.
    const md = join(__dirname, '../../../docs/legal/privacy-policy.md');
    let src: string;
    try { src = readFileSync(md, 'utf8'); } catch { return; }
    const firstHeading = /^## (.+)$/m.exec(src)?.[1] ?? '';
    expect(legalPageHtml('privacy')).toContain(firstHeading.replace(/&/g, '&amp;'));
  });
});
