import { NextResponse } from "next/server";
import { createClient } from "../../lib/supabase/server";

// The magic link lands here with ?code=...; exchange it for a session cookie, then go back to the game.
export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  if (code && process.env.NEXT_PUBLIC_SUPABASE_URL) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(`${origin}/?signed_in=1`);
  }
  return NextResponse.redirect(`${origin}/?auth_error=1`);
}
