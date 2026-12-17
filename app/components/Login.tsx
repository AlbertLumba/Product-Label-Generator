"use client";

import { useEffect, useState } from "react";
import { authEnabled, createClient } from "../lib/supabase/browser";

/** The first screen: nothing else in the game is reachable until you sign in. */
export default function Login({ onSignedIn, notice }: { onSignedIn(): Promise<void> | void; notice?: string }) {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(notice ?? "");

  // While waiting for the email link to be clicked (possibly in another tab), notice when the session appears.
  useEffect(() => {
    if (!sent) return;
    const id = window.setInterval(async () => {
      try {
        const me = (await (await fetch("/api/me")).json()) as { signedIn: boolean };
        if (me.signedIn) await onSignedIn();
      } catch {
        /* keep waiting */
      }
    }, 2500);
    return () => window.clearInterval(id);
  }, [sent, onSignedIn]);

  const sendLink = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setBusy(true);
    setMsg("");
    const { error } = await createClient().auth.signInWithOtp({
      email: email.trim(),
      options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
    });
    if (!error) setSent(true);
    else if (error.status === 429 || /rate limit/i.test(error.message)) {
      setMsg("Supabase is limiting emails right now. Wait a bit and try again — if you already got a link, just click it.");
    } else {
      setMsg(error.message);
    }
    setBusy(false);
  };

  return (
    <main
      className="fixed inset-0 flex items-center justify-center overflow-auto p-4 text-white"
      style={{ fontFamily: "var(--font-space-mono), monospace", background: "linear-gradient(#3f95e0 0%, #9fd3f0 40%, #2b8c9c 40%, #0f4a5c 100%)" }}
    >
      <div className="w-full max-w-md rounded-2xl border border-white/20 bg-[#0d1a22]/90 p-8 text-center backdrop-blur">
        <h1 style={{ fontFamily: "var(--font-bangers), cursive", fontSize: 64, letterSpacing: 2, lineHeight: 1 }}>Still Waters</h1>
        <p className="mt-2 text-sm text-white/70">Sign in to start fishing. Your catches, coins and upgrades are saved to your account.</p>

        {!authEnabled ? (
          <p className="mt-6 rounded bg-yellow-300/10 p-3 text-xs text-yellow-200">
            Sign-in isn&apos;t configured yet. Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY to .env and restart the server.
          </p>
        ) : sent ? (
          <div className="mt-6 flex flex-col gap-3 text-xs">
            <p className="rounded bg-sky-400/10 p-3 text-sky-200">
              We sent a sign-in link to <b>{email}</b>. Open it in <b>this browser</b> and you&apos;ll be signed in — this page continues on its own.
            </p>
            <p className="rounded bg-yellow-300/10 p-3 text-yellow-200">
              <b>Can&apos;t see it?</b> Check your <b>spam / junk</b> folder (and Promotions) — it can take a minute to arrive.
            </p>
            <div className="flex justify-center gap-4 text-white/50">
              <button type="button" disabled={busy} className="underline hover:text-white disabled:opacity-50" onClick={() => sendLink()}>
                {busy ? "Sending…" : "Resend link"}
              </button>
              <button type="button" className="underline hover:text-white" onClick={() => { setSent(false); setMsg(""); }}>
                Different email
              </button>
            </div>
            {msg && <p className="text-yellow-200">{msg}</p>}
          </div>
        ) : (
          <form onSubmit={sendLink} className="mt-6 flex flex-col gap-3 text-left text-xs">
            <label className="text-white/70" htmlFor="email">Enter your email and we&apos;ll send you a sign-in link:</label>
            <div className="flex gap-2">
              <input
                id="email"
                type="email"
                autoFocus
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@gmail.com"
                className="min-w-0 flex-1 rounded border border-white/20 bg-black/40 px-3 py-2 text-white outline-none focus:border-sky-400"
              />
              <button disabled={busy} className="rounded bg-sky-400 px-4 py-2 font-bold text-black hover:bg-sky-300 disabled:opacity-50">
                {busy ? "…" : "Send link"}
              </button>
            </div>
            {msg && <p className="text-yellow-200">{msg}</p>}
          </form>
        )}
      </div>
    </main>
  );
}
