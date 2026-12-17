import * as THREE from "three";
import { DECK_Y, SITES } from "./world";
import type { Peer } from "./multiplayer";

/** Centre of the local player's own pier (their "site" while they stand on it). */
export const PIER = { x: 0, z: 5 };

/** World position of someone standing at `ox, oz` on site `at`, as seen by a client whose own site is `mySite`. */
export function poseToWorld(at: number, mySite: number, ox: number, oz: number): { x: number; z: number } {
  if (at === mySite) return { x: PIER.x + ox * 0.5, z: PIER.z + oz * 2 };
  const s = SITES[at] ?? SITES[0];
  return { x: s.x + ox, z: s.z + oz };
}

const palette = [0xb5473a, 0x3a7ab5, 0x5a9a4a, 0xc98a2e, 0x7a4ab5, 0x2f9a8e, 0xb54a86, 0x6a6e78];
const hashStr = (s: string) => {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
};

function labelSprite(text: string, scale: number, accent = "#ffd98a") {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 128;
  const x = c.getContext("2d")!;
  x.fillStyle = "rgba(10,18,26,0.72)";
  x.beginPath();
  x.roundRect(8, 20, 496, 88, 30);
  x.fill();
  x.strokeStyle = accent;
  x.lineWidth = 4;
  x.stroke();
  x.fillStyle = "#fff";
  x.font = "bold 46px Arial, sans-serif";
  x.textAlign = "center";
  x.textBaseline = "middle";
  x.fillText(text, 256, 66);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  sp.scale.set(scale, scale / 4, 1);
  return sp;
}

const wood = [0x8a6034, 0x7a5430, 0x946838].map((c) => new THREE.MeshLambertMaterial({ color: c }));
const postMat = new THREE.MeshLambertMaterial({ color: 0x4e3720 });
const lampMat = new THREE.MeshBasicMaterial({ color: 0xffd28a });
const plankGeo = new THREE.BoxGeometry(5, 0.1, 0.42);
const postGeo = new THREE.CylinderGeometry(0.11, 0.11, 4.4, 8);
const lampGeo = new THREE.SphereGeometry(0.14, 10, 8);
[plankGeo, postGeo, lampGeo].forEach((g) => (g.userData.shared = true));

function buildPlatform(name: string) {
  const g = new THREE.Group();
  for (let i = 0; i < 8; i++) {
    const p = new THREE.Mesh(plankGeo, wood[i % 3]);
    p.position.set(0, -0.05, -1.6 + i * 0.46);
    g.add(p);
  }
  for (const z of [-1.2, 1.2]) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(5, 0.16, 0.2), postMat);
    b.position.set(0, -0.18, z);
    g.add(b);
  }
  for (const sx of [-2.35, 2.35]) {
    for (const sz of [-1.7, 1.7]) {
      const post = new THREE.Mesh(postGeo, postMat);
      post.position.set(sx, -1.5, sz);
      g.add(post);
    }
  }
  const lamp = new THREE.Mesh(lampGeo, lampMat);
  lamp.position.set(2.35, 0.95, -1.7);
  g.add(lamp);
  const sign = labelSprite(`${name}'s spot`, 4.2);
  sign.position.set(0, 3.1, 0);
  sign.name = "sign";
  g.add(sign);
  return g;
}

function buildAvatar(id: string, name: string) {
  const g = new THREE.Group();
  const jacket = new THREE.MeshLambertMaterial({ color: palette[hashStr(id) % palette.length] });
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
  // rod held out over the water
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.022, 2.4, 6).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0x1c1c22 }));
  rod.position.set(0.22, 1.22, -1.0);
  rod.rotation.x = 0.55;
  g.add(rod);
  const label = labelSprite(name, 1.8, "#9bd8ff");
  label.position.y = 2.2;
  label.name = "label";
  g.add(label);
  return g;
}

const dispose = (root: THREE.Object3D) =>
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh) {
      if (!m.geometry.userData.shared) m.geometry.dispose();
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      for (const mm of mats) if (!wood.includes(mm as THREE.MeshLambertMaterial) && mm !== postMat && mm !== lampMat) mm.dispose();
    } else if ((o as THREE.Sprite).isSprite) {
      const sp = o as THREE.Sprite;
      sp.material.map?.dispose();
      sp.material.dispose();
    }
  });

interface Plat {
  group: THREE.Group;
  rise: number; // 0 = under water, 1 = up
  alive: boolean;
}
interface Av {
  group: THREE.Group;
  peer: Peer;
  pos: THREE.Vector3;
  yaw: number;
  fresh: boolean;
}

