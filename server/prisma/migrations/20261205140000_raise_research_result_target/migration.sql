ALTER TABLE "ResearchPreferences"
ALTER COLUMN "resultLimit" SET DEFAULT 10;

UPDATE "ResearchPreferences"
SET "resultLimit" = 10
WHERE "resultLimit" < 10;
