import { APP_NAME } from "../../lib/app-name";
import { logger } from "../../lib/logger";
import { mailer } from "../../lib/mailer";

const esc = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!
  );

function build(
  heading: string,
  intro: string[],
  link: { href: string; label: string },
  security: string
) {
  const html = `<!doctype html><html><body style="font-family:Arial,sans-serif;color:#222;line-height:1.5">
<h2 style="margin:0 0 12px">${esc(heading)}</h2>
${intro.map((p) => `<p>${esc(p)}</p>`).join("")}
<p><a href="${esc(link.href)}" style="display:inline-block;background:#f28c28;color:#fff;padding:10px 18px;border-radius:4px;text-decoration:none;font-weight:bold">${esc(link.label)}</a></p>
<p style="font-size:12px;color:#666">If the button doesn't work, open this link: ${esc(link.href)}</p>
<p style="font-size:12px;color:#666;background:#f5f5f5;padding:10px">${esc(security)}</p>
<p style="font-size:12px;color:#999">${esc(APP_NAME)}</p>
</body></html>`;
  const text = [...intro, `${link.label}: ${link.href}`, security, `- ${APP_NAME}`].join("\n\n");
  return { html, text };
}

// Errors are logged, not thrown: the account change itself has already worked.
// Returns whether the email went out
async function send(to: string, subject: string, body: { html: string; text: string }) {
  try {
    await mailer.send({ to, subject, ...body });
    return true;
  } catch (err) {
    logger.warn({ err }, "account email failed");
    return false;
  }
}

export function sendInvite(to: string, name: string, link: string) {
  return send(
    to,
    `You're invited to ${APP_NAME}`,
    build(
      "You're invited",
      [
        `Hello ${name}, you've been given access to ${APP_NAME}, where the current revision of every drawing is kept.`,
        "Choose your password to get started. You'll sign in with this email address.",
      ],
      { href: link, label: "Choose your password" },
      "This link works once and expires in 72 hours. If you weren't expecting this invitation, you can ignore this email."
    )
  );
}

export function sendPasswordReset(to: string, link: string) {
  return send(
    to,
    `Reset your ${APP_NAME} password`,
    build(
      "Reset your password",
      ["An administrator sent you a link to choose a new password."],
      { href: link, label: "Choose a new password" },
      "This link works once and expires in 30 minutes. If you didn't expect it, ignore this email: your password stays the same."
    )
  );
}
