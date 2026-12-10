import { useEffect, useMemo, useRef } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { Environment, Lightformer } from "@react-three/drei";
import * as THREE from "three";
import type { Game } from "../sim/game";
import { planeForward, planeUp } from "../sim/flight";
import { WorldScene } from "./World";
import { buildPlane, buildWing, syncPlane, type PlaneParts } from "./planeModel";
import { buildShip } from "./shipModel";

export interface SceneBridge {
  game: Game | null;
  paused: boolean;
  camera: "chase" | "cockpit";
  selected: string;
  stepInput: (dt: number) => void;
}
function Actors({ bridge, ready }: { bridge: React.MutableRefObject<SceneBridge>; ready: () => void }) {
  const group = useMemo(() => new THREE.Group(), []);
  const cache = useRef(new Map<number, PlaneParts>());
  const shipCache = useRef(new Map<object, THREE.Group>());
  const debrisCache = useRef(new Map<object, THREE.Group>());
  const last = useRef<Game | null>(null);
  const hasReady = useRef(false);
  const camPos = useMemo(() => new THREE.Vector3(), []);
  const look = useMemo(() => new THREE.Vector3(), []);
  const up = useMemo(() => new THREE.Vector3(), []);
  const offset = useMemo(() => new THREE.Vector3(), []);
  const q = useMemo(() => new THREE.Quaternion(), []);
  const fx = useMemo(() => {
    const m = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.82 }), 700);
    m.frustumCulled = false;
    group.add(m);
    return m;
  }, [group]);
  const tracers = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(3000 * 6), 3));
    g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(3000 * 6), 3));
    const lines = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true }));
    lines.frustumCulled = false;
    group.add(lines);
    return lines;
  }, [group]);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const col = useMemo(() => new THREE.Color(), []);
  useFrame(({ camera }, raw) => {
    const b = bridge.current;
    const g = b.game;
    const dt = Math.min(raw, 0.05);
    if (!g) return;
    if (g !== last.current) {
      for (const p of cache.current.values()) group.remove(p.root);
      for (const p of shipCache.current.values()) group.remove(p);
      for (const p of debrisCache.current.values()) group.remove(p);
      cache.current.clear(); shipCache.current.clear(); debrisCache.current.clear();
      last.current = g;
      const p = g.player;
      q.set(p.q.x, p.q.y, p.q.z, p.q.w);
      offset.set(0, p.spec.length * 0.5 + 5, p.spec.length * 2.5 + 18).applyQuaternion(q);
      camera.position.set(p.pos.x + offset.x, p.pos.y + offset.y, p.pos.z + offset.z);
    }
    if (!b.paused) { b.stepInput(dt); g.step(dt); }
    for (const p of [g.player, ...g.enemies]) {
      let model = cache.current.get(p.id);
      if (!model) { model = buildPlane(p.spec); cache.current.set(p.id, model); group.add(model.root); }
      syncPlane(model, p, dt);
      if (p === g.player && b.camera === "cockpit" && p.alive) model.root.visible = false;
    }
    for (const s of g.ships) {
      let model = shipCache.current.get(s);
      if (!model) { model = buildShip(s); shipCache.current.set(s, model); group.add(model); }
      model.position.set(s.pos.x, -s.sink, s.pos.z); model.rotation.y = s.heading;
    }
    for (const d of g.debris) {
      let model = debrisCache.current.get(d);
      if (!model) { model = buildWing(d.spec, d.side).group; debrisCache.current.set(d, model); group.add(model); }
      model.position.set(d.pos.x, d.pos.y, d.pos.z); model.rotation.set(d.rot.x, d.rot.y, d.rot.z);
    }
    fx.count = Math.min(g.particles.length, 700);
    g.particles.slice(0, 700).forEach((p, i) => {
      dummy.position.set(p.pos.x, p.pos.y, p.pos.z);
      dummy.scale.setScalar(Math.max(0.01, p.size * (1 - p.age / p.life * 0.5)));
      dummy.updateMatrix(); fx.setMatrixAt(i, dummy.matrix);
      col.set(p.kind === "smoke" ? "#363a3e" : p.kind === "splash" ? "#d4f1ff" : p.kind === "spark" ? "#fff1ae" : p.age / p.life < 0.3 ? "#ffda50" : "#e45716");
      fx.setColorAt(i, col);
    });
    fx.instanceMatrix.needsUpdate = true;
    if (fx.instanceColor) fx.instanceColor.needsUpdate = true;
    const bp = tracers.geometry.attributes["position"] as THREE.BufferAttribute;
    const bc = tracers.geometry.attributes["color"] as THREE.BufferAttribute;
    g.bullets.slice(0, 3000).forEach((b, i) => {
      const k = b.kind === "rocket" ? 0.035 : 0.018;
      bp.setXYZ(i * 2, b.pos.x, b.pos.y, b.pos.z);
      bp.setXYZ(i * 2 + 1, b.pos.x - b.vel.x * k, b.pos.y - b.vel.y * k, b.pos.z - b.vel.z * k);
      col.set(b.team === 0 ? "#fff6b4" : "#ff6351");
      bc.setXYZ(i * 2, col.r, col.g, col.b); bc.setXYZ(i * 2 + 1, col.r, col.g, col.b);
    });
    bp.needsUpdate = true; bc.needsUpdate = true;
    tracers.geometry.setDrawRange(0, Math.min(g.bullets.length, 3000) * 2);
    const p = g.player;
    q.set(p.q.x, p.q.y, p.q.z, p.q.w);
    const f = planeForward(p);
    if (b.camera === "cockpit" && p.alive) {
      offset.set(0, p.spec.radius * 1.25, -p.spec.length * 0.15).applyQuaternion(q);
      camera.position.set(p.pos.x + offset.x, p.pos.y + offset.y, p.pos.z + offset.z);
      camera.quaternion.copy(q);
    } else {
      offset.set(0, p.spec.length * 0.5 + 4, p.spec.length * 2.5 + 18).applyQuaternion(q);
      camPos.set(p.pos.x + offset.x, p.pos.y + offset.y, p.pos.z + offset.z);
      camera.position.lerp(camPos, 1 - Math.exp(-4 * dt));
      const pu = planeUp(p); up.set(pu.x, pu.y, pu.z);
      camera.up.lerp(up, 1 - Math.exp(-2 * dt)).normalize();
      look.set(p.pos.x + f.x * p.spec.length * 2, p.pos.y + f.y * p.spec.length * 2 + 2, p.pos.z + f.z * p.spec.length * 2);
      camera.lookAt(look);
    }
    if (!hasReady.current) { hasReady.current = true; ready(); }
  });
  useEffect(() => () => { group.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); } }); }, [group]);
  return <primitive object={group} />;
}
export function FlightScene({ bridge }: { bridge: React.MutableRefObject<SceneBridge> }) {
  const wrapper = useRef<HTMLDivElement>(null);
  const world = bridge.current.game?.world;
  return <div className="flight-canvas" ref={wrapper}>
    <Canvas dpr={[1, 1.5]} camera={{ fov: 58, near: 0.4, far: 85000 }} gl={{ antialias: true }}>
      <color attach="background" args={["#a5cadf"]} />
      <fog attach="fog" args={["#a5cadf", 13000, 46000]} />
      <hemisphereLight args={["#d5eaff", "#566044", 1.8]} />
      <directionalLight position={[-6000, 12000, 5000]} intensity={2.5} color="#fff2d8" />
      <Environment resolution={64}><Lightformer intensity={1.4} position={[0, 50, 0]} rotation-x={Math.PI / 2} scale={[100, 100, 1]} /><Lightformer color="#bfdcff" intensity={0.6} position={[50, 5, 0]} rotation-y={Math.PI / 2} scale={[80, 80, 1]} /></Environment>
      {world && <WorldScene world={world} />}
      <Actors bridge={bridge} ready={() => wrapper.current?.setAttribute("data-scene-ready", "true")} />
    </Canvas>
  </div>;
}
