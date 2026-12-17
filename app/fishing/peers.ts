import * as THREE from "three";
import { DECK_Y, HOME_SITE, SITES, siteToWorld } from "./world";
import { SPECIES } from "./species";
import { buildFish, disposeObject } from "./fishModel";
import type { Peer, TankFishInfo } from "./multiplayer";

const palette = [0xb5473a, 0x3a7ab5, 0x5a9a4a, 0xc98a2e, 0x7a4ab5, 0x2f9a8e, 0xb54a86, 0x6a6e78];
const hashStr = (s: string) => {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
};
/** one colour per player, used for their jacket, name tag and roster row */
export const peerColor = (id: string) => palette[hashStr(id) % palette.length];
export const peerColorCss = (id: string) => `#${peerColor(id).toString(16).padStart(6, "0")}`;

const siteOf = (at: number, mySite: number) => (at === mySite ? HOME_SITE : SITES[at] ?? SITES[0]);

/** World position of someone standing at local pier coordinates (lx, lz) on site `at`. */
export function poseToWorld(at: number, mySite: number, lx: number, lz: number) {
  return siteToWorld(siteOf(at, mySite), lx, lz);
}

/** A "PEAK"-style name tag: a rounded pill with the player's colour dot. Constant size on screen. */
function nameTag(text: string, color: string) {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 128;
  const x = c.getContext("2d")!;
  x.font = "bold 52px Arial, sans-serif";
  const w = Math.min(496, x.measureText(text).width + 130);
  const left = (512 - w) / 2;
  x.fillStyle = "rgba(10,16,24,0.82)";
  x.beginPath();
  x.roundRect(left, 24, w, 80, 40);
  x.fill();
  x.strokeStyle = "rgba(255,255,255,0.25)";
  x.lineWidth = 3;
  x.stroke();
  x.fillStyle = color;
  x.beginPath();
  x.arc(left + 40, 64, 18, 0, Math.PI * 2);
  x.fill();
  x.fillStyle = "#fff";
  x.textAlign = "left";
  x.textBaseline = "middle";
  x.fillText(text, left + 72, 66, w - 96);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, sizeAttenuation: false }));
  sp.scale.set(0.3, 0.075, 1);
  return sp;
}

const wood = [0x8a6034, 0x7a5430, 0x946838].map((c) => new THREE.MeshLambertMaterial({ color: c }));
const postMat = new THREE.MeshLambertMaterial({ color: 0x4e3720 });
const steel = new THREE.MeshLambertMaterial({ color: 0x20262e });
const gravel = new THREE.MeshLambertMaterial({ color: 0x2a313c });
const backMat = new THREE.MeshLambertMaterial({ color: 0x103246 });
const glassMat = new THREE.MeshBasicMaterial({ color: 0x4fb4c8, transparent: true, opacity: 0.22, depthWrite: false });
const shared = [...wood, postMat, steel, gravel, backMat, glassMat];
const plankGeo = new THREE.BoxGeometry(2.7, 0.12, 0.5);
const postGeo = new THREE.CylinderGeometry(0.12, 0.12, 4, 8);
const capGeo = new THREE.CylinderGeometry(0.13, 0.13, 0.7, 8);
[plankGeo, postGeo, capGeo].forEach((g) => (g.userData.shared = true));

interface SwimFish {
  rig: ReturnType<typeof buildFish>;
  ax: number;
  az: number;
  ay: number;
  sx: number;
  sz: number;
  sy: number;
  p1: number;
  p2: number;
  p3: number;
}

function plaque(text: string) {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 64;
  const x = c.getContext("2d")!;
  x.fillStyle = "#1b222c";
  x.fillRect(0, 0, 512, 64);
  x.strokeStyle = "#c9a24a";
  x.lineWidth = 4;
  x.strokeRect(4, 4, 504, 56);
  x.fillStyle = "#e8d9a0";
  x.font = "bold 34px Arial, sans-serif";
  x.textAlign = "center";
  x.textBaseline = "middle";
  x.fillText(text.toUpperCase(), 256, 34, 480);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(3.1, 0.39), new THREE.MeshBasicMaterial({ map: tex }));
  return m;
}

