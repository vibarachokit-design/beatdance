import * as THREE from "three";

/**
 * ArmGuard v2 — post-process that runs after the animation mixer every frame.
 *
 * 1. Protracts the clavicles a little so the shoulders sit forward.
 * 2. Keeps elbows and wrists in front of the chest plane (soft clamp, no pops).
 * 3. Pushes elbows, forearms and hands out of torso / pelvis volumes measured
 *    from the real skinned mesh, so the arms never sink into the body.
 * 4. Solves a two-bone IK per arm (bone lengths and skin weights untouched).
 *
 * The same solver is exposed (`reach`) so gameplay gestures can place hands
 * and still go through the collision pass.
 */

type Side = "Left" | "Right";

interface Volume {
  bone: THREE.Bone;
  center: THREE.Vector3; // bone-local
  radii: THREE.Vector3;  // bone-local
}

interface ArmChain {
  shoulder?: THREE.Bone;
  arm: THREE.Bone;
  fore: THREE.Bone;
  hand: THREE.Bone;
  tip?: THREE.Bone;
  sign: 1 | -1;
}

export interface ReachTarget {
  wrist: THREE.Vector3; // world
  pole?: THREE.Vector3; // world, where the elbow should point
  weight: number;
}

const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _q1 = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _m = new THREE.Matrix4();

export class ArmGuard {
  private bones = new Map<string, THREE.Bone>();
  private arms: ArmChain[] = [];
  private volumes: Volume[] = [];
  private hips?: THREE.Bone;
  private neck?: THREE.Bone;
  private limbRadius = 0;
  /** last measured penetration / behind values for diagnostics */
  readonly debug = { pushes: 0 };

  // torso frame (world), refreshed per apply()
  private center = new THREE.Vector3();
  private side = new THREE.Vector3();
  private up = new THREE.Vector3();
  private fwd = new THREE.Vector3();
  private width = 1;

  constructor(root: THREE.Object3D) {
    let mesh: THREE.SkinnedMesh | null = null;
    root.traverse((o) => {
      if ((o as THREE.Bone).isBone) this.bones.set(o.name.replace(/[^a-z0-9]/gi, "").toLowerCase().replace(/^mixamorig/, ""), o as THREE.Bone);
      if ((o as THREE.SkinnedMesh).isSkinnedMesh && !mesh) mesh = o as THREE.SkinnedMesh;
    });
    this.hips = this.get("Hips");
    this.neck = this.get("Neck");
    for (const [name, sign] of [["Left", 1], ["Right", -1]] as const) {
      const arm = this.get(name + "Arm"), fore = this.get(name + "ForeArm"), hand = this.get(name + "Hand");
      if (!arm || !fore || !hand) continue;
      this.arms.push({ shoulder: this.get(name + "Shoulder"), arm, fore, hand, tip: this.get(name + "HandMiddle1"), sign });
    }
    if (mesh) this.buildVolumes(mesh);
  }

  private get(n: string) { return this.bones.get(n.toLowerCase()); }
  private pos(b: THREE.Bone, out = new THREE.Vector3()) { return b.getWorldPosition(out); }

