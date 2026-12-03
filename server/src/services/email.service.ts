import nodemailer from "nodemailer";
import { env } from "../config/env.js";

const hasSmtpUser = Boolean(env.SMTP_USER?.trim());
const smtpPassword = env.SMTP_PASS || env.SMTP_PASSWORD;
const hasSmtpPassword = Boolean(smtpPassword);
const smtpConfigurationError = !env.SMTP_HOST?.trim() || !env.SMTP_FROM?.trim()
  ? "Set SMTP_HOST and SMTP_FROM in server/.env."
  : hasSmtpUser !== hasSmtpPassword
    ? "Set both SMTP_USER and SMTP_PASSWORD in server/.env, or leave both blank for an unauthenticated SMTP server."
    : null;
const smtpConfigured = smtpConfigurationError === null;

const transporter = smtpConfigured
  ? nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_SECURE,
      pool: true,
      maxConnections: 5,
      maxMessages: 100,
      ...(hasSmtpUser && smtpPassword
        ? { auth: { user: env.SMTP_USER, pass: smtpPassword } }
        : {})
    })
  : null;

export function isEmailDeliveryConfigured() {
  return smtpConfigured;
}

export function getEmailDeliveryConfigurationError() {
  return smtpConfigurationError;
}

function requireTransport() {
  if (!transporter || !env.SMTP_FROM || smtpConfigurationError) {
    throw new Error(smtpConfigurationError ?? "SMTP email delivery is unavailable.");
  }
  return { transporter, from: env.SMTP_FROM };
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character] ?? character);
}

export async function deliverEmailVerificationCode(email: string, name: string, code: string) {
  const { transporter: mailer, from } = requireTransport();
  const safeName = escapeHtml(name);

  await mailer.sendMail({
    from,
    to: email,
    subject: "Your AppleMail sign-in code",
    text: `Hi ${name},\n\nYour AppleMail verification code is ${code}. It expires in 10 minutes. If you did not request this, you can ignore this email.\n\nAppleMail`,
    html: `
      <div style="background:#f7f6f3;padding:40px 16px;font-family:Arial,sans-serif;color:#292524">
        <div style="max-width:520px;margin:0 auto;background:#fff;border:1px solid #e7e5e4;border-radius:16px;padding:36px">
          <div style="font-size:13px;font-weight:700;letter-spacing:2px;color:#57534e">APPLEMAIL</div>
          <h1 style="font-size:24px;margin:28px 0 12px">Your sign-in code</h1>
          <p style="font-size:15px;line-height:1.6;color:#57534e">Hi ${safeName}, enter this code to securely sign in to your AppleMail account.</p>
          <div style="margin:28px 0;padding:18px;border:1px solid #e7e5e4;border-radius:12px;text-align:center;font-family:monospace;font-size:32px;font-weight:700;letter-spacing:8px">${code}</div>
          <p style="font-size:13px;line-height:1.6;color:#78716c">This code expires in 10 minutes. Never share it with anyone. If you did not request it, you can safely ignore this email.</p>
        </div>
      </div>`
  });
}

export async function deliverLoginNotification(email: string, name: string, method: string) {
  const { transporter: mailer, from } = requireTransport();
  const safeName = escapeHtml(name);
  const safeMethod = escapeHtml(method);
  const time = new Date().toUTCString();

  await mailer.sendMail({
    from,
    to: email,
    subject: "New sign-in to your AppleMail account",
    text: `Hi ${name},\n\nYour AppleMail account was just accessed using ${method}.\nTime: ${time}\n\nIf this was you, no action is needed. If you do not recognize this sign-in, secure the email or identity-provider account connected to AppleMail.\n\nAppleMail`,
    html: `
      <div style="background:#f7f6f3;padding:40px 16px;font-family:Arial,sans-serif;color:#292524">
        <div style="max-width:520px;margin:0 auto;background:#fff;border:1px solid #e7e5e4;border-radius:16px;padding:36px">
          <div style="font-size:13px;font-weight:700;letter-spacing:2px;color:#57534e">APPLEMAIL</div>
          <h1 style="font-size:24px;margin:28px 0 12px">New sign-in detected</h1>
          <p style="font-size:15px;line-height:1.6;color:#57534e">Hi ${safeName}, your AppleMail account was just accessed.</p>
          <div style="margin:24px 0;padding:16px 18px;background:#faf9f7;border:1px solid #e7e5e4;border-radius:12px">
            <p style="margin:0 0 8px;font-size:13px;color:#78716c">Sign-in method</p>
            <p style="margin:0;font-size:15px;font-weight:600">${safeMethod}</p>
            <p style="margin:14px 0 0;font-size:13px;color:#78716c">Time (UTC)</p>
            <p style="margin:4px 0 0;font-size:14px">${escapeHtml(time)}</p>
          </div>
          <p style="font-size:13px;line-height:1.6;color:#78716c">If this was you, no action is needed. If you do not recognize this sign-in, secure the email or identity-provider account connected to AppleMail.</p>
        </div>
      </div>`
  });
}
