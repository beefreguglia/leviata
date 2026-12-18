-- CreateEnum
CREATE TYPE "FactionTieKind" AS ENUM ('ALIANCA', 'NEGOCIO', 'TENSAO', 'GUERRA');

-- CreateTable
CREATE TABLE "FactionTie" (
    "id" TEXT NOT NULL,
    "kind" "FactionTieKind" NOT NULL,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "aId" TEXT NOT NULL,
    "bId" TEXT NOT NULL,
    "authorId" TEXT,

    CONSTRAINT "FactionTie_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "FactionTie_bId_idx" ON "FactionTie"("bId");

-- CreateIndex
CREATE UNIQUE INDEX "FactionTie_aId_bId_key" ON "FactionTie"("aId", "bId");

-- AddForeignKey
ALTER TABLE "FactionTie" ADD CONSTRAINT "FactionTie_aId_fkey" FOREIGN KEY ("aId") REFERENCES "Faction"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FactionTie" ADD CONSTRAINT "FactionTie_bId_fkey" FOREIGN KEY ("bId") REFERENCES "Faction"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FactionTie" ADD CONSTRAINT "FactionTie_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "Member"("id") ON DELETE SET NULL ON UPDATE CASCADE;

