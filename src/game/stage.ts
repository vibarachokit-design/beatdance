import * as THREE from "three";
import { COLORS, GAMEPLAY } from "./config";

function seeded(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Particle {
  alive: boolean;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  life: number;
}

export class NeonStage {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(42, 1, 0.05, 90);
  readonly avatarRoot = new THREE.Group();
  private disposables: Array<{ dispose: () => void }> = [];
  private wallMaterial: THREE.ShaderMaterial;
  private rings: THREE.Mesh[] = [];
  private bars: THREE.InstancedMesh;
  private barDummy = new THREE.Object3D();
  private particles: Particle[] = [];
  private particleCursor = 0;
  private particlePoints: THREE.Points;
  private particlePositions: Float32Array;
  private particleColors: Float32Array;
  private random = seeded(7719);
  private avatarTargetX = 1.25;
  private titleMode = true;
  private compact = false;
  private cameraX = 0.4;
  private hitPulse = 0;
  private cameraTarget = new THREE.Vector3();
  private kick = 0;
  private rushBlend = 0;
  private baseFov = 42;
  private swoop = 0;

  constructor(private renderer: THREE.WebGLRenderer) {
    this.scene.background = new THREE.Color(COLORS.background);
    this.scene.fog = new THREE.Fog(COLORS.fog, 11, 32);
    this.camera.position.set(0.4, 3.0, 6.7);
    this.scene.add(this.avatarRoot);

    const hemisphere = new THREE.HemisphereLight(0x8fdfff, 0x180524, 1.45);
    this.scene.add(hemisphere);
    const key = new THREE.DirectionalLight(0xffffff, 3.2);
    key.position.set(3.5, 7, 5);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.left = -4;
    key.shadow.camera.right = 4;
    key.shadow.camera.top = 5;
    key.shadow.camera.bottom = -2;
    key.shadow.bias = -0.00025;
    this.scene.add(key);
    const cyanLight = new THREE.PointLight(COLORS.cyan, 32, 9, 2);
    cyanLight.position.set(-3.2, 2.4, 2.2);
    this.scene.add(cyanLight);
    const pinkLight = new THREE.PointLight(COLORS.magenta, 28, 9, 2);
    pinkLight.position.set(3.4, 2.8, 0.5);
    this.scene.add(pinkLight);

    this.buildFloor();
    this.buildBackdrop();
    this.buildCity();
    this.bars = this.buildEqualizer();
    this.wallMaterial = this.buildLedWall();
    const particleSystem = this.buildParticles();
    this.particlePoints = particleSystem.points;
    this.particlePositions = particleSystem.positions;
    this.particleColors = particleSystem.colors;
  }

  private track<T extends { dispose: () => void }>(resource: T): T {
    this.disposables.push(resource);
    return resource;
  }

  private buildFloor() {
    const groundGeo = this.track(new THREE.PlaneGeometry(80, 80));
    const groundMat = this.track(new THREE.MeshStandardMaterial({ color: 0x070410, roughness: 0.72, metalness: 0.25 }));
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.045;
    ground.receiveShadow = true;
    this.scene.add(ground);

    const grid = new THREE.GridHelper(70, 70, COLORS.violet, 0x191038);
    grid.position.y = -0.035;
    const gridMaterial = grid.material as THREE.Material;
    gridMaterial.transparent = true;
    gridMaterial.opacity = 0.28;
    this.track(gridMaterial);
    this.scene.add(grid);

    const platformGeo = this.track(new THREE.CylinderGeometry(2.32, 2.48, 0.16, 64));
    const platformMat = this.track(new THREE.MeshStandardMaterial({ color: 0x100c22, roughness: 0.25, metalness: 0.82 }));
    const platform = new THREE.Mesh(platformGeo, platformMat);
    platform.position.y = 0.04;
    platform.receiveShadow = true;
    this.scene.add(platform);
    this.avatarRoot.position.y = 0.125;

    for (let i = 0; i < 3; i++) {
      const geo = this.track(new THREE.TorusGeometry(1.88 + i * 0.22, 0.018 + i * 0.005, 8, 96));
      const mat = this.track(new THREE.MeshStandardMaterial({
        color: i % 2 ? COLORS.magenta : COLORS.cyan,
        emissive: i % 2 ? COLORS.magenta : COLORS.cyan,
        emissiveIntensity: 2.5,
        roughness: 0.3,
      }));
      const ring = new THREE.Mesh(geo, mat);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.135 + i * 0.003;
      this.rings.push(ring);
      this.scene.add(ring);
    }

    const shadowCanvas = document.createElement("canvas");
    shadowCanvas.width = shadowCanvas.height = 128;
    const ctx = shadowCanvas.getContext("2d")!;
    const gradient = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
    gradient.addColorStop(0, "rgba(0,0,0,.72)");
    gradient.addColorStop(0.55, "rgba(0,0,0,.35)");
    gradient.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 128, 128);
    const texture = this.track(new THREE.CanvasTexture(shadowCanvas));
    const shadowMat = this.track(new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false }));
    const shadowGeo = this.track(new THREE.PlaneGeometry(1.7, 1.25));
    const shadow = new THREE.Mesh(shadowGeo, shadowMat);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.132;
    this.avatarRoot.add(shadow);
  }

  private buildBackdrop() {
    for (let i = 0; i < 3; i++) {
      const geo = this.track(new THREE.TorusGeometry(2.0 + i * 0.28, 0.025, 8, 96, Math.PI));
      const mat = this.track(new THREE.MeshBasicMaterial({ color: i % 2 ? COLORS.cyan : COLORS.magenta, transparent: true, opacity: 0.58 }));
      const arch = new THREE.Mesh(geo, mat);
      arch.position.set(0, 0.35, -2.4 - i * 0.08);
      arch.rotation.z = 0;
      this.scene.add(arch);
    }
    const trussMat = this.track(new THREE.MeshStandardMaterial({ color: 0x211839, metalness: 0.85, roughness: 0.35 }));
    const trussGeo = this.track(new THREE.CylinderGeometry(0.055, 0.055, 5.2, 8));
    for (const side of [-1, 1]) {
      const truss = new THREE.Mesh(trussGeo, trussMat);
      truss.position.set(side * 3.1, 2.55, -2.1);
      this.scene.add(truss);
    }
  }

  private buildLedWall(): THREE.ShaderMaterial {
    const material = this.track(new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uRush: { value: 0 } },
      vertexShader: `varying vec2 vUv; void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `
        varying vec2 vUv; uniform float uTime; uniform float uRush;
        void main(){
          vec2 p=vUv-.5; float r=length(p);
          float grid=step(.965,fract(vUv.x*32.))+step(.965,fract(vUv.y*16.));
          float wave=.5+.5*sin(vUv.y*38.-uTime*3.+sin(vUv.x*9.));
          float halo=smoothstep(.48,.04,r)*(.12+.12*wave);
          vec3 cyan=vec3(.05,.75,1.); vec3 pink=vec3(1.,.03,.65);
          vec3 col=mix(cyan,pink,vUv.x+.18*sin(uTime*.4));
          float alpha=halo+grid*.035+uRush*halo*.65;
          gl_FragColor=vec4(col*alpha,alpha*.72);
        }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }));
    const geo = this.track(new THREE.PlaneGeometry(13, 6));
    const wall = new THREE.Mesh(geo, material);
    wall.position.set(0, 2.7, -4.1);
    this.scene.add(wall);
    return material;
  }

  private buildCity() {
    const random = seeded(9411);
    const count = 42;
    const geo = this.track(new THREE.BoxGeometry(1, 1, 1));
    const mat = this.track(new THREE.MeshStandardMaterial({ color: 0x100926, emissive: 0x130b32, emissiveIntensity: 0.65, roughness: 0.8 }));
    const buildings = new THREE.InstancedMesh(geo, mat, count);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < count; i++) {
      const side = i % 2 ? 1 : -1;
      const width = 0.7 + random() * 1.25;
      const height = 2.2 + random() * 6.8;
      dummy.position.set(side * (4.8 + random() * 9), height / 2 - 0.05, -5 - random() * 15);
      dummy.scale.set(width, height, 0.8 + random() * 1.6);
      dummy.rotation.y = (random() - 0.5) * 0.18;
      dummy.updateMatrix();
      buildings.setMatrixAt(i, dummy.matrix);
    }
    this.scene.add(buildings);

    const starCount = 220;
    const positions = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      positions[i * 3] = (random() - 0.5) * 38;
      positions[i * 3 + 1] = 3 + random() * 13;
      positions[i * 3 + 2] = -8 - random() * 18;
    }
    const starGeo = this.track(new THREE.BufferGeometry());
    starGeo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const starMat = this.track(new THREE.PointsMaterial({ color: 0x9a8cff, size: 0.045, transparent: true, opacity: 0.72 }));
    this.scene.add(new THREE.Points(starGeo, starMat));
  }

  private buildEqualizer(): THREE.InstancedMesh {
    const count = 24;
    const geo = this.track(new THREE.BoxGeometry(0.18, 1, 0.18));
    const mat = this.track(new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.78,
      toneMapped: false,
    }));
    const mesh = new THREE.InstancedMesh(geo, mat, count);
    for (let i = 0; i < count; i++) {
      mesh.setColorAt(i, new THREE.Color(i % 2 ? COLORS.cyan : COLORS.magenta));
    }
    this.scene.add(mesh);
    return mesh;
  }

  private buildParticles() {
    const positions = new Float32Array(GAMEPLAY.PARTICLES * 3);
    const colors = new Float32Array(GAMEPLAY.PARTICLES * 3);
    for (let i = 0; i < GAMEPLAY.PARTICLES; i++) {
      positions[i * 3 + 1] = -100;
      this.particles.push({ alive: false, x: 0, y: -100, z: 0, vx: 0, vy: 0, vz: 0, life: 0 });
    }
    const geo = this.track(new THREE.BufferGeometry());
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    const mat = this.track(new THREE.PointsMaterial({ size: 0.09, vertexColors: true, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending }));
    const points = new THREE.Points(geo, mat);
    points.frustumCulled = false;
    this.scene.add(points);
    return { points, positions, colors };
  }

  setMode(title: boolean) {
    this.titleMode = title;
    this.avatarTargetX = title
      ? (this.compact ? 0.55 : 1.25)
      : (this.compact ? -0.55 : -1.15);
  }

  pulse(strength = 1) {
    this.hitPulse = Math.min(1.5, this.hitPulse + strength);
  }

  /** Camera punch-in (hits, milestones). */
  cameraKick(strength = 1) {
    this.kick = Math.min(1.6, this.kick + strength);
  }

  /** Big celebration: particles from every lane, camera swoop and ring flash. */
  celebrate() {
    for (let lane = 0; lane < 4; lane++) this.burst(lane, true);
    this.pulse(1.5);
    this.cameraKick(1.2);
    this.swoop = 1;
  }

  burst(lane: number, strong: boolean) {
    const palette = [new THREE.Color(COLORS.cyan), new THREE.Color(COLORS.magenta), new THREE.Color(COLORS.lime), new THREE.Color(COLORS.violet)];
    const color = palette[lane];
    const amount = strong ? 18 : 10;
    for (let n = 0; n < amount; n++) {
      const index = this.particleCursor++ % GAMEPLAY.PARTICLES;
      const p = this.particles[index];
      const angle = this.random() * Math.PI * 2;
      const speed = 0.65 + this.random() * 1.6;
      p.alive = true;
      p.x = this.avatarRoot.position.x + (this.random() - 0.5) * 0.5;
      p.y = 1.2 + this.random() * 1.4;
      p.z = 0.25 + (this.random() - 0.5) * 0.5;
      p.vx = Math.cos(angle) * speed;
      p.vy = 0.8 + this.random() * 1.8;
      p.vz = Math.sin(angle) * speed;
      p.life = 0.65 + this.random() * 0.5;
      this.particleColors[index * 3] = color.r;
      this.particleColors[index * 3 + 1] = color.g;
      this.particleColors[index * 3 + 2] = color.b;
    }
  }

  update(dt: number, time: number, beat: number, rush: boolean) {
    const beatPulse = Math.pow(1 - (beat % 1), 3);
    this.hitPulse = Math.max(0, this.hitPulse - dt * 3.5);
    this.avatarRoot.position.x += (this.avatarTargetX - this.avatarRoot.position.x) * Math.min(1, dt * 4.5);
    this.cameraX += ((this.avatarTargetX * 0.28) - this.cameraX) * Math.min(1, dt * 3.5);
    this.kick = Math.max(0, this.kick - dt * 2.6);
    this.swoop = Math.max(0, this.swoop - dt * 0.9);
    this.rushBlend += ((rush ? 1 : 0) - this.rushBlend) * Math.min(1, dt * 2.2);
    const r = this.rushBlend;
    // rush: slow orbit + dolly-in; swoop: one sideways arc after a milestone
    const orbit = Math.sin(time * 0.75) * 0.95 * r + Math.sin(this.swoop * Math.PI) * 1.1;
    this.camera.position.set(
      this.cameraX + orbit,
      3.0 + beatPulse * 0.018 - r * 0.35 + this.kick * 0.06,
      6.7 - this.hitPulse * 0.055 - r * 0.9 - this.kick * 0.32,
    );
    this.cameraTarget.set(this.avatarRoot.position.x * (0.32 + r * 0.35), 1.55 + r * 0.1, 0);
    this.camera.lookAt(this.cameraTarget);
    const fov = this.baseFov + r * 4 + this.kick * 1.5;
    if (Math.abs(this.camera.fov - fov) > 0.01) { this.camera.fov = fov; this.camera.updateProjectionMatrix(); }
    this.wallMaterial.uniforms.uTime.value = time;
    this.wallMaterial.uniforms.uRush.value += ((rush ? 1 : 0) - this.wallMaterial.uniforms.uRush.value) * Math.min(1, dt * 5);
    for (let i = 0; i < this.rings.length; i++) {
      const material = this.rings[i].material as THREE.MeshStandardMaterial;
      material.emissiveIntensity = 1.8 + beatPulse * 2.4 + this.hitPulse * 2.2;
      this.rings[i].rotation.z = time * (i % 2 ? -0.08 : 0.06);
    }
    for (let i = 0; i < 24; i++) {
      const side = i < 12 ? -1 : 1;
      const lane = i % 12;
      const height = 0.16 + (0.5 + 0.5 * Math.sin(time * 4.2 + i * 1.73)) * (0.42 + beatPulse * 0.3) * (rush ? 1.18 : 1);
      this.barDummy.position.set(side * (3.25 + lane * 0.24), height / 2, -2.35 - (lane % 3) * 0.16);
      this.barDummy.scale.set(1, height, 1);
      this.barDummy.updateMatrix();
      this.bars.setMatrixAt(i, this.barDummy.matrix);
    }
    this.bars.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (!p.alive) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.alive = false;
        p.y = -100;
      } else {
        p.vy -= dt * 2.4;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
      }
      this.particlePositions[i * 3] = p.x;
      this.particlePositions[i * 3 + 1] = p.y;
      this.particlePositions[i * 3 + 2] = p.z;
    }
    (this.particlePoints.geometry.getAttribute("position") as THREE.BufferAttribute).needsUpdate = true;
    (this.particlePoints.geometry.getAttribute("color") as THREE.BufferAttribute).needsUpdate = true;
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }

  resize(width: number, height: number) {
    this.compact = width < 700;
    this.setMode(this.titleMode);
    this.camera.aspect = width / height;
    this.camera.fov = this.compact ? 50 : 42;
    this.baseFov = this.camera.fov;
    this.camera.updateProjectionMatrix();
  }

  dispose() {
    for (const resource of this.disposables) resource.dispose();
    this.scene.clear();
  }
}
