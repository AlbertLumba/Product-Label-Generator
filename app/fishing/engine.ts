import * as THREE from "three";
import { pickSpecies, SPECIES, type Species } from "./species";
import { buildFish, disposeObject, type FishRig } from "./fishModel";
import { buildWorld, waveH, inLake, LAKE, SITES, siteToWorld, worldToSite, onAnyPier } from "./world";
import { createPeers } from "./peers";
import type { Peer } from "./multiplayer";

export type HintTone = "normal" | "alert" | "warn";

export interface Meters {
  power: number | null;
  tension: number | null;
  dist: number;
  pulling: boolean;
}

export interface EngineCallbacks {
  onHint(text: string, tone: HintTone): void;
  onToast(text: string): void;
  onCatch(r: { species: Species; kg: number }): void;
  onCatchDismiss(): void;
  onTossLanded(id: string): void;
  /** the sell animation for this aquarium fish has finished */
  onSellDone(id: string): void;
  onActiveChange(active: boolean): void;
  /** Id of the aquarium fish the crosshair is pointing at (or null). */
  onTankFocus(id: string | null): void;
  onMeters(m: Meters): void;
  /** where the player stands (site = platform being visited, null = own pier); sent to other players */
  onPose(p: { site: number | null; ox: number; oz: number; yaw: number }): void;
  /** the name of the angler whose spot is being visited, or null when back home */
  onSpot(name: string | null): void;
}

export interface Engine {
  dispose(): void;
  requestLock(): void;
  setMuted(m: boolean): void;
  /** Multipliers from the player's upgrades (1 = starter gear). */
  setUpgrades(u: Partial<Upgrades>): void;
  /** Sync the 3D aquarium (behind the player) with the fish the player keeps. */
  setAquarium(items: TankItem[], capacity: number): void;
  /** Toss the fish you are holding into the aquarium; onTossLanded fires when it splashes in. */
  tossToTank(item: TankItem): boolean;
  /** Play the sell animation (the fish glows, pops into coins that fly to you). */
  sellTankFish(id: string): boolean;
  /** Sell the fish you are holding (glow, pop into coins). onSellDone("catch") fires at the end. */
  sellCatch(): boolean;
  /** Throw the fish you are holding back into the pond. */
  releaseCatch(): boolean;
  /** Smoothly turn to face the aquarium, or back to the pond. */
  toggleAquariumView(): void;
  /** Other players currently on the lake (a platform appears for each) and which site is the local player's. */
  setPeers(peers: Peer[], mySite: number): void;
  /** Walk over to another angler's platform. Only possible when not mid-cast. */
  visitPeer(id: string): boolean;
  goHome(): void;
}

export interface TankItem {
  id: string;
  speciesId: string;
  kg: number;
}

export interface Upgrades {
  /** reel speed */
  rod: number;
  /** line strength: tension builds more slowly */
  line: number;
  /** how often fish go for the bait */
  bait: number;
}

type Phase = "idle" | "charging" | "casting" | "waiting" | "bite" | "fight" | "retrieving" | "catch";
type FishState = "wander" | "approach" | "inspect" | "nibble" | "take" | "hooked" | "fled" | "caught";

interface Fish {
  sp: Species;
  kg: number;
  rig: FishRig;
  x: number;
  y: number;
  z: number;
  heading: number;
  tx: number;
  tz: number;
  retarget: number;
  depth: number;
  phase: number;
  wag: number;
  state: FishState;
  stateT: number;
  nibbles: number;
  nibbleT: number;
  cooldown: number;
  appetite: number;
  circ: number;
  speedNow: number;
}

interface Fight {
  fish: Fish;
  dist: number;
  tension: number;
  pulling: boolean;
  timer: number;
  grace: number;
  baseAng: number;
  jumpT: number;
  tick: number;
}

const EYE = new THREE.Vector3(0, 2.05, 3.2); // the player's eye; x/z change as they walk the dock
// Walkable part of the dock (deck spans x ±1.35, z 1.04 → 8.85)
const WALK = { minX: -1.15, maxX: 1.15, minZ: 1.5, maxZ: 8.45, speed: 2.6, run: 4.2 };
const FISH_X = 75;
const FISH_Z_MAX = 5;
const FISH_COUNT = 30;
const ROD_BASE = 0.42;
const ROD_POS = { x: 0.27, y: -0.2, z: -0.5 }; // where the rod + hands sit in the first-person view

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const wrapAngle = (a: number) => {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
};

