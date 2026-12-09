import * as THREE from "three";
import type { Plane } from "../sim/flight";
import type { PlaneSpec } from "../sim/specs";

export interface PlaneParts {
  root: THREE.Group;
  wingL: THREE.Group;
  wingR: THREE.Group;
  flaps: THREE.Object3D[];
  ailL: THREE.Object3D;
  ailR: THREE.Object3D;
  spoilers: THREE.Object3D[];
  gear: THREE.Object3D[];
  prop: THREE.Object3D | null;
  stab: THREE.Object3D;
  glow: THREE.MeshStandardMaterial | null;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

function wingGeometry(halfSpan: number, root: number, tip: number, sweep: number, thick: number, side: number, dihedral = 0) {
  const g = new THREE.BoxGeometry(1, 1, 1, 1, 1, 6);
  const pos = g.attributes["position"] as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const s = pos.getX(i) + 0.5;
    const zt = pos.getZ(i) + 0.5;
    const chord = lerp(root, tip, s);
    const profile = 0.12 + 0.88 * Math.sin(Math.PI * Math.pow(zt, 0.6));
    pos.setXYZ(
      i,
      side * s * halfSpan,
      pos.getY(i) * thick * profile * lerp(1, 0.5, s) + dihedral * s,
      (zt - 0.3) * chord + sweep * s,
    );
  }
  g.computeVertexNormals();
  return g;
}

const mat = (color: string, metal = 0.45, rough = 0.5) =>
  new THREE.MeshStandardMaterial({ color, metalness: metal, roughness: rough, side: THREE.DoubleSide });

/** One wing with its flap, aileron, spoiler (and engine pod on the airliner). */
export function buildWing(spec: PlaneSpec, side: "L" | "R") {
  const s = side === "L" ? -1 : 1;
  const half = spec.span / 2;
  const thick = spec.rootChord * 0.16;
  const dihedral = half * 0.07;
  const body = mat(spec.color);
  const dark = mat("#3a3d42", 0.3, 0.7);
  const group = new THREE.Group();
  group.add(new THREE.Mesh(wingGeometry(half, spec.rootChord, spec.tipChord, spec.sweep, thick, s, dihedral), body));
  // wing tip in the accent colour
  const tip = new THREE.Mesh(new THREE.BoxGeometry(half * 0.08, thick * 0.4, spec.tipChord * 0.9), mat(spec.accent));
  tip.position.set(s * half * 0.97, dihedral, spec.sweep + spec.tipChord * 0.2);
  group.add(tip);

  const at = (frac: number) => {
    const chord = lerp(spec.rootChord, spec.tipChord, frac);
    return { x: s * half * frac, y: dihedral * frac, chord, trail: 0.7 * chord + spec.sweep * frac };
  };
  const hinge = (frac: number, width: number, chordShare: number, color: THREE.Material) => {
    const a = at(frac);
    const h = new THREE.Group();
    const c = a.chord * chordShare;
    h.position.set(a.x, a.y, a.trail - c);
    const m = new THREE.Mesh(new THREE.BoxGeometry(width, thick * 0.28, c), color);
    m.position.z = c / 2;
    h.add(m);
    group.add(h);
    return h;
  };
  const flap = hinge(0.3, half * 0.34, 0.28, body);
  const aileron = hinge(0.74, half * 0.34, 0.26, body);
  const sp = at(0.45);
  const spoiler = new THREE.Group();
  spoiler.position.set(sp.x, sp.y + thick * 0.42, sp.trail - sp.chord * 0.5);
  const spm = new THREE.Mesh(new THREE.BoxGeometry(half * 0.3, 0.05, sp.chord * 0.2), dark);
  spm.position.z = sp.chord * 0.1;
  spoiler.add(spm);
  group.add(spoiler);

  if (spec.engine === "twin") {
    const e = at(0.32);
    const r = spec.radius * 0.62;
    const pod = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 0.8, spec.rootChord * 0.75, 16), mat("#c9ced4", 0.7, 0.35));
    pod.rotation.x = Math.PI / 2;
    pod.position.set(e.x, e.y - r * 1.25, e.trail - e.chord * 0.95);
    group.add(pod);
    const intake = new THREE.Mesh(new THREE.CircleGeometry(r * 0.85, 16), dark);
    intake.position.set(e.x, e.y - r * 1.25, e.trail - e.chord * 0.95 - spec.rootChord * 0.376);
    intake.rotation.y = Math.PI;
    group.add(intake);
  }
  return { group, flap, aileron, spoiler };
}

