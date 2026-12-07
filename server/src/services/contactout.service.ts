/**
 * ContactOut API integration.
 *
 * ContactOut responds in two different shapes depending on the endpoint/API
 * version in use:
 *
 *   Legacy /v1/search:
 *     { status: 200, profile: { emails: [{ value, confidenceLevel }] } }
 *
 *   Current API:
 *     { status_code: 200, profile: { work_email: [...], email: [...] } }
 *
 * Both are normalised below so an existing key keeps working.
 */

const CONTACTOUT_BASE_URL = "https://api.contactout.com";
const CONTACTOUT_TIMEOUT_MS = 20_000;
const EMAIL_PATTERN = /^[^\s@*]+@[^\s@*]+\.[^\s@*]+$/;

type JsonObject = Record<string, unknown>;

export interface ContactSearchParams {
  linkedinUrl?: string;
  firstName?: string;
  lastName?: string;
  companyName?: string;
  companyDomain?: string;
}

export interface ContactResult {
  email: string | null;
  firstName: string | null;
  lastName: string | null;
  fullName: string | null;
  position: string | null;
  company: string | null;
  linkedinUrl: string | null;
  phoneNumber: string | null;
  confidence: number;
  creditsUsed: number;
  creditsRemaining: number;
  verified: boolean;
  source: string;
}

export class ContactOutError extends Error {
  constructor(
    public readonly code:
      | "INVALID_API_KEY"
      | "SANDBOX_KEY"
      | "INSUFFICIENT_CREDITS"
      | "NOT_FOUND"
      | "RATE_LIMITED"
      | "NETWORK_ERROR"
      | "INVALID_RESPONSE",
    message: string
  ) {
    super(message);
    this.name = "ContactOutError";
  }
}

interface ContactOutHttpResult {
  httpStatus: number;
  json: unknown;
  sandbox: boolean;
}

interface EmailCandidate {
  email: string;
  confidence: number;
  guessed: boolean;
  restricted: boolean;
  work: boolean;
}

function isJsonObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function asEmail(value: unknown): string | null {
  const text = asString(value);
  if (!text) return null;
  return EMAIL_PATTERN.test(text) ? text : null;
}

function asNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function firstString(...values: unknown[]): string | null {
  for (const value of values) {
    const text = asString(value);
    if (text) return text;
  }
  return null;
}

function confidenceScore(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) {
    return Math.max(0, Math.min(100, value));
  }
  const text = asString(value)?.toLowerCase() ?? "";
  if (!text) return 0;
  if (text.includes("very high")) return 95;
  if (text.includes("high")) return 90;
  if (text.includes("medium") || text.includes("moderate")) return 60;
  if (text.includes("low")) return 30;
  const parsed = Number(text.replace("%", ""));
  return Number.isFinite(parsed) ? Math.max(0, Math.min(100, parsed)) : 0;
}

function collectEmailCandidates(
  value: unknown,
  output: EmailCandidate[],
  work: boolean,
  depth = 0
) {
  if (depth > 4 || value === null || value === undefined) return;

  if (typeof value === "string") {
    const email = asEmail(value);
    if (email) {
      output.push({ email, confidence: 0, guessed: false, restricted: false, work });
    }
    return;
  }

  if (Array.isArray(value)) {
    for (const item of value) collectEmailCandidates(item, output, work, depth + 1);
    return;
  }

  if (!isJsonObject(value)) return;

  const direct = asEmail(value.value) ?? asEmail(value.email) ?? asEmail(value.address);
  if (direct) {
    output.push({
      email: direct,
      confidence: confidenceScore(value.confidenceLevel ?? value.confidence),
      guessed: value.isGuess === true,
      restricted: value.isRestricted === true,
      work
    });
    return;
  }

  for (const nested of Object.values(value)) {
    if (isJsonObject(nested) || Array.isArray(nested)) {
      collectEmailCandidates(nested, output, work, depth + 1);
    }
  }
}