  /**
   * Fit an ellipsoid per spine bone from the trunk geometry in bind pose.
   * Skin weights on this mesh are very smooth, so vertices are assigned to
   * the spine bone nearest in height instead of by dominant weight.
   */
  private buildVolumes(mesh: THREE.SkinnedMesh) {
    const names = ["Hips", "Spine", "Spine1", "Spine2"];
    const spine = names.map((n) => this.get(n)).filter((b): b is THREE.Bone => !!b);
    const neck = this.neck;
    if (spine.length < 2 || !neck) return;
    const skeleton = mesh.skeleton;
    const root = mesh.parent ?? mesh;
    let top: THREE.Object3D = mesh;
    while (top.parent) top = top.parent;

    // snapshot pose, go to bind pose, measure, restore
    const saved = skeleton.bones.map((b) => [b.position.clone(), b.quaternion.clone(), b.scale.clone()] as const);
    skeleton.pose();
    top.updateMatrixWorld(true);
    skeleton.update();

    const trunk = new Set<number>();
    const trunkNames = ["Hips", "Spine", "Spine1", "Spine2", "Neck", "LeftShoulder", "RightShoulder", "LeftUpLeg", "RightUpLeg"];
    for (const n of trunkNames) { const b = this.get(n); const i = b ? skeleton.bones.indexOf(b) : -1; if (i >= 0) trunk.add(i); }
    const armIdx = new Set<number>();
    for (const n of ["LeftArm", "RightArm", "LeftForeArm", "RightForeArm", "LeftHand", "RightHand", "Head"]) { const b = this.get(n); const i = b ? skeleton.bones.indexOf(b) : -1; if (i >= 0) armIdx.add(i); }

    const heights = spine.map((b) => this.pos(b).y);
    const neckY = this.pos(neck).y;
    const hipsP = this.pos(spine[0]);
    const lArm = this.get("LeftArm"), rArm = this.get("RightArm");
    const halfW = lArm && rArm ? this.pos(lArm).distanceTo(this.pos(rArm)) * 0.5 : 0.15;
    const lowY = heights[0] - (neckY - heights[0]) * 0.42; // include pelvis / seat of the trousers
    const si = mesh.geometry.getAttribute("skinIndex");
    const sw = mesh.geometry.getAttribute("skinWeight");
    const pos = mesh.geometry.getAttribute("position");
    const buckets: number[][] = spine.map(() => []);
    const invs = spine.map((b) => b.matrixWorld.clone().invert());
    const v = new THREE.Vector3();
    for (let k = 0; k < pos.count; k++) {
      let best = -1, bw = 0, armW = 0;
      for (let j = 0; j < 4; j++) {
        const w = sw.getComponent(k, j), i = si.getComponent(k, j);
        if (w > bw) { bw = w; best = i; }
        if (armIdx.has(i)) armW += w;
      }
      if (!trunk.has(best) || armW > 0.25) continue;
      mesh.getVertexPosition(k, v);
      v.applyMatrix4(mesh.matrixWorld);
      if (v.y < lowY || v.y > neckY) continue;
      if (Math.abs(v.x - hipsP.x) > halfW * 1.25 && Math.abs(v.z - hipsP.z) > halfW * 1.25) continue;
      // nearest spine bone by height (each bone covers from its joint to the next one)
      let bi = 0;
      for (let s = spine.length - 1; s >= 0; s--) if (v.y >= heights[s] - (s === 0 ? 1e9 : 0)) { bi = s; break; }
      const local = v.clone().applyMatrix4(invs[bi]);
      buckets[bi].push(local.x, local.y, local.z);
    }

    skeleton.bones.forEach((b, i) => { b.position.copy(saved[i][0]); b.quaternion.copy(saved[i][1]); b.scale.copy(saved[i][2]); });
    top.updateMatrixWorld(true);
    void root;

    const pct = (vals: number[], p: number) => vals[Math.min(vals.length - 1, Math.max(0, Math.floor(p * vals.length)))];
    for (let s = 0; s < spine.length; s++) {
      const arr = buckets[s];
      const bone = spine[s];
      if (arr.length < 60) continue;
      const lo = new THREE.Vector3(), hi = new THREE.Vector3();
      for (let axis = 0; axis < 3; axis++) {
        const vals: number[] = [];
        for (let i = axis; i < arr.length; i += 3) vals.push(arr[i]);
        vals.sort((a, b) => a - b);
        lo.setComponent(axis, pct(vals, 0.02));
        hi.setComponent(axis, pct(vals, 0.98));
      }
      const center = lo.clone().add(hi).multiplyScalar(0.5);
      const radii = hi.clone().sub(lo).multiplyScalar(0.5 * 1.08);
      radii.y *= 1.25; // bone axis: overlap neighbouring bands so there are no gaps
      this.volumes.push({ bone, center, radii });
    }
  }

  private frame() {
    const l = this.arms.find((a) => a.sign === 1)?.arm, r = this.arms.find((a) => a.sign === -1)?.arm;
    if (!l || !r || !this.hips) return false;
    const lp = this.pos(l), rp = this.pos(r);
    this.center.copy(lp).add(rp).multiplyScalar(0.5);
    this.side.copy(lp).sub(rp);
    this.width = this.side.length();
    if (this.width < 1e-6) return false;
    this.side.normalize();
    this.up.copy(this.center).sub(this.pos(this.hips, _v1)).normalize();
    this.fwd.copy(this.side).cross(this.up).normalize();
    this.up.crossVectors(this.fwd, this.side).normalize();
    if (!this.limbRadius) {
      const a = this.arms[0];
      this.limbRadius = this.pos(a.fore).distanceTo(this.pos(a.hand, _v1)) * 0.17;
    }
    return true;
  }

  /** Rotate bone `b` so that `child` moves toward `target` (world), blended by `w`. */
  private aim(b: THREE.Bone, child: THREE.Object3D, target: THREE.Vector3, w: number) {
    if (w <= 0 || !b.parent) return;
    const p = this.pos(b);
    const from = child.getWorldPosition(new THREE.Vector3()).sub(p);
    const to = target.clone().sub(p);
    if (from.lengthSq() < 1e-12 || to.lengthSq() < 1e-12) return;
    const delta = _q1.setFromUnitVectors(from.normalize(), to.normalize());
    const world = b.getWorldQuaternion(_q2);
    const desired = delta.multiply(world);
    const parentInv = b.parent.getWorldQuaternion(new THREE.Quaternion()).invert();
    const local = parentInv.multiply(desired);
    b.quaternion.slerp(local, Math.min(1, w));
    b.updateWorldMatrix(false, true);
  }

