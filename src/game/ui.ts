import { DIFFICULTIES, GAMEPLAY, LANES, type Difficulty } from "./config";
import { accuracy, grade, type ChartNote, type RunStats } from "./chart";

interface PooledNote {
  el: HTMLDivElement;
  tail: HTMLDivElement;
  note: ChartNote | null;
}

export interface UiActions {
  start: () => void;
  pause: () => void;
  resume: () => void;
  restart: () => void;
  title: () => void;
  mute: () => void;
  lane: (lane: number, timeStamp: number) => void;
  difficulty: (d: Difficulty) => void;
  selectSong: (id: string) => void;
  file: (file: File) => void;
  bpm: (op: string, value?: number) => void;
  calibrateOpen: () => void;
  calibrateStart: () => void;
  calibrateTap: (timeStamp: number) => void;
  calibrateClose: () => void;
  latency: (ms: number, relative: boolean) => void;
  character: (key: string) => void;
}

export class GameUI {
  private root = document.getElementById("game-root")!;
  private loading = document.getElementById("loading-screen")!;
  private title = document.getElementById("title-screen")!;
  private hud = document.getElementById("hud")!;
  private highway = document.getElementById("note-highway")!;
  private pause = document.getElementById("pause-screen")!;
  private results = document.getElementById("results-screen")!;
  private calib = document.getElementById("calib-screen")!;
  private touch = document.getElementById("touch-controls")!;
  private layer = document.getElementById("note-layer")!;
  private judgement = document.getElementById("judgement")!;
  private countdown = document.getElementById("countdown")!;
  private rushBanner = document.getElementById("rush-banner")!;
  private milestone = document.getElementById("milestone")!;
  private pool: PooledNote[] = [];
  private listeners: Array<() => void> = [];
  private judgementUntil = 0;
  private milestoneUntil = 0;
  /** lanes held through on-screen buttons (touch / mouse) */
  readonly pointerHeld = [false, false, false, false];

  constructor(actions: UiActions) {
    for (let i = 0; i < GAMEPLAY.NOTE_POOL; i++) {
      const el = document.createElement("div");
      const tail = document.createElement("div");
      tail.className = "hold-tail";
      el.appendChild(tail);
      el.appendChild(document.createElement("span"));
      el.style.display = "none";
      this.layer.appendChild(el);
      this.pool.push({ el, tail, note: null });
    }
    this.bind("start-button", "click", actions.start);
    this.bind("pause-button", "click", actions.pause);
    this.bind("resume-button", "click", actions.resume);
    this.bind("pause-restart-button", "click", actions.restart);
    this.bind("pause-title-button", "click", actions.title);
    this.bind("result-restart-button", "click", actions.restart);
    this.bind("result-title-button", "click", actions.title);
    this.bind("mute-button", "click", actions.mute);
    this.bind("calibrate-button", "click", actions.calibrateOpen);
    this.bind("calib-start", "click", actions.calibrateStart);
    this.bind("calib-save", "click", actions.calibrateClose);
    this.on(document.getElementById("calib-pad")!, "pointerdown", (e) => { e.preventDefault(); actions.calibrateTap(e.timeStamp); });
    this.on(document.getElementById("calib-range")!, "input", (e) => actions.latency(Number((e.target as HTMLInputElement).value), false));
    document.querySelectorAll<HTMLButtonElement>("[data-lat]").forEach((b) => this.on(b, "click", () => actions.latency(Number(b.dataset.lat), true)));
    document.querySelectorAll<HTMLButtonElement>("[data-diff]").forEach((b) => this.on(b, "click", () => actions.difficulty(b.dataset.diff as Difficulty)));
    document.querySelectorAll<HTMLButtonElement>("[data-char]").forEach((b) => this.on(b, "click", () => { actions.character(b.dataset.char!); b.blur(); }));
    document.querySelectorAll<HTMLButtonElement>("[data-song]").forEach((b) => this.on(b, "click", () => actions.selectSong(b.dataset.song!)));
    document.querySelectorAll<HTMLButtonElement>("[data-bpm]").forEach((b) => this.on(b, "click", () => actions.bpm(b.dataset.bpm!)));
    const bpmInput = document.getElementById("bpm-input") as HTMLInputElement;
    this.on(bpmInput, "change", () => actions.bpm("set", Number(bpmInput.value)));
    const fileInput = document.getElementById("song-file") as HTMLInputElement;
    this.on(fileInput, "change", () => { const f = fileInput.files?.[0]; if (f) actions.file(f); fileInput.value = ""; });

    document.querySelectorAll<HTMLButtonElement>("[data-lane]").forEach((button) => {
      const lane = Number(button.dataset.lane);
      const down = (event: PointerEvent) => {
        event.preventDefault();
        try { button.setPointerCapture(event.pointerId); } catch { /* synthetic events */ }
        button.classList.add("pressed");
        this.pointerHeld[lane] = true;
        actions.lane(lane, event.timeStamp);
      };
      const up = () => { button.classList.remove("pressed"); this.pointerHeld[lane] = false; };
      this.on(button, "pointerdown", down as EventListener);
      this.on(button, "pointerup", up);
      this.on(button, "pointercancel", up);
      this.on(button, "lostpointercapture", up);
    });
  }

