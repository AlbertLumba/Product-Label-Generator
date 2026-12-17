import type { ShopUpgrade, Tiers } from "./shopTypes";

export interface AquariumItem {
  id: string;
  speciesId: string;
  kg: number;
  /** coins it sells for */
  value: number;
}

export type Journal = Record<string, { count: number; best: number }>;

/** What /api/me returns for a signed-in player. */
export interface MeData {
  signedIn: true;
  email: string | null;
  coins: number;
  journal: Journal;
  aquarium: AquariumItem[];
  capacity: number;
  catalog: ShopUpgrade[];
  tiers: Tiers;
}
