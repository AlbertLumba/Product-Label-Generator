import { NextResponse } from "next/server";
import { db } from "../../../lib/db";
import { getAuthUser } from "../../../lib/supabase/server";
import { ensurePlayer, sellValue } from "../../../lib/player";

// Sell a fresh catch straight away (without keeping it in the aquarium). The journal entry was
// already recorded by /api/catch; this only pays out. The value is always computed server-side.
export async function POST(request: Request) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const body = (await request.json().catch(() => null)) as { speciesId?: unknown; kg?: unknown } | null;
  const speciesId = typeof body?.speciesId === "string" ? body.speciesId : "";
  const kg = typeof body?.kg === "number" ? body.kg : NaN;
  const species = speciesId ? await db.species.findUnique({ where: { id: speciesId } }) : null;
  if (!species || !Number.isFinite(kg) || kg < species.minKg * 0.99 || kg > species.maxKg * 1.01) {
    return NextResponse.json({ error: "Invalid fish." }, { status: 400 });
  }

  const player = await ensurePlayer(user.id);
  const earned = sellValue(species.baseValue, kg, species.minKg, species.maxKg);
  const updated = await db.player.update({ where: { id: player.id }, data: { coins: { increment: earned } } });
  return NextResponse.json({ coins: updated.coins, earned });
}
