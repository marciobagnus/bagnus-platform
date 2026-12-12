-- Unpublished H1 migration: all technical objects commit together or roll back.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

-- CreateEnum
CREATE TYPE "IntakeEventState" AS ENUM ('RECEIVED', 'PROCESSING', 'RETRY_PENDING', 'PROCESSED', 'FAILED');

-- CreateEnum
CREATE TYPE "IntakeDraftState" AS ENUM ('COLLECTING', 'AWAITING_CONFIRMATION', 'EXPIRED');

-- CreateEnum
CREATE TYPE "IntakeOutboxState" AS ENUM ('PENDING', 'SENDING', 'SENT', 'FAILED', 'UNKNOWN');

-- CreateTable
CREATE TABLE "intake_events" (
    "id" UUID NOT NULL,
    "sequence" BIGSERIAL NOT NULL,
    "messageKey" VARCHAR(64) NOT NULL,
    "userId" UUID NOT NULL,
    "kind" VARCHAR(16) NOT NULL,
    "mediaId" VARCHAR(30),
    "sentAt" TIMESTAMP(3) NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "state" "IntakeEventState" NOT NULL DEFAULT 'RECEIVED',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "leaseToken" UUID,
    "leaseUntil" TIMESTAMP(3),
    "transcript" TEXT,
    "lastErrorCode" VARCHAR(64),

    CONSTRAINT "intake_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "intake_drafts" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "sourceEventId" UUID NOT NULL,
    "proposal" JSONB NOT NULL,
    "missingFields" JSONB NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "state" "IntakeDraftState" NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "intake_drafts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "intake_outbox_messages" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "sourceEventId" UUID NOT NULL,
    "body" VARCHAR(4096) NOT NULL,
    "state" "IntakeOutboxState" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "leaseToken" UUID,
    "leaseUntil" TIMESTAMP(3),
    "lastErrorCode" VARCHAR(64),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "intake_outbox_messages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "intake_events_sequence_key" ON "intake_events"("sequence");

-- CreateIndex
CREATE UNIQUE INDEX "intake_events_messageKey_key" ON "intake_events"("messageKey");

-- Composite target guarantees event/draft/outbox share the same operator.
CREATE UNIQUE INDEX "intake_events_id_userId_key" ON "intake_events"("id", "userId");

-- CreateIndex
CREATE INDEX "intake_events_userId_state_sequence_idx" ON "intake_events"("userId", "state", "sequence");

-- CreateIndex
CREATE UNIQUE INDEX "intake_drafts_sourceEventId_key" ON "intake_drafts"("sourceEventId");

CREATE UNIQUE INDEX "intake_drafts_sourceEventId_userId_key" ON "intake_drafts"("sourceEventId", "userId");

-- CreateIndex
CREATE INDEX "intake_drafts_userId_state_idx" ON "intake_drafts"("userId", "state");

-- CreateIndex
CREATE UNIQUE INDEX "intake_outbox_messages_sourceEventId_key" ON "intake_outbox_messages"("sourceEventId");

CREATE UNIQUE INDEX "intake_outbox_messages_sourceEventId_userId_key" ON "intake_outbox_messages"("sourceEventId", "userId");

-- CreateIndex
CREATE INDEX "intake_outbox_messages_userId_state_createdAt_idx" ON "intake_outbox_messages"("userId", "state", "createdAt");

-- AddForeignKey
ALTER TABLE "intake_events" ADD CONSTRAINT "intake_events_userId_fkey" FOREIGN KEY ("userId") REFERENCES "internal_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "intake_drafts" ADD CONSTRAINT "intake_drafts_userId_fkey" FOREIGN KEY ("userId") REFERENCES "internal_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "intake_drafts" ADD CONSTRAINT "intake_drafts_sourceEventId_userId_fkey" FOREIGN KEY ("sourceEventId", "userId") REFERENCES "intake_events"("id", "userId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "intake_outbox_messages" ADD CONSTRAINT "intake_outbox_messages_userId_fkey" FOREIGN KEY ("userId") REFERENCES "internal_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "intake_outbox_messages" ADD CONSTRAINT "intake_outbox_messages_sourceEventId_userId_fkey" FOREIGN KEY ("sourceEventId", "userId") REFERENCES "intake_events"("id", "userId") ON DELETE RESTRICT ON UPDATE CASCADE;


-- At most one active draft per internal operator. Prisma cannot express this partial index.
CREATE UNIQUE INDEX "intake_drafts_one_active_per_user" ON "intake_drafts" ("userId") WHERE state IN ('COLLECTING', 'AWAITING_CONFIRMATION');

ALTER TABLE "intake_events" ADD CONSTRAINT "intake_events_valid_work" CHECK (
  "attempts" >= 0 AND "kind" IN ('audio', 'unsupported') AND
  (("kind" = 'audio') OR "mediaId" IS NULL) AND
  (("state" = 'PROCESSING' AND "leaseToken" IS NOT NULL AND "leaseUntil" IS NOT NULL) OR
   ("state" <> 'PROCESSING' AND "leaseToken" IS NULL AND "leaseUntil" IS NULL))
);
ALTER TABLE "intake_drafts" ADD CONSTRAINT "intake_drafts_positive_version" CHECK ("version" >= 1);
ALTER TABLE "intake_outbox_messages" ADD CONSTRAINT "intake_outbox_valid_work" CHECK (
  "attempts" >= 0 AND
  (("state" = 'SENDING' AND "leaseToken" IS NOT NULL AND "leaseUntil" IS NOT NULL) OR
   ("state" <> 'SENDING' AND "leaseToken" IS NULL AND "leaseUntil" IS NULL))
);

COMMIT;
