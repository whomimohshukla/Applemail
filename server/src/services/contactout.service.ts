import { z } from "zod";

/**
 * ContactOut API Integration Service
 * 
 * This service integrates with ContactOut API for professional contact discovery.
 * API Documentation: https://contactout.com/api
 * 
 * Features:
 * - Find email addresses by LinkedIn profile
 * - Find email addresses by name and company
 * - Email verification
 * - Credit management
 */

const contactOutResponseSchema = z.object({
  success: z.boolean().optional(),
  status: z.number().optional(),
  data: z.object({
    email: z.string().email().optional(),
    firstName: z.string().optional(),
    lastName: z.string().optional(),
    position: z.string().optional(),
    company: z.string().optional(),
    linkedinUrl: z.string().optional(),
    confidence: z.number().min(0).max(100).optional(),
    phoneNumbers: z.array(z.string()).optional(),
  }).optional(),
  email: z.string().email().optional(),
  firstName: z.string().optional(),
  lastName: z.string().optional(),
  position: z.string().optional(),
  company: z.string().optional(),
  linkedinUrl: z.string().optional(),
  confidence: z.number().min(0).max(100).optional(),
  phone: z.string().optional(),
  phones: z.array(z.string()).optional(),
  phoneTypes: z.record(z.string(), z.string()).optional(),
  phoneNumbers: z.array(z.string()).optional(),
  credit: z.number().optional(),
  credits_used: z.number().optional(),
  credits_remaining: z.number().optional(),
  message: z.string().optional(),
  messageData: z.unknown().optional(),
  userCredits: z
    .object({
      email: z.number().optional(),
      phone: z.number().optional(),
      export: z.number().optional,
    })
    .optional(),
  profile: z
    .object({
      emails: z
        .array(
          z.object({
            value: z.string().email().optional(),
            confidenceLevel: z.string().optional(),
            isGuess: z.boolean().optional(),
            type: z.number().optional(),
            jobId: z.string().nullable().optional(),
            isRestricted: z.boolean().optional(),
            restrictionReason: z.string().optional(),
            displayPriority: z.number().optional(),
            source: z.number().optional,
          })
        )
        .optional(),
      phones: z.array(z.string()).optional(),
      twitters: z.array(z.unknown()).optional(),
      githubs: z.array(z.unknown()).optional(),
    })
    .optional(),
  error: z.string().optional(),
});

type ContactOutResponse = z.infer<typeof contactOutResponseSchema>;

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

/**
 * Find contact information using ContactOut API
 */
