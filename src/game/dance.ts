import * as THREE from "three";
import { ArmGuard } from "./armGuard";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

type Offset = [number, number, number];
type Pose = Record<string, Offset>;

const L = "mixamorig:Left";
const R = "mixamorig:Right";
const GROOVE: Pose = {
  "mixamorig:Spine": [0.03, 0.08, 0.04],
  [`${L}Arm`]: [0.22, 0.08, -0.22], [`${R}Arm`]: [-0.22, -0.08, 0.22],
  [`${L}ForeArm`]: [0.32, 0, 0], [`${R}ForeArm`]: [-0.32, 0, 0],
};
const DISCO_A: Pose = {
  [`${L}Arm`]: [0.1, 0.1, -1.7], [`${L}ForeArm`]: [0.2, 0, -0.25],
  [`${R}Arm`]: [-0.35, 0, 0.35], [`${R}ForeArm`]: [-0.8, 0, 0],
  "mixamorig:Spine1": [0.05, -0.18, -0.12], "mixamorig:Head": [0, 0.15, 0.08],
};
const DISCO_B: Pose = {
  [`${R}Arm`]: [-0.1, -0.1, 1.7], [`${R}ForeArm`]: [-0.2, 0, 0.25],
  [`${L}Arm`]: [0.35, 0, -0.35], [`${L}ForeArm`]: [0.8, 0, 0],
  "mixamorig:Spine1": [0.05, 0.18, 0.12], "mixamorig:Head": [0, -0.15, -0.08],
};
const CROSS_A: Pose = {
  [`${L}Arm`]: [0.95, 0.55, -0.4], [`${R}Arm`]: [-0.95, -0.55, 0.4],
  [`${L}ForeArm`]: [0.75, 0, 0], [`${R}ForeArm`]: [-0.75, 0, 0],
  "mixamorig:Spine": [0.08, 0.2, 0.1],
};
const CROSS_B: Pose = {
  [`${L}Arm`]: [0.3, -0.35, 0.65], [`${R}Arm`]: [-0.3, 0.35, -0.65],
  [`${L}ForeArm`]: [0.55, 0.2, 0], [`${R}ForeArm`]: [-0.55, -0.2, 0],
  "mixamorig:Spine": [0.08, -0.2, -0.1],
};
const KICK_A: Pose = {
  [`${L}UpLeg`]: [0.78, 0, 0.08], [`${L}Leg`]: [-0.82, 0, 0],
  [`${R}Arm`]: [-0.55, 0.15, 0.5], [`${L}Arm`]: [0.25, 0, -0.35],
  "mixamorig:Spine": [-0.08, 0.08, -0.08],
};
const KICK_B: Pose = {
  [`${R}UpLeg`]: [-0.78, 0, -0.08], [`${R}Leg`]: [0.82, 0, 0],
  [`${L}Arm`]: [0.55, -0.15, -0.5], [`${R}Arm`]: [-0.25, 0, 0.35],
  "mixamorig:Spine": [-0.08, -0.08, 0.08],
};
const ROLL_A: Pose = {
  "mixamorig:Spine1": [0.12, 0.38, 0.18], "mixamorig:Head": [0.05, -0.22, -0.1],
  [`${L}Arm`]: [0.55, 0.3, -0.85], [`${R}Arm`]: [-0.2, 0.4, 0.65],
  [`${L}ForeArm`]: [0.65, 0, 0], [`${R}ForeArm`]: [-0.4, 0, 0],
};
const ROLL_B: Pose = {
  "mixamorig:Spine1": [0.12, -0.38, -0.18], "mixamorig:Head": [0.05, 0.22, 0.1],
  [`${R}Arm`]: [-0.55, -0.3, 0.85], [`${L}Arm`]: [0.2, -0.4, -0.65],
  [`${R}ForeArm`]: [-0.65, 0, 0], [`${L}ForeArm`]: [0.4, 0, 0],
};
const JUMP_A: Pose = {
  [`${L}Arm`]: [0.85, 0.25, -1.05], [`${R}Arm`]: [-0.85, -0.25, 1.05],
  [`${L}ForeArm`]: [0.35, 0, 0], [`${R}ForeArm`]: [-0.35, 0, 0],
  [`${L}UpLeg`]: [0.32, 0, 0], [`${R}UpLeg`]: [-0.32, 0, 0],
  [`${L}Leg`]: [-0.48, 0, 0], [`${R}Leg`]: [0.48, 0, 0],
};
const JUMP_B: Pose = {
  [`${L}Arm`]: [0.25, -0.2, 0.25], [`${R}Arm`]: [-0.25, 0.2, -0.25],
  [`${L}ForeArm`]: [0.75, 0, 0], [`${R}ForeArm`]: [-0.75, 0, 0],
  "mixamorig:Spine": [0.12, 0, 0],
};