function extractEmails(response: JsonObject): EmailCandidate[] {
  const profile = isJsonObject(response.profile) ? response.profile : null;
  const data = isJsonObject(response.data) ? response.data : null;
  const contactInfo = profile && isJsonObject(profile.contact_info) ? profile.contact_info : null;
  const workEmailStatus = profile && isJsonObject(profile.work_email_status) ? profile.work_email_status : null;

  const candidates: EmailCandidate[] = [];
  const seen = new Set<string>();

  const push = (value: unknown, work: boolean) => {
    const found: EmailCandidate[] = [];
    collectEmailCandidates(value, found, work);
    for (const candidate of found) {
      const key = candidate.email.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      candidates.push(candidate);
    }
  };

  // Work emails first, then generic/profile emails, then personal emails.
  push(profile?.work_email, true);
  push(profile?.workEmail, true);
  push(profile?.work_emails, true);
  push(contactInfo?.work_emails, true);
  push(workEmailStatus ? Object.keys(workEmailStatus) : null, true);

  push(profile?.emails, false);
  push(profile?.email, false);
  push(data?.emails, false);
  push(data?.email, false);
  push(response.emails, false);
  push(response.email, false);

  push(profile?.personal_email, false);
  push(profile?.personalEmail, false);
  push(contactInfo?.emails, false);
  push(contactInfo?.personal_emails, false);

  return candidates.sort((a, b) => {
    if (a.work !== b.work) return a.work ? -1 : 1;
    if (a.guessed !== b.guessed) return a.guessed ? 1 : -1;
    if (a.restricted !== b.restricted) return a.restricted ? 1 : -1;
    return b.confidence - a.confidence;
  });
}

function phoneFromValue(value: unknown): string | null {
  if (typeof value === "string") return asString(value);
  if (Array.isArray(value)) {
    for (const item of value) {
      const phone = phoneFromValue(item);
      if (phone) return phone;
    }
    return null;
  }
  if (isJsonObject(value)) {
    return firstString(value.value, value.number, value.phone, value.phoneNumber);
  }
  return null;
}

function extractPhone(response: JsonObject): string | null {
  const profile = isJsonObject(response.profile) ? response.profile : null;
  const data = isJsonObject(response.data) ? response.data : null;
  const contactInfo = profile && isJsonObject(profile.contact_info) ? profile.contact_info : null;

  return (
    phoneFromValue(response.phone) ??
    phoneFromValue(response.phones) ??
    phoneFromValue(response.phoneNumbers) ??
    phoneFromValue(profile?.phone) ??
    phoneFromValue(profile?.phones) ??
    phoneFromValue(contactInfo?.phones) ??
    phoneFromValue(data?.phone) ??
    phoneFromValue(data?.phoneNumbers)
  );
}

function extractCompany(value: unknown): string | null {
  if (isJsonObject(value)) {
    return firstString(value.name, value.company_name, value.companyName, value.title);
  }
  return asString(value);
}

function responseStatus(response: JsonObject, httpStatus: number): number {
  return asNumber(response.status_code) ?? asNumber(response.status) ?? httpStatus;
}

function responseMessage(response: JsonObject): string | null {
  for (const value of [response.message, response.error, response.detail]) {
    const text = asString(value);
    if (text) return text;
    if (isJsonObject(value)) {
      const nested = firstString(value.message, value.error, value.detail);
      if (nested) return nested;
    }
    if (Array.isArray(value)) {
      const parts = value.map((item) => asString(item)).filter((item): item is string => Boolean(item));
      if (parts.length > 0) return parts.join("; ");
    }
  }
  return null;
}

function buildLegacyBody(params: ContactSearchParams): JsonObject {
  if (params.linkedinUrl) return { linkedin_url: params.linkedinUrl };

  const body: JsonObject = {};
  const fullName = [params.firstName, params.lastName].filter(Boolean).join(" ").trim();
  if (params.firstName) body.first_name = params.firstName;
  if (params.lastName) body.last_name = params.lastName;
  if (fullName) body.full_name = fullName;
  if (params.companyName) {
    body.company = params.companyName;
    body.company_name = params.companyName;
  }
  if (params.companyDomain) {
    body.domain = params.companyDomain;
    body.company_domain = params.companyDomain;
  }
  return body;
}

function buildEnrichBody(params: ContactSearchParams): JsonObject {
  const body: JsonObject = { include: ["work_email", "personal_email", "phone"] };

  if (params.linkedinUrl) {
    body.linkedin_url = params.linkedinUrl;
  } else {
    const fullName = [params.firstName, params.lastName].filter(Boolean).join(" ").trim();
    if (fullName) body.full_name = fullName;
    if (params.firstName) body.first_name = params.firstName;
    if (params.lastName) body.last_name = params.lastName;
    if (params.companyName) body.company = [params.companyName];
    if (params.companyDomain) body.company_domain = [params.companyDomain];
  }

  return body;
}

