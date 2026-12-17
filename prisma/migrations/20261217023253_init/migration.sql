-- CreateEnum
CREATE TYPE "Rarity" AS ENUM ('COMMON', 'UNCOMMON', 'RARE', 'EPIC', 'LEGENDARY', 'JUNK');

-- CreateEnum
CREATE TYPE "UpgradeKind" AS ENUM ('ROD', 'LINE', 'BAIT', 'TANK');

-- CreateTable
CREATE TABLE "species" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "rarity" "Rarity" NOT NULL,
    "minKg" DOUBLE PRECISION NOT NULL,
    "maxKg" DOUBLE PRECISION NOT NULL,
    "baseValue" INTEGER NOT NULL,
    "description" TEXT NOT NULL,

    CONSTRAINT "species_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "upgrades" (
    "kind" "UpgradeKind" NOT NULL,
    "tier" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "cost" INTEGER NOT NULL,
    "value" DOUBLE PRECISION NOT NULL,
    "description" TEXT NOT NULL,

    CONSTRAINT "upgrades_pkey" PRIMARY KEY ("kind","tier")
);

-- CreateTable
CREATE TABLE "players" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL DEFAULT 'Angler',
    "coins" INTEGER NOT NULL DEFAULT 0,
    "xp" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "players_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "player_upgrades" (
    "playerId" TEXT NOT NULL,
    "kind" "UpgradeKind" NOT NULL,
    "tier" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "player_upgrades_pkey" PRIMARY KEY ("playerId","kind")
);

-- CreateTable
CREATE TABLE "species_records" (
    "playerId" TEXT NOT NULL,
    "speciesId" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    "bestKg" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "firstCaughtAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "species_records_pkey" PRIMARY KEY ("playerId","speciesId")
);

-- CreateTable
CREATE TABLE "aquarium_fish" (
    "id" TEXT NOT NULL,
    "playerId" TEXT NOT NULL,
    "speciesId" TEXT NOT NULL,
    "kg" DOUBLE PRECISION NOT NULL,
    "caughtAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "aquarium_fish_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "aquarium_fish_playerId_idx" ON "aquarium_fish"("playerId");

-- AddForeignKey
ALTER TABLE "player_upgrades" ADD CONSTRAINT "player_upgrades_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "players"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "player_upgrades" ADD CONSTRAINT "player_upgrades_kind_tier_fkey" FOREIGN KEY ("kind", "tier") REFERENCES "upgrades"("kind", "tier") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "species_records" ADD CONSTRAINT "species_records_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "players"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "species_records" ADD CONSTRAINT "species_records_speciesId_fkey" FOREIGN KEY ("speciesId") REFERENCES "species"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "aquarium_fish" ADD CONSTRAINT "aquarium_fish_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "players"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "aquarium_fish" ADD CONSTRAINT "aquarium_fish_speciesId_fkey" FOREIGN KEY ("speciesId") REFERENCES "species"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