const MOVES: Pose[][] = [
  [GROOVE, DISCO_A, GROOVE, DISCO_B],
  [DISCO_A, DISCO_B, DISCO_A, DISCO_B],
  [CROSS_A, CROSS_B, CROSS_A, CROSS_B],
  [KICK_A, GROOVE, KICK_B, GROOVE],
  [ROLL_A, ROLL_B, ROLL_A, ROLL_B],
  [JUMP_A, JUMP_B, JUMP_A, JUMP_B],
];

/**
 * Dance sequence. `loop` = beats one pass of the clip lasts (sets its speed from the
 * song tempo), `segment` = beats it stays on stage before the next dance.
 */
const CLIPS: Record<string, { loop: number; segment: number }> = {
  Salsa: { loop: 22, segment: 22 },
  Shuffling: { loop: 16, segment: 16 },
  RunningMan: { loop: 20, segment: 20 },
  Moonwalk: { loop: 2, segment: 8 },
  HipHopA: { loop: 12, segment: 12 },
  HipHopDancing: { loop: 8, segment: 16 },
  HipHopB: { loop: 8, segment: 8 },
  Breakdance1990: { loop: 8, segment: 8 },
  NorthernSoulFloorCombo: { loop: 20, segment: 20 },
};
const SEQUENCE = Object.keys(CLIPS);
const TITLE_CLIP = "Shuffling";
const WIN_CLIP = "HipHopDancing";

const ZERO: Offset = [0, 0, 0];
const ANIMATED_BONES = Array.from(new Set([
  ...MOVES.flatMap((move) => move.flatMap((pose) => Object.keys(pose))),
  "mixamorig:Spine", "mixamorig:Head",
  `${L}Arm`, `${R}Arm`, `${L}ForeArm`, `${R}ForeArm`,
  `${L}UpLeg`, `${R}UpLeg`, `${L}Leg`, `${R}Leg`,
]));

type GestureKind = "none" | "point" | "up" | "down";
interface ArmGesture { kind: GestureKind; t0: number; strength: number; holding: boolean; dir?: number }
const ATTACK = 0.07, SUSTAIN = 0.14, RELEASE = 0.34;
const envelope = (age: number, holding: boolean) => {
  if (age < 0) return 0;
  if (age < ATTACK) { const x = age / ATTACK; return x * x * (3 - 2 * x); }
  if (holding || age < ATTACK + SUSTAIN) return 1;
  const r = (age - ATTACK - SUSTAIN) / RELEASE;
  if (r >= 1) return 0;
  return 1 - r * r * (3 - 2 * r);
};

interface RigBone {
  bone: THREE.Bone;
  rest: THREE.Quaternion;
}

export class DanceAvatar {
  readonly root = new THREE.Group();
  private bones = new Map<string, RigBone>();
  private target = new THREE.Quaternion();
  private offset = new THREE.Quaternion();
  private euler = new THREE.Euler();
  private accent = 0;
  private mood: "title" | "play" | "win" | "lose" = "title";
  private armGuard: ArmGuard;
  private mixer: THREE.AnimationMixer | null = null;
  private actions = new Map<string, THREE.AnimationAction>();
  private actionStarts = new Map<string, number>();
  private actionWeights = new Map<string, number>();
  private clipDurations = new Map<string, number>();
  private currentClip = "";
  private currentClipIndex = -1;
  private order: string[] = [];
  private sequenceBeats = 1;
  boneCount = 0;
  triangles = 0;
  private beatSeconds = 60 / 112;
  private clock = 0;
  private arms: Record<"Left" | "Right", ArmGesture> = {
    Left: { kind: "none", t0: -9, strength: 0, holding: false },
    Right: { kind: "none", t0: -9, strength: 0, holding: false },
  };
  private body = { lean: 0, leanT0: -9, leanHold: false, hopT0: -9, hopPower: 0, dipT0: -9, dipHold: false, stumbleT0: -9, specialT0: -9 };
  private model!: THREE.Group;

