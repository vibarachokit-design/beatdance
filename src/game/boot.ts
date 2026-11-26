import * as THREE from "three";
import { GameLoop } from "./engine";
import { Input } from "./input";
import { GameStateMachine } from "./state";
import { storage } from "./storage";
import { AudioSystem } from "./audio";
import { NeonStage } from "./stage";
import { DanceAvatar } from "./dance";
import { GameUI } from "./ui";
import { COMBO_MILESTONES, DIFFICULTIES, LANES, RHYTHM, type Difficulty } from "./config";
import { buildChart, freshStats, type ChartNote, type Judgement, type RunStats } from "./chart";
import {
  BUILTIN_SONG, analyseBuffer, fitGrid, loadLastSong, phaseFor, saveLastSong, songSource, type Song,
} from "./song";

interface DebugApi {
  getState: () => string;
  getStats: () => Record<string, number | string>;
  start: () => void;
  pause: () => void;
  resume: () => void;
  restart: () => void;
  setTime: (time: number) => void;
  hitLane: (lane: number) => void;
  releaseLane: (lane: number) => void;
  chargeRush: () => void;
  finish: (won?: boolean) => void;
  setDifficulty: (d: Difficulty) => void;
  chartSummary: () => Record<string, number>;
  getChart: () => Array<{ time: number; lane: number; duration: number; chord: boolean }>;
  loadSongFromUrl: (url: string, name?: string) => Promise<Record<string, number | string>>;
  gesture: (lane: number, holding?: boolean) => void;
  setCharacter: (key: string) => Promise<boolean>;
  getCharacter: () => string;
  special: () => void;
  stumble: () => void;
  /** test-only: deterministic clock + bot. miss: skip every Nth note; drop: release every Nth hold early */
  autoplay: (opts: { miss?: number; drop?: number; speed?: number } | null) => void;
  getRendererInfo: () => Record<string, unknown>;
}

declare global {
  interface Window {
    __gameProbe?: () => { x: number; y: number; z: number };
    __GAME_READY__?: boolean;
    __gameDebug?: DebugApi;
  }
}

const CHARACTERS = {
  nova: { label: "NOVA", model: "./assets/guerrera-mixamo.glb", dances: "./assets/nova-dances.glb", fallback: "./assets/guerrera-rig.glb" },
  chico: { label: "CHICO DE LAS CONCHAS", model: "./assets/chico-conchas.glb", dances: "./assets/chico-dances.glb", fallback: undefined },
} as const;
type CharacterKey = keyof typeof CHARACTERS;

const CALIB_PERIOD = 0.5;   // 120 BPM metronome
const CALIB_CLICKS = 24;
const CALIB_SKIP = 4;       // ignore the first taps while the player locks in

let session: { dispose: () => void } | null = null;