export function buildPlane(spec: PlaneSpec): PlaneParts {
  const root = new THREE.Group();
  const body = mat(spec.color);
  const accent = mat(spec.accent);
  const dark = mat("#2b2d31", 0.3, 0.7);
  const L = spec.length;
  const R = spec.radius;
  const blunt = spec.engine === "prop";

  // Fuselage: a lathe profile from tail to nose
  const pts: THREE.Vector2[] = [];
  const N = 22;
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    let r: number;
    if (t < 0.68) {
      const k = t / 0.68;
      const sm = k * k * (3 - 2 * k);
      r = lerp(spec.engine === "jet" ? 0.55 : 0.18, 1, Math.pow(sm, 0.7));
    } else {
      const k = (t - 0.68) / 0.32;
      r = Math.pow(Math.max(0, 1 - Math.pow(k, blunt ? 3 : 1.7)), blunt ? 0.5 : 0.8);
      if (blunt) r = Math.max(r, 0.35);
    }
    pts.push(new THREE.Vector2(Math.max(r * R, 0.001), (t - 0.5) * L));
  }
  const fus = new THREE.Mesh(new THREE.LatheGeometry(pts, 18), body);
  fus.rotation.x = -Math.PI / 2;
  root.add(fus);

  // Canopy / cockpit glass
  const glass = new THREE.MeshStandardMaterial({ color: "#16283a", metalness: 0.9, roughness: 0.12 });
  if (spec.engine === "twin") {
    const band = new THREE.Mesh(new THREE.SphereGeometry(R * 0.7, 12, 8), glass);
    band.scale.set(1, 0.45, 1.3);
    band.position.set(0, R * 0.5, -L * 0.435);
    root.add(band);
    const stripe = new THREE.Mesh(new THREE.CylinderGeometry(R * 1.01, R * 1.01, L * 0.6, 18, 1, true, Math.PI * 0.42, Math.PI * 0.16), accent);
    stripe.rotation.x = Math.PI / 2;
    root.add(stripe);
    const stripe2 = stripe.clone();
    stripe2.rotation.z = Math.PI;
    root.add(stripe2);
  } else {
    const canopy = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 10), glass);
    canopy.scale.set(R * 0.62, R * 0.62, L * 0.13);
    canopy.position.set(0, R * 0.72, -L * (spec.engine === "jet" ? 0.2 : 0.05));
    root.add(canopy);
  }

  // Wings
  const wingZ = spec.engine === "jet" ? L * 0.02 : -L * 0.08;
  const wl = buildWing(spec, "L");
  const wr = buildWing(spec, "R");
  for (const w of [wl, wr]) {
    w.group.position.set(0, spec.wingY * R, wingZ);
    root.add(w.group);
  }

  // Tail
  const stab = new THREE.Group();
  const tailSpan = spec.span * 0.19;
  const tailChord = spec.rootChord * 0.5;
  for (const s of [-1, 1]) {
    stab.add(new THREE.Mesh(wingGeometry(tailSpan, tailChord, tailChord * 0.5, spec.sweep * 0.3, tailChord * 0.12, s), body));
  }
  stab.position.set(0, R * 0.25, L * 0.4);
  root.add(stab);
  const finH = spec.engine === "twin" ? spec.span * 0.17 : R * 2.6;
  const fin = new THREE.Mesh(wingGeometry(finH, tailChord * 1.25, tailChord * 0.55, tailChord * 0.9, tailChord * 0.12, 1), accent);
  fin.rotation.z = Math.PI / 2;
  fin.position.set(0, R * 0.3, L * 0.37);
  root.add(fin);

  // Engine
  let prop: THREE.Object3D | null = null;
  let glow: THREE.MeshStandardMaterial | null = null;
  if (spec.engine === "prop") {
    prop = new THREE.Group();
    const spinner = new THREE.Mesh(new THREE.ConeGeometry(R * 0.36, R * 0.9, 12), accent);
    spinner.rotation.x = -Math.PI / 2;
    prop.add(spinner);
    for (let i = 0; i < 3; i++) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.2, R * 2.5, 0.06), dark);
      blade.geometry.translate(0, R * 1.25, 0);
      blade.rotation.z = (i * Math.PI * 2) / 3;
      prop.add(blade);
    }
    const disc = new THREE.Mesh(
      new THREE.CircleGeometry(R * 2.5, 24),
      new THREE.MeshBasicMaterial({ color: "#b8bcc2", transparent: true, opacity: 0.12, side: THREE.DoubleSide, depthWrite: false }),
    );
    prop.add(disc);
    prop.position.z = -L / 2 - R * 0.3;
    root.add(prop);
  } else if (spec.engine === "jet") {
    glow = new THREE.MeshStandardMaterial({ color: "#1b1b1b", emissive: "#ff7a1a", emissiveIntensity: 0, side: THREE.DoubleSide });
    const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.6, R * 0.5, L * 0.07, 16, 1, true), dark);
    nozzle.rotation.x = Math.PI / 2;
    nozzle.position.z = L / 2;
    root.add(nozzle);
    const flame = new THREE.Mesh(new THREE.CircleGeometry(R * 0.5, 16), glow);
    flame.position.z = L / 2 - 0.05;
    root.add(flame);
    for (const s of [-1, 1]) {
      const intake = new THREE.Mesh(new THREE.BoxGeometry(R * 0.5, R * 0.8, L * 0.25), dark);
      intake.position.set(s * R * 0.95, -R * 0.1, -L * 0.1);
      root.add(intake);
    }
  }

  // Landing gear: nose leg and two main legs, folding backwards
  const gear: THREE.Object3D[] = [];
  const wheelR = Math.max(0.28, spec.gearH * 0.2);
  const leg = (x: number, z: number, top: number) => {
    const g = new THREE.Group();
    g.position.set(x, top, z);
    const h = spec.gearH + top - wheelR;
    const strut = new THREE.Mesh(new THREE.CylinderGeometry(wheelR * 0.18, wheelR * 0.18, h, 8), mat("#b9bdc2", 0.8, 0.3));
    strut.position.y = -h / 2;
    g.add(strut);
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(wheelR, wheelR, wheelR * 0.6, 14), dark);
    wheel.rotation.z = Math.PI / 2;
    wheel.position.y = -h;
    g.add(wheel);
    root.add(g);
    gear.push(g);
  };
  leg(0, -L * 0.32, -R * 0.6);
  leg(-spec.span * 0.11, wingZ + spec.rootChord * 0.35, spec.wingY * R - 0.1);
  leg(spec.span * 0.11, wingZ + spec.rootChord * 0.35, spec.wingY * R - 0.1);

  return {
    root,
    wingL: wl.group,
    wingR: wr.group,
    flaps: [wl.flap, wr.flap],
    ailL: wl.aileron,
    ailR: wr.aileron,
    spoilers: [wl.spoiler, wr.spoiler],
    gear,
    prop,
    stab,
    glow,
  };
}

