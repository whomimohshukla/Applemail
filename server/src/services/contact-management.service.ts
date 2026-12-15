import type { Prisma } from "@prisma/client";
import { findContact, type ContactSearchParams, ContactOutError } from "./contactout.service.js";
import { prisma } from "../config/database.js";
import { hasPremiumAccess } from "./subscription.service.js";

/**
 * Contact Management Service
 * 
 * Coordinates contact discovery, storage, and management
 * Integrates with ContactOut API and database
 */

export interface EnrichContactInput {
  userId: string;
  companyLeadId?: string;
  searchParams: ContactSearchParams;
  apiKey: string;
}

export interface ContactCreationResult {
  contact: any;
  creditsUsed: number;
  isNew: boolean;
}

/**
 * Find and store a contact using available API credits
 */
export async function enrichContact(
  input: EnrichContactInput
): Promise<ContactCreationResult> {
  // Check if contact already exists
  if (input.searchParams.linkedinUrl) {
    const existing = await prisma.contact.findFirst({
      where: {
        userId: input.userId,
        linkedinUrl: input.searchParams.linkedinUrl,
      },
    });

    if (existing) {
      return {
        contact: existing,
        creditsUsed: 0,
        isNew: false,
      };
    }
  }

  // Find contact using ContactOut API
  const result = await findContact(input.apiKey, input.searchParams);

  if (!result.email) {
    throw new Error("No email found for the contact");
  }

  // Check if contact with this email already exists
  const existingByEmail = await prisma.contact.findUnique({
    where: {
      userId_email: {
        userId: input.userId,
        email: result.email,
      },
    },
  });

  if (existingByEmail) {
    // Update with new information if available
    const existingSourceData =
      existingByEmail.sourceData && typeof existingByEmail.sourceData === "object" && !Array.isArray(existingByEmail.sourceData)
        ? existingByEmail.sourceData as Record<string, unknown>
        : {};
    const updated = await prisma.contact.update({
      where: { id: existingByEmail.id },
      data: {
        firstName: result.firstName || existingByEmail.firstName,
        lastName: result.lastName || existingByEmail.lastName,
        fullName: result.fullName || existingByEmail.fullName,
        position: result.position || existingByEmail.position,
        linkedinUrl: result.linkedinUrl || existingByEmail.linkedinUrl,
        phoneNumber: result.phoneNumber || existingByEmail.phoneNumber,
        confidence: Math.max(result.confidence, existingByEmail.confidence || 0),
        emailVerified: result.verified || existingByEmail.emailVerified,
        companyLeadId: input.companyLeadId || existingByEmail.companyLeadId,
        sourceProvider: result.source,
        // Keep the enriched profile under `contactOut` so the person modal and
        // contact cards can read its photo, location and social links.
        sourceData: {
          ...existingSourceData,
          contactOut: result
        } as unknown as Prisma.InputJsonValue,
      },
    });

    return {
      contact: updated,
      creditsUsed: result.creditsUsed,
      isNew: false,
    };
  }

  // Create new contact
  const contact = await prisma.contact.create({
    data: {
      userId: input.userId,
      companyLeadId: input.companyLeadId,
      firstName: result.firstName || "",
      lastName: result.lastName || "",
      fullName: result.fullName || result.email,
      email: result.email,
      emailVerified: result.verified,
      emailSource: result.source,
      position: result.position,
      linkedinUrl: result.linkedinUrl,
      phoneNumber: result.phoneNumber,
      confidence: result.confidence,
      sourceProvider: result.source,
      // Same nested shape as the outreach enrichment path: the client reads
      // photoUrl/location/socials from `sourceData.contactOut`.
      sourceData: { contactOut: result } as unknown as Prisma.InputJsonValue,
      apiCreditsUsed: result.creditsUsed,
    },
  });

  // Log credit transaction
  await prisma.creditTransaction.create({
    data: {
      userId: input.userId,
      provider: result.source,
      action: "contact_lookup",
      creditsUsed: result.creditsUsed,
      creditsRemaining: result.creditsRemaining,
      contactEmail: result.email,
      success: true,
      metadata: { searchParams: input.searchParams } as unknown as Prisma.InputJsonValue,
    },
  });

  return {
    contact,
    creditsUsed: result.creditsUsed,
    isNew: true,
  };
}

/**
 * Batch enrich contacts for a company
 */