  static async load(url: string, dancesUrl?: string, fallbackUrl?: string): Promise<DanceAvatar> {
    const loader = new GLTFLoader();
    try {
      const [gltf, dances] = await Promise.all([
        loader.loadAsync(url),
        dancesUrl ? loader.loadAsync(dancesUrl).catch((error) => { console.warn("Bailes extra no disponibles", error); return null; }) : Promise.resolve(null),
      ]);
      const own = new Set(gltf.animations.map((clip) => clip.name));
      const extra = dances ? dances.animations.filter((clip) => !own.has(clip.name)) : [];
      return new DanceAvatar(gltf.scene, [...gltf.animations, ...extra]);
    } catch (error) {
      if (!fallbackUrl) throw error;
      console.warn("No se pudieron cargar los clips Mixamo; se usará la coreografía procedural.", error);
      const fallback = await loader.loadAsync(fallbackUrl);
      return new DanceAvatar(fallback.scene, []);
    }
  }

  private constructor(model: THREE.Group, animations: THREE.AnimationClip[]) {
    model.rotation.y = -Math.PI / 2;
    const initialBounds = new THREE.Box3().setFromObject(model);
    const height = initialBounds.max.y - initialBounds.min.y;
    model.scale.setScalar(3.35 / height);
    model.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(model);
    const center = bounds.getCenter(new THREE.Vector3());
    model.position.x -= center.x;
    model.position.z -= center.z;
    model.position.y -= bounds.min.y;
    this.root.add(model);
    this.model = model;
    this.armGuard = new ArmGuard(model);

    model.traverse((object) => {
      if (object instanceof THREE.Bone) {
        this.bones.set(this.normalize(object.name), { bone: object, rest: object.quaternion.clone() });
      }
      if (object instanceof THREE.SkinnedMesh) {
        object.castShadow = true;
        object.receiveShadow = true;
        object.frustumCulled = false;
        const geometry = object.geometry;
        this.triangles += geometry.index ? geometry.index.count / 3 : geometry.getAttribute("position").count / 3;
      }
    });
    this.boneCount = this.bones.size;
    const validClips = animations.filter((clip) => clip.name in CLIPS);
    if (validClips.length) {
      this.mixer = new THREE.AnimationMixer(model);
      for (const name of SEQUENCE) {
        const clip = validClips.find((item) => item.name === name);
        if (!clip) continue;
        const action = this.mixer.clipAction(clip);
        action.setLoop(THREE.LoopRepeat, Infinity);
        action.clampWhenFinished = false;
        action.enabled = true;
        action.play();
        action.setEffectiveWeight(0);
        this.actions.set(name, action);
        this.actionStarts.set(name, 0);
        this.actionWeights.set(name, 0);
        this.clipDurations.set(name, clip.duration);
        this.order.push(name);
      }
      this.sequenceBeats = this.order.reduce((sum, name) => sum + CLIPS[name].segment, 0) || 1;
    }
  }

  get clipNames(): string[] {
    return Array.from(this.actions.keys());
  }

  get currentClipName(): string {
    return this.currentClip || "procedural";
  }

  get currentClipTime(): number {
    return this.currentClip ? (this.actions.get(this.currentClip)?.time ?? 0) : 0;
  }

  private normalize(name: string): string {
    return name.replace(/[^a-zA-Z0-9]/g, "").toLowerCase();
  }

  setMood(mood: "title" | "play" | "win" | "lose") {
    if (this.mood === mood) return;
    this.mood = mood;
    this.currentClipIndex = -1;
  }

  hit(strength: number) {
    this.accent = Math.min(1.4, this.accent + strength);
  }

  private poseBone(name: string, pose: Pose, nextPose: Pose, alpha: number, amplitude: number) {
    const rig = this.bones.get(this.normalize(name));
    if (!rig) return;
    const a = pose[name];
    const b = nextPose[name];
    if (!a && !b) return;
    const aa = a ?? ZERO;
    const bb = b ?? ZERO;
    this.euler.set(
      (aa[0] + (bb[0] - aa[0]) * alpha) * amplitude,
      (aa[1] + (bb[1] - aa[1]) * alpha) * amplitude,
      (aa[2] + (bb[2] - aa[2]) * alpha) * amplitude,
    );
    this.offset.setFromEuler(this.euler);
    this.target.copy(rig.rest).multiply(this.offset);
    rig.bone.quaternion.slerp(this.target, 0.24);
  }

