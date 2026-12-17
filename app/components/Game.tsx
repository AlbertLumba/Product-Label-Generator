"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createEngine, type Engine, type HintTone, type Meters } from "../fishing/engine";
import { RARITY_COLOR, SPECIES, formatWeight, type Species } from "../fishing/species";
import { joinLake, type Peer } from "../fishing/multiplayer";
import { peerColorCss } from "../fishing/peers";
import Shop from "./Shop";
import type { AquariumItem, Journal, MeData } from "../lib/meTypes";
import type { ShopUpgrade, Tiers, UpgradeKindName } from "../lib/shopTypes";

interface CatchInfo {
  species: Species;
  kg: number;
  isNew: boolean;
  isRecord: boolean;
  kept: boolean;
  /** coins it would sell for (from the server) */
  value?: number;
}

/** The pond, HUD, journal, aquarium and shop. Only rendered once the player is signed in. */
export default function Game({ me, onSignOut }: { me: MeData; onSignOut(): void }) {
  const mountRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<Engine | null>(null);
  const powerWrap = useRef<HTMLDivElement>(null);
  const powerFill = useRef<HTMLDivElement>(null);
  const tensionWrap = useRef<HTMLDivElement>(null);
  const tensionFill = useRef<HTMLDivElement>(null);
  const distText = useRef<HTMLSpanElement>(null);
  const vignette = useRef<HTMLDivElement>(null);
  const journalRef = useRef<Journal>(me.journal);
  const resultRef = useRef<CatchInfo | null>(null);
  // pending confirmation; id === null means the fish you are holding (a fresh catch)
  const askRef = useRef<{ kind: "sell" | "release"; id: string | null } | null>(null);
  const [ask, setAsk] = useState<{ kind: "sell" | "release"; id: string | null } | null>(null);
  const selling = useRef(new Set<string>());
  const pendingSale = useRef(new Map<string, { coins: number; earned: number }>());
  const [coinPop, setCoinPop] = useState<{ n: number; key: number } | null>(null);
  const aquariumRef = useRef<AquariumItem[]>(me.aquarium);
  const capacityRef = useRef(me.capacity);
  // shared lake (other players over Supabase Realtime)
  const lakeRef = useRef<ReturnType<typeof joinLake> | null>(null);
  const peersRef = useRef<Peer[]>([]);
  const mySiteRef = useRef(0);
  const [peers, setPeers] = useState<Peer[]>([]);
  const [visiting, setVisiting] = useState<string | null>(null);
  const [showVisit, setShowVisit] = useState(false);
  const showVisitRef = useRef(false);
  const [flash, setFlash] = useState(false);
  const [username, setUsername] = useState<string | null>(me.username);
  const [nameInput, setNameInput] = useState(me.username ?? "");
  const [nameErr, setNameErr] = useState("");
  const [nameBusy, setNameBusy] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const tossing = useRef(false);
  const pendingFish = useRef<AquariumItem | null>(null);
  const toastTimer = useRef<number | undefined>(undefined);

  const [active, setActive] = useState(false);
  const [started, setStarted] = useState(false);
  const [hint, setHint] = useState<{ text: string; tone: HintTone }>({ text: "", tone: "normal" });
  const [toast, setToast] = useState("");
  const [result, setResult] = useState<CatchInfo | null>(null);
  const [journal, setJournal] = useState<Journal>(me.journal);
  const [showJournal, setShowJournal] = useState(false);
  const [muted, setMuted] = useState(false);
  const [aquarium, setAquarium] = useState<AquariumItem[]>(me.aquarium);
  const [capacity, setCapacity] = useState(me.capacity);
  const [coins, setCoins] = useState(me.coins);
  const [focusId, setFocusId] = useState<string | null>(null); // aquarium fish under the crosshair
  const focusRef = useRef<string | null>(null);
  const [showShop, setShowShop] = useState(false);
  const [catalog] = useState<ShopUpgrade[]>(me.catalog);
  const [tiers, setTiers] = useState<Tiers>(me.tiers);

  const showToast = useCallback((text: string) => {
    setToast(text);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(""), 2600);
  }, []);

  const applyUpgrades = useCallback((cat: ShopUpgrade[], t: Tiers) => {
    const val = (kind: UpgradeKindName) => cat.find((c) => c.kind === kind && c.tier === t[kind])?.value ?? 1;
    engineRef.current?.setUpgrades({ rod: val("ROD"), line: val("LINE"), bait: val("BAIT") });
  }, []);

  const keepFish = useCallback(async () => {
    const r = resultRef.current;
    if (!r || r.kept || tossing.current) return;
    tossing.current = true; // block double-presses while the request is in flight
    try {
      const res = await fetch("/api/aquarium", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ speciesId: r.species.id, kg: r.kg }),
      });
      const data = (await res.json()) as { fish?: AquariumItem; error?: string };
      if (!res.ok || !data.fish) {
        showToast(data.error ?? "Couldn't keep that fish.");
        tossing.current = false;
        return;
      }
      // saved on the server; now toss it into the tank — it joins the collection when it lands
      const fish = data.fish;
      if (engineRef.current?.tossToTank(fish)) {
        tossing.current = true;
        pendingFish.current = fish;
        setResult((x) => (x ? { ...x, kept: true } : x));
      } else {
        tossing.current = false;
        setAquarium((a) => [...a, fish]);
        setResult((x) => (x ? { ...x, kept: true } : x));
        showToast("Added to your aquarium!");
      }
    } catch {
      showToast("Couldn't reach the server.");
      tossing.current = false;
    }
  }, [showToast]);

  const finishSale = useCallback((id: string) => {
    selling.current.delete(id);
    if (id === "catch") tossing.current = false;
    const sale = pendingSale.current.get(id);
    pendingSale.current.delete(id);
    if (!sale) return;
    setCoins(sale.coins);
    setCoinPop({ n: sale.earned, key: Date.now() });
    window.setTimeout(() => setCoinPop(null), 1600);
  }, []);

  // Selling and releasing always ask first (Y confirms, N cancels). A fresh catch is only ever resolved
  // by a hotkey — K keep, F sell, R release — never by a stray click.
  const sellTank = useCallback(async (id: string) => {
    if (selling.current.has(id)) return;
    selling.current.add(id);
    try {
      const res = await fetch(`/api/aquarium/${id}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "sell" }),
      });
      const data = (await res.json()) as { coins?: number; earned?: number; error?: string };
      if (!res.ok || typeof data.coins !== "number") {
        selling.current.delete(id);
        showToast(data.error ?? "Couldn't sell that fish.");
        return;
      }
      pendingSale.current.set(id, { coins: data.coins, earned: data.earned ?? 0 });
      setAquarium((a) => a.filter((f) => f.id !== id)); // engine keeps the fish on screen until its animation ends
      if (!engineRef.current?.sellTankFish(id)) finishSale(id);
    } catch {
      selling.current.delete(id);
      showToast("Couldn't reach the server.");
    }
  }, [showToast, finishSale]);

  const releaseTank = useCallback(async (id: string) => {
    try {
      const res = await fetch(`/api/aquarium/${id}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "release" }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        showToast(data.error ?? "Something went wrong.");
        return;
      }
      setAquarium((a) => a.filter((f) => f.id !== id));
      showToast("Released back into the pond");
    } catch {
      showToast("Couldn't reach the server.");
    }
  }, [showToast]);

  const sellCatch = useCallback(async () => {
    const r = resultRef.current;
    if (!r || r.kept || tossing.current) return;
    tossing.current = true; // busy until the sale animation ends
    try {
      const res = await fetch("/api/catch/sell", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ speciesId: r.species.id, kg: r.kg }),
      });
      const data = (await res.json()) as { coins?: number; earned?: number; error?: string };
      if (!res.ok || typeof data.coins !== "number") {
        tossing.current = false;
        showToast(data.error ?? "Couldn't sell that fish.");
        return;
      }
      pendingSale.current.set("catch", { coins: data.coins, earned: data.earned ?? 0 });
      selling.current.add("catch");
      setResult(null);
      if (!engineRef.current?.sellCatch()) finishSale("catch");
    } catch {
      tossing.current = false;
      showToast("Couldn't reach the server.");
    }
  }, [showToast, finishSale]);

  const releaseCatch = useCallback(() => {
    const r = resultRef.current;
    if (!r || r.kept || tossing.current) return;
    if (engineRef.current?.releaseCatch()) {
      setResult(null);
      showToast("Released back into the pond");
    }
  }, [showToast]);

  const confirmAsk = useCallback(() => {
    const a = askRef.current;
    askRef.current = null;
    setAsk(null);
    if (!a) return;
    if (a.kind === "sell") void (a.id ? sellTank(a.id) : sellCatch());
    else if (a.id) void releaseTank(a.id);
    else releaseCatch();
  }, [sellTank, sellCatch, releaseTank, releaseCatch]);

  const buyUpgrade = async (kind: UpgradeKindName) => {
    try {
      const res = await fetch("/api/upgrade", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ kind }),
      });
      const data = (await res.json()) as { coins?: number; tier?: number; capacity?: number; error?: string };
      if (!res.ok || typeof data.tier !== "number") {
        showToast(data.error ?? "Couldn't buy that.");
        return;
      }
      const t = { ...tiers, [kind]: data.tier };
      setTiers(t);
      if (typeof data.coins === "number") setCoins(data.coins);
      if (typeof data.capacity === "number") setCapacity(data.capacity);
      applyUpgrades(catalog, t);
      showToast("Upgrade purchased!");
    } catch {
      showToast("Couldn't reach the server.");
    }
  };

  const openShop = () => {
    if (document.pointerLockElement) document.exitPointerLock(); // so the mouse is free to click
    setShowShop(true);
  };

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    const engine = createEngine(mount, {
      onHint: (text, tone) => setHint({ text, tone }),
      onToast: showToast,
      onCatch: ({ species, kg }) => {
        const prev = journalRef.current[species.id];
        const info: CatchInfo = { species, kg, isNew: !prev, isRecord: !!prev && kg > prev.best, kept: false };
        const next = {
          ...journalRef.current,
          [species.id]: { count: (prev?.count ?? 0) + 1, best: Math.max(prev?.best ?? 0, kg) },
        };
        journalRef.current = next;
        setJournal(next);
        setResult(info);
        void fetch("/api/catch", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ speciesId: species.id, kg }),
        })
          .then((r) => r.json())
          .then((d: { value?: number }) => {
            if (typeof d.value === "number") setResult((x) => (x && x.species.id === species.id && x.kg === kg ? { ...x, value: d.value } : x));
          })
          .catch(() => {});
      },
      onCatchDismiss: () => setResult(null),
      onSellDone: finishSale,
      onTossLanded: (id) => {
        tossing.current = false;
        const fish = pendingFish.current;
        pendingFish.current = null;
        if (fish && fish.id === id) setAquarium((a) => (a.some((x) => x.id === id) ? a : [...a, fish]));
        showToast("Added to your aquarium!");
      },
      onTankFocus: (id) => setFocusId(id),
      onPose: (p) => lakeRef.current?.setPose({ at: p.site ?? mySiteRef.current, ox: p.ox, oz: p.oz, yaw: p.yaw }),
      onSpot: (name) => {
        setVisiting(name);
        setFlash(true); // quick fade-in when you arrive somewhere
        window.setTimeout(() => setFlash(false), 40);
      },
      onActiveChange: (a) => {
        setActive(a);
        if (a) setStarted(true);
      },
      onMeters: (m: Meters) => {
        const pw = powerWrap.current;
        const pf = powerFill.current;
        const tw = tensionWrap.current;
        const tf = tensionFill.current;
        if (pw && pf) {
          pw.style.opacity = m.power === null ? "0" : "1";
          if (m.power !== null) pf.style.width = `${m.power * 100}%`;
        }
        if (tw && tf) {
          tw.style.opacity = m.tension === null ? "0" : "1";
          if (m.tension !== null) {
            const v = Math.min(100, m.tension);
            tf.style.width = `${v}%`;
            tf.style.background = v < 55 ? "#4ade80" : v < 80 ? "#fbbf24" : "#ef4444";
          }
          tw.style.transform = m.tension !== null && m.tension > 80 ? `translateX(${Math.sin(performance.now() / 20) * 3}px)` : "none";
        }
        if (vignette.current) {
          vignette.current.style.opacity = m.tension === null ? "0" : String(Math.min(1, Math.max(0, (m.tension - 65) / 35)));
        }
        if (distText.current && m.tension !== null) distText.current.textContent = `${m.dist.toFixed(1)} m`;
      },
    });
    engineRef.current = engine;
    engine.setAquarium(aquariumRef.current, capacityRef.current); // a re-created engine must get the fish too
    engine.setPeers(peersRef.current, mySiteRef.current);
    applyUpgrades(me.catalog, me.tiers); // starter gear or whatever the account owns
    return () => {
      window.clearTimeout(toastTimer.current);
      engine.dispose();
      engineRef.current = null;
    };
  }, [showToast, applyUpgrades, finishSale, me]);

  // join the shared lake: other players appear as platforms you can visit
  useEffect(() => {
    if (!username) return; // pick a name first
    const lake = joinLake(
      { id: me.playerId, name: username, tank: aquariumRef.current.map((f) => ({ speciesId: f.speciesId, kg: f.kg })) },
      {
        onPeers: (list, mySite) => {
          peersRef.current = list;
          mySiteRef.current = mySite;
          setPeers(list);
          engineRef.current?.setPeers(list, mySite);
        },
        onStatus: (st) => {
          if (st === "unavailable") showToast("Shared lake unavailable — fishing solo.");
        },
      },
    );
    lakeRef.current = lake;
    return () => {
      lake.leave();
      lakeRef.current = null;
    };
  }, [me.playerId, username, showToast]);

  // keep my aquarium on other players' screens in sync with the fish I own
  useEffect(() => {
    const id = window.setTimeout(() => lakeRef.current?.setTank(aquarium.map((f) => ({ speciesId: f.speciesId, kg: f.kg }))), 600);
    return () => window.clearTimeout(id);
  }, [aquarium]);

  const saveName = async () => {
    setNameBusy(true);
    setNameErr("");
    try {
      const res = await fetch("/api/profile", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ username: nameInput }),
      });
      const data = (await res.json()) as { username?: string; error?: string };
      if (!res.ok || !data.username) {
        setNameErr(data.error ?? "Couldn't save that name.");
        return;
      }
      setUsername(data.username);
      setNameInput(data.username);
      setEditingName(false);
    } catch {
      setNameErr("Couldn't reach the server.");
    } finally {
      setNameBusy(false);
    }
  };

  useEffect(() => {
    resultRef.current = result;
  }, [result]);

  useEffect(() => {
    focusRef.current = focusId;
  }, [focusId]);

  // Keep the 3D aquarium (behind you) in sync with the fish you own.
  useEffect(() => {
    aquariumRef.current = aquarium;
    capacityRef.current = capacity;
    engineRef.current?.setAquarium(aquarium, capacity);
  }, [aquarium, capacity]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return; // don't hijack typing
      if (showVisitRef.current) {
        // visit menu open: a number picks an angler, V / Esc closes
        if (e.code.startsWith("Digit")) {
          const target = peersRef.current[Number(e.code.slice(5)) - 1];
          if (target && engineRef.current?.visitPeer(target.id)) {
            showVisitRef.current = false;
            setShowVisit(false);
          } else if (target) showToast("Finish your cast first, then visit.");
        } else if (e.code === "KeyV" || e.code === "Escape") {
          showVisitRef.current = false;
          setShowVisit(false);
        }
        return;
      }
      if (e.code === "KeyV" && peersRef.current.length && !askRef.current) {
        showVisitRef.current = true;
        setShowVisit(true);
        return;
      }
      if (e.code === "KeyH") {
        engineRef.current?.goHome();
        return;
      }
      if (askRef.current) {
        // confirmation open: only answer it
        if (e.code === "KeyY" || e.code === "Enter") confirmAsk();
        else if (e.code === "KeyN" || e.code === "Escape" || e.code === (askRef.current.kind === "sell" ? "KeyF" : "KeyR")) {
          askRef.current = null;
          setAsk(null);
        }
        return;
      }
      if (e.code === "KeyJ") setShowJournal((s) => !s);
      else if (e.code === "KeyK") void keepFish();
      else if (e.code === "KeyT") engineRef.current?.toggleAquariumView();
      else if (e.code === "KeyF" || e.code === "KeyR") {
        const kind = e.code === "KeyF" ? "sell" : "release";
        const r = resultRef.current;
        let target: string | null | undefined;
        if (r) target = !r.kept && !tossing.current ? null : undefined; // holding a fresh catch
        else if (focusRef.current && !selling.current.has(focusRef.current)) target = focusRef.current;
        if (target !== undefined) {
          askRef.current = { kind, id: target };
          setAsk({ kind, id: target });
        }
      }
      else if (e.code === "KeyU") {
        setShowShop((open) => {
          if (!open && document.pointerLockElement) document.exitPointerLock();
          return !open;
        });
      } else if (e.code === "Escape") {
        setShowShop(false);
        setShowJournal(false);
      } else if (e.code === "KeyM") {
        setMuted((m) => {
          engineRef.current?.setMuted(!m);
          return !m;
        });
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [keepFish, confirmAsk, showToast]);

  const focusFish = focusId ? aquarium.find((f) => f.id === focusId) : undefined;
  const focusSpecies = focusFish ? SPECIES.find((sp) => sp.id === focusFish.speciesId) : undefined;
  const caughtSpecies = Object.keys(journal).length;
  const totalCaught = Object.values(journal).reduce((a, j) => a + j.count, 0);
  const hintColor = hint.tone === "alert" ? "#fde047" : hint.tone === "warn" ? "#fb923c" : "#ffffff";

  return (
    <main className="fixed inset-0 overflow-hidden bg-black text-white select-none" style={{ fontFamily: "var(--font-space-mono), monospace" }}>
      <div ref={mountRef} className="absolute inset-0" />

      {/* ---------- HUD ---------- */}
      {active && (
        <>
          <div
            ref={vignette}
            className="pointer-events-none absolute inset-0 opacity-0"
            style={{ background: "radial-gradient(ellipse at center, transparent 50%, rgba(230,30,30,0.7) 100%)", transition: "opacity 120ms" }}
          />
          <div className="pointer-events-none absolute top-1/2 left-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/80 bg-white/30" />

          <div className="pointer-events-none absolute top-4 left-4 text-xs leading-5 text-white/90" style={{ textShadow: "0 1px 3px #000" }}>
            <div>Species {caughtSpecies}/{SPECIES.length} · Fish caught {totalCaught} · ◎ {coins}</div>
            <div className="text-white/60">J journal · T turn to aquarium ({aquarium.length}/{capacity}) · U shop · M {muted ? "unmute" : "mute"} · Esc pause</div>
            <div className="text-white/60">
              {peers.length ? `V visit an angler (${peers.length} on the lake)` : "Lake: just you — a platform appears when someone joins"}
              {visiting ? " · H go home" : ""}
            </div>
          </div>

          {/* ---------- who is on the lake ---------- */}
          <div className="pointer-events-none absolute top-4 right-4 w-56 space-y-1.5" style={{ textShadow: "0 1px 3px #000" }}>
            <div className="text-right text-[10px] tracking-[0.2em] text-white/60 uppercase">On the lake · {peers.length + 1}</div>
            <Roster id={me.playerId} name={username ?? "…"} status={visiting ? `visiting ${visiting}` : "at their pier"} you />
            {peers.slice(0, 9).map((p, i) => {
              const host = p.at === p.site ? null : peers.find((q) => q.site === p.at)?.name ?? "you";
              return <Roster key={p.id} id={p.id} name={p.name} status={host ? `visiting ${host}` : "at their pier"} hotkey={i + 1} />;
            })}
          </div>

          {toast && (
            <div className="pointer-events-none absolute top-16 left-1/2 -translate-x-1/2 rounded bg-black/60 px-4 py-2 text-sm">
              {toast}
            </div>
          )}

          <div className="pointer-events-none absolute bottom-10 left-1/2 flex w-[min(420px,90vw)] -translate-x-1/2 flex-col items-center gap-3">
            <div
              className={hint.tone === "alert" ? "animate-pulse" : ""}
              style={{
                fontFamily: "var(--font-bangers), cursive",
                fontSize: hint.tone === "normal" ? 22 : 34,
                letterSpacing: 1,
                color: hintColor,
                textShadow: "0 2px 6px #000",
                minHeight: 40,
              }}
            >
              {hint.text}
            </div>

            <div ref={powerWrap} className="h-3 w-full overflow-hidden rounded-full border border-white/60 bg-black/50 opacity-0 transition-opacity">
              <div ref={powerFill} className="h-full w-0 bg-gradient-to-r from-sky-400 to-orange-400" />
            </div>

            <div ref={tensionWrap} className="w-full opacity-0 transition-opacity">
              <div className="mb-1 flex justify-between text-xs text-white/80" style={{ textShadow: "0 1px 3px #000" }}>
                <span>LINE TENSION</span>
                <span ref={distText}>0 m</span>
              </div>
              <div className="relative h-4 w-full overflow-hidden rounded-full border border-white/60 bg-black/50">
                <div ref={tensionFill} className="h-full w-0" />
                <div className="absolute top-0 right-0 h-full w-[20%] bg-red-500/25" />
              </div>
            </div>
          </div>
        </>
      )}

      {/* ---------- catch card ---------- */}
      {result && (
        <div className="pointer-events-none absolute top-1/2 right-6 w-[min(340px,85vw)] -translate-y-1/2 rounded-xl border border-white/20 bg-black/70 p-5 backdrop-blur">
          <div className="mb-1 flex items-center gap-2">
            <span
              className="rounded px-2 py-0.5 text-[10px] font-bold tracking-widest text-black uppercase"
              style={{ background: RARITY_COLOR[result.species.rarity] }}
            >
              {result.species.rarity}
            </span>
            {result.isNew && <span className="rounded bg-yellow-300 px-2 py-0.5 text-[10px] font-bold text-black">NEW!</span>}
            {result.isRecord && <span className="rounded bg-pink-400 px-2 py-0.5 text-[10px] font-bold text-black">RECORD</span>}
          </div>
          <h2 style={{ fontFamily: "var(--font-bangers), cursive", fontSize: 38, lineHeight: 1.05 }}>{result.species.name}</h2>
          <div className="mt-1 text-2xl text-sky-300">{formatWeight(result.kg)}</div>
          <p className="mt-3 text-xs leading-5 text-white/75">{result.species.desc}</p>
          <p className="mt-4 text-xs text-sky-300">
            {result.kept ? "✓ In your aquarium" : `K — keep in aquarium (${aquarium.length}/${capacity})`}
          </p>
          {!result.kept && (
            <p className="mt-1 text-xs text-yellow-300">
              F — sell{result.value !== undefined ? ` (◎ ${result.value})` : ""} · <span className="text-sky-200">R — release</span>
            </p>
          )}
          <p className="mt-2 text-[11px] tracking-widest text-white/50 uppercase">Choose one to keep fishing</p>
        </div>
      )}

      {/* ---------- journal ---------- */}
      {showJournal && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/70 p-4" onClick={() => setShowJournal(false)}>
          <div className="max-h-[90vh] w-full max-w-3xl overflow-auto rounded-xl border border-white/20 bg-[#0d1a22] p-6" onClick={(e) => e.stopPropagation()}>
            <div className="mb-4 flex items-end justify-between">
              <h2 style={{ fontFamily: "var(--font-bangers), cursive", fontSize: 36 }}>Fish Journal</h2>
              <span className="text-sm text-white/60">{caughtSpecies}/{SPECIES.length} species · press J to close</span>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {SPECIES.map((s) => {
                const j = journal[s.id];
                return (
                  <div key={s.id} className="rounded-lg border border-white/10 bg-white/5 p-3">
                    <div className="mb-2 h-1.5 rounded" style={{ background: j ? RARITY_COLOR[s.rarity] : "#334" }} />
                    <div className="text-sm font-bold">{j ? s.name : "???"}</div>
                    <div className="text-[11px]" style={{ color: RARITY_COLOR[s.rarity] }}>{j ? s.rarity : "Undiscovered"}</div>
                    {j && (
                      <div className="mt-1 text-[11px] text-white/70">
                        Caught ×{j.count}
                        <br />
                        Best {formatWeight(j.best)}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            <div className="mt-5 flex justify-end">
              <button className="rounded bg-white/10 px-3 py-1 text-xs hover:bg-white/20" onClick={() => setShowJournal(false)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ---------- aquarium fish under the crosshair ---------- */}
      {focusFish && focusSpecies && (
        <div className="pointer-events-none absolute top-1/2 left-1/2 mt-10 -translate-x-1/2 rounded-lg border border-white/20 bg-black/70 px-4 py-3 text-center backdrop-blur">
          <div className="flex items-center justify-center gap-2">
            <span className="font-bold">{focusSpecies.name}</span>
            <span className="rounded px-1.5 py-0.5 text-[10px] font-bold text-black uppercase" style={{ background: RARITY_COLOR[focusSpecies.rarity] }}>
              {focusSpecies.rarity}
            </span>
          </div>
          <div className="text-xs text-white/70">
            {formatWeight(focusFish.kg)} · worth <span className="text-yellow-300">◎ {focusFish.value}</span>
          </div>
          <div className="mt-1 text-[11px] text-sky-300">F sell · R release (both ask first)</div>
        </div>
      )}

      {visiting && (
        <div className="pointer-events-none absolute top-24 left-1/2 -translate-x-1/2 rounded bg-black/60 px-4 py-2 text-xs text-sky-200">
          Visiting {visiting}&apos;s spot · <b>H</b> to go home
        </div>
      )}

      {showVisit && (
        <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-black/40">
          <div className="w-72 rounded-xl border border-sky-300/40 bg-black/85 px-5 py-4 backdrop-blur">
            <div className="text-center text-[11px] tracking-widest text-sky-300/80 uppercase">Anglers on the lake</div>
            <ul className="mt-2 space-y-1 text-sm">
              {peers.slice(0, 9).map((p, i) => (
                <li key={p.id} className="flex items-center justify-between rounded bg-white/5 px-3 py-1.5">
                  <span className="flex items-center gap-2">
                    <span className="inline-block h-3 w-3 rounded-full" style={{ background: peerColorCss(p.id) }} />
                    {p.name}
                  </span>
                  <span className="rounded border border-white/30 px-1.5 text-xs">{i + 1}</span>
                </li>
              ))}
            </ul>
            <div className="mt-3 text-center text-[11px] text-white/60">Press a number to walk to their spot · V / Esc to close</div>
          </div>
        </div>
      )}

      <div
        className="pointer-events-none absolute inset-0 z-30 bg-black"
        style={{ opacity: flash ? 1 : 0, transition: flash ? "none" : "opacity 700ms ease-out" }}
      />

      {/* ---------- sell / release confirmation ---------- */}
      {ask && (() => {
        const fish = ask.id ? aquarium.find((f) => f.id === ask.id) : undefined;
        const sp = ask.id ? SPECIES.find((x) => x.id === fish?.speciesId) : result?.species;
        const kg = ask.id ? fish?.kg : result?.kg;
        const value = ask.id ? fish?.value : result?.value;
        if (!sp || kg === undefined) return null;
        const sell = ask.kind === "sell";
        return (
          <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-black/40">
            <div className="w-72 rounded-xl border border-yellow-300/40 bg-black/85 px-5 py-4 text-center backdrop-blur">
              <div className="text-[11px] tracking-widest text-yellow-300/80 uppercase">{sell ? "Sell this fish?" : "Release this fish?"}</div>
              <div className="mt-1 text-lg font-bold">{sp.name}</div>
              <div className="text-xs text-white/70">{formatWeight(kg)} · <span style={{ color: RARITY_COLOR[sp.rarity] }}>{sp.rarity}</span></div>
              {sell ? (
                <div className="my-2 text-2xl font-bold text-yellow-300">+ ◎ {value ?? "…"}</div>
              ) : (
                <div className="my-2 text-sm text-sky-200">It swims away — no coins.</div>
              )}
              <div className="text-[11px] text-white/60">
                {ask.id ? "It will be gone from your aquarium for good." : "You won't be able to keep it afterwards."}
              </div>
              <div className="mt-3 flex justify-center gap-3 text-xs">
                <span className="rounded bg-yellow-400 px-3 py-1.5 font-bold text-black">Y — {sell ? "sell" : "release"}</span>
                <span className="rounded border border-white/30 px-3 py-1.5">N — cancel</span>
              </div>
            </div>
          </div>
        );
      })()}

      {coinPop && (
        <div key={coinPop.key} className="pointer-events-none absolute top-14 left-4 animate-bounce text-xl font-bold text-yellow-300" style={{ textShadow: "0 2px 6px #000" }}>
          +{coinPop.n} ◎
        </div>
      )}

      {showShop && (
        <Shop catalog={catalog} tiers={tiers} coins={coins} signedIn onBuy={buyUpgrade} onClose={() => setShowShop(false)} />
      )}

      {/* ---------- start / pause menu ---------- */}
      {!active && !showJournal && !showShop && (
        <div className="absolute inset-0 z-10 flex items-center justify-center bg-black/45 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-white/20 bg-[#0d1a22]/90 p-8 text-center backdrop-blur">
            <h1 style={{ fontFamily: "var(--font-bangers), cursive", fontSize: 64, letterSpacing: 2, lineHeight: 1 }}>Still Waters</h1>
            <p className="mt-2 text-sm text-white/70">First-person freshwater fishing. Koi, bass, trout… and the occasional boot.</p>

            <ul className="mx-auto mt-6 max-w-sm space-y-2 text-left text-xs leading-5 text-white/80">
              <li><b className="text-sky-300">Mouse</b> — look around (arrow keys also work) · <b className="text-sky-300">W A S D</b> walk along the dock (<b className="text-sky-300">Shift</b> to hurry)</li>
              <li><b className="text-sky-300">Hold click or Space</b> — charge cast, release to throw</li>
              <li><b className="text-sky-300">Hold click</b> after casting to <b className="text-sky-300">drag the bait</b> — fish chase a moving lure, but pull while one is nibbling and it bolts. <b className="text-sky-300">Q</b> / right-click lifts the line.</li>
              <li><b className="text-sky-300">Wait</b> — fish will nibble the bait. When it goes under, <b className="text-yellow-300">click fast</b> to hook it!</li>
              <li><b className="text-sky-300">Hold click</b> to reel. When the fish pulls, <b className="text-orange-300">let go</b> or the line snaps.</li>
              <li>a catch stays on screen until you choose: <b className="text-sky-300">K</b> keep · <b className="text-sky-300">F</b> sell · <b className="text-sky-300">R</b> release (clicking does nothing; sell and release ask <b className="text-sky-300">Y</b>/<b className="text-sky-300">N</b> first). Same keys sell / release the aquarium fish you look at · <b className="text-sky-300">T</b> turn to your aquarium (walk up to it to see the fish close) · <b className="text-sky-300">U</b> shop · <b className="text-sky-300">J</b> journal · <b className="text-sky-300">M</b> mute · <b className="text-sky-300">Esc</b> pause</li>
            </ul>

            <div className="mx-auto mt-6 max-w-sm rounded-lg border border-sky-300/30 bg-sky-400/10 p-3 text-left text-xs">
              {username && !editingName ? (
                <div className="flex items-center justify-between gap-3">
                  <span className="flex items-center gap-2 truncate text-white/80">
                    <span className="inline-block h-3 w-3 shrink-0 rounded-full" style={{ background: peerColorCss(me.playerId) }} />
                    Playing as <b className="text-sky-200">{username}</b>
                  </span>
                  <button className="shrink-0 text-white/60 underline hover:text-white" onClick={() => setEditingName(true)}>
                    Change
                  </button>
                </div>
              ) : (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void saveName();
                  }}
                >
                  <label className="mb-1 block text-[11px] tracking-widest text-sky-200 uppercase">
                    {username ? "New username" : "Pick a username"}
                  </label>
                  <div className="flex gap-2">
                    <input
                      value={nameInput}
                      onChange={(e) => setNameInput(e.target.value.replace(/[^A-Za-z0-9_]/g, "").slice(0, 16))}
                      placeholder="e.g. RiverRed"
                      maxLength={16}
                      autoFocus
                      className="min-w-0 flex-1 rounded border border-white/20 bg-black/40 px-2 py-1.5 text-sm text-white outline-none focus:border-sky-300"
                    />
                    <button
                      type="submit"
                      disabled={nameBusy || nameInput.length < 3}
                      className="rounded bg-sky-400 px-3 py-1.5 font-bold text-black disabled:opacity-40"
                    >
                      {nameBusy ? "…" : "Save"}
                    </button>
                  </div>
                  <p className="mt-1 text-[11px] text-white/50">3–16 letters, numbers or _. Other anglers see this on the lake.</p>
                  {nameErr && <p className="mt-1 text-[11px] text-red-300">{nameErr}</p>}
                </form>
              )}
            </div>

            <div className="mx-auto mt-3 flex max-w-sm items-center justify-between gap-3 rounded-lg border border-white/10 bg-white/5 p-3 text-left text-xs">
              <span className="truncate text-white/80">
                Signed in as <b className="text-sky-300">{me.email ?? "your account"}</b>
              </span>
              <button className="shrink-0 text-white/60 underline hover:text-white" onClick={onSignOut}>
                Sign out
              </button>
            </div>

            <div className="mt-7 flex flex-col items-center gap-3">
              <button
                className="rounded-full bg-sky-400 px-10 py-3 text-lg font-bold text-black transition hover:bg-sky-300 disabled:cursor-not-allowed disabled:opacity-40"
                style={{ fontFamily: "var(--font-bangers), cursive", letterSpacing: 2 }}
                disabled={!username || editingName}
                onClick={() => engineRef.current?.requestLock()}
              >
                {started ? "RESUME" : "CAST OFF"}
              </button>
              <button className="text-xs text-white/60 underline hover:text-white" onClick={openShop}>
                Tackle shop (◎ {coins})
              </button>
              <button className="text-xs text-white/60 underline hover:text-white" onClick={() => setShowJournal(true)}>
                Open fish journal ({caughtSpecies}/{SPECIES.length})
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}

/** One row of the on-screen roster: coloured initial badge, name, what they're up to. */
function Roster({ id, name, status, you, hotkey }: { id: string; name: string; status: string; you?: boolean; hotkey?: number }) {
  return (
    <div
      className={`flex items-center gap-2 rounded-full py-1 pr-3 pl-1 backdrop-blur ${you ? "bg-sky-500/25 ring-1 ring-sky-300/50" : "bg-black/45 ring-1 ring-white/15"}`}
    >
      <span
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white ring-2 ring-white/70"
        style={{ background: peerColorCss(id) }}
      >
        {name.slice(0, 1).toUpperCase()}
      </span>
      <span className="min-w-0 flex-1 leading-tight">
        <span className="block truncate text-xs font-bold text-white">
          {name}
          {you && <span className="ml-1 font-normal text-sky-200">(you)</span>}
        </span>
        <span className="block truncate text-[10px] text-white/60">{status}</span>
      </span>
      {hotkey !== undefined && <span className="rounded border border-white/30 px-1 text-[10px] text-white/70">V·{hotkey}</span>}
    </div>
  );
}
