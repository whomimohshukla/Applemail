import type { ResumeLinks } from "./research.schemas.js";

/**
 * Shared HTML/text rendering for every outgoing ApplyEmail message.
 *
 * Gmail renders HTML far better than plain text, so outreach and campaign
 * emails are sent as multipart/alternative: the same content as text and as a
 * clean, inline-styled HTML card. The signature is parsed out of the AI-written
 * body when present, and completed from the resume profile when it is not.
 */

export type SignatureLink = { label: string; url: string };

export type EmailSignature = {
  name?: string | null;
  role?: string | null;
  email?: string | null;
  links?: SignatureLink[];
};

const LINK_LINE = /^(portfolio|github|linkedin|website|blog|twitter|x|email|phone)\s*:\s*(.+)$/i;
const CLOSING_LINE = /^(best regards|kind regards|warm regards|regards|sincerely|best|thanks|thank you|cheers)[,!.]?$/i;

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character] ?? character);
}

function escapeAttribute(value: string) {
  return escapeHtml(value).replace(/`/g, "&#96;");
}

function safeUrl(value: string) {
  const trimmed = value.trim();
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^mailto:/i.test(trimmed)) return trimmed;
  if (/^[\w.+-]+@[\w.-]+\.[a-z]{2,}$/i.test(trimmed)) return `mailto:${trimmed}`;
  if (/^[\w-]+(\.[\w-]+)+(\/.*)?$/.test(trimmed)) return `https://${trimmed}`;
  return null;
}

function linkLabel(value: string) {
  return value
    .replace(/^mailto:/i, "")
    .replace(/^https?:\/\/(www\.)?/i, "")
    .replace(/\/$/, "");
}

function linkify(escapedText: string) {
  return escapedText.replace(/(https?:\/\/[^\s<]+)/g, (match) => {
    const trailing = /[.,;:!?)]+$/.exec(match)?.[0] ?? "";
    const url = trailing ? match.slice(0, -trailing.length) : match;
    return `<a href="${escapeAttribute(url)}" style="color:#4f5f3c;text-decoration:underline;">${url}</a>${trailing}`;
  });
}

function contentToHtml(content: string) {
  const blocks = content.replace(/\r\n/g, "\n").split(/\n{2,}/).filter((block) => block.trim());
  return blocks.map((block) => {
    const lines = block.split("\n");
    const bulletLines = lines.filter((line) => /^\s*[-•]\s+/.test(line));
    if (bulletLines.length === lines.length && lines.length > 0) {
      return `<ul style="margin:0 0 16px;padding-left:20px;">${lines.map((line) =>
        `<li style="margin:0 0 7px;">${linkify(escapeHtml(line.replace(/^\s*[-•]\s+/, "")))}</li>`
      ).join("")}</ul>`;
    }
    return `<p style="margin:0 0 14px;">${lines.map((line) => linkify(escapeHtml(line))).join("<br>")}</p>`;
  }).join("");
}

type ParsedSignature = {
  content: string;
  closing: string | null;
  name: string | null;
  role: string | null;
  links: SignatureLink[];
  extras: string[];
};

function parseSignatureLine(line: string, links: SignatureLink[]) {
  for (const segment of line.split(/\s+\|\s+/)) {
    const match = LINK_LINE.exec(segment.trim());
    if (!match) continue;
    const label = match[1]!.toLowerCase();
    const value = match[2]!.trim();
    const url = safeUrl(value);
    if (!url) continue;
    const prettyLabel = label === "x" ? "X" : label.charAt(0).toUpperCase() + label.slice(1);
    if (!links.some((link) => link.url === url)) links.push({ label: prettyLabel, url });
  }
}

function splitSignature(body: string): ParsedSignature {
  const lines = body.replace(/\r\n/g, "\n").split("\n");
  let closingIndex = -1;
  for (let index = lines.length - 1; index >= Math.max(0, lines.length - 14); index -= 1) {
    if (CLOSING_LINE.test(lines[index]!.trim())) {
      closingIndex = index;
      break;
    }
  }
  if (closingIndex === -1) {
    return { content: body.trim(), closing: null, name: null, role: null, links: [], extras: [] };
  }

  const content = lines.slice(0, closingIndex).join("\n").trim();
  const closing = lines[closingIndex]!.trim();
  const links: SignatureLink[] = [];
  const extras: string[] = [];
  let name: string | null = null;
  let role: string | null = null;

  for (const raw of lines.slice(closingIndex + 1)) {
    const line = raw.trim();
    if (!line) continue;
    if (LINK_LINE.test(line) || /\|\s*\w+\s*:/.test(line)) {
      parseSignatureLine(line, links);
      continue;
    }
    if (!name) {
      name = line;
      continue;
    }
    if (!role) {
      role = line;
      continue;
    }
    extras.push(line);
  }

  return { content, closing, name, role, links, extras };
}

