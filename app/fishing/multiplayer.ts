import { createClient } from "../lib/supabase/browser";
import { SITE_COUNT } from "./world";

/** Where someone is standing, in the local coordinates of a pier (their own, or the one they're visiting). */
export interface Pose {
  /** the site whose pier they're standing on */
  at: number;
  /** local pier coordinates */
  ox: number;
  oz: number;
  /** facing, relative to that pier's frame */
  yaw: number;
}

/** A fish in someone's aquarium, enough to draw it in their tank. */
export interface TankFishInfo {
  speciesId: string;
  kg: number;
}

export interface Peer extends Pose {
  id: string;
  name: string;
  /** their own pier on the lake shore */
  site: number;
  tank: TankFishInfo[];
}

interface PresenceMeta {
  id: string;
  name: string;
  joined: number;
  tank: TankFishInfo[];
}

const cleanTank = (v: unknown): TankFishInfo[] =>
  Array.isArray(v)
    ? v
        .slice(0, 16)
        .filter((f): f is TankFishInfo => !!f && typeof f.speciesId === "string" && f.speciesId.length < 32 && Number.isFinite(f.kg))
        .map((f) => ({ speciesId: f.speciesId, kg: Math.min(1000, Math.max(0, f.kg)) }))
    : [];

export interface LakeHandlers {
  /** the other players currently on the lake + which site is mine */
  onPeers(peers: Peer[], mySite: number): void;
  onStatus?(status: "connected" | "unavailable"): void;
}

const hash = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
};

const num = (v: unknown, lo: number, hi: number, fallback = 0) =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;

/**
 * Shared lake over Supabase Realtime (WebSockets): presence says who is on the lake, broadcast carries
 * where they stand. Nothing here is trusted for anything but looks — it only moves little avatars around.
 */
export function joinLake(me: { id: string; name: string; tank: TankFishInfo[] }, handlers: LakeHandlers) {
  const sb = createClient();
  const channel = sb.channel("lake:main", { config: { presence: { key: me.id }, broadcast: { self: false } } });
  const poses = new Map<string, Pose>();
  let members: PresenceMeta[] = [];
  let mySite = 0;
  let mine: Pose = { at: 0, ox: 0, oz: 0, yaw: 0 };
  let lastSent = 0;
  let subscribed = false;
  let stopped = false;
  let myTank = me.tank;
  let joinedAt = 0;

  const emit = () => {
    // earliest joiners keep their preferred spot; later ones probe to the next free one
    const order = [...members].sort((a, b) => a.joined - b.joined || (a.id < b.id ? -1 : 1));
    const taken = new Set<number>();
    const sites = new Map<string, number>();
    for (const m of order) {
      let s = hash(m.id) % SITE_COUNT;
      for (let i = 0; i < SITE_COUNT && taken.has(s); i++) s = (s + 1) % SITE_COUNT;
      taken.add(s);
      sites.set(m.id, s);
    }
    mySite = sites.get(me.id) ?? 0;
    const peers: Peer[] = order
      .filter((m) => m.id !== me.id && sites.has(m.id))
      .slice(0, SITE_COUNT - 1)
      .map((m) => {
        const site = sites.get(m.id)!;
        const p = poses.get(m.id);
        return { id: m.id, name: m.name, site, tank: m.tank, at: p?.at ?? site, ox: p?.ox ?? 0, oz: p?.oz ?? -3, yaw: p?.yaw ?? 0 };
      });
    handlers.onPeers(peers, mySite);
  };

  const send = () => {
    if (!subscribed) return;
    lastSent = Date.now();
    void channel.send({ type: "broadcast", event: "pose", payload: { id: me.id, ...mine } });
  };

  channel
    .on("presence", { event: "sync" }, () => {
      const state = channel.presenceState<PresenceMeta>();
      members = Object.values(state)
        .map((metas) => metas[0])
        .filter((m) => !!m && typeof m.id === "string" && typeof m.joined === "number")
        .map((m) => ({ id: m.id, name: String(m.name).slice(0, 24), joined: m.joined, tank: cleanTank(m.tank) }));
      for (const id of [...poses.keys()]) if (!members.some((m) => m.id === id)) poses.delete(id);
      emit();
      send(); // let newcomers see where I stand right away
    })
    .on("broadcast", { event: "pose" }, ({ payload }) => {
      const p = payload as { id?: unknown; at?: unknown; ox?: unknown; oz?: unknown; yaw?: unknown } | null;
      if (!p || typeof p.id !== "string" || p.id === me.id) return;
      poses.set(p.id, {
        at: Math.round(num(p.at, 0, SITE_COUNT - 1)),
        ox: num(p.ox, -3, 3),
        oz: num(p.oz, -9, 4),
        yaw: num(p.yaw, -10, 10),
      });
      emit();
    })
    .subscribe(async (status) => {
      if (stopped) return;
      if (status === "SUBSCRIBED") {
        subscribed = true;
        joinedAt = Date.now();
        await channel.track({ id: me.id, name: me.name, joined: joinedAt, tank: myTank } satisfies PresenceMeta);
        handlers.onStatus?.("connected");
      } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
        handlers.onStatus?.("unavailable");
      }
    });

  return {
    /** report where I'm standing (cheap to call often; sends a few times a second at most) */
    setPose(p: Pose) {
      const moved = Math.abs(p.ox - mine.ox) + Math.abs(p.oz - mine.oz) + Math.abs(p.yaw - mine.yaw) > 0.02 || p.at !== mine.at;
      mine = p;
      if ((moved && Date.now() - lastSent > 200) || Date.now() - lastSent > 3000) send();
    },
    /** update the fish shown in my aquarium on other players' screens */
    setTank(items: TankFishInfo[]) {
      myTank = cleanTank(items);
      if (subscribed) void channel.track({ id: me.id, name: me.name, joined: joinedAt, tank: myTank } satisfies PresenceMeta);
    },
    leave() {
      stopped = true;
      subscribed = false;
      void channel.untrack();
      void sb.removeChannel(channel);
    },
  };
}
