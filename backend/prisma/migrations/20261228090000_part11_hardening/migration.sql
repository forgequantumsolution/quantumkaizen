-- Part 11 / Annex 11 hardening. Additive only: three new tables, no change to
-- any existing table. The application runs without it (the three features
-- below are simply not active until it is applied).
--
--   PasswordHistory    earlier password hashes, for "not one of the last five"
--   RevokedSession     sessions ended by sign-out
--   UserSecurityState  per-user cut-off: sessions opened before it are refused

CREATE TABLE "PasswordHistory" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PasswordHistory_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "RevokedSession" (
    "sessionId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "reason" TEXT,
    "revokedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMPTZ(6),

    CONSTRAINT "RevokedSession_pkey" PRIMARY KEY ("sessionId")
);

CREATE TABLE "UserSecurityState" (
    "userId" TEXT NOT NULL,
    "sessionsValidAfter" TIMESTAMPTZ(6),
    "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserSecurityState_pkey" PRIMARY KEY ("userId")
);

CREATE INDEX "PasswordHistory_userId_createdAt_idx" ON "PasswordHistory"("userId", "createdAt");
CREATE INDEX "RevokedSession_userId_idx" ON "RevokedSession"("userId");
CREATE INDEX "RevokedSession_expiresAt_idx" ON "RevokedSession"("expiresAt");