  private on(el: Element, type: string, fn: (e: Event & { timeStamp: number }) => void) {
    const handler = fn as EventListener;
    el.addEventListener(type, handler);
    this.listeners.push(() => el.removeEventListener(type, handler));
  }

  private bind(id: string, event: string, callback: () => void) {
    const element = document.getElementById(id)!;
    // blur after click so a focused button never swallows the Space key
    const fn = () => { callback(); (element as HTMLElement).blur(); };
    element.addEventListener(event, fn);
    this.listeners.push(() => element.removeEventListener(event, fn));
  }

  private text(id: string, value: string) {
    const element = document.getElementById(id)!;
    if (element.textContent !== value) element.textContent = value;
  }

  private hideScreens() {
    this.loading.classList.add("hidden");
    this.title.classList.add("hidden");
    this.pause.classList.add("hidden");
    this.results.classList.add("hidden");
    this.calib.classList.add("hidden");
  }

  showTitle(best: number) {
    this.hideScreens();
    this.root.dataset.state = "title";
    this.title.classList.remove("hidden");
    this.hud.classList.add("hidden");
    this.highway.classList.add("hidden");
    this.touch.classList.add("hidden");
    this.rushBanner.classList.add("hidden");
    this.countdown.classList.add("hidden");
    this.milestone.className = "hidden";
    this.clearNotes();
    this.setBest(best);
  }

  setBest(best: number) {
    this.text("best-score", this.formatScore(best));
  }

  setDifficulty(d: Difficulty) {
    document.querySelectorAll<HTMLButtonElement>("[data-diff]").forEach((b) => b.classList.toggle("active", b.dataset.diff === d));
    this.text("best-label", `RÉCORD · ${DIFFICULTIES[d].label}`);
  }

  setCharacter(key: string, loading: boolean) {
    document.querySelectorAll<HTMLButtonElement>("[data-char]").forEach((b) => {
      b.classList.toggle("active", b.dataset.char === key);
      b.classList.toggle("loading", loading && b.dataset.char === key);
    });
    (document.getElementById("start-button") as HTMLButtonElement).disabled = loading;
  }

  setSongs(selected: string, custom: { title: string; meta: string } | null) {
    const card = document.getElementById("custom-song-card")!;
    card.classList.toggle("hidden", !custom);
    if (custom) {
      this.text("custom-song-title", custom.title);
      this.text("custom-song-meta", custom.meta);
    }
    document.querySelectorAll<HTMLButtonElement>("[data-song]").forEach((b) => b.classList.toggle("active", b.dataset.song === selected));
    document.getElementById("bpm-tools")!.classList.toggle("hidden", selected !== "custom" || !custom);
  }

  setSongStatus(text: string, busy = false) {
    const el = document.getElementById("song-status")!;
    el.textContent = text;
    el.classList.toggle("busy", busy);
    (document.getElementById("start-button") as HTMLButtonElement).disabled = busy;
  }

  setBpmField(bpm: number) {
    const input = document.getElementById("bpm-input") as HTMLInputElement;
    if (document.activeElement !== input) input.value = String(Math.round(bpm * 100) / 100);
  }