  /**
   * Push a world point out of the torso volumes (inflated by `margin`).
   * Each volume is an elliptical cylinder along the bone's Y axis, so points are
   * only ever pushed sideways / forward, never up toward the head.
   */
  private pushOut(p: THREE.Vector3, margin: number): boolean {
    let moved = false;
    for (const vol of this.volumes) {
      const mw = vol.bone.matrixWorld;
      const scale = _v1.setFromMatrixColumn(mw, 0).length() || 1;
      const ml = margin / scale;
      _m.copy(mw).invert();
      const local = _v2.copy(p).applyMatrix4(_m).sub(vol.center);
      if (Math.abs(local.y) > vol.radii.y) continue;
      const rx = vol.radii.x + ml, rz = vol.radii.z + ml;
      const qx = local.x / rx, qz = local.z / rz;
      const len = Math.hypot(qx, qz);
      if (len >= 1) continue;
      // degenerate centre hit: push toward the front of the body
      const nx = len < 1e-6 ? 0 : qx / len, nz = len < 1e-6 ? 1 : qz / len;
      local.x = nx * rx; local.z = nz * rz;
      p.copy(local.add(vol.center).applyMatrix4(mw));
      moved = true;
    }
    return moved;
  }

  private softMin(value: number, min: number, give = 0.12) {
    return value >= min ? value : min - (min - value) * give;
  }

  /** Two-bone IK: put the wrist at `wrist`, with elbow bending toward `pole`. */
  private solve(chain: ArmChain, wrist: THREE.Vector3, pole: THREE.Vector3, w: number) {
    const a = this.pos(chain.arm), e = this.pos(chain.fore), h = this.pos(chain.hand);
    const l1 = a.distanceTo(e), l2 = e.distanceTo(h);
    if (Math.min(l1, l2) < 1e-6) return;
    const dir = wrist.clone().sub(a);
    const dist = THREE.MathUtils.clamp(dir.length(), Math.abs(l1 - l2) + 1e-4, l1 + l2 - 1e-4);
    dir.normalize();
    const along = (l1 * l1 - l2 * l2 + dist * dist) / (2 * dist);
    const bend = pole.clone().sub(a);
    bend.addScaledVector(dir, -bend.dot(dir));
    if (bend.lengthSq() < 1e-10) bend.copy(this.fwd).addScaledVector(dir, -this.fwd.dot(dir));
    if (bend.lengthSq() < 1e-10) return;
    bend.normalize();
    const elbowT = a.clone().addScaledVector(dir, along).addScaledVector(bend, Math.sqrt(Math.max(0, l1 * l1 - along * along)));
    const wristT = a.clone().addScaledVector(dir, dist);
    const handWorld = chain.hand.getWorldQuaternion(new THREE.Quaternion());
    this.aim(chain.arm, chain.fore, elbowT, w);
    this.aim(chain.fore, chain.hand, wristT, w);
    if (chain.hand.parent) {
      const local = chain.hand.parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(handWorld);
      chain.hand.quaternion.slerp(local, w * 0.6);
      chain.hand.updateWorldMatrix(false, true);
    }
  }

  /** Torso frame accessors for gesture authoring. */
  torso() {
    this.frame();
    return { center: this.center.clone(), side: this.side.clone(), up: this.up.clone(), fwd: this.fwd.clone(), width: this.width };
  }

  /** Move a hand toward a world target (used by gestures). Run apply() afterwards. */
  reach(side: Side, target: ReachTarget) {
    const chain = this.arms.find((a) => a.sign === (side === "Left" ? 1 : -1));
    if (!chain || target.weight <= 0 || !this.frame()) return;
    const h = this.pos(chain.hand);
    const wrist = h.lerp(target.wrist, Math.min(1, target.weight));
    const pole = target.pole ?? this.pos(chain.fore);
    this.solve(chain, wrist, pole, 1);
  }

  /** 1 when standing, 0 when upside-down / on the floor (break moves keep their own arms). */
  uprightness() {
    if (!this.frame()) return 0;
    return THREE.MathUtils.smoothstep(this.up.y, 0.55, 0.8);
  }

