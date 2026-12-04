CREATE TYPE "CompanyLeadStatus" AS ENUM ('NEW', 'WATCHING', 'CONTACTED', 'DISMISSED');

CREATE TABLE "CompanyLead" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "normalizedKey" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "website" TEXT,
    "description" TEXT,
    "industry" TEXT,
    "location" TEXT,
    "teamSize" INTEGER,
    "remoteFriendly" BOOLEAN,
    "fitReason" TEXT,
    "score" INTEGER,
    "evidence" JSONB,
    "status" "CompanyLeadStatus" NOT NULL DEFAULT 'NEW',
    "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CompanyLead_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CompanyLeadIdentity" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "companyLeadId" TEXT NOT NULL,
    "normalizedValue" TEXT NOT NULL,

    CONSTRAINT "CompanyLeadIdentity_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "ResearchCompany"
    ADD COLUMN "leadId" TEXT,
    ADD COLUMN "seenBefore" BOOLEAN NOT NULL DEFAULT false;

CREATE UNIQUE INDEX "CompanyLead_userId_normalizedKey_key" ON "CompanyLead"("userId", "normalizedKey");
CREATE INDEX "CompanyLead_userId_status_updatedAt_idx" ON "CompanyLead"("userId", "status", "updatedAt");
CREATE UNIQUE INDEX "CompanyLeadIdentity_companyLeadId_normalizedValue_key" ON "CompanyLeadIdentity"("companyLeadId", "normalizedValue");
CREATE INDEX "CompanyLeadIdentity_userId_normalizedValue_idx" ON "CompanyLeadIdentity"("userId", "normalizedValue");
CREATE INDEX "ResearchCompany_leadId_idx" ON "ResearchCompany"("leadId");

ALTER TABLE "CompanyLead"
    ADD CONSTRAINT "CompanyLead_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "CompanyLeadIdentity"
    ADD CONSTRAINT "CompanyLeadIdentity_companyLeadId_fkey"
    FOREIGN KEY ("companyLeadId") REFERENCES "CompanyLead"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ResearchCompany"
    ADD CONSTRAINT "ResearchCompany_leadId_fkey"
    FOREIGN KEY ("leadId") REFERENCES "CompanyLead"("id") ON DELETE SET NULL ON UPDATE CASCADE;
