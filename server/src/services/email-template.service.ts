import type { ResumeLinks } from "./research.schemas.js";

/**
 * Shared HTML/text rendering for every outgoing ApplyEmail message.
 *
 * Outreach and campaign emails are sent as multipart/alternative: the same
 * content as text and as HTML. The HTML is deliberately plain — the same
 * markup Gmail Compose produces when a person types an email by hand:
 * paragraphs, a bullet list, links and a plain signature, with no inline
 * styles, no font choices, no colors, no card and no branding. The recipient
 * should see a personal email from the sender, not a designed template.
 * The signature is parsed out of the AI-written body when present, and
 * completed from the resume profile when it is not.
 */

export type SignatureLink = { label: string; url: string };

export type EmailSignature = {
  name?: string | null;
  role?: string | null;
  email?: string | null;
  phone?: string | null;
  links?: SignatureLink[];
};

const LINK_LINE = /^(portfolio|github|linkedin|website|blog|twitter|x|facebook|instagram|youtube|medium|dev\.to|dribbble|behance|codepen|stack overflow|stackoverflow|kaggle|leetcode|email|phone)\s*:\s*(.+)$/i;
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
    return `<a href="${escapeAttribute(url)}">${url}</a>${trailing}`;
  });
}

function contentToHtml(content: string) {
  const blocks = content.replace(/\r\n/g, "\n").split(/\n{2,}/).filter((block) => block.trim());
  return blocks.map((block) => {
    const lines = block.split("\n");
    const bulletLines = lines.filter((line) => /^\s*[-•]\s+/.test(line));
    if (bulletLines.length === lines.length && lines.length > 0) {
      return `<ul>${lines.map((line) =>
        `<li>${linkify(escapeHtml(line.replace(/^\s*[-•]\s+/, "")))}</li>`
      ).join("")}</ul>`;
    }
    return `<p>${lines.map((line) => linkify(escapeHtml(line))).join("<br>")}</p>`;
  }).join("");
}

type ParsedSignature = {
  content: string;
  closing: string | null;
  name: string | null;
  role: string | null;
  email: string | null;
  phone: string | null;
  links: SignatureLink[];
  extras: string[];
};

const CANONICAL_LINK_LABELS: Record<string, string> = {
  portfolio: "Portfolio",
  github: "GitHub",
  linkedin: "LinkedIn",
  website: "Website",
  blog: "Blog",
  twitter: "Twitter",
  x: "X",
  facebook: "Facebook",
  instagram: "Instagram",
  youtube: "YouTube",
  medium: "Medium",
  "dev.to": "Dev.to",
  dribbble: "Dribbble",
  behance: "Behance",
  codepen: "CodePen",
  "stack overflow": "Stack Overflow",
  stackoverflow: "Stack Overflow",
  kaggle: "Kaggle",
  leetcode: "LeetCode",
  email: "Email",
  phone: "Phone",
};

function parseSignatureSegment(
  segment: string,
  state: { links: SignatureLink[]; email: string | null; phone: string | null }
): boolean {
  const match = LINK_LINE.exec(segment.trim());
  if (!match) return false;
  const label = match[1]!.toLowerCase();
  const value = match[2]!.trim();
  if (label === "email") {
    const email = value.replace(/^mailto:/i, "").split("?")[0]?.trim();
    if (email) state.email = email;
    return true;
  }
  if (label === "phone") {
    const phone = value.replace(/^tel:/i, "").trim();
    if (phone) state.phone = phone;
    return true;
  }
  const url = safeUrl(value);
  if (!url) return true;
  const prettyLabel = CANONICAL_LINK_LABELS[label] ?? label.charAt(0).toUpperCase() + label.slice(1);
  if (!state.links.some((link) => link.url === url)) state.links.push({ label: prettyLabel, url });
  return true;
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
    return { content: body.trim(), closing: null, name: null, role: null, email: null, phone: null, links: [], extras: [] };
  }

  const content = lines.slice(0, closingIndex).join("\n").trim();
  const closing = lines[closingIndex]!.trim();
  const links: SignatureLink[] = [];
  const extras: string[] = [];
  const contactState: { links: SignatureLink[]; email: string | null; phone: string | null } = {
    links,
    email: null,
    phone: null
  };
  let name: string | null = null;
  let role: string | null = null;

  for (const raw of lines.slice(closingIndex + 1)) {
    const line = raw.trim();
    if (!line) continue;
    if (LINK_LINE.test(line) || /\|\s*\w+\s*:/.test(line)) {
      for (const segment of line.split(/\s+\|\s+/)) {
        parseSignatureSegment(segment, contactState);
      }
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

  return { content, closing, name, role, email: contactState.email, phone: contactState.phone, links, extras };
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
    ["github", "GitHub"],
    ["linkedin", "LinkedIn"],
    ["portfolio", "Portfolio"],
    ["website", "Website"],
    ["twitter", "Twitter"],
    ["facebook", "Facebook"],
    ["instagram", "Instagram"],
    ["youtube", "YouTube"],
    ["blog", "Blog"],
    ["medium", "Medium"],
    ["devto", "Dev.to"],
    ["dribbble", "Dribbble"],
    ["behance", "Behance"],
    ["codepen", "CodePen"],
    ["stackoverflow", "Stack Overflow"],
    ["kaggle", "Kaggle"],
    ["leetcode", "LeetCode"]
  ];
  return ordered.flatMap(([key, label]) => {
    const value = links[key];
    if (!value) return [];
    const url = safeUrl(value);
    return url ? [{ label, url }] : [];
  });
}