  apply(strength = 1) {
    if (strength <= 0 || !this.frame()) return;
    strength *= THREE.MathUtils.smoothstep(this.up.y, 0.55, 0.8);
    if (strength <= 0.001) return;
    this.debug.pushes = 0;
    const W = this.width;
    for (const chain of this.arms) {
      const sign = chain.sign;
      // 1) shoulder protraction: bring the arm root slightly forward and down
      if (chain.shoulder) {
        const a = this.pos(chain.arm);
        const rel = a.clone().sub(this.center);
        const z = rel.dot(this.fwd);
        const wantZ = Math.max(z, W * 0.07);
        const target = a.clone().addScaledVector(this.fwd, wantZ - z).addScaledVector(this.up, -W * 0.015);
        this.aim(chain.shoulder, chain.arm, target, strength * 0.9);
      }
      const a = this.pos(chain.arm), e = this.pos(chain.fore), h = this.pos(chain.hand);
      const l1 = a.distanceTo(e);

      // 2) elbow in front of the shoulder joint (soft)
      const er = e.clone().sub(a);
      const ez = er.dot(this.fwd);
      const ezT = this.softMin(ez, l1 * 0.12);
      const elbow = a.clone().add(er.addScaledVector(this.fwd, ezT - ez).setLength(l1));
      // elbows never cross the midline either (crossed forearms intersect each other)
      {
        const ex = elbow.clone().sub(this.center).dot(this.side) * sign;
        const exT = this.softMin(ex, W * 0.42, 0.08);
        if (exT !== ex) elbow.copy(a.clone().add(elbow.clone().sub(a).addScaledVector(this.side, (exT - ex) * sign).setLength(l1)));
      }

      // 3) wrist in front of the chest plane (soft); more when the hand is near the body midline
      const hr = h.clone().sub(this.center);
      const hz = hr.dot(this.fwd);
      const hx = hr.dot(this.side) * sign;
      const nearMid = 1 - THREE.MathUtils.smoothstep(hx, W * 0.55, W * 1.05);
      const hzT = this.softMin(hz, W * (0.22 + 0.25 * nearMid));
      const wrist = h.clone().addScaledVector(this.fwd, hzT - hz);

      // 3b) each hand stays on its own side of the body: never crossed past the
      // midline, and well apart when low (no hands clasped in front of the pelvis)
      const hy = wrist.clone().sub(this.center).dot(this.up) / W;
      const low = 1 - THREE.MathUtils.smoothstep(hy, -0.85, -0.2);
      const minSide = W * (0.4 + 0.42 * low);
      const sx = wrist.clone().sub(this.center).dot(this.side) * sign;
      const sxT = this.softMin(sx, minSide, 0.08);
      wrist.addScaledVector(this.side, (sxT - sx) * sign);

      // 4) keep everything out of the torso / pelvis volumes
      const r = this.limbRadius;
      let pushed = false;
      for (let it = 0; it < 3; it++) {
        let any = false;
        if (this.pushOut(wrist, r * 1.3)) any = true;
        if (this.pushOut(elbow, r * 1.1)) any = true;
        const mid = elbow.clone().lerp(wrist, 0.5);
        const before = mid.clone();
        if (this.pushOut(mid, r)) { const d = mid.sub(before); wrist.add(d); elbow.add(d); any = true; }
        if (!any) break;
        pushed = true;
      }
      if (pushed) this.debug.pushes++;

      const changed = wrist.distanceToSquared(h) > 1e-10 || elbow.distanceToSquared(e) > 1e-10;
      if (changed) this.solve(chain, wrist, elbow, strength);

      // 4b) the IK can only bend the elbow on a circle; if the real elbow or the
      // upper arm still touches the ribs, abduct the arm and re-aim the forearm.
      for (let it = 0; it < 2; it++) {
        const ap = this.pos(chain.arm), ep = this.pos(chain.fore);
        const e2 = ep.clone();
        const midU = ap.clone().lerp(ep, 0.78);
        const m0 = midU.clone();
        let hit = this.pushOut(e2, r * 0.9);
        if (this.pushOut(midU, r * 0.6)) { e2.add(midU.sub(m0).multiplyScalar(1.2)); hit = true; }
        if (!hit) break;
        this.aim(chain.arm, chain.fore, e2, strength);
        this.aim(chain.fore, chain.hand, wrist, strength);
      }

      // 5) final pass on the hand tip (fingers): out of the body, and never folded
      // across the midline (fists / fingers of both hands must not overlap)
      if (chain.tip) {
        const tip = this.pos(chain.tip);
        const t2 = tip.clone();
        let move = this.pushOut(t2, r * 0.8);
        const tx = t2.clone().sub(this.center).dot(this.side) * sign;
        const minTip = W * 0.3;
        if (tx < minTip) { t2.addScaledVector(this.side, (minTip - tx) * sign); move = true; }
        if (move) this.aim(chain.hand, chain.tip, t2, strength);
      }
    }
  }
}
