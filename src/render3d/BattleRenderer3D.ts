import * as THREE from 'three';
import type { FactionId } from '../data/types';
import { UNITS } from '../data/units';
import { WEAPONS } from '../data/weapons';
import { BattleSimulation, WORLD_H, WORLD_W, type ShipEntity } from '../engine/simulation';
import { generateMoonTextureSet, generatePlanetTextureSet, type PlanetArchetype } from './proceduralTextures';
import { buildShipModel, getMergedFighterGeometry, type BuiltShipModel } from './shipModels';
import { loadGraphicsSettings, subscribeGraphicsSettings, type GraphicsSettings } from './graphicsSettings';
import {
  createAtmosphereMesh,
  createBlackHoleGroup,
  createInstancedAsteroidBelt,
  createPostPipeline,
  createStarfield,
  createStudioEnvironment,
  createSunShaderMaterial,
  createThreeRenderer,
  disposeObject3D,
  releaseWebGLContext,
  getRadialGlowTexture,
  getSoftCircleTexture,
  getStormEyeTexture,
  type CinematicPostBundle,
  type GraphicsQuality,
  type OrbitingMoonRef,
} from './threeCore';

interface DragRect {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

interface ShipVisualEntry {
  model: BuiltShipModel;
  unitId: string;
  faction: FactionId;
  prevAngle: number;
  bankAngle: number;
  selRing: THREE.Mesh;
  orderLine: THREE.Line;
  orderLineMat: THREE.LineDashedMaterial;
  lodIcon: THREE.Sprite;
  shieldPulse: number;
  diePitchSeed: number;
  dieRollSeed: number;
}

interface FighterPool {
  unitId: string;
  faction: FactionId;
  mesh: THREE.InstancedMesh;
  capacity: number;
}

const MAX_PROJECTILES = 520;
const MAX_PARTICLES = 1200;
const MAX_DEBRIS = 220;
const MAX_TRAIL_QUADS = 3800;

const ICON_CACHE = new Map<string, THREE.CanvasTexture>();
function getFactionIconTexture(faction: FactionId, isCapital: boolean): THREE.CanvasTexture {
  const key = `${faction}_${isCapital ? 'cap' : 'esc'}`;
  const cached = ICON_CACHE.get(key);
  if (cached) return cached;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  const col = faction === 'thanaric' ? '#f59e0b' : '#38bdf8';
  ctx.strokeStyle = col;
  ctx.fillStyle = faction === 'thanaric' ? 'rgba(180,45,35,0.88)' : 'rgba(12,115,175,0.88)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  if (isCapital) {
    ctx.moveTo(32, 8);
    ctx.lineTo(56, 32);
    ctx.lineTo(32, 56);
    ctx.lineTo(8, 32);
    ctx.closePath();
  } else {
    ctx.moveTo(32, 12);
    ctx.lineTo(52, 48);
    ctx.lineTo(12, 48);
    ctx.closePath();
  }
  ctx.fill();
  ctx.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  ICON_CACHE.set(key, tex);
  return tex;
}

export class BattleRenderer3D {
  private container: HTMLElement;
  private overlayCanvas: HTMLCanvasElement;
  private overlayCtx: CanvasRenderingContext2D | null;
  private renderer: THREE.WebGLRenderer;
  private postPipeline: CinematicPostBundle | null = null;
  private gfxSettings: GraphicsSettings;
  private unsubscribeGfx: (() => void) | null = null;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private envTex: THREE.Texture;
  public readonly isSoftwareGl: boolean;
  private quality: GraphicsQuality;

  // Camera spherical orbit around ground target (x, 0, z)
  public targetX = WORLD_W / 2;
  public targetZ = WORLD_H / 2;
  public yaw = -0.32;
  public pitch = 0.86; // radians above XZ plane (~49° angled default)
  public distance = 2050;
  public isTopDown = false;
  private savedPitch = 0.86;
  private savedYaw = -0.32;

  private starfield: THREE.Points | null = null;
  private backdropGroup = new THREE.Group();
  private backdropSectorKey = '';
  private backdropSunMat: THREE.ShaderMaterial | null = null;
  private backdropBhUpdate: ((t: number) => void) | null = null;
  private backdropSpinner: THREE.Object3D | null = null;
  private backdropMoons: OrbitingMoonRef[] = [];

  private shipLayer = new THREE.Group();
  private shipVisuals = new Map<number, ShipVisualEntry>();
  private fighterPools = new Map<string, FighterPool>();
  private fxLayer = new THREE.Group();

  // Instanced pools for projectiles, particles & debris
  private projMesh: THREE.InstancedMesh;
  private partMesh: THREE.InstancedMesh;
  private debrisMesh: THREE.InstancedMesh;

  // Single-draw-call pooled billboarded exhaust ribbon mesh for all moving warships & fighters
  private trailMesh: THREE.Mesh;
  private trailPosArr: Float32Array;
  private trailColArr: Float32Array;
  private trailQuadCount = 0;

  // Pooled dynamic beams / shockwaves / pings
  private beamGroup = new THREE.Group();
  private ringGroup = new THREE.Group();
  private pingGroup = new THREE.Group();
  private chargeGroup = new THREE.Group();

  private groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private raycaster = new THREE.Raycaster();
  private tmpVec = new THREE.Vector3();
  private tmpColor = new THREE.Color();
  private dummy = new THREE.Object3D();

  private resizeObserver: ResizeObserver;
  private width = 1280;
  private height = 720;
  private disposed = false;

  // Reusable shared geometries
  private selRingGeo = new THREE.RingGeometry(0.955, 1.0, 64);
  private beamCylGeo = new THREE.CylinderGeometry(1, 1, 1, 8, 1, true);
  private waveGeo = new THREE.RingGeometry(0.86, 1.0, 40);

  constructor(container: HTMLElement, initialQuality: GraphicsQuality) {
    this.container = container;
    this.quality = initialQuality;
    this.gfxSettings = loadGraphicsSettings();

    const bundle = createThreeRenderer(initialQuality, false);
    this.renderer = bundle.renderer;
    this.renderer.toneMappingExposure = this.gfxSettings.exposure;
    this.isSoftwareGl = bundle.isSoftwareGl;

    this.width = container.clientWidth || window.innerWidth;
    this.height = container.clientHeight || window.innerHeight;
    this.renderer.setSize(this.width, this.height, false);
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.setAttribute('data-testid', 'battle-canvas');

    container.innerHTML = '';
    container.appendChild(this.renderer.domElement);

    // Crisp 2D overlay canvas for sharp health bars, target marks & drag-selection box
    this.overlayCanvas = document.createElement('canvas');
    this.overlayCanvas.style.position = 'absolute';
    this.overlayCanvas.style.inset = '0';
    this.overlayCanvas.style.width = '100%';
    this.overlayCanvas.style.height = '100%';
    this.overlayCanvas.style.pointerEvents = 'none';
    this.overlayCanvas.style.display = 'block';
    container.appendChild(this.overlayCanvas);
    this.overlayCtx = this.overlayCanvas.getContext('2d');

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x04070e);
    this.envTex = createStudioEnvironment(this.renderer);
    this.scene.environment = this.envTex;
    this.scene.environmentIntensity = 0.24;

    this.camera = new THREE.PerspectiveCamera(44, this.width / Math.max(1, this.height), 6, 36000);
    this.updateCameraTransform(0, 0);