async function postContactOut(
  apiKey: string,
  path: string,
  body: JsonObject
): Promise<ContactOutHttpResult> {
  let response: Response;
  try {
    response = await fetch(`${CONTACTOUT_BASE_URL}${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        token: apiKey,
        // The legacy endpoint documents the Bearer header; the current API
        // documents `token`. Sending both keeps old keys working.
        ...(path.startsWith("/v1/search") ? { Authorization: `Bearer ${apiKey}` } : {})
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(CONTACTOUT_TIMEOUT_MS)
    });
  } catch {
    throw new ContactOutError("NETWORK_ERROR", "Failed to connect to ContactOut.");
  }

  const rawText = await response.text();
  let json: unknown = null;
  if (rawText.trim() !== "") {
    try {
      json = JSON.parse(rawText);
    } catch {
      json = null;
    }
  }

  const sandboxMessage =
    isJsonObject(json) && typeof json.message === "string"
      ? /sample response|book a call with our sales team/i.test(json.message)
      : false;

  return {
    httpStatus: response.status,
    json,
    sandbox: response.headers.get("x-co-sandbox") === "1" || sandboxMessage
  };
}

function assertContactParams(params: ContactSearchParams) {
  const hasLinkedIn = Boolean(params.linkedinUrl?.trim());
  const hasName = Boolean(params.firstName?.trim() || params.lastName?.trim());
  const hasCompany = Boolean(params.companyName?.trim() || params.companyDomain?.trim());

  if (!hasLinkedIn && !(hasName && hasCompany)) {
    throw new ContactOutError(
      "INVALID_RESPONSE",
      "A LinkedIn URL or a name plus company is required to look up a contact."
    );
  }
}

function parseContactResponse(json: unknown, httpStatus: number, creditsUsed: number): ContactResult {
  if (!isJsonObject(json)) {
    throw new ContactOutError(
      "INVALID_RESPONSE",
      "ContactOut returned an unreadable response. Try again in a moment."
    );
  }

  const status = responseStatus(json, httpStatus);
  const message = responseMessage(json);

  // ContactOut returns a docs-style sample profile plus a "book a call" note
  // for sandbox keys. Never persist that as a real person.
  if (message && /sample response|book a call with our sales team/i.test(message)) {
    throw new ContactOutError(
      "SANDBOX_KEY",
      "This ContactOut key is a sandbox/demo key, so ContactOut only returns sample data. Request full API access at contactout.com/meeting."
    );
  }

  if (httpStatus === 401 || httpStatus === 403 || status === 401 || status === 403) {
    if (/credit/i.test(message ?? "")) {
      throw new ContactOutError(
        "INSUFFICIENT_CREDITS",
        message ?? "ContactOut has no credits left for this lookup."
      );
    }
    throw new ContactOutError(
      "INVALID_API_KEY",
      message ?? "ContactOut rejected the saved API key."
    );
  }

  if (httpStatus === 402 || status === 402) {
    throw new ContactOutError(
      "INSUFFICIENT_CREDITS",
      message ?? "ContactOut has no credits left for this lookup."
    );
  }

  if (httpStatus === 429 || status === 429) {
    throw new ContactOutError(
      "RATE_LIMITED",
      message ?? "ContactOut is rate limiting requests. Try again shortly."
    );
  }

  if (httpStatus >= 400 || status >= 400) {
    if (httpStatus === 404 || status === 404) {
      throw new ContactOutError(
        "NOT_FOUND",
        message ?? "ContactOut could not find this person."
      );
    }
    throw new ContactOutError(
      "INVALID_RESPONSE",
      message ?? `ContactOut returned an error (${status}).`
    );
  }

  if (json.success === false) {
    throw new ContactOutError(
      "NOT_FOUND",
      message ?? "ContactOut could not find this person."
    );
  }

  const profile = isJsonObject(json.profile) ? json.profile : null;
  const data = isJsonObject(json.data) ? json.data : null;
  const emails = extractEmails(json);
  const email = emails[0] ?? null;
  const phoneNumber = extractPhone(json);

  const fullName = firstString(
    profile?.full_name,
    profile?.fullName,
    profile?.name,
    data?.fullName,
    data?.full_name,
    json.fullName,
    json.full_name
  );

  const nameParts = fullName?.split(/\s+/).filter(Boolean) ?? [];
  const firstName =
    firstString(profile?.first_name, profile?.firstName, data?.firstName, json.firstName) ??
    (nameParts[0] ?? null);
  const lastName =
    firstString(profile?.last_name, profile?.lastName, data?.lastName, json.lastName) ??
    (nameParts.length > 1 ? nameParts.slice(1).join(" ") : null);

  const position = firstString(
    profile?.headline,
    profile?.position,
    profile?.title,
    data?.position,
    data?.headline,
    data?.title,
    json.position,
    json.headline
  );

  const company =
    extractCompany(profile?.company) ??
    extractCompany(data?.company) ??
    extractCompany(json.company);

  const linkedinUrl = firstString(
    profile?.linkedinUrl,
    profile?.linkedin_url,
    profile?.url,
    profile?.linkedin,
    data?.linkedinUrl,
    data?.linkedin_url,
    json.linkedinUrl,
    json.linkedin_url
  );

  const profileConfidence = confidenceScore(
    profile?.confidenceLevel ?? data?.confidenceLevel ?? data?.confidence ?? json.confidence
  );
  const confidence = email?.confidence || profileConfidence;

  const workEmailStatus =
    profile && isJsonObject(profile.work_email_status) ? profile.work_email_status : null;
  const statusForEmail = workEmailStatus && email ? asString(workEmailStatus[email.email]) : null;
  const verified =
    (statusForEmail ? /^verified$/i.test(statusForEmail) : false) ||
    json.emailVerified === true ||
    confidence >= 70;

  const hasProfile = Boolean(
    (profile && Object.keys(profile).length > 0) || (data && Object.keys(data).length > 0)
  );

  if (!email && !phoneNumber && !hasProfile) {
    throw new ContactOutError(
      "NOT_FOUND",
      message ?? "ContactOut could not find this person."
    );
  }

  const fullNameFromParts =
    fullName ??
    (firstName || lastName ? [firstName, lastName].filter(Boolean).join(" ") : null);

  const creditsRemaining =
    asNumber(json.credits_remaining) ??
    asNumber(json.credit) ??
    asNumber(isJsonObject(json.userCredits) ? json.userCredits.email : null) ??
    0;

  return {
    email: email?.email ?? null,
    firstName,
    lastName,
    fullName: fullNameFromParts,
    position,
    company,
    linkedinUrl,
    phoneNumber,
    confidence,
    creditsUsed,
    creditsRemaining,
    verified,
    source: "contactout"
  };
}

/**
 * Find contact information using ContactOut.
 *
 * Uses the current People Enrich endpoint. The old `/v1/search` route is kept
 * as a fallback for older accounts and still uses the legacy response shape.
 */
export async function findContact(
  apiKey: string,
  params: ContactSearchParams
): Promise<ContactResult> {
  if (!apiKey || apiKey.trim() === "") {
    throw new ContactOutError("INVALID_API_KEY", "ContactOut API key is required.");
  }

  assertContactParams(params);

  const attempts: Array<{ path: string; body: JsonObject }> = [
    { path: "/v1/people/enrich", body: buildEnrichBody(params) },
    { path: "/v1/search", body: buildLegacyBody(params) }
  ];

  let lastError: ContactOutError | null = null;

  for (const attempt of attempts) {
    let result: ContactOutHttpResult;
    try {
      result = await postContactOut(apiKey, attempt.path, attempt.body);
    } catch (error) {
      if (error instanceof ContactOutError && error.code === "NETWORK_ERROR") {
        throw error;
      }
      lastError = new ContactOutError(
        "INVALID_RESPONSE",
        error instanceof Error ? error.message : "ContactOut request failed."
      );
      continue;
    }

    if (result.sandbox) {
      throw new ContactOutError(
        "SANDBOX_KEY",
        "This ContactOut key is a sandbox/demo key, so ContactOut only returns sample data. Request full API access at contactout.com/meeting."
      );
    }

    try {
      // A successful lookup costs search credits (plus email/phone credits
      // charged by ContactOut). We record a single lookup credit.
      return parseContactResponse(result.json, result.httpStatus, 1);
    } catch (error) {
      if (!(error instanceof ContactOutError)) throw error;
      lastError = error;

      // Only fall back when the route itself failed (404/405 or a rejected
      // request shape). Do not hide auth, credit or rate-limit errors behind a
      // second request, and stop on a person-level "not found" so we do not
      // spend more credits.
      if (attempt.path !== "/v1/people/enrich") break;
      const routeFailed = error.code === "INVALID_RESPONSE" ||
        (error.code === "NOT_FOUND" && result.httpStatus >= 400);
      if (!routeFailed) break;
    }
  }

  throw lastError ?? new ContactOutError("INVALID_RESPONSE", "ContactOut lookup failed.");
}

/**
 * Verify an email address using ContactOut.
 */
export async function verifyEmail(
  apiKey: string,
  email: string
): Promise<{ valid: boolean; confidence: number; creditsUsed: number }> {
  if (!apiKey || apiKey.trim() === "") {
    throw new ContactOutError("INVALID_API_KEY", "ContactOut API key is required.");
  }

  let response: Response;
  try {
    response = await fetch(`${CONTACTOUT_BASE_URL}/v1/email/verifier`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        token: apiKey
      },
      body: JSON.stringify({ email }),
      signal: AbortSignal.timeout(10_000)
    });
  } catch {
    throw new ContactOutError("NETWORK_ERROR", "Failed to connect to ContactOut.");
  }

  if (response.status === 401 || response.status === 403) {
    throw new ContactOutError("INVALID_API_KEY", "ContactOut API key is invalid or expired.");
  }

  if (response.status === 402) {
    throw new ContactOutError("INSUFFICIENT_CREDITS", "ContactOut has no credits left.");
  }

  if (response.status === 429) {
    throw new ContactOutError("RATE_LIMITED", "ContactOut rate limit exceeded.");
  }

  if (!response.ok) {
    throw new ContactOutError(
      "INVALID_RESPONSE",
      `ContactOut API returned status ${response.status}.`
    );
  }

  const data: unknown = await response.json().catch(() => null);
  if (!isJsonObject(data)) {
    throw new ContactOutError("INVALID_RESPONSE", "ContactOut returned an unreadable response.");
  }

  return {
    valid:
      data.valid === true ||
      data.status === "valid" ||
      data.result === "deliverable" ||
      data.status_code === 200,
    confidence: asNumber(data.confidence) ?? 0,
    creditsUsed: asNumber(data.credits_used) ?? 1
  };
}

/**
 * Get available credits for an API key.
 */
export async function getCredits(apiKey: string): Promise<number> {
  if (!apiKey || apiKey.trim() === "") {
    throw new ContactOutError("INVALID_API_KEY", "ContactOut API key is required.");
  }

  let response: Response;
  try {
    response = await fetch(`${CONTACTOUT_BASE_URL}/v1/credits`, {
      method: "GET",
      headers: {
        Accept: "application/json",
        token: apiKey
      },
      signal: AbortSignal.timeout(5_000)
    });
  } catch {
    throw new ContactOutError("NETWORK_ERROR", "Failed to connect to ContactOut.");
  }

  if (response.status === 401 || response.status === 403) {
    throw new ContactOutError("INVALID_API_KEY", "ContactOut API key is invalid or expired.");
  }

  if (!response.ok) {
    throw new ContactOutError(
      "INVALID_RESPONSE",
      `ContactOut API returned status ${response.status}.`
    );
  }

  const data: unknown = await response.json().catch(() => null);
  if (!isJsonObject(data)) return 0;

  return (
    asNumber(data.credits_remaining) ??
    asNumber(data.credit) ??
    asNumber(data.credits) ??
    0
  );
}

export async function batchFindContacts(
  apiKey: string,
  searches: ContactSearchParams[]
): Promise<ContactResult[]> {
  const results: ContactResult[] = [];

  for (const search of searches) {
    try {
      results.push(await findContact(apiKey, search));
      await new Promise((resolve) => setTimeout(resolve, 1_000));
    } catch (error) {
      if (error instanceof ContactOutError && error.code === "NOT_FOUND") continue;
      throw error;
    }
  }

  return results;
}