  private updateMixamo(dt: number, safeBeat: number) {
    if (!this.mixer || !this.order.length) return;
    const pick = (name: string) => Math.max(0, this.order.indexOf(name));
    let index = 0;
    let localBeat = 0;
    if (this.mood === "win") {
      index = pick(WIN_CLIP);
    } else if (this.mood === "play") {
      let cursor = ((safeBeat % this.sequenceBeats) + this.sequenceBeats) % this.sequenceBeats;
      for (let i = 0; i < this.order.length; i++) {
        const length = CLIPS[this.order[i]].segment;
        if (cursor < length) { index = i; localBeat = cursor; break; }
        cursor -= length;
      }
    } else {
      index = pick(TITLE_CLIP);
    }
    const name = this.order[index];
    if (index !== this.currentClipIndex) {
      this.currentClipIndex = index;
      this.currentClip = name;
      this.actionStarts.set(name, safeBeat - localBeat);
    }

    const blend = 1 - Math.exp(-dt * 6.5);
    const moodRate = this.mood === "lose" ? 0.35 : 1;
    for (let i = 0; i < this.order.length; i++) {
      const clipName = this.order[i];
      const action = this.actions.get(clipName)!;
      const active = i === index;
      const previousWeight = this.actionWeights.get(clipName) ?? 0;
      const weight = previousWeight + ((active ? 1 : 0) - previousWeight) * blend;
      this.actionWeights.set(clipName, weight);
      action.setEffectiveWeight(weight);
      if (weight > 0.0001 || active) {
        const start = this.actionStarts.get(clipName) ?? 0;
        const duration = this.clipDurations.get(clipName)!;
        const rate = duration / (CLIPS[clipName].loop * this.beatSeconds) * moodRate;
        const elapsed = Math.max(0, safeBeat - start) * this.beatSeconds * rate;
        action.time = elapsed % duration;
      }
    }
    this.mixer.update(0);
    this.root.updateMatrixWorld(true);
  }

  setTempo(bpm: number) {
    this.beatSeconds = 60 / Math.max(40, Math.min(240, bpm));
  }

  /**
   * Reactive layer. Lane 0 ← / 3 → point to that side of the SCREEN (she faces the
   * camera, so ← uses her right arm), 2 ↑ throws both arms up with a hop,
   * 1 ↓ pushes both hands down-forward with a dip.
   */
  gesture(lane: number, quality: number, holding = false) {
    const t = this.clock;
    const q = Math.max(0.5, Math.min(1.2, quality));
    if (lane === 0 || lane === 3) {
      // use whichever arm is on that side of the SCREEN right now (clips can turn her around)
      const dir = lane === 0 ? -1 : 1;
      const lx = this.bones.get(this.normalize("mixamorig:LeftArm"))?.bone.getWorldPosition(new THREE.Vector3()).x ?? 0;
      const rx = this.bones.get(this.normalize("mixamorig:RightArm"))?.bone.getWorldPosition(new THREE.Vector3()).x ?? 0;
      const useLeft = (lx - rx) * dir > 0;
      const arm = useLeft ? this.arms.Left : this.arms.Right;
      const other = useLeft ? this.arms.Right : this.arms.Left;
      if (other.kind === "point" && other.dir === dir) other.t0 = Math.min(other.t0, t - ATTACK - SUSTAIN);
      Object.assign(arm, { kind: "point", t0: t, strength: q, holding, dir });
      this.body.lean = lane === 0 ? -1 : 1;
      this.body.leanT0 = t;
      this.body.leanHold = holding;
    } else if (lane === 2) {
      for (const arm of [this.arms.Left, this.arms.Right]) Object.assign(arm, { kind: "up", t0: t, strength: q, holding });
      this.body.hopT0 = t;
      this.body.hopPower = q;
    } else {
      for (const arm of [this.arms.Left, this.arms.Right]) Object.assign(arm, { kind: "down", t0: t, strength: q, holding });
      this.body.dipT0 = t;
      this.body.dipHold = holding;
    }
    this.hit(0.4 * q);
  }

  /** A hold note ended (released or completed). */
  releaseLane(lane: number) {
    const t = this.clock;
    const let_go = (arm: ArmGesture) => { if (arm.holding) { arm.holding = false; arm.t0 = t - ATTACK - SUSTAIN; } };
    if (lane === 0 || lane === 3) {
      const dir = lane === 0 ? -1 : 1;
      for (const arm of [this.arms.Left, this.arms.Right]) if (arm.kind === "point" && arm.dir === dir) let_go(arm);
      if (this.body.leanHold) { this.body.leanHold = false; this.body.leanT0 = t - ATTACK - SUSTAIN; }
    }
    else { let_go(this.arms.Left); let_go(this.arms.Right); if (lane === 1 && this.body.dipHold) { this.body.dipHold = false; this.body.dipT0 = t - ATTACK - SUSTAIN; } }
  }

