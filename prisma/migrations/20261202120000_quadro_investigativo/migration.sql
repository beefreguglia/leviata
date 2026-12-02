-- CreateTable
CREATE TABLE "BoardPosition" (
    "nodeId" TEXT NOT NULL,
    "x" DOUBLE PRECISION NOT NULL,
    "y" DOUBLE PRECISION NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BoardPosition_pkey" PRIMARY KEY ("nodeId")
);

-- CreateTable
CREATE TABLE "BoardNote" (
    "id" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "authorId" TEXT,

    CONSTRAINT "BoardNote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BoardLink" (
    "id" TEXT NOT NULL,
    "fromId" TEXT NOT NULL,
    "toId" TEXT NOT NULL,
    "label" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "authorId" TEXT,

    CONSTRAINT "BoardLink_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "BoardLink_fromId_toId_key" ON "BoardLink"("fromId", "toId");

-- AddForeignKey
ALTER TABLE "BoardNote" ADD CONSTRAINT "BoardNote_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "Member"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BoardLink" ADD CONSTRAINT "BoardLink_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "Member"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Permissões do quadro: a Vigília (setor) e a G-Investigativa veem e arrumam. Só acrescenta, não tira nada.
UPDATE "Management" SET "permissions" = "permissions" || ARRAY(SELECT p FROM unnest(ARRAY['quadro.ver','quadro.editar']) AS p WHERE p <> ALL ("permissions")) WHERE "name" = 'G-Investigativa';
UPDATE "Sector" SET "permissions" = "permissions" || ARRAY(SELECT p FROM unnest(ARRAY['quadro.ver','quadro.editar']) AS p WHERE p <> ALL ("permissions")) WHERE "name" = 'Vigília';