/**
 * Render the email body as plain Gmail-Compose-style HTML and return both
 * that and the plain-text version that goes into the multipart message.
 * No inline styles, no fonts, no colors, no branding — just paragraphs,
 * bullets, links and a plain signature.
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
  // Contact lines come from the body's own signature when present, else
  // from the caller's signature data (resume-extracted email/phone for
  // first emails; follow-ups pass neither so they stay a short nudge).
  const email = parsed.email ?? fallback.email ?? null;
  const phone = parsed.phone ?? fallback.phone ?? null;

  const hasSignature = Boolean(name || role || email || phone || links.length > 0);
  const closing = parsed.closing ?? (hasSignature ? "Best regards," : null);

  // Plain, unstyled signature lines mirroring the text version exactly:
  // name, current role, Email, Phone, then one `Label: url` line per link.
  const signatureLines: string[] = [];
  if (name) signatureLines.push(escapeHtml(name));
  if (role) signatureLines.push(escapeHtml(role));
  if (email) {
    signatureLines.push(`Email: <a href="mailto:${escapeAttribute(email)}">${escapeHtml(email)}</a>`);
  }
  if (phone) {
    const telHref = phone.replace(/[^\d+]/g, "");
    signatureLines.push(`Phone: <a href="tel:${escapeAttribute(telHref)}">${escapeHtml(phone)}</a>`);
  }
  for (const link of links) {
    const display = link.url.startsWith("mailto:") ? link.url.slice("mailto:".length) : link.url;
    signatureLines.push(`${escapeHtml(link.label)}: <a href="${escapeAttribute(link.url)}">${escapeHtml(display)}</a>`);
  }
  const signatureHtml = hasSignature && signatureLines.length > 0
    ? `<p>${signatureLines.join("<br>")}</p>`
    : "";

  // Deliberately plain: this is a personal email from the candidate, not a
  // product announcement. No logo, no brand colors, no footer, and no
  // styling at all — no font type, no font size, nothing inline.
  const html = `<!doctype html>
<html>
  <head>
    <meta charset="utf-8">
  </head>
  <body>
    ${contentToHtml(parsed.content)}
    ${closing ? `<p>${escapeHtml(closing)}</p>` : ""}
    ${signatureHtml}
    ${parsed.extras.length > 0 ? `<p>${parsed.extras.map(escapeHtml).join("<br>")}</p>` : ""}
  </body>
</html>`;

  const textSignature = hasSignature
    ? [
        closing,
        name,
        role,
        email ? `Email: ${email}` : null,
        phone ? `Phone: ${phone}` : null,
        ...links.map((link) => `${link.label}: ${link.url.startsWith("mailto:") ? link.url.slice("mailto:".length) : link.url}`)
      ].filter(Boolean).join("\n")
    : "";
  let text = parsed.closing
    ? input.body.trim()
    : [parsed.content, textSignature].filter(Boolean).join("\n\n");

  // The body already had a signature, but it may be missing the resume
  // contact lines we merged into the HTML version. Keep text-only
  // clients in sync, in Email → Phone → links order.
  if (parsed.closing) {
    const missing = [
      name && !text.includes(name) ? name : null,
      role && !text.includes(role) ? role : null,
      email && !text.includes(email) ? `Email: ${email}` : null,
      phone && !text.includes(phone) ? `Phone: ${phone}` : null,
      ...links.filter((link) => !text.includes(link.url)).map((link) => `${link.label}: ${link.url.startsWith("mailto:") ? link.url.slice("mailto:".length) : link.url}`)
    ].filter((value): value is string => Boolean(value));
    if (missing.length > 0) text += `\n${missing.join("\n")}`;
  }

  return { html, text };
}

/**
 * Plain-text rendering for emails sent to employees/people.
 *
 * Employee-facing mail is sent as text/plain only — no HTML part at all —
 * so it arrives exactly like a message the sender typed by hand in Gmail:
 * their own words, `- ` bullets, plain URLs and a typed sign-off. Nothing
 * in the message reveals it was composed or sent by a tool. The text is
 * the sender's edited body verbatim, completed with the plain sign-off
 * lines (name / current role / Email / Phone / links) only when the body
 * doesn't have them.
 */
export function renderPlainTextEmail(input: {
  body: string;
  signature?: EmailSignature | null;
}): { text: string } {
  return { text: renderProfessionalEmail(input).text.trim() };
}
