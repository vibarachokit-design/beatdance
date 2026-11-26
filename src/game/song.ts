import { BUILTIN_BEATS, BUILTIN_BPM, builtinSource, type RhythmSource } from "./chart";

export interface SongAnalysis {
  hop: number;            // seconds per envelope frame
  onset: Float32Array;    // spectral flux, normalised 0..1 (locally)
  low: Float32Array;      // bass-band flux (kick drum), normalised 0..1
  rms: Float32Array;      // loudness 0..1
  musicStart: number;     // seconds
  musicEnd: number;       // seconds
  detectedBpm: number;
}

export interface Song {
  id: string;
  title: string;
  kind: "synth" | "file";
  bpm: number;
  /** time (s) of beat 0 */
  offset: number;
  /** song length in seconds (gameplay ends here) */
  duration: number;
  buffer?: AudioBuffer;
  analysis?: SongAnalysis;
}

export const BUILTIN_SONG: Song = {
  id: "neon-district",
  title: "NEON DISTRICT",
  kind: "synth",
  bpm: BUILTIN_BPM,
  offset: 0,
  duration: BUILTIN_BEATS * (60 / BUILTIN_BPM),
};

export function songSource(song: Song): RhythmSource {
  if (song.kind === "synth" || !song.analysis) return builtinSource();
  const a = song.analysis;
  const spb = 60 / song.bpm;
  const frame = (t: number) => Math.round(t / a.hop);
  const peakAround = (env: Float32Array, t: number, radius: number) => {
    const c = frame(t);
    let m = 0;
    for (let i = c - radius; i <= c + radius; i++) if (i >= 0 && i < env.length && env[i] > m) m = env[i];
    return m;
  };
  const strength = (beat: number) => {
    const t = song.offset + beat * spb;
    if (t < a.musicStart || t > a.musicEnd) return 0;
    const onset = peakAround(a.onset, t, 3);
    const loud = peakAround(a.rms, t, 2);
    if (loud < 0.06) return 0;
    const whole = Math.abs(beat - Math.round(beat)) < 1e-6;
    // on-beat positions are always rhythmically plausible; boost them a little
    return Math.min(1, onset * (whole ? 1.05 : 0.95) + (whole ? 0.25 * loud : 0));
  };
  const sustain = (beat: number) => {
    // loud but few new attacks during the next two beats = sustained sound
    const t0 = song.offset + beat * spb;
    let loud = 0, attacks = 0, n = 0;
    for (let t = t0 + spb * 0.25; t < t0 + spb * 2; t += a.hop * 2) {
      const i = frame(t);
      if (i >= a.rms.length) break;
      loud += a.rms[i]; attacks += a.onset[i]; n++;
    }
    if (!n) return 0;
    loud /= n; attacks /= n;
    return Math.max(0, Math.min(1, loud * 1.6 - attacks * 2.2));
  };
  const firstBeat = Math.max(2, Math.ceil((a.musicStart + 1.2 - song.offset) / spb));
  const lastBeat = Math.floor((Math.min(a.musicEnd, song.duration) - 0.6 - song.offset) / spb);
  return { bpm: song.bpm, offset: song.offset, firstBeat, lastBeat, strength, sustain, seed: hashString(song.id) };
}

export function hashString(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

// ───────────────────────────── analysis ─────────────────────────────

function fft(re: Float32Array, im: Float32Array) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2;
        const xr = re[b] * cr - im[b] * ci, xi = re[b] * ci + im[b] * cr;
        re[b] = re[a] - xr; im[b] = im[a] - xi;
        re[a] += xr; im[a] += xi;
        const ncr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = ncr;
      }
    }
  }
}

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

