#!/usr/bin/env node
// Turns docs/legal/{privacy-policy,terms-of-service}.md into
// backend/src/legal/legal-docs.generated.ts, served at
// /api/v1/public/privacy and /api/v1/public/terms.
//
//   node tools/legal/build-legal-pages.mjs          # regenerate
//   node tools/legal/build-legal-pages.mjs --check  # fail if out of date (CI)
//
// The leading "> DRAFT ..." block of each document is an internal note and is
// not published. EFFECTIVE_DATE below replaces "[EFFECTIVE DATE]".
// Supports the markdown subset the documents use: headings, paragraphs,
// bullet / numbered lists (one nesting level), tables, blockquotes, rules,
// **bold**, *italic*, `code`.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const EFFECTIVE_DATE = 'December 24, 2026';
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const out = join(root, 'backend/src/legal/legal-docs.generated.ts');

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const inline = (s) =>
  esc(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*\w])\*([^*\s][^*]*?)\*(?!\w)/g, '$1<em>$2</em>')
    .replace(/(^|[\s(])-&gt;(?=\s)/g, '$1&rarr;')
    // Cloudflare's Email Obfuscation would swap addresses for a script-decoded
    // link; the page's CSP allows no script, so readers saw "[email protected]".
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, (m) => `<!--email_off-->${m}<!--/email_off-->`);

export function mdToHtml(md) {
  const lines = md.replace(/\r/g, '').split('\n');
  let i = 0;
  // Drop the title's following internal draft note.
  const html = [];
  let title = '';
  let skippedDraft = false;
  const para = [];
  const flush = () => {
    if (para.length) html.push(`<p>${inline(para.join(' '))}</p>`);
    para.length = 0;
  };
  while (i < lines.length) {
    const line = lines[i];
    const t = line.trim();
    if (!t) { flush(); i++; continue; }
    if (/^>/.test(t) && !skippedDraft && /DRAFT/.test(t)) {
      while (i < lines.length && /^>/.test(lines[i].trim())) i++;
      skippedDraft = true;
      continue;
    }
    const h = /^(#{1,4})\s+(.*)$/.exec(t);
    if (h) {
      flush();
      const lvl = h[1].length;
      if (lvl === 1 && !title) title = h[2];
      html.push(`<h${lvl}>${inline(h[2])}</h${lvl}>`);
      i++; continue;
    }
    if (/^(-{3,}|\*{3,})$/.test(t)) { flush(); html.push('<hr>'); i++; continue; }
    if (/^>/.test(t)) {
      flush();
      const q = [];
      while (i < lines.length && /^>/.test(lines[i].trim())) q.push(lines[i].trim().replace(/^>\s?/, '')), i++;
      html.push(`<blockquote><p>${inline(q.join(' '))}</p></blockquote>`);
      continue;
    }
    if (/^\|/.test(t)) {
      flush();
      const rows = [];
      while (i < lines.length && /^\|/.test(lines[i].trim())) rows.push(lines[i].trim()), i++;
      const cells = (r) => r.replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      const head = cells(rows[0]);
      const body = rows.slice(/^\|[\s:|-]+\|$/.test(rows[1] ?? '') ? 2 : 1);
      html.push(
        '<div class="tbl"><table><thead><tr>' + head.map((c) => `<th>${inline(c)}</th>`).join('') +
        '</tr></thead><tbody>' +
        body.map((r) => '<tr>' + cells(r).map((c) => `<td>${inline(c)}</td>`).join('') + '</tr>').join('') +
        '</tbody></table></div>',
      );
      continue;
    }
    const li = /^(\s*)([-*]|\d+\.)\s+(.*)$/.exec(line);
    if (li) {
      flush();
      i = list(lines, i, html);
      continue;
    }
    para.push(t);
    i++;
  }
  flush();
  return { title, body: html.join('\n').replace(/\[EFFECTIVE DATE\]/g, EFFECTIVE_DATE) };
}

// Parses a list starting at lines[i]; deeper-indented items become a sublist
// inside the current <li>. Returns the index of the first line after the list.
function list(lines, i, html) {
  const first = /^(\s*)([-*]|\d+\.)\s+/.exec(lines[i]);
  const indent = first[1].length;
  const tag = /\d/.test(first[2]) ? 'ol' : 'ul';
  html.push(`<${tag}>`);
  let buf = null;
  let liOpen = false;
  const emit = () => { if (buf !== null) html.push(inline(buf.join(' '))); buf = null; };
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      const next = lines[i + 1] ?? '';
      if (/^\s*([-*]|\d+\.)\s+/.test(next) && /^(\s*)/.exec(next)[1].length >= indent) { i++; continue; }
      break;
    }
    const m = /^(\s*)([-*]|\d+\.)\s+(.*)$/.exec(line);
    const ind = /^(\s*)/.exec(line)[1].length;
    if (m && ind === indent) {
      emit();
      if (liOpen) html.push('</li>');
      html.push('<li>');
      liOpen = true;
      buf = [m[3]];
      i++;
      continue;
    }
    if (m && ind > indent) { emit(); i = list(lines, i, html); continue; }
    if (ind > indent) { (buf ??= []).push(line.trim()); i++; continue; }
    break;
  }
  emit();
  if (liOpen) html.push('</li>');
  html.push(`</${tag}>`);
  return i;
}

const docs = {
  privacy: mdToHtml(readFileSync(join(root, 'docs/legal/privacy-policy.md'), 'utf8')),
  terms: mdToHtml(readFileSync(join(root, 'docs/legal/terms-of-service.md'), 'utf8')),
};
const ts =
  '// GENERATED by tools/legal/build-legal-pages.mjs from docs/legal/*.md. Do not edit.\n' +
  '// Regenerate after changing the documents; CI runs it with --check.\n' +
  `export const LEGAL_DOCS = ${JSON.stringify(docs, null, 2)} as const;\n`;

if (process.argv.includes('--check')) {
  let cur = '';
  try { cur = readFileSync(out, 'utf8'); } catch {}
  if (cur !== ts) {
    console.error('backend/src/legal/legal-docs.generated.ts is out of date: run node tools/legal/build-legal-pages.mjs');
    process.exit(1);
  }
  console.log('legal pages up to date');
} else {
  writeFileSync(out, ts);
  console.log(`wrote ${out}`);
}
