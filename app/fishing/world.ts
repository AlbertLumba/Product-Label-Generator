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

  // ---- water ----
  const waterGeo = new THREE.PlaneGeometry(260, 260, 110, 110);
  waterGeo.rotateX(-Math.PI / 2);
  const water = new THREE.Mesh(
    waterGeo,
    new THREE.MeshPhongMaterial({
      color: 0x2b8c9c,
      transparent: true,
      opacity: 0.6,
      shininess: 110,
      specular: 0x99bbcc,
      depthWrite: false,
    }),
  );
  water.renderOrder = 2;
  scene.add(water);
  const waterPos = waterGeo.attributes.position as THREE.BufferAttribute;

  const bed = new THREE.Mesh(
    new THREE.PlaneGeometry(260, 260).rotateX(-Math.PI / 2),
    new THREE.MeshLambertMaterial({ color: 0x7d8560 }),
  );
  bed.position.y = -3;
  scene.add(bed);

  // ---- banks ----
  const grass = new THREE.MeshLambertMaterial({ color: 0x5c9a3c });
  const grassDark = new THREE.MeshLambertMaterial({ color: 0x4a8434 });
  const bank = (w: number, d: number, x: number, z: number, mat = grass) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, 4, d), mat);
    m.position.set(x, 0.3 - 2, z);
    scene.add(m);
  };
  bank(400, 200, 0, 108); // near
  bank(400, 150, 0, -130, grassDark); // far
  bank(160, 63, 116, -23.5); // right
  bank(160, 63, -116, -23.5); // left

  // far hills + mountains
  const hillMat = new THREE.MeshLambertMaterial({ color: 0x4f8a3a });
  for (let i = 0; i < 9; i++) {
    const h = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 10), hillMat);
    h.scale.set(between(18, 34), between(5, 11), between(12, 20));
    h.position.set(between(-120, 120), 0, between(-95, -66));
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
  for (let i = 0; i < 26; i++) addTree(between(-120, 120), between(-110, -58)); // far bank
  for (let i = 0; i < 12; i++) addTree(-between(40, 110), between(-50, 4)); // left bank
  for (let i = 0; i < 12; i++) addTree(between(40, 110), between(-50, 4)); // right bank
  for (let i = 0; i < 18; i++) {
    const x = between(-90, 90);
    if (Math.abs(x) > 6) addTree(x, between(14, 70)); // behind the player
  }

  // rocks along the shore
  const rockMat = new THREE.MeshLambertMaterial({ color: 0x8a8d88 });
  for (let i = 0; i < 26; i++) {
    const r = new THREE.Mesh(new THREE.DodecahedronGeometry(between(0.4, 1.1), 0), rockMat);
    const side = rand();
    if (side < 0.4) r.position.set(between(-36, 36), 0.1, between(-56, -54));
    else if (side < 0.7) r.position.set(36 + between(-1, 1), 0.1, between(-52, 6));
    else r.position.set(-36 + between(-1, 1), 0.1, between(-52, 6));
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
  for (let i = 0; i < 16; i++) addReeds(between(-35, 35), between(-55, -52));
  for (let i = 0; i < 10; i++) addReeds(35.5, between(-50, 6));
  for (let i = 0; i < 10; i++) addReeds(-35.5, between(-50, 6));
  for (let i = 0; i < 9; i++) {
    const x = between(-30, 30);
    if (Math.abs(x) > 3) addReeds(x, 7.6);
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
    pad.position.set(between(-30, 30), 0.04, between(-48, -6));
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
