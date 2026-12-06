CREATE TABLE "ResearchPreferences" (
    "userId" TEXT NOT NULL,
    "maxTeamSize" INTEGER,
    "industries" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "locations" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "remoteFriendly" BOOLEAN NOT NULL DEFAULT false,
    "resultLimit" INTEGER NOT NULL DEFAULT 5,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ResearchPreferences_pkey" PRIMARY KEY ("userId")
);

ALTER TABLE "ResearchPreferences"
ADD CONSTRAINT "ResearchPreferences_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