function mergeLinks(primary: SignatureLink[], fallback: SignatureLink[]) {
  const merged = [...primary];
  for (const link of fallback) {
    if (!merged.some((item) => item.url === link.url)) merged.push(link);
  }
  return merged;
}

export function resumeSignatureLinks(links?: Partial<ResumeLinks> | null): SignatureLink[] {
  if (!links) return [];
  const ordered: Array<[keyof ResumeLinks, string]> = [
    ["linkedin", "LinkedIn"],
    ["github", "GitHub"],
    ["portfolio", "Portfolio"],
    ["website", "Website"]
  ];
  return ordered.flatMap(([key, label]) => {
    const value = links[key];
    if (!value) return [];
    const url = safeUrl(value);
    return url ? [{ label, url }] : [];
  });
}

/**
 * Render the email body as a compact professional card and return both the
 * HTML and the plain-text version that goes into the multipart message.
 */
export function renderProfessionalEmail(input: {
  body: string;
  signature?: EmailSignature | null;
}): { html: string; text: string } {
  const parsed = splitSignature(input.body);
  const fallback = input.signature ?? {};
  const name = parsed.name ?? fallback.name ?? null;
  const role = parsed.role ?? fallback.role ?? null;
  // Do not repeat links the body already contains (the examples put them
  // before the sign-off, so they are not part of the parsed signature).
  const links = mergeLinks(
    parsed.links,
    (fallback.links ?? []).filter((link) => !input.body.includes(link.url))
  );
  const email = fallback.email && !input.body.includes(fallback.email) ? fallback.email : null;

  const hasSignature = Boolean(name || role || links.length > 0);
  const closing = parsed.closing ?? (hasSignature ? "Best regards," : null);

  const signatureHtml = hasSignature
    ? `
      <div style="margin-top:20px;font-family:inherit;font-size:14px;line-height:1.6;color:#1f1f1f;">
        ${name ? `<strong>${escapeHtml(name)}</strong><br>` : ""}
        ${role ? `${escapeHtml(role)}<br>` : ""}
        ${email ? `<a href="mailto:${escapeAttribute(email)}" style="color:#1f1f1f;text-decoration:none;">${escapeHtml(email)}</a><br>` : ""}
        ${links.map((link) =>
          `<a href="${escapeAttribute(link.url)}" style="color:#1f1f1f;text-decoration:underline;">${escapeHtml(link.label)}</a>`
        ).join(" &middot; ")}
      </div>`
    : "";

  // Deliberately plain: this is a personal email from the candidate, not a
  // product announcement. No logo, no brand colors, no footer.
  const html = `<!doctype html>
<html>
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
  </head>
  <body style="margin:0;padding:0;background:#ffffff;color:#1f1f1f;">
    <div style="max-width:600px;margin:0 auto;padding:24px 20px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif;font-size:15px;line-height:1.65;">
      ${contentToHtml(parsed.content)}
      ${closing ? `<p style="margin:0 0 2px;">${escapeHtml(closing)}</p>` : ""}
      ${signatureHtml}
      ${parsed.extras.length > 0 ? `<p style="margin:10px 0 0;font-size:13px;color:#555555;">${parsed.extras.map(escapeHtml).join("<br>")}</p>` : ""}
    </div>
  </body>
</html>`;

  const textSignature = hasSignature
    ? [
        closing,
        name,
        role,
        email,
        ...links.map((link) => `${link.label}: ${link.url}`)
      ].filter(Boolean).join("\n")
    : "";
  let text = parsed.closing
    ? input.body.trim()
    : [parsed.content, textSignature].filter(Boolean).join("\n\n");

  // The body already had a signature, but it may be missing the resume links
  // we merged into the HTML version. Keep text-only clients in sync.
  if (parsed.closing) {
    const missing = [
      name && !text.includes(name) ? name : null,
      role && !text.includes(role) ? role : null,
      email && !text.includes(email) ? email : null,
      ...links.filter((link) => !text.includes(link.url)).map((link) => `${link.label}: ${link.url}`)
    ].filter((value): value is string => Boolean(value));
    if (missing.length > 0) text += `\n${missing.join("\n")}`;
  }

  return { html, text };
}
