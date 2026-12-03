"use client";
import { RIFLE } from "./shared/tuning";
import { blocks } from "./shared/world";
import { memo, Suspense, useEffect, useRef, useState, useCallback, useMemo } from "react";
import { Group } from "three";
import { idleCommand, pressAimOrSprint, LIMIT, HEALTH_RULES } from "./shared/protocol";
import { FrameSampler, type FrameSample } from "../../components/FrameSampler";
import { FrameGraph, windowMs } from "../../components/FrameGraph";
import { BenchmarkSession, readInputTape, type RunStats } from "./benchmark";
import { KillcamSession, type SessionRecording } from "./session";
import { SpatialAudio } from "./audio";
import { useLoader } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import { FBXLoader } from "three/examples/jsm/loaders/FBXLoader.js";
import { GameCanvas, PrefabRoot, registerComponent } from "react-three-game/viewer";
import { BASE_PATH, withBasePath } from "../../basePath";
import { asset, animationURLs } from "./assets";
import { relayYardScene } from "./scene";
import { TouchControls } from "./components/TouchControls";
import { CharacterComponent } from "./components/CharacterComponent";
import { PlayerControllerComponent } from "./components/PlayerControllerComponent";
import { SpawnPointComponent } from "./components/SpawnPointComponent";
import { SurfaceComponent } from "./components/SurfaceComponent";
import { SessionContext, SessionDriver, WorldAudioComponent, MatchManagerComponent, type FPSSession } from "./components/SessionSystems";
import { CombatEffects, GrenadeEffects, MuzzleContext } from "./components/CombatEffects";

import "./style.css";

registerComponent(MatchManagerComponent);
registerComponent(WorldAudioComponent);
registerComponent(PlayerControllerComponent);
registerComponent(CharacterComponent);
registerComponent(SpawnPointComponent);
registerComponent(SurfaceComponent);

/** Serialize only on save, yielding between chunks so long matches keep rendering. */
async function recordingBlob({ frames, ...header }: SessionRecording) {
  const parts: BlobPart[] = [JSON.stringify(header).slice(0, -1), ',"frames":['];
  for (let i = 0; i < frames.length; i += 120) {
    if (i > 0) {
      parts.push(",");
      await new Promise(resolve => setTimeout(resolve, 0));
    }
    parts.push(new Blob([JSON.stringify(frames.slice(i, i + 120)).slice(1, -1)]));
  }
  return new Blob([...parts, "]}"], { type: "application/json" });
}

