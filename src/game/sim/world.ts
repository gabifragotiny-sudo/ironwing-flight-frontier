import { clamp, lerp, mulberry32 } from "./math";

export const MAP_SIZE = 40000; // metres of sculpted terrain; the sea goes on beyond it
export const FLAT_H = 20;
export const RUNWAY = { x: 0, z0: 1800, z1: 4600, width: 60 };
export const CITY = { x0: 1400, x1: 5600, z0: -1600, z1: 3600, block: 140 };
const FLAT = { x0: -700, x1: 5900, z0: -1900, z1: 4900, margin: 600 };
export const FLEET_CENTER = { x: -7000, z: 13500 };

const ISLANDS: Array<[number, number, number, number]> = [
  // x, z, radius, strength
  [0, -2000, 9000, 1],
  [-13000, -9000, 3500, 0.9],
  [12500, 9500, 3000, 0.8],
  [13000, -12000, 4200, 0.95],
  [-12000, 6000, 2400, 0.7],
  [3000, 15000, 2000, 0.6],
];

const smooth = (t: number) => {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
};

function ridges(x: number, z: number) {
  const a = Math.sin(x * 0.0011 + 1.3) * Math.cos(z * 0.0009 - 0.4);
  const b = Math.sin(x * 0.0027 - z * 0.0021 + 2.1) * 0.5;
  const c = Math.sin(x * 0.0061 + 0.7) * Math.sin(z * 0.0057 + 1.9) * 0.25;
  const d = Math.sin(x * 0.013 + z * 0.011) * 0.08;
  return clamp(0.5 + (a + b + c + d) * 0.45, 0, 1);
}

/** Height of the land in metres. Below 0 is under the sea. */
export function terrainHeight(x: number, z: number): number {
  let m = 0;
  for (const [ix, iz, r, s] of ISLANDS) {
    const dx = x - ix;
    const dz = z - iz;
    m += s * Math.exp(-(dx * dx + dz * dz) / (r * r));
  }
  m = Math.min(m, 1.1);
  const n = ridges(x, z);
  let h = (m - 0.25) * 420 + m * m * n * n * 1500;
  const wx = smooth((x - FLAT.x0) / FLAT.margin + 1) * smooth((FLAT.x1 - x) / FLAT.margin + 1);
  const wz = smooth((z - FLAT.z0) / FLAT.margin + 1) * smooth((FLAT.z1 - z) / FLAT.margin + 1);
  h = lerp(h, FLAT_H, wx * wz);
  return h;
}

export const isWater = (x: number, z: number) => terrainHeight(x, z) < 0.4;
/** Surface a plane can touch: land height, or sea level over water. */
export const surfaceHeight = (x: number, z: number) => Math.max(0, terrainHeight(x, z));

export interface Building {
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  base: number;
  tone: number;
}

export interface World {
  buildings: Building[];
  cityGrid: Map<number, Building>;
  extras: Building[];
  maxBuildingTop: number;
}

export function createWorld(seed = 7): World {
  const rnd = mulberry32(seed);
  const buildings: Building[] = [];
  const cityGrid = new Map<number, Building>();
  const cols = Math.floor((CITY.x1 - CITY.x0) / CITY.block);
  const rows = Math.floor((CITY.z1 - CITY.z0) / CITY.block);
  const cx = 3500;
  const cz = 900;
  let maxTop = 0;
  for (let i = 0; i < cols; i++) {
    for (let j = 0; j < rows; j++) {
      const r1 = rnd();
      const r2 = rnd();
      const r3 = rnd();
      const r4 = rnd();
      if (r1 < 0.2) continue;
      const x = CITY.x0 + (i + 0.5) * CITY.block;
      const z = CITY.z0 + (j + 0.5) * CITY.block;
      const dd = ((x - cx) * (x - cx) + (z - cz) * (z - cz)) / (1500 * 1500);
      const core = Math.exp(-dd);
      let h = 45 + r2 * 70 + core * (120 + r3 * 300);
      if (r4 > 0.96) h += 140; // the odd tower
      const w = 55 + r3 * 40;
      const d = 55 + r4 * 40;
      const b: Building = { x, z, w, d, h, base: FLAT_H, tone: r2 };
      buildings.push(b);
      cityGrid.set(i * 1000 + j, b);
      maxTop = Math.max(maxTop, FLAT_H + h);
    }
  }
  // Airport: hangars and control tower beside the runway.
  const extras: Building[] = [
    { x: -260, z: 3900, w: 90, d: 70, h: 22, base: FLAT_H, tone: 0.2 },
    { x: -260, z: 3780, w: 90, d: 70, h: 22, base: FLAT_H, tone: 0.5 },
    { x: -260, z: 3660, w: 90, d: 70, h: 22, base: FLAT_H, tone: 0.8 },
    { x: -230, z: 3480, w: 16, d: 16, h: 55, base: FLAT_H, tone: 0.1 },
  ];
  for (const e of extras) buildings.push(e);
  return { buildings, cityGrid, extras, maxBuildingTop: maxTop };
}

const inside = (b: Building, x: number, y: number, z: number) =>
  y < b.base + b.h &&
  y > b.base - 5 &&
  Math.abs(x - b.x) < b.w / 2 &&
  Math.abs(z - b.z) < b.d / 2;

/** The building that contains this point, if any. */
export function buildingAt(world: World, x: number, y: number, z: number): Building | null {
  if (y > world.maxBuildingTop) return null;
  if (x >= CITY.x0 && x < CITY.x1 && z >= CITY.z0 && z < CITY.z1) {
    const i = Math.floor((x - CITY.x0) / CITY.block);
    const j = Math.floor((z - CITY.z0) / CITY.block);
    const b = world.cityGrid.get(i * 1000 + j);
    if (b && inside(b, x, y, z)) return b;
    return null;
  }
  for (const b of world.extras) if (inside(b, x, y, z)) return b;
  return null;
}
