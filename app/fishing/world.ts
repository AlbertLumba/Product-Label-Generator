import * as THREE from "three";

export const DECK_Y = 0.4;

/** Height of the water surface at a world position. Shared by water mesh, bobber and ripples. */
export function waveH(x: number, z: number, t: number): number {
  return (
    0.035 * Math.sin(x * 0.6 + t * 1.3) +
    0.03 * Math.sin(z * 0.8 - t * 1.1) +
    0.02 * Math.sin((x + z) * 1.3 + t * 2.0)
  );
}

/**
 * The lake is an irregular, natural-looking basin (not a rectangle): a big ellipse whose shoreline is
 * pushed in and out by a few low-frequency waves, forming coves and points. The dock end of the south
 * shore is kept untouched so the player's pier and the aquarium behind it always sit on straight land.
 */
export const LAKE = { cx: 0, cz: -32, rx: 70, rz: 40 };
const wrapA = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
function lakeMul(th: number): number {
  const n =
    0.1 * Math.sin(2 * th + 0.8) + 0.08 * Math.sin(3 * th + 2.1) + 0.06 * Math.sin(5 * th + 4.0) + 0.035 * Math.sin(8 * th + 1.3);
  const d = wrapA(th - Math.PI / 2);
  return 1 + n * (1 - Math.exp(-(d * d) / 0.08));
}
/** shoreline point at ellipse angle th; `inset` pulls it toward the middle of the lake (world units) */
export function lakeEdge(th: number, inset = 0): { x: number; z: number } {
  const m = lakeMul(th);
  const x = LAKE.cx + LAKE.rx * m * Math.cos(th);
  const z = LAKE.cz + LAKE.rz * m * Math.sin(th);
  if (!inset) return { x, z };
  const dx = LAKE.cx - x;
  const dz = LAKE.cz - z;
  const l = Math.hypot(dx, dz) || 1;
  return { x: x + (dx / l) * inset, z: z + (dz / l) * inset };
}
/** is (x, z) open water, at least `margin` units from the shore? */
export function inLake(x: number, z: number, margin = 0): boolean {
  const u = (x - LAKE.cx) / LAKE.rx;
  const v = (z - LAKE.cz) / LAKE.rz;
  return Math.hypot(u, v) < lakeMul(Math.atan2(v, u)) - margin / 45;
}

/**
 * A "place" is a pier reaching into the lake from the shore, with an aquarium on the land behind it —
 * exactly like the local player's own pier. Other players get one each, spaced around the shoreline.
 * Local coordinates: the origin is the shore point, local -z points out over the water, local +z is land.
 * `phi` rotates local space into world space (the home pier is the identity: shore at z = 8, phi = 0).
 */
export interface Site {
  x: number;
  z: number;
  phi: number;
}
export const HOME_SITE: Site = { x: 0, z: 8, phi: 0 };
const SITE_ANGLES = [1.02, 2.12, 0.37, 2.77, 3.81, 4.41, 5.01, 5.61]; // ellipse angles (π/2 is the home pier)
export const SITES: Site[] = SITE_ANGLES.map((th) => {
  const e = lakeEdge(th);
  const a = lakeEdge(th - 0.01);
  const b = lakeEdge(th + 0.01);
  const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
  let nx = -(b.z - a.z) / l;
  let nz = (b.x - a.x) / l;
  if (nx * (LAKE.cx - e.x) + nz * (LAKE.cz - e.z) < 0) {
    nx = -nx;
    nz = -nz;
  }
  return { x: e.x, z: e.z, phi: Math.atan2(-nx, -nz) }; // local -z points along the inward normal
});
export const SITE_COUNT = SITES.length;
/** local pier coordinates -> world */
export function siteToWorld(s: Site, lx: number, lz: number): { x: number; z: number } {
  const c = Math.cos(s.phi);
  const sn = Math.sin(s.phi);
  return { x: s.x + lx * c + lz * sn, z: s.z - lx * sn + lz * c };
}
/** world -> local pier coordinates */
export function worldToSite(s: Site, x: number, z: number): { lx: number; lz: number } {
  const c = Math.cos(s.phi);
  const sn = Math.sin(s.phi);
  const dx = x - s.x;
  const dz = z - s.z;
  return { lx: dx * c - dz * sn, lz: dx * sn + dz * c };
}
/** is this world point on (or right beside) any pier — own or another player's? */
export function onAnyPier(x: number, z: number): boolean {
  if (Math.abs(x) < 1.7 && z > 0.5 && z < 9) return true;
  return SITES.some((s) => {
    const { lx, lz } = worldToSite(s, x, z);
    return Math.abs(lx) < 1.9 && lz > -7.6 && lz < 3;
  });
}
const nearSite = (x: number, z: number, r: number) => SITES.some((s) => Math.hypot(x - s.x, z - s.z) < r);

