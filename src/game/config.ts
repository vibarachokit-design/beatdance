export const INPUT_CONFIG = {
  MOUSE_SENS_X: 0.0026,
  MOUSE_SENS_Y: 0.0022,
  INVERT_X: false,
  INVERT_Y: false,
} as const;

export const RHYTHM = {
  BPM: 112,
  get BEAT() { return 60 / this.BPM; },
  COUNT_IN_BEATS: 4,
  TOTAL_BEATS: 160,
  APPROACH: 2.15,
  PERFECT: 0.07,
  GREAT: 0.13,
  GOOD: 0.19,
  MISS: 0.21,
  RUSH_BEATS: 16,
} as const;

export type Difficulty = "easy" | "normal" | "hard";

export interface DifficultySettings {
  label: string;
  /** seconds an arrow takes to travel down the highway */
  approach: number;
  /** multiplies every timing window */
  windowScale: number;
  startEnergy: number;
  missDamage: number;
  ghostDamage: number;
  holdDropDamage: number;
  /** chart generation */
  grid: number;          // smallest subdivision in beats
  minGap: number;        // minimum beats between two notes
  offbeatThreshold: number;
  chordChance: number;
  holdChance: number;
}

export const DIFFICULTIES: Record<Difficulty, DifficultySettings> = {
  easy: {
    label: "FÁCIL", approach: 2.7, windowScale: 1.4, startEnergy: 82, missDamage: 3, ghostDamage: 0, holdDropDamage: 1.5,
    grid: 1, minGap: 1, offbeatThreshold: 2, chordChance: 0.06, holdChance: 0.35,
  },
  normal: {
    label: "NORMAL", approach: 2.15, windowScale: 1, startEnergy: 68, missDamage: 5, ghostDamage: 0, holdDropDamage: 2.5,
    grid: 0.5, minGap: 0.5, offbeatThreshold: 0.62, chordChance: 0.22, holdChance: 0.4,
  },
  hard: {
    label: "DIFÍCIL", approach: 1.6, windowScale: 0.85, startEnergy: 60, missDamage: 7, ghostDamage: 0.6, holdDropDamage: 3.5,
    grid: 0.25, minGap: 0.25, offbeatThreshold: 0.42, chordChance: 0.38, holdChance: 0.45,
  },
};

export const COMBO_MILESTONES = [25, 50, 100, 150, 200, 300, 400, 500];

export const GAMEPLAY = {
  START_ENERGY: 68,
  MAX_ENERGY: 100,
  MISS_DAMAGE: 5,
  GHOST_DAMAGE: 0.5,
  PARTICLES: 144,
  NOTE_POOL: 72,
} as const;

export const COLORS = {
  background: 0x070016,
  fog: 0x0b0220,
  cyan: 0x28e7f2,
  magenta: 0xf32bd4,
  violet: 0x8b5cf6,
  lime: 0xc8ff5a,
  danger: 0xff4f70,
} as const;

export const LANES = [
  { key: "left", label: "←", codes: ["ArrowLeft", "KeyA"], color: "#29e7f2" },
  { key: "down", label: "↓", codes: ["ArrowDown", "KeyS"], color: "#ff4fd8" },
  { key: "up", label: "↑", codes: ["ArrowUp", "KeyW"], color: "#c8ff5a" },
  { key: "right", label: "→", codes: ["ArrowRight", "KeyD"], color: "#a783ff" },
] as const;