export async function enrichCompanyContacts(
  userId: string,
  companyLeadId: string,
  companyDomain: string,
  targetRoles: string[],
  apiKey: string,
  maxContacts: number = 5
): Promise<ContactCreationResult[]> {
  const results: ContactCreationResult[] = [];

  // Try to find contacts for each role
  for (const role of targetRoles) {
    if (results.length >= maxContacts) break;

    try {
      const result = await enrichContact({
        userId,
        companyLeadId,
        searchParams: {
          companyDomain,
          // You might need to adjust this based on how ContactOut accepts role queries
          firstName: role, // This is a simplified approach
        },
        apiKey,
      });

      results.push(result);

      // Add delay to respect rate limits
      await new Promise(resolve => setTimeout(resolve, 2000));
    } catch (error) {
      if (error instanceof ContactOutError && error.code === "NOT_FOUND") {
        continue;
      }
      throw error;
    }
  }

  return results;
}

/**
 * Get user's available API credits
 */
export async function getUserApiCredits(userId: string, provider: string = "contactout") {
  const credits = await prisma.apiCredit.findMany({
    where: {
      userId,
      provider,
      isActive: true,
      OR: [
        { expiresAt: null },
        { expiresAt: { gt: new Date() } },
      ],
    },
    orderBy: { credits: "desc" },
  });

  const totalCredits = credits.reduce((sum, c) => sum + (c.credits - c.creditsUsed), 0);
  const sharedCredits = credits.filter(c => c.isShared);

  return {
    totalCredits,
    ownCredits: totalCredits - sharedCredits.reduce((sum, c) => sum + (c.credits - c.creditsUsed), 0),
    sharedCredits: sharedCredits.reduce((sum, c) => sum + (c.credits - c.creditsUsed), 0),
    apiKeys: credits,
  };
}

/**
 * Select best API key to use (prioritizes shared credits from other users)
 */
export async function selectBestApiKey(userId: string, provider: string = "contactout"): Promise<string | null> {
  const keys = await prisma.apiCredit.findMany({
    where: {
      provider,
      isActive: true,
      OR: [
        { expiresAt: null },
        { expiresAt: { gt: new Date() } },
      ],
    },
    orderBy: [{ isShared: "desc" }, { createdAt: "desc" }],
  });

  const sharedKey = keys.find((key) => key.userId !== userId && key.isShared && key.apiKey.trim());
  if (sharedKey) return sharedKey.apiKey;

  return keys.find((key) => key.userId === userId && key.apiKey.trim())?.apiKey ?? null;
}

/**
 * Update API credit usage after a successful call
 */
export async function updateCreditUsage(
  userId: string,
  apiKey: string,
  creditsUsed: number
) {
  const credit = await prisma.apiCredit.findFirst({
    where: { apiKey, isActive: true },
  });

  if (credit) {
    await prisma.apiCredit.update({
      where: { id: credit.id },
      data: {
        creditsUsed: { increment: creditsUsed },
      },
    });

    await prisma.creditTransaction.create({
      data: {
        userId,
        provider: credit.provider,
        action: "api_call",
        creditsUsed,
        creditsRemaining: credit.credits - (credit.creditsUsed + creditsUsed),
        success: true,
      },
    });
  }
}

/**
 * Add a new API key for a user
 */
export async function addUserApiKey(
  userId: string,
  provider: string,
  apiKey: string,
  credits: number,
  options: {
    isShared?: boolean;
    sharePercentage?: number;
    expiresAt?: Date;
  } = {}
) {
  return prisma.apiCredit.create({
    data: {
      userId,
      provider,
      apiKey,
      credits,
      creditsUsed: 0,
      isActive: true,
      isShared: options.isShared || false,
      sharePercentage: options.sharePercentage || 0,
      expiresAt: options.expiresAt,
    },
  });
}

/**
 * Get contacts for a company
 */
export async function getCompanyContacts(userId: string, companyLeadId: string) {
  const contacts = await prisma.contact.findMany({
    where: {
      userId,
      companyLeadId,
    },
    orderBy: { confidence: "desc" },
  });
  return maskContactsForPlan(userId, contacts);
}

/**
 * Hide email and contact details for accounts without Full Access. Applied at
 * the service boundary so every list endpoint uses the same rule.
 */
export async function maskContactsForPlan<T extends {
  email: string | null;
  emails?: string[] | null;
  emailVerified?: boolean;
  emailSource?: string;
  phoneNumber?: string | null;
  confidence?: number | null;
  sourceData?: unknown;
}>(userId: string, contacts: T[]): Promise<Array<T & { emailLocked?: boolean }>> {
  if (await hasPremiumAccess(userId)) return contacts;
  return contacts.map((contact) => ({
    ...contact,
    email: null,
    emails: [],
    emailVerified: false,
    emailSource: "locked",
    phoneNumber: null,
    confidence: null,
    sourceData: null,
    emailLocked: true
  }));
}

export type ContactStatusFilter = "ALL" | "VERIFIED" | "READY" | "MISSING";

