import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ChevronRight, Crosshair, Maximize, Pause, Plane as PlaneIcon, Play, RotateCcw, Settings2, X, Navigation } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Game, type Mode } from "../sim/game";
import { PLANES, getSpec } from "../sim/specs";
import { cycleFlaps, planeForward, toggleGear, toggleSpoilers } from "../sim/flight";
import { clamp, v3, qFromYawPitchRoll } from "../sim/math";
import { surfaceHeight } from "../sim/world";
import { FlightScene, type SceneBridge } from "../scene/Scene";

export function FlightGame() {
  const [selected, setSelected] = useState("falcao");
  const [mode, setMode] = useState<Mode>("free");
  const [flight, setFlight] = useState(false);
  const [paused, setPaused] = useState(false);
  const [help, setHelp] = useState(false);
  const [, redraw] = useState(0);
  const held = useRef(new Set<string>());
  const initial = useRef<Game | null>(null);
  if (!initial.current) {
    const g = new Game("free", getSpec("falcao"));
    g.player.pos = v3(850, 520, 2300); g.player.q = qFromYawPitchRoll(-0.15, 0);
    g.player.vel = v3(14, 0, -100); g.player.speed = 100; g.player.onGround = false;
    g.player.gearDown = false; g.player.gearPos = 0; g.player.flaps = 0; g.player.flapPos = 0;
    initial.current = g;
  }
  const bridge = useRef<SceneBridge>({ game: initial.current, paused: true, camera: "chase", selected, stepInput: () => {} });
  const game = bridge.current.game ?? initial.current;
  bridge.current.paused = !flight || paused || help;
  bridge.current.stepInput = (dt) => {
    const g = bridge.current.game; if (!g) return;
    const h = held.current; const c = g.player.ctl;
    c.pitch = Number(h.has("ArrowDown")) - Number(h.has("ArrowUp"));
    c.roll = Number(h.has("ArrowRight") || h.has("KeyD")) - Number(h.has("ArrowLeft") || h.has("KeyA"));
    c.yaw = Number(h.has("KeyE")) - Number(h.has("KeyQ"));
    c.throttle = clamp(c.throttle + (Number(h.has("KeyW")) - Number(h.has("KeyS"))) * dt * 0.35, 0, 1);
    c.brake = h.has("KeyB"); c.fire = h.has("Space"); c.rocket = h.has("KeyR");
    g.events.length = 0;
  };
  const start = () => {
    const spec = getSpec(selected); if (mode === "combat" && !spec.armed) return;
    bridge.current.game = new Game(mode, spec, initial.current?.world); bridge.current.camera = "chase";
    held.current.clear(); setPaused(false); setFlight(true);
  };
  useEffect(() => { const id = setInterval(() => redraw(v => v + 1), 150); return () => clearInterval(id); }, []);
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(e.code)) e.preventDefault();
      held.current.add(e.code); if (e.repeat || !flight) return;
      const p = bridge.current.game?.player; if (!p) return;
      if (e.code === "KeyG") toggleGear(p);
      if (e.code === "KeyF") cycleFlaps(p);
      if (e.code === "KeyV") toggleSpoilers(p);
      if (e.code === "KeyC") bridge.current.camera = bridge.current.camera === "chase" ? "cockpit" : "chase";
      if (e.code === "Escape" || e.code === "KeyP") setPaused(v => !v);
    };
    const up = (e: KeyboardEvent) => held.current.delete(e.code);
    const blur = () => { held.current.clear(); if (flight) setPaused(true); };
    window.addEventListener("keydown", down); window.addEventListener("keyup", up); window.addEventListener("blur", blur);
    return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); window.removeEventListener("blur", blur); };
  }, [flight]);
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    Object.assign(window, { __game: { get state() { return bridge.current.game; }, sim: (s: number) => { for (let i = 0; i < s * 60; i++) bridge.current.game?.step(1 / 60); redraw(v => v + 1); } } });
    return () => { Reflect.deleteProperty(window, "__game"); };
  }, []);
  if (!game) return null;
  const p = game.player; const spec = getSpec(selected); const f = planeForward(p);
  const heading = (Math.atan2(-f.x, -f.z) * 180 / Math.PI + 360) % 360;
  const key = (code: string, label: string, icon: React.ReactNode) => <Button variant="flight" className="touch-key" aria-label={label} onPointerDown={e => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); held.current.add(code); }} onPointerUp={() => held.current.delete(code)} onPointerCancel={() => held.current.delete(code)}>{icon}</Button>;
  return <main className={`flight-app ${flight ? "is-flying" : "in-hangar"}`}>
    <FlightScene bridge={bridge} /><div className="scene-vignette" />
    <header className="game-header"><div className="wordmark"><PlaneIcon size={25} /><span>FLIGTH SIMULATER<small>ARQUIPÉLAGO DO NORTE</small></span></div><span className="header-center"><i className="status-dot" />{flight ? mode === "free" ? "VOO LIVRE" : "DOGFIGHT" : "BASE AÉREA · 36° N"}</span><div className="header-tools"><Button variant="flight" size="icon" title="Controlos" aria-label="Controlos" onClick={() => setHelp(true)}><Settings2 /></Button><Button variant="flight" size="icon" title="Ecrã inteiro" aria-label="Ecrã inteiro" onClick={() => { if (document.fullscreenElement) void document.exitFullscreen(); else void document.documentElement.requestFullscreen?.(); }}><Maximize /></Button>{flight && <Button variant="flight" size="icon" aria-label="Pausa" onClick={() => setPaused(true)}><Pause /></Button>}</div></header>
    {!flight ? <><section className="hangar-title"><div className="eyebrow"><span /> PRONTO PARA DESCOLAR</div><h1>O céu é teu.</h1><p>Escolhe o teu avião. Traça o teu rumo.</p></section><div className="world-tag"><Navigation size={16} /><span>ARQUIPÉLAGO DO NORTE<small>40 × 40 KM · CIDADE · OCEANO</small></span></div><section className="flight-planner"><div className="planner-head"><span>PLANO DE VOO</span><small>01 / PRÉ-VOO</small></div><div className="planner-grid"><div className="plane-selection"><div className="section-label">01 / AERONAVE</div><div className="plane-options">{PLANES.map((a, i) => <Button key={a.id} variant="aircraft" className={selected === a.id ? "selected" : ""} onClick={() => setSelected(a.id)}><small>0{i + 1}</small><span><strong>{a.name}</strong><small>{a.engine === "prop" ? i === 0 ? "TREINO" : "CAÇA A HÉLICE" : a.engine === "jet" ? "CAÇA A JATO" : "COMERCIAL"}</small></span><PlaneIcon /></Button>)}</div><p className="selected-spec">{spec.blurb}</p></div><div className="mode-selection"><div className="section-label">02 / MISSÃO</div><Button variant="mission" className={mode === "free" ? "selected" : ""} onClick={() => setMode("free")}><Navigation /><span><strong>Voo livre</strong><small>Explora sem limites</small></span><i className="radio-selected" /></Button><Button variant="mission" className={mode === "combat" ? "selected" : ""} onClick={() => setMode("combat")}><Crosshair /><span><strong>Dogfight</strong><small>6 caças · 5 navios</small></span><i className="radio-selected" /></Button></div><div className="launch-area"><small><i className="status-dot" />{mode === "free" ? "PISTA 36 · VENTO CALMO" : "COMBATE AÉREO E NAVAL"}</small><Button variant="launch" disabled={mode === "combat" && !spec.armed} onClick={start}>Iniciar voo <ChevronRight /></Button><Button variant="flight" onClick={() => setHelp(true)}><Settings2 /> Controlos de voo</Button>{mode === "combat" && !spec.armed && <small className="warning-text">Escolhe um avião armado.</small>}</div></div></section><footer className="hangar-footer"><span>FLIGTH SIMULATER / SIMULAÇÃO DE VOO</span><span>36° N · 09° W</span></footer></> : <>
      <div className="flight-readouts"><div><small>VELOCIDADE</small><strong>{Math.round(p.speed * 3.6)}<span>km/h</span></strong></div><div><small>ALTITUDE</small><strong>{Math.round(p.pos.y)}<span>m</span></strong><small>{Math.round(p.pos.y - surfaceHeight(p.pos.x, p.pos.z))} m AGL</small></div></div><div className="flight-heading"><small>RUMO</small><strong>{Math.round(heading).toString().padStart(3, "0")}°</strong><span>│ │ │ ▲ │ │ │</span></div><div className="flight-reticle">＋</div><div className="flight-status"><strong>{p.spec.name}</strong><small>{p.gLoad.toFixed(1)} G · INTEGRIDADE {Math.max(0, Math.round(p.hp))}%</small>{mode === "combat" && <><span>{game.kills} / 6 CAÇAS · {game.shipsSunk} / 5 NAVIOS</span><small>{Math.max(0, p.ammo)} MUNIÇÕES · {p.rockets} FOGUETES</small></>}</div>{game.messageT > 0 && <div className="flight-message">{game.message}</div>}{p.stalled && <div className="stall-warning">PERDA DE SUSTENTAÇÃO</div>}
      <div className="mobile-flight-controls"><div className="touch-stick"><div>{key("ArrowUp", "Baixar o nariz", <ArrowUp />)}</div><div>{key("ArrowLeft", "Rolar à esquerda", <ArrowLeft />)}{key("ArrowDown", "Subir o nariz", <ArrowDown />)}{key("ArrowRight", "Rolar à direita", <ArrowRight />)}</div><div>{key("KeyQ", "Leme esquerdo", "Q")}{key("KeyE", "Leme direito", "E")}</div></div><div className="touch-actions">{key("KeyW", "Acelerar", "+")}{key("KeyS", "Reduzir potência", "−")}{key("KeyB", "Travar", "B")}{mode === "combat" && <>{key("Space", "Disparar", <Crosshair />)}{key("KeyR", "Foguete", <Navigation />)}</>}</div></div>
      <div className="cockpit-bar"><div className="throttle"><small>POTÊNCIA</small><input aria-label="Potência" type="range" min="0" max="100" value={Math.round(p.ctl.throttle * 100)} onChange={e => { p.ctl.throttle = Number(e.target.value) / 100; redraw(v => v + 1); }} /><strong>{Math.round(p.ctl.throttle * 100)}%</strong></div><div className="systems"><Button variant="system" aria-pressed={p.flaps > 0} onClick={() => cycleFlaps(p)}>FLAPS <b>{p.flaps * 20}°</b></Button><Button variant="system" aria-pressed={p.spoilers} onClick={() => toggleSpoilers(p)}>SPLR <b>{p.spoilers ? "ON" : "OFF"}</b></Button><Button variant="system" aria-pressed={p.gearDown} onClick={() => toggleGear(p)}>TREM <b>{p.gearPos > 0.98 ? "BAIXO" : p.gearPos < 0.02 ? "CIMA" : "…"}</b></Button><Button variant="system" onClick={() => { bridge.current.camera = bridge.current.camera === "chase" ? "cockpit" : "chase"; }}>CÂMARA</Button></div></div>
    </>}
    {flight && (paused || game.status !== "playing") && <div className="modal-backdrop"><section className="game-modal"><div className="eyebrow">{game.status === "dead" ? "FIM DO VOO" : game.status === "won" ? "MISSÃO CONCLUÍDA" : "PAUSA"}</div><h2>{game.status === "dead" ? "Avião perdido." : game.status === "won" ? "Céu limpo." : "Uma pausa no céu."}</h2><p>{game.status === "dead" ? "O avião foi destruído." : p.spec.name}</p>{game.status === "playing" && <Button variant="launch" onClick={() => setPaused(false)}><Play /> Continuar voo</Button>}<Button variant="flight" onClick={start}><RotateCcw /> Recomeçar</Button><Button variant="flight" onClick={() => { setFlight(false); setPaused(false); }}>Voltar ao hangar</Button></section></div>}
    {help && <div className="modal-backdrop help-overlay"><section className="game-modal controls-modal"><Button variant="flight" size="icon" className="modal-close" aria-label="Fechar controlos" onClick={() => setHelp(false)}><X /></Button><div className="eyebrow">CHECKLIST DO PILOTO</div><h2>Controlos de voo</h2><dl className="controls-list">{[["W / S", "Aumentar / reduzir potência"], ["↑ / ↓", "Baixar / subir o nariz"], ["← / → ou A / D", "Rolar à esquerda / direita"], ["Q / E", "Leme e direção no solo"], ["F", "Flaps: 0°, 20°, 40°"], ["V", "Abrir / fechar spoilers"], ["G", "Recolher / baixar o trem"], ["B (manter)", "Travões das rodas"], ["Espaço / R", "Metralhadoras / foguetes"], ["C", "Câmara exterior / cockpit"], ["P / Esc", "Pausa"]].map(([k, text]) => <div key={k}><dt>{k}</dt><dd>{text}</dd></div>)}</dl><p>Na pista, aumenta a potência. Acima de 160 km/h, puxa suavemente o nariz para cima.</p><Button variant="launch" onClick={() => setHelp(false)}>Pronto para voar <ChevronRight /></Button></section></div>}
  </main>;
}
