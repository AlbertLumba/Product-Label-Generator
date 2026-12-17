import { NextResponse } from "next/server";
import { db } from "../../lib/db";
import { getAuthUser } from "../../lib/supabase/server";
import { ensurePlayer } from "../../lib/player";

const USERNAME = /^[A-Za-z0-9_]{3,16}$/;

// Set the signed-in player's public username (shown to other players on the lake).
export async function POST(request: Request) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const body = (await request.json().catch(() => null)) as { username?: unknown } | null;
  const username = typeof body?.username === "string" ? body.username.trim() : "";
  if (!USERNAME.test(username)) {
    return NextResponse.json({ error: "Use 3–16 letters, numbers or underscores." }, { status: 400 });
  }
  if (username.toLowerCase() === "angler") {
    return NextResponse.json({ error: "Pick something more unique than that." }, { status: 400 });
  }

  const player = await ensurePlayer(user.id);
  const taken = await db.player.findFirst({
    where: { name: { equals: username, mode: "insensitive" }, NOT: { id: player.id } },
    select: { id: true },
  });
  if (taken) return NextResponse.json({ error: "That name is taken." }, { status: 409 });

  const updated = await db.player.update({ where: { id: player.id }, data: { name: username } });
  return NextResponse.json({ username: updated.name });
}