    // Space lighting rig — calm matte naval key + cool fill + soft rim (anti-glare)
    this.scene.add(new THREE.HemisphereLight(0x88b5e8, 0x161216, 0.78));
    const key = new THREE.DirectionalLight(0xf6ead2, 1.65);
    key.position.set(2600, 3200, 1800);
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0x52a6dc, 0.58);
    rim.position.set(-2200, 900, -1600);
    this.scene.add(rim);

    // Faint tactical plane boundary & reference grid
    const borderGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, -1, 0),
      new THREE.Vector3(WORLD_W, -1, 0),
      new THREE.Vector3(WORLD_W, -1, WORLD_H),
      new THREE.Vector3(0, -1, WORLD_H),
      new THREE.Vector3(0, -1, 0),
    ]);
    this.scene.add(
      new THREE.Line(
        borderGeo,
        new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.24 })
      )
    );
    const grid = new THREE.GridHelper(WORLD_W, 22, 0x1e3a5f, 0x0d1726);
    grid.position.set(WORLD_W / 2, -2, WORLD_H / 2);
    grid.scale.set(1, 1, WORLD_H / WORLD_W);
    (grid.material as THREE.Material).transparent = true;
    (grid.material as THREE.Material).opacity = 0.18;
    this.scene.add(grid);

    this.scene.add(this.backdropGroup);
    this.scene.add(this.shipLayer);
    this.scene.add(this.fxLayer);
    this.scene.add(this.beamGroup);
    this.scene.add(this.ringGroup);
    this.scene.add(this.pingGroup);
    this.scene.add(this.chargeGroup);

    // Shared geometry orientation helpers
    this.selRingGeo.rotateX(-Math.PI / 2);
    this.waveGeo.rotateX(-Math.PI / 2);
    this.beamCylGeo.rotateZ(Math.PI / 2);

    // Instanced projectile pool (HDR emissive so selective bloom catches tracers cleanly)
    const projGeo = new THREE.CapsuleGeometry(1.5, 7.8, 3, 6);
    projGeo.rotateZ(Math.PI / 2);
    const projMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    this.projMesh = new THREE.InstancedMesh(projGeo, projMat, MAX_PROJECTILES);
    this.projMesh.count = 0;
    this.projMesh.frustumCulled = false;
    this.fxLayer.add(this.projMesh);

    // Instanced particle burst pool
    const partGeo = new THREE.IcosahedronGeometry(1, 0);
    const partMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.partMesh = new THREE.InstancedMesh(partGeo, partMat, MAX_PARTICLES);
    this.partMesh.count = 0;
    this.partMesh.frustumCulled = false;
    this.fxLayer.add(this.partMesh);

    // Instanced spinning hull debris pool
    const debGeo = new THREE.DodecahedronGeometry(1, 0);
    const debMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.65,
      metalness: 0.72,
      flatShading: true,
    });
    this.debrisMesh = new THREE.InstancedMesh(debGeo, debMat, MAX_DEBRIS);
    this.debrisMesh.count = 0;
    this.debrisMesh.frustumCulled = false;
    this.fxLayer.add(this.debrisMesh);

    // Pooled camera-facing additive plasma exhaust ribbon trails (1 draw call for entire battle!)
    this.trailPosArr = new Float32Array(MAX_TRAIL_QUADS * 6 * 3);
    this.trailColArr = new Float32Array(MAX_TRAIL_QUADS * 6 * 3);
    const trailGeo = new THREE.BufferGeometry();
    trailGeo.setAttribute('position', new THREE.BufferAttribute(this.trailPosArr, 3));
    trailGeo.setAttribute('color', new THREE.BufferAttribute(this.trailColArr, 3));
    trailGeo.setDrawRange(0, 0);
    const trailMat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    this.trailMesh = new THREE.Mesh(trailGeo, trailMat);
    this.trailMesh.frustumCulled = false;
    this.trailMesh.renderOrder = 2;
    this.fxLayer.add(this.trailMesh);

    this.rebuildStarfield();
    this.rebuildComposer();

    this.unsubscribeGfx = subscribeGraphicsSettings((next) => {
      this.gfxSettings = next;
      this.renderer.toneMappingExposure = next.exposure;
      if (this.postPipeline) {
        this.postPipeline.updateSettings(next);
      } else if (!this.isSoftwareGl && next.preset !== 'low') {
        this.rebuildComposer();
      }
    });

    this.resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry || this.disposed) return;
      this.width = Math.max(1, Math.floor(entry.contentRect.width));
      this.height = Math.max(1, Math.floor(entry.contentRect.height));
      this.camera.aspect = this.width / this.height;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(this.width, this.height, false);
      if (this.postPipeline) this.postPipeline.setSize(this.width, this.height);
    });
    this.resizeObserver.observe(container);
  }

  private rebuildStarfield(): void {
    if (this.starfield) {
      this.scene.remove(this.starfield);
      this.starfield.geometry.dispose();
      (this.starfield.material as THREE.Material).dispose();
    }
    const count = this.quality === 'low' ? 750 : this.quality === 'medium' ? 1400 : 2100;
    this.starfield = createStarfield(count, 6200, 15500, 22, 7071, 0xd8e8ff);
    this.starfield.position.set(WORLD_W / 2, 0, WORLD_H / 2);
    this.scene.add(this.starfield);
  }

  private rebuildComposer(): void {
    this.postPipeline?.dispose();
    this.postPipeline = null;
    if (!this.isSoftwareGl && this.quality !== 'low') {
      try {
        this.postPipeline = createPostPipeline(
          this.renderer,
          this.scene,
          this.camera,
          this.width,
          this.height,
          this.gfxSettings
        );
      } catch (err) {
        console.error('BattleRenderer3D post pipeline init failed; falling back to direct render:', err);
        this.postPipeline = null;
      }
    }
  }

  public setQuality(q: GraphicsQuality): void {
    if (q === this.quality) return;
    this.quality = q;
    const dpr = this.isSoftwareGl
      ? 1
      : q === 'low'
      ? 1
      : q === 'medium'
      ? 1.25
      : Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(dpr);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl && q === 'high';
    this.renderer.setSize(this.width, this.height, false);
    this.rebuildStarfield();
    this.rebuildComposer();
  }

  public setCameraPose(tx: number, tz: number, distance?: number, pitch?: number, yaw?: number): void {
    this.targetX = Math.max(80, Math.min(WORLD_W - 80, tx));
    this.targetZ = Math.max(80, Math.min(WORLD_H - 80, tz));
    if (distance !== undefined) this.distance = Math.max(240, Math.min(8200, distance));
    if (pitch !== undefined) this.pitch = Math.max(0.26, Math.min(1.52, pitch));
    if (yaw !== undefined) this.yaw = yaw;
  }

  public panByScreenAxes(rightDelta: number, forwardDelta: number): void {
    // Move target along camera's horizontal right/forward axes so WASD always matches view!
    const fx = -Math.sin(this.yaw);
    const fz = -Math.cos(this.yaw);
    const rx = Math.cos(this.yaw);
    const rz = -Math.sin(this.yaw);
    this.targetX = Math.max(80, Math.min(WORLD_W - 80, this.targetX + rx * rightDelta + fx * forwardDelta));
    this.targetZ = Math.max(80, Math.min(WORLD_H - 80, this.targetZ + rz * rightDelta + fz * forwardDelta));
  }

  public rotateBy(deltaYaw: number, deltaPitch: number): void {
    this.isTopDown = false;
    this.yaw -= deltaYaw;
    this.pitch = Math.max(0.26, Math.min(1.48, this.pitch + deltaPitch));
    this.savedYaw = this.yaw;
    this.savedPitch = this.pitch;
  }

  public zoomBy(factor: number): void {
    this.distance = Math.max(240, Math.min(8400, this.distance * factor));
  }

  public toggleTopDown(): boolean {
    this.isTopDown = !this.isTopDown;
    if (this.isTopDown) {
      this.savedPitch = this.pitch;
      this.savedYaw = this.yaw;
      this.pitch = 1.52;
      this.yaw = 0;
    } else {
      this.pitch = this.savedPitch;
      this.yaw = this.savedYaw;
    }
    return this.isTopDown;
  }

  public focusOnShips(ships: ShipEntity[]): void {
    if (ships.length === 0) return;
    const avgX = ships.reduce((a, s) => a + s.x, 0) / ships.length;
    const avgY = ships.reduce((a, s) => a + s.y, 0) / ships.length;
    this.targetX = Math.max(80, Math.min(WORLD_W - 80, avgX));
    this.targetZ = Math.max(80, Math.min(WORLD_H - 80, avgY));
    const maxR = Math.max(...ships.map((s) => UNITS[s.unitId]?.radius ?? 60));
    this.distance = Math.max(480, Math.min(2900, maxR * 8.5 + ships.length * 24));
  }

  public screenToWorld(clientX: number, clientY: number): { x: number; y: number } {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return { x: this.targetX, y: this.targetZ };
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1
    );
    this.camera.updateMatrixWorld();
    this.raycaster.setFromCamera(ndc, this.camera);
    const hit = new THREE.Vector3();
    if (this.raycaster.ray.intersectPlane(this.groundPlane, hit)) {
      return { x: hit.x, y: hit.z };
    }
    return { x: this.targetX, y: this.targetZ };
  }

  public getMinimapViewport(): { cx: number; cy: number; vw: number; vh: number } {
    const aspect = this.width / Math.max(1, this.height);
    const spanY = Math.tan(THREE.MathUtils.degToRad(this.camera.fov * 0.5)) * this.distance * 2;
    return {
      cx: this.targetX,
      cy: this.targetZ,
      vw: Math.min(WORLD_W, spanY * aspect),
      vh: Math.min(WORLD_H, spanY / Math.max(0.45, Math.sin(this.pitch))),
    };
  }

  private updateCameraTransform(shakeX: number, shakeY: number): void {
    const horiz = Math.cos(this.pitch) * this.distance;
    const vert = Math.sin(this.pitch) * this.distance;
    this.camera.position.set(
      this.targetX + Math.sin(this.yaw) * horiz + shakeX,
      vert + shakeY * 0.5,
      this.targetZ + Math.cos(this.yaw) * horiz + shakeY
    );
    this.camera.lookAt(this.targetX, 0, this.targetZ);
  }

  private syncBackdrop(sim: BattleSimulation): void {
    const key = `${sim.sectorId ?? 'skirmish'}_${sim.planetHue}`;
    if (key === this.backdropSectorKey) return;
    this.backdropSectorKey = key;

    while (this.backdropGroup.children.length > 0) {
      const ch = this.backdropGroup.children[0];
      this.backdropGroup.remove(ch);
      disposeObject3D(ch);
    }
    this.backdropSunMat = null;
    this.backdropBhUpdate = null;
    this.backdropSpinner = null;
    this.backdropMoons = [];

    const sid = sim.sectorId;
    const anisotropy = this.renderer.capabilities.getMaxAnisotropy();

    // Soft distant nebula glow clouds tinted by sector nebulaTint
    const softTex = getSoftCircleTexture();
    const nebulaCol = new THREE.Color().setHSL(sim.planetHue / 360, 0.42, 0.22);
    for (let i = 0; i < 4; i++) {
      const sp = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: softTex,
          color: nebulaCol,
          transparent: true,
          opacity: 0.055,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      sp.position.set(1100 + i * 1150, -1080 - (i % 2) * 260, -820 + i * 860);
      sp.scale.setScalar(3100 + i * 380);
      this.backdropGroup.add(sp);
    }

    // Landmark matching current sector!
    const anchor = new THREE.Vector3(WORLD_W * 0.72, -1350, WORLD_H * 0.08);
    if (sid === 'erebus_core') {
      const bh = createBlackHoleGroup(440);
      bh.group.position.copy(anchor);
      this.backdropGroup.add(bh.group);
      this.backdropBhUpdate = bh.update;
    } else if (sid === 'helios_drift') {
      const mat = createSunShaderMaterial(0xfff1b8, 0xff8022, 1.38);
      const sun = new THREE.Mesh(new THREE.SphereGeometry(520, 32, 24), mat);
      sun.position.copy(anchor);
      this.backdropGroup.add(sun);
      const corona = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: getRadialGlowTexture(),
          color: 0xffb347,
          transparent: true,
          opacity: 0.42,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      corona.position.copy(anchor);
      corona.scale.setScalar(2150);
      this.backdropGroup.add(corona);
      this.backdropSunMat = mat;
    } else {
      let archetype: PlanetArchetype = 'gas_giant';
      let hasRing = true;
      let dualRing = true;
      let hasStorm = true;
      if (sid === 'thanaric_prime' || sid === 'scarlet_bastion') { archetype = 'fortified_world'; hasRing = false; dualRing = false; hasStorm = false; }
      else if (sid === 'vantex_prime' || sid === 'valerion_forge' || sid === 'rust_haven' || sid === 'kepler_ridge') { archetype = 'industrial_world'; hasRing = false; dualRing = false; hasStorm = false; }
      else if (sid === 'obsidian_maw' || sid === 'cinder_spire' || sid === 'marrow_vault' || sid === 'orion_trench' || sid === 'ember_cradle' || sid === 'abyssal_shelf') { archetype = 'broken_planet'; hasRing = false; dualRing = false; hasStorm = false; }
      else if (sid === 'kestrel_belt' || sid === 'talon_drift' || sid === 'stygian_belt' || sid === 'quartz_chain') { archetype = 'asteroid_belt'; hasRing = false; dualRing = false; hasStorm = false; }
      else if (sid === 'voss_relay') { archetype = 'ice_world'; hasRing = true; dualRing = true; hasStorm = false; }
      else if (sid === 'eclipse_basin' || sid === 'kestrel_well') { archetype = 'ice_world'; hasRing = true; dualRing = false; hasStorm = false; }
      else if (sid === 'solaris_wells' || sid === 'drift_anchor' || sid === 'cygnus_rim' || sid === 'aurel_shoals' || sid === 'frost_veil' || sid === 'zenith_shelf' || sid === 'pale_spire' || sid === 'stratus_array' || sid === 'pelagic_yard' || sid === 'halcyon_dock') { archetype = 'ice_world'; hasRing = false; dualRing = false; hasStorm = false; }
      else if (sid === 'vermillion_reach' || sid === 'ash_expanse' || sid === 'nadir_basin' || sid === 'pyre_reach' || sid === 'verdigris_rim' || sid === 'trench_relay') { archetype = 'desert_world'; hasRing = false; dualRing = false; hasStorm = false; }
      else if (sid === 'typhon_reach' || sid === 'iron_gate' || sid === 'cobalt_rift' || sid === 'boreal_crown' || sid === 'khor_gate' || sid === 'drift_corona' || sid === 'sable_mire' || sid === 'cerulean_arch' || sid === 'hyperion_gate') { archetype = 'gas_giant'; hasRing = true; dualRing = true; hasStorm = true; }

      const radius = 580;
      const tex = generatePlanetTextureSet(archetype, sim.planetHue, 3100 + sim.planetHue * 17, hasRing, anisotropy);
      const planet = new THREE.Group();
      planet.position.copy(anchor);
      const mesh = new THREE.Mesh(
        new THREE.SphereGeometry(radius, 36, 26),
        new THREE.MeshStandardMaterial({
          map: tex.colorMap,
          bumpMap: tex.bumpMap,
          bumpScale: archetype === 'gas_giant' ? 6 : 16,
          roughness: archetype === 'ice_world' ? 0.62 : 0.88,
          metalness: archetype === 'fortified_world' || archetype === 'industrial_world' ? 0.14 : 0.02,
          ...(tex.emissiveMap
            ? {
                emissive: new THREE.Color(0xffffff),
                emissiveMap: tex.emissiveMap,
                emissiveIntensity: archetype === 'broken_planet' ? 0.95 : 0.65,
              }
            : {}),
        })
      );
      planet.add(mesh);
      if (tex.cloudMap) {
        planet.add(
          new THREE.Mesh(
            new THREE.SphereGeometry(radius * 1.025, 28, 22),
            new THREE.MeshStandardMaterial({ map: tex.cloudMap, transparent: true, opacity: 0.52, roughness: 0.94, metalness: 0.0, depthWrite: false })
          )
        );
      }
      if (hasStorm) {
        const storm = new THREE.Sprite(
          new THREE.SpriteMaterial({
            map: getStormEyeTexture(),
            transparent: true,
            opacity: 0.68,
            depthWrite: false,
          })
        );
        storm.position.set(radius * 0.6, -radius * 0.22, radius * 0.82);
        storm.scale.set(radius * 0.9, radius * 0.44, 1);
        planet.add(storm);
      }
      planet.add(
        createAtmosphereMesh(
          radius,
          new THREE.Color().setHSL(sim.planetHue / 360, 0.55, 0.54).getHex(),
          0.44,
          3.6
        )
      );
      if (hasRing && tex.ringMap) {
        const innerR = radius * 1.32;
        const outerR = dualRing ? radius * 2.18 : radius * 2.02;
        const rGeo = new THREE.RingGeometry(innerR, outerR, 72);
        const posA = rGeo.attributes.position;
        const uvA = rGeo.attributes.uv;
        for (let i = 0; i < posA.count; i++) {
          uvA.setXY(i, (Math.hypot(posA.getX(i), posA.getY(i)) - innerR) / (outerR - innerR), 0.5);
        }
        const ring = new THREE.Mesh(
          rGeo,
          new THREE.MeshBasicMaterial({
            map: tex.ringMap,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.64,
            depthWrite: false,
          })
        );
        ring.rotation.x = Math.PI * 0.43;
        ring.rotation.y = 0.28;
        planet.add(ring);

        if (dualRing) {
          const outerInnerR = radius * 2.3;
          const outerOuterR = radius * 2.66;
          const outerGeo = new THREE.RingGeometry(outerInnerR, outerOuterR, 72);
          const oPos = outerGeo.attributes.position;
          const oUv = outerGeo.attributes.uv;
          for (let i = 0; i < oPos.count; i++) {
            oUv.setXY(i, (Math.hypot(oPos.getX(i), oPos.getY(i)) - outerInnerR) / (outerOuterR - outerInnerR), 0.5);
          }
          const outerBand = new THREE.Mesh(
            outerGeo,
            new THREE.MeshBasicMaterial({
              map: tex.ringMap,
              side: THREE.DoubleSide,
              transparent: true,
              opacity: 0.3,
              depthWrite: false,
            })
          );
          outerBand.rotation.x = Math.PI * 0.43;
          outerBand.rotation.y = 0.28;
          planet.add(outerBand);
        }
      }
      this.backdropGroup.add(planet);
      this.backdropSpinner = planet;

      // 3 cratered matte orbiting moons around the backdrop world
      const moonCount = archetype === 'asteroid_belt' ? 2 : 3;
      const styles: Array<'rocky' | 'icy' | 'volcanic' | 'dust'> =
        archetype === 'ice_world'
          ? ['icy', 'rocky', 'icy']
          : archetype === 'desert_world'
          ? ['dust', 'volcanic', 'rocky']
          : ['icy', 'rocky', 'dust'];
      const moonColors =
        archetype === 'ice_world'
          ? [0xc2d8e4, 0x9ab0c0, 0x8ea0b2]
          : archetype === 'desert_world'
          ? [0xc2926d, 0x99745c, 0x9b8e84]
          : [0xc2c8d2, 0x9ea3ad, 0x878d99];

      for (let m = 0; m < moonCount; m++) {
        const pivot = new THREE.Group();
        pivot.position.copy(anchor);
        pivot.rotation.set(0.14 - m * 0.14, 0, 0.08 + (m % 2) * 0.1);
        const orbit = radius * (hasRing ? 2.85 + m * 0.52 : 1.75 + m * 0.48);
        const mRadius = radius * (0.16 - m * 0.025);
        const speed = 0.065 / (1 + m * 0.45);
        const phase = m * 2.1 + 0.4;
        const mTex = generateMoonTextureSet(styles[m % styles.length], moonColors[m % moonColors.length], 4200 + sim.planetHue * 11 + m * 57);
        const moonMesh = new THREE.Mesh(
          new THREE.SphereGeometry(mRadius, 22, 16),
          new THREE.MeshStandardMaterial({
            map: mTex.colorMap,
            bumpMap: mTex.bumpMap,
            bumpScale: 8,
            roughness: 0.96,
            metalness: 0.0,
          })
        );
        moonMesh.position.set(Math.cos(phase) * orbit, 0, Math.sin(phase) * orbit);
        pivot.add(moonMesh);
        this.backdropGroup.add(pivot);
        this.backdropMoons.push({ pivot, mesh: moonMesh, orbit, speed, phase });
      }
    }

    // Subtle asteroid cluster drifting beneath the tactical edge
    const beltCount = sid === 'kestrel_belt' ? 160 : 64;
    const asteroids = createInstancedAsteroidBelt(beltCount, 2200, 1600, 260, 0x6c6560, 14, 46, 9911);
    asteroids.position.set(WORLD_W * 0.5, -340, WORLD_H * 0.5);
    this.backdropGroup.add(asteroids);
  }

  public clearDynamicShips(): void {
    for (const entry of this.shipVisuals.values()) {
      this.shipLayer.remove(entry.model.root);
      this.shipLayer.remove(entry.selRing);
      this.shipLayer.remove(entry.orderLine);
      this.shipLayer.remove(entry.lodIcon);
      disposeObject3D(entry.model.root);
      entry.orderLine.geometry.dispose();
      entry.orderLineMat.dispose();
    }
    this.shipVisuals.clear();
  }

  private getOrCreateFighterPool(unitId: string, faction: FactionId): FighterPool {
    let pool = this.fighterPools.get(unitId);
    if (pool) return pool;
    const { hullGeo, mat } = getMergedFighterGeometry(unitId);
    const capacity = 96;
    const mesh = new THREE.InstancedMesh(hullGeo, mat, capacity);
    mesh.count = 0;
    mesh.frustumCulled = false;
    this.shipLayer.add(mesh);
    pool = { unitId, faction, mesh, capacity };
    this.fighterPools.set(unitId, pool);
    return pool;
  }

  public render(sim: BattleSimulation, dt: number, drag: DragRect | null): void {
    if (this.disposed) return;
    const safeDt = Math.max(0.001, Math.min(0.05, dt));

    this.syncBackdrop(sim);
    const t = sim.elapsed;
    if (this.backdropSunMat) this.backdropSunMat.uniforms.uTime.value = t;
    if (this.backdropBhUpdate) this.backdropBhUpdate(t);
    if (this.backdropSpinner) this.backdropSpinner.rotation.y = t * 0.014;
    for (const m of this.backdropMoons) {
      const ang = m.phase + t * m.speed;
      m.mesh.position.set(Math.cos(ang) * m.orbit, 0, Math.sin(ang) * m.orbit);
      m.mesh.rotation.y = t * 0.08;
    }

    // Camera shake strictly clamped to [0..1] trauma and scaled by user preference
    const clampedTrauma = Math.max(0, Math.min(1, sim.shakeTrauma));
    const shakeMag = clampedTrauma * clampedTrauma * 22 * this.gfxSettings.screenShake;
    const shakeX = shakeMag > 0.01 ? (Math.random() - 0.5) * shakeMag * 2 : 0;
    const shakeY = shakeMag > 0.01 ? (Math.random() - 0.5) * shakeMag * 2 : 0;
    this.updateCameraTransform(shakeX, shakeY);

    // Map strongest shield ripple intensity + hit direction angle by shipId
    const rippleMap = new Map<number, { intensity: number; angle: number }>();
    for (const r of sim.ripples) {
      const a = Math.max(0, r.life / Math.max(0.01, r.maxLife));
      const cur = rippleMap.get(r.shipId);
      if (!cur || a > cur.intensity) {
        rippleMap.set(r.shipId, { intensity: a, angle: r.angle });
      }
    }

    const showLodIcons = this.distance > 4200;
    const aliveNonFighters = new Set<number>();
    const fighterGroups = new Map<string, ShipEntity[]>();

    for (const s of sim.ships) {
      const def = UNITS[s.unitId];
      if (!def) continue;
      if (s.faction === sim.enemyFaction && !s.detected && !sim.revealAll && s.dyingTimer <= 0) {
        continue;
      }

      if (def.isStarfighter) {
        let arr = fighterGroups.get(s.unitId);
        if (!arr) {
          arr = [];
          fighterGroups.set(s.unitId, arr);
        }
        arr.push(s);
        continue;
      }

      aliveNonFighters.add(s.id);
      let entry = this.shipVisuals.get(s.id);
      if (!entry) {
        const model = buildShipModel(s.unitId, s.faction);
        const selMat = new THREE.MeshBasicMaterial({
          color: s.faction === 'thanaric' ? 0xf59e0b : 0x38bdf8,
          transparent: true,
          opacity: 0.92,
          side: THREE.DoubleSide,
        });
        const selRing = new THREE.Mesh(this.selRingGeo, selMat);
        selRing.scale.set(def.length * 0.58, 1, def.width * 0.72);
        selRing.position.y = -4;
        selRing.visible = false;

        const orderLineMat = new THREE.LineDashedMaterial({
          color: 0x38bdf8,
          dashSize: 16,
          gapSize: 10,
          transparent: true,
          opacity: 0.72,
        });
        const orderGeo = new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(),
          new THREE.Vector3(),
        ]);
        const orderLine = new THREE.Line(orderGeo, orderLineMat);
        orderLine.visible = false;

        const lodIcon = new THREE.Sprite(
          new THREE.SpriteMaterial({
            map: getFactionIconTexture(s.faction, def.shipClass === 'capital' || def.shipClass === 'base'),
            transparent: true,
            opacity: 0.9,
            depthTest: false,
          })
        );
        lodIcon.scale.setScalar(def.shipClass === 'base' ? 110 : def.shipClass === 'capital' ? 88 : 62);
        lodIcon.visible = false;

        this.shipLayer.add(model.root);
        this.shipLayer.add(selRing);
        this.shipLayer.add(orderLine);
        this.shipLayer.add(lodIcon);

        entry = {
          model,
          unitId: s.unitId,
          faction: s.faction,
          prevAngle: s.angle,
          bankAngle: 0,
          selRing,
          orderLine,
          orderLineMat,
          lodIcon,
          shieldPulse: 0,
          diePitchSeed: (s.id % 2 === 0 ? 1 : -1) * 0.25,
          dieRollSeed: (s.id % 3 === 0 ? 1 : -1) * 0.55,
        };
        this.shipVisuals.set(s.id, entry);
      }

      // Compute weighted banking into turns
      let dAng = s.angle - entry.prevAngle;
      while (dAng > Math.PI) dAng -= Math.PI * 2;
      while (dAng < -Math.PI) dAng += Math.PI * 2;
      entry.prevAngle = s.angle;
      const targetBank = Math.max(-0.34, Math.min(0.34, (dAng / Math.max(0.016, safeDt)) * 0.16));
      entry.bankAngle += (targetBank - entry.bankAngle) * Math.min(1, safeDt * 6);

      // Gentle vertical bobbing for living warships; staged pitch/roll sink during destruction
      let yPos = Math.sin(t * 0.9 + s.id * 1.1) * 2.2;
      let pitchRot = 0;
      let rollRot = entry.bankAngle;
      let alphaScale = 1.0;

      if (s.dyingTimer > 0) {
        const dp = 1 - s.dyingTimer / Math.max(0.1, s.dyingDuration);
        yPos -= dp * 26;
        pitchRot = entry.diePitchSeed * dp;
        rollRot += entry.dieRollSeed * dp;
        alphaScale = Math.max(0.65, 1 - dp * 0.28);
      }

      // Hide unidentified enemy 3D hulls (shown as unknown radar blips on tactical overlay)
      const hideUnidentified = s.faction === sim.enemyFaction && !s.identified && !sim.revealAll && s.dyingTimer <= 0;
      entry.model.root.visible = !hideUnidentified;
      entry.model.root.position.set(s.x, yPos, s.y);
      entry.model.root.rotation.order = 'YXZ';
      entry.model.root.rotation.y = -s.angle;
      entry.model.body.rotation.x = rollRot;
      entry.model.body.rotation.z = pitchRot;
      entry.model.root.scale.setScalar(alphaScale);

      // Live rotating turrets aligned to sim turret states
      for (const rig of entry.model.turrets) {
        const st = s.turrets[rig.hardpointIndex];
        if (!st) continue;
        // Relative yaw inside ship frame (since ship yaw = -s.angle, world turret angle = -st.angle)
        rig.pivot.rotation.y = -(st.angle - s.angle);
        rig.barrelGroup.position.x = -st.recoil * 0.9;
      }

      // Live volumetric Mach afterburners + reactor throat pulse scaled by ship speed
      const speedMag = Math.hypot(s.vx, s.vy);
      const speedRatio = Math.min(1.6, speedMag / Math.max(10, def.speed));
      const aliveDrive = s.dyingTimer > 0 ? Math.max(0, s.dyingTimer / Math.max(0.1, s.dyingDuration)) * 0.4 : 1.0;
      for (const eg of entry.model.engineGlows) {
        const pulse = (0.72 + speedRatio * 0.52 + Math.sin(t * 14 + s.id) * 0.08) * aliveDrive;
        eg.scale.set(Math.max(0.1, pulse), 1, 1);
      }
      for (const ab of entry.model.afterburners) {
        const flicker = 0.92 + Math.sin(t * 28 + s.id * 1.7 + ab.phase) * 0.09;
        const thrust = Math.max(0.28, Math.min(1.65, 0.36 + speedRatio * 1.15)) * aliveDrive;
        const lenScale = ab.baseLen * thrust * flicker;
        const radScale = ab.baseRadius * (0.72 + 0.34 * Math.min(1.2, speedRatio));
        ab.pivot.visible = aliveDrive > 0.04;
        ab.pivot.scale.set(lenScale / Math.max(0.01, ab.baseLen), radScale / Math.max(0.01, ab.baseRadius), radScale / Math.max(0.01, ab.baseRadius));
        ab.outerMat.uniforms.uTime.value = t + ab.phase;
        ab.outerMat.uniforms.uIntensity.value = thrust * 0.95;
        ab.innerMat.uniforms.uTime.value = t + ab.phase * 1.3;
        ab.innerMat.uniforms.uIntensity.value = thrust * 1.15;
      }

      // Non-spinning directional hexagonal Fresnel shield ripple flash on hit
      const rip = rippleMap.get(s.id);
      if (rip && rip.intensity > 0.01 && s.maxShield > 0 && s.shield > 0) {
        entry.model.shieldMesh.visible = true;
        entry.model.shieldMesh.rotation.set(0, 0, 0);
        const sm = entry.model.shieldMesh.material as THREE.ShaderMaterial;
        if (sm.uniforms) {
          // Asymmetric ease-out decay: sharp initial impact flash, smooth fade out
          const eased = Math.pow(rip.intensity, 0.72);
          sm.uniforms.uIntensity.value = eased;
          sm.uniforms.uTime.value = t;
          const localAngle = rip.angle - s.angle;
          sm.uniforms.uHitDir.value.set(Math.cos(localAngle), 0.14, Math.sin(localAngle));
          sm.uniforms.uHasHitDir.value = 1.0;
        }
      } else {
        entry.model.shieldMesh.visible = false;
      }

      // Sleek hull-hugging elliptical selection ring (hidden during title demo)
      entry.selRing.visible = !sim.isDemo && s.selected && s.dyingTimer <= 0;
      if (entry.selRing.visible) {
        entry.selRing.position.set(s.x, -4, s.y);
        entry.selRing.rotation.y = -s.angle;
      }

      // Order vector dashed line
      if (!sim.isDemo && s.selected && s.dyingTimer <= 0 && (s.order === 'move' || s.order === 'attack' || s.order === 'escort' || s.order === 'retreat')) {
        let tx = s.orderX;
        let ty = s.orderY;
        if (s.orderTargetId !== null) {
          const tgt = sim.getShip(s.orderTargetId);
          if (tgt) {
            tx = tgt.x;
            ty = tgt.y;
          }
        }
        const dist = Math.hypot(tx - s.x, ty - s.y);
        if (dist > def.radius + 16) {
          entry.orderLine.visible = true;
          const posArr = entry.orderLine.geometry.attributes.position as THREE.BufferAttribute;
          posArr.setXYZ(0, s.x, -2, s.y);
          posArr.setXYZ(1, tx, -2, ty);
          posArr.needsUpdate = true;
          entry.orderLine.computeLineDistances();
          entry.orderLineMat.color.setHex(
            s.order === 'attack'
              ? 0xf87171
              : s.order === 'escort'
              ? 0x4ade80
              : s.order === 'retreat'
              ? 0xfbbf24
              : 0x38bdf8
          );
        } else {
          entry.orderLine.visible = false;
        }
      } else {
        entry.orderLine.visible = false;
      }

      // Distant tactical LOD icon
      entry.lodIcon.visible = showLodIcons && s.dyingTimer <= 0;
      if (entry.lodIcon.visible) {
        entry.lodIcon.position.set(s.x, 45, s.y);
      }
    }

    // Remove dead/expired ship meshes
    for (const [id, entry] of this.shipVisuals.entries()) {
      if (!aliveNonFighters.has(id)) {
        this.shipLayer.remove(entry.model.root);
        this.shipLayer.remove(entry.selRing);
        this.shipLayer.remove(entry.orderLine);
        this.shipLayer.remove(entry.lodIcon);
        disposeObject3D(entry.model.root);
        entry.orderLine.geometry.dispose();
        entry.orderLineMat.dispose();
        this.shipVisuals.delete(id);
      }
    }

    // Update instanced starfighter pools (single draw call per fighter class!)
    for (const pool of this.fighterPools.values()) {
      pool.mesh.count = 0;
    }
    for (const [unitId, list] of fighterGroups.entries()) {
      const pool = this.getOrCreateFighterPool(unitId, list[0].faction);
      const count = Math.min(pool.capacity, list.length);
      for (let i = 0; i < count; i++) {
        const s = list[i];
        // Altitude separation so fighters pass clearly above or below warships
        const alt = s.alt + Math.sin(t * 2.2 + s.id * 1.7) * 5;
        const bank = Math.sin(t * 3.1 + s.id * 0.9) * 0.38;
        this.dummy.position.set(s.x, alt, s.y);
        this.dummy.rotation.order = 'YXZ';
        this.dummy.rotation.y = -s.angle;
        this.dummy.rotation.x = bank;
        this.dummy.rotation.z = Math.cos(t * 2.4 + s.id * 1.7) * 0.14;
        this.dummy.scale.setScalar(1);
        this.dummy.updateMatrix();
        pool.mesh.setMatrixAt(i, this.dummy.matrix);
      }
      pool.mesh.count = count;
      pool.mesh.instanceMatrix.needsUpdate = true;
    }

    // Build pooled camera-facing exhaust plasma ribbon trails behind ALL moving warships & fighters
    this.trailQuadCount = 0;
    const camX = this.camera.position.x;
    const camY = this.camera.position.y;
    const camZ = this.camera.position.z;
    for (const s of sim.ships) {
      const def = UNITS[s.unitId];
      if (!def || s.dyingTimer > 0) continue;
      if (s.faction === sim.enemyFaction && !s.identified && !sim.revealAll) continue;
      const speedMag = Math.hypot(s.vx, s.vy);
      if (speedMag < 5) continue;

      const isThan = s.faction === 'thanaric';
      const rCol = isThan ? 1.38 : 0.36;
      const gCol = isThan ? 0.68 : 1.05;
      const bCol = isThan ? 0.22 : 1.55;
      const boost = Math.min(1.25, 0.35 + (speedMag / Math.max(10, def.speed)) * 0.9);

      if (def.isStarfighter) {
        if (s.trail.length < 1) continue;
        const alt = s.alt + Math.sin(t * 2.2 + s.id * 1.7) * 5;
        const headX = s.x - Math.cos(s.angle) * (def.length * 0.48);
        const headZ = s.y - Math.sin(s.angle) * (def.length * 0.48);
        const pts = s.trail;
        const total = pts.length;
        for (let k = total - 1; k >= 0; k--) {
          const x0 = k === total - 1 ? headX : pts[k + 1].x;
          const z0 = k === total - 1 ? headZ : pts[k + 1].y;
          const x1 = pts[k].x;
          const z1 = pts[k].y;
          const a0 = ((k + 1) / total) * boost * 0.92;
          const a1 = (k / total) * boost * 0.92;
          const w0 = (1.6 + (k + 1) / total * 2.2) * (def.shipClass === 'bomber' ? 1.25 : 1.0);
          const w1 = (0.4 + k / total * 2.2) * (def.shipClass === 'bomber' ? 1.25 : 1.0);
          this.pushTrailQuad(x0, alt, z0, x1, alt, z1, w0, w1, rCol * a0, gCol * a0, bCol * a0, rCol * a1, gCol * a1, bCol * a1, camX, camY, camZ);
        }
      } else {
        const entry = this.shipVisuals.get(s.id);
        if (!entry || entry.model.engineNozzles.length === 0) continue;
        const yShip = entry.model.root.position.y;
        const cosA = Math.cos(s.angle);
        const sinA = Math.sin(s.angle);
        const pts = s.trail;
        const total = pts.length;

        // Every engine nozzle leaves its own crisp fading parallel exhaust stream!
        for (const noz of entry.model.engineNozzles) {
          const headX = s.x + noz.offset.x * cosA - noz.offset.z * sinA;
          const headZ = s.y + noz.offset.x * sinA + noz.offset.z * cosA;
          const headY = yShip + noz.offset.y;

          // Immediate slipstream tail even when ship just started accelerating
          if (total < 1) {
            const tailLen = noz.radius * 7.5 * boost;
            const x1 = headX - cosA * tailLen;
            const z1 = headZ - sinA * tailLen;
            this.pushTrailQuad(headX, headY, headZ, x1, headY, z1, noz.radius * 0.85, noz.radius * 0.12, rCol * boost, gCol * boost, bCol * boost, 0, 0, 0, camX, camY, camZ);
            continue;
          }

          const latOff = noz.offset.z;
          for (let k = total - 1; k >= 0; k--) {
            const p0 = k === total - 1 ? null : pts[k + 1];
            const p1 = pts[k];
            // Compute segment tangent perpendicular so parallel nozzles track curved turns cleanly
            const refA = p0 ? p0 : { x: s.x - cosA * (def.length * 0.46), y: s.y - sinA * (def.length * 0.46) };
            const dx = refA.x - p1.x;
            const dz = refA.y - p1.y;
            const dLen = Math.hypot(dx, dz);
            const perpX = dLen > 0.01 ? -dz / dLen : -sinA;
            const perpZ = dLen > 0.01 ? dx / dLen : cosA;

            const x0 = k === total - 1 ? headX : p0!.x + perpX * latOff;
            const z0 = k === total - 1 ? headZ : p0!.y + perpZ * latOff;
            const x1 = p1.x + perpX * latOff;
            const z1 = p1.y + perpZ * latOff;

            const f0 = (k + 1) / total;
            const f1 = k / total;
            const a0 = Math.pow(f0, 1.35) * boost * 0.72;
            const a1 = Math.pow(f1, 1.35) * boost * 0.72;
            const w0 = noz.radius * (0.28 + f0 * 0.78);
            const w1 = noz.radius * (0.28 + f1 * 0.78);
            this.pushTrailQuad(x0, headY, z0, x1, headY, z1, w0, w1, rCol * a0, gCol * a0, bCol * a0, rCol * a1, gCol * a1, bCol * a1, camX, camY, camZ);
          }
        }
      }
    }
    const trailGeo = this.trailMesh.geometry;
    trailGeo.setDrawRange(0, this.trailQuadCount * 6);
    (trailGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (trailGeo.attributes.color as THREE.BufferAttribute).needsUpdate = true;

    // Instanced projectiles
    const pCount = Math.min(MAX_PROJECTILES, sim.projectiles.length);
    for (let i = 0; i < pCount; i++) {
      const p = sim.projectiles[i];
      const w = WEAPONS[p.weaponId];
      const sc = p.interceptable ? 1.6 : w && w.damage > 40 ? 1.8 : 1.05;
      this.dummy.position.set(p.x, 4, p.y);
      this.dummy.rotation.set(0, -p.angle, 0);
      this.dummy.scale.set(sc * 1.4, sc * 0.72, sc * 0.72);
      this.dummy.updateMatrix();
      this.projMesh.setMatrixAt(i, this.dummy.matrix);
      this.tmpColor.set(p.color || '#ffb84d').multiplyScalar(1.42);
      this.projMesh.setColorAt(i, this.tmpColor);
    }
    this.projMesh.count = pCount;
    this.projMesh.instanceMatrix.needsUpdate = true;
    if (this.projMesh.instanceColor) this.projMesh.instanceColor.needsUpdate = true;

    // Instanced particles (explosions / sparks / plasma bursts with HDR peak flash)
    let ptIdx = 0;
    for (let i = 0; i < sim.particles.length && ptIdx < MAX_PARTICLES; i++) {
      const pt = sim.particles[i];
      if (!pt.active) continue;
      const lifeRatio = Math.max(0.05, pt.life / Math.max(0.01, pt.maxLife));
      const sz = Math.max(1.0, pt.size * (0.75 + (1 - lifeRatio) * 1.25));
      this.dummy.position.set(pt.x, 8 + (1 - lifeRatio) * 14, pt.y);
      this.dummy.rotation.set(t + i, i * 0.7, 0);
      this.dummy.scale.setScalar(sz);
      this.dummy.updateMatrix();
      this.partMesh.setMatrixAt(ptIdx, this.dummy.matrix);
      this.tmpColor.set(pt.color || '#ffaa44').multiplyScalar(0.55 + Math.pow(lifeRatio, 1.4) * 1.45);
      this.partMesh.setColorAt(ptIdx, this.tmpColor);
      ptIdx++;
    }
    this.partMesh.count = ptIdx;
    this.partMesh.instanceMatrix.needsUpdate = true;
    if (this.partMesh.instanceColor) this.partMesh.instanceColor.needsUpdate = true;

    // Instanced spinning debris chunks
    const dCount = Math.min(MAX_DEBRIS, sim.debris.length);
    for (let i = 0; i < dCount; i++) {
      const d = sim.debris[i];
      const lr = Math.max(0.1, d.life / Math.max(0.01, d.maxLife));
      this.dummy.position.set(d.x, (1 - lr) * -14, d.y);
      this.dummy.rotation.set(d.angle * 0.7, -d.angle, d.spin * t);
      this.dummy.scale.set(d.size * 1.35, d.size * 0.62, d.size * 0.95);
      this.dummy.updateMatrix();
      this.debrisMesh.setMatrixAt(i, this.dummy.matrix);
      this.tmpColor.set(d.color || '#525b68');
      this.debrisMesh.setColorAt(i, this.tmpColor);
    }
    this.debrisMesh.count = dCount;
    this.debrisMesh.instanceMatrix.needsUpdate = true;
    if (this.debrisMesh.instanceColor) this.debrisMesh.instanceColor.needsUpdate = true;

    // Dynamic beams (ion lances, supercannon, repair beams, shield tethers — HDR selective glow!)
    this.syncDynamicGroup(this.beamGroup, sim.beams.length, () => {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.92,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      });
      return new THREE.Mesh(this.beamCylGeo, mat);
    });
    sim.beams.forEach((b, i) => {
      const mesh = this.beamGroup.children[i] as THREE.Mesh;
      const dx = b.x2 - b.x1;
      const dy = b.y2 - b.y1;
      const len = Math.max(1, Math.hypot(dx, dy));
      const ang = Math.atan2(dy, dx);
      const fade = Math.max(0, b.life / Math.max(0.01, b.maxLife));
      mesh.position.set((b.x1 + b.x2) * 0.5, 6, (b.y1 + b.y2) * 0.5);
      mesh.rotation.set(0, -ang, 0);
      const rad = Math.max(1.2, b.width * (0.45 + fade * 0.75));
      mesh.scale.set(len, rad, rad);
      const mat = mesh.material as THREE.MeshBasicMaterial;
      mat.color.set(b.color).multiplyScalar(1.38);
      mat.opacity = Math.min(1, fade * 1.15);
    });

    // Dynamic expanding shockwave rings
    this.syncDynamicGroup(this.ringGroup, sim.rings.length, () => {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      return new THREE.Mesh(this.waveGeo, mat);
    });
    sim.rings.forEach((r, i) => {
      const mesh = this.ringGroup.children[i] as THREE.Mesh;
      const fade = Math.max(0, r.life / Math.max(0.01, r.maxLife));
      mesh.position.set(r.x, 4, r.y);
      mesh.scale.setScalar(Math.max(4, r.radius));
      const mat = mesh.material as THREE.MeshBasicMaterial;
      mat.color.set(r.color);
      mat.opacity = fade * 0.85;
    });

    // Dynamic order pings
    this.syncDynamicGroup(this.pingGroup, sim.orderPings.length, () => {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      return new THREE.Mesh(this.waveGeo, mat);
    });
    sim.orderPings.forEach((p, i) => {
      const mesh = this.pingGroup.children[i] as THREE.Mesh;
      const prog = 1 - Math.max(0, p.life / Math.max(0.01, p.maxLife));
      mesh.position.set(p.x, -1, p.y);
      mesh.scale.setScalar(12 + prog * 48);
      const mat = mesh.material as THREE.MeshBasicMaterial;
      mat.color.set(p.color);
      mat.opacity = (1 - prog) * 0.9;
    });

    // Supercannon charge-up telegraph glows
    const charges: { x: number; y: number; r: number }[] = [];
    for (const s of sim.ships) {
      if (s.dyingTimer > 0) continue;
      for (const tr of s.turrets) {
        if (tr.chargeTimer > 0) {
          const w = WEAPONS[tr.weaponId];
          if (w && w.chargeTime) {
            const p = 1 - tr.chargeTimer / w.chargeTime;
            const c = Math.cos(s.angle);
            const sn = Math.sin(s.angle);
            charges.push({
              x: s.x + tr.x * c - tr.y * sn,
              y: s.y + tr.x * sn + tr.y * c,
              r: 18 + p * 46,
            });
          }
        }
      }
    }
    this.syncDynamicGroup(this.chargeGroup, charges.length, () => {
      const mat = new THREE.SpriteMaterial({
        map: getRadialGlowTexture(),
        color: 0xffc84d,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      return new THREE.Sprite(mat);
    });
    charges.forEach((c, i) => {
      const sp = this.chargeGroup.children[i] as THREE.Sprite;
      sp.position.set(c.x, 8, c.y);
      sp.scale.setScalar(c.r);
    });

    // Render 3D scene through adjustable cinematic post-processing pipeline
    if (this.postPipeline) {
      this.postPipeline.setTime(t);
      try {
        this.postPipeline.composer.render();
      } catch (err) {
        console.error('BattleRenderer3D post render failed; falling back to direct render:', err);
        this.postPipeline.dispose();
        this.postPipeline = null;
        this.renderer.render(this.scene, this.camera);
      }
    } else {
      this.renderer.render(this.scene, this.camera);
    }

    // Draw crisp 2D screen-space overlay (health bars, target marks, drag selection box)
    this.drawOverlay(sim, drag);
  }

  private pushTrailQuad(
    x0: number, y0: number, z0: number,
    x1: number, y1: number, z1: number,
    w0: number, w1: number,
    r0: number, g0: number, b0: number,
    r1: number, g1: number, b1: number,
    camX: number, camY: number, camZ: number
  ): void {
    if (this.trailQuadCount >= MAX_TRAIL_QUADS) return;
    const dx = x1 - x0;
    const dy = y1 - y0;
    const dz = z1 - z0;
    const segLenSq = dx * dx + dy * dy + dz * dz;
    if (segLenSq < 0.25 || segLenSq > 260000) return;

    const mx = (x0 + x1) * 0.5;
    const my = (y0 + y1) * 0.5;
    const mz = (z0 + z1) * 0.5;
    const vx = camX - mx;
    const vy = camY - my;
    const vz = camZ - mz;

    // Cross(segDir, toCamera) gives camera-facing billboarded ribbon width vector
    let sx = dy * vz - dz * vy;
    let sy = dz * vx - dx * vz;
    let sz = dx * vy - dy * vx;
    const sl = Math.hypot(sx, sy, sz);
    if (sl < 1e-4) {
      sx = 0; sy = 1; sz = 0;
    } else {
      sx /= sl; sy /= sl; sz /= sl;
    }

    const base = this.trailQuadCount * 18;
    const p = this.trailPosArr;
    const c = this.trailColArr;

    const ax = x0 + sx * w0, ay = y0 + sy * w0, az = z0 + sz * w0;
    const bx = x0 - sx * w0, by = y0 - sy * w0, bz = z0 - sz * w0;
    const cx = x1 + sx * w1, cy = y1 + sy * w1, cz = z1 + sz * w1;
    const ex = x1 - sx * w1, ey = y1 - sy * w1, ez = z1 - sz * w1;

    // Triangle 1: A, B, C
    p[base] = ax; p[base + 1] = ay; p[base + 2] = az;
    p[base + 3] = bx; p[base + 4] = by; p[base + 5] = bz;
    p[base + 6] = cx; p[base + 7] = cy; p[base + 8] = cz;
    // Triangle 2: B, E, C
    p[base + 9] = bx; p[base + 10] = by; p[base + 11] = bz;
    p[base + 12] = ex; p[base + 13] = ey; p[base + 14] = ez;
    p[base + 15] = cx; p[base + 16] = cy; p[base + 17] = cz;

    c[base] = r0; c[base + 1] = g0; c[base + 2] = b0;
    c[base + 3] = r0; c[base + 4] = g0; c[base + 5] = b0;
    c[base + 6] = r1; c[base + 7] = g1; c[base + 8] = b1;
    c[base + 9] = r0; c[base + 10] = g0; c[base + 11] = b0;
    c[base + 12] = r1; c[base + 13] = g1; c[base + 14] = b1;
    c[base + 15] = r1; c[base + 16] = g1; c[base + 17] = b1;

    this.trailQuadCount++;
  }

  private syncDynamicGroup(group: THREE.Group, needed: number, createFn: () => THREE.Object3D): void {
    while (group.children.length < needed) {
      group.add(createFn());
    }
    for (let i = 0; i < group.children.length; i++) {
      group.children[i].visible = i < needed;
    }
  }

  private drawOverlay(sim: BattleSimulation, drag: DragRect | null): void {
    const ctx = this.overlayCtx;
    if (!ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pw = Math.floor(this.width * dpr);
    const ph = Math.floor(this.height * dpr);
    if (this.overlayCanvas.width !== pw || this.overlayCanvas.height !== ph) {
      this.overlayCanvas.width = pw;
      this.overlayCanvas.height = ph;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);
    if (sim.isDemo) return;

    // Helper: project a ground-plane point (wx, wz) onto the 2D overlay canvas
    const projectGround = (wx: number, wz: number): { x: number; y: number } | null => {
      this.tmpVec.set(wx, 0, wz);
      this.tmpVec.project(this.camera);
      if (this.tmpVec.z < -1 || this.tmpVec.z > 1) return null;
      return {
        x: (this.tmpVec.x * 0.5 + 0.5) * this.width,
        y: (-this.tmpVec.y * 0.5 + 0.5) * this.height,
      };
    };

    const drawGroundRing = (cx: number, cz: number, radius: number, stroke: string, dash: number[] = []) => {
      const segs = 44;
      ctx.save();
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 1.25;
      ctx.setLineDash(dash);
      ctx.beginPath();
      let started = false;
      for (let i = 0; i <= segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        const p = projectGround(cx + Math.cos(a) * radius, cz + Math.sin(a) * radius);
        if (!p) continue;
        if (!started) {
          ctx.moveTo(p.x, p.y);
          started = true;
        } else {
          ctx.lineTo(p.x, p.y);
        }
      }
      ctx.stroke();
      ctx.restore();
    };

    const drawGroundWedge = (
      cx: number, cz: number, radius: number, startAng: number, endAng: number,
      fill: string, stroke: string
    ) => {
      const center = projectGround(cx, cz);
      if (!center) return;
      const steps = 16;
      ctx.save();
      ctx.fillStyle = fill;
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(center.x, center.y);
      for (let i = 0; i <= steps; i++) {
        const a = startAng + (endAng - startAng) * (i / steps);
        const p = projectGround(cx + Math.cos(a) * radius, cz + Math.sin(a) * radius);
        if (p) ctx.lineTo(p.x, p.y);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    };

    // Draw weapon range rings & fire-arc wedges for SELECTED warships (cap at 5 ships to keep crisp)
    const selectedCap = sim.ships
      .filter((s) => s.selected && s.faction === sim.playerFaction && s.dyingTimer <= 0 && !UNITS[s.unitId].isStarfighter)
      .slice(0, 5);
    for (const s of selectedCap) {
      const def = UNITS[s.unitId];
      let maxRange = 0;
      let hasSpinal = false;
      let hasBroadside = false;
      for (const hp of def.hardpoints) {
        const w = WEAPONS[hp.weaponId];
        if (!w) continue;
        if (w.range > maxRange) maxRange = w.range;
        if (w.kind === 'supercannon' || hp.arc <= 90) hasSpinal = true;
        if (Math.abs(hp.y) >= 10 && hp.arc <= 250) hasBroadside = true;
      }
      if (maxRange > 0) {
        // Primary weapon range ring
        drawGroundRing(s.x, s.y, maxRange, 'rgba(56, 189, 248, 0.34)', [8, 6]);
        // Sensor sight ring (subtle violet)
        drawGroundRing(s.x, s.y, def.sensorRange, 'rgba(167, 139, 250, 0.22)', [3, 6]);

        const deg = Math.PI / 180;
        // Forward spinal weapon cone
        if (hasSpinal) {
          drawGroundWedge(
            s.x, s.y, maxRange,
            s.angle - 28 * deg, s.angle + 28 * deg,
            'rgba(251, 191, 36, 0.08)', 'rgba(251, 191, 36, 0.42)'
          );
        }
        // Port & Starboard broadside fire arcs
        if (hasBroadside || def.shipClass === 'capital' || def.shipClass === 'cruiser') {
          drawGroundWedge(
            s.x, s.y, maxRange * 0.85,
            s.angle + 35 * deg, s.angle + 145 * deg,
            'rgba(56, 189, 248, 0.065)', 'rgba(56, 189, 248, 0.28)'
          );
          drawGroundWedge(
            s.x, s.y, maxRange * 0.85,
            s.angle - 145 * deg, s.angle - 35 * deg,
            'rgba(56, 189, 248, 0.065)', 'rgba(56, 189, 248, 0.28)'
          );
        }
        // Aft blind-spot / vulnerable rear engine wedge
        drawGroundWedge(
          s.x, s.y, Math.min(260, def.radius * 4.5),
          s.angle + 145 * deg, s.angle + 215 * deg,
          'rgba(248, 113, 113, 0.11)', 'rgba(248, 113, 113, 0.38)'
        );
      }
    }

    // Crisp shield/armor/hull micro-bars AND Unknown Radar Contacts
    const showAllBars = this.distance < 2400;
    for (const s of sim.ships) {
      if (s.dyingTimer > 0) continue;
      if (s.faction === sim.enemyFaction && !s.detected && !sim.revealAll) continue;
      const def = UNITS[s.unitId];
      if (!def) continue;

      // Unknown radar contact diamond (detected by long-range sensors, not yet identified by scouts)
      if (s.faction === sim.enemyFaction && !s.identified && !sim.revealAll) {
        if (def.isStarfighter) continue;
        this.tmpVec.set(s.x, 22, s.y);
        this.tmpVec.project(this.camera);
        if (this.tmpVec.z < -1 || this.tmpVec.z > 1) continue;
        const cx = (this.tmpVec.x * 0.5 + 0.5) * this.width;
        const cy = (-this.tmpVec.y * 0.5 + 0.5) * this.height;
        if (cx < -30 || cx > this.width + 30 || cy < -30 || cy > this.height + 30) continue;
        ctx.save();
        ctx.strokeStyle = 'rgba(251, 146, 60, 0.9)';
        ctx.fillStyle = 'rgba(124, 45, 18, 0.45)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(cx, cy - 11);
        ctx.lineTo(cx + 11, cy);
        ctx.lineTo(cx, cy + 11);
        ctx.lineTo(cx - 11, cy);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#fed7aa';
        ctx.font = 'bold 11px ui-monospace, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('?', cx, cy + 0.5);
        ctx.restore();
        continue;
      }

      if (def.isStarfighter) {
        if (s.rearming) {
          this.tmpVec.set(s.x, s.alt + 14, s.y);
          this.tmpVec.project(this.camera);
          if (this.tmpVec.z >= -1 && this.tmpVec.z <= 1) {
            const rx = (this.tmpVec.x * 0.5 + 0.5) * this.width;
            const ry = (-this.tmpVec.y * 0.5 + 0.5) * this.height;
            ctx.fillStyle = '#fde68a';
            ctx.font = 'bold 9px ui-monospace, monospace';
            ctx.textAlign = 'center';
            ctx.fillText('REARM', rx, ry);
          }
        }
        continue;
      }

      const damaged =
        s.hull < s.maxHull * 0.99 ||
        s.armor < s.maxArmor * 0.99 ||
        (s.maxShield > 0 && s.shield < s.maxShield * 0.99);
      if (!s.selected && !damaged && !showAllBars && !s.markedTimer && !s.crossingTStatus && s.retreatTimer <= 0) continue;

      this.tmpVec.set(s.x, def.shipClass === 'base' ? 92 : def.shipClass === 'capital' ? 54 : 34, s.y);
      this.tmpVec.project(this.camera);
      if (this.tmpVec.z < -1 || this.tmpVec.z > 1) continue;
      const sx = (this.tmpVec.x * 0.5 + 0.5) * this.width;
      const sy = (-this.tmpVec.y * 0.5 + 0.5) * this.height;
      if (sx < -60 || sx > this.width + 60 || sy < -60 || sy > this.height + 60) continue;

      const bw = Math.max(28, Math.min(68, def.radius * (540 / Math.max(420, this.distance))));
      const bx = sx - bw / 2;
      const by = sy - 10;
      const barH = s.maxShield > 0 ? 10 : 7;

      ctx.fillStyle = 'rgba(4, 8, 16, 0.8)';
      ctx.fillRect(bx - 1, by - 1, bw + 2, barH + 1);
      let yy = by;
      if (s.maxShield > 0) {
        ctx.fillStyle = s.faction === 'thanaric' ? '#f59e0b' : '#38bdf8';
        ctx.fillRect(bx, yy, bw * Math.max(0, s.shield / s.maxShield), 2.5);
        yy += 3;
      }
      ctx.fillStyle = '#eab308';
      ctx.fillRect(bx, yy, bw * Math.max(0, s.armor / Math.max(1, s.maxArmor)), 2.5);
      yy += 3;
      const hr = Math.max(0, s.hull / Math.max(1, s.maxHull));
      ctx.fillStyle = hr > 0.5 ? '#22c55e' : hr > 0.25 ? '#f59e0b' : '#ef4444';
      ctx.fillRect(bx, yy, bw * hr, 2.5);

      if (s.markedTimer > 0) {
        ctx.strokeStyle = '#f87171';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(sx, sy + 6, 12, 0, Math.PI * 2);
        ctx.stroke();
      }
      if (s.crossingTStatus === 'crossing' && s.faction === sim.playerFaction) {
        ctx.fillStyle = '#4ade80';
        ctx.font = 'bold 9px ui-monospace, monospace';
        ctx.textAlign = 'center';
        ctx.fillText('CROSSING T', sx, by - 5);
      } else if (s.retreatTimer > 0) {
        ctx.fillStyle = '#c4b5fd';
        ctx.font = 'bold 9px ui-monospace, monospace';
        ctx.textAlign = 'center';
        ctx.fillText(`RETREAT ${s.retreatTimer.toFixed(0)}s`, sx, by - 5);
      }
    }

    // Left-drag tactical selection marquee rectangle
    if (drag) {
      const rx = Math.min(drag.x1, drag.x2);
      const ry = Math.min(drag.y1, drag.y2);
      const rw = Math.abs(drag.x2 - drag.x1);
      const rh = Math.abs(drag.y2 - drag.y1);
      ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
      ctx.strokeStyle = 'rgba(125, 211, 252, 0.88)';
      ctx.lineWidth = 1.5;
      ctx.fillRect(rx, ry, rw, rh);
      ctx.strokeRect(rx, ry, rw, rh);
    }
  }

  public dispose(): void {
    this.disposed = true;
    this.unsubscribeGfx?.();
    this.unsubscribeGfx = null;
    this.resizeObserver.disconnect();
    this.clearDynamicShips();
    for (const pool of this.fighterPools.values()) {
      this.shipLayer.remove(pool.mesh);
      pool.mesh.geometry.dispose();
      const mats = Array.isArray(pool.mesh.material) ? pool.mesh.material : [pool.mesh.material];
      mats.forEach((m) => m.dispose());
    }
    this.fighterPools.clear();
    disposeObject3D(this.backdropGroup);
    disposeObject3D(this.beamGroup);
    disposeObject3D(this.ringGroup);
    disposeObject3D(this.pingGroup);
    disposeObject3D(this.chargeGroup);
    this.projMesh.geometry.dispose();
    (this.projMesh.material as THREE.Material).dispose();
    this.partMesh.geometry.dispose();
    (this.partMesh.material as THREE.Material).dispose();
    this.debrisMesh.geometry.dispose();
    (this.debrisMesh.material as THREE.Material).dispose();
    this.selRingGeo.dispose();
    this.beamCylGeo.dispose();
    this.waveGeo.dispose();
    this.envTex.dispose();
    this.postPipeline?.dispose();
    this.postPipeline = null;
    releaseWebGLContext(this.renderer);
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
    if (this.overlayCanvas.parentNode === this.container) {
      this.container.removeChild(this.overlayCanvas);
    }
  }
}