  setSongLabel(text: string) {
    this.text("song-label", text);
  }

  setLatency(ms: number) {
    const label = `${ms > 0 ? "+" : ""}${Math.round(ms)} ms`;
    this.text("latency-value", label);
    this.text("calib-value", label);
    const range = document.getElementById("calib-range") as HTMLInputElement;
    if (document.activeElement !== range) range.value = String(Math.round(ms));
  }

  showCalibration() {
    this.calib.classList.remove("hidden");
    this.setCalibProgress(0, 0, false);
    this.text("calib-hint", "Pulsa ESPACIO o toca el círculo justo cuando OIGAS cada golpe. Usa los audífonos o parlantes con los que vas a jugar.");
  }

  hideCalibration() {
    this.calib.classList.add("hidden");
  }

  setCalibProgress(taps: number, total: number, running: boolean) {
    this.text("calib-count", running ? `${taps}/${total}` : "TOCA AQUÍ");
    (document.getElementById("calib-start") as HTMLButtonElement).textContent = running ? "ESCUCHANDO…" : "EMPEZAR PRUEBA";
  }

  calibFlash() {
    const pad = document.getElementById("calib-pad")!;
    pad.classList.remove("flash");
    void pad.offsetWidth;
    pad.classList.add("flash");
  }

  setCalibHint(text: string) {
    this.text("calib-hint", text);
  }

  showPlaying() {
    this.hideScreens();
    this.root.dataset.state = "playing";
    this.hud.classList.remove("hidden");
    this.highway.classList.remove("hidden");
    this.touch.classList.remove("hidden");
  }

  showPaused() {
    this.root.dataset.state = "paused";
    this.pause.classList.remove("hidden");
  }

  hidePaused() {
    this.pause.classList.add("hidden");
  }

  showResults(stats: RunStats, won: boolean, isRecord: boolean, subtitle: string, holdsTotal: number) {
    this.hideScreens();
    this.root.dataset.state = won ? "victory" : "gameover";
    this.results.classList.remove("hidden");
    this.hud.classList.add("hidden");
    this.highway.classList.add("hidden");
    this.touch.classList.add("hidden");
    this.rushBanner.classList.add("hidden");
    this.countdown.classList.add("hidden");
    this.milestone.className = "hidden";
    this.clearNotes();
    this.text("result-kicker", won ? "COREOGRAFÍA COMPLETA" : "LA ENERGÍA LLEGÓ A CERO");
    this.text("result-title", won ? "¡PISTA ENCENDIDA!" : "SIGUE EL RITMO");
    this.text("result-subtitle", subtitle);
    this.text("result-grade", grade(stats));
    this.text("result-score", this.formatScore(stats.score));
    this.text("result-accuracy", `${accuracy(stats).toFixed(1)}%`);
    this.text("result-combo", String(stats.maxCombo));
    this.text("result-perfect", String(stats.perfect));
    this.text("result-great", String(stats.great));
    this.text("result-good", String(stats.good));
    this.text("result-miss", String(stats.miss));
    this.text("result-holds", holdsTotal ? `${stats.holdsOk}/${holdsTotal}` : "—");
    document.getElementById("new-record")!.classList.toggle("hidden", !isRecord);
  }

  update(stats: RunStats, progress: number, rushTotal: number) {
    this.text("score-value", this.formatScore(stats.score));
    const combo = document.getElementById("combo-value")!;
    combo.innerHTML = `${stats.combo} <small>COMBO</small>`;
    const energy = Math.max(0, Math.min(100, stats.energy));
    this.text("energy-value", `${Math.round(energy)}%`);
    (document.getElementById("energy-fill") as HTMLElement).style.width = `${energy}%`;
    (document.getElementById("song-progress-fill") as HTMLElement).style.width = `${Math.max(0, Math.min(1, progress)) * 100}%`;
    const rushing = stats.rushRemaining > 0;
    const rushPercent = rushing ? (stats.rushRemaining / rushTotal) * 100 : stats.rush;
    (document.getElementById("rush-fill") as HTMLElement).style.width = `${Math.max(0, Math.min(100, rushPercent))}%`;
    document.querySelector(".rush-meter")!.classList.toggle("ready", stats.rush >= 100 && !rushing);
    this.rushBanner.classList.toggle("hidden", !rushing);
    const now = performance.now();
    if (this.judgementUntil && now > this.judgementUntil) {
      this.judgementUntil = 0;
      this.judgement.textContent = "";
      this.judgement.className = "";
    }
    if (this.milestoneUntil && now > this.milestoneUntil) {
      this.milestoneUntil = 0;
      this.milestone.className = "hidden";
    }
  }

