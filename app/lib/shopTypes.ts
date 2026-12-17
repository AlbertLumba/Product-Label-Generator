export type UpgradeKindName = "ROD" | "LINE" | "BAIT" | "TANK";

export interface ShopUpgrade {
  kind: UpgradeKindName;
  tier: number;
  name: string;
  cost: number;
  value: number;
  description: string;
}

export type Tiers = Record<UpgradeKindName, number>;