function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface World {
  update(t: number, dt: number): void;
}

export function buildWorld(scene: THREE.Scene): World {
  const rand = rng(1337);
  const between = (a: number, b: number) => a + (b - a) * rand();

  // ---- sky ----
  const sky = document.createElement("canvas");
  sky.width = 2;
  sky.height = 256;
  const sctx = sky.getContext("2d")!;
  const grad = sctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, "#3f95e0");
  grad.addColorStop(0.55, "#9fd3f0");
  grad.addColorStop(1, "#f6ecd2");
  sctx.fillStyle = grad;
  sctx.fillRect(0, 0, 2, 256);
  const skyTex = new THREE.CanvasTexture(sky);
  skyTex.colorSpace = THREE.SRGBColorSpace;
  scene.background = skyTex;
  scene.fog = new THREE.Fog(0xcfe6ee, 45, 190);

  // ---- lights ----
  scene.add(new THREE.HemisphereLight(0xd6efff, 0x4a6a3a, 1.0));
  const sun = new THREE.DirectionalLight(0xfff0d0, 1.8);
  sun.position.set(-40, 60, -30);
  scene.add(sun);
  const sunDisc = new THREE.Mesh(
    new THREE.SphereGeometry(7, 16, 12),
    new THREE.MeshBasicMaterial({ color: 0xfff4c8, fog: false }),
  );
  sunDisc.position.set(-70, 48, -160);
  scene.add(sunDisc);

  // ---- sun glow + god rays + drifting motes ----
  const radial = (stops: [number, string][]) => {
    const c = document.createElement("canvas");
    c.width = c.height = 256;
    const x = c.getContext("2d")!;
    const g = x.createRadialGradient(128, 128, 0, 128, 128, 128);
    for (const [o, col] of stops) g.addColorStop(o, col);
    x.fillStyle = g;
    x.fillRect(0, 0, 256, 256);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  };
  const glowTex = radial([[0, "rgba(255,244,205,1)"], [0.18, "rgba(255,232,170,0.55)"], [0.5, "rgba(255,214,140,0.16)"], [1, "rgba(255,200,120,0)"]]);
  const glow = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: glowTex, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, transparent: true }),
  );
  glow.position.copy(sunDisc.position);
  glow.scale.setScalar(150);
  scene.add(glow);

  // shaft texture: soft across the width, strongest at the sun end, fading toward the viewer
  const shaftCanvas = document.createElement("canvas");
  shaftCanvas.width = 64;
  shaftCanvas.height = 256;
  const sx = shaftCanvas.getContext("2d")!;
  const img = sx.createImageData(64, 256);
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 64; x++) {
      const across = Math.sin((x / 63) * Math.PI);
      const along = Math.pow(1 - y / 255, 1.4) * Math.min(1, (y / 255) * 14); // y=0 at the sun end
      const a = Math.pow(across, 1.6) * along;
      const k = (y * 64 + x) * 4;
      img.data[k] = 255;
      img.data[k + 1] = 238;
      img.data[k + 2] = 190;
      img.data[k + 3] = Math.round(255 * a);
    }
  }
  sx.putImageData(img, 0, 0);
  const shaftTex = new THREE.CanvasTexture(shaftCanvas);
  shaftTex.colorSpace = THREE.SRGBColorSpace;
  interface Ray { mesh: THREE.Mesh; base: number; ph: number; sp: number }
  const rays: Ray[] = [];
  const camGuess = new THREE.Vector3(0, 2, 6);
  for (let i = 0; i < 16; i++) {
    const target = new THREE.Vector3(between(-70, 45), -1, between(-45, -2));
    const d = target.clone().sub(sunDisc.position);
    const L = d.length();
    d.normalize();
    const mid = sunDisc.position.clone().addScaledVector(d, L * 0.5);
    const toCam = camGuess.clone().sub(mid).normalize();
    const right = new THREE.Vector3().crossVectors(d, toCam).normalize();
    const nrm = new THREE.Vector3().crossVectors(right, d).normalize();
    const w = between(5, 16);
    const mat = new THREE.MeshBasicMaterial({
      map: shaftTex, color: 0xfff0c8, transparent: true, opacity: 0.1, blending: THREE.AdditiveBlending,
      depthWrite: false, side: THREE.DoubleSide, fog: false,
    });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, L), mat);
    m.matrixAutoUpdate = false;
    m.matrix.makeBasis(right, d.clone().negate(), nrm).setPosition(mid); // plane +Y runs toward the sun, so texture y=0 is at the sun end
    m.renderOrder = 3;
    scene.add(m);
    rays.push({ mesh: m, base: between(0.12, 0.26), ph: between(0, 6.28), sp: between(0.2, 0.55) });
  }

  // dust / pollen motes drifting through the light around the dock
  const MOTES = 140;
  const motePos = new Float32Array(MOTES * 3);
  const moteSeed: number[] = [];
  for (let i = 0; i < MOTES; i++) {
    motePos[i * 3] = between(-9, 9);
    motePos[i * 3 + 1] = between(0.3, 5);
    motePos[i * 3 + 2] = between(-12, 10);
    moteSeed.push(between(0, 6.28));
  }
  const moteGeo = new THREE.BufferGeometry();
  moteGeo.setAttribute("position", new THREE.BufferAttribute(motePos, 3));
  const moteMat = new THREE.PointsMaterial({
    map: radial([[0, "rgba(255,244,200,1)"], [0.4, "rgba(255,232,160,0.45)"], [1, "rgba(255,230,160,0)"]]),
    size: 0.11, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true,
  });
  const motes = new THREE.Points(moteGeo, moteMat);
  motes.frustumCulled = false;
  scene.add(motes);

  // ---- water ----
  const waterGeo = new THREE.PlaneGeometry(260, 260, 110, 110);
  waterGeo.rotateX(-Math.PI / 2);
  const waterMat = new THREE.MeshPhongMaterial({
    color: 0x2b8c9c,
    transparent: true,
    opacity: 0.6,
    shininess: 140,
    specular: 0xbbd8e8,
    depthWrite: false,
  });
  // Surface shading on top of Phong: fine moving ripples that perturb the normal, a fresnel mix toward the
  // sky at grazing angles, and a glittering sun path (reflection of the sun disc).
  const sunDir = new THREE.Vector3(-70, 48, -160).normalize();
  const waterU = { uTime: { value: 0 }, uSunDir: { value: sunDir } };
  waterMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = waterU.uTime;
    shader.uniforms.uSunDir = waterU.uSunDir;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vWPos;
