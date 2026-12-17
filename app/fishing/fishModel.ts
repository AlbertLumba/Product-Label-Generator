import * as THREE from "three";
import type { Species } from "./species";

export interface FishRig {
  group: THREE.Group;
  body: THREE.Group;
  tail: THREE.Group;
  length: number;
}

const SPHERE = new THREE.SphereGeometry(0.5, 20, 14);
SPHERE.userData.shared = true;

const lambert = (color: number) => new THREE.MeshLambertMaterial({ color });
const finMat = (color: number) =>
  new THREE.MeshLambertMaterial({ color, transparent: true, opacity: 0.88, side: THREE.DoubleSide, depthWrite: false });

function ellipsoid(mat: THREE.Material, sx: number, sy: number, sz: number, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(SPHERE, mat);
  m.scale.set(sx, sy, sz);
  m.position.set(x, y, z);
  return m;
}

function buildBoot(body: THREE.Group, L: number) {
  const brown = lambert(0x5a3a22);
  const dark = lambert(0x2a1a10);
  const foot = new THREE.Mesh(new THREE.BoxGeometry(L * 0.7, L * 0.22, L * 0.3), brown);
  foot.position.set(L * 0.12, 0, 0);
  const sole = new THREE.Mesh(new THREE.BoxGeometry(L * 0.74, L * 0.06, L * 0.32), dark);
  sole.position.set(L * 0.12, -L * 0.12, 0);
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(L * 0.16, L * 0.18, L * 0.5, 12), brown);
  shaft.position.set(-L * 0.12, L * 0.28, 0);
  body.add(foot, sole, shaft);
}

/**
 * Ranchu (per the turnaround reference): egg-shaped body with a dark charcoal back and orange belly,
 * a red lumpy head hood (wen) with cheek bulges, no dorsal fin, small orange-grey paired fins and a
 * short, drooping two-lobed tail.
 */
