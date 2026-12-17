import { NextResponse } from "next/server";
import { db } from "../../lib/db";
import { getAuthUser } from "../../lib/supabase/server";
import { ensurePlayer, sellValue } from "../../lib/player";

// Records a catch in the signed-in player's journal. The player always comes from the session,
// and the weight must fall inside the species' range.
export async function POST(request: Request) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const body = (await request.json().catch(() => null)) as { speciesId?: unknown; kg?: unknown } | null;
  const speciesId = typeof body?.speciesId === "string" ? body.speciesId : "";
  const kg = typeof body?.kg === "number" ? body.kg : NaN;
  const species = speciesId ? await db.species.findUnique({ where: { id: speciesId } }) : null;
  if (!species || !Number.isFinite(kg) || kg < species.minKg * 0.99 || kg > species.maxKg * 1.01) {
    return NextResponse.json({ error: "invalid catch" }, { status: 400 });
  }

  const player = await ensurePlayer(user.id);
  const key = { playerId_speciesId: { playerId: player.id, speciesId } };
  const prev = await db.speciesRecord.findUnique({ where: key });
  const record = prev
    ? await db.speciesRecord.update({ where: key, data: { count: { increment: 1 }, bestKg: Math.max(prev.bestKg, kg) } })
    : await db.speciesRecord.create({ data: { playerId: player.id, speciesId, count: 1, bestKg: kg } });
  return NextResponse.json({
    count: record.count,
    best: record.bestKg,
    value: sellValue(species.baseValue, kg, species.minKg, species.maxKg),
  });
}
