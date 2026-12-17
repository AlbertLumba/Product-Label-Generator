export type Rarity = "Common" | "Uncommon" | "Rare" | "Epic" | "Legendary" | "Junk";

export const RARITY_COLOR: Record<Rarity, string> = {
  Common: "#9aa5b1",
  Uncommon: "#5ad37a",
  Rare: "#4aa8ff",
  Epic: "#b06bff",
  Legendary: "#ffb02e",
  Junk: "#a07850",
};

export type TailKind = "fork" | "fan" | "round";

export interface Species {
  id: string;
  name: string;
  rarity: Rarity;
  /** relative chance that a fish in the pond is this species */
  spawn: number;
  /** weight range in kg */
  kg: [number, number];
  /** body length in world units (slightly exaggerated so fish are visible) */
  len: number;
  /** body height / length */
  height: number;
  /** body width / length */
  width: number;
  color: number;
  belly: number;
  fin: number;
  tail: TailKind;
  tailSize: number;
  patches?: number;
  stripe?: number;
  hump?: number;
  whiskers?: boolean;
  snout?: boolean;
  bigFins?: boolean;
  noDorsal?: boolean;
  boot?: boolean;
  /** how hard it fights, 0.5 (weak) .. 1.7 (monster) */
  pull: number;
  /** swim speed multiplier */
  speed: number;
  desc: string;
}

