import nodemailer from "nodemailer";
import { env } from "../config/env";
import { logger } from "./logger";

export interface Mail {
  to: string;
  subject: string;
  html: string;
  text: string;
}

export interface Mailer {
  send(mail: Mail): Promise<void>;
}

// Microsoft Graph, client credentials flow, sending as MAIL_FROM. The app registration
// needs Mail.Send (application) and should be limited to that one mailbox
function graphMailer(): Mailer {
  let token: { value: string; expiresAt: number } | undefined;
  async function accessToken() {
    if (token && token.expiresAt > Date.now() + 60_000) return token.value;
    const res = await fetch(
      `https://login.microsoftonline.com/${env.GRAPH_TENANT_ID}/oauth2/v2.0/token`,
      {
        method: "POST",
        body: new URLSearchParams({
          client_id: env.GRAPH_CLIENT_ID!,
          client_secret: env.GRAPH_CLIENT_SECRET!,
          scope: "https://graph.microsoft.com/.default",
          grant_type: "client_credentials",
        }),
      }
    );
    if (!res.ok) throw new Error(`Graph token request failed (${res.status})`);
    const body = (await res.json()) as { access_token: string; expires_in: number };
    token = { value: body.access_token, expiresAt: Date.now() + body.expires_in * 1000 };
    return token.value;
  }
  return {
    async send(mail) {
      const res = await fetch(
        `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(env.MAIL_FROM)}/sendMail`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${await accessToken()}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            message: {
              subject: mail.subject,
              body: { contentType: "HTML", content: mail.html },
              toRecipients: [{ emailAddress: { address: mail.to } }],
            },
            saveToSentItems: false,
          }),
        }
      );
      if (!res.ok) throw new Error(`Graph sendMail failed (${res.status})`);
    },
  };
}

// Resend's HTTPS API (as in the dashboard app): works where hosts block SMTP ports
function resendMailer(): Mailer {
  return {
    async send(mail) {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${env.RESEND_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: env.MAIL_FROM,
          to: mail.to,
          subject: mail.subject,
          text: mail.text,
          html: mail.html,
        }),
      });
      if (!res.ok)
        throw new Error(`Resend API error ${res.status}: ${(await res.text()).slice(0, 200)}`);
    },
  };
}

function smtpMailer(): Mailer {
  const transport = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
  });
  return {
    async send(mail) {
      await transport.sendMail({ from: env.MAIL_FROM, ...mail });
    },
  };
}

// Tests and local runs without a mail server. Logs who and what, never the body
export const sentMail: Mail[] = [];
function logMailer(): Mailer {
  return {
    async send(mail) {
      sentMail.push(mail);
      logger.info({ to: mail.to, subject: mail.subject }, "mail (log driver)");
    },
  };
}

const DRIVERS = { resend: resendMailer, graph: graphMailer, smtp: smtpMailer, log: logMailer };
export const mailer: Mailer = DRIVERS[env.MAIL_DRIVER]();
