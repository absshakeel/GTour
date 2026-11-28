/**
 * The one responsive HTML shell every transactional email is rendered into.
 *
 * Email clients are not browsers: they drop stylesheets, ignore most modern CSS
 * and Outlook still uses Word's layout engine. So this is table-based with
 * inline styles and a single `@media` block for the narrow case. Both a plain
 * text and an HTML body are always produced, because a text alternative is what
 * keeps the mail out of spam filters.
 *
 * Colours mirror the web app's Tailwind tokens (`sea-700` brand green,
 * `sand-50` page, `ink-900` text) so an email looks like the product.
 */

export interface EmailAction {
  label: string;
  url: string;
}

export interface EmailField {
  label: string;
  value: string;
}

export interface EmailSection {
  heading?: string;
  /** Body copy, one paragraph per entry. */
  paragraphs?: string[];
  fields?: EmailField[];
  action?: EmailAction;
  /** Smaller, muted text such as a warning or a "if this wasn't you" note. */
  note?: string;
}

export interface EmailDocument {
  /** Inbox preview line; hidden in the body itself. */
  preheader: string;
  heading: string;
  /** Short line under the heading, e.g. a booking reference. */
  subheading?: string;
  sections: EmailSection[];
  action?: EmailAction;
  footerNote?: string;
}

const BRAND = {
  sea: '#0f766e',
  seaDark: '#115e59',
  sand: '#faf7f2',
  ink: '#1c1917',
  muted: '#6b7280',
  line: '#e7e2da',
  panel: '#ffffff',
};

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderFields(fields: EmailField[]): string {
  const rows = fields
    .map((field, index) => {
      const border = index === 0 ? 'none' : `1px solid ${BRAND.line}`;
      return [
        `<tr>`,
        `<td style="padding:10px 0;border-top:${border};font-size:13px;color:${BRAND.muted};width:42%">${escapeHtml(
          field.label,
        )}</td>`,
        `<td style="padding:10px 0;border-top:${border};font-size:14px;color:${BRAND.ink};font-weight:600;text-align:right">${escapeHtml(
          field.value,
        )}</td>`,
        `</tr>`,
      ].join('');
    })
    .join('');

  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:4px 0 8px">${rows}</table>`;
}

function renderAction(action: EmailAction | undefined, variant: 'primary' | 'link' = 'primary'): string {
  if (!action) return '';

  if (variant === 'link') {
    return `<p style="margin:8px 0 0;font-size:13px"><a href="${escapeHtml(action.url)}" style="color:${BRAND.sea}">${escapeHtml(
      action.label,
    )}</a></p>`;
  }

  return [
    `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:20px 0 4px">`,
    `<tr><td style="border-radius:8px;background:${BRAND.sea}">`,
    `<a href="${escapeHtml(action.url)}"`,
    ` style="display:inline-block;padding:12px 22px;font-size:14px;font-weight:600;color:#ffffff;text-decoration:none">`,
    `${escapeHtml(action.label)}</a>`,
    `</td></tr></table>`,
  ].join('');
}

function renderSection(section: EmailSection, isLast: boolean): string {
  const parts: string[] = [];

  if (section.heading) {
    parts.push(
      `<h2 style="margin:${parts.length ? '24px' : '0'} 0 8px;font-size:15px;letter-spacing:0.01em;text-transform:uppercase;color:${BRAND.muted}">${escapeHtml(
        section.heading,
      )}</h2>`,
    );
  }

  for (const paragraph of section.paragraphs ?? []) {
    parts.push(
      `<p style="margin:0 0 10px;font-size:15px;line-height:1.6;color:${BRAND.ink}">${escapeHtml(
        paragraph,
      )}</p>`,
    );
  }

  if (section.fields?.length) parts.push(renderFields(section.fields));

  if (section.action) parts.push(renderAction(section.action, 'link'));

  if (section.note) {
    parts.push(
      `<p style="margin:12px 0 0;font-size:13px;line-height:1.6;color:${BRAND.muted}">${escapeHtml(
        section.note,
      )}</p>`,
    );
  }

  return `<div style="padding:20px 0;border-bottom:${isLast ? 'none' : `1px solid ${BRAND.line}`}">${parts.join(
    '',
  )}</div>`;
}