export function createEngine(container: HTMLElement, cb: EngineCallbacks): Engine {
  // ---------------------------------------------------------------- renderer
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(container.clientWidth, container.clientHeight);
  container.appendChild(renderer.domElement);
  const canvas = renderer.domElement;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(70, container.clientWidth / container.clientHeight, 0.1, 400);
  camera.rotation.order = "YXZ";
  scene.add(camera);

  const world = buildWorld(scene);

  // ---------------------------------------------------------------- rod (first person)
  const rodRoot = new THREE.Group();
  rodRoot.position.set(ROD_POS.x, ROD_POS.y, ROD_POS.z);
  rodRoot.rotation.order = "YXZ";
  rodRoot.rotation.y = 0.04;
  camera.add(rodRoot);

  // Gear: a spinning rod (EVA/cork handle, reel seat, gloss blank, under-slung guides) with a
  // Shimano-style spinning reel (rotor + bail arm, gold spool, side crank with knob).
  const phong = (color: number, shininess = 60, specular = 0x555555) => new THREE.MeshPhongMaterial({ color, shininess, specular });
  /** cylinder along Z from z0 toward z1 */
  const zCyl = (r0: number, r1: number, z0: number, z1: number, mat: THREE.Material, seg = 14) => {
    const len = Math.abs(z1 - z0);
    const geo = new THREE.CylinderGeometry(r1, r0, len, seg).rotateX(-Math.PI / 2); // +y end becomes the -Z end
    const m = new THREE.Mesh(geo, mat);
    m.position.z = (z0 + z1) / 2;
    return m;
  };
  const eva = phong(0x1f2024, 20, 0x222222);
  const cork = phong(0xb98a55, 10, 0x111111);
  const chrome = phong(0xc4c8d0, 90, 0xffffff);
  const graphite = phong(0x15171b, 70);
  const gold = phong(0xc9a24a, 90, 0xffe9a8);
  const redWrap = phong(0xa81c26, 40);

  // handle: rubber butt cap, EVA rear grip with cork rings, reel seat, cork fore grip
  rodRoot.add(zCyl(0.02, 0.026, 0.25, 0.22, graphite));
  rodRoot.add(zCyl(0.026, 0.026, 0.22, 0.02, eva));
  for (const z of [0.2, 0.15, 0.1, 0.05]) rodRoot.add(zCyl(0.0275, 0.0275, z, z - 0.012, cork));
  rodRoot.add(zCyl(0.03, 0.03, 0.02, -0.12, graphite)); // reel seat body
  rodRoot.add(zCyl(0.033, 0.033, 0.02, 0.0, chrome)); // rear hood
  rodRoot.add(zCyl(0.033, 0.033, -0.105, -0.125, chrome)); // front locking nut
  rodRoot.add(zCyl(0.0305, 0.0305, -0.01, -0.016, gold));
  rodRoot.add(zCyl(0.026, 0.022, -0.125, -0.23, cork)); // fore grip

  const bladeMat = [phong(0x141a26, 110, 0x8899bb), phong(0x161c2a, 110, 0x8899bb), phong(0x1a2030, 110, 0x8899bb)];
  const blank = (len: number, r0: number, r1: number, mat: THREE.Material) => zCyl(r0, r1, 0, -len, mat, 10);
  const ringMat = phong(0xd8dce4, 100, 0xffffff);
  /** under-slung line guide: a ring hanging below the blank, held by a red thread wrap */
  const guideRings: THREE.Object3D[] = []; // the fishing line threads through these, reel -> tip
  const addGuide = (parent: THREE.Object3D, z: number, r: number, rr: number) => {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(rr, 0.0032, 6, 16), ringMat);
    ring.position.set(0, -(r + rr), z);
    const wrap = zCyl(r + 0.0025, r + 0.0025, z + 0.014, z - 0.014, redWrap, 8);
    parent.add(ring, wrap);
    guideRings.push(ring);
  };
  const seg1 = new THREE.Group();
  seg1.position.z = -0.23;
  seg1.add(blank(0.62, 0.0195, 0.0155, bladeMat[0]));
  addGuide(seg1, -0.14, 0.0178, 0.019);
  addGuide(seg1, -0.36, 0.0166, 0.015);
  const seg2 = new THREE.Group();
  seg2.position.z = -0.62;
  seg2.add(blank(0.75, 0.0155, 0.0112, bladeMat[1]));
  addGuide(seg2, -0.18, 0.0145, 0.0125);
  addGuide(seg2, -0.4, 0.013, 0.0105);
  addGuide(seg2, -0.62, 0.0118, 0.009);
  const seg3 = new THREE.Group();
  seg3.position.z = -0.75;
  seg3.add(blank(0.65, 0.0112, 0.0055, bladeMat[2]));
  addGuide(seg3, -0.17, 0.0103, 0.008);
  addGuide(seg3, -0.4, 0.0085, 0.0068);
  const tip = new THREE.Object3D();
  tip.position.z = -0.65;
  const tipRing = new THREE.Mesh(new THREE.TorusGeometry(0.0055, 0.0026, 6, 12), ringMat);
  tip.add(tipRing);
  seg3.add(tip);
  seg2.add(seg3);
  seg1.add(seg2);
  rodRoot.add(seg1);

  // spinning reel hanging under the seat (axis of rotor and spool runs along the rod)
  const reel = new THREE.Group();
  reel.position.set(0, -0.1, -0.05);
  const bodyMat = phong(0x2a2e35, 70, 0x99a0aa);
  const housing = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 12), bodyMat);
  housing.scale.set(0.052, 0.07, 0.1);
  const foot = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.04, 0.11), bodyMat);
  foot.position.set(0, 0.06, 0.0);
  const cover = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.046, 0.012, 20).rotateZ(Math.PI / 2), chrome);
  cover.position.set(-0.052, -0.005, 0.015); // side plate where the handle mounts
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.012, 14).rotateZ(Math.PI / 2), gold);
  cap.position.set(-0.058, -0.005, 0.015);
  reel.add(housing, foot, cover, cap);
  // brand decal on the body
  const dc = document.createElement("canvas");
  dc.width = 256;
  dc.height = 64;
  const dctx = dc.getContext("2d");
  if (dctx) {
    dctx.fillStyle = "#2a2e35";
    dctx.fillRect(0, 0, 256, 64);
    dctx.fillStyle = "#e8d9a0";
    dctx.font = "bold 40px Arial, sans-serif";
    dctx.textAlign = "center";
    dctx.textBaseline = "middle";
    dctx.fillText("SHIMANO", 128, 34);
  }
  const decal = new THREE.Mesh(
    new THREE.PlaneGeometry(0.075, 0.019),
    new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(dc) }),
  );
  decal.position.set(-0.054, -0.047, -0.035);
  decal.rotation.y = -Math.PI / 2;
  reel.add(decal);
  // spool + wound line, in front of the rotor
  const spoolAxis = new THREE.Group();
  spoolAxis.position.set(0, 0.022, 0);
  spoolAxis.add(zCyl(0.056, 0.056, -0.095, -0.108, chrome, 24)); // back lip
  spoolAxis.add(zCyl(0.044, 0.044, -0.108, -0.15, gold, 24)); // spool body
  spoolAxis.add(zCyl(0.0535, 0.0535, -0.108, -0.15, new THREE.MeshLambertMaterial({ color: 0xf4f6f0, emissive: 0x555555 }), 24)); // wound line
  spoolAxis.add(zCyl(0.056, 0.056, -0.15, -0.162, gold, 24)); // front lip
  spoolAxis.add(zCyl(0.016, 0.016, -0.162, -0.17, chrome, 12)); // drag knob
  reel.add(spoolAxis);
  // rotor with bail arm: spins about the same axis while reeling
  const rotor = new THREE.Group();
  rotor.position.set(0, 0.022, -0.04);
  rotor.add(zCyl(0.056, 0.05, -0.0, -0.05, phong(0x181a1f, 60, 0x445566), 22));
  for (const sx of [-1, 1]) {
    const arm = zCyl(0.004, 0.004, -0.04, -0.17, chrome, 6);
    arm.position.x = sx * 0.062;
    rotor.add(arm);
  }
  const bail = new THREE.Mesh(new THREE.TorusGeometry(0.062, 0.0045, 6, 20, Math.PI), chrome);
  bail.position.z = -0.17;
  rotor.add(bail);
  reel.add(rotor);
  const lineStart = new THREE.Object3D(); // where the line leaves the spool (bail roller)
  lineStart.position.set(0, 0.022 + 0.057, -0.16);
  reel.add(lineStart);
  rodRoot.add(reel);

  // crank handle on the left side plate: arm that orbits the reel axis (X) + EVA knob
  const CRANK_R = 0.07;
  const crank = new THREE.Group();
  crank.position.set(-0.066, -0.105, -0.035);
  const crankArm = new THREE.Mesh(new THREE.BoxGeometry(0.01, CRANK_R, 0.012).translate(0, CRANK_R / 2, 0), chrome);
  const crankKnob = new THREE.Mesh(new THREE.CylinderGeometry(0.0095, 0.0095, 0.04, 12).rotateZ(Math.PI / 2), phong(0x151515, 20, 0x222222));
  crankKnob.position.set(-0.025, CRANK_R, 0);
  const crankCap = new THREE.Mesh(new THREE.SphereGeometry(0.0095, 10, 8), gold);
  crankCap.position.set(-0.046, CRANK_R, 0);
  crank.add(crankArm, crankKnob, crankCap);
  rodRoot.add(crank);

  // right hand wraps the rear grip; the jacket sleeve runs back toward the camera
  const jacket = new THREE.MeshLambertMaterial({ color: 0x2a5a8a });
  const skin = new THREE.MeshLambertMaterial({ color: 0xe0b090 });
  const forearm = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.065, 0.7, 10).rotateX(Math.PI / 2), jacket);
  forearm.position.set(0.03, -0.12, 0.5);
  forearm.rotation.x = -0.25;
  rodRoot.add(forearm);
  // Hands are closed fists that fully enclose what they hold (the grip / the crank knob), so nothing
  // pokes through the skin: the held part only shows where it leaves the fist.
  const hand = new THREE.Group();
  hand.position.set(0, 0, 0.1);
  const fist = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), skin);
  fist.scale.set(0.044, 0.043, 0.066);
  fist.position.set(0, -0.004, 0);
  hand.add(fist);
  for (let i = 0; i < 4; i++) {
    // curled fingers seen from the left side, stacked along the grip
    const f = new THREE.Mesh(new THREE.CapsuleGeometry(0.0105, 0.02, 4, 8), skin);
    f.position.set(-0.034, -0.012, -0.045 + i * 0.03);
    hand.add(f);
  }
  const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.0115, 0.045, 4, 8).rotateX(Math.PI / 2), skin);
  thumb.position.set(-0.012, 0.038, -0.008);
  thumb.rotation.y = 0.15;
  hand.add(thumb);
  const wrist = new THREE.Mesh(new THREE.CapsuleGeometry(0.026, 0.12, 4, 10).rotateX(Math.PI / 2), skin);
  wrist.position.set(0.006, -0.02, 0.12);
  wrist.rotation.x = -0.12;
  hand.add(wrist);
  rodRoot.add(hand);

  // the free (left) hand grabs the crank knob and spins it while reeling
  const reelHand = new THREE.Group();
  const reelFist = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 10), skin);
  reelFist.scale.set(0.03, 0.034, 0.034);
  const reelThumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.009, 0.02, 4, 8).rotateZ(Math.PI / 2), skin);
  reelThumb.position.set(0.005, 0.03, -0.012);
  const reelWrist = new THREE.Mesh(new THREE.CapsuleGeometry(0.022, 0.09, 4, 10).rotateX(Math.PI / 2), skin);
  reelWrist.position.set(-0.025, -0.008, 0.085);
  const reelArm = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.06, 0.6, 10).rotateX(Math.PI / 2), jacket);
  reelArm.position.set(-0.1, -0.03, 0.42);
  reelArm.rotation.y = -0.3;
  reelHand.add(reelFist, reelThumb, reelWrist, reelArm);
  reelHand.visible = false;
  rodRoot.add(reelHand);
  let crankAngle = 0;
  let reelHandAmt = 0;

  // ---------------------------------------------------------------- bobber + line
  const bobber = new THREE.Group();
  const top = new THREE.Mesh(
    new THREE.SphereGeometry(0.07, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2),
    new THREE.MeshLambertMaterial({ color: 0xe8281e }),
  );
  const bottom = new THREE.Mesh(
    new THREE.SphereGeometry(0.07, 14, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2),
    new THREE.MeshLambertMaterial({ color: 0xffffff }),
  );
  const stick = new THREE.Mesh(
    new THREE.CylinderGeometry(0.008, 0.008, 0.16, 6),
    new THREE.MeshLambertMaterial({ color: 0xffd23a }),
  );
  stick.position.y = 0.13;
  bobber.add(top, bottom, stick);
  bobber.scale.setScalar(1.5);
  bobber.visible = false;
  scene.add(bobber);

  const LINE_PTS = 26;
  const linePos = new Float32Array(LINE_PTS * 3);
  const lineGeo = new THREE.BufferGeometry();
  lineGeo.setAttribute("position", new THREE.BufferAttribute(linePos, 3));
  const line = new THREE.Line(
    lineGeo,
    new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8 }),
  );
  line.frustumCulled = false;
  line.visible = false;
  scene.add(line);

  // the line you can see on the rod: spool -> every guide -> tip (always there, bends with the rod)
  const ROD_PTS = guideRings.length + 2;
  const rodLinePos = new Float32Array(ROD_PTS * 3);
  const rodLineGeo = new THREE.BufferGeometry();
  rodLineGeo.setAttribute("position", new THREE.BufferAttribute(rodLinePos, 3));
  const rodLine = new THREE.Line(rodLineGeo, line.material);
  rodLine.frustumCulled = false;
  scene.add(rodLine);
  const _wp = new THREE.Vector3();
  function updateRodLine() {
    camera.updateMatrixWorld(true);
    lineStart.getWorldPosition(_wp);
    rodLinePos.set([_wp.x, _wp.y, _wp.z], 0);
    guideRings.forEach((g, i) => {
      g.getWorldPosition(_wp);
      rodLinePos.set([_wp.x, _wp.y, _wp.z], (i + 1) * 3);
    });
    tip.getWorldPosition(_wp);
    rodLinePos.set([_wp.x, _wp.y, _wp.z], (ROD_PTS - 1) * 3);
    rodLineGeo.attributes.position.needsUpdate = true;
    rodLine.visible = rodRoot.visible;
  }

  // ---------------------------------------------------------------- ripples + splashes
  const ringGeo = new THREE.RingGeometry(0.92, 1, 40).rotateX(-Math.PI / 2);
  interface Ripple { mesh: THREE.Mesh; t: number; life: number; maxR: number; on: boolean }
  const ripples: Ripple[] = [];
  for (let i = 0; i < 16; i++) {
    const mesh = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }),
    );
    mesh.visible = false;
    mesh.renderOrder = 3;
    scene.add(mesh);
    ripples.push({ mesh, t: 0, life: 1, maxR: 1, on: false });
  }
  let rippleIdx = 0;
  const spawnRipple = (x: number, z: number, maxR: number, life = 1.4) => {
    const r = ripples[rippleIdx++ % ripples.length];
    r.on = true;
    r.t = 0;
    r.life = life;
    r.maxR = maxR;
    r.mesh.position.set(x, 0.07, z);
    r.mesh.visible = true;
  };

  interface Drop { mesh: THREE.Mesh; v: THREE.Vector3; on: boolean }
  const dropGeo = new THREE.SphereGeometry(0.05, 6, 5);
  const dropMat = new THREE.MeshBasicMaterial({ color: 0xdff6ff });
  const drops: Drop[] = [];
  for (let i = 0; i < 40; i++) {
    const mesh = new THREE.Mesh(dropGeo, dropMat);
    mesh.visible = false;
    scene.add(mesh);
    drops.push({ mesh, v: new THREE.Vector3(), on: false });
  }
  let dropIdx = 0;
  const splash = (x: number, y: number, z: number, n: number, power = 1) => {
    for (let i = 0; i < n; i++) {
      const d = drops[dropIdx++ % drops.length];
      d.on = true;
      d.mesh.visible = true;
      d.mesh.position.set(x, y, z);
      const a = Math.random() * Math.PI * 2;
      const s = rnd(0.5, 1.8) * power;
      d.v.set(Math.cos(a) * s, rnd(2.5, 5) * power, Math.sin(a) * s);
    }
  };

  // ---------------------------------------------------------------- audio
  let audio: AudioContext | null = null;
  let muted = false;
  const ensureAudio = () => {
    if (!audio) {
      try {
        audio = new AudioContext();
      } catch {
        audio = null;
      }
    }
    if (audio && audio.state === "suspended") void audio.resume();
  };
  const tone = (freq: number, dur: number, type: OscillatorType = "sine", vol = 0.06, slideTo?: number, delay = 0) => {
    if (!audio || muted) return;
    const t0 = audio.currentTime + delay;
    const o = audio.createOscillator();
    const g = audio.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g).connect(audio.destination);
    o.start(t0);
    o.stop(t0 + dur + 0.02);
  };
  const noise = (dur: number, vol: number, cutoff: number) => {
    if (!audio || muted) return;
    const n = Math.floor(audio.sampleRate * dur);
    const buf = audio.createBuffer(1, n, audio.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < n; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / n);
    const src = audio.createBufferSource();
    src.buffer = buf;
    const f = audio.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.value = cutoff;
    const g = audio.createGain();
    g.gain.value = vol;
    src.connect(f).connect(g).connect(audio.destination);
    src.start();
  };
  const sfx = {
    cast: () => noise(0.35, 0.12, 2500),
    splash: () => noise(0.4, 0.2, 900),
    nibble: () => tone(520, 0.06, "triangle", 0.05),
    bite: () => {
      tone(880, 0.12, "square", 0.05);
      tone(1320, 0.18, "square", 0.05, undefined, 0.12);
    },
    hook: () => tone(180, 0.2, "sawtooth", 0.06, 420),
    tick: () => tone(1500, 0.02, "square", 0.015),
    drag: () => tone(850 + Math.random() * 250, 0.09, "sawtooth", 0.02, 450),
    snap: () => {
      noise(0.25, 0.2, 5000);
      tone(600, 0.3, "sawtooth", 0.05, 80);
    },
    catch: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.22, "triangle", 0.07, undefined, i * 0.1)),
    lost: () => tone(300, 0.4, "triangle", 0.05, 120),
    coin: () => {
      tone(1568, 0.08, "triangle", 0.05);
      tone(2093, 0.14, "triangle", 0.05, undefined, 0.07);
    },
  };

  // ---------------------------------------------------------------- aquarium (behind the player)
  // Deliberately simple: a few solid pieces and ONE tinted glass volume, so nothing overlaps or flickers.
  // Draw order is fixed: solids first, then the glass (renderOrder 4), then fish/bubbles (5-6).
  const TANK = { x: 0, z: 10.2, w: 5.0, h: 2.3, d: 1.9 };
  const BASE_H = 0.4;
  const WATER_TOP = TANK.h - 0.12; // in "inner" coordinates (y = 0 is the tank floor)
  const tankRoot = new THREE.Group(); // ground level: base + plaque
  tankRoot.position.set(TANK.x, 0.3, TANK.z);
  scene.add(tankRoot);
  const inner = new THREE.Group(); // everything inside the glass
  inner.position.y = BASE_H;
  tankRoot.add(inner);

  const lam = (color: number) => new THREE.MeshLambertMaterial({ color });
  const addBox = (parent: THREE.Object3D, w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  };
  const steel = lam(0x20262e);

  // solid base and lid
  addBox(tankRoot, TANK.w + 0.2, BASE_H, TANK.d + 0.2, steel, 0, BASE_H / 2, 0);
  addBox(inner, TANK.w + 0.2, 0.12, TANK.d + 0.2, steel, 0, TANK.h + 0.06, 0);
  // four slim corner posts (set just outside the glass so no faces share a plane)
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      addBox(inner, 0.08, TANK.h + 0.12, 0.08, steel, sx * (TANK.w / 2 + 0.06), (TANK.h + 0.12) / 2, sz * (TANK.d / 2 + 0.06));
    }
  }

  // gravel floor
  addBox(inner, TANK.w - 0.2, 0.14, TANK.d - 0.2, lam(0x161d2a), 0, 0.07 + 0.001, 0);

  // deep-blue backdrop, set clearly inside the back wall (a plain gradient plane)
  const bgCanvas = document.createElement("canvas");
  bgCanvas.width = 4;
  bgCanvas.height = 128;
  const bgc = bgCanvas.getContext("2d")!;
  const bgGrad = bgc.createLinearGradient(0, 0, 0, 128);
  bgGrad.addColorStop(0, "#1c7fa8");
  bgGrad.addColorStop(0.6, "#0f4666");
  bgGrad.addColorStop(1, "#071a2b");
  bgc.fillStyle = bgGrad;
  bgc.fillRect(0, 0, 4, 128);
  const bgTex = new THREE.CanvasTexture(bgCanvas);
  bgTex.colorSpace = THREE.SRGBColorSpace;
  const backdrop = new THREE.Mesh(new THREE.PlaneGeometry(TANK.w - 0.3, TANK.h - 0.2), new THREE.MeshBasicMaterial({ map: bgTex }));
  backdrop.position.set(0, TANK.h / 2, TANK.d / 2 - 0.15);
  backdrop.rotation.y = Math.PI; // faces the dock
  inner.add(backdrop);

  // ONE tinted glass-and-water volume: front faces only, no depth writes, fixed draw order
  const glass = addBox(
    inner, TANK.w, TANK.h, TANK.d,
    new THREE.MeshBasicMaterial({ color: 0x2aa6c8, transparent: true, opacity: 0.2, depthWrite: false }),
    0, TANK.h / 2, 0,
  );
  glass.renderOrder = 4;

  // a little decor: a marble arch, one amphora and three moss balls
  const marble = lam(0xe4e0d2);
  for (const dx of [-0.5, 0.5]) addBox(inner, 0.22, 1.1, 0.22, marble, 1.0 + dx, 0.14 + 0.55, 0.3);
  addBox(inner, 1.4, 0.14, 0.3, marble, 1.0, 0.14 + 1.1 + 0.07, 0.3);
  const clay = lam(0xb5653a);
  const amphora = new THREE.Group();
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.2, 14, 10), clay);
  body.scale.set(1, 1.25, 1);
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.1, 0.22, 10), clay);
  neck.position.y = 0.3;
  amphora.add(body, neck);
  amphora.position.set(-0.6, 0.14 + 0.25, -0.4);
  inner.add(amphora);
  const mossMat = lam(0x2f8f3d);
  for (const [mx, mz, mr] of [[-1.5, -0.3, 0.17], [-1.25, -0.5, 0.12], [0.2, -0.55, 0.14]] as const) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(mr, 12, 9), mossMat);
    m.position.set(mx, 0.14 + mr * 0.85, mz);
    inner.add(m);
  }

  // lights
  const lampLight = new THREE.PointLight(0xdff4ff, 1.4, 8);
  lampLight.position.set(0, TANK.h - 0.2, 0);
  inner.add(lampLight);

  // bubbles rising from beside the arch (drawn after the glass so they always show)
  const bubbleMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, depthWrite: false });
  const bubbleGeo = new THREE.SphereGeometry(0.03, 6, 5);
  const bubbles = Array.from({ length: 14 }, (_, i) => {
    const mesh = new THREE.Mesh(bubbleGeo, bubbleMat);
    mesh.renderOrder = 5;
    inner.add(mesh);
    return { mesh, bx: (i % 2 ? 1 : -1) * 0.03, y: Math.random() * WATER_TOP, speed: rnd(0.3, 0.55), ph: Math.random() * 6 };
  });

  // plaque on the front of the base: "AQUARIUM n/cap" (nudged forward + polygon offset so it can't z-fight the base)
  const plaqueCanvas = document.createElement("canvas");
  plaqueCanvas.width = 512;
  plaqueCanvas.height = 128;
  const plaqueTex = new THREE.CanvasTexture(plaqueCanvas);
  plaqueTex.colorSpace = THREE.SRGBColorSpace;
  const plaque = new THREE.Mesh(
    new THREE.PlaneGeometry(1.5, 0.375),
    new THREE.MeshBasicMaterial({ map: plaqueTex, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
  );
  plaque.position.set(0, BASE_H / 2, -(TANK.d + 0.2) / 2 - 0.03);
  plaque.rotation.y = Math.PI; // faces the dock
  tankRoot.add(plaque);
  const drawPlaque = (n: number, cap: number) => {
    const c = plaqueCanvas.getContext("2d")!;
    c.fillStyle = "#10161d";
    c.fillRect(0, 0, 512, 128);
    c.strokeStyle = "#3fe6ff";
    c.lineWidth = 5;
    c.strokeRect(6, 6, 500, 116);
    c.fillStyle = "#e8f6ff";
    c.font = "bold 46px monospace";
    c.textAlign = "center";
    c.fillText("AQUARIUM", 256, 62);
    c.font = "bold 38px monospace";
    c.fillStyle = n >= cap ? "#ff9a7a" : "#7fe9ff";
    c.fillText(`${n} / ${cap}`, 256, 108);
    plaqueTex.needsUpdate = true;
  };
  drawPlaque(0, 6);

  // the fish living in the tank
  interface TankFish {
    leaving?: { t: number; coins: boolean; done: boolean; n: number };
    id: string;
    rig: FishRig;
    x: number;
    y: number;
    z: number;
    heading: number;
    tx: number;
    ty: number;
    tz: number;
    retarget: number;
    wag: number;
    speed: number;
  }
  const tankFish: TankFish[] = [];
  let tankReady = false;
  const pickTarget = (f: TankFish) => {
    f.tx = rnd(-TANK.w / 2 + 0.4, TANK.w / 2 - 0.4);
    f.ty = rnd(0.4, WATER_TOP - 0.2);
    f.tz = rnd(-TANK.d / 2 + 0.3, TANK.d / 2 - 0.3);
    f.retarget = rnd(3, 7);
  };
  function addTankFish(item: TankItem, drop: boolean, at?: { x: number; z: number }) {
    const sp = SPECIES.find((s) => s.id === item.speciesId);
    if (!sp) return;
    const u = clamp((item.kg - sp.kg[0]) / Math.max(1e-6, sp.kg[1] - sp.kg[0]), 0, 1);
    const rig = buildFish(sp, 0.85 + 0.35 * u);
    rig.group.scale.setScalar(Math.min(0.62, 1.7 / rig.length));
    rig.group.rotation.order = "YZX";
    rig.group.userData.tankFishId = item.id;
    rig.group.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) o.renderOrder = 6;
    });
    inner.add(rig.group);
    const f: TankFish = {
      id: item.id, rig, x: at?.x ?? rnd(-1.2, 1.2), y: drop ? WATER_TOP - 0.05 : rnd(0.4, WATER_TOP - 0.2), z: at?.z ?? rnd(-0.4, 0.4),
      heading: rnd(0, Math.PI * 2), tx: 0, ty: 0, tz: 0, retarget: 0, wag: Math.random() * 10, speed: 0.18 + 0.12 * sp.speed,
    };
    pickTarget(f);
    tankFish.push(f);
    if (drop) {
      const wp = new THREE.Vector3(f.x, WATER_TOP, f.z);
      inner.localToWorld(wp);
      splash(wp.x, wp.y, wp.z, 8, 0.4);
      sfx.splash();
    }
  }
  function removeTankFish(f: TankFish) {
    inner.remove(f.rig.group);
    disposeObject(f.rig.group);
    tankFish.splice(tankFish.indexOf(f), 1);
  }

  // ---- selling: the fish glows, pops, and a burst of coins flies to the player
  const coinGeo = new THREE.CylinderGeometry(0.07, 0.07, 0.015, 16).rotateX(Math.PI / 2);
  coinGeo.userData.shared = true;
  const coinMat = new THREE.MeshBasicMaterial({ color: 0xffc933 });
  interface Coin {
    mesh: THREE.Mesh;
    v: THREE.Vector3;
    t: number;
    delay: number;
  }
  const coinsFx: Coin[] = [];
  const _gold = new THREE.Color(0xffc933);
  function sellTankFish(id: string) {
    const f = tankFish.find((x) => x.id === id);
    if (!f || f.leaving) return false;
    f.leaving = { t: 0, coins: false, done: false, n: 8 };
    sfx.tick();
    return true;
  }
  function spawnCoins(from: THREE.Vector3, n: number) {
    for (let i = 0; i < n; i++) {
      const mesh = new THREE.Mesh(coinGeo, coinMat);
      mesh.position.copy(from);
      mesh.renderOrder = 7;
      scene.add(mesh);
      coinsFx.push({ mesh, v: new THREE.Vector3(rnd(-1, 1), rnd(1.5, 3), rnd(-0.6, 0.6)), t: 0, delay: i * 0.05 });
    }
  }
  function updateSell(dt: number) {
    for (const f of [...tankFish]) {
      const L = f.leaving;
      if (!L) continue;
      L.t += dt;
      const g = f.rig.group;
      const base = Math.min(0.62, 1.7 / f.rig.length);
      if (L.t < 0.55) {
        // glow gold and shudder
        const k = L.t / 0.55;
        g.traverse((o) => {
          const mat = (o as THREE.Mesh).material as THREE.MeshLambertMaterial | undefined;
          if (mat?.emissive) mat.emissive.copy(_gold).multiplyScalar(0.25 + 0.55 * k);
        });
        g.position.set(f.x + Math.sin(L.t * 60) * 0.02 * k, f.y + k * 0.1, f.z);
        g.scale.setScalar(base * (1 + 0.2 * k));
        f.rig.tail.rotation.y = Math.sin(L.t * 40) * 0.6;
      } else if (L.t < 0.95) {
        // pop: spin and shrink away
        if (!L.coins) {
          L.coins = true;
          const wp = new THREE.Vector3(f.x, f.y + 0.1, f.z);
          inner.localToWorld(wp);
          spawnCoins(wp, L.n);
          splash(wp.x, WATER_TOP + inner.position.y + tankRoot.position.y - 0.05, wp.z, 10, 0.6);
          sfx.coin();
        }
        const k = (L.t - 0.55) / 0.4;
        g.scale.setScalar(base * 1.2 * (1 - k));
        g.rotation.y += dt * 18;
        g.position.y = f.y + 0.1 + k * 0.3;
      } else if (g.visible) {
        g.visible = false;
      }
      if (L.t > 1.7 && !L.done) {
        L.done = true;
        removeTankFish(f);
        cb.onSellDone(f.id);
      }
    }
    for (let i = coinsFx.length - 1; i >= 0; i--) {
      const c = coinsFx[i];
      c.t += dt;
      if (c.t < c.delay) {
        c.mesh.visible = false;
        continue;
      }
      c.mesh.visible = true;
      const u = c.t - c.delay;
      const to = camera.position;
      // arc up first, then home in on the player
      const home = Math.min(1, u / 0.7);
      c.v.y -= 6 * dt * (1 - home);
      c.v.lerp(new THREE.Vector3(to.x - c.mesh.position.x, to.y - 0.3 - c.mesh.position.y, to.z - c.mesh.position.z).normalize().multiplyScalar(7), Math.min(1, dt * 6 * home));
      c.mesh.position.addScaledVector(c.v, dt);
      c.mesh.rotation.y += dt * 14;
      const dist = c.mesh.position.distanceTo(to);
      c.mesh.scale.setScalar(Math.min(1, dist / 1.5));
      if (dist < 0.5 || u > 1.6) {
        scene.remove(c.mesh);
        coinsFx.splice(i, 1);
        if (dist < 0.5) sfx.coin();
      }
    }
  }

  // ---- other players: platforms that rise out of the lake + anglers standing on them
  const peers = createPeers(scene, {
    onAppear: (x, z) => {
      splash(x, 0.05, z, 18, 1.4);
      spawnRipple(x, z, 6, 2);
    },
  });
  let poseT = 0;
  let lastPeers: Peer[] = [];
  function goHome() {
    if (spot === null) return;
    spot = null;
    EYE.set(0, 2.05, 3.2);
    yaw = 0;
    turnTo = null;
    vx = 0;
    vz = 0;
    shake = Math.max(shake, 0.3);
    cb.onSpot(null);
  }
  function visitPeer(id: string) {
    const peer = lastPeers.find((p) => p.id === id);
    const site = peer ? SITES[peer.site] : undefined;
    if (!peer || !site || phase !== "idle" || toss) return false;
    spot = peer.site;
    const start = siteToWorld(site, 0, -0.6); // land end of their pier
    EYE.set(start.x, 2.05, start.z);
    yaw = site.phi; // facing out over the water, their aquarium at your back
    pitch = -0.12;
    turnTo = null;
    vx = 0;
    vz = 0;
    shake = Math.max(shake, 0.3);
    cb.onSpot(peer.name);
    return true;
  }

  const ray = new THREE.Raycaster();
  const screenCenter = new THREE.Vector2(0, 0);
  let focusedId: string | null = null;
  const highlight = (id: string | null, on: boolean) => {
    const f = tankFish.find((x) => x.id === id);
    f?.rig.group.traverse((o) => {
      const mat = (o as THREE.Mesh).material as THREE.MeshLambertMaterial | undefined;
      if (mat?.emissive) mat.emissive.setHex(on ? 0x445566 : 0x000000);
    });
  };

  function updateTank(dt: number) {
    for (const f of tankFish) {
      if (f.leaving) continue;
      f.retarget -= dt;
      if (f.retarget <= 0 || Math.hypot(f.tx - f.x, f.tz - f.z) < 0.25) pickTarget(f);
      const want = Math.atan2(f.tz - f.z, f.tx - f.x);
      f.heading += clamp(wrapAngle(want - f.heading), -1.6 * dt, 1.6 * dt);
      const dy = f.ty - f.y;
      f.x = clamp(f.x + Math.cos(f.heading) * f.speed * dt, -TANK.w / 2 + 0.3, TANK.w / 2 - 0.3);
      f.z = clamp(f.z + Math.sin(f.heading) * f.speed * dt, -TANK.d / 2 + 0.25, TANK.d / 2 - 0.25);
      f.y += dy * dt * 0.5;
      f.wag += dt * (4 + f.speed * 8);
      f.rig.tail.rotation.y = Math.sin(f.wag) * 0.5;
      f.rig.body.rotation.y = Math.sin(f.wag - 0.9) * 0.08;
      f.rig.group.position.set(f.x, f.y, f.z);
      f.rig.group.rotation.y = -f.heading;
      f.rig.group.rotation.z = clamp(dy * 0.5, -0.35, 0.35);
    }
    for (const b of bubbles) {
      b.y += b.speed * dt;
      if (b.y > WATER_TOP) b.y = 0.22;
      b.mesh.position.set(b.bx + Math.sin(t * 2 + b.ph) * 0.04, b.y, 0.5);
    }

    // which fish is the crosshair on?
    let id: string | null = null;
    if (tankFish.length && isFacingTank() && phase !== "catch") {
      camera.updateMatrixWorld();
      ray.setFromCamera(screenCenter, camera);
      ray.far = 14;
      const hit = ray.intersectObjects(tankFish.filter((f) => !f.leaving).map((f) => f.rig.group), true)[0];
      let o: THREE.Object3D | null = hit?.object ?? null;
      while (o && o.userData.tankFishId === undefined) o = o.parent;
      if (o) id = o.userData.tankFishId as string;
    }
    if (id !== focusedId) {
      highlight(focusedId, false);
      focusedId = id;
      highlight(id, true);
      cb.onTankFocus(id);
    }
  }

  // ---------------------------------------------------------------- hint helper
  let lastHint = "";
  const hint = (text: string, tone: HintTone = "normal") => {
    const key = tone + text;
    if (key === lastHint) return;
    lastHint = key;
    cb.onHint(text, tone);
  };

  // ---------------------------------------------------------------- state
  let phase: Phase = "idle";
  let yaw = 0;
  let pitch = -0.12;
  let pressed = false;
  let inputLock = false;
  let power = 0;
  let t = 0;
  let locked = false;
  let fallback = false;
  let everLocked = false;
  let rodPitch = ROD_BASE;
  let tug = 0; // 0..1: how hard a hooked fish is currently pulling the rod
  let tugYaw = 0;
  let reelArmed = false; // the current click began while the bait was in the water, so it means "reel"
  let wakeT = 0;
  let reelTick = 0;
  let dragT = 0;
  let sprayT = 0;
  let shake = 0; // camera shake, decays quickly
  let vx = 0;
  let vz = 0;
  let walkT = 0;
  let rodHide = 0; // 0 = rod in hand, 1 = tucked away (so it doesn't poke through the aquarium glass)
  let swingT = 0;
  let fight: Fight | null = null;
  let flight: { u: number; dur: number; from: THREE.Vector3; tx: number; tz: number; arc: number } | null = null;
  let retr: { t: number; from: THREE.Vector3 } | null = null;
  let catchFish: Fish | null = null;
  let catchT = 0;
  const keys = new Set<string>();
  const up: Upgrades = { rod: 1, line: 1, bait: 1 };
  let turnTo: number | null = null;
  let spot: number | null = null; // platform site being visited, null = the home pier
  const isFacingTank = () => spot === null && Math.cos(yaw) < -0.35;

  const bait = { active: false, x: 0, z: 0, y: 0, settled: 0, occupant: null as Fish | null, sink: 0, sinkTarget: 0, kick: 0, moving: false, moveT: 0 };
  const fishes: Fish[] = [];
  const tipPos = new THREE.Vector3();

  const isActive = () => locked || fallback;

  // ---------------------------------------------------------------- fish
  /** a random spot of open water within fishing range of the pier */
  function randomLakePoint(margin: number) {
    for (let tries = 0; tries < 40; tries++) {
      const x = rnd(-90, 90);
      const z = rnd(-85, 8);
      if (inLake(x, z, margin)) return { x, z };
    }
    return { x: 0, z: -20 };
  }
  function spawnFish(far = false) {
    const sp = pickSpecies();
    const u = Math.pow(Math.random(), 1.6);
    const kg = sp.kg[0] + (sp.kg[1] - sp.kg[0]) * u;
    const rig = buildFish(sp, 0.85 + 0.35 * u);
    let x = 0;
    let z = 0;
    for (let tries = 0; tries < 12; tries++) {
      const q = randomLakePoint(3);
      x = q.x;
      z = q.z;
      const farEnough = !bait.active || Math.hypot(x - bait.x, z - bait.z) > 14;
      const notNearPlayer = !far || Math.hypot(x - EYE.x, z - EYE.z) > 20;
      if (farEnough && notNearPlayer) break;
    }
    const f: Fish = {
      sp, kg, rig, x, z, y: -rnd(0.6, 2.0), heading: Math.random() * Math.PI * 2,
      tx: x, tz: z, retarget: 0, depth: -rnd(0.6, 2.0), phase: Math.random() * 10, wag: Math.random() * 10,
      state: "wander", stateT: 0, nibbles: 0, nibbleT: 0, cooldown: rnd(0, 4), appetite: rnd(0.4, 1.3), circ: 0, speedNow: 0,
    };
    scene.add(rig.group);
    fishes.push(f);
    return f;
  }
  for (let i = 0; i < FISH_COUNT; i++) spawnFish();

  const steer = (f: Fish, tx: number, tz: number, speed: number, turn: number, dt: number) => {
    const want = Math.atan2(tz - f.z, tx - f.x);
    const diff = wrapAngle(want - f.heading);
    f.heading += clamp(diff, -turn * dt, turn * dt);
    f.speedNow += (speed - f.speedNow) * Math.min(1, dt * 3);
    f.x += Math.cos(f.heading) * f.speedNow * dt;
    f.z += Math.sin(f.heading) * f.speedNow * dt;
  };

  function releaseBait(f: Fish, cooldown: number) {
    if (bait.occupant === f) bait.occupant = null;
    f.state = "fled";
    f.stateT = 1.6;
    f.cooldown = cooldown;
    f.appetite = rnd(0.3, 1.1);
    f.heading = Math.atan2(f.z - bait.z, f.x - bait.x) + rnd(-0.5, 0.5);
  }

  function toTake(f: Fish) {
    f.state = "take";
    f.stateT = 1.45 - f.sp.pull * 0.25;
    bait.sinkTarget = 0.34;
    phase = "bite";
    shake = Math.max(shake, 0.25);
    spawnRipple(bait.x, bait.z, 1.8, 1.2);
    spawnRipple(bait.x, bait.z, 1.0, 0.8);
    splash(bait.x, 0.05, bait.z, 6, 0.5);
    sfx.bite();
    hint("FISH ON! CLICK NOW!", "alert");
  }

  function updateFish(f: Fish, dt: number) {
    f.cooldown = Math.max(0, f.cooldown - dt);
    f.phase += dt;
    const boundsOut = !inLake(f.x, f.z, 0.5) || f.z > FISH_Z_MAX;
    let ty = f.depth + 0.2 * Math.sin(f.phase * 0.5);
    let wagRate = 4;

    switch (f.state) {
      case "wander": {
        f.retarget -= dt;
        if (f.retarget <= 0 || Math.hypot(f.tx - f.x, f.tz - f.z) < 1.5 || boundsOut) {
          const q = randomLakePoint(3);
          f.tx = q.x;
          f.tz = q.z;
          f.retarget = rnd(3, 8);
        }
        const v = f.sp.speed * (0.55 + 0.35 * Math.sin(f.phase * 0.8));
        steer(f, f.tx, f.tz, v, 1.6, dt);
        wagRate = 3 + v * 4;
        // notice the bait?
        if (
          bait.active && phase === "waiting" && (bait.settled > 0.8 || bait.moving) && !bait.occupant && f.cooldown <= 0 &&
          Math.hypot(f.x - bait.x, f.z - bait.z) < 12 &&
          Math.random() < dt * 0.45 * f.appetite * up.bait * (bait.moving ? 1.8 : 1)
        ) {
          bait.occupant = f;
          f.state = "approach";
        }
        break;
      }
      case "approach": {
        steer(f, bait.x, bait.z, f.sp.speed * 1.7 + 0.4, 3.5, dt);
        ty = -0.7;
        wagRate = 8;
        if (Math.hypot(f.x - bait.x, f.z - bait.z) < 1.8) {
          f.state = "inspect";
          f.stateT = rnd(1, 2.2);
          f.circ = Math.atan2(f.z - bait.z, f.x - bait.x);
        }
        break;
      }
      case "inspect": {
        f.circ += 1.3 * dt;
        steer(f, bait.x + Math.cos(f.circ) * 1.4, bait.z + Math.sin(f.circ) * 1.4, 1.2, 4, dt);
        ty = -0.6;
        wagRate = 6;
        f.stateT -= dt;
        if (f.stateT <= 0) {
          f.nibbles = Math.random() < 0.25 ? 0 : 1 + Math.floor(Math.random() * 3);
          f.nibbleT = rnd(0.4, 0.9);
          if (f.nibbles === 0) toTake(f);
          else f.state = "nibble";
        }
        break;
      }
      case "nibble": {
        if (bait.moving && bait.moveT > 0.3) {
          // it was mouthing the bait and you yanked it away
          cb.onToast("You pulled too soon — the fish backed off.");
          releaseBait(f, 6);
          break;
        }
        steer(f, bait.x, bait.z, 0.7, 4, dt);
        ty = -0.5;
        wagRate = 5;
        f.nibbleT -= dt;
        if (f.nibbleT <= 0) {
          if (f.nibbles <= 0) {
            toTake(f);
            break;
          }
          bait.kick = 0.16;
          spawnRipple(bait.x, bait.z, 0.8, 1.1);
          sfx.nibble();
          f.nibbles--;
          // after the last nibble the fish commits and swallows the bait
          f.nibbleT = f.nibbles <= 0 ? rnd(0.5, 1.0) : rnd(0.8, 1.6);
        }
        break;
      }
      case "take": {
        f.x += (bait.x - f.x) * Math.min(1, dt * 6);
        f.z += (bait.z - f.z) * Math.min(1, dt * 6);
        ty = -0.4;
        wagRate = 16;
        f.stateT -= dt;
        if (f.stateT <= 0) {
          // too slow: the fish eats the bait and leaves
          cb.onToast("The fish ate your bait and got away!");
          sfx.lost();
          releaseBait(f, 20);
          startRetrieve(true);
        }
        break;
      }
      case "fled": {
        steer(f, f.x + Math.cos(f.heading) * 5, f.z + Math.sin(f.heading) * 5, f.sp.speed * 3, 2, dt);
        wagRate = 14;
        f.stateT -= dt;
        if (f.stateT <= 0) f.state = "wander";
        if (boundsOut) f.heading = Math.atan2(LAKE.cz - f.z, LAKE.cx - f.x);
        break;
      }
      case "hooked":
      case "caught":
        break;
    }

    if (f.state !== "hooked" && f.state !== "caught") {
      f.y += (ty - f.y) * Math.min(1, dt * 2);
    }
    f.wag += dt * (wagRate + f.speedNow * 2);
    f.rig.tail.rotation.y = Math.sin(f.wag) * 0.55;
    f.rig.body.rotation.y = Math.sin(f.wag - 0.9) * 0.1;
    f.rig.group.position.set(f.x, f.y, f.z);
    f.rig.group.rotation.y = -f.heading;
  }

  // ---------------------------------------------------------------- casting / reeling
  function startCharge() {
    phase = "charging";
    power = 0;
    hint("Release to cast!");
  }

  function doCast() {
    const d0 = 4 + power * 28;
    const d = clamp(d0 * (1 + clamp(pitch, -0.3, 0.5) * 0.35), 4, 34);
    const tx = EYE.x - Math.sin(yaw) * d;
    const tz = EYE.z - Math.cos(yaw) * d;
    const valid = inLake(tx, tz, 2) && !onAnyPier(tx, tz); // open water only — not the bank, not a pier
    swingT = 0.2;
    if (!valid) {
      cb.onToast("Aim at open water!");
      phase = "idle";
      hint("Hold click to charge — release to cast");
      return;
    }
    camera.updateMatrixWorld(true);
    tip.getWorldPosition(tipPos);
    flight = { u: 0, dur: 0.45 + d * 0.018, from: tipPos.clone(), tx, tz, arc: 2.5 + d * 0.12 };
    bait.x = tx;
    bait.z = tz;
    bait.active = false;
    bait.settled = 0;
    bait.sink = 0;
    bait.sinkTarget = 0;
    bait.kick = 0;
    bait.moving = false;
    bait.moveT = 0;
    phase = "casting";
    bobber.visible = true;
    line.visible = true;
    sfx.cast();
    hint("");
  }

  function startRetrieve(fast = false) {
    camera.updateMatrixWorld(true);
    retr = { t: fast ? 0.25 : 0, from: bobber.position.clone() };
    bait.active = false;
    bait.moving = false;
    reelArmed = false;
    bait.sink = 0;
    bait.sinkTarget = 0;
    phase = "retrieving";
    bobber.visible = true;
    line.visible = true;
    hint("");
  }

  function hook() {
    const f = bait.occupant;
    if (!f) return;
    const dx = bait.x - EYE.x;
    const dz = bait.z - EYE.z;
    fight = {
      fish: f, dist: Math.hypot(dx, dz), tension: 30, pulling: false, timer: rnd(0.6, 1.3),
      grace: 0, baseAng: Math.atan2(dz, dx), jumpT: -1, tick: 0,
    };
    f.state = "hooked";
    phase = "fight";
    bobber.visible = false;
    swingT = 0.15;
    shake = 0.7;
    sfx.hook();
    splash(bait.x, 0.05, bait.z, 10, 0.8);
    spawnRipple(bait.x, bait.z, 2.2, 1.0);
  }

  function endFight() {
    fight = null;
    bait.occupant = null;
    bait.active = false;
    line.visible = false;
    bobber.visible = false;
    phase = "idle";
    hint("Hold click to charge — release to cast");
  }

  function snapLine(f: Fish) {
    cb.onToast("The line snapped! It got away.");
    shake = 1;
    sfx.snap();
    releaseBait(f, 15);
    endFight();
  }

  function updateFight(dt: number) {
    const F = fight!;
    const f = F.fish;
    const sp = f.sp;
    const reeling = pressed;

    F.timer -= dt;
    if (F.timer <= 0) {
      F.pulling = !F.pulling;
      if (F.pulling) {
        F.timer = rnd(1.0, 2.2) * (0.75 + 0.35 * sp.pull);
        F.grace = 0.45;
        if (sp.id !== "boot" && Math.random() < 0.3) F.jumpT = 0;
        splash(f.x, 0.05, f.z, 8, 0.7);
        spawnRipple(f.x, f.z, 1.6, 1.0);
      } else {
        F.timer = (1.2 + Math.random() * 1.6) / (0.55 + 0.5 * sp.pull);
      }
    }

    let target: number;
    let rate: number;
    if (F.pulling) {
      if (reeling) {
        target = 135;
        rate = 38 * (0.6 + 0.5 * sp.pull);
      } else {
        target = 58;
        rate = 40;
      }
      if (F.grace > 0) {
        F.grace -= dt;
        rate *= 0.35;
      }
    } else {
      target = reeling ? 40 : 10;
      rate = 40;
    }
    if (target > F.tension) rate /= up.line; // stronger line = tension climbs more slowly
    F.tension += clamp(target - F.tension, -rate * dt, rate * dt);

    if (!F.pulling) F.dist += reeling ? -(4.2 - 0.6 * sp.pull) * up.rod * dt : 0.2 * dt;
    else F.dist += reeling ? -0.15 * dt : 1.6 * sp.pull * dt;
    F.dist = Math.min(F.dist, 40);

    if (reeling) {
      F.tick -= dt;
      if (F.tick <= 0) {
        sfx.tick();
        F.tick = 0.09;
      }
      if (!F.pulling) {
        sprayT -= dt;
        if (sprayT <= 0) {
          sprayT = 0.14;
          splash(f.x, 0.05, f.z, 2, 0.35); // water kicked up as the fish is dragged in
          spawnRipple(f.x, f.z, 0.8, 0.7);
        }
      }
    } else if (F.pulling) {
      dragT -= dt;
      if (dragT <= 0) {
        dragT = 0.12;
        sfx.drag(); // line screaming off the reel
      }
    }

    if (F.tension >= 100) {
      snapLine(f);
      return;
    }

    // fish placement
    const sway = Math.sin(t * 1.3) * (F.pulling ? 0.35 : 0.15) + Math.sin(t * 0.7 + 1) * 0.1;
    const a = F.baseAng + sway * (1 + 6 / Math.max(F.dist, 6));
    f.x = clamp(EYE.x + Math.cos(a) * F.dist, -FISH_X, FISH_X);
    f.z = EYE.z + Math.sin(a) * F.dist;
    let y = -0.3;
    if (F.jumpT >= 0) {
      F.jumpT += dt;
      const u = F.jumpT / 0.7;
      if (u >= 1) {
        F.jumpT = -1;
        splash(f.x, 0.05, f.z, 12, 1);
        spawnRipple(f.x, f.z, 2.2, 1.2);
        sfx.splash();
      } else {
        y = -0.3 + 1.2 * Math.sin(Math.PI * u);
      }
    }
    f.y = y;
    const away = Math.atan2(Math.sin(a), Math.cos(a));
    const desired = F.pulling ? away : away + Math.PI;
    f.heading += wrapAngle(desired - f.heading) * Math.min(1, dt * 5);
    f.wag += dt * (F.pulling ? 22 : 12);
    f.rig.tail.rotation.y = Math.sin(f.wag) * 0.7;
    f.rig.body.rotation.y = Math.sin(f.wag - 0.9) * 0.18;
    f.rig.group.position.set(f.x, f.y, f.z);
    f.rig.group.rotation.y = -f.heading;

    hint(
      F.pulling ? "It's pulling! LET GO!" : "Hold click to reel in",
      F.pulling ? "warn" : "normal",
    );

    if (F.dist <= 2.4) landFish(f);
  }

  function landFish(f: Fish) {
    fight = null;
    phase = "catch";
    f.state = "caught";
    bait.occupant = null;
    bait.active = false;
    line.visible = false;
    bobber.visible = false;
    const idx = fishes.indexOf(f);
    if (idx >= 0) fishes.splice(idx, 1);
    scene.remove(f.rig.group);
    camera.add(f.rig.group);
    const g = f.rig.group;
    const s = Math.min(1.6, 0.85 / f.rig.length);
    g.userData.showScale = s;
    g.scale.setScalar(0.1);
    g.position.set(0, -0.12, -1.15);
    g.rotation.set(0.25, 0.5, -0.15);
    catchFish = f;
    catchT = 0;
    shake = Math.max(shake, 0.35);
    splash(f.x, 0.05, f.z, 16, 1.2);
    spawnRipple(f.x, f.z, 2.5, 1.2);
    sfx.catch();
    hint("");
    cb.onCatch({ species: f.sp, kg: f.kg });
  }

  // tossing the held fish into the tank: turn around, wind up, lob it in an arc
  interface Toss {
    item: TankItem;
    stage: "turn" | "fly";
    t: number;
    start: THREE.Vector3;
    end: THREE.Vector3;
    endAt: { x: number; z: number };
    s0: number;
  }
  let toss: Toss | null = null;
  let turnBackT = 0;
  function startToss(item: TankItem) {
    if (phase !== "catch" || !catchFish || toss || catchAct) return false;
    const endAt = { x: rnd(-1.1, 1.1), z: rnd(-0.35, 0.35) };
    toss = { item, stage: "turn", t: 0, start: new THREE.Vector3(), end: new THREE.Vector3(endAt.x, WATER_TOP, endAt.z), endAt, s0: 1 };
    inner.updateMatrixWorld(true);
    inner.localToWorld(toss.end);
    catchFish.rig.group.scale.setScalar(catchFish.rig.group.userData.showScale as number);
    turnTo = Math.PI;
    hint("");
    return true;
  }
  function updateToss(dt: number) {
    if (!toss || !catchFish) return;
    const g = catchFish.rig.group;
    toss.t += dt;
    if (toss.stage === "turn") {
      // wind up: draw the fish back toward the shoulder while we turn
      const w = Math.min(1, toss.t / 0.5);
      g.position.set(0.18 * w, -0.12 + 0.12 * w, -1.15 + 0.5 * w);
      g.rotation.z = -0.15 + w * 0.6;
      if (Math.abs(wrapAngle(Math.PI - yaw)) < 0.12 || toss.t > 1.1) {
        camera.updateMatrixWorld(true);
        scene.attach(g);
        toss.start.copy(g.position);
        toss.s0 = g.scale.x;
        toss.stage = "fly";
        toss.t = 0;
        swingT = 0.25; // the throwing arm snaps forward
        sfx.tick();
      }
      return;
    }
    const D = 0.85;
    const s = Math.min(1, toss.t / D);
    g.position.lerpVectors(toss.start, toss.end, s);
    g.position.y += 1.1 * 4 * s * (1 - s);
    g.rotation.x += dt * 5;
    g.rotation.z += dt * 9;
    g.scale.setScalar(toss.s0 * (1 - 0.5 * s));
    catchFish.rig.tail.rotation.y = Math.sin(toss.t * 30) * 0.5;
    if (s >= 1) {
      const { item, endAt } = toss;
      toss = null;
      scene.remove(g);
      disposeObject(g);
      catchFish = null;
      phase = "idle";
      addTankFish(item, true, endAt); // splashes in and starts swimming
      spawnFish(true);
      cb.onCatchDismiss();
      cb.onTossLanded(item.id);
      turnBackT = 1.8; // let them watch it swim, then turn back to the pond
    }
  }

  // resolving a catch: it is never dismissed by a click — only keep (toss), sell or release
  let catchAct: { kind: "sell" | "release"; t: number; coins: boolean; start: THREE.Vector3; end: THREE.Vector3; s0: number } | null = null;
  function startCatchAct(kind: "sell" | "release") {
    if (phase !== "catch" || !catchFish || toss || catchAct) return false;
    const g = catchFish.rig.group;
    g.scale.setScalar(g.userData.showScale as number);
    catchAct = { kind, t: 0, coins: false, start: new THREE.Vector3(), end: new THREE.Vector3(), s0: 1 };
    if (kind === "release") {
      camera.updateMatrixWorld(true);
      scene.attach(g);
      catchAct.start.copy(g.position);
      catchAct.s0 = g.scale.x;
      const fwd = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
      catchAct.end.set(EYE.x + fwd.x * 5, 0.02, EYE.z + fwd.z * 5);
      swingT = 0.25;
      sfx.tick();
    }
    return true;
  }
  function finishCatch() {
    const f = catchFish;
    if (!f) return;
    f.rig.group.parent?.remove(f.rig.group);
    disposeObject(f.rig.group);
    catchFish = null;
    catchAct = null;
    phase = "idle";
    spawnFish(true);
    cb.onCatchDismiss();
    hint("Hold click to charge — release to cast");
  }
  function updateCatchAct(dt: number) {
    if (!catchAct || !catchFish) return;
    const A = catchAct;
    const g = catchFish.rig.group;
    A.t += dt;
    if (A.kind === "release") {
      const D = 0.9;
      const s = Math.min(1, A.t / D);
      g.position.lerpVectors(A.start, A.end, s);
      g.position.y += 1.0 * 4 * s * (1 - s);
      g.rotation.x += dt * 4;
      g.rotation.z += dt * 7;
      g.scale.setScalar(A.s0 * (1 - 0.35 * s));
      catchFish.rig.tail.rotation.y = Math.sin(A.t * 30) * 0.5;
      if (s >= 1) {
        splash(A.end.x, 0.05, A.end.z, 14, 1);
        spawnRipple(A.end.x, A.end.z, 2.2, 1.2);
        sfx.splash();
        finishCatch();
      }
      return;
    }
    // sell: shudder gold, pop, coins fly to the player
    if (A.t < 0.55) {
      const k = A.t / 0.55;
      g.traverse((o) => {
        const mat = (o as THREE.Mesh).material as THREE.MeshLambertMaterial | undefined;
        if (mat?.emissive) mat.emissive.copy(_gold).multiplyScalar(0.25 + 0.55 * k);
      });
      g.position.x = Math.sin(A.t * 60) * 0.02 * k;
      g.scale.setScalar((g.userData.showScale as number) * (1 + 0.15 * k));
    } else if (A.t < 0.95) {
      if (!A.coins) {
        A.coins = true;
        const wp = new THREE.Vector3();
        g.getWorldPosition(wp);
        spawnCoins(wp, 8);
        sfx.coin();
      }
      const k = (A.t - 0.55) / 0.4;
      g.scale.setScalar((g.userData.showScale as number) * 1.15 * (1 - k));
      g.rotation.y += dt * 18;
    } else {
      g.visible = false;
    }
    if (A.t > 1.7) {
      finishCatch();
      cb.onSellDone("catch");
    }
  }

  // ---------------------------------------------------------------- input
  function onPress(down: boolean) {
    if (!isActive()) return;
    if (down) {
      if (inputLock || pressed) return;
      pressed = true;
      switch (phase) {
        case "idle":
          if (!isFacingTank()) startCharge();
          break;
        case "waiting":
          reelArmed = true; // hold = drag the bait toward you
          bait.kick = 0.12; // a little tug on the float
          spawnRipple(bait.x, bait.z, 0.7, 0.8);
          sfx.tick();
          break;
        case "bite":
          hook();
          break;
        case "catch":
          break; // a click must never lose the fish — use K / F / R
        default:
          break;
      }
    } else {
      pressed = false;
      reelArmed = false;
      inputLock = false;
      if (phase === "charging") doCast();
    }
  }

  /** Lift the bait out of the water right away (Q or right-click). */
  function pickUp() {
    if (!isActive() || phase !== "waiting") return;
    const f = bait.occupant;
    if (f && f.state !== "take") {
      cb.onToast("You pulled the line in — the fish swam off.");
      releaseBait(f, 8);
    }
    startRetrieve();
  }

  const onMouseDown = (e: MouseEvent) => {
    if (e.button === 0) onPress(true);
    else if (e.button === 2) pickUp();
  };
  const onMouseUp = (e: MouseEvent) => {
    if (e.button === 0) onPress(false);
  };
  const onMouseMove = (e: MouseEvent) => {
    if (locked || fallback) {
      yaw -= e.movementX * 0.0022;
      pitch -= e.movementY * 0.0022;
    }
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.code === "Space") {
      e.preventDefault();
      if (!e.repeat) onPress(true);
    } else if (e.code === "KeyQ") {
      if (!e.repeat) pickUp();
    } else keys.add(e.code);
  };
  const onKeyUp = (e: KeyboardEvent) => {
    if (e.code === "Space") onPress(false);
    else keys.delete(e.code);
  };
  const onLockChange = () => {
    locked = document.pointerLockElement === canvas;
    if (locked) everLocked = true;
    if (!locked && pressed) onPress(false);
    cb.onActiveChange(isActive());
  };

  document.addEventListener("mousedown", onMouseDown);
  document.addEventListener("mouseup", onMouseUp);
  document.addEventListener("mousemove", onMouseMove);
  document.addEventListener("keydown", onKeyDown);
  document.addEventListener("keyup", onKeyUp);
  document.addEventListener("pointerlockchange", onLockChange);

  let fallbackTimer: number | undefined;
  function requestLock() {
    ensureAudio();
    try {
      void (canvas.requestPointerLock() as unknown as Promise<void> | undefined)?.catch?.(() => {});
    } catch {
      /* ignored; fallback below */
    }
    window.clearTimeout(fallbackTimer);
    fallbackTimer = window.setTimeout(() => {
      if (!locked && !everLocked) {
        fallback = true;
        cb.onActiveChange(true);
      }
    }, 500);
  }

  // ---------------------------------------------------------------- resize
  const ro = new ResizeObserver(() => {
    const w = container.clientWidth;
    const h = container.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  });
  ro.observe(container);

  // ---------------------------------------------------------------- per-frame
  function updateRod(dt: number) {
    let target = ROD_BASE;
    let bend = 0.03;
    if (phase === "charging") target = ROD_BASE + 0.2 + power * 0.65;
    else if (swingT > 0) target = ROD_BASE - 0.5;
    else if (phase === "fight" && fight) {
      target = ROD_BASE + 0.22 + Math.sin(t * 24) * 0.012 * (fight.tension / 100);
      bend = 0.1 + 0.55 * (fight.tension / 100);
      if (pressed && !fight.pulling) target += Math.sin(crankAngle * 0.35) * 0.03; // pumping the rod while winding
    } else if (phase === "bite") {
      target = ROD_BASE + 0.07 + Math.sin(t * 30) * 0.02;
      bend = 0.25;
    } else if (phase === "waiting") {
      target = ROD_BASE + (bait.moving ? 0.14 : 0.05);
      if (bait.moving) bend = 0.16;
    }
    if (swingT > 0) bend = 0.35;
    swingT = Math.max(0, swingT - dt);
    // the fish surging: the rod is yanked forward and down, swings toward it, and bows deeply
    const pulling = phase === "fight" && !!fight && fight.pulling;
    tug += ((pulling ? 1 : 0) - tug) * (1 - Math.exp(-dt * (pulling ? 14 : 6)));
    let bearing = 0;
    if (phase === "fight" && fight) {
      const dx = fight.fish.x - EYE.x;
      const dz = fight.fish.z - EYE.z;
      bearing = Math.atan2(dx * Math.cos(yaw) - dz * Math.sin(yaw), -dx * Math.sin(yaw) - dz * Math.cos(yaw));
    }
    tugYaw += (clamp(bearing, -1, 1) * 0.3 * (phase === "fight" ? 1 : 0) - tugYaw) * (1 - Math.exp(-dt * 5));
    bend += 0.55 * tug;
    target -= 0.16 * tug;
    target += Math.sin(t * 22) * 0.018 * tug;
    rodPitch += (target - rodPitch) * (1 - Math.exp(-dt * (swingT > 0 ? 30 : 10)));
    rodRoot.rotation.x = rodPitch;
    rodRoot.rotation.y = 0.04 - tugYaw;
    rodRoot.position.x = ROD_POS.x + tugYaw * 0.12;
    rodRoot.position.y = ROD_POS.y - rodHide * 1.3 - 0.035 * tug + Math.sin(t * 30) * 0.004 * tug;
    rodRoot.position.z = ROD_POS.z - 0.06 * tug;
    if (pulling) shake = Math.max(shake, 0.18);
    seg1.rotation.x = -bend * 0.25;
    seg2.rotation.x = -bend * 0.4;
    seg3.rotation.x = -bend * 0.5;
    const reeling = (phase === "fight" && pressed) || bait.moving || phase === "retrieving";
    if (reeling) crankAngle -= dt * (phase === "fight" ? 17 : 13);
    crank.rotation.x = crankAngle;
    rotor.rotation.z = -crankAngle * 2.4; // rotor whirls faster than the crank (gear ratio, eased for the eye)
    reelHandAmt += ((reeling ? 1 : 0) - reelHandAmt) * (1 - Math.exp(-dt * 12));
    reelHand.visible = reelHandAmt > 0.03;
    if (reelHand.visible) {
      // follow the knob around its circle; slide in from the lower left when it starts
      const ky = CRANK_R * Math.cos(crankAngle);
      const kz = CRANK_R * Math.sin(crankAngle);
      const k = 1 - reelHandAmt;
      reelHand.position.set(crank.position.x - 0.03 - k * 0.25, crank.position.y + ky - k * 0.18, crank.position.z + kz + k * 0.12);
      reelHand.rotation.x = -Math.sin(crankAngle) * 0.18;
    }
    const tens = phase === "fight" && fight ? fight.tension / 100 : 0;
    rodRoot.rotation.z = tens > 0.6 ? Math.sin(t * 55) * 0.014 * ((tens - 0.6) / 0.4) : 0;
  }

  const endPoint = new THREE.Vector3();
  function updateLine() {
    if (!line.visible) return;
    camera.updateMatrixWorld(true);
    tip.getWorldPosition(tipPos);
    let sag = 0.5;
    if (phase === "casting") sag = 0.25;
    else if (phase === "waiting" || phase === "bite") sag = bait.moving ? 0.22 : 0.9;
    else if (phase === "retrieving") sag = 0.4;
    else if (phase === "fight" && fight) {
      const f = fight.fish;
      endPoint.set(f.x, Math.min(f.y + 0.1, 0.1), f.z);
      sag = 0.05 + (1 - fight.tension / 100) * 0.7;
    }
    if (phase !== "fight") endPoint.set(bobber.position.x, bobber.position.y + 0.16, bobber.position.z);
    // taut line glows warmer as it nears snapping, and hums
    const tens = phase === "fight" && fight ? Math.min(1, fight.tension / 100) : bait.moving ? 0.2 : 0;
    const hot = Math.max(0, tens - 0.55);
    (line.material as THREE.LineBasicMaterial).color.setRGB(1, Math.max(0.2, 1 - hot * 3.2), Math.max(0.15, 1 - hot * 4));
    const vib = tens > 0.6 ? (tens - 0.6) * 0.12 : 0;
    for (let i = 0; i < LINE_PTS; i++) {
      const s = i / (LINE_PTS - 1);
      let y = tipPos.y + (endPoint.y - tipPos.y) * s - sag * 4 * s * (1 - s) + Math.sin(s * Math.PI) * Math.sin(t * 70 + i * 0.9) * vib;
      if (phase !== "fight" && s > 0.3) y = Math.max(y, 0.04);
      linePos[i * 3] = tipPos.x + (endPoint.x - tipPos.x) * s;
      linePos[i * 3 + 1] = y;
      linePos[i * 3 + 2] = tipPos.z + (endPoint.z - tipPos.z) * s;
    }
    lineGeo.attributes.position.needsUpdate = true;
  }

  function updatePhase(dt: number) {
    switch (phase) {
      case "idle":
        hint(isFacingTank() ? "Your aquarium — look at a fish: F sell · R release · T back to the pond" : "Hold click to charge — release to cast");
        break;
      case "charging":
        power = Math.min(1, power + dt / 1.3);
        break;
      case "casting": {
        const F = flight!;
        F.u = Math.min(1, F.u + dt / F.dur);
        const u = F.u;
        bobber.position.set(
          F.from.x + (F.tx - F.from.x) * u,
          F.from.y * (1 - u) + Math.sin(Math.PI * u) * F.arc,
          F.from.z + (F.tz - F.from.z) * u,
        );
        if (u >= 1) {
          flight = null;
          bait.active = true;
          bait.settled = 0;
          phase = "waiting";
          splash(F.tx, 0.05, F.tz, 14, 0.9);
          spawnRipple(F.tx, F.tz, 2.4, 1.5);
          spawnRipple(F.tx, F.tz, 1.4, 1.0);
          sfx.splash();
          hint("Waiting for a bite…");
        }
        break;
      }
      case "waiting": {
        const dx = EYE.x - bait.x;
        const dz = EYE.z - bait.z;
        const dist = Math.hypot(dx, dz) || 1;
        const atDock = bait.z > 0.9 && Math.abs(bait.x) < 1.7; // don't drag the float onto the planks
        if (pressed && reelArmed) {
          if (dist <= 3.2 || atDock) {
            startRetrieve(); // bait reached you: lift it out
            break;
          }
          const sp = 1.7 * up.rod; // a better rod drags the bait faster
          bait.x += (dx / dist) * sp * dt;
          bait.z += (dz / dist) * sp * dt;
          bait.moving = true;
          bait.moveT += dt;
          bait.settled = 0;
          wakeT -= dt;
          if (wakeT <= 0) {
            wakeT = 0.17;
            spawnRipple(bait.x, bait.z, 0.9, 0.9); // wake behind the float
            splash(bait.x, 0.04, bait.z, 1, 0.25);
          }
          reelTick -= dt;
          if (reelTick <= 0) {
            sfx.tick();
            reelTick = 0.09;
          }
          hint("Reeling the bait in — fish may chase it. Let go to let it settle.");
        } else {
          bait.moving = false;
          bait.moveT = 0;
          bait.settled += dt;
          hint("Waiting for a bite… hold click to drag the bait · Q to pick up");
        }
        break;
      }
      case "bite":
        break;
      case "fight":
        updateFight(dt);
        break;
      case "retrieving": {
        const R = retr!;
        R.t += dt;
        const u = Math.min(1, R.t / 0.55);
        camera.updateMatrixWorld(true);
        tip.getWorldPosition(tipPos);
        bobber.position.set(
          R.from.x + (tipPos.x - R.from.x) * u,
          R.from.y + (tipPos.y - R.from.y) * u + Math.sin(Math.PI * u) * 1.0,
          R.from.z + (tipPos.z - R.from.z) * u,
        );
        if (u >= 1) {
          retr = null;
          phase = "idle";
          bobber.visible = false;
          line.visible = false;
        }
        break;
      }
      case "catch": {
        if (!catchFish || catchAct || (toss && toss.stage === "fly")) break;
        if (toss) break;
        catchT += dt;
        const g = catchFish.rig.group;
        const sc = (g.userData.showScale as number) * Math.min(1, 0.1 + catchT * 4);
        g.scale.setScalar(sc);
        const flop = Math.sin(catchT * 11) * 0.18 * Math.exp(-catchT * 0.9);
        g.rotation.z = -0.15 + flop;
        g.rotation.y = 0.5 + Math.sin(catchT * 0.8) * 0.25;
        g.position.y = -0.12 + Math.sin(catchT * 2) * 0.02;
        catchFish.rig.tail.rotation.y = Math.sin(catchT * 14) * 0.5 * Math.exp(-catchT * 0.7);
        break;
      }
    }
  }

  function updateBobber(dt: number) {
    if (phase !== "waiting" && phase !== "bite") return;
    bait.kick *= Math.exp(-dt * 5);
    bait.sink += (bait.sinkTarget - bait.sink) * Math.min(1, dt * 10);
    const jitter = phase === "bite" ? Math.sin(t * 40) * 0.02 : 0;
    bobber.position.set(
      bait.x + jitter,
      waveH(bait.x, bait.z, t) + (bait.moving ? 0.035 * Math.sin(t * 14) - 0.02 : 0.02 * Math.sin(t * 3)) - bait.sink - bait.kick,
      bait.z,
    );
  }

  // ---------------------------------------------------------------- loop
  let raf = 0;
  let last = performance.now();
  const meters: Meters = { power: null, tension: null, dist: 0, pulling: false };

  function frame(now: number) {
    raf = requestAnimationFrame(frame);
    const dt = Math.max(0, Math.min((now - last) / 1000, 0.05)); // never negative: the first rAF timestamp can precede `last`
    last = now;
    t += dt;
    const gdt = isActive() || phase === "idle" || phase === "catch" ? dt : 0;

    if (keys.has("ArrowLeft")) yaw += dt * 1.6;
    if (keys.has("ArrowRight")) yaw -= dt * 1.6;
    if (keys.has("ArrowUp")) pitch += dt * 1.2;
    if (keys.has("ArrowDown")) pitch -= dt * 1.2;

    // walk along the dock (W A S D, hold Shift to hurry) — not while a fish is on the line
    let ix = 0;
    let iz = 0;
    if (isActive() && phase !== "fight") {
      if (keys.has("KeyW")) iz += 1;
      if (keys.has("KeyS")) iz -= 1;
      if (keys.has("KeyD")) ix += 1;
      if (keys.has("KeyA")) ix -= 1;
    }
    const len = Math.hypot(ix, iz) || 1;
    const spd = keys.has("ShiftLeft") || keys.has("ShiftRight") ? WALK.run : WALK.speed;
    // forward = (-sin yaw, -cos yaw), right = (cos yaw, -sin yaw)
    const wantX = ((-Math.sin(yaw) * iz + Math.cos(yaw) * ix) / len) * spd * (ix || iz ? 1 : 0);
    const wantZ = ((-Math.cos(yaw) * iz - Math.sin(yaw) * ix) / len) * spd * (ix || iz ? 1 : 0);
    const ease = 1 - Math.exp(-dt * 10);
    vx += (wantX - vx) * ease;
    vz += (wantZ - vz) * ease;
    const visited = spot !== null ? SITES[spot] : undefined;
    if (visited) {
      // another player's pier: same size as the home one, clamped in that pier's own frame
      EYE.x += vx * dt;
      EYE.z += vz * dt;
      const l = worldToSite(visited, EYE.x, EYE.z);
      const w = siteToWorld(visited, clamp(l.lx, WALK.minX, WALK.maxX), clamp(l.lz, WALK.minZ - 8, WALK.maxZ - 8));
      EYE.x = w.x;
      EYE.z = w.z;
    } else {
      EYE.x = clamp(EYE.x + vx * dt, WALK.minX, WALK.maxX);
      EYE.z = clamp(EYE.z + vz * dt, WALK.minZ, WALK.maxZ);
    }
    const moving = Math.hypot(vx, vz);
    walkT += dt * moving * 2.6;
    if (turnTo !== null) {
      const d = wrapAngle(turnTo - yaw);
      yaw += d * (1 - Math.exp(-dt * 6));
      if (Math.abs(d) < 0.02) {
        yaw = turnTo;
        turnTo = null;
      }
    }
    yaw = wrapAngle(yaw);
    pitch = clamp(pitch, -1.0, 0.7);
    camera.position.set(EYE.x, EYE.y + Math.sin(t * 1.2) * 0.01 + Math.sin(walkT * 3) * 0.02 * Math.min(1, moving), EYE.z);
    shake *= Math.exp(-dt * 6);
    if (phase === "fight" && fight && fight.tension > 85) shake = Math.max(shake, ((fight.tension - 85) / 15) * 0.8);
    camera.rotation.set(pitch + (Math.random() - 0.5) * shake * 0.03, yaw + (Math.random() - 0.5) * shake * 0.03, 0);

    world.update(t, dt);
    const tuck = isFacingTank() && phase !== "catch" && phase !== "fight" ? 1 : 0;
    rodHide += (tuck - rodHide) * (1 - Math.exp(-dt * 12));
    rodRoot.visible = rodHide < 0.6;
    updateRod(dt);
    for (const f of fishes) if (f.state !== "hooked") updateFish(f, gdt);
    updatePhase(gdt);
    updateBobber(gdt);
    updateRodLine();
    updateLine();
    updateTank(dt);
    updateSell(dt);
    peers.update(dt, camera.position);
    poseT += dt;
    if (poseT > 0.2) {
      poseT = 0;
      const s = spot !== null ? SITES[spot] : undefined;
      if (s) {
        const l = worldToSite(s, EYE.x, EYE.z);
        cb.onPose({ site: spot, ox: l.lx, oz: l.lz, yaw: yaw - s.phi });
      } else {
        cb.onPose({ site: null, ox: EYE.x, oz: EYE.z - 8, yaw });
      }
    }
    updateCatchAct(dt);
    updateToss(dt);
    if (turnBackT > 0) {
      turnBackT -= dt;
      if (turnBackT <= 0 && isFacingTank() && phase === "idle") turnTo = 0;
    }

    for (const r of ripples) {
      if (!r.on) continue;
      r.t += dt;
      const s = r.t / r.life;
      if (s >= 1) {
        r.on = false;
        r.mesh.visible = false;
        continue;
      }
      r.mesh.scale.setScalar(0.1 + r.maxR * (1 - (1 - s) * (1 - s)));
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = 0.6 * (1 - s);
    }
    for (const d of drops) {
      if (!d.on) continue;
      d.v.y -= 14 * dt;
      d.mesh.position.addScaledVector(d.v, dt);
      if (d.mesh.position.y < 0) {
        d.on = false;
        d.mesh.visible = false;
      }
    }

    meters.power = phase === "charging" ? power : null;
    meters.tension = phase === "fight" && fight ? fight.tension : null;
    meters.dist = fight ? fight.dist : 0;
    meters.pulling = !!fight && fight.pulling;
    cb.onMeters(meters);

    renderer.render(scene, camera);
  }
  raf = requestAnimationFrame(frame);

  return {
    requestLock,
    setMuted(m: boolean) {
      muted = m;
    },
    setUpgrades(u) {
      Object.assign(up, u);
    },
    setAquarium(items, capacity) {
      const ids = new Set(items.map((i) => i.id));
      for (const f of [...tankFish]) if (!ids.has(f.id) && !f.leaving) removeTankFish(f);
      const have = new Set(tankFish.map((f) => f.id));
      for (const it of items) if (!have.has(it.id)) addTankFish(it, tankReady); // new catches drop in from the top
      tankReady = true;
      drawPlaque(items.length, capacity);
    },
    tossToTank: startToss,
    sellTankFish,
    sellCatch: () => startCatchAct("sell"),
    releaseCatch: () => startCatchAct("release"),
    setPeers(list, mySite) {
      lastPeers = list;
      peers.set(list, mySite);
      if (spot !== null && !list.some((p) => p.site === spot)) {
        goHome(); // the host left
        cb.onToast("The angler you were visiting left the lake.");
      }
    },
    visitPeer,
    goHome,
    toggleAquariumView() {
      if (spot !== null) return; // the aquarium stays at your own pier
      turnTo = Math.cos(yaw) < 0 ? 0 : Math.PI;
    },
    dispose() {
      peers.dispose();
      cancelAnimationFrame(raf);
      window.clearTimeout(fallbackTimer);
      ro.disconnect();
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("mouseup", onMouseUp);
      document.removeEventListener("mousemove", onMouseMove);
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("keyup", onKeyUp);
      document.removeEventListener("pointerlockchange", onLockChange);
      if (document.pointerLockElement === canvas) document.exitPointerLock();
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh && !(o as THREE.Line).isLine) return;
        const mesh = o as THREE.Mesh;
        if (!mesh.geometry.userData.shared) mesh.geometry.dispose();
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        mats.forEach((mm) => mm.dispose());
      });
      renderer.dispose();
      void audio?.close();
      canvas.remove();
    },
  };
}
