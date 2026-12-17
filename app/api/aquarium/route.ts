import { NextResponse } from "next/server";
import { db } from "../../lib/db";
import { getAuthUser } from "../../lib/supabase/server";
import { ensurePlayer, sellValue, tankCapacity } from "../../lib/player";

// Keep a freshly caught fish in the aquarium (limited by the TANK upgrade).
export async function POST(request: Request) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: "Sign in to keep fish." }, { status: 401 });

  const body = (await request.json().catch(() => null)) as { speciesId?: unknown; kg?: unknown } | null;
  const speciesId = typeof body?.speciesId === "string" ? body.speciesId : "";
  const kg = typeof body?.kg === "number" ? body.kg : NaN;
  const species = speciesId ? await db.species.findUnique({ where: { id: speciesId } }) : null;
  if (!species || !Number.isFinite(kg) || kg < species.minKg * 0.99 || kg > species.maxKg * 1.01) {
    return NextResponse.json({ error: "Invalid fish." }, { status: 400 });
  }

  const player = await ensurePlayer(user.id);
  const [capacity, count] = await Promise.all([tankCapacity(player.id), db.aquariumFish.count({ where: { playerId: player.id } })]);
  if (count >= capacity) {
    return NextResponse.json({ error: "Your aquarium is full — sell or release a fish first." }, { status: 409 });
  }

  const row = await db.aquariumFish.create({ data: { playerId: player.id, speciesId, kg } });
  return NextResponse.json({
    fish: { id: row.id, speciesId, kg, value: sellValue(species.baseValue, kg, species.minKg, species.maxKg) },
  });
}