/** The HTML body. Inline styles only, plus one media query for small screens. */
export function renderEmailHtml(doc: EmailDocument): string {
  const sections = doc.sections
    .map((section, index) => renderSection(section, index === doc.sections.length - 1))
    .join('');

  return [
    '<!doctype html>',
    '<html><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1">',
    '<meta name="color-scheme" content="light">',
    '<style>',
    `@media only screen and (max-width:600px){.gtour-shell{width:100% !important}.gtour-pad{padding:24px 18px !important}}`,
    '</style></head>',
    `<body style="margin:0;padding:0;background:${BRAND.sand};">`,
    `<div style="display:none;max-height:0;overflow:hidden;opacity:0">${escapeHtml(doc.preheader)}</div>`,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${BRAND.sand}">`,
    '<tr><td align="center" style="padding:32px 12px">',
    `<table role="presentation" class="gtour-shell" width="600" cellpadding="0" cellspacing="0"`,
    ` style="width:600px;max-width:600px;background:${BRAND.panel};border-radius:16px;overflow:hidden;border:1px solid ${BRAND.line}">`,
    // Masthead
    '<tr><td style="background:' + BRAND.sea + ';padding:20px 28px">',
    '<span style="font-size:20px;font-weight:700;letter-spacing:0.04em;color:#ffffff">GTour</span>',
    '<span style="font-size:12px;color:#cdfaf3;padding-left:10px">Global Tourism Platform</span>',
    '</td></tr>',
    '<tr><td class="gtour-pad" style="padding:32px 28px 28px">',
    `<h1 style="margin:0 0 6px;font-size:24px;line-height:1.3;color:${BRAND.ink}">${escapeHtml(
      doc.heading,
    )}</h1>`,
    doc.subheading
      ? `<p style="margin:0 0 4px;font-size:14px;letter-spacing:0.06em;text-transform:uppercase;color:${BRAND.sea}">${escapeHtml(
          doc.subheading,
        )}</p>`
      : '',
    sections,
    renderAction(doc.action),
    '</td></tr>',
    // Footer
    '<tr><td style="background:' + BRAND.sand + ';padding:20px 28px;border-top:1px solid ' + BRAND.line + '">',
    `<p style="margin:0 0 6px;font-size:12px;line-height:1.6;color:${BRAND.muted}">${escapeHtml(
      doc.footerNote ?? 'You are receiving this because you have a GTour account.',
    )}</p>`,
    `<p style="margin:0;font-size:12px;color:${BRAND.muted}">GTour — Global Tourism Platform · Dhaka, Bangladesh</p>`,
    '</td></tr>',
    '</table></td></tr></table></body></html>',
  ].join('');
}

/** The plain-text alternative. Every link is printed in full so it stays usable. */
export function renderEmailText(doc: EmailDocument): string {
  const lines: string[] = ['GTOUR — GLOBAL TOURISM PLATFORM', '', doc.heading.toUpperCase()];
  if (doc.subheading) lines.push(doc.subheading);
  lines.push('');

  for (const section of doc.sections) {
    if (section.heading) lines.push(`-- ${section.heading} --`);
    for (const paragraph of section.paragraphs ?? []) lines.push(paragraph);
    for (const field of section.fields ?? []) lines.push(`${field.label}: ${field.value}`);
    if (section.action) lines.push(`${section.action.label}: ${section.action.url}`);
    if (section.note) lines.push(section.note);
    lines.push('');
  }

  if (doc.action) lines.push(`${doc.action.label}: ${doc.action.url}`, '');

  lines.push(
    doc.footerNote ?? 'You are receiving this because you have a GTour account.',
    'GTour — Global Tourism Platform',
  );

  return lines.join('\n');
}
