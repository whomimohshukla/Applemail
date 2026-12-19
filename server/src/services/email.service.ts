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
// Never send SMTP credentials over an unencrypted channel in production.
// Explicit SMTP_REQUIRE_TLS=false is available for a trusted local relay.
const requireSmtpTls = env.SMTP_REQUIRE_TLS ?? env.NODE_ENV === "production";

const transporter = smtpConfigured
  ? nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_SECURE,
      pool: true,
      maxConnections: 5,
      maxMessages: 100,
      ...(requireSmtpTls && !env.SMTP_SECURE ? { requireTLS: true } : {}),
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
  // Gmail (and most providers) require the From address to be a real mailbox.
  // SMTP_FROM may be a display name like "ApplyEmail", so attach the
  // authenticated user address when no address is present.
  const from = !env.SMTP_FROM.includes("@") && env.SMTP_USER?.includes("@")
    ? `${env.SMTP_FROM} <${env.SMTP_USER}>`
    : env.SMTP_FROM;
  return { transporter, from };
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

const appUrl = env.CLIENT_URL.replace(/\/$/, "");
const billingUrl = `${appUrl}/billing`;
const workspaceUrl = `${appUrl}/workspace`;
const trialLine = env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET
  ? "Plans start at ₹249/month."
  : "Start free with 3 searches/month — Starter and Pro activate instantly in test mode.";

/** Shared shell so every email has the same warm, solid-color ApplyEmail look. */
function emailShell({ title, body, footer }: { title: string; body: string; footer?: string }) {
  return `
    <div style="background:#f7f5f0;padding:40px 16px;font-family:Arial,Helvetica,sans-serif;color:#24211c">
      <div style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #e7e3da;border-radius:18px;overflow:hidden">
        <div style="height:5px;background:#a4b885"></div>
        <div style="padding:34px 34px 30px">
          <div style="font-size:12px;font-weight:700;letter-spacing:2.4px;color:#575349">APPLYEMAIL</div>
          <h1 style="margin:24px 0 12px;font-size:24px;line-height:1.25;color:#15130f">${title}</h1>
          ${body}
        </div>
        <div style="border-top:1px solid #efebe3;background:#fbfaf6;padding:18px 34px;font-size:12px;line-height:1.6;color:#77705f">
          ${footer ?? `Sent by ApplyEmail. Questions? Reply to this email.`}
        </div>
      </div>
    </div>`;
}

function promoBlock() {
  return `
    <div style="margin:28px 0 6px;padding:20px;border:1px solid #f0e2b4;border-radius:14px;background:#fdf6e3">
      <p style="margin:0;font-size:11px;font-weight:700;letter-spacing:1.6px;color:#7a6423">STARTER &amp; PRO</p>
      <p style="margin:8px 0 4px;font-size:16px;font-weight:700;color:#24211c">More contact details, more replies</p>
      <p style="margin:0;font-size:13px;line-height:1.6;color:#5d574c">
        Verified work emails, phone numbers and social profiles, 30 or 100 company searches a month, personalized sending and automatic follow-ups. ${trialLine}
      </p>
      <a href="${billingUrl}" style="display:inline-block;margin-top:14px;padding:10px 16px;border-radius:10px;background:#1a1813;color:#ffffff;font-size:13px;font-weight:600;text-decoration:none">
        See plans →
      </a>
    </div>`;
}

export async function deliverEmailVerificationCode(email: string, name: string, code: string) {
  const { transporter: mailer, from } = requireTransport();
  const safeName = escapeHtml(name);

  await mailer.sendMail({
    from,
    to: email,
    subject: "Your ApplyEmail sign-in code",
    text: `Hi ${name},\n\nYour ApplyEmail verification code is ${code}. It expires in 10 minutes. If you did not request this, you can ignore this email.\n\nApplyEmail`,
    html: emailShell({
      title: "Your sign-in code",
      body: `
        <p style="margin:0 0 18px;font-size:15px;line-height:1.65;color:#57534e">Hi ${safeName}, enter this code to securely sign in to ApplyEmail.</p>
        <div style="margin:22px 0;padding:18px;border:1px solid #e7e3da;border-radius:12px;text-align:center;font-family:monospace;font-size:32px;font-weight:700;letter-spacing:8px;color:#15130f">${code}</div>
        <p style="margin:0;font-size:13px;line-height:1.6;color:#78716c">This code expires in 10 minutes. Never share it with anyone. If you did not request it, you can safely ignore this email.</p>`
    })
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
    subject: "New sign-in to your ApplyEmail account",
    text: `Hi ${name},\n\nYour ApplyEmail account was just accessed using ${method}.\nTime: ${time}\n\nIf this was you, no action is needed. If you do not recognize this sign-in, secure the email or identity-provider account connected to ApplyEmail.\n\n${trialLine} ${billingUrl}\n\nApplyEmail`,
    html: emailShell({
      title: "New sign-in detected",
      body: `
        <p style="margin:0 0 18px;font-size:15px;line-height:1.65;color:#57534e">Hi ${safeName}, your ApplyEmail account was just accessed.</p>
        <div style="margin:20px 0;padding:16px 18px;background:#faf9f7;border:1px solid #e7e3da;border-radius:12px">
          <p style="margin:0 0 6px;font-size:13px;color:#78716c">Sign-in method</p>
          <p style="margin:0;font-size:15px;font-weight:600">${safeMethod}</p>
          <p style="margin:14px 0 0;font-size:13px;color:#78716c">Time (UTC)</p>
          <p style="margin:4px 0 0;font-size:14px">${escapeHtml(time)}</p>
        </div>
        <p style="margin:0;font-size:13px;line-height:1.6;color:#78716c">If this was you, no action is needed. If you do not recognize this sign-in, secure the email or identity-provider account connected to ApplyEmail.</p>
        ${promoBlock()}`
    })
  });
}

export async function deliverWelcomeEmail(email: string, name: string) {
  const { transporter: mailer, from } = requireTransport();
  const safeName = escapeHtml(name);

  await mailer.sendMail({
    from,
    to: email,
    subject: "Welcome to ApplyEmail",
    text: `Hi ${name},\n\nWelcome to ApplyEmail. Add your resume, describe the companies you want to find, and we will research real matches with sources on the Free plan. Starter and Pro add verified work emails, personalized sending, and automatic follow-ups.\n\n${trialLine} ${billingUrl}\n\nApplyEmail`,
    html: emailShell({
      title: `Welcome, ${safeName.split(" ")[0] || "there"}.`,
      body: `
        <p style="margin:0 0 16px;font-size:15px;line-height:1.65;color:#57534e">You are set up. Here is the whole flow in one place:</p>
        <ol style="margin:0 0 8px;padding-left:20px;font-size:14px;line-height:1.9;color:#45423a">
          <li>Add your resume so matches are grounded in your experience.</li>
          <li>Describe the companies you want and review sourced results.</li>
          <li>Open a company to find the people who actually decide.</li>
          <li>On Starter and Pro, send a personalized email with your resume attached.</li>
          <li>Let the follow-up go out automatically if there is no reply.</li>
        </ol>
        <a href="${workspaceUrl}" style="display:inline-block;margin-top:18px;padding:11px 18px;border-radius:10px;background:#1a1813;color:#ffffff;font-size:14px;font-weight:600;text-decoration:none">
          Start your first search →
        </a>
        ${promoBlock()}`,
      footer: `You are receiving this because you created an ApplyEmail account.`
    })
  });
}
