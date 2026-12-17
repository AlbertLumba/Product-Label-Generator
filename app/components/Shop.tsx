"use client";

import { useState } from "react";
import type { ShopUpgrade, Tiers, UpgradeKindName } from "../lib/shopTypes";

const KINDS: { kind: UpgradeKindName; label: string; icon: string; effect: (v: number) => string }[] = [
  { kind: "ROD", label: "Rod", icon: "🎣", effect: (v) => `Reels ${Math.round((v - 1) * 100)}% faster` },
  { kind: "LINE", label: "Line", icon: "🧵", effect: (v) => `Tension builds ${Math.round((1 - 1 / v) * 100)}% slower` },
  { kind: "BAIT", label: "Bait", icon: "🪱", effect: (v) => `${Math.round((v - 1) * 100)}% more bites` },
  { kind: "TANK", label: "Aquarium", icon: "🐟", effect: (v) => `Holds ${v} fish` },
];

interface Props {
  catalog: ShopUpgrade[];
  tiers: Tiers;
  coins: number;
  signedIn: boolean;
  onBuy(kind: UpgradeKindName): Promise<void>;
  onClose(): void;
}

export default function Shop({ catalog, tiers, coins, signedIn, onBuy, onClose }: Props) {
  const [busy, setBusy] = useState<UpgradeKindName | null>(null);

  const buy = async (kind: UpgradeKindName) => {
    setBusy(kind);
    await onBuy(kind);
    setBusy(null);
  };

  return (
    <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/75 p-4" onClick={onClose}>
      <div className="max-h-[92vh] w-full max-w-3xl overflow-auto rounded-xl border border-white/20 bg-[#0d1a22] p-5" onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
          <h2 style={{ fontFamily: "var(--font-bangers), cursive", fontSize: 36 }}>Tackle Shop</h2>
          <div className="text-sm text-white/70">
            <span className="text-yellow-300">◎ {coins} coins</span> · U to close
          </div>
        </div>

        {!signedIn && (
          <p className="mb-3 rounded bg-yellow-300/10 p-3 text-xs text-yellow-200">
            Sign in from the start menu to earn coins and buy upgrades. Sell fish from your aquarium (T) to get coins.
          </p>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          {KINDS.map(({ kind, label, icon, effect }) => {
            const rows = catalog.filter((c) => c.kind === kind);
            const tier = tiers[kind];
            const current = rows.find((r) => r.tier === tier);
            const next = rows.find((r) => r.tier === tier + 1);
            const afford = next ? coins >= next.cost : false;
            return (
              <div key={kind} className="rounded-lg border border-white/10 bg-white/5 p-4">
                <div className="mb-1 flex items-center justify-between">
                  <span className="text-sm font-bold">
                    {icon} {label}
                  </span>
                  <span className="flex gap-1">
                    {rows.map((r) => (
                      <span key={r.tier} className="h-2 w-5 rounded-full" style={{ background: r.tier <= tier ? "#38bdf8" : "#334155" }} />
                    ))}
                  </span>
                </div>
                {current && (
                  <div className="text-xs text-white/80">
                    <span className="font-bold text-sky-300">{current.name}</span> — {effect(current.value)}
                  </div>
                )}
                {next ? (
                  <>
                    <div className="mt-3 rounded bg-black/30 p-2 text-xs text-white/70">
                      Next: <b className="text-white">{next.name}</b>
                      <br />
                      {effect(next.value)}
                    </div>
                    <button
                      disabled={!signedIn || !afford || busy !== null}
                      onClick={() => buy(kind)}
                      className="mt-3 w-full rounded bg-yellow-300 py-1.5 text-xs font-bold text-black hover:bg-yellow-200 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      {busy === kind ? "Buying…" : afford ? `Buy ◎ ${next.cost}` : `◎ ${next.cost} — need ${next.cost - coins} more`}
                    </button>
                  </>
                ) : (
                  <div className="mt-3 rounded bg-sky-400/15 p-2 text-center text-xs font-bold text-sky-300">MAX LEVEL</div>
                )}
              </div>
            );
          })}
        </div>

        <div className="mt-4 flex justify-end">
          <button className="rounded bg-white/10 px-3 py-1 text-xs hover:bg-white/20" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