  stumble() {
    this.body.stumbleT0 = this.clock;
    for (const arm of [this.arms.Left, this.arms.Right]) arm.holding = false;
  }

  /** Combo milestone flourish: full spin with arms up. */
  special() {
    this.body.specialT0 = this.clock;
    for (const arm of [this.arms.Left, this.arms.Right]) Object.assign(arm, { kind: "up", t0: this.clock, strength: 1.1, holding: false });
  }

  private rotateBoneWorld(name: string, axis: THREE.Vector3, angle: number) {
    if (Math.abs(angle) < 1e-4) return;
    const rig = this.bones.get(this.normalize(name));
    const parent = rig?.bone.parent;
    if (!rig || !parent) return;
    const bone = rig.bone;
    const world = bone.getWorldQuaternion(new THREE.Quaternion());
    const delta = new THREE.Quaternion().setFromAxisAngle(axis, angle);
    const parentInv = parent.getWorldQuaternion(new THREE.Quaternion()).invert();
    bone.quaternion.copy(parentInv.multiply(delta.multiply(world)));
    bone.updateMatrixWorld(true);
  }

  private applyGestures() {
    const t = this.clock;
    this.root.updateMatrixWorld(true);
    // floor / upside-down moves keep their own arms
    const upright = this.armGuard.uprightness();
    if (upright <= 0.01) return;
    let torso = this.armGuard.torso();
    // spine: twist toward the lean side, bend forward on dips, shake on stumbles
    const leanEnv = envelope(t - this.body.leanT0, this.body.leanHold);
    const dipEnv = envelope(t - this.body.dipT0, this.body.dipHold);
    const stAge = t - this.body.stumbleT0;
    const stumble = stAge >= 0 && stAge < 0.7 ? Math.exp(-stAge * 5) : 0;
    const twist = -this.body.lean * leanEnv * 0.28;
    this.rotateBoneWorld("mixamorig:Spine1", torso.up, twist);
    this.rotateBoneWorld("mixamorig:Spine", torso.side, dipEnv * 0.3 - stumble * 0.18);
    if (stumble > 0) this.rotateBoneWorld("mixamorig:Neck", torso.up, Math.sin(stAge * 30) * 0.22 * stumble);
    this.model.updateMatrixWorld(true);
    torso = this.armGuard.torso();

    const { center, side, up, fwd, width: W } = torso;
    for (const sideName of ["Left", "Right"] as const) {
      const g = this.arms[sideName];
      if (g.kind === "none") continue;
      const env = envelope(t - g.t0, g.holding);
      if (env <= 0) { g.kind = "none"; continue; }
      const sign = sideName === "Left" ? 1 : -1;
      const wrist = center.clone();
      const pole = center.clone();
      if (g.kind === "point") {
        // screen-space: world X toward the lane's side, world Z toward the camera
        const shoulder = this.bones.get(this.normalize(`mixamorig:${sideName}Arm`))?.bone.getWorldPosition(new THREE.Vector3()) ?? center.clone();
        const dir = g.dir ?? sign;
        wrist.copy(shoulder).add(new THREE.Vector3(dir * 1.45 * W, 0.18 * W, 0.6 * W));
        pole.copy(shoulder).add(new THREE.Vector3(dir * 0.6 * W, -0.85 * W, 0.15 * W));
      } else if (g.kind === "up") {
        wrist.addScaledVector(side, sign * 0.62 * W).addScaledVector(up, 1.95 * W).addScaledVector(fwd, 0.5 * W);
        pole.addScaledVector(side, sign * 1.6 * W).addScaledVector(up, 0.9 * W).addScaledVector(fwd, 0.3 * W);
      } else {
        wrist.addScaledVector(side, sign * 1.25 * W).addScaledVector(up, -1.05 * W).addScaledVector(fwd, 1.0 * W);
        pole.addScaledVector(side, sign * 1.7 * W).addScaledVector(up, -0.3 * W).addScaledVector(fwd, -0.1 * W);
      }
      this.armGuard.reach(sideName, { wrist, pole, weight: env * Math.min(1, g.strength) * upright });
    }
  }

