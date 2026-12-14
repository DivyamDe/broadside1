import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  ArenaId,
  GameFxEvent,
  getArenaById,
  MAELSTROM_X,
  MAELSTROM_Y,
  PowerupKind,
  RoomSnapshot,
  SHIP_PALETTE,
} from './src__shared__gameTypes.ts';
import { navalAudio } from './src__game__soundEffects.ts';
import {
  createBuoyModel,
  createCrateMesh,
  createIslandGroup,
  createSeaStackModel,
  createSeagullModel,
  createShipModel,
  createShipwreckModel,
  SeagullHandles,
  ShipModelHandles,
  WORLD_SCALE,
} from './src__game__threeModels.ts';
import { createProceduralTextureBundle, TextureBundle } from './src__game__threeTextures.ts';

interface InterpShipState {
  x: number;
  z: number;
  hullAngle: number;
  aimAngle: number;
  recoil: number;
  muzzleFlash: number;
  hitFlash: number;
  tiltRoll: number;
  handles: ShipModelHandles;
  labelEl: HTMLDivElement;
  nameEl: HTMLSpanElement;
  voiceBadgeEl: HTMLSpanElement;
  lastVoiceState: string;
  hpFillEl: HTMLDivElement;
}

interface PoolParticle {
  active: boolean;
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  startScale: number;
  endScale: number;
  kind: 'smoke' | 'spark' | 'ring';
}

interface DemoBot {
  x: number;
  z: number;
  angle: number;
  orbitRadius: number;
  orbitSpeed: number;
  orbitPhase: number;
  fireTimer: number;
  muzzleFlash: number;
  handles: ShipModelHandles;
}

interface DemoShot {
  x: number;
  z: number;
  vx: number;
  vz: number;
  ttl: number;
  group: THREE.Group;
  ball: THREE.Mesh;
}

// Module-level reusable math objects (zero GC in loop)
const _vec3A = new THREE.Vector3();
const _vec3B = new THREE.Vector3();
const _ndc = new THREE.Vector2();
const _raycaster = new THREE.Raycaster();
const _waterPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.8);
const _hitPoint = new THREE.Vector3();

const ARENA_3D_W = ARENA_WIDTH * WORLD_SCALE;
const ARENA_3D_H = ARENA_HEIGHT * WORLD_SCALE;
const CENTER_3D_X = MAELSTROM_X * WORLD_SCALE;
const CENTER_3D_Z = MAELSTROM_Y * WORLD_SCALE;

export class BroadsideThreeEngine {
  private mountEl: HTMLElement;
  private labelsEl: HTMLElement;
  private onContextLostCb?: (lost: boolean) => void;

  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private textures: TextureBundle;
  private isSoftwareGl: boolean;

  private oceanMat!: THREE.MeshStandardMaterial;
  private oceanUniformTime = { value: 0 };
  private skyDome!: THREE.Mesh;
  private skyMat!: THREE.MeshBasicMaterial;
  private hemiLight!: THREE.HemisphereLight;
  private sunLight!: THREE.DirectionalLight;
  private maelstromRings: THREE.Mesh[] = [];
  private stormWall!: THREE.Mesh;
  private stormFloorRing!: THREE.Mesh;
  private aimReticleRing!: THREE.Mesh;

  private currentArenaId: ArenaId | null = null;
  private previewArenaId: ArenaId = 'archipelago';
  private arenaGroup = new THREE.Group();
  private arenaDisposables: Array<() => void> = [];
  private worldDisposables: Array<() => void> = [];
  private lighthouseBeacons: THREE.Group[] = [];
  private buoys: Array<{ group: THREE.Group; phase: number; dispose: () => void }> = [];
  private seagulls: SeagullHandles[] = [];
  private wakeSpawnTimer = 0;
  private bulletTrailTimer = 0;
  private shouldSpawnBulletTrail = false;
  private ships = new Map<string, InterpShipState>();
  private projectiles = new Map<number, { group: THREE.Group; ball: THREE.Mesh; heavy: boolean }>();
  private crates = new Map<number, { group: THREE.Group; kind: PowerupKind; dispose: () => void }>();
  private particles: PoolParticle[] = [];

  private demoBots: DemoBot[] = [];
  private demoShots: DemoShot[] = [];

  private sharedBallGeo: THREE.SphereGeometry;
  private sharedTrailGeo: THREE.ConeGeometry;
  private sharedRingGeo: THREE.RingGeometry;
  private sharedBoxGeo: THREE.BoxGeometry;
  private sharedBallMatNormal: THREE.MeshStandardMaterial;
  private sharedBallMatHeavy: THREE.MeshStandardMaterial;
  private sharedTrailMatNormal: THREE.MeshBasicMaterial;
  private sharedTrailMatHeavy: THREE.MeshBasicMaterial;

  private frameId = 0;
  private destroyed = false;
  private lastTime = performance.now();
  private elapsed = 0;

  private playerId: string | null = null;
  private snapshot: RoomSnapshot | null = null;

  private camTargetX = CENTER_3D_X;
  private camTargetZ = CENTER_3D_Z;
  private userZoomScale = 1.0;
  private shakeTime = 0;
  private shakeIntensity = 0;
  private hitstopTimer = 0;

  private mouseScreenX = 0;
  private mouseScreenY = 0;
  private hasMouseMoved = false;
  private onFxCb?: (playerId: string | null, events: GameFxEvent[]) => void;

  constructor(
    mountEl: HTMLElement,
    labelsEl: HTMLElement,
    onContextLost?: (lost: boolean) => void,
    onFx?: (playerId: string | null, events: GameFxEvent[]) => void
  ) {
    this.mountEl = mountEl;
    this.labelsEl = labelsEl;
    this.onContextLostCb = onContextLost;
    this.onFxCb = onFx;

    // Detect software WebGL per Three.js skill
    this.isSoftwareGl = (() => {
      const probe = document.createElement('canvas').getContext('webgl2');
      if (!probe) return true;
      const ext = probe.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
      const gpu = String(probe.getParameter(param));
      probe.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2)
    );
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setSize(mountEl.clientWidth || window.innerWidth, mountEl.clientHeight || window.innerHeight);

    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    mountEl.appendChild(this.renderer.domElement);

    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.handleContextRestored);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#3A7CA5');
    this.scene.fog = new THREE.FogExp2('#4B8EB5', 0.0018);

