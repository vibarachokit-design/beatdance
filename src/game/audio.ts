import type { Judgement } from "./chart";
import type { Song } from "./song";

const MUTE_KEY = "game.muted";
const SCALE = [55, 55, 65.406, 49, 55, 73.416, 65.406, 49];

function readMuted(): boolean {
  try { return localStorage.getItem(MUTE_KEY) === "1"; } catch { return false; }
}

export class AudioSystem {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private music: GainNode | null = null;
  private track: GainNode | null = null;
  private effects: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private sources = new Set<AudioScheduledSourceNode>();
  private fileSource: AudioBufferSourceNode | null = null;
  private clockAnchor = 0;
  private nextStep = 0;
  private disposed = false;
  private song: Song | null = null;
  muted = readMuted();
  /** test mode: time advances only through advanceVirtual() (deterministic bots) */
  virtual = false;
  private vnow = 0;

  private readonly unlock = () => {
    this.ensureCtx();
    this.detachUnlock();
  };

  constructor() {
    window.addEventListener("pointerdown", this.unlock);
    window.addEventListener("keydown", this.unlock);
  }

  private detachUnlock() {
    window.removeEventListener("pointerdown", this.unlock);
    window.removeEventListener("keydown", this.unlock);
  }

  ensureCtx(): AudioContext {
    if (!this.ctx) {
      this.ctx = new AudioContext({ latencyHint: "interactive" });
      this.master = this.ctx.createGain();
      this.music = this.ctx.createGain();
      this.track = this.ctx.createGain();
      this.effects = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.62;
      this.music.gain.value = 0.34;
      this.track.gain.value = 0.9;
      this.effects.gain.value = 0.48;
      this.music.connect(this.master);
      this.track.connect(this.master);
      this.effects.connect(this.master);
      this.master.connect(this.ctx.destination);
      const length = Math.floor(this.ctx.sampleRate * 0.25);
      this.noise = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
      const data = this.noise.getChannelData(0);
      let seed = 731;
      for (let i = 0; i < length; i++) {
        seed = (seed * 16807) % 2147483647;
        data[i] = (seed / 1073741823.5) - 1;
      }
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
    return this.ctx;
  }

  /** Decode an uploaded file with the game's AudioContext. */
  async decode(data: ArrayBuffer): Promise<AudioBuffer> {
    const ctx = this.ensureCtx();
    return ctx.decodeAudioData(data.slice(0));
  }

  setSong(song: Song) {
    this.song = song;
  }

  private get beat() { return 60 / (this.song?.bpm ?? 112); }
  private get offset() { return this.song?.offset ?? 0; }

  now(): number {
    if (this.virtual) return this.vnow;
    return this.ctx?.currentTime ?? performance.now() / 1000;
  }

  advanceVirtual(dt: number) {
    if (this.virtual) this.vnow += dt;
  }

  /** Convert a DOM event timestamp (performance.now base) to song time. */
  /** Audio-clock time at which a DOM event happened. */
  eventNow(eventTimeStamp: number): number {
    if (this.virtual) return this.now();
    const age = Math.max(0, (performance.now() - eventTimeStamp) / 1000);
    return this.now() - Math.min(age, 0.5);
  }

  eventSongTime(eventTimeStamp: number): number {
    if (this.virtual) return this.time();
    const age = Math.max(0, (performance.now() - eventTimeStamp) / 1000);
    return this.time() - Math.min(age, 0.5);
  }

  setClock(songTime: number): void {
    const ctx = this.ensureCtx();
    this.clockAnchor = this.now() - songTime;
    const step = this.beat / 2;
    this.nextStep = Math.floor((songTime - this.offset) / step);
    if (this.song?.kind === "file" && this.song.buffer && !this.disposed) {
      this.stopFile();
      const source = ctx.createBufferSource();
      source.buffer = this.song.buffer;
      source.connect(this.track!);
      const startAt = Math.max(this.now(), this.clockAnchor);
      const fromOffset = Math.max(0, songTime);
      if (fromOffset < this.song.buffer.duration) source.start(startAt + 0.005, fromOffset);
      this.fileSource = source;
    }
  }

  time(): number {
    return this.now() - this.clockAnchor;
  }

  /** Schedule synth music (built-in track) or count-in clicks + rush hats (uploaded song). */
  schedule(songTime: number, rush: boolean): void {
    if (!this.ctx || this.disposed) return;
    const stepDuration = this.beat / 2;
    while (this.offset + this.nextStep * stepDuration < songTime + 0.16) {
      const stepTime = this.offset + this.nextStep * stepDuration;
      if (stepTime >= songTime - 0.08) this.scheduleStep(this.nextStep, this.clockAnchor + stepTime, rush);
      this.nextStep++;
    }
  }

  private trackSource<T extends AudioScheduledSourceNode>(source: T): T {
    this.sources.add(source);
    source.onended = () => this.sources.delete(source);
    return source;
  }

  private tone(freq: number, at: number, duration: number, type: OscillatorType, gain: number, endFreq = freq, out = this.music): void {
    if (!this.ctx || !out) return;
    const osc = this.trackSource(this.ctx.createOscillator());
    const env = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freq), at);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), at + duration);
    env.gain.setValueAtTime(0.0001, at);
    env.gain.exponentialRampToValueAtTime(gain, at + 0.008);
    env.gain.exponentialRampToValueAtTime(0.0001, at + duration);
    osc.connect(env).connect(out);
    osc.start(at);
    osc.stop(at + duration + 0.02);
  }

  private noiseHit(at: number, duration: number, gain: number, highpass: number): void {
    if (!this.ctx || !this.music || !this.noise) return;
    const source = this.trackSource(this.ctx.createBufferSource());
    const filter = this.ctx.createBiquadFilter();
    const env = this.ctx.createGain();
    source.buffer = this.noise;
    filter.type = "highpass";
    filter.frequency.value = highpass;
    env.gain.setValueAtTime(gain, at);
    env.gain.exponentialRampToValueAtTime(0.0001, at + duration);
    source.connect(filter).connect(env).connect(this.music);
    source.start(at);
    source.stop(at + duration);
  }

  private click(at: number, accent: boolean) {
    this.tone(accent ? 1320 : 880, at, 0.07, "square", accent ? 0.11 : 0.08, accent ? 990 : 660);
  }

  private scheduleStep(step: number, at: number, rush: boolean): void {
    const beat = Math.floor(step / 2);
    const half = step % 2;
    if (beat < 0) {
      if (half === 0) this.click(at, beat === -4);
      return;
    }
    if (this.song?.kind === "file") {
      if (rush) this.noiseHit(at, half ? 0.04 : 0.06, half ? 0.05 : 0.07, 7000);
      return;
    }
    if (half === 0) {
      this.tone(130, at, 0.17, "sine", 0.5, 42);
      const bass = SCALE[Math.floor(beat / 2) % SCALE.length];
      this.tone(bass, at, this.beat * 0.72, "sawtooth", 0.09, bass * 0.98);
      if (beat % 2 === 1) this.noiseHit(at, 0.16, 0.18, 900);
      if (beat % 4 === 0) {
        const root = SCALE[Math.floor(beat / 4) % 4] * 4;
        this.tone(root, at, this.beat * 2.4, "triangle", 0.035);
        this.tone(root * 1.25, at, this.beat * 2.4, "triangle", 0.025);
        this.tone(root * 1.5, at, this.beat * 2.4, "triangle", 0.025);
      }
    }
    this.noiseHit(at, half ? 0.035 : 0.055, half ? 0.035 : 0.055, 5800);
    if ((rush || beat >= 128) && half === 1) {
      const lead = SCALE[beat % SCALE.length] * 8;
      this.tone(lead, at, 0.11, "square", rush ? 0.045 : 0.025, lead * 1.01);
    }
  }

  // ── calibration metronome ──
  private metroAnchor = 0;
  private metroNext = 0;
  startMetronome(): number {
    this.ensureCtx();
    this.metroAnchor = this.now() + 0.4;
    this.metroNext = 0;
    return this.metroAnchor;
  }
  scheduleMetronome(period: number, count: number) {
    if (!this.ctx) return;
    while (this.metroNext < count && this.metroAnchor + this.metroNext * period < this.now() + 0.2) {
      this.click(this.metroAnchor + this.metroNext * period, this.metroNext % 4 === 0);
      this.metroNext++;
    }
  }

  judgement(value: Judgement): void {
    if (this.disposed || value === "miss") {
      if (value === "miss") this.effectTone(105, 70, 0.13, "sawtooth", 0.11);
      return;
    }
    const base = value === "perfect" ? 880 : value === "great" ? 660 : 520;
    this.effectTone(base, base * 1.5, 0.09, "sine", 0.13);
  }

  holdOk(): void { this.effectTone(990, 1480, 0.12, "triangle", 0.1); }
  holdDrop(): void { this.effectTone(300, 140, 0.18, "triangle", 0.09); }
  milestone(): void {
    this.effectTone(523, 1046, 0.18, "square", 0.07);
    window.setTimeout(() => this.effectTone(659, 1318, 0.18, "square", 0.07), 90);
    window.setTimeout(() => this.effectTone(784, 1568, 0.3, "square", 0.08), 180);
  }
  ui(): void { this.effectTone(440, 620, 0.06, "sine", 0.08); }
  rush(): void {
    this.effectTone(220, 880, 0.35, "sawtooth", 0.13);
    this.effectTone(440, 1320, 0.42, "sine", 0.09);
  }
  win(): void {
    this.effectTone(523, 1046, 0.5, "triangle", 0.16);
    this.effectTone(659, 1318, 0.6, "sine", 0.1);
  }
  lose(): void { this.effectTone(190, 48, 0.65, "sawtooth", 0.14); }

  private effectTone(from: number, to: number, duration: number, type: OscillatorType, gain: number): void {
    if (this.disposed || this.muted) return;
    const ctx = this.ensureCtx();
    if (!this.effects) return;
    const at = ctx.currentTime;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(from, at);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), at + duration);
    env.gain.setValueAtTime(gain, at);
    env.gain.exponentialRampToValueAtTime(0.0001, at + duration);
    osc.connect(env).connect(this.effects);
    osc.start(at);
    osc.stop(at + duration + 0.02);
  }

  private stopFile() {
    if (this.fileSource) {
      try { this.fileSource.stop(); } catch { /* not started */ }
      this.fileSource.disconnect();
      this.fileSource = null;
    }
  }

  stopMusic(): void {
    this.stopFile();
    for (const source of this.sources) {
      try { source.stop(); } catch { /* already stopped */ }
    }
    this.sources.clear();
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    try { localStorage.setItem(MUTE_KEY, this.muted ? "1" : "0"); } catch { /* memory only */ }
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : 0.62, this.ctx.currentTime, 0.02);
    }
    return this.muted;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.detachUnlock();
    this.stopMusic();
    const ctx = this.ctx;
    this.ctx = null;
    if (ctx && ctx.state !== "closed") void ctx.close();
  }
}