  update(dt: number, time: number, beat: number, rush: boolean) {
    this.clock += dt;
    const t = this.clock;
    this.accent = Math.max(0, this.accent - dt * 3.8);
    const safeBeat = Math.max(0, beat);
    const usingMixamo = this.mixer !== null && this.order.length > 0;

    // ── root motion (beat groove + reactive layer) — set first so IK sees the final pose
    const side = Math.sin(safeBeat * Math.PI * 0.5);
    const bounce = Math.abs(Math.sin(safeBeat * Math.PI));
    const motionScale = usingMixamo ? 0.36 : 1;
    const leanEnv = envelope(t - this.body.leanT0, this.body.leanHold);
    const hopAge = t - this.body.hopT0;
    const hop = hopAge >= 0 && hopAge < 0.36 ? Math.sin((hopAge / 0.36) * Math.PI) * 0.16 * this.body.hopPower : 0;
    const spAge = t - this.body.specialT0;
    const special = spAge >= 0 && spAge < 0.95 ? spAge / 0.95 : -1;
    const spin = special >= 0 ? (special * special * (3 - 2 * special)) * Math.PI * 2 : 0;
    const spHop = special >= 0 ? Math.sin(special * Math.PI) * 0.22 : 0;
    const stAge = t - this.body.stumbleT0;
    const stumble = stAge >= 0 && stAge < 0.7 ? Math.exp(-stAge * 5) : 0;

    this.root.position.x = side * (this.mood === "title" ? 0.055 : 0.11) * motionScale + this.body.lean * leanEnv * 0.17;
    this.root.position.y = bounce * (rush ? 0.075 : 0.04) * motionScale + hop + spHop;
    this.root.rotation.y = side * 0.075 * motionScale + this.accent * 0.04 + this.body.lean * leanEnv * 0.32 + spin;
    this.root.rotation.z = Math.sin(safeBeat * Math.PI) * 0.025 * motionScale - this.body.lean * leanEnv * 0.07 + Math.sin(stAge * 24) * 0.09 * stumble;
    if (this.mood === "lose") {
      this.root.rotation.x += (0.15 - this.root.rotation.x) * Math.min(1, dt * 4);
    } else {
      this.root.rotation.x = this.root.rotation.x * Math.max(0, 1 - dt * 6) + stumble * 0.05;
    }
    this.root.updateMatrixWorld(true);

    if (usingMixamo) this.updateMixamo(dt, safeBeat);
    const moveIndex = Math.floor(safeBeat / 8) % MOVES.length;
    const move = MOVES[this.mood === "win" ? 5 : moveIndex];
    const frame = Math.floor(safeBeat) % 4;
    const next = (frame + 1) % 4;
    const fraction = safeBeat - Math.floor(safeBeat);
    const alpha = fraction * fraction * (3 - 2 * fraction);
    const amplitude = (this.mood === "lose" ? 0.25 : 1) * (rush ? 1.22 : 1) * (1 + this.accent * 0.16);
    const pose = move[frame];
    const nextPose = move[next];

    if (!usingMixamo) {
      for (const name of ANIMATED_BONES) this.poseBone(name, pose, nextPose, alpha, amplitude);
      const fingerCurl = 0.12 + bounce * 0.14 + this.accent * 0.08;
      for (const sideName of ["Left", "Right"]) {
        for (const finger of ["Index", "Middle", "Ring", "Pinky"]) {
          const name = `mixamorig:${sideName}Hand${finger}1`;
          const rig = this.bones.get(this.normalize(name));
          if (!rig) continue;
          this.euler.set(sideName === "Left" ? fingerCurl : -fingerCurl, 0, 0);
          this.offset.setFromEuler(this.euler);
          this.target.copy(rig.rest).multiply(this.offset);
          rig.bone.quaternion.slerp(this.target, 0.18);
        }
      }
      this.root.updateMatrixWorld(true);
    }

    if (this.mood !== "lose") this.applyGestures();
    this.model.updateMatrixWorld(true);
    this.armGuard.apply();
  }

  dispose() {
    this.mixer?.stopAllAction();
    this.mixer = null;
    this.actions.clear();
    this.actionStarts.clear();
    this.actionWeights.clear();
    this.clipDurations.clear();
    const textures = new Set<THREE.Texture>();
    this.root.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      object.geometry.dispose();
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      for (const material of materials) {
        for (const value of Object.values(material)) {
          if (value instanceof THREE.Texture) textures.add(value);
        }
        material.dispose();
      }
    });
    for (const texture of textures) texture.dispose();
    this.root.clear();
    this.bones.clear();
  }
}
