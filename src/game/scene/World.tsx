import { useMemo } from "react";
import * as THREE from "three";
import { mulberry32 } from "../sim/math";
import { CITY, FLAT_H, MAP_SIZE, RUNWAY, type World, terrainHeight } from "../sim/world";

function canvasTexture(size: [number, number], draw: (c: CanvasRenderingContext2D, w: number, h: number) => void) {
  const cv = document.createElement("canvas");
  cv.width = size[0];
  cv.height = size[1];
  const ctx = cv.getContext("2d");
  if (ctx) draw(ctx, size[0], size[1]);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

function noiseTexture(base: number, spread: number) {
  return canvasTexture([256, 256], (c, w, h) => {
    const img = c.createImageData(w, h);
    const r = mulberry32(11);
    for (let i = 0; i < w * h; i++) {
      const v = base + (r() - 0.5) * spread + (r() < 0.02 ? -30 : 0);
      img.data[i * 4] = v;
      img.data[i * 4 + 1] = v;
      img.data[i * 4 + 2] = v;
      img.data[i * 4 + 3] = 255;
    }
    c.putImageData(img, 0, 0);
  });
}

function Terrain() {
  const { geo, map } = useMemo(() => {
    const seg = 220;
    const g = new THREE.PlaneGeometry(MAP_SIZE, MAP_SIZE, seg, seg);
    g.rotateX(-Math.PI / 2);
    const pos = g.attributes["position"] as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);
    const c = new THREE.Color();
    const sand = new THREE.Color("#cdbf94");
    const grass = new THREE.Color("#6f9a4c");
    const grass2 = new THREE.Color("#557d3c");
    const forest = new THREE.Color("#3f6236");
    const rock = new THREE.Color("#7d766c");
    const snow = new THREE.Color("#f2f4f6");
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const h = terrainHeight(x, z);
      pos.setY(i, Math.max(h, -40));
      const n = 0.5 + 0.5 * Math.sin(x * 0.004) * Math.cos(z * 0.0037);
      if (h < 4) c.copy(sand);
      else if (h < 60) c.copy(sand).lerp(c.copy(grass).lerp(grass2, n).clone(), Math.min(1, (h - 4) / 12));
      else if (h < 380) c.copy(grass2).lerp(forest, Math.min(1, (h - 60) / 200));
      else if (h < 800) c.copy(forest).lerp(rock, Math.min(1, (h - 380) / 250));
      else c.copy(rock).lerp(snow, Math.min(1, (h - 800) / 200));
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }
    g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    g.computeVertexNormals();
    const t = noiseTexture(215, 60);
    t.repeat.set(500, 500);
    return { geo: g, map: t };
  }, []);
  return (
    <mesh geometry={geo}>
      <meshStandardMaterial vertexColors map={map} roughness={0.95} metalness={0} />
    </mesh>
  );
}

function Sea() {
  const map = useMemo(() => {
    const t = noiseTexture(225, 36);
    t.repeat.set(3000, 3000);
    return t;
  }, []);
  return (
    <mesh rotation-x={-Math.PI / 2} position-y={0}>
      <planeGeometry args={[300000, 300000]} />
      <meshStandardMaterial color="#1f5878" map={map} roughness={0.28} metalness={0.25} />
    </mesh>
  );
}

