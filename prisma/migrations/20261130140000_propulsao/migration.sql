-- CreateEnum
CREATE TYPE "PropulsionMap" AS ENUM ('MODULACAO', 'TATICO');

-- CreateEnum
CREATE TYPE "PropulsionKind" AS ENUM ('REGIAO', 'FUGA', 'BECO', 'PISTA', 'OUTRO');

-- CreateEnum
CREATE TYPE "PilotRole" AS ENUM ('P1', 'P2');

-- CreateTable
CREATE TABLE "PropulsionPin" (
    "id" TEXT NOT NULL,
    "map" "PropulsionMap" NOT NULL,
    "kind" "PropulsionKind" NOT NULL DEFAULT 'OUTRO',
    "title" TEXT NOT NULL,
    "callName" TEXT,
    "notes" TEXT,
    "x" DOUBLE PRECISION NOT NULL,
    "y" DOUBLE PRECISION NOT NULL,
    "imageIds" TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "authorId" TEXT,

    CONSTRAINT "PropulsionPin_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PilotProfile" (
    "id" TEXT NOT NULL,
    "role" "PilotRole",
    "strengths" TEXT,
    "difficulties" TEXT,
    "focus" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "memberId" TEXT NOT NULL,

    CONSTRAINT "PilotProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PilotFeedback" (
    "id" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "profileId" TEXT NOT NULL,
    "authorId" TEXT,

    CONSTRAINT "PilotFeedback_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PropulsionPin_map_idx" ON "PropulsionPin"("map");

-- CreateIndex
CREATE UNIQUE INDEX "PilotProfile_memberId_key" ON "PilotProfile"("memberId");

-- CreateIndex
CREATE INDEX "PilotFeedback_profileId_createdAt_idx" ON "PilotFeedback"("profileId", "createdAt");

-- AddForeignKey
ALTER TABLE "PropulsionPin" ADD CONSTRAINT "PropulsionPin_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "Member"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PilotProfile" ADD CONSTRAINT "PilotProfile_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PilotFeedback" ADD CONSTRAINT "PilotFeedback_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "PilotProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PilotFeedback" ADD CONSTRAINT "PilotFeedback_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "Member"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Permissões da área Propulsão: a gerência G-Corrida cuida das três páginas,
-- quem é do setor Propulsão vê os dois mapas. Só acrescenta, não tira nada.
UPDATE "Management"
SET "permissions" = "permissions" || ARRAY(
  SELECT p FROM unnest(ARRAY[
    'modulacao.ver', 'modulacao.criar', 'modulacao.editar', 'modulacao.apagar',
    'tatico.ver', 'tatico.criar', 'tatico.editar', 'tatico.apagar',
    'pilotos.ver', 'pilotos.criar', 'pilotos.editar', 'pilotos.apagar'
  ]) AS p
  WHERE p <> ALL ("permissions")
)
WHERE "name" = 'G-Corrida';

UPDATE "Sector"
SET "permissions" = "permissions" || ARRAY(
  SELECT p FROM unnest(ARRAY['modulacao.ver', 'tatico.ver']) AS p
  WHERE p <> ALL ("permissions")
)
WHERE "name" = 'Propulsão';