  setCountdown(value: string) {
    this.countdown.classList.toggle("hidden", !value);
    if (value) this.countdown.textContent = value;
  }

  flashJudgement(kind: string, points: number, note?: string) {
    const labels: Record<string, string> = { perfect: "PERFECT", great: "GREAT", good: "GOOD", miss: "MISS", hold: "¡SOSTENIDO!", drop: "SOLTASTE" };
    const cls = kind === "hold" ? "perfect" : kind === "drop" ? "miss" : kind;
    this.judgement.className = "";
    void this.judgement.offsetWidth;
    this.judgement.className = `${cls} pop`;
    const sub = note ?? (points > 0 ? `+${points}` : "PIERDE EL COMPÁS");
    this.judgement.innerHTML = `${labels[kind]}<small>${sub}</small>`;
    this.judgementUntil = performance.now() + 480;
  }

  showMilestone(combo: number) {
    this.milestone.className = "";
    void this.milestone.offsetWidth;
    this.milestone.className = "show";
    this.milestone.innerHTML = `${combo}<small>COMBO</small>`;
    this.milestoneUntil = performance.now() + 1400;
  }

  setMuted(muted: boolean) {
    this.text("mute-button", muted ? "SILENCIADO" : "SONIDO");
  }

  spawn(note: ChartNote, approach: number): boolean {
    const slot = this.pool.find((item) => item.note === null);
    if (!slot) return false;
    slot.note = note;
    slot.el.className = `rhythm-note lane-${note.lane}${note.duration > 0 ? " hold" : ""}${note.chord ? " chord" : ""}`;
    (slot.el.lastChild as HTMLElement).textContent = LANES[note.lane].label;
    slot.tail.style.display = note.duration > 0 ? "block" : "none";
    slot.tail.style.height = `${this.travel() * note.duration / approach}px`;
    slot.el.style.display = "grid";
    return true;
  }

  setHolding(note: ChartNote, holding: boolean) {
    const slot = this.pool.find((item) => item.note === note);
    slot?.el.classList.toggle("holding", holding);
  }

  release(note: ChartNote) {
    const slot = this.pool.find((item) => item.note === note);
    if (!slot) return;
    slot.note = null;
    slot.el.style.display = "none";
  }

  private travelCache = 0;
  private travel() {
    return this.travelCache || (this.travelCache = this.layer.clientHeight + 64);
  }

  updateNotes(songTime: number, approach: number) {
    const height = this.layer.clientHeight;
    this.travelCache = height + 64;
    const travel = this.travelCache;
    for (const slot of this.pool) {
      const note = slot.note;
      if (!note) continue;
      if (note.hold === "active") {
        // head pinned on the hit line, tail shrinks as the hold is consumed
        const remaining = Math.max(0, note.time + note.duration - songTime);
        slot.el.style.transform = `translate(-50%, ${height - 34}px)`;
        slot.tail.style.height = `${travel * remaining / approach + 26}px`;
        continue;
      }
      const progress = 1 - (note.time - songTime) / approach;
      const y = -64 + travel * progress;
      slot.el.style.transform = `translate(-50%, ${y}px)`;
    }
  }

  setLanePressed(lane: number, pressed: boolean) {
    document.querySelector(`.receptor[data-lane="${lane}"]`)?.classList.toggle("pressed", pressed);
  }

  clearNotes() {
    for (const slot of this.pool) {
      slot.note = null;
      slot.el.style.display = "none";
      slot.el.classList.remove("holding");
    }
  }

  private formatScore(value: number): string {
    return Math.round(value).toString().padStart(6, "0").replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  }

  dispose() {
    for (const off of this.listeners) off();
    this.clearNotes();
    this.layer.replaceChildren();
  }
}