function Buildings({ world }: { world: World }) {
  const { walls, roofs, wallTex } = useMemo(() => {
    const P: number[] = [];
    const Nn: number[] = [];
    const U: number[] = [];
    const C: number[] = [];
    const I: number[] = [];
    const RP: number[] = [];
    const RI: number[] = [];
    const tones = ["#aeb7c2", "#c9c2b4", "#8fa3b8", "#b9b9b9", "#9aa7a0", "#d3cdc4"].map((t) => new THREE.Color(t));
    const WIN = 28; // metres covered by one texture tile (8 windows / 8 floors)
    for (const b of world.buildings) {
      const col = tones[Math.floor(b.tone * tones.length) % tones.length] ?? new THREE.Color("#bbb");
      const x0 = b.x - b.w / 2;
      const x1 = b.x + b.w / 2;
      const z0 = b.z - b.d / 2;
      const z1 = b.z + b.d / 2;
      const y0 = b.base - 2;
      const y1 = b.base + b.h;
      const faces: Array<[number, number, number, number, number, number, number]> = [
        [x0, z1, x1, z1, 0, 1, b.w],
        [x1, z1, x1, z0, 1, 0, b.d],
        [x1, z0, x0, z0, 0, -1, b.w],
        [x0, z0, x0, z1, -1, 0, b.d],
      ];
      for (const [ax, az, bx, bz, nx, nz, wlen] of faces) {
        const base = P.length / 3;
        P.push(ax, y0, az, bx, y0, bz, bx, y1, bz, ax, y1, az);
        for (let k = 0; k < 4; k++) {
          Nn.push(nx, 0, nz);
          C.push(col.r, col.g, col.b);
        }
        const ur = Math.round(wlen / (WIN / 8)) / 8;
        const vr = Math.round(b.h / 3.5) / 8;
        U.push(0, 0, ur, 0, ur, vr, 0, vr);
        I.push(base, base + 1, base + 2, base, base + 2, base + 3);
      }
      const rb = RP.length / 3;
      RP.push(x0, y1, z1, x1, y1, z1, x1, y1, z0, x0, y1, z0);
      RI.push(rb, rb + 1, rb + 2, rb, rb + 2, rb + 3);
    }
    const w = new THREE.BufferGeometry();
    w.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
    w.setAttribute("normal", new THREE.Float32BufferAttribute(Nn, 3));
    w.setAttribute("uv", new THREE.Float32BufferAttribute(U, 2));
    w.setAttribute("color", new THREE.Float32BufferAttribute(C, 3));
    w.setIndex(I);
    const r = new THREE.BufferGeometry();
    r.setAttribute("position", new THREE.Float32BufferAttribute(RP, 3));
    r.setIndex(RI);
    r.computeVertexNormals();
    const tex = canvasTexture([256, 256], (c, cw) => {
      const rnd = mulberry32(5);
      c.fillStyle = "#e9e9e6";
      c.fillRect(0, 0, cw, cw);
      const cell = cw / 8;
      for (let i = 0; i < 8; i++)
        for (let j = 0; j < 8; j++) {
          const v = rnd();
          c.fillStyle = v > 0.85 ? "#9fc3dc" : v > 0.5 ? "#3d566b" : "#2a3d4f";
          c.fillRect(i * cell + 5, j * cell + 6, cell - 10, cell - 14);
        }
    });
    return { walls: w, roofs: r, wallTex: tex };
  }, [world]);
  return (
    <>
      <mesh geometry={walls}>
        <meshStandardMaterial map={wallTex} vertexColors roughness={0.55} metalness={0.25} />
      </mesh>
      <mesh geometry={roofs}>
        <meshStandardMaterial color="#5b5f66" roughness={0.9} />
      </mesh>
    </>
  );
}