uniform float uTime;
uniform vec3 uSunDir;
vec2 rippleGrad(vec2 p, float t) {
  vec2 g = vec2(0.0);
  float a;
  a = p.x * 2.3 + t * 1.5;               g += vec2(cos(a) * 2.3, 0.0);
  a = p.y * 2.9 - t * 1.2;               g += vec2(0.0, cos(a) * 2.9);
  a = (p.x + p.y) * 4.7 + t * 2.1;       g += vec2(cos(a), cos(a)) * 4.7;
  a = (p.x - p.y) * 6.1 - t * 2.9;       g += vec2(cos(a), -cos(a)) * 6.1;
  return g;
}`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
vec2 rg = rippleGrad(vWPos.xz, uTime);
vec3 nOff = vec3(-rg.x, 0.0, -rg.y) * 0.0042;
normal = normalize(normal + (viewMatrix * vec4(nOff, 0.0)).xyz);`,
      )
      .replace(
        '#include <opaque_fragment>',
        `#include <opaque_fragment>
{
  vec3 Nw = normalize(vec3(-rg.x * 0.0042, 1.0, -rg.y * 0.0042));
  vec3 V = normalize(cameraPosition - vWPos);
  float fres = pow(1.0 - clamp(dot(V, Nw), 0.0, 1.0), 5.0);
  vec3 skyCol = vec3(0.62, 0.80, 0.93);
  gl_FragColor.rgb = mix(gl_FragColor.rgb, skyCol, fres * 0.4);
  gl_FragColor.a = mix(gl_FragColor.a, 0.85, fres);
  vec3 R = reflect(-V, Nw);
  float s = max(dot(R, uSunDir), 0.0);
  float glint = pow(s, 900.0) * 4.0 + pow(s, 120.0) * 0.55 + pow(s, 12.0) * 0.12;
  gl_FragColor.rgb += vec3(1.0, 0.93, 0.74) * glint;
  gl_FragColor.a = max(gl_FragColor.a, min(1.0, glint));
}`,
      );
  };
  const water = new THREE.Mesh(waterGeo, waterMat);
  water.renderOrder = 2;
  scene.add(water);
  const waterPos = waterGeo.attributes.position as THREE.BufferAttribute;

  const bed = new THREE.Mesh(
    new THREE.PlaneGeometry(260, 260).rotateX(-Math.PI / 2),
    new THREE.MeshLambertMaterial({ color: 0x7d8560 }),
  );
  bed.position.y = -3;
  scene.add(bed);

  // ---- land: one big slab with a lake-shaped hole, plus a gently sloping, sandy shore ----
  const grass = new THREE.MeshLambertMaterial({ color: 0x5c9a3c });
  const LAKE_N = 160;
  const outline: { x: number; z: number }[] = [];
  for (let k = 0; k < LAKE_N; k++) outline.push(lakeEdge((k / LAKE_N) * Math.PI * 2));
  const landShape = new THREE.Shape();
  landShape.moveTo(-700, 700);
  landShape.lineTo(700, 700);
  landShape.lineTo(700, -700);
  landShape.lineTo(-700, -700);
  landShape.closePath();
  const hole = new THREE.Path();
  outline.forEach((q, k) => (k ? hole.lineTo(q.x, -q.z) : hole.moveTo(q.x, -q.z)));
  hole.closePath();
  landShape.holes.push(hole);
  const landGeo = new THREE.ExtrudeGeometry(landShape, { depth: 4, bevelEnabled: false });
  landGeo.rotateX(-Math.PI / 2); // shape y -> world -z, extrusion -> world +y
  const land = new THREE.Mesh(landGeo, grass);
  land.position.y = 0.3 - 4;
  scene.add(land);

  // shore: from the lake edge (land height) sloping down to the bed over ~7 units
  const SLOPE = 7;
  const shorePos: number[] = [];
  const shoreIdx: number[] = [];
  const shoreCol: number[] = [];
  for (let k = 0; k <= LAKE_N; k++) {
    const th = ((k % LAKE_N) / LAKE_N) * Math.PI * 2;
    const a = lakeEdge(th);
    const b = lakeEdge(th, SLOPE);
    shorePos.push(a.x, 0.32, a.z, b.x, -3, b.z);
    shoreCol.push(0.72, 0.66, 0.42, 0.45, 0.42, 0.3); // sand at the waterline, muddy toward the bed
    if (k < LAKE_N) {
      const q = k * 2;
      shoreIdx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2);
    }
  }
  const shoreGeo = new THREE.BufferGeometry();
  shoreGeo.setAttribute("position", new THREE.Float32BufferAttribute(shorePos, 3));
  shoreGeo.setAttribute("color", new THREE.Float32BufferAttribute(shoreCol, 3));
  shoreGeo.setIndex(shoreIdx);
  shoreGeo.computeVertexNormals();
  scene.add(new THREE.Mesh(shoreGeo, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })));

  // far hills + mountains
  const hillMat = new THREE.MeshLambertMaterial({ color: 0x4f8a3a });
  for (let i = 0; i < 9; i++) {
    const h = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 10), hillMat);
    h.scale.set(between(18, 34), between(5, 11), between(12, 20));
    h.position.set(between(-150, 150), 0, between(-135, -105));
    scene.add(h);
  }
  const mountMat = new THREE.MeshLambertMaterial({ color: 0x5d7f8f });
  for (let i = 0; i < 8; i++) {
    const m = new THREE.Mesh(new THREE.ConeGeometry(between(35, 60), between(40, 75), 7), mountMat);
    m.position.set(-150 + i * 42 + between(-10, 10), 15, between(-170, -140));
    scene.add(m);
  }

  // ---- trees ----
  const trunkMat = new THREE.MeshLambertMaterial({ color: 0x5a3d26 });
  const leafMats = [0x2f7a3a, 0x3a8a3a, 0x276a34].map((c) => new THREE.MeshLambertMaterial({ color: c }));
  const trunkGeo = new THREE.CylinderGeometry(0.25, 0.4, 3, 7);
  const coneGeo = new THREE.ConeGeometry(2, 3.4, 8);
  const addTree = (x: number, z: number) => {
    const s = between(0.8, 1.7);
    const g = new THREE.Group();
    const trunk = new THREE.Mesh(trunkGeo, trunkMat);
    trunk.position.y = 1.5;
    g.add(trunk);
    const mat = leafMats[Math.floor(rand() * leafMats.length)];
    for (let i = 0; i < 3; i++) {
      const c = new THREE.Mesh(coneGeo, mat);
      c.position.y = 3.2 + i * 1.6;
      c.scale.setScalar(1 - i * 0.22);
      g.add(c);
    }
    g.scale.setScalar(s);
    g.position.set(x, 0.3, z);
    g.rotation.y = rand() * 6;
    scene.add(g);
  };
  // trees ring the lake: scattered outside the shoreline, thicker toward the far side
  for (let i = 0; i < 110; i++) {
    const th = between(0, Math.PI * 2);
    const e = lakeEdge(th);
    const dx = e.x - LAKE.cx;
    const dz = e.z - LAKE.cz;
    const l = Math.hypot(dx, dz);
    const out = between(3, 38);
    const x = e.x + (dx / l) * out;
    const z = e.z + (dz / l) * out;
    if (z > -4 && Math.abs(x) < 14) continue; // keep the pier, the tank and the view in front clear
    if (nearSite(x, z, 13)) continue; // other players' piers + aquariums
    addTree(x, z);
  }
  for (let i = 0; i < 18; i++) {
    const x = between(-90, 90);
    if (Math.abs(x) > 6) addTree(x, between(14, 70)); // behind the player
  }

  // rocks along the shore
  const rockMat = new THREE.MeshLambertMaterial({ color: 0x8a8d88 });
  for (let i = 0; i < 40; i++) {
    const r = new THREE.Mesh(new THREE.DodecahedronGeometry(between(0.4, 1.1), 0), rockMat);
    const e = lakeEdge(between(0, Math.PI * 2), between(-0.5, 0.6));
    if (e.z > 1 && Math.abs(e.x) < 6) continue; // not under the pier
    if (nearSite(e.x, e.z, 6)) continue;
    r.position.set(e.x, 0.1, e.z);
    r.rotation.set(rand() * 3, rand() * 3, rand() * 3);
    scene.add(r);
  }

  // ---- reeds ----
  const reedMat = new THREE.MeshLambertMaterial({ color: 0x6f8f3a });
  const reedTop = new THREE.MeshLambertMaterial({ color: 0x6b4a2a });
  const reedGeo = new THREE.CylinderGeometry(0.02, 0.04, 1, 5);
  const topGeo = new THREE.CylinderGeometry(0.06, 0.06, 0.35, 6);
  const addReeds = (cx: number, cz: number) => {
    const n = 4 + Math.floor(rand() * 5);
    for (let i = 0; i < n; i++) {
      const h = between(1.1, 2.3);
      const reed = new THREE.Mesh(reedGeo, reedMat);
      reed.scale.y = h;
      const x = cx + between(-0.5, 0.5);
      const z = cz + between(-0.5, 0.5);
      reed.position.set(x, h / 2, z);
      reed.rotation.set(between(-0.12, 0.12), 0, between(-0.12, 0.12));
      scene.add(reed);
      if (rand() < 0.5) {
        const top = new THREE.Mesh(topGeo, reedTop);
        top.position.set(x, h + 0.1, z);
        scene.add(top);
      }
    }
  };
  for (let i = 0; i < 70; i++) {
    const e = lakeEdge(between(0, Math.PI * 2), between(0.6, 1.8));
    if (e.z > 0 && Math.abs(e.x) < 5) continue; // leave the water in front of the pier open
    if (nearSite(e.x, e.z, 6)) continue;
    addReeds(e.x, e.z);
  }

  // ---- lily pads ----
  const padMat = new THREE.MeshLambertMaterial({ color: 0x3f8a3a, side: THREE.DoubleSide });
  const flowerMat = new THREE.MeshLambertMaterial({ color: 0xffb0c8 });
  const pads: THREE.Mesh[] = [];
  for (let i = 0; i < 22; i++) {
    const r = between(0.45, 0.9);
    const pad = new THREE.Mesh(new THREE.CircleGeometry(r, 18, 0, Math.PI * 1.9), padMat);
    pad.rotation.x = -Math.PI / 2;
    pad.rotation.z = rand() * 6;
    let px = 0;
    let pz = 0;
    for (let tries = 0; tries < 30; tries++) {
      px = between(-45, 45);
      pz = between(-62, -6);
      if (inLake(px, pz, 5)) break;
    }
    pad.position.set(px, 0.04, pz);
    scene.add(pad);
    pads.push(pad);
    if (rand() < 0.3) {
      const f = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 6), flowerMat);
      f.position.set(0, 0, 0.1);
      f.scale.z = 1.4;
      pad.add(f);
    }
  }

  // ---- dock ----
  const wood = [0x8a6034, 0x7a5430, 0x946838].map((c) => new THREE.MeshLambertMaterial({ color: c }));
  for (let i = 0; i < 14; i++) {
    const plank = new THREE.Mesh(new THREE.BoxGeometry(2.7, 0.12, 0.5), wood[i % 3]);
    plank.position.set(0, DECK_Y - 0.06, 8.6 - i * 0.56);
    scene.add(plank);
  }
  const postMat = new THREE.MeshLambertMaterial({ color: 0x4e3720 });
  for (const x of [-1.25, 1.25]) {
    for (const z of [1.2, 4.6, 8.2]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 4, 8), postMat);
      post.position.set(x, DECK_Y - 1.6, z);
      scene.add(post);
    }
  }
  // end posts stick up above the deck
  for (const x of [-1.25, 1.25]) {
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.7, 8), postMat);
    cap.position.set(x, DECK_Y + 0.35, 1.2);
    scene.add(cap);
  }

  // ---- clouds ----
  const cloudMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.92, fog: false });
  const clouds: THREE.Group[] = [];
  for (let i = 0; i < 9; i++) {
    const g = new THREE.Group();
    for (let j = 0; j < 6; j++) {
      const p = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8), cloudMat);
      p.scale.set(between(6, 11), between(3, 5), between(4, 7));
      p.position.set(j * 7 - 17 + between(-2, 2), between(-1, 2), between(-3, 3));
      g.add(p);
    }
    g.position.set(between(-170, 170), between(70, 100), between(-200, -90));
    scene.add(g);
    clouds.push(g);
  }

  return {
    update(t, dt) {
      waterU.uTime.value = t;
      for (const r of rays) {
        (r.mesh.material as THREE.MeshBasicMaterial).opacity = r.base * (0.65 + 0.35 * Math.sin(t * r.sp + r.ph));
      }
      moteMat.opacity = 0.55 + 0.2 * Math.sin(t * 0.7);
      for (let i = 0; i < MOTES; i++) {
        motePos[i * 3] += Math.sin(t * 0.3 + moteSeed[i]) * dt * 0.12;
        motePos[i * 3 + 1] += (Math.sin(t * 0.5 + moteSeed[i] * 2) * 0.05 + 0.02) * dt;
        motePos[i * 3 + 2] += Math.cos(t * 0.25 + moteSeed[i]) * dt * 0.1;
        if (motePos[i * 3 + 1] > 5.2) motePos[i * 3 + 1] = 0.3;
      }
      moteGeo.attributes.position.needsUpdate = true;
      for (let i = 0; i < waterPos.count; i++) {
        waterPos.setY(i, waveH(waterPos.getX(i), waterPos.getZ(i), t));
      }
      waterPos.needsUpdate = true;
      waterGeo.computeVertexNormals();
      for (const p of pads) p.position.y = waveH(p.position.x, p.position.z, t) + 0.03;
      for (const c of clouds) {
        c.position.x += dt * 1.2;
        if (c.position.x > 200) c.position.x = -200;
      }
    },
  };
}
