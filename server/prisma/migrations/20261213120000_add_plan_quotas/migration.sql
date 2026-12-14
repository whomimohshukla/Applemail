-- Add the Starter tier alongside Free and Pro.
ALTER TYPE "SubscriptionPlan" ADD VALUE IF NOT EXISTS 'STARTER';

-- Billing period and first-run plan selection tracking.
ALTER TABLE "Subscription"
  ADD COLUMN IF NOT EXISTS "currentPeriodStart" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "planSelectedAt" TIMESTAMP(3);

-- Existing paid members already chose their plan when they subscribed, so do
-- not interrupt them with the new plan picker on their next sign-in.
UPDATE "Subscription"
SET "planSelectedAt" = COALESCE("planSelectedAt", "createdAt")
WHERE "plan" <> 'FREE'
  AND "planSelectedAt" IS NULL;