/** The same layout as the local player's home: a pier into the lake, an aquarium on the land behind it. */
function buildPlace(name: string, tank: TankFishInfo[]) {
  const g = new THREE.Group();
  // pier (local z: land end +0.6 ... water end -6.8)
  for (let i = 0; i < 14; i++) {
    const plank = new THREE.Mesh(plankGeo, wood[i % 3]);
    plank.position.set(0, DECK_Y - 0.06, 0.6 - i * 0.56);
    g.add(plank);
  }
  for (const x of [-1.25, 1.25]) {
    for (const z of [-6.8, -3.4, 0.2]) {
      const post = new THREE.Mesh(postGeo, postMat);
      post.position.set(x, DECK_Y - 1.6, z);
      g.add(post);
    }
    const cap = new THREE.Mesh(capGeo, postMat);
    cap.position.set(x, DECK_Y + 0.35, -6.8);
    g.add(cap);
  }
  // aquarium on the land behind (front glass faces the water)
  const box = (w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    g.add(m);
    return m;
  };
  const TZ = 2.2;
  box(5.3, 0.4, 2.1, steel, 0, 0.5, TZ);
  box(5.0, 0.14, 1.9, gravel, 0, 0.77, TZ);
  box(5.0, 2.3, 0.05, backMat, 0, 1.85, TZ + 0.95);
  const glass = box(5.0, 2.3, 1.9, glassMat, 0, 1.85, TZ);
  glass.renderOrder = 4;
  box(5.3, 0.12, 2.1, steel, 0, 3.06, TZ);
  for (const sx of [-2.5, 2.5]) for (const sz of [-1, 1]) box(0.12, 2.4, 0.12, steel, sx, 1.85, TZ + sz * 0.95);
  const pl = plaque(`${name}'s aquarium · ${tank.length}`);
  pl.position.set(0, 0.5, TZ - 1.06);
  pl.rotation.y = Math.PI;
  g.add(pl);

  // fish swimming in it
  const inner = new THREE.Group();
  inner.position.set(0, 0.7, TZ);
  g.add(inner);
  const fish: SwimFish[] = tank.slice(0, 16).map((t) => {
    const sp = SPECIES.find((s) => s.id === t.speciesId) ?? SPECIES[0];
    const u = Math.min(1, Math.max(0, (t.kg - sp.kg[0]) / Math.max(1e-6, sp.kg[1] - sp.kg[0])));
    const rig = buildFish(sp, 0.85 + 0.35 * u);
    rig.group.scale.setScalar(Math.min(0.62, 1.7 / rig.length));
    rig.group.rotation.order = "YZX";
    rig.group.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) o.renderOrder = 6;
    });
    inner.add(rig.group);
    const r = () => Math.random();
    return {
      rig, ax: 1.2 + r() * 0.8, az: 0.3 + r() * 0.3, ay: 0.3 + r() * 0.35,
      sx: 0.15 + r() * 0.15, sz: 0.3 + r() * 0.3, sy: 0.3 + r() * 0.3, p1: r() * 6, p2: r() * 6, p3: r() * 6,
    };
  });
  return { group: g, fish };
}

const disposePlace = (root: THREE.Object3D) => {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh) {
      if (!m.geometry.userData.shared) m.geometry.dispose();
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      for (const mm of mats) {
        if (shared.includes(mm as THREE.MeshLambertMaterial)) continue;
        (mm as THREE.MeshBasicMaterial).map?.dispose();
        mm.dispose();
      }
    }
  });
};

function buildAvatar(id: string, name: string) {
  const g = new THREE.Group();
  const jacket = new THREE.MeshLambertMaterial({ color: peerColor(id) });
  const skin = new THREE.MeshLambertMaterial({ color: 0xe0b090 });
  const dark = new THREE.MeshLambertMaterial({ color: 0x2c3340 });
  for (const sx of [-0.1, 0.1]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.78, 0.2), dark);
    leg.position.set(sx, 0.39, 0);
    g.add(leg);
  }
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.64, 0.28), jacket);
  body.position.y = 1.1;
  g.add(body);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.17, 14, 10), skin);
  head.position.y = 1.65;
  g.add(head);
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.185, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), jacket);
  cap.position.y = 1.68;
  g.add(cap);
  const brim = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.02, 0.18), jacket);
  brim.position.set(0, 1.69, -0.2);
  g.add(brim);
  for (const sx of [-0.27, 0.27]) {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.11, 0.5), jacket);
    arm.position.set(sx, 1.2, -0.26);
    arm.rotation.x = 0.35;
    g.add(arm);
  }
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.022, 2.4, 6).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0x1c1c22 }));
  rod.position.set(0.22, 1.22, -1.0);
  rod.rotation.x = 0.55;
  g.add(rod);
  const tag = nameTag(name, peerColorCss(id));
  tag.position.y = 2.25;
  tag.name = "tag";
  g.add(tag);
  return g;
}

const disposeAvatar = (root: THREE.Object3D) => {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh) {
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    } else if ((o as THREE.Sprite).isSprite) {
      const sp = o as THREE.Sprite;
      sp.material.map?.dispose();
      sp.material.dispose();
    }
  });
};

interface Place {
  group: THREE.Group;
  fish: SwimFish[];
  key: string;
  born: number;
  alive: boolean;
  scale: number;
}
interface Av {
  group: THREE.Group;
  peer: Peer;
  pos: THREE.Vector3;
  yaw: number;
  fresh: boolean;
  name: string;
}

