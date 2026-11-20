import { env } from "../../config/env";
import { APP_NAME } from "../../lib/app-name";

// The one look for every email, same as the dashboard app. Email clients ignore <style>
// and web fonts, so everything is inline, in tables, with system fonts: white card,
// logo, one heading, details, one button

export const COMPANY_NAME = "Ong Teng Chong Building Contractor Pte Ltd";

const FONT = "'Segoe UI',Roboto,'Helvetica Neue',Helvetica,Arial,sans-serif";
const INK = "#1F2933";
const BODY = "#3E4C59";
const MUTED = "#7B8794";
const LINE = "#E4E7EB";
const PAGE = "#F2F4F7";
const PANEL = "#F8F9FA";
export const BRAND = "#E8711C";

export const TONES = {
  info: { text: "#9A4A0F", background: "#FDF0E6" },
  success: { text: "#1B6B2F", background: "#E6F4EA" },
  warning: { text: "#8A5A00", background: "#FFF4D6" },
  danger: { text: "#A61B1B", background: "#FDE8E8" },
} as const;
export type Tone = keyof typeof TONES;

export const appLink = (path = "") => `${env.APP_URL}${path}`;

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function paragraph(html: string): string {
  return `<p style="margin:0 0 16px; font-family:${FONT}; font-size:15px; line-height:24px; color:${BODY};">${html}</p>`;
}

// A small coloured label above the heading, e.g. "For review"
export function statusLabel(text: string, tone: Tone): string {
  const t = TONES[tone];
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 14px;"><tr>
    <td style="background:${t.background}; border-radius:3px; padding:4px 10px; font-family:${FONT}; font-size:12px; font-weight:600; letter-spacing:0.02em; color:${t.text};">${escapeHtml(text)}</td>
  </tr></table>`;
}

// Label / value rows in a bordered box. Empty values are left out
export function detailsTable(
  rows: [label: string, value: string | null | undefined][],
  href?: string
): string {
  const shown = rows.filter((r): r is [string, string] => Boolean(r[1]));
  const cells = shown
    .map(([label, value], i) => {
      const border = i === shown.length - 1 ? "" : `border-bottom:1px solid ${LINE};`;
      const text =
        i === 0 && href
          ? `<a href="${escapeHtml(href)}" style="color:${INK}; text-decoration:none;">${escapeHtml(value)}</a>`
          : escapeHtml(value);
      return `<tr>
        <td style="${border} padding:10px 16px; width:32%; vertical-align:top; font-family:${FONT}; font-size:13px; color:${MUTED};">${escapeHtml(label)}</td>
        <td style="${border} padding:10px 16px; font-family:${FONT}; font-size:14px; font-weight:600; color:${INK};">${text}</td>
      </tr>`;
    })
    .join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 16px; border:1px solid ${LINE}; border-radius:4px; border-collapse:separate;">${cells}</table>`;
}

// A button that works in Outlook too (the link fills a table cell)
export function button(href: string, label: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 24px;"><tr>
    <td style="background:${BRAND}; border-radius:4px;">
      <a href="${escapeHtml(href)}" style="display:inline-block; padding:12px 24px; font-family:${FONT}; font-size:15px; font-weight:600; color:#FFFFFF; text-decoration:none;">${escapeHtml(label)}</a>
    </td>
  </tr></table>`;
}

// For people whose email app hides the button
export function linkFallback(href: string): string {
  return `<p style="margin:0 0 16px; font-family:${FONT}; font-size:13px; line-height:20px; color:${MUTED};">If the button doesn't work, copy this link into your browser:<br>
    <a href="${escapeHtml(href)}" style="color:${BRAND}; word-break:break-all;">${escapeHtml(href)}</a></p>`;
}

// A grey box for notes ("This link expires in 30 minutes")
export function note(html: string): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 8px;"><tr>
    <td style="background:${PANEL}; border-left:3px solid ${LINE}; padding:12px 16px; font-family:${FONT}; font-size:13px; line-height:20px; color:${BODY};">${html}</td>
  </tr></table>`;
}

export function emailLayout({
  preheader,
  heading,
  body,
  footerNote,
}: {
  // The preview line next to the subject in the inbox
  preheader: string;
  heading: string;
  // Already-built HTML (paragraph, detailsTable, button...)
  body: string;
  // Why they got it
  footerNote: string;
}): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<title>${escapeHtml(heading)}</title>
</head>
<body style="margin:0; padding:0; background:${PAGE};">
  <div style="display:none; max-height:0; overflow:hidden; opacity:0;">${escapeHtml(preheader)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${PAGE};">
    <tr>
      <td align="center" style="padding:32px 12px;">
        <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%; max-width:600px; background:#FFFFFF; border:1px solid ${LINE}; border-radius:4px;">
          <tr>
            <td style="padding:20px 32px; border-bottom:1px solid ${LINE};">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
                <td><img src="${appLink("/ong-teng-logo.png")}" width="188" height="32" alt="OTCBC" style="display:block; border:0; font-family:${FONT}; font-size:14px; font-weight:700; color:${INK};"></td>
                <td align="right" style="font-family:${FONT}; font-size:12px; font-weight:600; color:${MUTED};">${escapeHtml(APP_NAME)}</td>
              </tr></table>
            </td>
          </tr>
          <tr>
            <td style="padding:32px 32px 8px;">
              <h1 style="margin:0 0 16px; font-family:${FONT}; font-size:22px; line-height:30px; font-weight:700; color:${INK};">${escapeHtml(heading)}</h1>
              ${body}
            </td>
          </tr>
          <tr>
            <td style="padding:20px 32px 24px; border-top:1px solid ${LINE}; background:${PANEL}; border-radius:0 0 4px 4px;">
              <p style="margin:0 0 6px; font-family:${FONT}; font-size:12px; line-height:18px; color:${MUTED};">${escapeHtml(footerNote)}</p>
              <p style="margin:0; font-family:${FONT}; font-size:12px; line-height:18px; color:${MUTED};">This is an automated message from the ${escapeHtml(APP_NAME)}. Please don't reply to this email.<br>&copy; ${COMPANY_NAME}</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}