export async function analyseBuffer(buffer: AudioBuffer, onProgress?: (p: number) => void): Promise<SongAnalysis> {
  // mono + downsample ×2 (enough for rhythm)
  const ch = buffer.numberOfChannels;
  const src = Array.from({ length: ch }, (_, c) => buffer.getChannelData(c));
  const factor = buffer.sampleRate > 30000 ? 2 : 1;
  const sr = buffer.sampleRate / factor;
  const len = Math.floor(buffer.length / factor);
  const mono = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    let s = 0;
    for (let c = 0; c < ch; c++) for (let k = 0; k < factor; k++) s += src[c][i * factor + k] ?? 0;
    mono[i] = s / (ch * factor);
  }

  const size = 1024;
  const hopSamples = Math.round(sr * 0.0116);
  const frames = Math.max(1, Math.floor((len - size) / hopSamples));
  const hop = hopSamples / sr;
  const window = new Float32Array(size);
  for (let i = 0; i < size; i++) window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size);
  const bins = size / 2;
  // emphasise kick (<150 Hz) and snare/clap (1–4 kHz) bands
  const weight = new Float32Array(bins);
  for (let b = 0; b < bins; b++) {
    const hz = (b * sr) / size;
    weight[b] = hz < 150 ? 1.6 : hz < 400 ? 1 : hz < 4000 ? 1.15 : 0.6;
  }
  const re = new Float32Array(size), im = new Float32Array(size);
  let prev = new Float32Array(bins), cur = new Float32Array(bins);
  const flux = new Float32Array(frames);
  const lowFlux = new Float32Array(frames);
  const rms = new Float32Array(frames);
  const lowBins = Math.max(2, Math.round((160 * size) / sr));
  for (let f = 0; f < frames; f++) {
    const start = f * hopSamples;
    let energy = 0;
    for (let i = 0; i < size; i++) { const s = mono[start + i]; re[i] = s * window[i]; im[i] = 0; energy += s * s; }
    rms[f] = Math.sqrt(energy / size);
    fft(re, im);
    let sum = 0, low = 0;
    for (let b = 1; b < bins; b++) {
      const mag = Math.log1p(100 * Math.hypot(re[b], im[b]));
      cur[b] = mag;
      const d = mag - prev[b];
      if (d > 0) { sum += d * weight[b]; if (b <= lowBins) low += d; }
    }
    flux[f] = sum;
    lowFlux[f] = low;
    const t = prev; prev = cur; cur = t;
    if (f % 1500 === 0) { onProgress?.(0.85 * f / frames); await tick(); }
  }

  // envelope frame i covers [i*hop, i*hop + window]; an attack shows up when it enters the
  // window's second half (Hann), so shift everything to line frames up with the attack time
  const shift = Math.round((size * 0.5) / hopSamples);
  const shiftArr = (arr: Float32Array) => { arr.copyWithin(shift, 0, arr.length - shift); arr.fill(0, 0, shift); };
  shiftArr(flux); shiftArr(lowFlux); shiftArr(rms);

  // normalise rms (global) and flux (local ±3 s, minus a moving median-ish floor)
  const pct = (arr: Float32Array, p: number) => { const s = Float32Array.from(arr).sort(); return s[Math.min(s.length - 1, Math.floor(p * s.length))] || 1e-9; };
  const rmsTop = pct(rms, 0.98);
  for (let i = 0; i < frames; i++) rms[i] = Math.min(1, rms[i] / rmsTop);
  const floorWin = Math.round(0.35 / hop);
  const flat = new Float32Array(frames);
  let acc = 0;
  for (let i = 0; i < frames; i++) {
    acc += flux[i] - (i - floorWin * 2 >= 0 ? flux[i - floorWin * 2] : 0);
    const mean = acc / Math.min(i + 1, floorWin * 2);
    flat[i] = Math.max(0, flux[i] - mean * 0.9);
  }
  const globalTop = pct(flat, 0.97);
  const localWin = Math.round(3 / hop);
  const onset = new Float32Array(frames);
  // sliding max via block maxima (fast enough)
  const block = Math.max(1, Math.round(0.5 / hop));
  const blocks = Math.ceil(frames / block);
  const blockMax = new Float32Array(blocks);
  for (let i = 0; i < frames; i++) blockMax[Math.floor(i / block)] = Math.max(blockMax[Math.floor(i / block)], flat[i]);
  const reach = Math.ceil(localWin / block);
  for (let i = 0; i < frames; i++) {
    const bi = Math.floor(i / block);
    let m = 0;
    for (let k = Math.max(0, bi - reach); k <= Math.min(blocks - 1, bi + reach); k++) m = Math.max(m, blockMax[k]);
    const norm = 0.55 * m + 0.45 * globalTop;
    onset[i] = Math.min(1, flat[i] / (norm || 1));
  }
  const lowTop = pct(lowFlux, 0.98);
  const lowN = new Float32Array(frames);
  for (let i = 0; i < frames; i++) lowN[i] = Math.min(1, lowFlux[i] / (lowTop || 1));
  onProgress?.(0.9);
  await tick();

  // music start / end
  let musicStart = 0, musicEnd = frames * hop;
  for (let i = 0; i < frames; i++) if (rms[i] > 0.08) { musicStart = i * hop; break; }
  for (let i = frames - 1; i >= 0; i--) if (rms[i] > 0.08) { musicEnd = i * hop; break; }

  const detectedBpm = detectTempo(onset, hop);
  onProgress?.(1);
  return { hop, onset, low: lowN, rms, musicStart, musicEnd, detectedBpm };
}