export function startGame(canvas: HTMLCanvasElement): void {
  stopGame();
  let disposed = false;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true, powerPreference: "high-performance" });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, window.innerWidth < 700 ? 1.25 : 1.5));
  renderer.setSize(window.innerWidth, window.innerHeight, false);

  const stage = new NeonStage(renderer);
  const input = new Input(canvas);
  const audio = new AudioSystem();
  const state = new GameStateMachine();

  // ── settings ──
  const savedDiff = storage.get<unknown>("neonBeat.difficulty", "normal");
  let difficulty: Difficulty = savedDiff === "easy" || savedDiff === "hard" ? savedDiff : "normal";
  const savedLatency = storage.get<unknown>("neonBeat.latencyMs", 0);
  let latencyMs = typeof savedLatency === "number" && Number.isFinite(savedLatency) ? Math.max(-100, Math.min(400, savedLatency)) : 0;
  let latency = latencyMs / 1000;

  let song: Song = BUILTIN_SONG;
  let customSong: Song | null = null;
  let chart: ChartNote[] = [];
  let holdsTotal = 0;
  let endTime = song.duration;
  let stats: RunStats = freshStats(DIFFICULTIES[difficulty].startEnergy);
  let avatar: DanceAvatar | null = null;
  let songTime = 0;
  let pausedTime = 0;
  let nextSpawn = 0;
  let nextMiss = 0;
  let elapsed = 0;
  let hudClock = 0;
  let readyToSignal = false;
  const activeHolds: (ChartNote | null)[] = [null, null, null, null];
  const laneTimers = [0, 0, 0, 0];
  const probe = { x: 0, y: 0, z: 0 };
  let probeHold = 0;

  // migrate the old single high score to "built-in · normal"
  const legacy = storage.get<unknown>("neonBeat.best", null);
  if (typeof legacy === "number" && storage.get<unknown>("neonBeat.best.neon-district.normal", null) === null) {
    storage.set("neonBeat.best.neon-district.normal", legacy);
  }
  const bestKey = () => `neonBeat.best.${song.id}.${difficulty}`;
  const readBest = () => { const v = storage.get<unknown>(bestKey(), 0); return typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : 0; };
  let best = readBest();

  const spb = () => 60 / song.bpm;
  const cfg = () => DIFFICULTIES[difficulty];
  const windows = () => {
    const k = cfg().windowScale;
    return { perfect: RHYTHM.PERFECT * k, great: RHYTHM.GREAT * k, good: RHYTHM.GOOD * k, miss: RHYTHM.MISS * k };
  };
  const countInStart = () => song.offset - RHYTHM.COUNT_IN_BEATS * spb();

  const rebuildChart = () => {
    chart = buildChart(songSource(song), difficulty);
    holdsTotal = chart.filter((n) => n.duration > 0).length;
    const lastEnd = chart.reduce((m, n) => Math.max(m, n.time + n.duration), 0);
    endTime = song.kind === "synth" ? song.duration : Math.min(song.duration, lastEnd + 2.5);
    audio.setSong(song);
    avatar?.setTempo(song.bpm);
    best = readBest();
    ui.setBest(best);
    ui.setSongLabel(`${song.title} · ${Math.round(song.bpm * 10) / 10} BPM`);
  };

  const refreshSongUi = () => {
    ui.setSongs(song.id === BUILTIN_SONG.id ? BUILTIN_SONG.id : "custom", customSong ? {
      title: customSong.title,
      meta: `Tu MP3 · ${Math.round(customSong.bpm * 10) / 10} BPM · ${Math.floor(customSong.duration / 60)}:${String(Math.floor(customSong.duration % 60)).padStart(2, "0")}`,
    } : null);
    if (customSong) ui.setBpmField(customSong.bpm);
  };

  const startRun = () => {
    if (disposed || calibrating) return;
    audio.ensureCtx();
    if (state.state !== "playing") state.transition("playing");
    for (const note of chart) { note.judged = false; note.judgement = undefined; note.hold = "none"; }
    activeHolds.fill(null);
    if (bot) { bot.i = 0; bot.held.fill(0); }
    stats = freshStats(cfg().startEnergy);
    nextSpawn = 0;
    nextMiss = 0;
    songTime = countInStart();
    pausedTime = songTime;
    audio.stopMusic();
    audio.setClock(songTime);
    stage.setMode(false);
    avatar?.setMood("play");
    ui.showPlaying();
    ui.setCountdown(String(RHYTHM.COUNT_IN_BEATS));
    audio.ui();
  };

  const pauseRun = () => {
    if (state.state !== "playing") return;
    pausedTime = audio.time();
    state.transition("paused");
    audio.stopMusic();
    ui.showPaused();
    audio.ui();
  };

  const resumeRun = () => {
    if (state.state !== "paused") return;
    state.transition("playing");
    // resume one beat early so the player can catch the groove again
    const back = Math.min(spb(), Math.max(0, pausedTime - countInStart()));
    audio.setClock(pausedTime - back);
    ui.hidePaused();
    audio.ui();
  };

  const goTitle = () => {
    if (state.state !== "title") state.transition("title");
    audio.stopMusic();
    stage.setMode(true);
    avatar?.setMood("title");
    ui.showTitle(best);
    audio.ui();
  };

  const finishRun = (won: boolean) => {
    if (state.state !== "playing") return;
    state.transition("gameover");
    audio.stopMusic();
    avatar?.setMood(won ? "win" : "lose");
    const isRecord = stats.score > best;
    if (isRecord) {
      best = Math.round(stats.score);
      storage.set(bestKey(), best);
    }
    ui.showResults(stats, won, isRecord, `${song.title} · ${cfg().label}`, holdsTotal);
    if (won) audio.win(); else audio.lose();
  };

  const activateRush = () => {
    if (state.state !== "playing" || stats.rush < 100 || stats.rushRemaining > 0) return;
    stats.rush = 0;
    stats.rushRemaining = RHYTHM.RUSH_BEATS * spb();
    stage.pulse(1.5);
    stage.cameraKick(0.8);
    avatar?.hit(1.2);
    avatar?.special();
    audio.rush();
  };

  const advanceMisses = () => {
    while (nextMiss < chart.length && chart[nextMiss].judged) nextMiss++;
  };

  const multiplier = () => (1 + Math.min(stats.combo, 50) / 50) * (stats.rushRemaining > 0 ? 2 : 1);

  const bumpCombo = () => {
    stats.combo++;
    stats.maxCombo = Math.max(stats.maxCombo, stats.combo);
    if (COMBO_MILESTONES.includes(stats.combo)) {
      stats.score += stats.combo * 20;
      ui.showMilestone(stats.combo);
      stage.celebrate();
      avatar?.special();
      audio.milestone();
    }
  };

  const judgeNote = (note: ChartNote, judgement: Exclude<Judgement, "miss">) => {
    note.judged = true;
    note.judgement = judgement;
    const base = judgement === "perfect" ? 1000 : judgement === "great" ? 700 : 400;
    const points = Math.round(base * multiplier());
    stats.score += points;
    stats[judgement]++;
    stats.judged++;
    stats.accuracyPoints += judgement === "perfect" ? 1 : judgement === "great" ? 0.75 : 0.45;
    stats.energy = Math.min(100, stats.energy + (judgement === "perfect" ? 1.5 : judgement === "great" ? 1 : 0.45));
    if (stats.rushRemaining <= 0) stats.rush = Math.min(100, stats.rush + (judgement === "perfect" ? 5 : judgement === "great" ? 3.5 : 2));
    const quality = judgement === "perfect" ? 1.1 : judgement === "great" ? 0.9 : 0.7;
    if (note.duration > 0) {
      note.hold = "active";
      activeHolds[note.lane] = note;
      ui.setHolding(note, true);
    } else {
      ui.release(note);
    }
    ui.flashJudgement(judgement, points);
    stage.burst(note.lane, judgement === "perfect");
    stage.pulse(judgement === "perfect" ? 0.8 : 0.45);
    if (judgement === "perfect") stage.cameraKick(0.12);
    avatar?.hit(judgement === "perfect" ? 0.85 : 0.5);
    avatar?.gesture(note.lane, quality, note.duration > 0);
    audio.judgement(judgement);
    bumpCombo();
    advanceMisses();
  };

  const missNote = (note: ChartNote) => {
    note.judged = true;
    note.judgement = "miss";
    stats.miss++;
    stats.judged++;
    stats.combo = 0;
    stats.energy -= cfg().missDamage * (stats.rushRemaining > 0 ? 0.5 : 1);
    ui.release(note);
    ui.flashJudgement("miss", 0);
    avatar?.stumble();
    audio.judgement("miss");
    advanceMisses();
  };

  const endHold = (lane: number, ok: boolean) => {
    const note = activeHolds[lane];
    if (!note) return;
    activeHolds[lane] = null;
    note.hold = ok ? "ok" : "dropped";
    ui.release(note);
    avatar?.releaseLane(lane);
    if (ok) {
      stats.holdsOk++;
      const points = Math.round(350 * multiplier());
      stats.score += points;
      stats.energy = Math.min(100, stats.energy + 1);
      ui.flashJudgement("hold", points, `+${points}`);
      stage.burst(lane, true);
      audio.holdOk();
      bumpCombo();
    } else {
      stats.holdsDropped++;
      stats.combo = 0;
      stats.energy -= cfg().holdDropDamage;
      ui.flashJudgement("drop", 0, "MANTÉN HASTA EL FINAL");
      avatar?.stumble();
      audio.holdDrop();
    }
  };

  let virtualSpeed = 1;
  let bot: { miss: number; drop: number; i: number; held: number[] } | null = null;
  const laneHeld = (lane: number) => (bot ? bot.held[lane] > songTime : false) || ui.pointerHeld[lane] || LANES[lane].codes.some((c) => input.isHeld(c));
  const runBot = () => {
    if (!bot || state.state !== "playing") return;
    while (bot.i < chart.length && chart[bot.i].time <= songTime) {
      const n = chart[bot.i++];
      if (bot.miss && bot.i % bot.miss === 0) continue;
      const holds = n.duration > 0 ? chart.slice(0, bot.i).filter((m) => m.duration > 0).length : 0;
      const early = bot.drop && holds && holds % bot.drop === 0;
      bot.held[n.lane] = n.time + (n.duration > 0 ? (early ? n.duration * 0.4 : n.duration + 0.05) : 0.05);
      hitLane(n.lane);
    }
  };

  const hitLane = (lane: number, timeStamp?: number) => {
    laneTimers[lane] = 0.14;
    ui.setLanePressed(lane, true);
    probe.x = lane === 0 ? -1 : lane === 3 ? 1 : 0;
    probe.z = lane === 2 ? -1 : lane === 1 ? 1 : 0;
    probeHold = 1;
    if (calibrating) { calibTap(timeStamp ?? performance.now()); return; }
    if (state.state !== "playing") return;
    const t = (timeStamp !== undefined ? audio.eventSongTime(timeStamp) : audio.time()) - latency;
    const w = windows();
    let candidate: ChartNote | null = null;
    let closest = w.good + 0.001;
    for (let i = nextMiss; i < nextSpawn; i++) {
      const note = chart[i];
      if (note.judged || note.lane !== lane) continue;
      const delta = Math.abs(note.time - t);
      if (delta < closest) { closest = delta; candidate = note; }
    }
    if (!candidate) {
      // ghost tap: she still dances, a little
      avatar?.gesture(lane, 0.55);
      if (cfg().ghostDamage > 0 && songTime > song.offset) stats.energy -= cfg().ghostDamage;
      return;
    }
    const judgement = closest <= w.perfect ? "perfect" : closest <= w.great ? "great" : "good";
    judgeNote(candidate, judgement);
  };

  // ── calibration ──
  let calibrating = false;
  let calibRunning = false;
  let calibAnchor = 0;
  let calibTaps: number[] = [];
  const setLatency = (ms: number) => {
    latencyMs = Math.max(-100, Math.min(400, Math.round(ms)));
    latency = latencyMs / 1000;
    storage.set("neonBeat.latencyMs", latencyMs);
    ui.setLatency(latencyMs);
  };
  const calibOpen = () => {
    if (state.state !== "title") return;
    calibrating = true;
    calibRunning = false;
    ui.showCalibration();
    ui.setLatency(latencyMs);
  };
  const calibStart = () => {
    if (!calibrating) return;
    calibTaps = [];
    calibRunning = true;
    calibAnchor = audio.startMetronome();
    ui.setCalibProgress(0, CALIB_CLICKS - CALIB_SKIP, true);
    ui.setCalibHint("Escucha el pulso y toca con él…");
  };
  function calibTap(timeStamp: number) {
    ui.calibFlash();
    if (!calibRunning) { calibStart(); return; }
    const t = audio.eventNow(timeStamp);
    const k = Math.round((t - calibAnchor) / CALIB_PERIOD);
    if (k < CALIB_SKIP || k >= CALIB_CLICKS) return;
    calibTaps.push(t - (calibAnchor + k * CALIB_PERIOD));
    ui.setCalibProgress(calibTaps.length, CALIB_CLICKS - CALIB_SKIP, true);
  }
  const calibFinish = () => {
    calibRunning = false;
    ui.setCalibProgress(0, 0, false);
    if (calibTaps.length < 8) {
      ui.setCalibHint("Pocos toques registrados. Prueba otra vez siguiendo el pulso.");
      return;
    }
    const sorted = [...calibTaps].sort((a, b) => a - b);
    const trimmed = sorted.slice(Math.floor(sorted.length * 0.15), Math.ceil(sorted.length * 0.85));
    const mean = trimmed.reduce((a, b) => a + b, 0) / trimmed.length;
    const spread = Math.sqrt(trimmed.reduce((a, b) => a + (b - mean) ** 2, 0) / trimmed.length);
    setLatency(mean * 1000);
    ui.setCalibHint(spread > 0.05
      ? `Medido: ${Math.round(mean * 1000)} ms, pero tus toques variaron bastante (±${Math.round(spread * 1000)} ms). Repite si quieres afinarlo.`
      : `¡Listo! Tu equipo tiene ${Math.round(mean * 1000)} ms de retraso. Ya quedó guardado.`);
  };
  const calibClose = () => {
    calibrating = false;
    calibRunning = false;
    ui.hideCalibration();
  };

  // ── songs ──
  const setSong = (next: Song) => {
    song = next;
    rebuildChart();
    refreshSongUi();
  };

  const loadCustom = async (name: string, data: ArrayBuffer, saved?: { bpm?: number; offset?: number }) => {
    ui.setSongStatus("Leyendo audio…", true);
    try {
      const buffer = await audio.decode(data);
      if (disposed) return;
      ui.setSongStatus("Analizando ritmo… 0%", true);
      const analysis = await analyseBuffer(buffer, (p) => ui.setSongStatus(`Analizando ritmo… ${Math.round(p * 100)}%`, true));
      if (disposed) return;
      const id = `file-${name.replace(/[^a-z0-9]/gi, "").slice(0, 40)}-${data.byteLength}`;
      const grid = storage.get<{ bpm?: unknown; offset?: unknown } | null>(`neonBeat.grid.${id}`, null);
      let bpm = typeof grid?.bpm === "number" ? grid.bpm : saved?.bpm ?? 0;
      let offset = typeof grid?.offset === "number" ? grid.offset : saved?.offset ?? 0;
      if (!bpm) {
        const grid = fitGrid(analysis, analysis.detectedBpm);
        bpm = grid.bpm; offset = grid.offset;
      }
      customSong = {
        id,
        title: name.replace(/\.[^.]+$/, "").toUpperCase().slice(0, 34),
        kind: "file", bpm, offset, duration: buffer.duration, buffer, analysis,
      };
      if (!saved) void saveLastSong(name, data, bpm, offset);
      setSong(customSong);
      ui.setSongStatus(saved
        ? "Canción recuperada. Si las flechas no calzan, ajusta el BPM."
        : `Listo · ${Math.round(bpm * 10) / 10} BPM detectados. Si las flechas no calzan, usa ÷2 / ×2.`);
    } catch (error) {
      console.warn("No se pudo cargar la canción", error);
      ui.setSongStatus("No se pudo leer ese archivo. Prueba con un MP3, M4A u OGG.");
    }
  };

  const bpmOp = (op: string, value?: number) => {
    if (!customSong?.analysis || song !== customSong) return;
    const a = customSong.analysis;
    const period = 60 / customSong.bpm;
    if (op === "nudge-" || op === "nudge+") {
      customSong.offset = ((customSong.offset + (op === "nudge+" ? 0.01 : -0.01)) % period + period) % period;
    } else {
      let bpm = customSong.bpm;
      if (op === "half") bpm /= 2;
      else if (op === "double") bpm *= 2;
      else if (op === "-1") bpm -= 1;
      else if (op === "+1") bpm += 1;
      else if (op === "set" && value && Number.isFinite(value)) bpm = value;
      else if (op === "auto") bpm = a.detectedBpm;
      bpm = Math.max(50, Math.min(240, bpm));
      const fine = op === "auto" ? fitGrid(a, bpm) : { bpm, offset: phaseFor(a, bpm) };
      customSong.bpm = fine.bpm;
      customSong.offset = fine.offset;
    }
    storage.set(`neonBeat.grid.${customSong.id}`, { bpm: customSong.bpm, offset: customSong.offset });
    setSong(customSong);
    audio.ui();
  };

  let selectCharacter: (key: CharacterKey) => void = () => {};
  const ui = new GameUI({
    start: startRun,
    pause: pauseRun,
    resume: resumeRun,
    restart: startRun,
    title: goTitle,
    mute: () => ui.setMuted(audio.toggleMute()),
    lane: (lane, ts) => hitLane(lane, ts),
    difficulty: (d) => {
      difficulty = d;
      storage.set("neonBeat.difficulty", d);
      ui.setDifficulty(d);
      rebuildChart();
      audio.ui();
    },
    selectSong: (id) => {
      if (id === "custom" && customSong) setSong(customSong);
      else if (id === BUILTIN_SONG.id) setSong(BUILTIN_SONG);
      audio.ui();
    },
    file: async (file) => {
      if (file.size > 60 * 1024 * 1024) { ui.setSongStatus("El archivo es muy grande (máx. 60 MB)."); return; }
      await loadCustom(file.name, await file.arrayBuffer());
    },
    bpm: bpmOp,
    calibrateOpen: calibOpen,
    calibrateStart: calibStart,
    calibrateTap: (ts) => calibTap(ts),
    calibrateClose: calibClose,
    latency: (ms, relative) => setLatency(relative ? latencyMs + ms : ms),
    character: (key) => selectCharacter(key === "chico" ? "chico" : "nova"),
  });
  ui.setMuted(audio.muted);
  ui.setDifficulty(difficulty);
  ui.setLatency(latencyMs);
  stage.setMode(true);
  rebuildChart();
  refreshSongUi();

  const debugSetTime = (time: number) => {
    const w = windows();
    for (const note of chart) {
      note.judged = note.time < time - w.miss;
      note.judgement = note.judged ? "good" : undefined;
      note.hold = "none";
    }
    activeHolds.fill(null);
    nextMiss = 0;
    nextSpawn = 0;
    advanceMisses();
    const approach = cfg().approach;
    while (nextSpawn < chart.length && chart[nextSpawn].time < time + approach) nextSpawn++;
    ui.clearNotes();
    for (let i = nextMiss; i < nextSpawn; i++) if (!chart[i].judged) ui.spawn(chart[i], approach);
    songTime = time;
    pausedTime = time;
    audio.setClock(time + latency);
  };

  window.__gameProbe = () => ({ x: probe.x, y: 0, z: probe.z });
  window.__gameDebug = {
    getState: () => state.state,
    getStats: () => ({ ...stats, time: songTime, notes: chart.length, nextSpawn, nextMiss, difficulty, song: song.id, bpm: song.bpm, offset: song.offset, latencyMs, endTime, audioNow: audio.now(), calibAnchor, calibRunning: calibRunning ? 1 : 0 }),
    start: startRun,
    pause: pauseRun,
    resume: resumeRun,
    restart: startRun,
    setTime: debugSetTime,
    hitLane: (lane) => hitLane(lane),
    releaseLane: (lane) => { const n = activeHolds[lane]; if (n) endHold(lane, songTime >= n.time + n.duration - 0.12); },
    chargeRush: () => { stats.rush = 100; activateRush(); },
    finish: (won = true) => finishRun(won),
    setDifficulty: (d) => { difficulty = d; ui.setDifficulty(d); rebuildChart(); },
    chartSummary: () => ({
      notes: chart.length,
      holds: holdsTotal,
      chords: chart.filter((n) => n.chord).length / 2,
      firstTime: chart[0]?.time ?? 0,
      lastTime: chart[chart.length - 1]?.time ?? 0,
      endTime,
    }),
    getChart: () => chart.map((n) => ({ time: n.time, lane: n.lane, duration: n.duration, chord: n.chord })),
    loadSongFromUrl: async (url, name = "test.mp3") => {
      const data = await (await fetch(url)).arrayBuffer();
      await loadCustom(name, data);
      return { bpm: song.bpm, offset: song.offset, detected: customSong?.analysis?.detectedBpm ?? 0, duration: song.duration, notes: chart.length };
    },
    gesture: (lane, holding = false) => avatar?.gesture(lane, 1, holding),
    setCharacter: (key) => loadCharacter(key === "chico" ? "chico" : "nova"),
    getCharacter: () => character,
    special: () => avatar?.special(),
    stumble: () => avatar?.stumble(),
    autoplay: (opts) => {
      if (!opts) { bot = null; audio.virtual = false; return; }
      audio.virtual = true;
      virtualSpeed = opts.speed ?? 1;
      bot = { miss: opts.miss ?? 0, drop: opts.drop ?? 0, i: 0, held: [0, 0, 0, 0] };
    },
    getRendererInfo: () => {
      const gl = renderer.getContext();
      const extension = gl.getExtension("WEBGL_debug_renderer_info");
      return {
        calls: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
        geometries: renderer.info.memory.geometries,
        textures: renderer.info.memory.textures,
        bones: avatar?.boneCount ?? 0,
        avatarTriangles: avatar?.triangles ?? 0,
        clips: avatar?.clipNames ?? [],
        currentClip: avatar?.currentClipName ?? "loading",
        clipTime: avatar?.currentClipTime ?? 0,
        pixelRatio: renderer.getPixelRatio(),
        gpu: extension ? gl.getParameter(extension.UNMASKED_RENDERER_WEBGL) : "unknown",
      };
    },
  };

  const onResize = () => {
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    stage.resize(window.innerWidth, window.innerHeight);
  };
  const onBlur = () => { if (state.state === "playing") pauseRun(); };
  const onVisibility = () => { if (document.hidden) onBlur(); };
  window.addEventListener("resize", onResize);
  window.addEventListener("blur", onBlur);
  document.addEventListener("visibilitychange", onVisibility);
  onResize();

  const loop = new GameLoop({
    update: (dt) => {
      if (disposed) return;
      elapsed += dt;
      audio.advanceVirtual(dt * virtualSpeed);
      for (let lane = 0; lane < 4; lane++) {
        if (laneTimers[lane] > 0) {
          laneTimers[lane] -= dt;
          if (laneTimers[lane] <= 0 && !activeHolds[lane]) ui.setLanePressed(lane, false);
        }
      }
      if (probeHold > 0) {
        probeHold -= dt;
        if (probeHold <= 0) { probe.x = 0; probe.z = 0; }
      }

      for (const code of ["Space", "Escape", "KeyM", "KeyR", "Digit1", "Digit2", "Digit3", "KeyC"]) {
        if (!input.consumeAction(code)) continue;
        const ts = input.pressTimes.get(code);
        if (code === "KeyM") ui.setMuted(audio.toggleMute());
        else if (calibrating) {
          if (code === "Space") calibTap(ts ?? performance.now());
          else if (code === "Escape") calibClose();
        } else if (code === "Escape") {
          if (state.state === "playing") pauseRun();
          else if (state.state === "paused") resumeRun();
        } else if (code === "KeyR" && state.state === "gameover") startRun();
        else if (code === "KeyC" && state.state === "title") calibOpen();
        else if (code.startsWith("Digit") && state.state === "title") {
          const d = (["easy", "normal", "hard"] as const)[Number(code.slice(5)) - 1];
          difficulty = d; storage.set("neonBeat.difficulty", d); ui.setDifficulty(d); rebuildChart(); audio.ui();
        } else if (code === "Space") {
          if (state.state === "title" || state.state === "gameover") startRun();
          else if (state.state === "paused") resumeRun();
          else activateRush();
        }
      }
      for (let lane = 0; lane < LANES.length; lane++) {
        for (const code of LANES[lane].codes) if (input.consumeAction(code)) hitLane(lane, input.pressTimes.get(code));
      }

      if (calibRunning) {
        audio.scheduleMetronome(CALIB_PERIOD, CALIB_CLICKS);
        if (audio.now() > calibAnchor + CALIB_CLICKS * CALIB_PERIOD + 0.3) calibFinish();
      }

      if (state.state === "playing") {
        const approach = cfg().approach;
        const raw = audio.time();
        songTime = raw - latency;
        stats.rushRemaining = Math.max(0, stats.rushRemaining - dt);
        audio.schedule(raw, stats.rushRemaining > 0);
        runBot();
        while (nextSpawn < chart.length && chart[nextSpawn].time <= songTime + approach) {
          if (!chart[nextSpawn].judged) ui.spawn(chart[nextSpawn], approach);
          nextSpawn++;
        }
        const missWindow = windows().miss;
        while (nextMiss < chart.length) {
          const note = chart[nextMiss];
          if (note.judged) { nextMiss++; continue; }
          if (note.time >= songTime - missWindow) break;
          missNote(note);
        }
        // holds: complete or drop
        for (let lane = 0; lane < 4; lane++) {
          const note = activeHolds[lane];
          if (!note) continue;
          ui.setLanePressed(lane, true);
          const end = note.time + note.duration;
          if (songTime >= end - 0.03) endHold(lane, true);
          else if (!laneHeld(lane)) endHold(lane, songTime >= end - 0.14 * cfg().windowScale);
        }
        const toStart = song.offset - songTime;
        if (toStart > 0) ui.setCountdown(String(Math.max(1, Math.ceil(toStart / spb()))));
        else if (toStart > -spb() * 0.75) ui.setCountdown("¡BAILA!");
        else ui.setCountdown("");
        hudClock += dt;
        if (hudClock >= 1 / 20) {
          hudClock = 0;
          ui.update(stats, songTime / endTime, RHYTHM.RUSH_BEATS * spb());
        }
        if (stats.energy <= 0) finishRun(false);
        else if (songTime >= endTime) finishRun(true);
      }

      const visualDt = state.state === "paused" ? dt * 0.15 : dt;
      const visualBeat = state.state === "playing"
        ? (songTime - song.offset) / spb()
        : state.state === "paused"
          ? (pausedTime - latency - song.offset) / spb()
          : elapsed * 1.85;
      stage.update(visualDt, elapsed, visualBeat, stats.rushRemaining > 0);
      avatar?.update(visualDt, elapsed, visualBeat, stats.rushRemaining > 0);
    },
    render: () => {
      if (state.state === "playing") ui.updateNotes(songTime, cfg().approach);
      stage.render();
      if (readyToSignal && !window.__GAME_READY__) window.__GAME_READY__ = true;
    },
  });
  loop.start();

  const savedChar = storage.get<unknown>("neonBeat.character", "nova");
  let character: CharacterKey = savedChar === "chico" ? "chico" : "nova";
  let avatarLoad = 0;
  const loadCharacter = (key: CharacterKey) => {
    const ticket = ++avatarLoad;
    const def = CHARACTERS[key];
    ui.setCharacter(key, true);
    return DanceAvatar.load(def.model, def.dances, def.fallback).then((loaded) => {
      if (disposed || ticket !== avatarLoad) { loaded.dispose(); return false; }
      if (avatar) { stage.avatarRoot.remove(avatar.root); avatar.dispose(); }
      avatar = loaded;
      avatar.setTempo(song.bpm);
      avatar.setMood(state.state === "title" ? "title" : "play");
      stage.avatarRoot.add(avatar.root);
      character = key;
      storage.set("neonBeat.character", key);
      ui.setCharacter(key, false);
      return true;
    });
  };
  selectCharacter = (key: CharacterKey) => {
    if (key === character && avatar) return;
    if (state.state !== "title") return;
    audio.ui();
    loadCharacter(key).catch((error) => {
      console.error("No se pudo cargar el personaje", error);
      ui.setCharacter(character, false);
      ui.setSongStatus("No se pudo cargar ese personaje. Revisa tu conexión e inténtalo otra vez.");
    });
  };

  loadCharacter(character).catch((error) => {
    // a missing second character must never block the game: fall back to NOVA
    if (character !== "nova") { console.warn("Personaje no disponible, se usará NOVA", error); return loadCharacter("nova"); }
    throw error;
  }).then(() => {
    if (disposed) return;
    ui.showTitle(best);
    readyToSignal = true;
    const params = new URLSearchParams(window.location.search);
    const requested = params.get("state");
    if (requested === "play" || requested === "busy") {
      startRun();
      debugSetTime(Number(params.get("time")) || (requested === "busy" ? 56 : 2));
    } else if (requested === "win" || requested === "lose") {
      startRun();
      debugSetTime(12);
      finishRun(requested === "win");
    } else {
      // bring back the last uploaded song (kept in this browser)
      void loadLastSong().then((stored) => {
        if (stored && !disposed && state.state === "title") {
          const keepBuiltin = song;
          void loadCustom(stored.name, stored.data, { bpm: stored.bpm, offset: stored.offset }).then(() => {
            if (!disposed && keepBuiltin === BUILTIN_SONG) { setSong(BUILTIN_SONG); ui.setSongStatus("Tu última canción está lista para elegir."); }
          });
        }
      });
    }
  }).catch((error) => {
    console.error("Avatar load failed", error);
    const loadingText = document.querySelector("#loading-screen .eyebrow");
    if (loadingText) loadingText.textContent = "NO SE PUDO CARGAR EL PERSONAJE · RECARGA LA PÁGINA";
  });

  session = {
    dispose: () => {
      disposed = true;
      loop.stop();
      window.removeEventListener("resize", onResize);
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("visibilitychange", onVisibility);
      input.dispose();
      audio.dispose();
      ui.dispose();
      avatar?.dispose();
      stage.dispose();
      renderer.dispose();
      delete window.__gameProbe;
      delete window.__gameDebug;
      window.__GAME_READY__ = false;
    },
  };
}

export function stopGame(): void {
  session?.dispose();
  session = null;
}