function buildRanchu(sp: Species, group: THREE.Group, body: THREE.Group, tail: THREE.Group, L: number) {
  const H = L * sp.height;
  const W = L * sp.width;
  const back = lambert(0x35353d);
  const belly = lambert(0xf28a1e);
  const hood = lambert(0xe8381c);
  const hood2 = lambert(0xf0562a);
  const face = lambert(0xf4a050);
  const finDark = finMat(0x4a4a54);
  const finOrange = finMat(0xe8802a);

  // egg body: dark upper half, orange lower half
  body.add(ellipsoid(belly, L * 0.9, H, W * 1.0, -L * 0.04, 0, 0));
  body.add(ellipsoid(back, L * 0.92, H * 0.66, W * 0.98, -L * 0.07, H * 0.2, 0));
  body.add(ellipsoid(back, L * 0.6, H * 0.5, W * 0.9, -L * 0.2, H * 0.28, 0)); // arched hump behind the head

  // head hood: central crown plus lumpy cheeks
  body.add(ellipsoid(hood, L * 0.3, H * 0.52, W * 0.72, L * 0.3, H * 0.1, 0));
  body.add(ellipsoid(hood2, L * 0.24, H * 0.34, W * 0.5, L * 0.34, H * 0.34, 0)); // crown
  for (const s of [-1, 1]) {
    body.add(ellipsoid(hood2, L * 0.22, H * 0.34, W * 0.3, L * 0.34, -H * 0.02, s * W * 0.34)); // cheek bulges
    body.add(ellipsoid(hood, L * 0.16, H * 0.2, W * 0.2, L * 0.4, H * 0.2, s * W * 0.2));
  }
  body.add(ellipsoid(face, L * 0.18, H * 0.3, W * 0.5, L * 0.4, -H * 0.14, 0)); // pale chin / mouth area

  // eyes: set on the sides, ringed in gold
  const ring = lambert(0xe8c070);
  const eyeMat = lambert(0x0a0a0a);
  const ed = Math.max(0.06, H * 0.12);
  for (const s of [-1, 1]) {
    body.add(ellipsoid(ring, ed * 1.5, ed * 1.5, ed * 1.1, L * 0.38, H * 0.12, s * W * 0.43));
    body.add(ellipsoid(eyeMat, ed, ed, ed, L * 0.385, H * 0.12, s * W * 0.47));
  }

  // pectoral fins (orange) low behind the head, pelvic fins (grey) under the belly
  for (const s of [-1, 1]) {
    const shp = new THREE.Shape();
    shp.absellipse(-L * 0.1, 0, L * 0.1, L * 0.045, 0, Math.PI * 2, false, 0);
    const mesh = new THREE.Mesh(new THREE.ShapeGeometry(shp), finOrange);
    mesh.rotation.x = -Math.PI / 2;
    const holder = new THREE.Group();
    holder.position.set(L * 0.2, -H * 0.25, s * W * 0.46);
    holder.rotation.y = -s * 0.8;
    holder.add(mesh);
    body.add(holder);

    const pv = new THREE.Mesh(new THREE.ShapeGeometry(shp), finDark);
    pv.rotation.x = -Math.PI / 2;
    const ph = new THREE.Group();
    ph.position.set(-L * 0.12, -H * 0.46, s * W * 0.22);
    ph.rotation.y = -s * 0.5;
    ph.add(pv);
    body.add(ph);
  }

  // short, drooping two-lobed tail in smoky grey-black
  tail.position.x = -L * 0.44;
  const T = L * 0.55;
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.quadraticCurveTo(-T * 0.5, T * 0.55, -T, T * 0.5);
  shape.quadraticCurveTo(-T * 0.7, T * 0.1, -T * 0.82, 0);
  shape.quadraticCurveTo(-T * 0.7, -T * 0.1, -T, -T * 0.5);
  shape.quadraticCurveTo(-T * 0.5, -T * 0.55, 0, 0);
  const tailGeo = new THREE.ShapeGeometry(shape);
  const t1 = new THREE.Mesh(tailGeo, finDark);
  t1.rotation.x = 0.7;
  const t2 = new THREE.Mesh(tailGeo, finDark);
  t2.rotation.x = -0.7;
  tail.add(t1, t2);
  body.add(tail);
  group.userData.ranchu = true;
}

/**
 * Builds a stylised fish. The head points toward local +X, the tail trails toward -X.
 */
