import * as THREE from "three";
import type { Ship } from "../sim/game";

/** Procedural warship. Local forward is -Z, waterline at y = 0. */
export function buildShip(s: Ship): THREE.Group {
  const g = new THREE.Group();
  const grey = new THREE.MeshStandardMaterial({ color: "#7d858c", metalness: 0.4, roughness: 0.6 });
  const darkGrey = new THREE.MeshStandardMaterial({ color: "#4b5157", metalness: 0.4, roughness: 0.6 });
  const deckMat = new THREE.MeshStandardMaterial({ color: s.kind === "carrier" ? "#3a3d40" : "#6a6f73", roughness: 0.85 });
  const deckH = s.height * 0.42;

  const hull = new THREE.BoxGeometry(s.width, deckH + 4, s.len, 2, 1, 8);
  const pos = hull.attributes["position"] as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const z = pos.getZ(i) / s.len; // -0.5 bow .. 0.5 stern
    const y = pos.getY(i);
    let w = 1;
    if (z < -0.2) w = Math.max(0.04, 1 - Math.pow((-z - 0.2) / 0.3, 1.6));
    else if (z > 0.38) w = 1 - (z - 0.38) * 2;
    if (y < 0) w *= 0.7;
    if (s.kind === "carrier" && y > 0) w = Math.max(w, 0.85);
    pos.setX(i, pos.getX(i) * w);
  }
  hull.computeVertexNormals();
  const hullMesh = new THREE.Mesh(hull, grey);
  hullMesh.position.y = (deckH - 4) / 2;
  g.add(hullMesh);

  const box = (w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    b.position.set(x, y + h / 2, z);
    g.add(b);
    return b;
  };
  const turret = (z: number, y: number, size: number, back = false) => {
    const t = new THREE.Mesh(new THREE.CylinderGeometry(size, size * 1.15, size * 0.9, 10), darkGrey);
    t.position.set(0, y + size * 0.45, z);
    g.add(t);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(size * 0.12, size * 0.12, size * 3, 6), darkGrey);
    barrel.rotation.x = Math.PI / 2 + (back ? 0.25 : -0.25);
    barrel.position.set(0, y + size * 0.8, z + (back ? size * 1.6 : -size * 1.6));
    g.add(barrel);
  };

  if (s.kind === "carrier") {
    box(s.width * 1.15, 1.2, s.len * 0.98, 0, deckH, 0, deckMat);
    const line = new THREE.MeshBasicMaterial({ color: "#e6e2d0" });
    box(1.2, 0.1, s.len * 0.8, -s.width * 0.1, deckH + 1.2, 0, line);
    box(s.width * 0.2, s.height * 0.4, s.len * 0.16, s.width * 0.48, deckH + 1.2, -s.len * 0.05, grey);
    box(s.width * 0.14, s.height * 0.22, s.len * 0.07, s.width * 0.48, deckH + 1.2 + s.height * 0.4, -s.len * 0.05, darkGrey);
  } else {
    box(s.width * 0.96, 0.6, s.len * 0.94, 0, deckH, 0, deckMat);
    box(s.width * 0.62, s.height * 0.3, s.len * 0.3, 0, deckH, -s.len * 0.04, grey);
    box(s.width * 0.42, s.height * 0.22, s.len * 0.12, 0, deckH + s.height * 0.3, -s.len * 0.1, darkGrey);
    const funnel = new THREE.Mesh(new THREE.CylinderGeometry(s.width * 0.13, s.width * 0.17, s.height * 0.38, 10), darkGrey);
    funnel.position.set(0, deckH + s.height * 0.42, s.len * 0.06);
    g.add(funnel);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.4, s.height * 0.6, 6), darkGrey);
    mast.position.set(0, deckH + s.height * 0.7, -s.len * 0.1);
    g.add(mast);
    turret(-s.len * 0.3, deckH, s.width * 0.2);
    turret(s.len * 0.28, deckH, s.width * 0.2, true);
  }
  return g;
}
