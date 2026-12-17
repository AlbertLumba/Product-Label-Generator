import { NextResponse } from "next/server";
import { db } from "../../../lib/db";
import { getAuthUser } from "../../../lib/supabase/server";
import { ensurePlayer, sellValue } from "../../../lib/player";

// Sell or release a fish from the aquarium. Only the owner's fish can be touched.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await params;
  const body = (await request.json().catch(() => null)) as { action?: unknown } | null;
  const action = body?.action;
  if (action !== "sell" && action !== "release") return NextResponse.json({ error: "bad action" }, { status: 400 });

  const player = await ensurePlayer(user.id);
  const fish = await db.aquariumFish.findFirst({ where: { id, playerId: player.id }, include: { species: true } });
  if (!fish) return NextResponse.json({ error: "Fish not found." }, { status: 404 });

  if (action === "release") {
    await db.aquariumFish.delete({ where: { id } });
    return NextResponse.json({ coins: player.coins, earned: 0 });
  }
  const earned = sellValue(fish.species.baseValue, fish.kg, fish.species.minKg, fish.species.maxKg);
  const [, updated] = await db.$transaction([
    db.aquariumFish.delete({ where: { id } }),
    db.player.update({ where: { id: player.id }, data: { coins: { increment: earned } } }),
  ]);
  return NextResponse.json({ coins: updated.coins, earned });
}