function Ground() {
  const { runway, city } = useMemo(() => {
    const runwayTex = canvasTexture([64, 2048], (c, w, h) => {
      c.fillStyle = "#34363a";
      c.fillRect(0, 0, w, h);
      c.fillStyle = "#e8e8e2";
      c.fillRect(2, 0, 2, h);
      c.fillRect(w - 4, 0, 2, h);
      for (let y = 60; y < h - 60; y += 44) c.fillRect(w / 2 - 1, y, 2, 24);
      for (const y0 of [8, h - 40]) for (let x = 8; x < w - 8; x += 7) c.fillRect(x, y0, 4, 32);
    });
    runwayTex.wrapS = runwayTex.wrapT = THREE.ClampToEdgeWrapping;
    const cityTex = canvasTexture([128, 128], (c, w) => {
      c.fillStyle = "#2f3136";
      c.fillRect(0, 0, w, w);
      c.fillStyle = "#77797c";
      c.fillRect(16, 16, w - 32, w - 32);
      c.fillStyle = "#d8d3c0";
      for (let i = 0; i < w; i += 16) {
        c.fillRect(i + 4, 0, 8, 1);
        c.fillRect(0, i + 4, 1, 8);
      }
    });
    cityTex.repeat.set((CITY.x1 - CITY.x0) / CITY.block, (CITY.z1 - CITY.z0) / CITY.block);
    return { runway: runwayTex, city: cityTex };
  }, []);
  const rl = RUNWAY.z1 - RUNWAY.z0;
  return (
    <>
      <mesh rotation-x={-Math.PI / 2} position={[RUNWAY.x, FLAT_H + 0.25, (RUNWAY.z0 + RUNWAY.z1) / 2]}>
        <planeGeometry args={[RUNWAY.width, rl]} />
        <meshStandardMaterial map={runway} roughness={0.9} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position={[-170, FLAT_H + 0.2, 3700]}>
        <planeGeometry args={[280, 620]} />
        <meshStandardMaterial color="#4a4c50" roughness={0.95} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position={[(CITY.x0 + CITY.x1) / 2, FLAT_H + 0.2, (CITY.z0 + CITY.z1) / 2]}>
        <planeGeometry args={[CITY.x1 - CITY.x0, CITY.z1 - CITY.z0]} />
        <meshStandardMaterial map={city} roughness={0.95} />
      </mesh>
    </>
  );
}

function Trees() {
  const mesh = useMemo(() => {
    const count = 3500;
    const geo = new THREE.ConeGeometry(7, 22, 5);
    geo.translate(0, 11, 0);
    const m = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color: "#2f5a2c", roughness: 1 }), count);
    const r = mulberry32(99);
    const d = new THREE.Object3D();
    let n = 0;
    for (let tries = 0; tries < 60000 && n < count; tries++) {
      const x = (r() - 0.5) * MAP_SIZE * 0.9;
      const z = (r() - 0.5) * MAP_SIZE * 0.9;
      const h = terrainHeight(x, z);
      if (h < 6 || h > 420) continue;
      if (Math.abs(h - FLAT_H) < 0.6) {
        // flat plain: keep the runway, apron and city clear
        if (x > -500 && x < 200 && z > 1500 && z < 4800) continue;
        if (x > CITY.x0 - 50 && x < CITY.x1 + 50 && z > CITY.z0 - 50 && z < CITY.z1 + 50) continue;
      }
      const s = 0.7 + r() * 0.9;
      d.position.set(x, h - 1, z);
      d.scale.set(s, s, s);
      d.updateMatrix();
      m.setMatrixAt(n++, d.matrix);
    }
    m.count = n;
    m.instanceMatrix.needsUpdate = true;
    m.frustumCulled = false;
    return m;
  }, []);
  return <primitive object={mesh} />;
}

function Clouds() {
  const mesh = useMemo(() => {
    const clusters = 45;
    const per = 6;
    const m = new THREE.InstancedMesh(
      new THREE.SphereGeometry(1, 8, 6),
      new THREE.MeshLambertMaterial({ color: "#ffffff", transparent: true, opacity: 0.86, depthWrite: false }),
      clusters * per,
    );
    const r = mulberry32(3);
    const d = new THREE.Object3D();
    let n = 0;
    for (let i = 0; i < clusters; i++) {
      const cx = (r() - 0.5) * MAP_SIZE * 1.4;
      const cz = (r() - 0.5) * MAP_SIZE * 1.4;
      const cy = 1700 + r() * 1600;
      for (let j = 0; j < per; j++) {
        d.position.set(cx + (r() - 0.5) * 900, cy + (r() - 0.5) * 120, cz + (r() - 0.5) * 900);
        d.scale.set(260 + r() * 360, 90 + r() * 90, 260 + r() * 360);
        d.updateMatrix();
        m.setMatrixAt(n++, d.matrix);
      }
    }
    m.instanceMatrix.needsUpdate = true;
    m.frustumCulled = false;
    return m;
  }, []);
  return <primitive object={mesh} />;
}

export function WorldScene({ world }: { world: World }) {
  return (
    <>
      <Terrain />
      <Sea />
      <Ground />
      <Buildings world={world} />
      <Trees />
      <Clouds />
    </>
  );
}