/** Other players on the lake: a copy of the home pier + aquarium on the shore for each, with them standing on it. */
export function createPeers(scene: THREE.Scene, hooks: { onAppear(x: number, z: number): void }) {
  const places = new Map<number, Place>();
  const avs = new Map<string, Av>();
  let mySite = -1;
  let peers: Peer[] = [];
  let lastNow = 0;

  const grow = (u: number) => 1 + 2.2 * Math.pow(u - 1, 3) + 1.2 * Math.pow(u - 1, 2); // out-back

  function removePlace(site: number) {
    const pl = places.get(site);
    if (!pl) return;
    scene.remove(pl.group);
    for (const f of pl.fish) disposeObject(f.rig.group);
    disposePlace(pl.group);
    places.delete(site);
  }

  return {
    set(next: Peer[], my: number) {
      mySite = my;
      peers = next;
      const wanted = new Set(next.map((p) => p.site));
      for (const p of next) {
        const s = SITES[p.site];
        if (!s) continue;
        const key = `${p.name}|${p.tank.map((t) => `${t.speciesId}:${t.kg.toFixed(2)}`).join(",")}`;
        const existing = places.get(p.site);
        if (existing && existing.alive && existing.key === key) continue;
        const keepGrowth = existing && existing.alive ? existing.scale : 0;
        if (existing) removePlace(p.site);
        const built = buildPlace(p.name, p.tank);
        built.group.position.set(s.x, 0, s.z);
        built.group.rotation.y = s.phi;
        built.group.scale.setScalar(Math.max(0.001, keepGrowth));
        scene.add(built.group);
        places.set(p.site, { group: built.group, fish: built.fish, key, born: performance.now() - keepGrowth * 1800, alive: true, scale: keepGrowth });
        if (!keepGrowth) {
          const end = siteToWorld(s, 0, -6.8);
          hooks.onAppear(end.x, end.z);
        }
      }
      for (const [site, pl] of places) if (!wanted.has(site)) pl.alive = false;
      for (const [id, a] of avs) {
        if (!next.some((p) => p.id === id)) {
          scene.remove(a.group);
          disposeAvatar(a.group);
          avs.delete(id);
        }
      }
      for (const p of next) {
        let a = avs.get(p.id);
        if (a && a.name !== p.name) {
          scene.remove(a.group);
          disposeAvatar(a.group);
          avs.delete(p.id);
          a = undefined;
        }
        if (!a) {
          const group = buildAvatar(p.id, p.name);
          scene.add(group);
          a = { group, peer: p, pos: new THREE.Vector3(), yaw: p.yaw, fresh: true, name: p.name };
          avs.set(p.id, a);
        }
        a.peer = p;
      }
    },
    update(_dt: number, camPos: THREE.Vector3) {
      const now = performance.now();
      if (!lastNow) lastNow = now;
      const wall = Math.min(0.5, (now - lastNow) / 1000);
      const t = now / 1000;
      for (const [site, pl] of [...places]) {
        // wall-clock growth so it looks the same on slow machines
        const u = THREE.MathUtils.clamp((now - pl.born) / 1800, 0, 1);
        pl.scale = pl.alive ? grow(u) : Math.max(0, pl.scale - wall / 0.8);
        pl.group.scale.setScalar(Math.max(0.001, pl.scale));
        if (!pl.alive && pl.scale <= 0.01) {
          removePlace(site);
          continue;
        }
        for (const f of pl.fish) {
          const x = f.ax * Math.sin(t * f.sx + f.p1);
          const z = f.az * Math.sin(t * f.sz + f.p3);
          const vx = f.ax * f.sx * Math.cos(t * f.sx + f.p1);
          const vz = f.az * f.sz * Math.cos(t * f.sz + f.p3);
          f.rig.group.position.set(x, 0.9 + f.ay * Math.sin(t * f.sy + f.p2), z);
          f.rig.group.rotation.y = -Math.atan2(vz, vx);
          f.rig.tail.rotation.y = Math.sin(t * 6 + f.p1) * 0.5;
        }
      }
      for (const a of avs.values()) {
        const w = poseToWorld(a.peer.at, mySite, a.peer.ox, a.peer.oz);
        const site = siteOf(a.peer.at, mySite);
        if (a.fresh) {
          a.pos.set(w.x, DECK_Y, w.z);
          a.yaw = a.peer.yaw + site.phi;
          a.fresh = false;
        }
        const k = 1 - Math.exp(-dt6(wall));
        a.pos.x += (w.x - a.pos.x) * k;
        a.pos.z += (w.z - a.pos.z) * k;
        a.pos.y = DECK_Y;
        const target = a.peer.yaw + site.phi;
        const d = Math.atan2(Math.sin(target - a.yaw), Math.cos(target - a.yaw));
        a.yaw += d * k;
        a.group.position.copy(a.pos);
        a.group.rotation.y = a.yaw;
        const tag = a.group.getObjectByName("tag");
        if (tag) tag.visible = Math.hypot(camPos.x - a.pos.x, camPos.z - a.pos.z) > 2.5;
      }
      lastNow = now;
    },
    peers: () => peers,
    mySite: () => mySite,
    dispose() {
      for (const site of [...places.keys()]) removePlace(site);
      for (const a of avs.values()) {
        scene.remove(a.group);
        disposeAvatar(a.group);
      }
      avs.clear();
    },
  };
}

const dt6 = (wall: number) => wall * 6;