export function buildFish(sp: Species, sizeMul: number): FishRig {
  const group = new THREE.Group();
  const body = new THREE.Group();
  const tail = new THREE.Group();
  group.add(body);
  const L = sp.len * sizeMul;

  if (sp.boot) {
    buildBoot(body, L);
    return { group, body, tail, length: L };
  }

  if (sp.id === "ranchu") {
    buildRanchu(sp, group, body, tail, L);
    return { group, body, tail, length: L };
  }

  const H = L * sp.height;
  const W = L * sp.width;
  const mBody = lambert(sp.color);
  const mBelly = lambert(sp.belly);
  const mFin = finMat(sp.fin);

  body.add(ellipsoid(mBody, L, H, W));
  body.add(ellipsoid(mBelly, L * 0.96, H * 0.62, W * 0.92, 0, -H * 0.22, 0));

  if (sp.patches !== undefined) {
    const mp = lambert(sp.patches);
    [-0.27, -0.05, 0.17].forEach((fx, i) => {
      const x = fx * L;
      const top = 0.5 * H * Math.sqrt(Math.max(0, 1 - (x / (0.5 * L)) ** 2));
      body.add(ellipsoid(mp, L * 0.2, H * 0.2, W * 0.45, x, top - H * 0.02, (i % 2 ? 1 : -1) * W * 0.08));
    });
  }

  if (sp.stripe !== undefined) {
    const ms = lambert(sp.stripe);
    for (const s of [-1, 1]) body.add(ellipsoid(ms, L * 0.78, H * 0.1, W * 0.1, 0, H * 0.02, s * W * 0.47));
  }

  if (sp.hump !== undefined) {
    body.add(ellipsoid(lambert(sp.hump), L * 0.3, H * 0.36, W * 0.78, L * 0.3, H * 0.3, 0));
  }

  // eyes
  const eyeMat = lambert(0x0a0a0a);
  const ed = Math.max(0.07, H * 0.2);
  for (const s of [-1, 1]) body.add(ellipsoid(eyeMat, ed, ed, ed, L * 0.36, H * 0.1, s * W * 0.36));

  if (sp.snout) {
    const geo = new THREE.ConeGeometry(H * 0.2, L * 0.22, 10);
    geo.rotateZ(-Math.PI / 2);
    geo.translate(L * 0.5, 0, 0);
    body.add(new THREE.Mesh(geo, mBody));
  }

  if (sp.whiskers) {
    const wm = lambert(0x333333);
    for (const s of [-1, 1]) {
      for (const k of [0.35, 0.9]) {
        const geo = new THREE.CylinderGeometry(0.012, 0.006, L * 0.28, 5);
        geo.rotateZ(Math.PI / 2);
        geo.translate(L * 0.14, 0, 0);
        const w = new THREE.Mesh(geo, wm);
        w.position.set(L * 0.46, -H * 0.1, s * W * 0.3);
        w.rotation.y = -s * k * 0.6;
        body.add(w);
      }
    }
  }

  // tail (tilted so it is visible from above)
  tail.position.x = -L * 0.46;
  const T = L * sp.tailSize;
  const shape = new THREE.Shape();
  if (sp.tail === "fork") {
    shape.moveTo(0, 0);
    shape.lineTo(-T, T * 0.55);
    shape.lineTo(-T * 0.7, 0);
    shape.lineTo(-T, -T * 0.55);
    shape.closePath();
  } else {
    shape.absellipse(-T * 0.5, 0, T * 0.5, sp.tail === "fan" ? T * 0.7 : T * 0.45, 0, Math.PI * 2, false, 0);
  }
  const tailGeo = new THREE.ShapeGeometry(shape);
  const t1 = new THREE.Mesh(tailGeo, mFin);
  t1.rotation.x = 0.9;
  tail.add(t1);
  if (sp.tail === "fan") {
    const t2 = new THREE.Mesh(tailGeo, mFin);
    t2.rotation.x = -0.9;
    tail.add(t2);
  }
  body.add(tail);

  if (!sp.noDorsal) {
    const d = new THREE.Shape();
    const dh = H * (sp.bigFins ? 0.9 : 0.38);
    d.moveTo(L * 0.22, 0);
    d.lineTo(-L * 0.05, dh);
    d.lineTo(-L * 0.28, 0);
    d.closePath();
    const dm = new THREE.Mesh(new THREE.ShapeGeometry(d), mFin);
    dm.position.y = H * 0.46;
    body.add(dm);
  }

  // pectoral fins
  const pf = sp.bigFins ? 2 : 1;
  for (const s of [-1, 1]) {
    const shp = new THREE.Shape();
    shp.absellipse(-L * 0.07 * pf, 0, L * 0.08 * pf, L * 0.04 * pf, 0, Math.PI * 2, false, 0);
    const mesh = new THREE.Mesh(new THREE.ShapeGeometry(shp), mFin);
    mesh.rotation.x = -Math.PI / 2;
    const holder = new THREE.Group();
    holder.position.set(L * 0.2, -H * 0.15, s * W * 0.45);
    holder.rotation.y = -s * 0.7;
    holder.add(mesh);
    body.add(holder);
  }

  return { group, body, tail, length: L };
}

export function disposeObject(root: THREE.Object3D) {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (!mesh.geometry.userData.shared) mesh.geometry.dispose();
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    mats.forEach((m) => m.dispose());
  });
}
