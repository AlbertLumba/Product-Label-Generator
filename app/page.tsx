// app/page.tsx
"use client";

import { useCallback, useEffect, useState } from "react";
import Game from "./components/Game";
import Login from "./components/Login";
import { authEnabled, createClient } from "./lib/supabase/browser";
import type { MeData } from "./lib/meTypes";

type Gate = { status: "loading" } | { status: "out"; notice?: string } | { status: "in"; me: MeData };

async function fetchGate(): Promise<Gate> {
  try {
    const me = (await (await fetch("/api/me")).json()) as MeData | { signedIn: false };
    return me.signedIn ? { status: "in", me } : { status: "out" };
  } catch {
    return { status: "out", notice: "Couldn't reach the server. Check your connection and try again." };
  }
}

/** Login first. The pond, shop, aquarium and journal don't exist on the page until you're signed in. */
export default function Page() {
  // Without Supabase keys there is nothing to check: go straight to the login screen (which explains it).
  const [gate, setGate] = useState<Gate>(authEnabled ? { status: "loading" } : { status: "out" });

  const load = useCallback(async () => setGate(await fetchGate()), []);

  useEffect(() => {
    // The email link returns here as /?auth_error=1 when it was invalid, expired or opened in another browser.
    const failed = window.location.search.includes("auth_error");
    if (window.location.search) window.history.replaceState(null, "", "/");
    if (authEnabled) {
      void fetchGate().then((g) =>
        setGate(g.status === "out" && failed ? { status: "out", notice: "That sign-in link was invalid or expired. Send a new one." } : g),
      );
    }
  }, []);

  const signOut = async () => {
    await createClient().auth.signOut();
    setGate({ status: "out" });
  };

  if (gate.status === "loading") {
    return <main className="fixed inset-0 flex items-center justify-center bg-[#0d1a22] text-sm text-white/60">Loading…</main>;
  }
  if (gate.status === "out") return <Login onSignedIn={load} notice={gate.notice} />;
  return <Game me={gate.me} onSignOut={signOut} />;
}