/** Other players on the lake: a platform rises for each one, with a little angler standing on it. */
export function createPeers(scene: THREE.Scene, hooks: { onAppear(x: number, z: number): void }) {
  const plats = new Map<number, Plat>();
  const avs = new Map<string, Av>();
  let mySite = -1;
  let peers: Peer[] = [];
  let lastNow = 0;

  const ease = (u: number) => 1 + 2.2 * Math.pow(u - 1, 3) + 1.2 * Math.pow(u - 1, 2); // out-back

  return {
    set(next: Peer[], my: number) {
      mySite = my;
      peers = next;
      const wanted = new Set(next.map((p) => p.site));
      // platforms: one per peer's home site
      for (const p of next) {
        if (plats.has(p.site) && plats.get(p.site)!.alive) continue;
        const s = SITES[p.site];
        if (!s) continue;
        const group = buildPlatform(p.name);
        group.position.set(s.x, DECK_Y - 2.6, s.z);
        scene.add(group);
        plats.set(p.site, { group, rise: 0, alive: true });
        hooks.onAppear(s.x, s.z);
      }
      for (const [site, pl] of plats) if (!wanted.has(site)) pl.alive = false;
      // avatars
      for (const [id, a] of avs) {
        if (!next.some((p) => p.id === id)) {
          scene.remove(a.group);
          dispose(a.group);
          avs.delete(id);
        }
      }
      for (const p of next) {
        let a = avs.get(p.id);
        if (!a) {
          const group = buildAvatar(p.id, p.name);
          scene.add(group);
          a = { group, peer: p, pos: new THREE.Vector3(), yaw: p.yaw, fresh: true };
          avs.set(p.id, a);
        }
        a.peer = p;
      }
    },
    update(dt: number, camPos: THREE.Vector3) {
      const now = performance.now();
      if (!lastNow) lastNow = now;
      for (const [site, pl] of plats) {
        const s = SITES[site];
        if (!s) continue;
        // wall-clock based so the rise looks the same on slow machines (frame dt is clamped by the engine)
        const wall = Math.min(0.5, (now - lastNow) / 1000);
        pl.rise = THREE.MathUtils.clamp(pl.rise + (pl.alive ? wall / 1.8 : -wall / 1.2), 0, 1);
        pl.group.position.y = DECK_Y - (1 - ease(pl.rise)) * 2.6;
        // the sign is for spotting platforms from afar; hide it when you're standing on / next to it
        const sign = pl.group.getObjectByName("sign");
        if (sign) sign.visible = Math.hypot(camPos.x - s.x, camPos.z - s.z) > 9;
        if (!pl.alive && pl.rise <= 0) {
          scene.remove(pl.group);
          dispose(pl.group);
          plats.delete(site);
        }
      }
      for (const a of avs.values()) {
        const w = poseToWorld(a.peer.at, mySite, a.peer.ox, a.peer.oz);
        const target = new THREE.Vector3(w.x, 0, w.z);
        const plat = plats.get(a.peer.at);
        const baseY = a.peer.at === mySite ? DECK_Y : plat ? plat.group.position.y : DECK_Y;
        if (a.fresh) {
          a.pos.set(w.x, baseY, w.z);
          a.fresh = false;
        }
        const k = 1 - Math.exp(-dt * 6);
        a.pos.x += (target.x - a.pos.x) * k;
        a.pos.z += (target.z - a.pos.z) * k;
        a.pos.y = baseY;
        const d = Math.atan2(Math.sin(a.peer.yaw - a.yaw), Math.cos(a.peer.yaw - a.yaw));
        a.yaw += d * k;
        a.group.position.copy(a.pos);
        const label = a.group.getObjectByName("label");
        if (label) label.visible = Math.hypot(camPos.x - a.pos.x, camPos.z - a.pos.z) > 3;
        a.group.rotation.y = a.yaw;
      }
      lastNow = now;
    },
    /** open-water spots occupied by platforms (so a cast can't land on one) */
    platformCenters(): { x: number; z: number }[] {
      return [...plats.entries()].filter(([, p]) => p.alive).map(([site]) => SITES[site]).filter(Boolean);
    },
    peers: () => peers,
    mySite: () => mySite,
    dispose() {
      for (const pl of plats.values()) {
        scene.remove(pl.group);
        dispose(pl.group);
      }
      for (const a of avs.values()) {
        scene.remove(a.group);
        dispose(a.group);
      }
      plats.clear();
      avs.clear();
    },
  };
}
