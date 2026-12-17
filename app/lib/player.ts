import { db } from "./db";
import { UpgradeKind } from "../generated/prisma/enums";

export type Journal = Record<string, { count: number; best: number }>;
export interface AquariumItem {
  id: string;
  speciesId: string;
  kg: number;
  value: number;
}

/** Finds (or creates) the player for a Supabase user, with every upgrade at tier 1. */
export async function ensurePlayer(authId: string) {
  const player = await db.player.upsert({ where: { authId }, update: {}, create: { authId } });
  await db.playerUpgrade.createMany({
    data: Object.values(UpgradeKind).map((kind) => ({ playerId: player.id, kind, tier: 1 })),
    skipDuplicates: true,
  });
  return player;
}

export async function journalOf(playerId: string): Promise<Journal> {
  const rows = await db.speciesRecord.findMany({ where: { playerId } });
  return Object.fromEntries(rows.map((r) => [r.speciesId, { count: r.count, best: r.bestKg }]));
}

/** Coins a fish sells for: the species' base value scaled by how big this one is. */
export function sellValue(baseValue: number, kg: number, minKg: number, maxKg: number): number {
  const avg = (minKg + maxKg) / 2;
  return Math.max(1, Math.round(baseValue * Math.min(2.5, Math.max(0.5, kg / avg))));
}

/** How many fish the player's current tank holds. */
export async function tankCapacity(playerId: string): Promise<number> {
  const owned = await db.playerUpgrade.findUnique({
    where: { playerId_kind: { playerId, kind: "TANK" } },
    include: { upgrade: true },
  });
  return Math.floor(owned?.upgrade.value ?? 6);
}

export async function aquariumOf(playerId: string): Promise<AquariumItem[]> {
  const rows = await db.aquariumFish.findMany({
    where: { playerId },
    include: { species: true },
    orderBy: { caughtAt: "asc" },
  });
  return rows.map((r) => ({
    id: r.id,
    speciesId: r.speciesId,
    kg: r.kg,
    value: sellValue(r.species.baseValue, r.kg, r.species.minKg, r.species.maxKg),
  }));
}

/** The full upgrade catalog plus the tier the player currently owns of each kind. */
export async function shopOf(playerId: string) {
  const [catalog, owned] = await Promise.all([
    db.upgrade.findMany({ orderBy: [{ kind: "asc" }, { tier: "asc" }] }),
    db.playerUpgrade.findMany({ where: { playerId } }),
  ]);
  const tiers = { ROD: 1, LINE: 1, BAIT: 1, TANK: 1 } as Record<UpgradeKind, number>;
  owned.forEach((o) => (tiers[o.kind] = o.tier));
  return { catalog, tiers };
}