export const SPECIES: Species[] = [
  {
    id: "bluegill", name: "Bluegill", rarity: "Common", spawn: 18, kg: [0.1, 0.6],
    len: 0.75, height: 0.55, width: 0.28, color: 0x4a7a5a, belly: 0xe8a23a, fin: 0x7a8a4a,
    tail: "fork", tailSize: 0.22, pull: 0.6, speed: 1.0,
    desc: "A feisty little sunfish that nips at anything dangling in the water.",
  },
  {
    id: "crucian", name: "Crucian Carp", rarity: "Common", spawn: 16, kg: [0.2, 1.2],
    len: 0.85, height: 0.5, width: 0.3, color: 0xb59a4a, belly: 0xe6d9a0, fin: 0xc9a05a,
    tail: "fork", tailSize: 0.22, pull: 0.7, speed: 0.9,
    desc: "Hardy, golden-bronze and happy in any muddy pond.",
  },
  {
    id: "carp", name: "Common Carp", rarity: "Common", spawn: 12, kg: [1.5, 12],
    len: 1.25, height: 0.42, width: 0.3, color: 0x8a7a3a, belly: 0xd8c88a, fin: 0xb0703a,
    tail: "fork", tailSize: 0.24, pull: 1.0, speed: 0.8,
    desc: "A big, stubborn bottom feeder. Strong for its size.",
  },
  {
    id: "ranchu", name: "Ranchu", rarity: "Uncommon", spawn: 10, kg: [0.15, 0.6],
    len: 0.8, height: 0.62, width: 0.5, color: 0x35353d, belly: 0xf28a1e, fin: 0x4a4a54,
    tail: "fan", tailSize: 0.55, hump: 0xe8381c, noDorsal: true,
    pull: 0.55, speed: 0.7,
    desc: "The 'king of goldfish': egg-shaped body, no dorsal fin, a dark back, orange belly and a lumpy red head hood.",
  },
  {
    id: "trout", name: "Rainbow Trout", rarity: "Uncommon", spawn: 8, kg: [0.5, 4],
    len: 1.15, height: 0.3, width: 0.22, color: 0x7a9a8a, belly: 0xf0e0d8, fin: 0xd8a090,
    tail: "fork", tailSize: 0.24, stripe: 0xe0507a, pull: 1.1, speed: 1.5,
    desc: "Fast and acrobatic, with a pink stripe along its side.",
  },
  {
    id: "bass", name: "Largemouth Bass", rarity: "Uncommon", spawn: 8, kg: [0.8, 5],
    len: 1.2, height: 0.38, width: 0.3, color: 0x5a7a3a, belly: 0xe8e8c8, fin: 0x6a8a4a,
    tail: "fork", tailSize: 0.22, stripe: 0x2a3a1a, pull: 1.2, speed: 1.3,
    desc: "An ambush predator with a mouth like a bucket.",
  },
  {
    id: "catfish", name: "Channel Catfish", rarity: "Uncommon", spawn: 7, kg: [1, 15],
    len: 1.5, height: 0.28, width: 0.38, color: 0x5a5a5a, belly: 0xc8c8b0, fin: 0x4a4a4a,
    tail: "round", tailSize: 0.25, whiskers: true, pull: 1.2, speed: 0.7,
    desc: "Whiskered night prowler that hunts by taste and smell.",
  },
  {
    id: "koi", name: "Kohaku Koi", rarity: "Rare", spawn: 5, kg: [2, 10],
    len: 1.6, height: 0.36, width: 0.32, color: 0xffffff, belly: 0xfff0e8, fin: 0xffe8e0,
    tail: "fork", tailSize: 0.25, patches: 0xe8321a, pull: 1.0, speed: 0.8,
    desc: "Red-and-white ornamental carp. Said to bring good luck.",
  },
  {
    id: "pike", name: "Northern Pike", rarity: "Rare", spawn: 4, kg: [3, 20],
    len: 1.9, height: 0.22, width: 0.2, color: 0x4a6a3a, belly: 0xd8d8b0, fin: 0x8a6a3a,
    tail: "fork", tailSize: 0.2, stripe: 0xa8b060, snout: true, pull: 1.5, speed: 1.9,
    desc: "The freshwater wolf. Explosive speed and a mouth full of teeth.",
  },
  {
    id: "betta", name: "Siamese Fighting Fish", rarity: "Rare", spawn: 3, kg: [0.005, 0.03],
    len: 0.6, height: 0.35, width: 0.2, color: 0x2a4aff, belly: 0x6a8aff, fin: 0xe01a5a,
    tail: "fan", tailSize: 0.9, bigFins: true, pull: 0.5, speed: 1.1,
    desc: "Tiny, flamboyant, and absolutely convinced it can win.",
  },
  {
    id: "arowana", name: "Silver Arowana", rarity: "Epic", spawn: 2, kg: [3, 12],
    len: 2.1, height: 0.3, width: 0.2, color: 0xcfd8e0, belly: 0xf0f4f8, fin: 0xe0903a,
    tail: "round", tailSize: 0.3, snout: true, pull: 1.4, speed: 1.2,
    desc: "A dragon fish with big metallic scales that can leap out of the water.",
  },
  {
    id: "ogon", name: "Golden Ogon Koi", rarity: "Epic", spawn: 1.5, kg: [3, 12],
    len: 1.6, height: 0.36, width: 0.32, color: 0xffc81e, belly: 0xffe680, fin: 0xffd84a,
    tail: "fork", tailSize: 0.26, pull: 1.15, speed: 0.9,
    desc: "A solid-gold koi that glows even under murky water.",
  },
  {
    id: "sturgeon", name: "Albino Sturgeon", rarity: "Legendary", spawn: 0.8, kg: [30, 90],
    len: 3.2, height: 0.22, width: 0.26, color: 0xd8d8e0, belly: 0xffffff, fin: 0xc0c0cc,
    tail: "fork", tailSize: 0.3, whiskers: true, snout: true, pull: 1.7, speed: 0.6,
    desc: "An ancient giant older than the dinosaurs. You'll tell this story for years.",
  },
  {
    id: "boot", name: "Old Boot", rarity: "Junk", spawn: 3, kg: [0.3, 0.9],
    len: 0.8, height: 0.4, width: 0.3, color: 0x5a3a22, belly: 0x2a1a10, fin: 0x000000,
    tail: "round", tailSize: 0.1, boot: true, pull: 0.3, speed: 0.3,
    desc: "Somebody's lost footwear. Smells like a swamp.",
  },
];

export function pickSpecies(): Species {
  const total = SPECIES.reduce((a, s) => a + s.spawn, 0);
  let r = Math.random() * total;
  for (const s of SPECIES) {
    r -= s.spawn;
    if (r <= 0) return s;
  }
  return SPECIES[0];
}

export function formatWeight(kg: number): string {
  return kg < 1 ? `${Math.max(1, Math.round(kg * 1000))} g` : `${kg.toFixed(2)} kg`;
}
