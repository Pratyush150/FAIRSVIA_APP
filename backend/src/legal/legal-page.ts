import { BRAND_NAME } from '../common/brand';
import { LEGAL_DOCS } from './legal-docs.generated';

/** Static documents: no script at all. */
export const LEGAL_PAGE_CSP = [
  "default-src 'none'",
  "style-src 'unsafe-inline'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

export type LegalDoc = keyof typeof LEGAL_DOCS;

/** The privacy policy / terms (docs/legal/*.md, generated) as a standalone page. */
export function legalPageHtml(doc: LegalDoc): string {
  const { title, body } = LEGAL_DOCS[doc];
  const other = doc === 'privacy'
    ? '<a href="terms">Terms of Service</a>'
    : '<a href="privacy">Privacy Policy</a>';
  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title>
<style>
:root{--ink:#0f1720;--muted:#5b6672;--bg:#f6f7f9;--card:#fff;--accent:#1B4FD8;--line:#dfe3e8}
@media (prefers-color-scheme:dark){:root{--ink:#e9eef3;--muted:#a3adb8;--bg:#0f1418;--card:#182027;--line:#2a343d;--accent:#5B9DFF}}
*{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:var(--bg);color:var(--ink)}
main{max-width:760px;margin:0 auto;padding:24px 18px 56px;line-height:1.55}
h1{font-size:1.7rem}h2{font-size:1.25rem;margin-top:2em}h3{font-size:1.05rem}
a{color:var(--accent)}hr{border:0;border-top:1px solid var(--line);margin:2em 0}
.tbl{overflow-x:auto}table{border-collapse:collapse;width:100%;margin:1em 0;font-size:.95rem}
th,td{border:1px solid var(--line);padding:8px;text-align:left;vertical-align:top}th{background:var(--card)}
blockquote{margin:1em 0;padding:4px 14px;border-left:3px solid var(--line);color:var(--muted)}
code{font-size:.9em}footer{margin-top:3em;font-size:.9rem;color:var(--muted)}
</style></head><body><main>
${body}
<footer>${BRAND_NAME} &middot; ${other} &middot; <a href="delete-account">Delete your account</a></footer>
</main></body></html>`;
}