export default function FPSPage() {
  const [live, setLive] = useState(() => new KillcamSession()),
    [playing, setPlaying] = useState(false),
    [started, setStarted] = useState(false),
    [frame, setFrame] = useState(0),
    [touchControls, setTouchControls] = useState(false),
    [ready, setReady] = useState(false);
  const [profile, setProfile] = useState(false);
  useEffect(() => { setProfile(new URLSearchParams(location.search).get("profile") === "1"); }, []);
  const [loaded, setLoaded] = useState<{ name: string; tape: ReturnType<typeof readInputTape> } | null>(null);
  const [fileError, setFileError] = useState("");
  const [reading, setReading] = useState(false);
  const [bench, setBench] = useState<BenchmarkSession | null>(null);
  const [result, setResult] = useState<RunStats | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedTick, setSavedTick] = useState<number | null>(null);
  const [samples, setSamples] = useState<FrameSample[]>([]);
  const sample = useCallback((next: FrameSample) => {
    bench?.sampleRender(next);
    setSamples(prev => [...prev.filter(p => p.time > next.time - windowMs), next]);
  }, [bench]);
  const onHud = useCallback(() => setFrame(n => n + 1), []);
  const runtime = bench ?? live;
  const match = runtime.state;
  const liveMatch = live.liveState;
  const [audio] = useState(() => new SpatialAudio());
  const enableAudio = () => audio.enable();
  useEffect(() => () => audio.dispose(), [audio]);
  useEffect(() => { if (!playing) audio.stop(); }, [playing, audio]);
  const onReady = useCallback(() => setReady(true), []);
  const active = useRef(false),
    dragLook = useRef(false);
  active.current = playing && !profile;
  const touchMode = useRef(false);
  touchMode.current = touchControls;
  useEffect(() => { setTouchControls(window.matchMedia("(pointer: coarse)").matches); }, []);
  const host = useRef<HTMLDivElement>(null),
    input = useRef(idleCommand()),
    keys = useRef(new Set<string>());
  useEffect(() => {
    Object.assign(input.current, idleCommand());
    input.current.yaw = live.liveState.actors[0].yaw;
    input.current.pitch = live.liveState.actors[0].pitch;
  }, [live]);
  useEffect(() => {
    const clear = () => {
      keys.current.clear();
      Object.assign(input.current, {
        forward: 0,
        right: 0,
        fire: false,
        sprint: false,
        aim: false,
        reload: false,
        jump: false, crouch: false, grenade: false,
      });
    };
    const sync = () => {
      const k = keys.current;
      input.current.forward = Number(k.has("KeyW")) - Number(k.has("KeyS"));
      input.current.right = Number(k.has("KeyD")) - Number(k.has("KeyA"));
      input.current.crouch = k.has("KeyC");
    };
    const key = (e: KeyboardEvent) => {
      if (!active.current) return;
      if (e.code === "Escape") {
        setPlaying(false);
        document.exitPointerLock();
        clear();
        return;
      }
      if (
        ["Space", "KeyW", "KeyA", "KeyS", "KeyD", "KeyR", "KeyC", "KeyG", "ShiftLeft"].includes(
          e.code,
        )
      )
        e.preventDefault();
      if (e.type === "keydown") {
        keys.current.add(e.code);
        if (e.code === "ShiftLeft" && !e.repeat) pressAimOrSprint(input.current, "sprint");
        if (e.code === "Space" && !e.repeat) input.current.jump = true;
        if (e.code === "KeyR" && !e.repeat) input.current.reload = true;
        if (e.code === "KeyG" && !e.repeat) input.current.grenade = true;
      } else {
        keys.current.delete(e.code);
        if (e.code === "ShiftLeft") input.current.sprint = false;
      }
      sync();
    };
    const mouse = (e: MouseEvent) => {
      if (
        !active.current || touchMode.current ||
        (!document.pointerLockElement && (!dragLook.current || !e.buttons))
      )
        return;
      input.current.yaw -= e.movementX * 0.002;
      input.current.pitch = Math.max(
        -1.4,
        Math.min(1.4, input.current.pitch - e.movementY * 0.002),
      );
    };
    const button = (e: MouseEvent) => {
      if (!active.current || touchMode.current) return;
      if (e.type === "mousedown") audio.enable();
      if (e.button === 0) input.current.fire = e.type === "mousedown";
      if (e.button === 2) {
        if (e.type === "mousedown") pressAimOrSprint(input.current, "aim");
        else input.current.aim = false;
      }
    };
    const lock = () => {
      if (!dragLook.current) setPlaying(!!document.pointerLockElement);
      clear();
    };
    const blur = () => {
      setPlaying(false);
      document.exitPointerLock();
      clear();
    };
    document.addEventListener("pointerlockchange", lock);
    window.addEventListener("keydown", key);
    window.addEventListener("keyup", key);
    window.addEventListener("mousemove", mouse);
    window.addEventListener("mousedown", button);
    window.addEventListener("mouseup", button);
    window.addEventListener("blur", blur);
    return () => {
      clear();
      document.exitPointerLock();
      document.removeEventListener("pointerlockchange", lock);
      window.removeEventListener("keydown", key);
      window.removeEventListener("keyup", key);
      window.removeEventListener("mousemove", mouse);
      window.removeEventListener("mousedown", button);
      window.removeEventListener("mouseup", button);
      window.removeEventListener("blur", blur);
    };
  }, []);
  const start = async () => {
    enableAudio();
    if (touchMode.current || dragLook.current) {
      dragLook.current = true;
      setPlaying(true);
    } else {
      try {
        await host.current?.querySelector("canvas")?.requestPointerLock();
      } catch {
        dragLook.current = true;
        setPlaying(true);
      }
    }
    setStarted(true);
  };
  useEffect(() => {
    if (liveMatch.winner !== null && !runtime.killcam && !live.showingDeath) { document.exitPointerLock(); setPlaying(false); }
  }, [match, frame]);
  useEffect(() => {
    if (bench?.finished) { setResult(bench.stats()); setBench(null); setPlaying(false); }
  }, [bench, frame]);
  const review = playing && live.awaitingRespawn && !bench;
  useEffect(() => { setSavedTick(null); }, [live]);
  const respawn = () => {
    if (liveMatch.winner !== null) { setPlaying(false); document.exitPointerLock(); }
    else live.requestRespawn();
    keys.current.clear();
    Object.assign(input.current, idleCommand());
  };
  const save = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const recording = live.fullRecording();
      const tick = recording.frames.at(-1)!.tick;
      const url = URL.createObjectURL(await recordingBlob(recording));
      const link = document.createElement("a");
      link.href = url; link.download = `relay-yard-session-${tick}.json`;
      link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
      setSavedTick(tick);
    } finally { setSaving(false); }
  };
  const saveLabel = saving ? "Saving session…" : savedTick === liveMatch.tick ? "Session saved" : "Save full session";
  const runProfile = () => {
    if (!loaded) return;
    enableAudio();
    setSamples([]); setResult(null); setBench(new BenchmarkSession(loaded.tape)); setPlaying(true);
  };
  useEffect(() => {
    if (!started) return;
    const key = (e: KeyboardEvent) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.code === "KeyY") void save();
      else if (review && e.code === "KeyF") respawn();
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [started, review, saving, live]);
  const a = match.actors[runtime.viewActorId],
    hit = match.shots.some((s) => s.shooter === runtime.viewActorId && s.hit),
    minutes = Math.floor(match.time / 60),
    seconds = Math.floor(match.time % 60);
  return (
    <main className={`fps${touchControls ? " fps-touch-mode" : ""}`} ref={host} onContextMenu={(e) => e.preventDefault()}>
      <GameCanvas>
        {bench && playing && <FrameSampler onSample={sample} />}
        <Suspense fallback={null}>
          <FPSScene
            runtime={runtime}
            match={match}
            input={input}
            playing={playing}
            onReady={onReady}
            audio={audio}
            onHud={onHud}
          />
        </Suspense>
      </GameCanvas>
      <div className="fps-hurt" aria-hidden="true" style={{ opacity: playing ? Math.max(0, 1 - a.hp / HEALTH_RULES.max) : 0 }} />
      <div hidden={!playing}>
        <div className="fps-top">
          <div className="fps-brand">
            POCKIT <span> / FIELD OPERATIONS</span>
            <small>RELAY YARD · TEAM DEATHMATCH</small>
          </div>
          <div className="fps-score">
            <b>{match.scores[0]}</b>
            <span>
              {minutes}:{String(seconds).padStart(2, "0")}
              <small>FIRST TO {LIMIT}</small>
            </span>
            <b>{match.scores[1]}</b>
          </div>
        </div>
        <div className="fps-map">
          <svg viewBox="-44 -26 88 52" aria-label="Team radar">
            {blocks
              .filter((b) => b.showOnRadar)
              .map((b, i) => (
                <rect
                  key={i}
                  x={b.p[0] - b.size[0] / 2}
                  y={b.p[2] - b.size[2] / 2}
                  width={b.size[0]}
                  height={b.size[2]}
                  fill="#66716b"
                />
              ))}
            {match.actors
              .filter((b) => b.team === a.team && b.hp > 0)
              .map((b) => (
                <circle
                  key={b.id}
                  cx={b.x}
                  cy={b.z}
                  r={b.id === runtime.viewActorId ? 1.1 : 0.65}
                  fill={b.id === runtime.viewActorId ? "#fff" : "#78ddc8"}
                />
              ))}
          </svg>
          <span>N ↑ / RELAY YARD</span>
        </div>
        <div className={`fps-cross ${hit ? "hit" : ""}`}>{hit ? "×" : "+"}</div>
        <div className="fps-feed">
          {match.feed.map((line, i) => (
            <div key={i}>{line}</div>
          ))}
        </div>
        <div className="fps-bottom">
          <div className="fps-health">
            <small>{runtime.killcam ? `${a.name} / KILLER VIEW` : "REMILIO / ALPHA"}</small>
            <strong>
              {Math.ceil(a.hp)} <span>HEALTH</span>
            </strong>
            <meter min={0} max={HEALTH_RULES.max} value={a.hp} />
            <small>
              {a.kills} KILLS / {a.deaths} DEATHS
            </small>
          </div>
          <div className="fps-ammo">
            <small>RY–01 CARBINE · {a.grenades} GRENADES</small>
            <strong>
              {a.throwing > 0 ? "THROWING" : a.reload > 0 ? "RELOADING" : a.ammo}
              <span> / {RIFLE.magazineSize}</span>
            </strong>
            <small>
              {touchControls ? (a.ammo === 0 ? "TAP RELOAD" : "HOLD AIM TO SCOPE") : (a.ammo === 0 ? "PRESS R TO RELOAD" : "R RELOAD · RMB AIM")}
            </small>
          </div>
        </div>
      </div>
      {playing && runtime.killcam && !review && (
        <div className="fps-killcam"><strong>DEATH REPLAY · {a.name}</strong>
          <span>Recorded server view</span></div>
      )}
      {review && <div className="fps-death fps-review">
        <h2>Death replay complete</h2>
        <button onClick={respawn}>{liveMatch.winner !== null ? "F · Match results" : "Press F to respawn"}</button>
      </div>}
      {playing && !profile && touchControls && !runtime.killcam && <TouchControls input={input} onPause={() => setPlaying(false)} />}
      {bench && playing && <aside className="fps-perf-live">
        <strong>{bench.currentFps.toFixed(0)} FPS</strong> · Tick {bench.state.tick} / {bench.clip.commands.length}
        <FrameGraph samples={samples} />
      </aside>}
      {!playing && profile && <div className="fps-menu"><section>
        <h2>Replay profiler</h2>
        <label>Session JSON <input type="file" accept=".json,application/json" disabled={reading || !ready}
          onChange={async e => {
            const file = e.target.files?.[0];
            if (!file) return;
            setReading(true); setFileError(""); setResult(null); setLoaded(null); setBench(null);
            try { setLoaded({ name: file.name, tape: readInputTape(await file.text()) }); }
            catch (err) { setFileError(err instanceof Error ? err.message : "Unable to read session."); }
            finally { setReading(false); }
          }} /></label>
        {fileError && <p role="alert">{fileError}</p>}
        {loaded && <p>{loaded.name} · {(loaded.tape.commands.length / 60).toFixed(1)} seconds</p>}
        <button disabled={!loaded || !ready || reading} onClick={runProfile}>
          {reading ? "Reading session…" : result ? "Run again" : "Run profile"}
        </button>
        {bench && <button onClick={() => setPlaying(true)}>Resume profile</button>}
        {result && <p role="status">Average {result.fps.toFixed(1)} FPS · Frame p95 {result.frameP95.toFixed(1)} ms<br />
          {result.slowFrames} / {result.frames} frame intervals over 17.2 ms · {result.ticks} simulation ticks<br />
          Sampled CPU {result.cpuP95?.toFixed(1) ?? "n/a"} ms · GPU {result.gpuP95?.toFixed(1) ?? "n/a"} ms (p95)<br />
          Session CPU p95 {result.sessionP95.toFixed(2)} ms/frame<br />
          Controllers {result.controllersMean.toFixed(2)} ms/tick · Rules + physics {result.rulesMean.toFixed(2)} ms/tick</p>}
      </section></div>}
      {!playing && !profile && (
        <div className="fps-menu">
          <section>
            <h1>
              RELAY
              <br />
              <em>YARD.</em>
            </h1>
            <div className="fps-actions">
              {liveMatch.winner !== null ? (
                <>
                  <h2>
                    {liveMatch.winner === 2
                      ? "DRAW"
                      : liveMatch.winner === 0
                        ? "ALPHA WINS"
                        : "BRAVO WINS"}
                  </h2>
                  <p>
                    {a.kills} kills · {a.deaths} deaths
                  </p>
                  <button
                    onClick={() => {
                      setLive(new KillcamSession());
                      setStarted(false);
                    }}
                  >
                    NEW MATCH →
                  </button>
                </>
              ) : (
                <button disabled={!ready} onPointerDown={e => { if (e.pointerType === "touch") setTouchControls(true); }} onClick={start}>
                  {!ready ? "LOADING SQUADS →" : started ? "RESUME OPERATION →" : "PLAY"}
                </button>
              )}
              {started && <button onClick={save} disabled={saving}>{saveLabel}</button>}
              <a href={withBasePath("/demo/fps/editor")}>EDIT MAP ↗</a>
            </div>
            {touchControls ? <p className="fps-touch-hint">Drag left to move · Drag right to look<br />Push the stick farther to sprint.</p> : <div className="fps-keys">
              <span><kbd>WASD</kbd> Move</span>
              <span><kbd>Mouse</kbd> Look</span>
              <span><kbd>LMB / RMB</kbd> Fire / aim</span>
              <span><kbd>Shift</kbd> Sprint</span>
              <span><kbd>Space</kbd> Jump</span>
              <span><kbd>C</kbd> Crouch</span>
              <span><kbd>G</kbd> Grenade</span>
              <span><kbd>R</kbd> Reload</span>
              <span><kbd>Y</kbd> Save replay</span>
              <span><kbd>Esc</kbd> Pause</span>
            </div>}
          </section>
        </div>
      )}
    </main>
  );
}


/** The host owns ticking and world systems; prefab nodes bind and present its session. */
const FPSScene = memo(function FPSScene(props: FPSSession) {
  const muzzles = useMemo(() => new Map<number, Group>(), [props.match]);
  useLoader(FBXLoader, animationURLs);
  // Resolve assets before committing registry-backed nodes, avoiding a scene-wide
  // Suspense hide/unregister cycle while character components discover the manager.
  useGLTF([
    asset("pockit-remilio"),
    asset("pockit-milady"),
    asset("relay-carbine"),
    asset("relay-grenade"),
  ]);
  return (
    <SessionContext.Provider value={props}>
      <MuzzleContext.Provider value={muzzles}>
        <SessionDriver {...props} />
        <GrenadeEffects match={props.match} playing={props.playing} runtime={props.runtime} />
        <CombatEffects match={props.match} playing={props.playing} runtime={props.runtime} />
        <PrefabRoot id="fps" data={relayYardScene} basePath={BASE_PATH} />
      </MuzzleContext.Provider>
    </SessionContext.Provider>
  );
});
