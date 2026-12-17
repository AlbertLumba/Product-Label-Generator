import { NextResponse } from "next/server";
import { getAuthUser } from "../../lib/supabase/server";
import { aquariumOf, ensurePlayer, journalOf, shopOf, tankCapacity } from "../../lib/player";

export async function GET() {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ signedIn: false });
  const player = await ensurePlayer(user.id);
  const [journal, aquarium, capacity, shop] = await Promise.all([
    journalOf(player.id),
    aquariumOf(player.id),
    tankCapacity(player.id),
    shopOf(player.id),
  ]);
  return NextResponse.json({
    signedIn: true,
    playerId: player.id,
    username: player.name === "Angler" ? null : player.name,
    email: user.email ?? null,
    coins: player.coins,
    journal,
    aquarium,
    capacity,
    catalog: shop.catalog,
    tiers: shop.tiers,
  });
}
