import "dotenv/config"; // loads .env
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient, type Rarity, type UpgradeKind } from "../app/generated/prisma/client";
import { SPECIES } from "../app/fishing/species";


const adapter = new PrismaPg({ connectionString: process.env.DIRECT_URL });
const prisma = new PrismaClient({ adapter });

const BASE_VALUE: Record<Rarity, number> = {
  COMMON: 10,
  UNCOMMON: 25,
  RARE: 80,
  EPIC: 250,
  LEGENDARY: 1000,
  JUNK: 1,
};

type UpgradeSeed = { kind: UpgradeKind; tier: number; name: string; cost: number; value: number; description: string };

const UPGRADES: UpgradeSeed[] = [
  // ROD — faster reeling
  { kind: "ROD", tier: 1, name: "Bamboo Rod", cost: 0, value: 1.0, description: "Your trusty starter rod." },
  { kind: "ROD", tier: 2, name: "Fiberglass Rod", cost: 150, value: 1.15, description: "Reel in 15% faster." },
  { kind: "ROD", tier: 3, name: "Carbon Rod", cost: 500, value: 1.3, description: "Reel in 30% faster." },
  { kind: "ROD", tier: 4, name: "Master Rod", cost: 1500, value: 1.5, description: "Reel in 50% faster." },
  // LINE — harder to snap
  { kind: "LINE", tier: 1, name: "Mono Line", cost: 0, value: 1.0, description: "Basic monofilament." },
  { kind: "LINE", tier: 2, name: "Braided Line", cost: 150, value: 1.2, description: "20% more tension tolerance." },
  { kind: "LINE", tier: 3, name: "Fluorocarbon Line", cost: 500, value: 1.45, description: "45% more tension tolerance." },
  { kind: "LINE", tier: 4, name: "Steel Leader", cost: 1500, value: 1.8, description: "80% more tension tolerance." },
  // BAIT — fish bite more often
  { kind: "BAIT", tier: 1, name: "Bread Dough", cost: 0, value: 1.0, description: "Cheap and cheerful." },
  { kind: "BAIT", tier: 2, name: "Earthworms", cost: 120, value: 1.3, description: "30% more bites." },
  { kind: "BAIT", tier: 3, name: "Live Minnows", cost: 450, value: 1.7, description: "70% more bites." },
  { kind: "BAIT", tier: 4, name: "Golden Lure", cost: 1400, value: 2.2, description: "Fish can't resist it. 120% more bites." },
  // TANK — aquarium capacity
  { kind: "TANK", tier: 1, name: "Fish Bowl", cost: 0, value: 6, description: "Holds 6 fish." },
  { kind: "TANK", tier: 2, name: "Home Aquarium", cost: 200, value: 12, description: "Holds 12 fish." },
  { kind: "TANK", tier: 3, name: "Display Tank", cost: 600, value: 20, description: "Holds 20 fish." },
  { kind: "TANK", tier: 4, name: "Grand Aquarium", cost: 1800, value: 32, description: "Holds 32 fish." },
];

async function main() {
  // species that were removed from the game: clear anything that points at them, then the row itself
  const keep = SPECIES.map((s) => s.id);
  const gone = { speciesId: { notIn: keep } };
  await prisma.aquariumFish.deleteMany({ where: gone });
  await prisma.speciesRecord.deleteMany({ where: gone });
  await prisma.species.deleteMany({ where: { id: { notIn: keep } } });
  for (const s of SPECIES) {
    const rarity = s.rarity.toUpperCase() as Rarity;
    const data = {
      name: s.name,
      rarity,
      minKg: s.kg[0],
      maxKg: s.kg[1],
      baseValue: BASE_VALUE[rarity],
      description: s.desc,
    };
    await prisma.species.upsert({ where: { id: s.id }, update: data, create: { id: s.id, ...data } });
  }

  for (const u of UPGRADES) {
    const { kind, tier, ...data } = u;
    await prisma.upgrade.upsert({ where: { kind_tier: { kind, tier } }, update: data, create: u });
  }

  console.log(`Seeded ${SPECIES.length} species and ${UPGRADES.length} upgrade tiers.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