type ContactListRow = Prisma.ContactGetPayload<{
  include: {
    companyLead: {
      select: { id: true; name: true; website: true };
    };
  };
}>;

export type ContactSearchResult = {
  contacts: Array<ContactListRow & { emailLocked?: boolean }>;
  total: number;
  page: number;
  limit: number;
  pageCount: number;
  stats: {
    total: number;
    verified: number;
    ready: number;
    companies: number;
  };
};

/**
 * Search contacts, optionally paginated.
 *
 * The Contacts page used to download every contact and search/filter/page in
 * the browser, so cost grew with the directory. Search, status filtering,
 * counting, and stats now run in Postgres in parallel, and only one page of
 * rows crosses the wire. Callers that pass no pagination keep the legacy
 * "return everything" behaviour (the mobile app and campaign builder rely
 * on it).
 *
 * Free-plan masking semantics are preserved: without Full Access the old UI
 * saw every email as missing, so READY/VERIFIED match nothing, MISSING
 * matches everyone, and text search never matches hidden email addresses.
 */
export async function searchContacts(
  userId: string,
  filters: {
    companyLeadId?: string;
    email?: string;
    position?: string;
    hasEmail?: boolean;
    query?: string;
    statusFilter?: ContactStatusFilter;
  },
  pagination?: { page: number; limit: number }
): Promise<ContactSearchResult> {
  const premium = await hasPremiumAccess(userId);

  const where: any = { userId };
  if (filters.companyLeadId) {
    where.companyLeadId = filters.companyLeadId;
  }
  if (filters.email) {
    where.email = { contains: filters.email, mode: "insensitive" };
  }
  if (filters.position) {
    where.position = { contains: filters.position, mode: "insensitive" };
  }
  if (filters.hasEmail !== undefined) {
    where.email = filters.hasEmail ? { not: null } : null;
  }

  const and: any[] = [where];

  const needle = filters.query?.trim();
  if (needle) {
    and.push({
      OR: [
        { fullName: { contains: needle, mode: "insensitive" } },
        { position: { contains: needle, mode: "insensitive" } },
        { companyLead: { name: { contains: needle, mode: "insensitive" } } },
        // Never let a free account probe hidden email addresses by search.
        ...(premium ? [{ email: { contains: needle, mode: "insensitive" } }] : [])
      ]
    });
  }

  switch (filters.statusFilter) {
    case "VERIFIED":
      and.push(premium ? { emailVerified: true } : { id: { in: [] } });
      break;
    case "READY":
      and.push(premium ? { email: { not: null } } : { id: { in: [] } });
      break;
    case "MISSING":
      if (premium) and.push({ email: null });
      break;
    default:
      break;
  }

  const combinedWhere = and.length === 1 ? where : { AND: and };
  const page = pagination?.page ?? 1;
  const limit = pagination?.limit ?? null;

  // Global directory stats in ONE aggregate round-trip (FILTER counts +
  // COUNT DISTINCT) instead of four separate count queries. All of these
  // run in parallel, so the page costs ~2 remote round-trips total rather
  // than stacking them.
  const statsQuery = prisma.$queryRaw<Array<{
    total: number;
    verified: number;
    ready: number;
    companies: number;
  }>>`
    SELECT
      COUNT(*)::int AS total,
      COUNT(*) FILTER (WHERE "emailVerified")::int AS verified,
      COUNT(*) FILTER (WHERE email IS NOT NULL)::int AS ready,
      COUNT(DISTINCT "companyLeadId")::int AS companies
    FROM "Contact"
    WHERE "userId" = ${userId}
  `;

  const [total, rows, statsRow] = await Promise.all([
    prisma.contact.count({ where: combinedWhere }),
    prisma.contact.findMany({
      where: combinedWhere,
      include: {
        companyLead: {
          select: {
            id: true,
            name: true,
            website: true,
          },
        },
      },
      orderBy: { createdAt: "desc" },
      ...(limit ? { skip: (page - 1) * limit, take: limit } : {})
    }),
    statsQuery
  ]);

  const contacts = await maskContactsForPlan(userId, rows);
  const effectiveLimit = limit ?? Math.max(rows.length, 1);
  const stats = statsRow[0] ?? { total: 0, verified: 0, ready: 0, companies: 0 };

  return {
    contacts,
    total,
    page,
    limit: effectiveLimit,
    pageCount: Math.max(1, Math.ceil(total / effectiveLimit)),
    stats: {
      total: stats.total,
      // Free accounts see masked contacts, so their visible stats are 0.
      verified: premium ? stats.verified : 0,
      ready: premium ? stats.ready : 0,
      companies: stats.companies
    }
  };
}