/** Copy the simulated plane onto its model. */
export function syncPlane(parts: PlaneParts, p: Plane, dt: number) {
  const { root } = parts;
  root.visible = p.alive;
  if (!p.alive) return;
  root.position.set(p.pos.x, p.pos.y, p.pos.z);
  root.quaternion.set(p.q.x, p.q.y, p.q.z, p.q.w);
  parts.wingL.visible = p.wingL;
  parts.wingR.visible = p.wingR;
  for (const f of parts.flaps) f.rotation.x = p.flapPos * 0.35;
  parts.ailL.rotation.x = p.ctl.roll * 0.35;
  parts.ailR.rotation.x = -p.ctl.roll * 0.35;
  for (const s of parts.spoilers) s.rotation.x = -p.spoilerPos * 0.9;
  for (const g of parts.gear) {
    g.visible = p.gearPos > 0.02;
    g.rotation.x = (1 - p.gearPos) * 1.5;
  }
  parts.stab.rotation.x = -p.ctl.pitch * 0.2;
  if (parts.prop) parts.prop.rotation.z -= (p.engineDead ? 3 : 18 + p.ctl.throttle * 50) * dt;
  if (parts.glow) parts.glow.emissiveIntensity = p.engineDead ? 0 : 0.3 + p.ctl.throttle * 3;
}
