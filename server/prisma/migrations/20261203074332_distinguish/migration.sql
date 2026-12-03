-- AlterTable
ALTER TABLE "EmailVerificationChallenge" ADD COLUMN     "intent" TEXT NOT NULL DEFAULT 'signup';
