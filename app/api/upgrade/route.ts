import { NextResponse } from "next/server";
import { db } from "../../lib/db";
import { getAuthUser } from "../../lib/supabase/server";
import { ensurePlayer, tankCapacity } from "../../lib/player";
import { UpgradeKind } from "../../generated/prisma/enums";

// Buy the next tier of an upgrade with coins. Everything is decided on the server.
export async function POST(request: Request) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: "Sign in to buy upgrades." }, { status: 401 });

  const body = (await request.json().catch(() => null)) as { kind?: unknown } | null;
  const kind = Object.values(UpgradeKind).find((k) => k === body?.kind);
  if (!kind) return NextResponse.json({ error: "Unknown upgrade." }, { status: 400 });

  const player = await ensurePlayer(user.id);
  const key = { playerId_kind: { playerId: player.id, kind } };

  const result = await db.$transaction(async (tx) => {
    const owned = await tx.playerUpgrade.findUniqueOrThrow({ where: key });
    const next = await tx.upgrade.findUnique({ where: { kind_tier: { kind, tier: owned.tier + 1 } } });
    if (!next) return { error: "Already at the maximum tier.", status: 409 };

    // Conditional updates make concurrent requests safe (no double-spend, no double-upgrade).
    const paid = await tx.player.updateMany({
      where: { id: player.id, coins: { gte: next.cost } },
      data: { coins: { decrement: next.cost } },
    });
    if (paid.count === 0) return { error: "Not enough coins.", status: 402 };
    const bumped = await tx.playerUpgrade.updateMany({ where: { playerId: player.id, kind, tier: owned.tier }, data: { tier: next.tier } });
    if (bumped.count === 0) throw new Error("upgrade race");

    const fresh = await tx.player.findUniqueOrThrow({ where: { id: player.id } });
    return { ok: true as const, coins: fresh.coins, tier: next.tier };
  }).catch(() => ({ error: "Please try again.", status: 409 }));

  if ("error" in result) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ coins: result.coins, tier: result.tier, capacity: await tankCapacity(player.id) });
}
