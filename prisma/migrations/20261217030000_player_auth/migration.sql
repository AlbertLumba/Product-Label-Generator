-- AlterTable
ALTER TABLE "players" ADD COLUMN     "authId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "players_authId_key" ON "players"("authId");
