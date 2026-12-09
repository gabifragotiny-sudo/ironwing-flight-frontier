export type EngineKind = "prop" | "jet" | "twin";

export interface PlaneSpec {
  id: string;
  name: string;
  blurb: string;
  armed: boolean;
  // physics
  mass: number; // kg
  wingArea: number; // m2
  thrust: number; // N static
  propVmax: number; // m/s where prop thrust fades (0 = jet)
  cd0: number;
  kInduced: number;
  vStall: number; // m/s clean, for control effectiveness
  pitchRate: number; // rad/s
  rollRate: number;
  yawRate: number;
  gMax: number;
  gearH: number; // m from centre to wheels
  bellyH: number;
  ammo: number;
  rockets: number;
  // visuals
  engine: EngineKind;
  length: number;
  span: number;
  radius: number;
  rootChord: number;
  tipChord: number;
  sweep: number;
  wingY: number;
  color: string;
  accent: string;
}

export const PLANES: PlaneSpec[] = [
  {
    id: "gaivota",
    name: "Gaivota T-1",
    blurb: "Avião de treino a hélice. Lento, dócil e fácil de aterrar.",
    armed: true,
    mass: 1100,
    wingArea: 16,
    thrust: 4600,
    propVmax: 120,
    cd0: 0.03,
    kInduced: 0.055,
    vStall: 27,
    pitchRate: 1.1,
    rollRate: 2.0,
    yawRate: 0.5,
    gMax: 5,
    gearH: 1.5,
    bellyH: 0.7,
    ammo: 400,
    rockets: 4,
    engine: "prop",
    length: 8,
    span: 11,
    radius: 0.65,
    rootChord: 1.7,
    tipChord: 1.3,
    sweep: 0,
    wingY: 0.55,
    color: "#e8e4d8",
    accent: "#c8402a",
  },
  {
    id: "falcao",
    name: "Falcão Mk II",
    blurb: "Caça a hélice da velha guarda. Ágil e muito bom em combate próximo.",
    armed: true,
    mass: 3000,
    wingArea: 22.5,
    thrust: 17000,
    propVmax: 270,
    cd0: 0.022,
    kInduced: 0.06,
    vStall: 37,
    pitchRate: 1.3,
    rollRate: 2.6,
    yawRate: 0.5,
    gMax: 8,
    gearH: 1.7,
    bellyH: 0.8,
    ammo: 900,
    rockets: 8,
    engine: "prop",
    length: 9.2,
    span: 11.2,
    radius: 0.7,
    rootChord: 2.5,
    tipChord: 1.1,
    sweep: 0.2,
    wingY: -0.4,
    color: "#5d6b4a",
    accent: "#d9b23a",
  },
  {
    id: "raio",
    name: "Raio F-9",
    blurb: "Caça a jato. Muito rápido, sobe como um foguete, exige espaço para virar.",
    armed: true,
    mass: 9000,
    wingArea: 28,
    thrust: 62000,
    propVmax: 0,
    cd0: 0.02,
    kInduced: 0.11,
    vStall: 58,
    pitchRate: 1.2,
    rollRate: 3.4,
    yawRate: 0.4,
    gMax: 9,
    gearH: 1.9,
    bellyH: 0.9,
    ammo: 1200,
    rockets: 12,
    engine: "jet",
    length: 15,
    span: 9.6,
    radius: 0.85,
    rootChord: 4.6,
    tipChord: 1.2,
    sweep: 3.2,
    wingY: 0.1,
    color: "#8e98a3",
    accent: "#2f4f7a",
  },
  {
    id: "atlas",
    name: "Atlas 320",
    blurb: "Avião comercial bimotor. Pesado e lento a reagir. Sem armas.",
    armed: false,
    mass: 60000,
    wingArea: 122,
    thrust: 230000,
    propVmax: 0,
    cd0: 0.021,
    kInduced: 0.045,
    vStall: 70,
    pitchRate: 0.45,
    rollRate: 0.7,
    yawRate: 0.25,
    gMax: 2.8,
    gearH: 3.6,
    bellyH: 2.0,
    ammo: 0,
    rockets: 0,
    engine: "twin",
    length: 37,
    span: 34,
    radius: 1.95,
    rootChord: 6.2,
    tipChord: 1.6,
    sweep: 6.5,
    wingY: -0.6,
    color: "#f1f3f5",
    accent: "#1f6fb5",
  },
];

export const ENEMY_SPEC: PlaneSpec = {
  ...(PLANES[1] as PlaneSpec),
  id: "inimigo",
  name: "Inimigo",
  color: "#4a4d52",
  accent: "#b3261e",
  ammo: 99999,
  rockets: 0,
};

export const getSpec = (id: string): PlaneSpec =>
  PLANES.find((p) => p.id === id) ?? (PLANES[1] as PlaneSpec);