/** Autocorrelation tempo estimate with a preference for 90–140 BPM. */
export function detectTempo(onset: Float32Array, hop: number): number {
  const n = onset.length;
  const mean = onset.reduce((a, b) => a + b, 0) / Math.max(1, n);
  const env = new Float32Array(n);
  for (let i = 0; i < n; i++) env[i] = onset[i] - mean;
  const minLag = Math.floor(60 / 200 / hop), maxLag = Math.ceil(60 / 60 / hop);
  const ac = new Float32Array(maxLag * 2 + 2);
  for (let lag = minLag; lag < ac.length && lag < n; lag++) {
    let s = 0;
    for (let i = 0; i + lag < n; i++) s += env[i] * env[i + lag];
    ac[lag] = s / (n - lag);
  }
  let best = 0, bestScore = -Infinity;
  for (let lag = minLag; lag <= maxLag; lag++) {
    const bpm = 60 / (lag * hop);
    const prior = Math.exp(-0.5 * Math.pow(Math.log2(bpm / 118) / 0.55, 2));
    const score = (ac[lag] + 0.5 * (ac[lag * 2] || 0)) * prior;
    if (score > bestScore) { bestScore = score; best = lag; }
  }
  // parabolic refinement
  const y0 = ac[best - 1] || 0, y1 = ac[best], y2 = ac[best + 1] || 0;
  const denom = y0 - 2 * y1 + y2;
  const shift = denom ? 0.5 * (y0 - y2) / denom : 0;
  return 60 / ((best + Math.max(-0.5, Math.min(0.5, shift))) * hop);
}

/** Fine-tune BPM (±range) and find the beat phase by comb-filtering the onset envelope. */
export function fitGrid(a: SongAnalysis, bpm: number, range = 1.2): { bpm: number; offset: number } {
  const evalGrid = (b: number) => {
    const period = 60 / b;
    let bestPhase = 0, bestScore = -Infinity;
    for (let phase = 0; phase < period; phase += 0.004) {
      let s = 0, count = 0;
      for (let t = phase; t < a.musicEnd; t += period) {
        if (t < a.musicStart) continue;
        const i = Math.round(t / a.hop);
        const on = Math.max(a.onset[i] || 0, a.onset[i - 1] || 0, a.onset[i + 1] || 0);
        const lo = Math.max(a.low[i] || 0, a.low[i - 1] || 0, a.low[i + 1] || 0);
        s += on * 0.6 + lo;
        count++;
      }
      const score = count ? s / count : 0;
      if (score > bestScore) { bestScore = score; bestPhase = phase; }
    }
    return { phase: bestPhase, score: bestScore };
  };
  let best = { bpm, offset: 0, score: -Infinity };
  for (let b = bpm - range; b <= bpm + range + 1e-9; b += 0.05) {
    const r = evalGrid(b);
    if (r.score > best.score) best = { bpm: b, offset: r.phase, score: r.score };
  }
  // snap to a "nice" value if it scores almost as well (most songs use integer BPMs)
  const rounded = Math.round(best.bpm);
  if (Math.abs(rounded - best.bpm) < 0.3) {
    const r = evalGrid(rounded);
    if (r.score >= best.score * 0.97) best = { bpm: rounded, offset: r.phase, score: r.score };
  }
  return { bpm: Math.round(best.bpm * 100) / 100, offset: best.offset };
}

/** Recompute only the phase for a user-chosen BPM. */
export function phaseFor(a: SongAnalysis, bpm: number) {
  return fitGrid(a, bpm, 0).offset;
}

// ───────────────────────────── persistence (IndexedDB) ─────────────────────────────

const DB = "beat-dance";
const STORE = "songs";

interface StoredSong { key: "last"; name: string; data: ArrayBuffer; bpm?: number; offset?: number }

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "key" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveLastSong(name: string, data: ArrayBuffer, bpm?: number, offset?: number) {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put({ key: "last", name, data, bpm, offset } satisfies StoredSong);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch { /* storage unavailable: the song simply isn't remembered */ }
}

export async function loadLastSong(): Promise<StoredSong | null> {
  try {
    const db = await openDb();
    const value = await new Promise<StoredSong | null>((resolve, reject) => {
      const req = db.transaction(STORE, "readonly").objectStore(STORE).get("last");
      req.onsuccess = () => resolve((req.result as StoredSong) ?? null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return value;
  } catch { return null; }
}