    const aspect = (mountEl.clientWidth || window.innerWidth) / Math.max(1, mountEl.clientHeight || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(47, aspect, 0.5, 960);
    this.camera.position.set(CENTER_3D_X, 37, CENTER_3D_Z + 31);
    this.camera.lookAt(CENTER_3D_X, 0, CENTER_3D_Z);

    // Studio environment reflections for brass, iron, and sunlit sea
    const pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    const envTex = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = envTex;
    pmremGenerator.dispose();

    this.textures = createProceduralTextureBundle(this.renderer);

    this.sharedBallGeo = new THREE.SphereGeometry(0.45, 14, 12);
    this.sharedTrailGeo = new THREE.ConeGeometry(0.32, 1.9, 10, 1, true);
    this.sharedTrailGeo.rotateZ(Math.PI / 2);
    this.sharedTrailGeo.translate(-0.95, 0, 0);
    this.sharedRingGeo = new THREE.RingGeometry(0.65, 1.0, 20);
    this.sharedRingGeo.rotateX(-Math.PI / 2);
    this.sharedBoxGeo = new THREE.BoxGeometry(0.35, 0.18, 0.18);

    this.sharedBallMatNormal = new THREE.MeshStandardMaterial({
      map: this.textures.ironAlbedo,
      normalMap: this.textures.ironNormal,
      normalScale: new THREE.Vector2(1.4, 1.4),
      roughnessMap: this.textures.ironRoughness,
      color: new THREE.Color('#475569'),
      emissive: new THREE.Color('#D97706'),
      emissiveIntensity: 0.35,
      metalness: 0.88,
      roughness: 0.32,
    });
    this.sharedBallMatHeavy = new THREE.MeshStandardMaterial({
      map: this.textures.ironAlbedo,
      normalMap: this.textures.ironNormal,
      normalScale: new THREE.Vector2(1.4, 1.4),
      roughnessMap: this.textures.ironRoughness,
      color: new THREE.Color('#EA580C'),
      emissive: new THREE.Color('#FB923C'),
      emissiveIntensity: 1.35,
      metalness: 0.65,
      roughness: 0.25,
    });
    this.sharedTrailMatNormal = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#FCD34D'),
      transparent: true,
      opacity: 0.52,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.sharedTrailMatHeavy = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#FB923C'),
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    this.setupLighting();
    this.setupOceanAndWorld();
    this.setupParticlePool();
    this.initDemoFleet();

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }
  }

  private handleContextLost = (e: Event) => {
    e.preventDefault();
    this.onContextLostCb?.(true);
  };

  private handleContextRestored = () => {
    this.onContextLostCb?.(false);
  };

  private setupLighting(): void {
    // Cool marine sky / deep ocean bounce fill
    this.hemiLight = new THREE.HemisphereLight('#A5D8FF', '#0A314A', 1.1);
    this.hemiLight.position.set(0, 60, 0);
    this.scene.add(this.hemiLight);

    // Warm golden key sun light
    this.sunLight = new THREE.DirectionalLight('#FFF0D4', 2.25);
    this.sunLight.position.set(CENTER_3D_X + 35, 58, CENTER_3D_Z + 28);
    this.sunLight.castShadow = !this.isSoftwareGl;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    const d = 46;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 140;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.02;
    this.sunLight.target.position.set(CENTER_3D_X, 0, CENTER_3D_Z);
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // Rim backlight for crisp ship hull silhouettes
    const rim = new THREE.DirectionalLight('#BAE6FD', 0.7);
    rim.position.set(CENTER_3D_X - 45, 25, CENTER_3D_Z - 50);
    this.scene.add(rim);
  }

  private setupOceanAndWorld(): void {
    // 360° Golden Afternoon Maritime Sky Panorama Dome
    const skyGeo = new THREE.SphereGeometry(470, 36, 20);
    this.skyMat = new THREE.MeshBasicMaterial({
      map: this.textures.skyTexture,
      side: THREE.BackSide,
      fog: false,
      depthWrite: false,
    });
    this.skyDome = new THREE.Mesh(skyGeo, this.skyMat);
    this.skyDome.position.set(CENTER_3D_X, -22, CENTER_3D_Z);
    this.scene.add(this.skyDome);
    this.worldDisposables.push(() => {
      skyGeo.dispose();
      this.skyMat.dispose();
    });

    // Vast sunlit ocean plane with photorealistic water texture, normal ripples & multi-wave swells
    const oceanGeo = new THREE.PlaneGeometry(1150, 1150, 108, 108);
    oceanGeo.rotateX(-Math.PI / 2);

    this.oceanMat = new THREE.MeshStandardMaterial({
      map: this.textures.oceanAlbedo,
      color: new THREE.Color('#CFEFF8'),
      normalMap: this.textures.oceanNormal,
      normalScale: new THREE.Vector2(1.45, 1.45),
      roughness: 0.16,
      metalness: 0.14,
      envMapIntensity: 1.45,
    });
    this.oceanMat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.oceanUniformTime;
      shader.vertexShader = `uniform float uTime;\nvarying float vWaveH;\n${shader.vertexShader}`;
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         float w1 = sin(transformed.x * 0.11 + uTime * 1.45) * 0.24;
         float w2 = cos(transformed.z * 0.14 - uTime * 1.15) * 0.20;
         float w3 = sin((transformed.x + transformed.z) * 0.22 + uTime * 1.85) * 0.09;
         float waveSum = w1 + w2 + w3;
         vWaveH = waveSum;
         transformed.y += waveSum;`
      );
      shader.fragmentShader = `varying float vWaveH;\n${shader.fragmentShader}`;
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         float crestFoam = smoothstep(0.28, 0.52, vWaveH) * 0.32;
         diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.88, 0.97, 1.0), crestFoam);`
      );
    };

    const oceanMesh = new THREE.Mesh(oceanGeo, this.oceanMat);
    oceanMesh.position.set(CENTER_3D_X, -0.08, CENTER_3D_Z);
    oceanMesh.receiveShadow = true;
    this.scene.add(oceanMesh);
    this.worldDisposables.push(() => oceanGeo.dispose());

    // Subtle arena perimeter marker buoy line
    const perimeterBoxGeo = new THREE.BoxGeometry(ARENA_3D_W - 2.4, 0.2, ARENA_3D_H - 2.4);
    const borderGeo = new THREE.EdgesGeometry(perimeterBoxGeo);
    perimeterBoxGeo.dispose();
    const borderMat = new THREE.LineBasicMaterial({
      color: new THREE.Color('#E9C46A'),
      transparent: true,
      opacity: 0.3,
    });
    const borderLines = new THREE.LineSegments(borderGeo, borderMat);
    borderLines.position.set(CENTER_3D_X, 0.25, CENTER_3D_Z);
    this.scene.add(borderLines);
    this.worldDisposables.push(() => {
      borderGeo.dispose();
      borderMat.dispose();
    });

    // 18 Towering Perimeter Volcanic Sea Stacks framing the archipelago horizon
    const seaStackSpots: Array<[number, number, number, number, number]> = [
      [-140, 260, 5.8, 12.5, 1.1],
      [-170, 960, 6.4, 14.0, 2.3],
      [-150, 1680, 5.2, 11.2, 3.7],
      [-120, 2260, 6.0, 13.5, 4.9],
      [ARENA_WIDTH + 140, 320, 6.2, 13.2, 0.8],
      [ARENA_WIDTH + 165, 1020, 5.5, 11.8, 2.1],
      [ARENA_WIDTH + 150, 1720, 6.6, 14.5, 3.4],
      [ARENA_WIDTH + 130, 2240, 5.4, 11.0, 5.2],
      [420, -135, 6.1, 13.0, 1.5],
      [1180, -160, 5.3, 11.5, 2.9],
      [1920, -150, 6.8, 15.0, 4.1],
      [2680, -165, 5.6, 12.2, 5.6],
      [3320, -130, 6.2, 13.8, 0.4],
      [460, ARENA_HEIGHT + 140, 5.9, 12.6, 1.8],
      [1240, ARENA_HEIGHT + 165, 6.5, 14.2, 3.1],
      [2040, ARENA_HEIGHT + 150, 5.4, 11.6, 4.4],
      [2820, ARENA_HEIGHT + 160, 6.3, 13.6, 5.9],
      [3340, ARENA_HEIGHT + 135, 5.7, 12.0, 2.6],
    ];
    for (const [sx, sy, rad, h, seed] of seaStackSpots) {
      const stack = createSeaStackModel(rad, h, seed, this.textures);
      stack.group.position.set(sx * WORLD_SCALE, 0, sy * WORLD_SCALE);
      this.scene.add(stack.group);
      this.worldDisposables.push(stack.dispose);
    }

    this.scene.add(this.arenaGroup);
    this.rebuildArena('archipelago');

    // Storm Boundary Cylinder & Floor Ring
    const stormGeo = new THREE.CylinderGeometry(1, 1, 14, 48, 1, true);
    const stormMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#EF4444'),
      transparent: true,
      opacity: 0.18,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.stormWall = new THREE.Mesh(stormGeo, stormMat);
    this.stormWall.position.set(CENTER_3D_X, 7, CENTER_3D_Z);
    this.stormWall.visible = false;
    this.scene.add(this.stormWall);

    const stormFloorGeo = new THREE.RingGeometry(0.985, 1.015, 64);
    stormFloorGeo.rotateX(-Math.PI / 2);
    const stormFloorMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#F87171'),
      transparent: true,
      opacity: 0.8,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.stormFloorRing = new THREE.Mesh(stormFloorGeo, stormFloorMat);
    this.stormFloorRing.position.set(CENTER_3D_X, 0.14, CENTER_3D_Z);
    this.stormFloorRing.visible = false;
    this.scene.add(this.stormFloorRing);

    // Player Aim Reticle Indicator on the Water
    const aimGeo = new THREE.RingGeometry(1.1, 1.45, 24);
    aimGeo.rotateX(-Math.PI / 2);
    const aimMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#FDE047'),
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.aimReticleRing = new THREE.Mesh(aimGeo, aimMat);
    this.aimReticleRing.position.y = 0.22;
    this.aimReticleRing.visible = false;
    this.scene.add(this.aimReticleRing);
  }

  private setupParticlePool(): void {
    for (let i = 0; i < 220; i++) {
      const kind: PoolParticle['kind'] =
        i % 5 === 0 ? 'ring' : i % 3 === 0 ? 'spark' : 'smoke';
      const geo =
        kind === 'ring'
          ? this.sharedRingGeo
          : kind === 'spark'
          ? this.sharedBoxGeo
          : this.sharedBallGeo;
      const mat = new THREE.MeshBasicMaterial({
        color: '#FFFFFF',
        transparent: true,
        opacity: 1,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.particles.push({
        active: false,
        mesh,
        vx: 0,
        vy: 0,
        vz: 0,
        life: 0,
        maxLife: 1,
        startScale: 1,
        endScale: 0,
        kind,
      });
    }
  }

  private spawnParticle(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    colorHex: string,
    maxLife: number,
    startScale: number,
    endScale: number,
    preferredKind?: PoolParticle['kind']
  ): void {
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (!p.active && (!preferredKind || p.kind === preferredKind)) {
        p.active = true;
        p.life = 0;
        p.maxLife = maxLife;
        p.vx = vx;
        p.vy = vy;
        p.vz = vz;
        p.startScale = startScale;
        p.endScale = endScale;
        p.mesh.position.set(x, y, z);
        p.mesh.scale.setScalar(startScale);
        p.mesh.rotation.set(0, Math.random() * Math.PI * 2, 0);
        const mat = p.mesh.material as THREE.MeshBasicMaterial;
        mat.color.set(colorHex);
        mat.opacity = 0.95;
        p.mesh.visible = true;
        return;
      }
    }
  }

  private initDemoFleet(): void {
    for (let i = 0; i < 4; i++) {
      const pal = SHIP_PALETTE[i];
      const handles = createShipModel(pal.color, pal.accent, this.textures);
      this.scene.add(handles.root);
      this.demoBots.push({
        x: CENTER_3D_X,
        z: CENTER_3D_Z,
        angle: (i * Math.PI) / 2,
        orbitRadius: 19 + i * 5.8,
        orbitSpeed: (i % 2 === 0 ? 1 : -1) * (0.28 + i * 0.04),
        orbitPhase: (i * Math.PI) / 2,
        fireTimer: 1.0 + i * 0.65,
        muzzleFlash: 0,
        handles,
      });
    }
  }

  private setDemoVisible(visible: boolean): void {
    for (const d of this.demoBots) {
      d.handles.root.visible = visible;
    }
    if (!visible) {
      for (const s of this.demoShots) {
        this.scene.remove(s.group);
      }
      this.demoShots = [];
    }
  }

  public resize(): void {
    const w = this.mountEl.clientWidth || window.innerWidth;
    const h = Math.max(1, this.mountEl.clientHeight || window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2)
    );
  }

  public setMouseScreen(x: number, y: number): void {
    this.mouseScreenX = x;
    this.mouseScreenY = y;
    this.hasMouseMoved = true;
  }

  public setCameraZoom(zoom: number): void {
    this.userZoomScale = THREE.MathUtils.clamp(zoom, 0.72, 1.48);
  }

  public getAimAngle(fallbackHeading = 0): number {
    const myShip = this.playerId ? this.ships.get(this.playerId) : undefined;
    if (!myShip || !this.hasMouseMoved) {
      return fallbackHeading;
    }
    const w = this.mountEl.clientWidth || window.innerWidth;
    const h = Math.max(1, this.mountEl.clientHeight || window.innerHeight);
    _ndc.set((this.mouseScreenX / w) * 2 - 1, -(this.mouseScreenY / h) * 2 + 1);
    _raycaster.setFromCamera(_ndc, this.camera);
    if (_raycaster.ray.intersectPlane(_waterPlane, _hitPoint)) {
      return Math.atan2(_hitPoint.z - myShip.z, _hitPoint.x - myShip.x);
    }
    return fallbackHeading;
  }

  public getBestAutoAimAngle(): number {
    if (!this.snapshot || !this.playerId) return 0;
    const me = this.snapshot.ships.find((s) => s.id === this.playerId);
    if (!me) return 0;
    let bestEnemy = null;
    let bestDist = 780;
    for (const other of this.snapshot.ships) {
      if (other.id === this.playerId || !other.alive) continue;
      const d = Math.hypot(other.x - me.x, other.y - me.y);
      if (d < bestDist) {
        bestDist = d;
        bestEnemy = other;
      }
    }
    if (bestEnemy) {
      const leadT = bestDist / 680;
      const lx = bestEnemy.x + bestEnemy.vx * leadT * 0.6;
      const ly = bestEnemy.y + bestEnemy.vy * leadT * 0.6;
      return Math.atan2(ly - me.y, lx - me.x);
    }
    return me.hullAngle;
  }

  private rebuildArena(arenaId: ArenaId): void {
    if (this.currentArenaId === arenaId) return;
    this.currentArenaId = arenaId;

    const arena = getArenaById(arenaId);

    // Clear previous arena objects and dispose GPU assets
    this.arenaDisposables.forEach((fn) => fn());
    this.arenaDisposables = [];
    this.buoys.forEach((b) => b.dispose());
    this.buoys = [];
    this.seagulls.forEach((g) => g.dispose());
    this.seagulls = [];
    this.lighthouseBeacons = [];
    this.maelstromRings = [];
    while (this.arenaGroup.children.length > 0) {
      this.arenaGroup.remove(this.arenaGroup.children[0]);
    }

    // Apply biome atmosphere (ocean, fog, sky, lighting)
    this.scene.background = new THREE.Color(arena.biome.fogColor);
    this.scene.fog = new THREE.FogExp2(arena.biome.fogColor, 0.0018);
    this.oceanMat.color.set(arena.biome.oceanTint);
    this.skyMat.color.set(arena.biome.skyTint);
    this.sunLight.color.set(arena.biome.sunColor);
    this.sunLight.intensity = arena.biome.sunIntensity;
    this.hemiLight.color.set(arena.biome.hemiSky);
    this.hemiLight.groundColor.set(arena.biome.hemiGround);

    // Build Arena Islands & Seagulls
    for (const island of arena.islands) {
      const built = createIslandGroup(island, this.textures);
      this.arenaGroup.add(built.group);
      this.arenaDisposables.push(built.dispose);
      if (built.beaconGroup) {
        this.lighthouseBeacons.push(built.beaconGroup);
      }

      const gull = createSeagullModel(
        island.x * WORLD_SCALE,
        island.y * WORLD_SCALE,
        6.5 + (island.seed % 4),
        island.seed
      );
      this.arenaGroup.add(gull.root);
      this.seagulls.push(gull);
    }

    // Build Arena Shipwrecks
    for (const [wx, wy, seed] of arena.wrecks) {
      const wreck = createShipwreckModel(seed, this.textures);
      wreck.group.position.set(wx * WORLD_SCALE, 0, wy * WORLD_SCALE);
      this.arenaGroup.add(wreck.group);
      this.arenaDisposables.push(wreck.dispose);
    }

    // Build Harbor Channel Buoys scaled safely outside maelstrom radius
    const mx = arena.maelstromX * WORLD_SCALE;
    const mz = arena.maelstromY * WORLD_SCALE;
    const mr = arena.maelstromRadius * WORLD_SCALE;
    for (let b = 0; b < 8; b++) {
      const ang = (b * Math.PI) / 4 + Math.PI / 8;
      const dist = b % 2 === 0 ? mr + 7.5 : 44;
      const buoy = createBuoyModel(this.textures);
      buoy.group.position.set(
        mx + Math.cos(ang) * dist,
        0,
        mz + Math.sin(ang) * dist
      );
      this.arenaGroup.add(buoy.group);
      this.buoys.push({ group: buoy.group, phase: b * 1.15, dispose: buoy.dispose });
    }

    // Build Arena Center Maelstrom Funnel & Swirl Rings
    const funnelGeo = new THREE.ConeGeometry(mr * 0.72, 2.6, 28, 1, true);
    funnelGeo.rotateX(Math.PI);
    const funnelMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#041522'),
      transparent: true,
      opacity: 0.86,
      side: THREE.DoubleSide,
    });
    const funnel = new THREE.Mesh(funnelGeo, funnelMat);
    funnel.position.set(mx, -1.05, mz);
    this.arenaGroup.add(funnel);
    this.arenaDisposables.push(() => {
      funnelGeo.dispose();
      funnelMat.dispose();
    });

    for (let r = 0; r < 5; r++) {
      const innerR = Math.max(2.2, mr * 0.18 + r * (mr * 0.16));
      const ringGeo = new THREE.RingGeometry(innerR, innerR + 0.45, 32, 1, 0, Math.PI * 1.35);
      ringGeo.rotateX(-Math.PI / 2);
      const ringMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color('#7DD3FC'),
        transparent: true,
        opacity: 0.38 - r * 0.06,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.set(mx, 0.08, mz);
      ring.rotation.y = r * 1.5;
      this.arenaGroup.add(ring);
      this.maelstromRings.push(ring);
      this.arenaDisposables.push(() => {
        ringGeo.dispose();
        ringMat.dispose();
      });
    }
  }

  public setPreviewArena(arenaId: ArenaId): void {
    this.previewArenaId = arenaId;
    if (!this.snapshot) {
      this.rebuildArena(arenaId);
    }
  }

  public setSession(playerId: string | null, snapshot: RoomSnapshot | null): void {
    this.playerId = playerId;
    this.snapshot = snapshot;
    this.setDemoVisible(snapshot === null);

    if (!snapshot) {
      this.rebuildArena(this.previewArenaId);
      for (const s of this.ships.values()) {
        this.scene.remove(s.handles.root);
        s.handles.dispose();
        s.labelEl.remove();
      }
      this.ships.clear();
      for (const p of this.projectiles.values()) {
        this.scene.remove(p.group);
      }
      this.projectiles.clear();
      for (const c of this.crates.values()) {
        this.scene.remove(c.group);
        c.dispose();
      }
      this.crates.clear();
      this.stormWall.visible = false;
      this.stormFloorRing.visible = false;
      this.aimReticleRing.visible = false;
      return;
    }

    if (snapshot.arenaId && snapshot.arenaId !== this.currentArenaId) {
      this.rebuildArena(snapshot.arenaId);
    }

    if (snapshot.fx.length > 0) {
      this.processFx(snapshot.fx);
    }
  }

  private createCannonballVisual(heavy: boolean): { group: THREE.Group; ball: THREE.Mesh } {
    const group = new THREE.Group();
    const ball = new THREE.Mesh(
      this.sharedBallGeo,
      heavy ? this.sharedBallMatHeavy : this.sharedBallMatNormal
    );
    ball.castShadow = true;
    group.add(ball);

    const trail = new THREE.Mesh(
      this.sharedTrailGeo,
      heavy ? this.sharedTrailMatHeavy : this.sharedTrailMatNormal
    );
    group.add(trail);
    group.scale.setScalar(heavy ? 1.45 : 1.0);
    return { group, ball };
  }

  private processFx(events: GameFxEvent[]): void {
    this.onFxCb?.(this.playerId, events);
    const camCenterX = this.camTargetX / WORLD_SCALE;
    const camCenterY = this.camTargetZ / WORLD_SCALE;

    for (const ev of events) {
      const wx = ev.x * WORLD_SCALE;
      const wz = ev.y * WORLD_SCALE;
      const dist = Math.hypot(ev.x - camCenterX, ev.y - camCenterY);
      const audible = Math.max(0, 1 - dist / 1100);

      switch (ev.type) {
        case 'shot': {
          const ship = this.ships.get(ev.ownerId);
          if (ship) {
            ship.recoil = ev.heavy ? 0.45 : 0.28;
            ship.muzzleFlash = 0.11;
          }
          if (ev.ownerId === this.playerId) {
            this.addShake(ev.heavy ? 0.65 : 0.3, 0.14);
          }
          if (audible > 0.08) navalAudio.playCannonShot(ev.heavy, audible);
          for (let i = 0; i < (ev.heavy ? 8 : 5); i++) {
            const a = ev.angle + (Math.random() - 0.5) * 0.7;
            const spd = 4 + Math.random() * 8;
            this.spawnParticle(
              wx,
              1.4,
              wz,
              Math.cos(a) * spd,
              1 + Math.random() * 2,
              Math.sin(a) * spd,
              i < 2 ? '#FDE047' : '#E2E8F0',
              0.3,
              0.65,
              1.6,
              'smoke'
            );
          }
          break;
        }
        case 'hit': {
          const target = this.ships.get(ev.targetId);
          if (target) target.hitFlash = 0.14;
          if (ev.targetId === this.playerId || ev.attackerId === this.playerId) {
            this.addShake(ev.heavy ? 0.9 : 0.45, 0.2);
            if (ev.heavy) this.hitstopTimer = 0.04;
          }
          if (audible > 0.08) navalAudio.playImpact(ev.heavy, audible);
          for (let i = 0; i < 8; i++) {
            const a = Math.random() * Math.PI * 2;
            const spd = 5 + Math.random() * 10;
            this.spawnParticle(
              wx,
              1.1,
              wz,
              Math.cos(a) * spd,
              4 + Math.random() * 6,
              Math.sin(a) * spd,
              i % 2 === 0 ? '#D97706' : '#FCA5A5',
              0.42,
              1.1,
              0.2,
              'spark'
            );
          }
          break;
        }
        case 'splash': {
          if (audible > 0.15) navalAudio.playSplash(audible * 0.55);
          this.spawnParticle(wx, 0.12, wz, 0, 0, 0, '#BAE6FD', 0.5, 0.7, 2.4, 'ring');
          for (let i = 0; i < 4; i++) {
            const a = Math.random() * Math.PI * 2;
            this.spawnParticle(
              wx,
              0.35,
              wz,
              Math.cos(a) * 3.5,
              4.5 + Math.random() * 3,
              Math.sin(a) * 3.5,
              '#E0F2FE',
              0.35,
              0.55,
              0.1,
              'smoke'
            );
          }
          break;
        }
        case 'dash': {
          if (ev.ownerId === this.playerId) {
            navalAudio.playDash();
            this.addShake(0.35, 0.15);
          }
          for (let i = 0; i < 8; i++) {
            const a = ev.angle + Math.PI + (Math.random() - 0.5) * 0.7;
            this.spawnParticle(
              wx,
              0.5,
              wz,
              Math.cos(a) * 6,
              0.6,
              Math.sin(a) * 6,
              '#E0F2FE',
              0.35,
              0.8,
              0.1,
              'smoke'
            );
          }
          break;
        }
        case 'pickup': {
          if (ev.ownerId === this.playerId) navalAudio.playPickup();
          this.spawnParticle(wx, 0.25, wz, 0, 0, 0, '#FCD34D', 0.55, 1.0, 3.8, 'ring');
          break;
        }
        case 'sink': {
          const myShip = this.playerId ? this.ships.get(this.playerId) : null;
          if (
            ev.killerId === this.playerId ||
            ev.victimId === this.playerId ||
            (myShip && Math.hypot(wx - myShip.x, wz - myShip.z) < 42)
          ) {
            this.addShake(1.4, 0.38);
            this.hitstopTimer = 0.055;
            navalAudio.playSink();
          }
          this.spawnParticle(wx, 0.2, wz, 0, 0, 0, '#FDE68A', 0.65, 1.2, 5.5, 'ring');
          for (let i = 0; i < 16; i++) {
            const a = Math.random() * Math.PI * 2;
            const spd = 4 + Math.random() * 14;
            this.spawnParticle(
              wx,
              1.0,
              wz,
              Math.cos(a) * spd,
              6 + Math.random() * 9,
              Math.sin(a) * spd,
              i % 3 === 0 ? '#FB923C' : i % 3 === 1 ? '#78350F' : ev.color,
              0.65,
              1.4,
              0.2,
              i % 2 === 0 ? 'spark' : 'smoke'
            );
          }
          break;
        }
      }
    }
  }

  private addShake(intensity: number, duration: number): void {
    this.shakeIntensity = Math.max(this.shakeIntensity, intensity);
    this.shakeTime = Math.max(this.shakeTime, duration);
  }

  public start(): void {
    if (this.frameId !== 0) return;
    this.lastTime = performance.now();

    const tick = () => {
      if (this.destroyed) return;
      const now = performance.now();
      const rawDt = (now - this.lastTime) / 1000;
      this.lastTime = now;
      const dt = Math.min(Math.max(rawDt, 0.001), 0.05);

      this.update(dt);
      this.renderer.render(this.scene, this.camera);

      if (this.isSoftwareGl) {
        this.afterDraw(tick);
      } else {
        this.frameId = requestAnimationFrame(tick);
      }
    };

    if (this.isSoftwareGl) {
      this.frameId = window.setTimeout(tick, 16);
    } else {
      this.frameId = requestAnimationFrame(tick);
    }
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (gl && typeof gl.fenceSync === 'function') {
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (this.destroyed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          this.frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          this.frameId = window.setTimeout(cb, 80);
        }
      };
      this.frameId = window.setTimeout(poll, 5);
    } else {
      this.frameId = window.setTimeout(cb, 80);
    }
  }

  public destroy(): void {
    this.destroyed = true;
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);

    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.handleContextRestored);

    for (const s of this.ships.values()) {
      s.handles.dispose();
      s.labelEl.remove();
    }
    this.ships.clear();

    for (const d of this.demoBots) {
      d.handles.dispose();
    }
    this.demoBots = [];

    for (const c of this.crates.values()) {
      c.dispose();
    }
    this.crates.clear();

    this.arenaDisposables.forEach((fn) => fn());
    this.worldDisposables.forEach((fn) => fn());
    this.buoys.forEach((b) => b.dispose());
    this.seagulls.forEach((g) => g.dispose());
    this.textures.dispose();
    this.sharedBallGeo.dispose();
    this.sharedTrailGeo.dispose();
    this.sharedRingGeo.dispose();
    this.sharedBoxGeo.dispose();
    this.sharedBallMatNormal.dispose();
    this.sharedBallMatHeavy.dispose();
    this.sharedTrailMatNormal.dispose();
    this.sharedTrailMatHeavy.dispose();
    this.oceanMat.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  private update(dt: number): void {
    this.elapsed += dt;
    this.oceanUniformTime.value = this.elapsed;
    this.textures.oceanAlbedo.offset.set(this.elapsed * 0.018, this.elapsed * 0.012);
    this.textures.oceanNormal.offset.set(this.elapsed * 0.032, this.elapsed * 0.022);

    // Rotate center maelstrom swirl rings
    for (let i = 0; i < this.maelstromRings.length; i++) {
      this.maelstromRings[i].rotation.y += dt * (1.25 - i * 0.16);
    }

    // Sweep lighthouse beacons
    for (let i = 0; i < this.lighthouseBeacons.length; i++) {
      this.lighthouseBeacons[i].rotation.y += dt * 0.85;
    }

    // Bob harbor channel buoys
    for (let i = 0; i < this.buoys.length; i++) {
      const buoy = this.buoys[i];
      buoy.group.position.y = Math.sin(this.elapsed * 2.4 + buoy.phase) * 0.16;
      buoy.group.rotation.z = Math.sin(this.elapsed * 1.9 + buoy.phase) * 0.08;
      buoy.group.rotation.x = Math.cos(this.elapsed * 1.7 + buoy.phase) * 0.08;
    }

    // Animate circling seagulls
    for (let i = 0; i < this.seagulls.length; i++) {
      const g = this.seagulls[i];
      g.phase += g.speed * dt;
      const gx = g.orbitX + Math.cos(g.phase) * g.radius;
      const gz = g.orbitZ + Math.sin(g.phase) * g.radius;
      const heading = Math.atan2(Math.cos(g.phase), -Math.sin(g.phase));
      g.root.position.set(gx, g.altitude + Math.sin(this.elapsed * 1.8 + i) * 0.5, gz);
      g.root.rotation.y = heading;
      const flap = Math.sin(this.elapsed * 8.5 + i * 2) * 0.42;
      g.leftWing.rotation.z = flap;
      g.rightWing.rotation.z = -flap;
    }

    this.wakeSpawnTimer -= dt;
    const shouldSpawnWake = this.wakeSpawnTimer <= 0;
    if (shouldSpawnWake) {
      this.wakeSpawnTimer = 0.09;
    }

    this.bulletTrailTimer -= dt;
    this.shouldSpawnBulletTrail = this.bulletTrailTimer <= 0;
    if (this.shouldSpawnBulletTrail) {
      this.bulletTrailTimer = 0.035;
    }

    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
      return;
    }

    if (this.shakeTime > 0) {
      this.shakeTime = Math.max(0, this.shakeTime - dt);
      if (this.shakeTime <= 0) this.shakeIntensity = 0;
    }

    // Update particles
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        p.mesh.visible = false;
        continue;
      }
      const t = p.life / p.maxLife;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      if (p.kind === 'spark') p.vy -= 14 * dt;
      p.vx *= Math.exp(-2.8 * dt);
      p.vz *= Math.exp(-2.8 * dt);

      const s = THREE.MathUtils.lerp(p.startScale, p.endScale, t);
      p.mesh.scale.setScalar(Math.max(0.05, s));
      const mat = p.mesh.material as THREE.MeshBasicMaterial;
      mat.opacity = Math.max(0, 1 - t);
    }

    if (!this.snapshot) {
      this.updateDemo(dt);
      return;
    }

    this.syncWorldFromSnapshot(this.snapshot, dt);
  }

  private updateDemo(dt: number): void {
    // Cinematic orbital pan over archipelago
    const targetX = CENTER_3D_X + Math.cos(this.elapsed * 0.14) * 18;
    const targetZ = CENTER_3D_Z + Math.sin(this.elapsed * 0.11) * 12;
    this.camTargetX = THREE.MathUtils.damp(this.camTargetX, targetX, 4, dt);
    this.camTargetZ = THREE.MathUtils.damp(this.camTargetZ, targetZ, 4, dt);

    const aspect = this.camera.aspect || 1;
    const distScale = aspect < 0.9 ? 1.28 : 1.0;
    this.camera.position.set(
      this.camTargetX,
      39 * distScale,
      this.camTargetZ + 35 * distScale
    );
    this.camera.lookAt(this.camTargetX, 0.6, this.camTargetZ);
    this.skyDome.position.set(this.camTargetX, -22, this.camTargetZ);

    for (let i = 0; i < this.demoBots.length; i++) {
      const b = this.demoBots[i];
      b.orbitPhase += b.orbitSpeed * dt;
      const nx = CENTER_3D_X + Math.cos(b.orbitPhase) * b.orbitRadius;
      const nz = CENTER_3D_Z + Math.sin(b.orbitPhase) * (b.orbitRadius * 0.72);
      const vx = (nx - b.x) / dt;
      const vz = (nz - b.z) / dt;
      b.x = nx;
      b.z = nz;
      b.angle = Math.atan2(vz, vx);

      b.handles.root.position.set(b.x, Math.sin(this.elapsed * 2.5 + i) * 0.12, b.z);
      b.handles.hullGroup.rotation.y = -b.angle;
      b.handles.hullGroup.rotation.x = Math.sin(this.elapsed * 2.1 + i) * 0.04;
      b.handles.flagMesh.rotation.y = Math.sin(this.elapsed * 9.5 + i) * 0.26;
      b.handles.turretGroup.rotation.y = -b.angle + Math.sin(this.elapsed + i) * 0.4;

      b.muzzleFlash = Math.max(0, b.muzzleFlash - dt);
      if (b.muzzleFlash > 0) {
        b.handles.muzzleFlashMesh.visible = true;
        const fScale = b.muzzleFlash / 0.11;
        b.handles.muzzleFlashMesh.scale.set(fScale * 1.15, fScale, fScale);
        b.handles.muzzleFlashMesh.rotation.x += dt * 32;
      } else {
        b.handles.muzzleFlashMesh.visible = false;
      }

      b.fireTimer -= dt;
      if (b.fireTimer <= 0) {
        b.fireTimer = 1.5 + Math.random() * 1.4;
        b.muzzleFlash = 0.11;
        const target = this.demoBots[(i + 1) % this.demoBots.length];
        const aim = Math.atan2(target.z - b.z, target.x - b.x);
        b.handles.turretGroup.rotation.y = -aim;
        const visual = this.createCannonballVisual(false);
        visual.group.position.set(b.x + Math.cos(aim) * 2.2, 1.42, b.z + Math.sin(aim) * 2.2);
        visual.group.rotation.y = -aim;
        this.scene.add(visual.group);
        this.demoShots.push({
          x: visual.group.position.x,
          z: visual.group.position.z,
          vx: Math.cos(aim) * 34,
          vz: Math.sin(aim) * 34,
          ttl: 1.15,
          group: visual.group,
          ball: visual.ball,
        });
        this.spawnParticle(
          visual.group.position.x,
          1.42,
          visual.group.position.z,
          Math.cos(aim) * 4,
          1.5,
          Math.sin(aim) * 4,
          '#FDE68A',
          0.32,
          0.7,
          1.5,
          'smoke'
        );
      }
    }

    for (let i = this.demoShots.length - 1; i >= 0; i--) {
      const s = this.demoShots[i];
      s.ttl -= dt;
      s.x += s.vx * dt;
      s.z += s.vz * dt;
      s.group.position.set(s.x, 1.38, s.z);
      s.ball.rotation.x += dt * 13;
      s.ball.rotation.z += dt * 9;
      if (this.shouldSpawnBulletTrail) {
        this.spawnParticle(s.x, 1.38, s.z, 0, 0.35, 0, '#CBD5E1', 0.24, 0.45, 0.9, 'smoke');
      }
      if (s.ttl <= 0) {
        this.spawnParticle(s.x, 0.12, s.z, 0, 0, 0, '#BAE6FD', 0.45, 0.6, 2.2, 'ring');
        this.scene.remove(s.group);
        this.demoShots.splice(i, 1);
      }
    }
  }

  private createLabelElement(name: string, isBot: boolean, isMe: boolean): {
    labelEl: HTMLDivElement;
    nameEl: HTMLSpanElement;
    voiceBadgeEl: HTMLSpanElement;
    lastVoiceState: string;
    hpFillEl: HTMLDivElement;
  } {
    const labelEl = document.createElement('div');
    labelEl.style.position = 'absolute';
    labelEl.style.top = '0';
    labelEl.style.left = '0';
    labelEl.style.pointerEvents = 'none';
    labelEl.style.transform = 'translate(-9999px, -9999px)';
    labelEl.style.willChange = 'transform';

    const pill = document.createElement('div');
    pill.style.display = 'flex';
    pill.style.flexDirection = 'column';
    pill.style.alignItems = 'center';
    pill.style.gap = '3px';
    pill.style.transform = 'translate(-50%, -100%)';

    const nameEl = document.createElement('span');
    nameEl.style.display = 'inline-flex';
    nameEl.style.alignItems = 'center';
    nameEl.style.gap = '4px';
    nameEl.style.fontSize = '11px';
    nameEl.style.fontWeight = '600';
    nameEl.style.padding = '1px 6px';
    nameEl.style.borderRadius = '4px';
    nameEl.style.border = '1px solid transparent';
    nameEl.style.background = 'rgba(8, 28, 43, 0.78)';
    nameEl.style.color = isMe ? '#FEF08A' : '#F4EFE6';
    nameEl.style.whiteSpace = 'nowrap';

    const nameTextEl = document.createElement('span');
    nameTextEl.textContent = isBot ? `${name} (Bot)` : name;

    const voiceBadgeEl = document.createElement('span');
    voiceBadgeEl.style.display = 'none';
    voiceBadgeEl.style.fontSize = '10px';
    voiceBadgeEl.style.fontWeight = '700';
    voiceBadgeEl.style.letterSpacing = '0.02em';

    nameEl.appendChild(nameTextEl);
    nameEl.appendChild(voiceBadgeEl);

    const barOuter = document.createElement('div');
    barOuter.style.width = '46px';
    barOuter.style.height = '5px';
    barOuter.style.background = 'rgba(4, 16, 27, 0.9)';
    barOuter.style.borderRadius = '2px';
    barOuter.style.overflow = 'hidden';

    const hpFillEl = document.createElement('div');
    hpFillEl.style.width = '100%';
    hpFillEl.style.height = '100%';
    hpFillEl.style.transformOrigin = 'left center';

    barOuter.appendChild(hpFillEl);
    pill.appendChild(nameEl);
    pill.appendChild(barOuter);
    labelEl.appendChild(pill);
    this.labelsEl.appendChild(labelEl);

    return { labelEl, nameEl, voiceBadgeEl, lastVoiceState: 'off', hpFillEl };
  }

  private syncWorldFromSnapshot(snapshot: RoomSnapshot, dt: number): void {
    const activeShipIds = new Set<string>();
    const w = this.mountEl.clientWidth || window.innerWidth;
    const h = Math.max(1, this.mountEl.clientHeight || window.innerHeight);

    for (const s of snapshot.ships) {
      activeShipIds.add(s.id);
      let entry = this.ships.get(s.id);
      const sx = s.x * WORLD_SCALE;
      const sz = s.y * WORLD_SCALE;

      if (!entry) {
        const handles = createShipModel(s.color, s.accentColor, this.textures);
        this.scene.add(handles.root);
        const dom = this.createLabelElement(s.name, s.isBot, s.id === this.playerId);
        entry = {
          x: sx,
          z: sz,
          hullAngle: s.hullAngle,
          aimAngle: s.aimAngle,
          recoil: 0,
          muzzleFlash: 0,
          hitFlash: 0,
          tiltRoll: 0,
          handles,
          ...dom,
        };
        this.ships.set(s.id, entry);
      }

      if (!s.alive) {
        entry.handles.root.visible = false;
        entry.labelEl.style.display = 'none';
        continue;
      }

      entry.handles.root.visible = true;
      entry.labelEl.style.display = 'block';

      const jumpDist = Math.hypot(sx - entry.x, sz - entry.z);
      if (jumpDist > 16) {
        entry.x = sx;
        entry.z = sz;
      } else {
        entry.x = THREE.MathUtils.damp(entry.x, sx, 18, dt);
        entry.z = THREE.MathUtils.damp(entry.z, sz, 18, dt);
      }

      const prevHull = entry.hullAngle;
      entry.hullAngle = dampAngle(entry.hullAngle, s.hullAngle, 16, dt);
      entry.aimAngle = dampAngle(entry.aimAngle, s.aimAngle, 22, dt);

      const turnRate = normalizeAngle(entry.hullAngle - prevHull) / Math.max(0.001, dt);
      entry.tiltRoll = THREE.MathUtils.damp(
        entry.tiltRoll,
        THREE.MathUtils.clamp(turnRate * 0.06, -0.22, 0.22),
        10,
        dt
      );

      entry.recoil = Math.max(0, entry.recoil - dt * 2.4);
      entry.muzzleFlash = Math.max(0, entry.muzzleFlash - dt);
      entry.hitFlash = Math.max(0, entry.hitFlash - dt);

      const waveBob = Math.sin(this.elapsed * 2.8 + entry.x * 0.3) * 0.11;
      entry.handles.root.position.set(entry.x, waveBob, entry.z);
      entry.handles.hullGroup.rotation.y = -entry.hullAngle;
      entry.handles.hullGroup.rotation.x = entry.tiltRoll;
      entry.handles.hullGroup.rotation.z = Math.cos(this.elapsed * 2.2 + entry.z * 0.3) * 0.035;

      entry.handles.turretGroup.rotation.y = -entry.aimAngle;
      entry.handles.cannonBarrel.position.x = -entry.recoil;
      if (entry.muzzleFlash > 0) {
        entry.handles.muzzleFlashMesh.visible = true;
        const fScale = entry.muzzleFlash / 0.11;
        entry.handles.muzzleFlashMesh.scale.set(fScale * 1.25, fScale, fScale);
        entry.handles.muzzleFlashMesh.rotation.x += dt * 36;
      } else {
        entry.handles.muzzleFlashMesh.visible = false;
      }
      entry.handles.flagMesh.rotation.y = Math.sin(this.elapsed * 10 + entry.x) * 0.28;
      entry.handles.shieldMesh.visible = s.shieldTimer > 0;
      if (s.shieldTimer > 0) {
        entry.handles.shieldMesh.rotation.y += dt * 1.6;
      }

      const speed = Math.hypot(s.vx, s.vy);
      if (this.wakeSpawnTimer <= 0 && speed > 65) {
        const sternX = entry.x - Math.cos(entry.hullAngle) * 1.9;
        const sternZ = entry.z - Math.sin(entry.hullAngle) * 1.9;
        this.spawnParticle(
          sternX,
          0.08,
          sternZ,
          0,
          0,
          0,
          s.dashActiveTimer > 0 ? '#E0F2FE' : '#BAE6FD',
          0.55,
          0.7,
          s.dashActiveTimer > 0 ? 2.4 : 1.7,
          'ring'
        );
        if (speed > 125) {
          const bowX = entry.x + Math.cos(entry.hullAngle) * 2.15;
          const bowZ = entry.z + Math.sin(entry.hullAngle) * 2.15;
          for (const side of [-1, 1]) {
            const sprayA = entry.hullAngle + side * 2.25;
            this.spawnParticle(
              bowX,
              0.25,
              bowZ,
              Math.cos(sprayA) * 2.4,
              1.1,
              Math.sin(sprayA) * 2.4,
              '#F0F9FF',
              0.28,
              0.38,
              0.08,
              'smoke'
            );
          }
        }
      }

      // Hit flash feedback
      for (let m = 0; m < entry.handles.flashMaterials.length; m++) {
        const mat = entry.handles.flashMaterials[m];
        if (entry.hitFlash > 0) {
          mat.emissive.set('#FFFFFF');
          mat.emissiveIntensity = 0.75;
        } else {
          mat.emissive.set('#000000');
          mat.emissiveIntensity = 0;
        }
      }

      // Project 3D position to screen for crisp DOM nameplate & HP bar
      _vec3A.set(entry.x, 4.35, entry.z);
      _vec3A.project(this.camera);
      if (_vec3A.z < 1) {
        const px = (_vec3A.x * 0.5 + 0.5) * w;
        const py = (-_vec3A.y * 0.5 + 0.5) * h;
        entry.labelEl.style.transform = `translate3d(${Math.round(px)}px, ${Math.round(py)}px, 0)`;
      } else {
        entry.labelEl.style.display = 'none';
      }

      const hpRatio = Math.max(0, Math.min(1, s.hp / s.maxHp));
      entry.hpFillEl.style.transform = `scaleX(${hpRatio})`;
      entry.hpFillEl.style.backgroundColor =
        hpRatio > 0.45 ? s.color : hpRatio > 0.22 ? '#F59E0B' : '#EF4444';

      const voiceKey = s.voiceSpeaking
        ? 'speaking'
        : s.voiceJoined
        ? s.voiceMuted
          ? 'muted'
          : 'joined'
        : 'off';
      if (voiceKey !== entry.lastVoiceState) {
        entry.lastVoiceState = voiceKey;
        if (voiceKey === 'speaking') {
          entry.nameEl.style.borderColor = '#2A9D8F';
          entry.nameEl.style.background = 'rgba(13, 59, 62, 0.92)';
          entry.voiceBadgeEl.style.display = 'inline';
          entry.voiceBadgeEl.style.color = '#5EEAD4';
          entry.voiceBadgeEl.textContent = 'LIVE';
        } else if (voiceKey === 'joined') {
          entry.nameEl.style.borderColor = 'rgba(94, 234, 212, 0.35)';
          entry.nameEl.style.background = 'rgba(8, 28, 43, 0.78)';
          entry.voiceBadgeEl.style.display = 'inline';
          entry.voiceBadgeEl.style.color = '#94A3B8';
          entry.voiceBadgeEl.textContent = 'MIC';
        } else if (voiceKey === 'muted') {
          entry.nameEl.style.borderColor = 'rgba(248, 113, 113, 0.35)';
          entry.nameEl.style.background = 'rgba(8, 28, 43, 0.78)';
          entry.voiceBadgeEl.style.display = 'inline';
          entry.voiceBadgeEl.style.color = '#FCA5A5';
          entry.voiceBadgeEl.textContent = 'MUTE';
        } else {
          entry.nameEl.style.borderColor = 'transparent';
          entry.nameEl.style.background = 'rgba(8, 28, 43, 0.78)';
          entry.voiceBadgeEl.style.display = 'none';
          entry.voiceBadgeEl.textContent = '';
        }
      }
    }

    for (const [id, entry] of this.ships.entries()) {
      if (!activeShipIds.has(id)) {
        this.scene.remove(entry.handles.root);
        entry.handles.dispose();
        entry.labelEl.remove();
        this.ships.delete(id);
      }
    }

    // Sync Projectiles (Forged Iron Cannonballs + Tracer Cones + Powder Smoke Trails)
    const activeProjIds = new Set<number>();
    for (const p of snapshot.projectiles) {
      activeProjIds.add(p.id);
      let item = this.projectiles.get(p.id);
      if (!item) {
        const visual = this.createCannonballVisual(p.heavy);
        this.scene.add(visual.group);
        item = { group: visual.group, ball: visual.ball, heavy: p.heavy };
        this.projectiles.set(p.id, item);
      }
      const px = p.x * WORLD_SCALE;
      const pz = p.y * WORLD_SCALE;
      item.group.position.set(px, 1.4, pz);
      item.group.rotation.y = -Math.atan2(p.vy, p.vx);
      item.ball.rotation.x += dt * 14;
      item.ball.rotation.z += dt * 10;

      if (this.shouldSpawnBulletTrail) {
        this.spawnParticle(
          px,
          1.4,
          pz,
          (Math.random() - 0.5) * 1.4,
          0.4 + Math.random() * 0.5,
          (Math.random() - 0.5) * 1.4,
          p.heavy ? '#FDBA74' : '#CBD5E1',
          0.26,
          p.heavy ? 0.62 : 0.44,
          p.heavy ? 1.25 : 0.92,
          'smoke'
        );
      }
    }
    for (const [pid, item] of this.projectiles.entries()) {
      if (!activeProjIds.has(pid)) {
        this.scene.remove(item.group);
        this.projectiles.delete(pid);
      }
    }

    // Sync Supply Crates
    const activeCrateIds = new Set<number>();
    for (const c of snapshot.crates) {
      activeCrateIds.add(c.id);
      let item = this.crates.get(c.id);
      if (!item) {
        const built = createCrateMesh(c.kind, this.textures);
        this.scene.add(built.group);
        item = { group: built.group, kind: c.kind, dispose: built.dispose };
        this.crates.set(c.id, item);
      }
      item.group.position.set(
        c.x * WORLD_SCALE,
        Math.sin(this.elapsed * 3.0 + c.bobPhase) * 0.25,
        c.y * WORLD_SCALE
      );
      item.group.rotation.y += dt * 1.1;
    }
    for (const [cid, item] of this.crates.entries()) {
      if (!activeCrateIds.has(cid)) {
        this.scene.remove(item.group);
        item.dispose();
        this.crates.delete(cid);
      }
    }

    // Sync Storm Ring (scaled for 3600x2400 arena)
    if (snapshot.stormRadius < 2240) {
      const r3d = Math.max(4, snapshot.stormRadius * WORLD_SCALE);
      this.stormWall.visible = true;
      this.stormWall.scale.set(r3d, 1, r3d);
      this.stormFloorRing.visible = true;
      this.stormFloorRing.scale.setScalar(r3d);
    } else {
      this.stormWall.visible = false;
      this.stormFloorRing.visible = false;
    }

    // Camera tracking with speed-responsive panoramic pullback
    const myInterp = this.playerId ? this.ships.get(this.playerId) : null;
    const myServer = this.playerId ? snapshot.ships.find((s) => s.id === this.playerId) : null;
    let desiredX = CENTER_3D_X;
    let desiredZ = CENTER_3D_Z;
    let speedZoom = 0;

    if (snapshot.phase === 'LOBBY') {
      desiredX = CENTER_3D_X + Math.cos(this.elapsed * 0.16) * 18;
      desiredZ = CENTER_3D_Z + Math.sin(this.elapsed * 0.14) * 12;
      this.aimReticleRing.visible = false;
    } else if (myInterp && myServer) {
      desiredX = myInterp.x;
      desiredZ = myInterp.z;
      speedZoom = Math.min(4.5, Math.hypot(myServer.vx, myServer.vy) / 90);
      if (myServer.alive && snapshot.phase === 'PLAYING') {
        this.aimReticleRing.visible = true;
        this.aimReticleRing.position.set(
          myInterp.x + Math.cos(myInterp.aimAngle) * 4.2,
          0.22,
          myInterp.z + Math.sin(myInterp.aimAngle) * 4.2
        );
      } else {
        this.aimReticleRing.visible = false;
      }
    }

    this.camTargetX = THREE.MathUtils.damp(this.camTargetX, desiredX, 7.5, dt);
    this.camTargetZ = THREE.MathUtils.damp(this.camTargetZ, desiredZ, 7.5, dt);

    const aspect = this.camera.aspect || 1;
    const baseDistScale = aspect < 0.85 ? 1.34 : aspect < 1.1 ? 1.15 : 1.0;
    const distScale = baseDistScale * this.userZoomScale;
    let shakeX = 0;
    let shakeZ = 0;
    if (this.shakeTime > 0 && this.shakeIntensity > 0) {
      shakeX = (Math.random() - 0.5) * 2 * this.shakeIntensity;
      shakeZ = (Math.random() - 0.5) * 2 * this.shakeIntensity;
    }

    this.camera.position.set(
      this.camTargetX + shakeX,
      (36.5 + speedZoom) * distScale,
      this.camTargetZ + (28.5 + speedZoom * 0.75) * distScale + shakeZ
    );
    _vec3B.set(this.camTargetX, 0.8, this.camTargetZ);
    this.camera.lookAt(_vec3B);
    this.skyDome.position.set(this.camTargetX, -22, this.camTargetZ);

    // Keep shadow frustum centered near camera target
    this.sunLight.position.set(this.camTargetX + 35, 58, this.camTargetZ + 28);
    this.sunLight.target.position.set(this.camTargetX, 0, this.camTargetZ);
    this.sunLight.target.updateMatrixWorld();
  }
}

function normalizeAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function dampAngle(current: number, target: number, lambda: number, dt: number): number {
  const diff = normalizeAngle(target - current);
  return normalizeAngle(current + diff * (1 - Math.exp(-lambda * dt)));
}
