import { APP_NAME } from "../../lib/app-name";
import { logger } from "../../lib/logger";
import { mailer } from "../../lib/mailer";
import { button, emailLayout, escapeHtml, linkFallback, note, paragraph } from "./email-layout";

// Invite and password-reset emails, in the same layout as every other email

interface AccountEmail {
  subject: string;
  heading: string;
  intro: string[];
  link: { href: string; label: string };
  security: string;
}

export function buildAccountEmail(e: AccountEmail) {
  const html = emailLayout({
    preheader: e.intro[0],
    heading: e.heading,
    body: [
      ...e.intro.map((p) => paragraph(escapeHtml(p))),
      button(e.link.href, e.link.label),
      linkFallback(e.link.href),
      note(escapeHtml(e.security)),
    ].join(""),
    footerNote: `You received this because of activity on your ${APP_NAME} account.`,
  });
  const text = [...e.intro, `${e.link.label}: ${e.link.href}`, e.security, `- ${APP_NAME}`].join(
    "\n\n"
  );
  return { subject: e.subject, html, text };
}

// Errors are logged, not thrown: the account change itself has already worked.
// Returns whether the email went out
async function send(to: string, e: AccountEmail) {
  try {
    await mailer.send({ to, ...buildAccountEmail(e) });
    return true;
  } catch (err) {
    logger.warn({ err }, "account email failed");
    return false;
  }
}

export const inviteEmail = (name: string, link: string): AccountEmail => ({
  subject: `You're invited to the ${APP_NAME}`,
  heading: "You're invited",
  intro: [
    `Hi ${name}, you've been given access to the ${APP_NAME}, where the current issued revision of every drawing is kept.`,
    "Choose your password to get started. You'll sign in with this email address.",
  ],
  link: { href: link, label: "Choose your password" },
  security:
    "This link works once and expires in 72 hours. If you weren't expecting this invitation, you can ignore this email.",
});

export const resetEmail = (link: string): AccountEmail => ({
  subject: `Reset your ${APP_NAME} password`,
  heading: "Reset your password",
  intro: ["An administrator sent you a link to choose a new password for your account."],
  link: { href: link, label: "Choose a new password" },
  security:
    "This link works once and expires in 30 minutes. If you didn't expect it, ignore this email: your password stays the same.",
});

export const sendInvite = (to: string, name: string, link: string) =>
  send(to, inviteEmail(name, link));
export const sendPasswordReset = (to: string, link: string) => send(to, resetEmail(link));