export async function findContact(
  apiKey: string,
  params: ContactSearchParams
): Promise<ContactResult> {
  if (!apiKey || apiKey.trim() === "") {
    throw new ContactOutError(
      "INVALID_API_KEY",
      "ContactOut API key is required"
    );
  }

  // Build request based on available parameters
  const requestBody: any = {};

  if (params.linkedinUrl) {
    requestBody.linkedin_url = params.linkedinUrl;
  } else if (params.firstName || params.lastName || params.companyName || params.companyDomain) {
    if (params.firstName) requestBody.first_name = params.firstName;
    if (params.lastName) requestBody.last_name = params.lastName;
    if (params.companyName) requestBody.company_name = params.companyName;
    if (params.companyDomain) requestBody.company_domain = params.companyDomain;
  } else {
    throw new ContactOutError(
      "INVALID_RESPONSE",
      "Either LinkedIn URL or name/company information is required"
    );
  }

  let response: Response;
  try {
    response = await fetch("https://api.contactout.com/v1/search", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${apiKey}`,
      },
      body: JSON.stringify(requestBody),
      signal: AbortSignal.timeout(15000),
    });
  } catch (error) {
    throw new ContactOutError(
      "NETWORK_ERROR",
      "Failed to connect to ContactOut API"
    );
  }

  // Handle HTTP errors
  if (response.status === 401 || response.status === 403) {
    throw new ContactOutError(
      "INVALID_API_KEY",
      "ContactOut API key is invalid or expired"
    );
  }

  if (response.status === 402 || response.status === 429) {
    throw new ContactOutError(
      "INSUFFICIENT_CREDITS",
      "Insufficient ContactOut API credits or rate limit exceeded"
    );
  }

  if (response.status === 404) {
    throw new ContactOutError(
      "NOT_FOUND",
      "Contact not found with provided information"
    );
  }

  if (response.status === 429) {
    throw new ContactOutError(
      "RATE_LIMITED",
      "ContactOut API rate limit exceeded"
    );
  }

  if (!response.ok) {
    throw new ContactOutError(
      "INVALID_RESPONSE",
      `ContactOut API returned status ${response.status}`
    );
  }

  // Parse and validate response
  let data: ContactOutResponse;
  try {
    const json = await response.json();
    data = contactOutResponseSchema.parse(json);
  } catch (error) {
    throw new ContactOutError(
      "INVALID_RESPONSE",
      "ContactOut API returned invalid response format"
    );
  }

  if (!data.success || !data.data) {
    throw new ContactOutError(
      "NOT_FOUND",
      data.error || "Contact information not found"
    );
  }

  // Build result
  const firstName = data.data.firstName || null;
  const lastName = data.data.lastName || null;
  const fullName = firstName && lastName ? `${firstName} ${lastName}` : firstName || lastName;

  return {
    email: data.data.email || null,
    firstName,
    lastName,
    fullName,
    position: data.data.position || null,
    company: data.data.company || null,
    linkedinUrl: data.data.linkedinUrl || null,
    phoneNumber: data.data.phoneNumbers?.[0] || null,
    confidence: data.data.confidence || 0,
    creditsUsed: data.credits_used || 1,
    creditsRemaining: data.credits_remaining || 0,
    verified: (data.data.confidence || 0) >= 70,
    source: "contactout",
  };
}

/**
 * Verify an email address using ContactOut
 */
export async function verifyEmail(
  apiKey: string,
  email: string
): Promise<{ valid: boolean; confidence: number; creditsUsed: number }> {
  if (!apiKey || apiKey.trim() === "") {
    throw new ContactOutError(
      "INVALID_API_KEY",
      "ContactOut API key is required"
    );
  }

  let response: Response;
  try {
    response = await fetch("https://api.contactout.com/v1/verify", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${apiKey}`,
      },
      body: JSON.stringify({ email }),
      signal: AbortSignal.timeout(10000),
    });
  } catch (error) {
    throw new ContactOutError(
      "NETWORK_ERROR",
      "Failed to connect to ContactOut API"
    );
  }

  if (response.status === 401 || response.status === 403) {
    throw new ContactOutError(
      "INVALID_API_KEY",
      "ContactOut API key is invalid or expired"
    );
  }

  if (response.status === 402 || response.status === 429) {
    throw new ContactOutError(
      "INSUFFICIENT_CREDITS",
      "Insufficient ContactOut API credits"
    );
  }

  if (!response.ok) {
    throw new ContactOutError(
      "INVALID_RESPONSE",
      `ContactOut API returned status ${response.status}`
    );
  }

  const data = await response.json();
  return {
    valid: data.valid || false,
    confidence: data.confidence || 0,
    creditsUsed: data.credits_used || 1,
  };
}

/**
 * Get available credits for an API key
 */
export async function getCredits(apiKey: string): Promise<number> {
  if (!apiKey || apiKey.trim() === "") {
    throw new ContactOutError(
      "INVALID_API_KEY",
      "ContactOut API key is required"
    );
  }

  let response: Response;
  try {
    response = await fetch("https://api.contactout.com/v1/credits", {
      method: "GET",
      headers: {
        "Authorization": `Bearer ${apiKey}`,
      },
      signal: AbortSignal.timeout(5000),
    });
  } catch (error) {
    throw new ContactOutError(
      "NETWORK_ERROR",
      "Failed to connect to ContactOut API"
    );
  }

  if (response.status === 401 || response.status === 403) {
    throw new ContactOutError(
      "INVALID_API_KEY",
      "ContactOut API key is invalid or expired"
    );
  }

  if (!response.ok) {
    throw new ContactOutError(
      "INVALID_RESPONSE",
      `ContactOut API returned status ${response.status}`
    );
  }

  const data = await response.json();
  return data.credits_remaining || 0;
}

/**
 * Batch search for multiple contacts (if supported by ContactOut API)
 * This is a hypothetical implementation - adjust based on actual API capabilities
 */
export async function batchFindContacts(
  apiKey: string,
  searches: ContactSearchParams[]
): Promise<ContactResult[]> {
  // For now, we'll do sequential searches
  // In production, you might want to implement parallel requests with concurrency limits
  const results: ContactResult[] = [];
  
  for (const search of searches) {
    try {
      const result = await findContact(apiKey, search);
      results.push(result);
      
      // Add a small delay to respect rate limits
      await new Promise(resolve => setTimeout(resolve, 1000));
    } catch (error) {
      if (error instanceof ContactOutError && error.code === "NOT_FOUND") {
        // Skip not found contacts
        continue;
      }
      throw error;
    }
  }
  
  return results;
}
