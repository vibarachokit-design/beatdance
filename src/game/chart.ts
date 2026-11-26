import { DIFFICULTIES, type Difficulty } from "./config";

export type Lane = 0 | 1 | 2 | 3;
export type Judgement = "perfect" | "great" | "good" | "miss";
export type HoldState = "none" | "active" | "ok" | "dropped";

export interface ChartNote {
  id: number;
  /** song time in seconds */
  time: number;
  beat: number;
  lane: Lane;
  /** hold length in seconds (0 = tap) */
  duration: number;
  chord: boolean;
  judged: boolean;
  judgement?: Judgement;
  hold: HoldState;
}

/** What the generator needs to know about a song. */
export interface RhythmSource {
  bpm: number;
  /** time (s) of beat 0 */
  offset: number;
  firstBeat: number;
  lastBeat: number;
  /** 0..1 musical strength at a beat position (fractions allowed) */
  strength: (beat: number) => number;
  /** 0..1 — how sustained the sound is right after this beat (for hold notes) */
  sustain?: (beat: number) => number;
  seed: number;
}

export function mulberry32(seed: number) {
  return () => {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const MOTIFS: Lane[][] = [
  [0, 1, 2, 3], [3, 2, 1, 0], [0, 2, 1, 3], [3, 1, 2, 0],
  [0, 3, 1, 2], [1, 2, 0, 3], [2, 1, 3, 0], [1, 0, 2, 3],
];

/** Generic chart generator — same rules for the built-in track and for uploaded songs. */
export function buildChart(src: RhythmSource, difficulty: Difficulty): ChartNote[] {
  const cfg = DIFFICULTIES[difficulty];
  const diffIndex = difficulty === "easy" ? 1 : difficulty === "normal" ? 2 : 3;
  const random = mulberry32(src.seed * 7 + diffIndex * 1013);
  const spb = 60 / src.bpm;
  const onbeatNeed = difficulty === "easy" ? 0.8 : difficulty === "normal" ? 0.3 : 0.2;

  // 1) pick rhythm positions
  const beats: { beat: number; strength: number }[] = [];
  let last = -1e9;
  const step = cfg.grid;
  for (let b = src.firstBeat; b <= src.lastBeat + 1e-6; b += step) {
    const beat = Math.round(b * 4) / 4;
    const frac = beat - Math.floor(beat);
    const st = src.strength(beat);
    const need = frac === 0 ? onbeatNeed : frac === 0.5 ? cfg.offbeatThreshold : cfg.offbeatThreshold + 0.1;
    if (st < need) continue;
    if (beat - last < cfg.minGap - 1e-6) {
      // a much stronger hit replaces a weak neighbour
      const prev = beats[beats.length - 1];
      if (prev && st > prev.strength + 0.25 && beat - prev.beat >= 0.25) { beats.pop(); last = beats.length ? beats[beats.length - 1].beat : -1e9; }
      else continue;
    }
    beats.push({ beat, strength: st });
    last = beat;
  }

  // 2) lanes from motifs, never the same lane twice in a row
  const notes: ChartNote[] = [];
  let id = 0;
  let motif = MOTIFS[0];
  let motifPos = 0;
  let prevLane = -1;
  const add = (beat: number, lane: Lane, duration = 0, chord = false) => {
    notes.push({ id: id++, time: src.offset + beat * spb, beat, lane, duration, chord, judged: false, hold: "none" });
  };
  for (const { beat, strength } of beats) {
    if (motifPos % 4 === 0) {
      motif = MOTIFS[Math.floor(random() * MOTIFS.length)];
      if (random() < 0.3) motifPos = Math.floor(random() * 4);
    }
    let lane = motif[motifPos % 4];
    motifPos++;
    if (lane === prevLane) lane = ((lane + 1 + Math.floor(random() * 3)) % 4) as Lane;
    prevLane = lane;
    add(beat, lane);
    const downbeat = Math.abs(beat - Math.round(beat)) < 1e-6 && Math.round(beat) % 4 === 0;
    if (downbeat && strength >= 0.8 && random() < cfg.chordChance) {
      const other = ((lane + 2) % 4) as Lane;
      add(beat, other, 0, true);
      notes[notes.length - 2].chord = true;
    }
  }

  // 3) holds: turn a note into a hold when the music sustains / leaves room after it
  const holdLen = difficulty === "easy" ? 2 : difficulty === "normal" ? 2 : 3;
  let lastHoldEnd = -1e9;
  for (let i = 0; i < notes.length; i++) {
    const n = notes[i];
    if (n.chord || n.beat < src.firstBeat + 4 || n.beat < lastHoldEnd + 6) continue;
    const next = notes.slice(i + 1).find((m) => m.beat > n.beat + 1e-6);
    const gap = next ? next.beat - n.beat : 4;
    const sustained = src.sustain ? src.sustain(n.beat) : 0;
    const phrase = Math.abs(n.beat % 8) < 1e-6;
    let length = 0;
    if (gap >= 2) length = Math.min(4, gap - (difficulty === "easy" ? 1 : 0.5));
    else if ((phrase || sustained > 0.6) && difficulty !== "easy") length = holdLen;
    if (length < 1 || random() > cfg.holdChance + sustained * 0.25) continue;
    n.duration = length * spb;
    const end = n.beat + length;
    lastHoldEnd = end;
    // keep the held lane free; easy also clears the other lanes while holding
    for (let j = i + 1; j < notes.length && notes[j].beat <= end + 0.25; j++) {
      const m = notes[j];
      if (difficulty === "easy" && m.beat < end + 0.5) { m.judged = true; continue; }
      if (m.lane === n.lane) {
        const options = ([0, 1, 2, 3] as Lane[]).filter((l) => l !== n.lane && !notes.some((o) => o !== m && Math.abs(o.beat - m.beat) < 1e-6 && o.lane === l));
        if (options.length) m.lane = options[Math.floor(random() * options.length)];
        else m.judged = true;
      }
      if (difficulty !== "hard" && m.chord) {
        // at most two keys at once while a hold is down
        const twin = notes.find((o) => o !== m && o.chord && Math.abs(o.beat - m.beat) < 1e-6 && !o.judged);
        if (twin) { m.judged = true; twin.chord = false; }
      }
    }
  }

  // 4) finale chord
  const tail = notes.filter((n) => !n.judged);
  const final = tail[tail.length - 1];
  if (final && final.duration === 0 && difficulty !== "easy") {
    const other = ((final.lane + 2) % 4) as Lane;
    if (!tail.some((n) => n.beat === final.beat && n.lane === other)) { add(final.beat, other, 0, true); final.chord = true; }
  }

  return notes
    .filter((n) => !n.judged)
    .sort((a, b) => a.time - b.time || a.lane - b.lane)
    .map((n, i) => ({ ...n, id: i }));
}

/** Built-in "Neon District" synth track: hand-written musical strength map. */
export const BUILTIN_BPM = 112;
export const BUILTIN_BEATS = 160;

export function builtinSource(): RhythmSource {
  const strength = (beat: number) => {
    const whole = Math.floor(beat + 1e-6);
    const frac = beat - whole;
    if (whole < 4 || whole > 156) return 0;
    if (frac < 1e-6) {
      if (whole % 2 === 0) return 1;
      return whole < 24 ? 0.72 : whole < 88 ? 0.78 : 0.86;
    }
    if (Math.abs(frac - 0.5) < 1e-6) {
      if (whole < 24) return 0.3;
      if (whole < 88) return whole % 4 === 2 ? 0.72 : 0.48;
      if (whole < 144) return whole % 2 === 0 ? 0.76 : 0.52;
      return 0.8;
    }
    if (whole >= 88) return whole % 4 === 3 ? 0.58 : 0.3;
    return 0.2;
  };
  // the pad chord rings for ~2.4 beats every 4 beats
  const sustain = (beat: number) => (Math.abs(beat % 4) < 1e-6 && beat >= 24 ? 0.7 : 0.2);
  return { bpm: BUILTIN_BPM, offset: 0, firstBeat: 4, lastBeat: 156, strength, sustain, seed: 20261126 };
}

export interface RunStats {
  score: number;
  combo: number;
  maxCombo: number;
  energy: number;
  rush: number;
  rushRemaining: number;
  perfect: number;
  great: number;
  good: number;
  miss: number;
  holdsOk: number;
  holdsDropped: number;
  accuracyPoints: number;
  judged: number;
}

export function freshStats(startEnergy = 68): RunStats {
  return {
    score: 0, combo: 0, maxCombo: 0, energy: startEnergy, rush: 0, rushRemaining: 0,
    perfect: 0, great: 0, good: 0, miss: 0, holdsOk: 0, holdsDropped: 0, accuracyPoints: 0, judged: 0,
  };
}

export function accuracy(stats: RunStats): number {
  return stats.judged ? (stats.accuracyPoints / stats.judged) * 100 : 100;
}

export function grade(stats: RunStats): string {
  const value = accuracy(stats);
  if (value >= 92) return "S";
  if (value >= 82) return "A";
  if (value >= 70) return "B";
  if (value >= 58) return "C";
  return "D";
}
