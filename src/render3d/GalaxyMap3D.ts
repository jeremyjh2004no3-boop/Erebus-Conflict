import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { CampaignState, FactionId, SectorDef } from '../data/types';
import { computeTravelDurationFromDistance } from '../data/economyConfig';
import { GALAXY_SECTORS, getSectorDistance, getSectorSystemPos, getSunSafeLanePoints, SECTOR_BY_ID } from '../data/galaxy';
import { getMoonsForSector, MOON_TYPE_META } from '../data/moons';
import { canMoveFleetAlongLane, computeFleetSiegeSpeedMult } from '../engine/rules';
import { generateMoonTextureSet, generatePlanetTextureSet, type PlanetArchetype } from './proceduralTextures';
import { buildGalaxyFleetCluster } from './shipModels';
import { loadGraphicsSettings, subscribeGraphicsSettings, type GraphicsSettings } from './graphicsSettings';
import {
  afterDraw,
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
  loadSavedQuality,
  type CinematicPostBundle,
  type OrbitingMoonRef,
} from './threeCore';

export type ZoomTier = 'system' | 'sector' | 'closeup';

export interface GalaxyProjectedLabel {
  id: string;
  x: number;
  y: number;
  visible: boolean;
  explored: boolean;
  name: string;
  income: number;
  slotsUsed: number;
  slotsTotal: number;
  playerShips: number;
  enemyShips: number;
  isSelected: boolean;
  isMoveTarget: boolean;
  moonCount: number;
  ownedMoons: number;
  hasRaidedMoon: boolean;
  incomingEnemy: boolean;
  etaSeconds: number | null;
  isBesieged: boolean;
  siegeProgress: number;
  siegeEtaSec: number | null;
  blockedReason: string | null;
}

export interface GalaxyMapCallbacks {
  onSectorClick: (sectorId: string) => void;
  onSectorDoubleClick?: (sectorId: string) => void;
  onSectorRightClick?: (sectorId: string) => void;
  onMoonClick?: (moonId: string, parentSectorId: string) => void;
  onFleetClick?: (fleetId: string) => void;
  onLabelsUpdate: (labels: GalaxyProjectedLabel[]) => void;
  onZoomTierChange?: (tier: ZoomTier) => void;
  onError?: (message: string | null) => void;
}

interface MoonVisualRef extends OrbitingMoonRef {
  moonId: string;
  parentSectorId: string;
  ownerRing: THREE.Mesh;
  ownerRingMat: THREE.MeshBasicMaterial;
  hitMesh: THREE.Mesh;
}

function getSectorArchetype(sector: SectorDef): {
  archetype: PlanetArchetype;
  hasRing: boolean;
  dualRing?: boolean;
  hasStorm?: boolean;
  radius: number;
} {
  switch (sector.id) {
    case 'thanaric_prime':
      return { archetype: 'fortified_world', hasRing: false, radius: 3.1 };
    case 'vantex_prime':
      return { archetype: 'industrial_world', hasRing: false, radius: 3.1 };
    case 'erebus_core':
      return { archetype: 'black_hole', hasRing: false, radius: 2.55 };
    case 'obsidian_maw':
      return { archetype: 'broken_planet', hasRing: false, radius: 2.7 };
    case 'helios_drift':
      return { archetype: 'star', hasRing: false, radius: 3.2 };
    case 'kestrel_belt':
      return { archetype: 'asteroid_belt', hasRing: false, radius: 1.5 };
    case 'iron_gate':
    case 'cobalt_rift':
      return { archetype: 'gas_giant', hasRing: true, dualRing: true, hasStorm: true, radius: 2.85 };
    case 'typhon_reach':
      return { archetype: 'gas_giant', hasRing: true, dualRing: true, hasStorm: true, radius: 3.05 };
    case 'voss_relay':
      return { archetype: 'ice_world', hasRing: true, dualRing: true, radius: 2.55 };
    case 'cygnus_rim':
    case 'solaris_wells':
    case 'drift_anchor':
    case 'aurel_shoals':
    case 'frost_veil':
    case 'zenith_shelf':
    case 'pale_spire':
    case 'stratus_array':
    case 'pelagic_yard':
    case 'halcyon_dock':
      return { archetype: 'ice_world', hasRing: false, radius: 2.25 };
    case 'boreal_crown':
    case 'khor_gate':
    case 'drift_corona':
    case 'sable_mire':
    case 'cerulean_arch':
    case 'hyperion_gate':
      return { archetype: 'gas_giant', hasRing: true, dualRing: true, hasStorm: true, radius: 2.95 };
    case 'cinder_spire':
    case 'marrow_vault':
    case 'orion_trench':
    case 'ember_cradle':
    case 'abyssal_shelf':
      return { archetype: 'broken_planet', hasRing: false, radius: 2.55 };
    case 'valerion_forge':
    case 'rust_haven':
    case 'kepler_ridge':
      return { archetype: 'industrial_world', hasRing: false, radius: 2.65 };
    case 'scarlet_bastion':
      return { archetype: 'fortified_world', hasRing: false, radius: 2.6 };
    case 'talon_drift':
    case 'stygian_belt':
    case 'quartz_chain':
      return { archetype: 'asteroid_belt', hasRing: false, radius: 1.55 };
    case 'eclipse_basin':
    case 'kestrel_well':
      return { archetype: 'ice_world', hasRing: true, dualRing: false, radius: 2.45 };
    default:
      return { archetype: 'desert_world', hasRing: false, radius: 2.35 };
  }
}

export function sectorToWorld(s: SectorDef): THREE.Vector3 {
  const p = getSectorSystemPos(s.id);
  return new THREE.Vector3(p.x, p.y, p.z);
}

interface SectorNodeRig {
  sector: SectorDef;
  group: THREE.Group;
  hitMesh: THREE.Mesh;
  planetGroup: THREE.Group;
  ownerRing: THREE.Mesh;
  ownerRingMat: THREE.MeshBasicMaterial;
  selectRing: THREE.Mesh;
  moveRing: THREE.Mesh;
  captureArc: THREE.Mesh;
  fogGroup: THREE.Group;
  structuresGroup: THREE.Group;
  structureKey: string;
  orbitRing?: THREE.Object3D;
  cloudMesh?: THREE.Mesh;
  sunMat?: THREE.ShaderMaterial;
  bhUpdate?: (t: number) => void;
  moons: MoonVisualRef[];
  radius: number;
  position: THREE.Vector3;
  lastExplored: boolean | null;
}

interface LaneRig {
  a: string;
  b: string;
  curve: THREE.CatmullRomCurve3;
  tubeMat: THREE.MeshBasicMaterial;
  pulses: THREE.Mesh[];
  phaseOffset: number;
}

interface FleetMarkerRig {
  group: THREE.Group;
  hitMesh: THREE.Mesh;
  warpGlow: THREE.Sprite;
  faction: FactionId;
  countKey: number;
}

interface ArrivalShockwave {
  ring: THREE.Mesh;
  ringMat: THREE.MeshBasicMaterial;
  flash: THREE.Sprite;
  flashMat: THREE.SpriteMaterial;
  age: number;
  duration: number;
}

const MAX_WARP_PARTICLES = 420;
const DEFAULT_CAM_POS = new THREE.Vector3(0, 690, 1080);
const DEFAULT_TARGET = new THREE.Vector3(0, 0, 12);

export class GalaxyMap3D {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private postPipeline: CinematicPostBundle | null = null;
  private gfxSettings: GraphicsSettings = loadGraphicsSettings();
  private unsubscribeGfx: (() => void) | null = null;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private envTex: THREE.Texture;
  private isSoftwareGl: boolean;

  private centralSunMat: THREE.ShaderMaterial | null = null;
  private nodes = new Map<string, SectorNodeRig>();
  private pickables: THREE.Object3D[] = [];
  private moonPickables: THREE.Object3D[] = [];
  private fleetPickables: THREE.Object3D[] = [];
  private lanes: LaneRig[] = [];
  private laneCurveMap = new Map<string, THREE.CatmullRomCurve3>();
  private fleetMarkers = new Map<string, FleetMarkerRig>();
  private fleetPrevDest = new Map<string, string | null>();
  private fleetGroup = new THREE.Group();
  private previewRouteMesh: THREE.Mesh | null = null;

  // Warp trail particle ring buffer
  private warpPoints!: THREE.Points;
  private warpPosArr = new Float32Array(MAX_WARP_PARTICLES * 3);
  private warpColArr = new Float32Array(MAX_WARP_PARTICLES * 3);
  private warpVelArr = new Float32Array(MAX_WARP_PARTICLES * 3);
  private warpAgeArr = new Float32Array(MAX_WARP_PARTICLES);
  private warpLifeArr = new Float32Array(MAX_WARP_PARTICLES);
  private warpBaseCol = new Float32Array(MAX_WARP_PARTICLES * 3);
  private warpCursor = 0;
  private warpSpawnAccum = 0;

  // Expanding arrival shockwaves
  private shockwaves: ArrivalShockwave[] = [];
  private shockwaveGeo = new THREE.RingGeometry(1.0, 1.38, 48);

  // Scratch vectors to avoid per-frame allocations
  private scratchPos = new THREE.Vector3();
  private scratchTan = new THREE.Vector3();
  private scratchFwd = new THREE.Vector3();
  private scratchRight = new THREE.Vector3();
  private scratchPan = new THREE.Vector3();
  private scratchLabel = new THREE.Vector3();
  private heldKeys = new Set<string>();
  private lastLoopTime = 0;
  private lastLabelTime = 0;
  private labelsDirty = true;

  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private downPos = { x: 0, y: 0 };
  private campaign: CampaignState;
  private targetingFleetId: string | null = null;
  private previewTargetSectorId: string | null = null;
  private lastZoomTier: ZoomTier = 'system';

  private onSectorClick: (sectorId: string) => void;
  private onSectorDoubleClick?: (sectorId: string) => void;
  private onSectorRightClick?: (sectorId: string) => void;
  private onMoonClick?: (moonId: string, parentSectorId: string) => void;
  private onFleetClick?: (fleetId: string) => void;
  private onLabelsUpdate: (labels: GalaxyProjectedLabel[]) => void;
  private onZoomTierChange?: (tier: ZoomTier) => void;
  private onError?: (message: string | null) => void;

  private flyTargetPos: THREE.Vector3 | null = null;
  private flyTargetLook: THREE.Vector3 | null = null;
  private raf = 0;
  private disposed = false;
  private contextLost = false;
  private timers: number[] = [];
  private resizeObserver: ResizeObserver;
  private startTime: number | null = null;
  private lastCamValidPos = DEFAULT_CAM_POS.clone();

  constructor(
    container: HTMLElement,
    campaign: CampaignState,
    callbacks: GalaxyMapCallbacks
  ) {
    this.container = container;
    this.campaign = campaign;
    this.onSectorClick = callbacks.onSectorClick;
    this.onSectorDoubleClick = callbacks.onSectorDoubleClick;
    this.onSectorRightClick = callbacks.onSectorRightClick;
    this.onMoonClick = callbacks.onMoonClick;
    this.onFleetClick = callbacks.onFleetClick;
    this.onLabelsUpdate = callbacks.onLabelsUpdate;
    this.onZoomTierChange = callbacks.onZoomTierChange;
    this.onError = callbacks.onError;

    const quality = loadSavedQuality();
    const bundle = createThreeRenderer(quality, false);
    this.renderer = bundle.renderer;
    this.isSoftwareGl = bundle.isSoftwareGl;

    const rect = container.getBoundingClientRect();
    const width = Math.max(1, Math.floor(rect.width || container.clientWidth || window.innerWidth - 340));
    const height = Math.max(1, Math.floor(rect.height || container.clientHeight || window.innerHeight - 52));
    this.renderer.setSize(width, height, false);
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.display = 'block';
    container.innerHTML = '';
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x04070e);
    this.envTex = createStudioEnvironment(this.renderer);
    this.scene.environment = this.envTex;
    this.scene.environmentIntensity = 0.22;

    this.camera = new THREE.PerspectiveCamera(42, width / Math.max(1, height), 1.5, 6800);
    this.camera.position.copy(DEFAULT_CAM_POS);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.dampingFactor = 0.07;
    this.controls.minPolarAngle = 0.14;
    this.controls.maxPolarAngle = 1.38;
    this.controls.minDistance = 12;
    this.controls.maxDistance = 2400;
    this.controls.target.copy(DEFAULT_TARGET);
    this.controls.addEventListener('start', () => {
      this.flyTargetPos = null;
      this.flyTargetLook = null;
      this.labelsDirty = true;
    });
    this.controls.addEventListener('change', () => {
      this.labelsDirty = true;
    });

    // Central star lighting + calm rim light so planets & moons show crisp terminators
    this.scene.add(new THREE.HemisphereLight(0x88b5e8, 0x161218, 0.72));
    const starLight = new THREE.PointLight(0xffe9c2, 3.2, 1950, 0.30);
    starLight.position.set(0, 8, 0);
    this.scene.add(starLight);
    const key = new THREE.DirectionalLight(0xf6ead2, 1.05);
    key.position.set(160, 260, 140);
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0x52a6dc, 0.48);
    rim.position.set(-220, 90, -180);
    this.scene.add(rim);

    // Vast deep-space starfield & galactic system dust plane enclosing all 46 worlds
    this.scene.add(createStarfield(quality === 'low' ? 1100 : 2100, 1180, 2950, 3.8, 2025, 0xd8e6ff));
    this.scene.add(createStarfield(640, 1320, 3150, 4.9, 8191, 0xffd7a8));
    this.buildCentralStarAndDust();

    this.buildSectors();
    this.buildHyperlanes();
    this.initWarpParticles();
    this.scene.add(this.fleetGroup);

    if (!this.isSoftwareGl && quality !== 'low') {
      try {
        this.postPipeline = createPostPipeline(
          this.renderer,
          this.scene,
          this.camera,
          width,
          height,
          this.gfxSettings
        );
      } catch (err) {
        console.error('GalaxyMap3D post pipeline init failed; falling back to direct render:', err);
        this.postPipeline = null;
      }
    }

    this.unsubscribeGfx = subscribeGraphicsSettings((next) => {
      this.gfxSettings = next;
      this.renderer.toneMappingExposure = next.exposure;
      if (this.postPipeline) {
        this.postPipeline.updateSettings(next);
      }
    });

    const dom = this.renderer.domElement;
    dom.addEventListener('pointerdown', this.handlePointerDown);
    dom.addEventListener('pointerup', this.handlePointerUp);
    dom.addEventListener('dblclick', this.handleDoubleClick);
    dom.addEventListener('contextmenu', this.handleContextMenu);
    dom.addEventListener('webglcontextlost', this.handleContextLost);
    dom.addEventListener('webglcontextrestored', this.handleContextRestored);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.clearHeldKeys);
    document.addEventListener('visibilitychange', this.clearHeldKeys);

    this.resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry || this.disposed) return;
      const nw = Math.floor(entry.contentRect.width);
      const nh = Math.floor(entry.contentRect.height);
      if (nw <= 0 || nh <= 0) return;
      this.camera.aspect = nw / nh;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(nw, nh, false);
      if (this.postPipeline) {
        this.postPipeline.setSize(nw, nh);
      }
      if (!this.contextLost) {
        this.renderFrame();
        this.projectLabels();
      }
    });
    this.resizeObserver.observe(container);

    this.syncCampaign(campaign);
    this.renderFrame();
    this.projectLabels();
    this.raf = requestAnimationFrame(this.loop);
  }

  private buildCentralStarAndDust(): void {
    // One luminous central star anchoring the entire Erebus star system
    const glowTex = getRadialGlowTexture();
    this.centralSunMat = createSunShaderMaterial(0xfff4c8, 0xff8c2b, 1.5);
    const starMesh = new THREE.Mesh(new THREE.SphereGeometry(14.5, 40, 32), this.centralSunMat);
    starMesh.position.set(0, 0, 0);
    this.scene.add(starMesh);

    const corona = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glowTex,
        color: 0xffc66e,
        transparent: true,
        opacity: 0.62,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    corona.scale.setScalar(72);
    this.scene.add(corona);

    // Subtle concentric orbital reference rings around the central star
    for (const r of [85, 165, 250, 315]) {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(r - 0.35, r + 0.35, 128),
        new THREE.MeshBasicMaterial({
          color: 0x3b587a,
          transparent: true,
          opacity: 0.16,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.y = -34;
      this.scene.add(ring);
    }

    // Soft nebula pools beneath each planet hub
    const softTex = getSoftCircleTexture();
    for (const s of GALAXY_SECTORS) {
      const pos = sectorToWorld(s);
      const col = new THREE.Color().setHSL(s.planetHue / 360, 0.55, 0.34);
      const sp = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: softTex,
          color: col,
          transparent: true,
          opacity: s.richness === 'high' ? 0.10 : 0.06,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      sp.position.set(pos.x, pos.y - 6, pos.z);
      sp.scale.setScalar(s.richness === 'high' ? 76 : 54);
      this.scene.add(sp);
    }

    // Wide outer asteroid & ice-debris belts framing the vast system
    const innerDust = createInstancedAsteroidBelt(130, 210, 18, 6.5, 0x6b778a, 0.45, 1.35, 5150);
    innerDust.position.y = -18;
    this.scene.add(innerDust);
    const outerIceBelt = createInstancedAsteroidBelt(160, 338, 22, 9.0, 0x6b8aa6, 0.55, 1.65, 9021);
    outerIceBelt.position.y = -24;
    this.scene.add(outerIceBelt);
  }

  private buildSectors(): void {
    const fogTex = getSoftCircleTexture();
    const glowTex = getRadialGlowTexture();
    const anisotropy = this.renderer.capabilities.getMaxAnisotropy();

    GALAXY_SECTORS.forEach((s, idx) => {
      const pos = sectorToWorld(s);
      const { archetype, hasRing, dualRing, hasStorm, radius } = getSectorArchetype(s);

      const group = new THREE.Group();
      group.position.copy(pos);

      const planetGroup = new THREE.Group();
      group.add(planetGroup);

      let sunMat: THREE.ShaderMaterial | undefined;
      let bhUpdate: ((t: number) => void) | undefined;
      let cloudMesh: THREE.Mesh | undefined;
      let orbitRing: THREE.Object3D | undefined;

      if (archetype === 'black_hole') {
        const bh = createBlackHoleGroup(radius * 0.85);
        planetGroup.add(bh.group);
        bhUpdate = bh.update;
      } else if (archetype === 'star') {
        sunMat = createSunShaderMaterial(0xfff1b8, 0xff8022, 1.38);
        const sun = new THREE.Mesh(new THREE.SphereGeometry(radius, 32, 32), sunMat);
        planetGroup.add(sun);
        const corona = new THREE.Sprite(
          new THREE.SpriteMaterial({
            map: glowTex,
            color: 0xffb347,
            transparent: true,
            opacity: 0.42,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          })
        );
        corona.scale.setScalar(radius * 3.8);
        planetGroup.add(corona);
        const light = new THREE.PointLight(0xffcb80, 12, 42, 1.5);
        planetGroup.add(light);
      } else {
        const tex = generatePlanetTextureSet(archetype, s.planetHue, 1000 + idx * 173, hasRing, anisotropy);
        const mat = new THREE.MeshStandardMaterial({
          map: tex.colorMap,
          bumpMap: tex.bumpMap,
          bumpScale: archetype === 'gas_giant' ? 0.08 : 0.25,
          roughness: archetype === 'ice_world' ? 0.62 : 0.86,
          metalness: archetype === 'fortified_world' || archetype === 'industrial_world' ? 0.14 : 0.02,
          ...(tex.emissiveMap
            ? {
                emissive: new THREE.Color(0xffffff),
                emissiveMap: tex.emissiveMap,
                emissiveIntensity: archetype === 'broken_planet' ? 0.95 : 0.65,
              }
            : {}),
        });
        const sphere = new THREE.Mesh(new THREE.SphereGeometry(radius, 32, 24), mat);
        planetGroup.add(sphere);

        if (tex.cloudMap) {
          cloudMesh = new THREE.Mesh(
            new THREE.SphereGeometry(radius * 1.025, 28, 20),
            new THREE.MeshStandardMaterial({
              map: tex.cloudMap,
              transparent: true,
              opacity: 0.56,
              roughness: 0.92,
              metalness: 0.0,
              depthWrite: false,
            })
          );
          planetGroup.add(cloudMesh);
        }

        // Subtle cyclonic storm eye overlay on gas giants (from 3d-planet.html)
        if (hasStorm) {
          const stormSprite = new THREE.Sprite(
            new THREE.SpriteMaterial({
              map: getStormEyeTexture(),
              transparent: true,
              opacity: 0.72,
              depthWrite: false,
            })
          );
          stormSprite.position.set(radius * 0.62, -radius * 0.22, radius * 0.82);
          stormSprite.scale.set(radius * 0.92, radius * 0.45, 1);
          planetGroup.add(stormSprite);
        }

        // Atmosphere Fresnel rim glow (softened to eliminate washout)
        const atmoColor =
          archetype === 'fortified_world'
            ? 0xe87b48
            : archetype === 'industrial_world'
            ? 0x3ba8dc
            : archetype === 'broken_planet'
            ? 0x9b5de5
            : new THREE.Color().setHSL(s.planetHue / 360, 0.55, 0.54).getHex();
        planetGroup.add(createAtmosphereMesh(radius, atmoColor, 0.44, 3.6));

        // Unique landmarks per prompt A
        if (archetype === 'fortified_world') {
          // Aurelia Citadel armored planetary ring + bastion spires
          const bastionRing = new THREE.Group();
          const torus = new THREE.Mesh(
            new THREE.TorusGeometry(radius * 1.48, 0.19, 8, 40),
            new THREE.MeshStandardMaterial({ color: 0x647080, metalness: 0.78, roughness: 0.35 })
          );
          torus.rotation.x = Math.PI / 2;
          bastionRing.add(torus);
          for (let i = 0; i < 6; i++) {
            const a = (i / 6) * Math.PI * 2;
            const node = new THREE.Mesh(
              new THREE.BoxGeometry(0.55, 0.35, 0.55),
              new THREE.MeshStandardMaterial({ color: 0x992522, metalness: 0.6, roughness: 0.4 })
            );
            node.position.set(Math.cos(a) * radius * 1.48, 0, Math.sin(a) * radius * 1.48);
            bastionRing.add(node);
          }
          planetGroup.add(bastionRing);
          orbitRing = bastionRing;
        } else if (archetype === 'industrial_world') {
          // Jungseol Anchor clean rotating orbital shipyard ring
          const yardRing = new THREE.Group();
          const r1 = new THREE.Mesh(
            new THREE.TorusGeometry(radius * 1.54, 0.16, 8, 44),
            new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.55, roughness: 0.32 })
          );
          r1.rotation.x = Math.PI / 2;
          yardRing.add(r1);
          const r2 = new THREE.Mesh(
            new THREE.TorusGeometry(radius * 1.4, 0.06, 6, 44),
            new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
          );
          r2.rotation.x = Math.PI / 2;
          yardRing.add(r2);
          for (let i = 0; i < 4; i++) {
            const a = (i / 4) * Math.PI * 2;
            const bay = new THREE.Mesh(
              new THREE.BoxGeometry(0.95, 0.34, 0.42),
              new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.72, roughness: 0.36 })
            );
            bay.position.set(Math.cos(a) * radius * 1.54, 0, Math.sin(a) * radius * 1.54);
            bay.rotation.y = -a;
            yardRing.add(bay);
          }
          planetGroup.add(yardRing);
          orbitRing = yardRing;
        } else if (archetype === 'broken_planet') {
          // Shattered orbiting debris shards around Obsidian Maw
          const shards = createInstancedAsteroidBelt(46, radius * 1.65, 1.35, 1.1, 0x3a2d4a, 0.18, 0.48, 4242);
          planetGroup.add(shards);
          orbitRing = shards;
        } else if (archetype === 'asteroid_belt') {
          // Dense Kestrel Belt asteroid ring
          const belt = createInstancedAsteroidBelt(115, radius * 2.35, 2.2, 0.9, 0x8f7a65, 0.14, 0.44, 1777);
          planetGroup.add(belt);
          orbitRing = belt;
        }

        // Planetary ice/dust dual-band rings for Gas Giants & Ice Giants (Gautalus inspired)
        if (hasRing && tex.ringMap) {
          const innerR = radius * 1.32;
          const outerR = dualRing ? radius * 2.18 : radius * 1.98;
          const rGeo = new THREE.RingGeometry(innerR, outerR, 72);
          const posAttr = rGeo.attributes.position;
          const uvAttr = rGeo.attributes.uv;
          for (let i = 0; i < posAttr.count; i++) {
            const x = posAttr.getX(i);
            const y = posAttr.getY(i);
            const r = Math.hypot(x, y);
            uvAttr.setXY(i, (r - innerR) / (outerR - innerR), 0.5);
          }
          const ring = new THREE.Mesh(
            rGeo,
            new THREE.MeshBasicMaterial({
              map: tex.ringMap,
              side: THREE.DoubleSide,
              transparent: true,
              opacity: 0.68,
              depthWrite: false,
            })
          );
          ring.rotation.x = Math.PI * 0.43;
          ring.rotation.y = 0.24;
          planetGroup.add(ring);

          if (dualRing) {
            const outerInnerR = radius * 2.3;
            const outerOuterR = radius * 2.66;
            const outerGeo = new THREE.RingGeometry(outerInnerR, outerOuterR, 72);
            const oPos = outerGeo.attributes.position;
            const oUv = outerGeo.attributes.uv;
            for (let i = 0; i < oPos.count; i++) {
              const r = Math.hypot(oPos.getX(i), oPos.getY(i));
              oUv.setXY(i, (r - outerInnerR) / (outerOuterR - outerInnerR), 0.5);
            }
            const outerBand = new THREE.Mesh(
              outerGeo,
              new THREE.MeshBasicMaterial({
                map: tex.ringMap,
                side: THREE.DoubleSide,
                transparent: true,
                opacity: 0.34,
                depthWrite: false,
              })
            );
            outerBand.rotation.x = Math.PI * 0.43;
            outerBand.rotation.y = 0.24;
            planetGroup.add(outerBand);
          }
        }
      }

      // Capturable bound moons from shared data/moons.ts with owner ring & clickable hitbox
      const moons: MoonVisualRef[] = [];
      const moonDefs = getMoonsForSector(s.id);
      moonDefs.forEach((ms, mIdx) => {
        const pivot = new THREE.Group();
        pivot.rotation.set(ms.tiltX, 0, ms.tiltZ);
        if (ms.showOrbitLine) {
          const orbitGuide = new THREE.Mesh(
            new THREE.RingGeometry(ms.orbit - 0.05, ms.orbit + 0.05, 64),
            new THREE.MeshBasicMaterial({
              color: 0x64748b,
              transparent: true,
              opacity: 0.22,
              side: THREE.DoubleSide,
              depthWrite: false,
            })
          );
          orbitGuide.rotation.x = Math.PI / 2;
          pivot.add(orbitGuide);
        }
        const mTex = generateMoonTextureSet(ms.style, ms.color, 3000 + idx * 137 + mIdx * 41);
        const moonMesh = new THREE.Mesh(
          new THREE.SphereGeometry(ms.radius, 18, 14),
          new THREE.MeshStandardMaterial({
            map: mTex.colorMap,
            bumpMap: mTex.bumpMap,
            bumpScale: 0.16,
            roughness: 0.94,
            metalness: 0.0,
          })
        );
        moonMesh.position.set(Math.cos(ms.phase) * ms.orbit, 0, Math.sin(ms.phase) * ms.orbit);

        // Ownership status ring hugging each moon
        const ownerRingMat = new THREE.MeshBasicMaterial({
          color: new THREE.Color(MOON_TYPE_META[ms.type].accent),
          transparent: true,
          opacity: 0.72,
          side: THREE.DoubleSide,
        });
        const ownerRing = new THREE.Mesh(
          new THREE.RingGeometry(ms.radius * 1.45, ms.radius * 1.85, 24),
          ownerRingMat
        );
        ownerRing.rotation.x = -Math.PI / 2;
        moonMesh.add(ownerRing);

        // Generous clickable moon sphere
        const hitMesh = new THREE.Mesh(
          new THREE.SphereGeometry(ms.radius * 2.4, 10, 8),
          new THREE.MeshBasicMaterial({ visible: false })
        );
        hitMesh.userData.moonId = ms.id;
        hitMesh.userData.parentSectorId = s.id;
        moonMesh.add(hitMesh);
        this.moonPickables.push(hitMesh);

        pivot.add(moonMesh);
        group.add(pivot);
        moons.push({
          moonId: ms.id,
          parentSectorId: s.id,
          pivot,
          mesh: moonMesh,
          ownerRing,
          ownerRingMat,
          hitMesh,
          orbit: ms.orbit,
          speed: ms.speed,
          phase: ms.phase,
        });
      });

      // Faint vertical anchor pin connecting sector height to galactic grid
      const stemH = Math.max(0.5, pos.y + 8.5);
      const stemGeo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, -radius * 1.1, 0),
        new THREE.Vector3(0, -stemH, 0),
      ]);
      const stem = new THREE.Line(
        stemGeo,
        new THREE.LineBasicMaterial({ color: 0x334155, transparent: true, opacity: 0.35 })
      );
      group.add(stem);

      // Ownership ring floating horizontally around planet
      const ringRadius = Math.max(4.4, radius * 1.85);
      const ownerRingMat = new THREE.MeshBasicMaterial({
        color: 0x64748b,
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
      });
      const ownerRing = new THREE.Mesh(new THREE.RingGeometry(ringRadius - 0.19, ringRadius, 48), ownerRingMat);
      ownerRing.rotation.x = -Math.PI / 2;
      group.add(ownerRing);

      // Selection halo ring
      const selectRing = new THREE.Mesh(
        new THREE.RingGeometry(ringRadius + 0.42, ringRadius + 0.68, 48),
        new THREE.MeshBasicMaterial({ color: 0xf8fafc, transparent: true, opacity: 0.9, side: THREE.DoubleSide })
      );
      selectRing.rotation.x = -Math.PI / 2;
      selectRing.visible = false;
      group.add(selectRing);

      // Moveable target highlight ring
      const moveRing = new THREE.Mesh(
        new THREE.RingGeometry(ringRadius + 0.2, ringRadius + 0.42, 48),
        new THREE.MeshBasicMaterial({ color: 0x4ade80, transparent: true, opacity: 0.78, side: THREE.DoubleSide })
      );
      moveRing.rotation.x = -Math.PI / 2;
      moveRing.visible = false;
      group.add(moveRing);

      // Capture progress arc
      const captureArc = new THREE.Mesh(
        new THREE.RingGeometry(ringRadius + 0.08, ringRadius + 0.28, 32, 1, 0, Math.PI * 0.5),
        new THREE.MeshBasicMaterial({ color: 0xfbbf24, side: THREE.DoubleSide })
      );
      captureArc.rotation.x = -Math.PI / 2;
      captureArc.visible = false;
      group.add(captureArc);

      // Fog shroud for unexplored sectors
      const fogGroup = new THREE.Group();
      for (let f = 0; f < 3; f++) {
        const sp = new THREE.Sprite(
          new THREE.SpriteMaterial({
            map: fogTex,
            color: 0x162033,
            transparent: true,
            opacity: 0.62,
            depthWrite: false,
          })
        );
        sp.position.set((f - 1) * 1.4, (f % 2 === 0 ? 0.6 : -0.4), (f - 1) * 0.7);
        sp.scale.setScalar(radius * 3.8);
        fogGroup.add(sp);
      }
      fogGroup.visible = false;
      group.add(fogGroup);

      // Orbiting structures group (populated dynamically from campaign state)
      const structuresGroup = new THREE.Group();
      group.add(structuresGroup);

      // Invisible generous raycast sphere for effortless clicking
      const hitMesh = new THREE.Mesh(
        new THREE.SphereGeometry(ringRadius * 1.05, 14, 10),
        new THREE.MeshBasicMaterial({ visible: false })
      );
      hitMesh.userData.sectorId = s.id;
      group.add(hitMesh);
      this.pickables.push(hitMesh);

      this.scene.add(group);
      this.nodes.set(s.id, {
        sector: s,
        group,
        hitMesh,
        planetGroup,
        ownerRing,
        ownerRingMat,
        selectRing,
        moveRing,
        captureArc,
        fogGroup,
        structuresGroup,
        structureKey: '',
        orbitRing,
        cloudMesh,
        sunMat,
        bhUpdate,
        moons,
        radius,
        position: pos,
        lastExplored: null,
      });
    });
  }

  private getLaneCurve(fromId: string, toId: string): THREE.CatmullRomCurve3 {
    const key = fromId <= toId ? `${fromId}--${toId}` : `${toId}--${fromId}`;
    let curve = this.laneCurveMap.get(key);
    if (!curve) {
      const a = fromId <= toId ? fromId : toId;
      const b = fromId <= toId ? toId : fromId;
      const pts = getSunSafeLanePoints(a, b, 6.5).map((p) => new THREE.Vector3(p.x, p.y, p.z));
      curve = new THREE.CatmullRomCurve3(pts);
      this.laneCurveMap.set(key, curve);
    }
    return curve;
  }

  private initWarpParticles(): void {
    for (let i = 0; i < MAX_WARP_PARTICLES; i++) {
      this.warpAgeArr[i] = 99;
      this.warpLifeArr[i] = 1;
      this.warpPosArr[i * 3 + 1] = -9999;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.warpPosArr, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.warpColArr, 3));
    const mat = new THREE.PointsMaterial({
      size: 6.5,
      map: getSoftCircleTexture(),
      vertexColors: true,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    });
    this.warpPoints = new THREE.Points(geo, mat);
    this.warpPoints.frustumCulled = false;
    this.scene.add(this.warpPoints);
  }

  private spawnWarpParticle(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    r: number,
    g: number,
    b: number,
    life: number
  ): void {
    const i = this.warpCursor;
    this.warpCursor = (this.warpCursor + 1) % MAX_WARP_PARTICLES;
    const i3 = i * 3;
    this.warpPosArr[i3] = x;
    this.warpPosArr[i3 + 1] = y;
    this.warpPosArr[i3 + 2] = z;
    this.warpVelArr[i3] = vx;
    this.warpVelArr[i3 + 1] = vy;
    this.warpVelArr[i3 + 2] = vz;
    this.warpBaseCol[i3] = r;
    this.warpBaseCol[i3 + 1] = g;
    this.warpBaseCol[i3 + 2] = b;
    this.warpColArr[i3] = r;
    this.warpColArr[i3 + 1] = g;
    this.warpColArr[i3 + 2] = b;
    this.warpAgeArr[i] = 0;
    this.warpLifeArr[i] = life;
  }

  public triggerArrivalShockwave(sectorId: string, faction: FactionId): void {
    const node = this.nodes.get(sectorId);
    if (!node) return;
    const colHex = faction === 'thanaric' ? 0xfbbf24 : 0x38bdf8;
    const ringMat = new THREE.MeshBasicMaterial({
      color: colHex,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(this.shockwaveGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(node.position.x, node.position.y + 0.8, node.position.z);
    ring.scale.setScalar(node.radius * 0.9);
    this.scene.add(ring);

    const flashMat = new THREE.SpriteMaterial({
      map: getRadialGlowTexture(),
      color: colHex,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const flash = new THREE.Sprite(flashMat);
    flash.position.set(node.position.x, node.position.y + 1.2, node.position.z);
    flash.scale.setScalar(node.radius * 4.5);
    this.scene.add(flash);

    this.shockwaves.push({ ring, ringMat, flash, flashMat, age: 0, duration: 1.15 });
  }

  private buildHyperlanes(): void {
    const seen = new Set<string>();
    let laneIdx = 0;
    for (const s of GALAXY_SECTORS) {
      for (const nb of s.neighbors) {
        const key = s.id <= nb ? `${s.id}--${nb}` : `${nb}--${s.id}`;
        if (seen.has(key)) continue;
        seen.add(key);

        const curve = this.getLaneCurve(s.id, nb);
        const tubeGeo = new THREE.TubeGeometry(curve, 36, 0.34, 6, false);
        const tubeMat = new THREE.MeshBasicMaterial({
          color: 0x6485ad,
          transparent: true,
          opacity: 0.28,
        });
        const tube = new THREE.Mesh(tubeGeo, tubeMat);
        this.scene.add(tube);

        const pulses: THREE.Mesh[] = [];
        for (let p = 0; p < 2; p++) {
          const orb = new THREE.Mesh(
            new THREE.SphereGeometry(1.15, 8, 8),
            new THREE.MeshBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.85 })
          );
          orb.visible = false;
          this.scene.add(orb);
          pulses.push(orb);
        }

        this.lanes.push({ a: s.id, b: nb, curve, tubeMat, pulses, phaseOffset: laneIdx * 0.17 });
        laneIdx++;
      }
    }
  }

  public setTargetingState(targetingFleetId: string | null, previewTargetSectorId: string | null): void {
    this.targetingFleetId = targetingFleetId;
    this.previewTargetSectorId = previewTargetSectorId;
    this.labelsDirty = true;
    this.syncCampaign(this.campaign);
    this.updatePreviewRoute();
  }

  private updatePreviewRoute(): void {
    if (this.previewRouteMesh) {
      this.scene.remove(this.previewRouteMesh);
      this.previewRouteMesh.geometry.dispose();
      (this.previewRouteMesh.material as THREE.Material).dispose();
      this.previewRouteMesh = null;
    }
    if (!this.targetingFleetId || !this.previewTargetSectorId) return;
    const fleet = this.campaign.fleets.find((f) => f.id === this.targetingFleetId);
    if (!fleet) return;
    if (!SECTOR_BY_ID[fleet.sectorId] || !SECTOR_BY_ID[this.previewTargetSectorId]) return;
    const pts = getSunSafeLanePoints(fleet.sectorId, this.previewTargetSectorId, 11.5).map(
      (p) => new THREE.Vector3(p.x, p.y, p.z)
    );
    const curve = new THREE.CatmullRomCurve3(pts);
    const laneCheck = canMoveFleetAlongLane(this.campaign, fleet.faction, fleet.sectorId, this.previewTargetSectorId);
    const mesh = new THREE.Mesh(
      new THREE.TubeGeometry(curve, 36, 0.9, 8, false),
      new THREE.MeshBasicMaterial({
        color: laneCheck.allowed ? 0x4ade80 : 0xef4444,
        transparent: true,
        opacity: 0.88,
      })
    );
    this.previewRouteMesh = mesh;
    this.scene.add(mesh);
  }

  public syncCampaign(campaign: CampaignState): void {
    this.campaign = campaign;
    const pf = campaign.playerFaction;
    const selectedId = campaign.selectedSectorId ?? (pf === 'thanaric' ? 'thanaric_prime' : 'vantex_prime');
    const targetingFleet = this.targetingFleetId
      ? campaign.fleets.find((f) => f.id === this.targetingFleetId && f.faction === pf) ?? null
      : null;

    for (const [id, rig] of this.nodes.entries()) {
      const st = campaign.sectors?.[id];
      if (!st) continue;
      const explored = Boolean(st.exploredBy?.[pf]);
      const structures = Array.isArray(st.structures) ? st.structures : [];
      const isSelected = selectedId === id;
      const isNeighbor = Boolean(
        targetingFleet &&
          !targetingFleet.movingToSectorId &&
          SECTOR_BY_ID[targetingFleet.sectorId]?.neighbors.includes(id)
      );
      const laneAllowed = isNeighbor && targetingFleet
        ? canMoveFleetAlongLane(campaign, pf, targetingFleet.sectorId, id).allowed
        : false;

      rig.selectRing.visible = isSelected;
      rig.moveRing.visible = isNeighbor;
      (rig.moveRing.material as THREE.MeshBasicMaterial).color.setHex(laneAllowed ? 0x4ade80 : 0xef4444);
      rig.fogGroup.visible = !explored;

      if (rig.lastExplored !== explored) {
        rig.lastExplored = explored;
        rig.planetGroup.traverse((obj) => {
          const m = obj as THREE.Mesh;
          if (!m.isMesh || !m.material) return;
          const mat = m.material as THREE.MeshStandardMaterial;
          if (mat.color) mat.color.setHex(explored ? 0xffffff : 0x3b485b);
        });
      }

      if (!explored) {
        rig.ownerRingMat.color.setHex(0x475569);
        rig.ownerRingMat.opacity = 0.28;
      } else if (st.owner === 'thanaric') {
        rig.ownerRingMat.color.setHex(0xe4b44f);
        rig.ownerRingMat.opacity = 0.92;
      } else if (st.owner === 'vantex') {
        rig.ownerRingMat.color.setHex(0x38bdf8);
        rig.ownerRingMat.opacity = 0.92;
      } else {
        rig.ownerRingMat.color.setHex(0x64748b);
        rig.ownerRingMat.opacity = 0.45;
      }

      // Sync moon owner rings (amber Thanaric, cyan Vantex, red if raided!)
      for (const mRef of rig.moons) {
        const ms = campaign.moons?.[mRef.moonId];
        if (!ms) continue;
        if (ms.raidedBy) {
          mRef.ownerRingMat.color.setHex(0xef4444);
          mRef.ownerRingMat.opacity = 0.95;
        } else if (ms.owner === 'thanaric') {
          mRef.ownerRingMat.color.setHex(0xf59e0b);
          mRef.ownerRingMat.opacity = 0.88;
        } else if (ms.owner === 'vantex') {
          mRef.ownerRingMat.color.setHex(0x38bdf8);
          mRef.ownerRingMat.opacity = 0.88;
        } else {
          mRef.ownerRingMat.color.setHex(0x94a3b8);
          mRef.ownerRingMat.opacity = 0.55;
        }
      }

      const ringPct = st.isBesieged ? (st.siegeProgress ?? 0) : st.captureProgress;
      if (ringPct > 0 && explored) {
        rig.captureArc.visible = true;
        const frac = Math.max(0.05, Math.min(1, ringPct / 100));
        rig.captureArc.geometry.dispose();
        const rr = Math.max(4.4, rig.radius * 1.85);
        rig.captureArc.geometry = new THREE.RingGeometry(rr + 0.08, rr + 0.28, 32, 1, 0, frac * Math.PI * 2);
        const arcColor = st.isBesieged
          ? 0xf97316
          : st.capturingFaction === 'thanaric'
          ? 0xf59e0b
          : 0x38bdf8;
        (rig.captureArc.material as THREE.MeshBasicMaterial).color.setHex(arcColor);
      } else {
        rig.captureArc.visible = false;
      }

      const structKey = explored ? structures.join(',') + (st.hasBase ? '|B' : '') : '';
      if (structKey !== rig.structureKey) {
        rig.structureKey = structKey;
        while (rig.structuresGroup.children.length > 0) {
          const ch = rig.structuresGroup.children[0];
          rig.structuresGroup.remove(ch);
          disposeObject3D(ch);
        }
        if (explored) {
          const items: string[] = [...structures];
          if (st.hasBase) items.unshift('home_base');
          items.forEach((kind, idx) => {
            const ang = (idx / Math.max(1, items.length)) * Math.PI * 2 + 0.4;
            const dist = rig.radius * 1.72 + (kind === 'home_base' ? 0.2 : 0);
            const m = this.createMiniStructureMesh(kind, st.owner);
            m.position.set(Math.cos(ang) * dist, 1.35 + (idx % 2) * 0.45, Math.sin(ang) * dist);
            rig.structuresGroup.add(m);
          });
        }
      }
    }

    for (const lane of this.lanes) {
      const reachable = Boolean(
        targetingFleet &&
          !targetingFleet.movingToSectorId &&
          (targetingFleet.sectorId === lane.a || targetingFleet.sectorId === lane.b)
      );
      let laneAllowed = false;
      if (reachable && targetingFleet) {
        const destId = targetingFleet.sectorId === lane.a ? lane.b : lane.a;
        laneAllowed = canMoveFleetAlongLane(campaign, pf, targetingFleet.sectorId, destId).allowed;
      }
      lane.tubeMat.color.setHex(reachable ? (laneAllowed ? 0x4ade80 : 0xef4444) : 0x6485ad);
      lane.tubeMat.opacity = reachable ? 0.78 : 0.24;
      for (const orb of lane.pulses) orb.visible = reachable && laneAllowed;
    }

    // Sync clickable 3D fleet clusters & detect transit arrivals for shockwave FX
    const activeIds = new Set<string>();
    this.fleetPickables = [];
    for (const f of campaign.fleets) {
      const explored = campaign.sectors[f.sectorId]?.exploredBy[pf];
      if (f.faction !== pf && !explored && !f.movingToSectorId) continue;
      if (f.ships.length === 0) continue;

      const prevDest = this.fleetPrevDest.get(f.id) ?? null;
      if (prevDest && !f.movingToSectorId && f.sectorId === prevDest) {
        this.triggerArrivalShockwave(f.sectorId, f.faction);
      }
      this.fleetPrevDest.set(f.id, f.movingToSectorId ?? null);

      activeIds.add(f.id);
      let rig = this.fleetMarkers.get(f.id);
      const countBucket = Math.min(4, Math.max(1, Math.ceil(f.ships.length / 2)));
      if (!rig || rig.countKey !== countBucket) {
        if (rig) {
          this.fleetGroup.remove(rig.group);
          disposeObject3D(rig.group);
        }
        const g = buildGalaxyFleetCluster(f.faction, f.ships.length);
        g.scale.setScalar(2.4);
        const warpGlow = new THREE.Sprite(
          new THREE.SpriteMaterial({
            map: getRadialGlowTexture(),
            color: f.faction === 'thanaric' ? 0xfbbf24 : 0x38bdf8,
            transparent: true,
            opacity: 0.78,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          })
        );
        warpGlow.scale.setScalar(4.8);
        warpGlow.visible = Boolean(f.movingToSectorId);
        g.add(warpGlow);

        const hitMesh = new THREE.Mesh(
          new THREE.SphereGeometry(2.6, 10, 8),
          new THREE.MeshBasicMaterial({ visible: false })
        );
        hitMesh.userData.fleetId = f.id;
        g.add(hitMesh);
        this.fleetGroup.add(g);
        rig = { group: g, hitMesh, warpGlow, faction: f.faction, countKey: countBucket };
        this.fleetMarkers.set(f.id, rig);
      }
      rig.warpGlow.visible = Boolean(f.movingToSectorId);
      this.fleetPickables.push(rig.hitMesh);
    }
    for (const [id, rig] of this.fleetMarkers.entries()) {
      if (!activeIds.has(id)) {
        this.fleetGroup.remove(rig.group);
        disposeObject3D(rig.group);
        this.fleetMarkers.delete(id);
        this.fleetPrevDest.delete(id);
      }
    }
    this.labelsDirty = true;
  }

  private createMiniStructureMesh(kind: string, owner: FactionId | null): THREE.Object3D {
    const col = owner === 'thanaric' ? 0xd9aa4a : owner === 'vantex' ? 0x38bdf8 : 0x94a3b8;
    const g = new THREE.Group();
    if (kind === 'home_base') {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.68, 0.14, 6, 12),
        new THREE.MeshStandardMaterial({ color: col, metalness: 0.72, roughness: 0.28 })
      );
      ring.rotation.x = Math.PI / 2;
      g.add(ring);
      const core = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.38, 0),
        new THREE.MeshBasicMaterial({ color: 0xffffff })
      );
      g.add(core);
    } else if (kind === 'orbital_shipyard') {
      const frame = new THREE.Mesh(
        new THREE.BoxGeometry(0.82, 0.26, 0.42),
        new THREE.MeshStandardMaterial({ color: col, metalness: 0.65, roughness: 0.35 })
      );
      g.add(frame);
    } else if (kind === 'defense_station') {
      const fort = new THREE.Mesh(
        new THREE.CylinderGeometry(0.32, 0.42, 0.38, 6),
        new THREE.MeshStandardMaterial({ color: 0xef4444, metalness: 0.6, roughness: 0.4 })
      );
      g.add(fort);
    } else {
      const dish = new THREE.Mesh(
        new THREE.ConeGeometry(0.32, 0.48, 8),
        new THREE.MeshStandardMaterial({ color: col, metalness: 0.5, roughness: 0.38 })
      );
      g.add(dish);
    }
    return g;
  }

  public focusSector(sectorId: string, tier: ZoomTier = 'sector'): void {
    const rig = this.nodes.get(sectorId);
    if (!rig) return;
    this.flyTargetLook = rig.position.clone();
    const dist = tier === 'closeup' ? 16 : 36;
    const height = tier === 'closeup' ? 9 : 22;
    this.flyTargetPos = rig.position.clone().add(new THREE.Vector3(0, height, dist));
  }

  public resetView(): void {
    this.flyTargetLook = DEFAULT_TARGET.clone();
    this.flyTargetPos = DEFAULT_CAM_POS.clone();
  }

  public getCameraTarget(): { x: number; z: number } {
    return { x: this.controls.target.x, z: this.controls.target.z };
  }

  public getCameraState(): { pos: [number, number, number]; target: [number, number, number] } {
    return {
      pos: [this.camera.position.x, this.camera.position.y, this.camera.position.z],
      target: [this.controls.target.x, this.controls.target.y, this.controls.target.z],
    };
  }

  public setCameraState(state: { pos: [number, number, number]; target: [number, number, number] }): void {
    this.flyTargetPos = null;
    this.flyTargetLook = null;
    this.camera.position.set(state.pos[0], state.pos[1], state.pos[2]);
    this.controls.target.set(state.target[0], state.target[1], state.target[2]);
    this.controls.update();
    this.lastCamValidPos.copy(this.camera.position);
  }

  private handlePointerDown = (e: PointerEvent): void => {
    this.downPos = { x: e.clientX, y: e.clientY };
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (
      e.code === 'KeyW' ||
      e.code === 'KeyA' ||
      e.code === 'KeyS' ||
      e.code === 'KeyD' ||
      e.code === 'ArrowUp' ||
      e.code === 'ArrowDown' ||
      e.code === 'ArrowLeft' ||
      e.code === 'ArrowRight'
    ) {
      this.heldKeys.add(e.code);
      this.flyTargetPos = null;
      this.flyTargetLook = null;
      if (e.code.startsWith('Arrow')) e.preventDefault();
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.heldKeys.delete(e.code);
  };

  private clearHeldKeys = (): void => {
    this.heldKeys.clear();
  };

  private handleContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
    const moved = Math.hypot(e.clientX - this.downPos.x, e.clientY - this.downPos.y);
    if (moved > 8) return;
    this.setPointerFromEvent(e);
    const hits = this.raycaster.intersectObjects(this.pickables, false);
    if (hits.length > 0) {
      const sectorId = hits[0].object.userData.sectorId as string | undefined;
      if (sectorId) {
        this.onSectorRightClick?.(sectorId);
      }
    }
  };

  private setPointerFromEvent(e: PointerEvent | MouseEvent): void {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);
  }

  private handlePointerUp = (e: PointerEvent): void => {
    if (e.button === 2) return;
    const moved = Math.hypot(e.clientX - this.downPos.x, e.clientY - this.downPos.y);
    if (moved > 6) return;
    this.setPointerFromEvent(e);

    // 1. Fleet markers have top priority when NOT actively picking a destination
    if (!this.targetingFleetId) {
      const fleetHits = this.raycaster.intersectObjects(this.fleetPickables, false);
      if (fleetHits.length > 0) {
        const fleetId = fleetHits[0].object.userData.fleetId as string | undefined;
        if (fleetId && this.onFleetClick) {
          this.onFleetClick(fleetId);
          return;
        }
      }
      // 2. Moon meshes when zoomed into sector/closeup
      if (this.lastZoomTier !== 'system') {
        const moonHits = this.raycaster.intersectObjects(this.moonPickables, false);
        if (moonHits.length > 0) {
          const moonId = moonHits[0].object.userData.moonId as string | undefined;
          const parentId = moonHits[0].object.userData.parentSectorId as string | undefined;
          if (moonId && parentId && this.onMoonClick) {
            this.onMoonClick(moonId, parentId);
            return;
          }
        }
      }
    }

    // 3. Planet click — strictly selects (never dispatches a fleet!)
    const hits = this.raycaster.intersectObjects(this.pickables, false);
    if (hits.length > 0) {
      const sectorId = hits[0].object.userData.sectorId as string | undefined;
      if (sectorId) {
        this.onSectorClick(sectorId);
      }
    }
  };

  private handleDoubleClick = (e: MouseEvent): void => {
    this.setPointerFromEvent(e);
    const hits = this.raycaster.intersectObjects(this.pickables, false);
    if (hits.length > 0) {
      const sectorId = hits[0].object.userData.sectorId as string | undefined;
      if (sectorId) {
        this.focusSector(sectorId, 'sector');
        this.onSectorDoubleClick?.(sectorId);
      }
    }
  };

  private projectLabels(): void {
    const width = this.container.clientWidth || 1;
    const height = this.container.clientHeight || 1;
    const pf = this.campaign.playerFaction;
    const ef: FactionId = pf === 'thanaric' ? 'vantex' : 'thanaric';
    const selectedId = this.campaign.selectedSectorId;
    const targetingFleet = this.targetingFleetId
      ? this.campaign.fleets.find((f) => f.id === this.targetingFleetId && f.faction === pf) ?? null
      : null;

    const raw: GalaxyProjectedLabel[] = [];
    const tmp = this.scratchLabel;

    for (const [id, rig] of this.nodes.entries()) {
      const st = this.campaign.sectors?.[id];
      if (!st) continue;
      const explored = Boolean(st.exploredBy?.[pf]);
      const structures = Array.isArray(st.structures) ? st.structures : [];
      tmp.copy(rig.position);
      tmp.y -= rig.radius + 3.2;
      tmp.project(this.camera);

      const visible = Number.isFinite(tmp.x) && Number.isFinite(tmp.y) && tmp.z >= -1 && tmp.z <= 1;
      const sx = (tmp.x * 0.5 + 0.5) * width;
      const sy = (-tmp.y * 0.5 + 0.5) * height;
      const pShips =
        this.campaign.fleets.find((f) => f.faction === pf && f.sectorId === id && !f.movingToSectorId)?.ships.length ??
        0;
      const eShips = explored
        ? this.campaign.fleets.find((f) => f.faction === ef && f.sectorId === id && !f.movingToSectorId)?.ships.length ??
          0
        : 0;
      const moonDefs = getMoonsForSector(id);
      const ownedMoons = moonDefs.filter((m) => this.campaign.moons?.[m.id]?.owner === st.owner && st.owner !== null).length;
      const hasRaidedMoon = moonDefs.some((m) => Boolean(this.campaign.moons?.[m.id]?.raidedBy));
      const incomingEnemy = this.campaign.fleets.some((f) => f.faction === ef && f.movingToSectorId === id);
      const isMoveTarget = Boolean(
        targetingFleet &&
          !targetingFleet.movingToSectorId &&
          SECTOR_BY_ID[targetingFleet.sectorId]?.neighbors.includes(id)
      );
      const laneCheck =
        isMoveTarget && targetingFleet
          ? canMoveFleetAlongLane(this.campaign, pf, targetingFleet.sectorId, id)
          : null;
      const etaSeconds =
        isMoveTarget && targetingFleet && laneCheck?.allowed
          ? computeTravelDurationFromDistance(getSectorDistance(targetingFleet.sectorId, id))
          : null;
      const isBesieged = Boolean(st.isBesieged);
      const siegeProgress = st.siegeProgress ?? 0;
      let siegeEtaSec: number | null = null;
      if (isBesieged && st.siegeFaction && st.siegeDurationSec) {
        const attacker = this.campaign.fleets.find(
          (f) => f.faction === st.siegeFaction && f.sectorId === id && !f.movingToSectorId && f.ships.length > 0
        );
        const speedMult = attacker ? computeFleetSiegeSpeedMult(attacker.ships) : 1;
        const rate = (100 / Math.max(60, st.siegeDurationSec)) * speedMult;
        siegeEtaSec = Math.max(0, (100 - siegeProgress) / Math.max(0.01, rate));
      }

      raw.push({
        id,
        x: sx,
        y: sy,
        visible,
        explored,
        name: explored ? rig.sector.name : 'Unexplored',
        income: Math.round(rig.sector.income * 0.5),
        slotsUsed: structures.length,
        slotsTotal: rig.sector.buildSlots,
        playerShips: pShips,
        enemyShips: eShips,
        isSelected: selectedId === id,
        isMoveTarget,
        moonCount: moonDefs.length,
        ownedMoons,
        hasRaidedMoon,
        incomingEnemy,
        etaSeconds,
        isBesieged,
        siegeProgress,
        siegeEtaSec,
        blockedReason: laneCheck && !laneCheck.allowed ? (laneCheck.reason ?? 'Blocked') : null,
      });
    }

    // Robust non-overlapping vertical stacking
    raw.sort((a, b) => a.y - b.y);
    for (let i = 0; i < raw.length; i++) {
      for (let j = i + 1; j < raw.length; j++) {
        if (!raw[i].visible || !raw[j].visible) continue;
        if (Math.abs(raw[i].x - raw[j].x) < 116 && Math.abs(raw[i].y - raw[j].y) < 38) {
          raw[j].y = raw[i].y + 40;
        }
      }
    }

    this.onLabelsUpdate(raw);
  }

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
    this.contextLost = true;
    cancelAnimationFrame(this.raf);
    this.onError?.('WebGL rendering context was lost. Click Retry to restore the strategic map.');
  };

  private handleContextRestored = (): void => {
    this.contextLost = false;
    this.onError?.(null);
    if (!this.disposed) {
      this.startTime = null;
      this.renderFrame();
      this.projectLabels();
      this.raf = requestAnimationFrame(this.loop);
    }
  };

  private renderFrame(): void {
    // Guard against any NaN camera or target state
    if (
      !Number.isFinite(this.camera.position.x) ||
      !Number.isFinite(this.camera.position.y) ||
      !Number.isFinite(this.camera.position.z)
    ) {
      this.camera.position.copy(this.lastCamValidPos);
    } else {
      this.lastCamValidPos.copy(this.camera.position);
    }
    if (
      !Number.isFinite(this.controls.target.x) ||
      !Number.isFinite(this.controls.target.y) ||
      !Number.isFinite(this.controls.target.z)
    ) {
      this.controls.target.copy(DEFAULT_TARGET);
    }

    if (this.postPipeline) {
      this.postPipeline.setTime((performance.now() - (this.startTime ?? performance.now())) / 1000);
      try {
        this.postPipeline.composer.render();
      } catch (err) {
        console.error('GalaxyMap3D post render failed; falling back to direct render:', err);
        this.postPipeline.dispose();
        this.postPipeline = null;
        this.renderer.render(this.scene, this.camera);
      }
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }

  private loop = (now: number): void => {
    if (this.disposed || this.contextLost) return;
    try {
      if (this.startTime === null) {
        this.startTime = now;
        this.lastLoopTime = now;
      }
      const t = Math.max(0, (now - this.startTime) / 1000);
      const dt = Math.min(0.08, Math.max(0.001, (now - this.lastLoopTime) / 1000));
      this.lastLoopTime = now;

      // WASD / Arrow camera panning across the galactic plane
      if (this.heldKeys.size > 0) {
        let forwardIn = 0;
        let rightIn = 0;
        if (this.heldKeys.has('KeyW') || this.heldKeys.has('ArrowUp')) forwardIn += 1;
        if (this.heldKeys.has('KeyS') || this.heldKeys.has('ArrowDown')) forwardIn -= 1;
        if (this.heldKeys.has('KeyD') || this.heldKeys.has('ArrowRight')) rightIn += 1;
        if (this.heldKeys.has('KeyA') || this.heldKeys.has('ArrowLeft')) rightIn -= 1;
        if (forwardIn !== 0 || rightIn !== 0) {
          this.camera.getWorldDirection(this.scratchFwd);
          this.scratchFwd.y = 0;
          if (this.scratchFwd.lengthSq() < 1e-6) this.scratchFwd.set(0, 0, -1);
          this.scratchFwd.normalize();
          this.scratchRight.set(-this.scratchFwd.z, 0, this.scratchFwd.x);
          const camDistPan = this.camera.position.distanceTo(this.controls.target);
          const speed = Math.max(95, camDistPan * 0.62) * dt;
          this.scratchPan
            .set(0, 0, 0)
            .addScaledVector(this.scratchFwd, forwardIn)
            .addScaledVector(this.scratchRight, rightIn);
          if (this.scratchPan.lengthSq() > 0) {
            this.scratchPan.normalize().multiplyScalar(speed);
            const nextTx = Math.max(-440, Math.min(440, this.controls.target.x + this.scratchPan.x));
            const nextTz = Math.max(-380, Math.min(380, this.controls.target.z + this.scratchPan.z));
            const dx = nextTx - this.controls.target.x;
            const dz = nextTz - this.controls.target.z;
            this.controls.target.x = nextTx;
            this.controls.target.z = nextTz;
            this.camera.position.x += dx;
            this.camera.position.z += dz;
            this.labelsDirty = true;
          }
        }
      }

      // Smooth camera fly-to easing
      if (this.flyTargetPos && this.flyTargetLook) {
        this.camera.position.lerp(this.flyTargetPos, 0.08);
        this.controls.target.lerp(this.flyTargetLook, 0.09);
        this.labelsDirty = true;
        if (this.camera.position.distanceTo(this.flyTargetPos) < 0.35) {
          this.flyTargetPos = null;
          this.flyTargetLook = null;
        }
      }

      if (this.centralSunMat) this.centralSunMat.uniforms.uTime.value = t;

      // Track 3 smooth zoom levels: system / sector / closeup
      const camDist = this.camera.position.distanceTo(this.controls.target);
      const nextTier: ZoomTier = camDist < 26 ? 'closeup' : camDist < 88 ? 'sector' : 'system';
      if (nextTier !== this.lastZoomTier) {
        this.lastZoomTier = nextTier;
        this.onZoomTierChange?.(nextTier);
      }

      // Animate worlds, stars, black hole, rings, moons & orbiting structures
      for (const rig of this.nodes.values()) {
        rig.planetGroup.rotation.y = t * 0.08;
        if (rig.cloudMesh) rig.cloudMesh.rotation.y = t * 0.045;
        if (rig.orbitRing) rig.orbitRing.rotation.y = -t * 0.14;
        if (rig.sunMat) rig.sunMat.uniforms.uTime.value = t;
        if (rig.bhUpdate) rig.bhUpdate(t);
        for (const m of rig.moons) {
          const ang = m.phase + t * m.speed;
          m.mesh.position.set(Math.cos(ang) * m.orbit, 0, Math.sin(ang) * m.orbit);
          m.mesh.rotation.y = t * 0.22;
        }
        rig.structuresGroup.rotation.y = t * 0.32;
        if (rig.selectRing.visible) {
          rig.selectRing.rotation.z = t * 0.4;
        }
      }

      for (const lane of this.lanes) {
        for (let i = 0; i < lane.pulses.length; i++) {
          const orb = lane.pulses[i];
          if (!orb.visible) continue;
          const rawU = (t * 0.26 + i * 0.5 + lane.phaseOffset) % 1;
          const u = rawU < 0 ? rawU + 1 : rawU;
          lane.curve.getPoint(u, orb.position);
        }
      }

      this.warpSpawnAccum += dt;
      const shouldSpawnWarp = this.warpSpawnAccum >= 0.032;
      if (shouldSpawnWarp) this.warpSpawnAccum = 0;

      for (const f of this.campaign.fleets) {
        const rig = this.fleetMarkers.get(f.id);
        if (!rig) continue;
        if (f.movingToSectorId) {
          if (!SECTOR_BY_ID[f.sectorId] || !SECTOR_BY_ID[f.movingToSectorId]) continue;
          const curve = this.getLaneCurve(f.sectorId, f.movingToSectorId);
          const progress = Number.isFinite(f.travelProgress) ? f.travelProgress : 0;
          const rawU = Math.max(0, Math.min(1, progress));
          const u = f.sectorId <= f.movingToSectorId ? rawU : 1 - rawU;
          curve.getPoint(u, this.scratchPos);
          curve.getTangent(u, this.scratchTan);
          if (f.sectorId > f.movingToSectorId) this.scratchTan.negate();
          rig.group.position.copy(this.scratchPos);
          rig.group.rotation.y = -Math.atan2(this.scratchTan.z, this.scratchTan.x);
          rig.warpGlow.visible = true;

          // Emit luminous warp-trail sparks along the sun-safe hyperlane behind the fleet
          if (shouldSpawnWarp) {
            const isTh = f.faction === 'thanaric';
            const cr = isTh ? 1.0 : 0.26;
            const cg = isTh ? 0.74 : 0.82;
            const cb = isTh ? 0.28 : 1.0;
            for (let k = 0; k < 2; k++) {
              const back = 2.0 + k * 2.4;
              const jx = (Math.random() - 0.5) * 1.6;
              const jy = (Math.random() - 0.5) * 1.1;
              const jz = (Math.random() - 0.5) * 1.6;
              this.spawnWarpParticle(
                this.scratchPos.x - this.scratchTan.x * back + jx,
                this.scratchPos.y - this.scratchTan.y * back + jy,
                this.scratchPos.z - this.scratchTan.z * back + jz,
                -this.scratchTan.x * (6 + Math.random() * 8) + jx * 1.2,
                jy * 1.5,
                -this.scratchTan.z * (6 + Math.random() * 8) + jz * 1.2,
                cr,
                cg,
                cb,
                0.7 + Math.random() * 0.45
              );
            }
          }
        } else {
          rig.warpGlow.visible = false;
          const node = this.nodes.get(f.sectorId);
          if (!node) continue;
          const side = f.faction === this.campaign.playerFaction ? -1 : 1;
          const orbA = t * 0.36 + (side < 0 ? 0.6 : Math.PI + 0.6);
          const dist = Math.max(9.5, node.radius * 3.1);
          rig.group.position.set(
            node.position.x + Math.cos(orbA) * dist,
            node.position.y + 1.8 + Math.sin(t * 1.5 + side) * 0.4,
            node.position.z + Math.sin(orbA) * dist
          );
          rig.group.rotation.y = -orbA - Math.PI / 2;
        }
      }

      // Advance warp trail particles
      let anyParticleUpdated = false;
      for (let i = 0; i < MAX_WARP_PARTICLES; i++) {
        if (this.warpAgeArr[i] >= this.warpLifeArr[i]) continue;
        anyParticleUpdated = true;
        this.warpAgeArr[i] += dt;
        const i3 = i * 3;
        if (this.warpAgeArr[i] >= this.warpLifeArr[i]) {
          this.warpPosArr[i3 + 1] = -9999;
          this.warpColArr[i3] = 0;
          this.warpColArr[i3 + 1] = 0;
          this.warpColArr[i3 + 2] = 0;
        } else {
          this.warpPosArr[i3] += this.warpVelArr[i3] * dt;
          this.warpPosArr[i3 + 1] += this.warpVelArr[i3 + 1] * dt;
          this.warpPosArr[i3 + 2] += this.warpVelArr[i3 + 2] * dt;
          const fade = 1 - this.warpAgeArr[i] / this.warpLifeArr[i];
          const f2 = fade * fade;
          this.warpColArr[i3] = this.warpBaseCol[i3] * f2;
          this.warpColArr[i3 + 1] = this.warpBaseCol[i3 + 1] * f2;
          this.warpColArr[i3 + 2] = this.warpBaseCol[i3 + 2] * f2;
        }
      }
      if (anyParticleUpdated || shouldSpawnWarp) {
        (this.warpPoints.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
        (this.warpPoints.geometry.attributes.color as THREE.BufferAttribute).needsUpdate = true;
      }

      // Advance arrival shockwaves
      for (let i = this.shockwaves.length - 1; i >= 0; i--) {
        const sw = this.shockwaves[i];
        sw.age += dt;
        const p = sw.age / sw.duration;
        if (p >= 1) {
          this.scene.remove(sw.ring);
          this.scene.remove(sw.flash);
          sw.ringMat.dispose();
          sw.flashMat.dispose();
          this.shockwaves.splice(i, 1);
        } else {
          const ease = 1 - Math.pow(1 - p, 2.4);
          sw.ring.scale.setScalar(2.8 + ease * 24);
          sw.ringMat.opacity = (1 - p) * 0.92;
          sw.flash.scale.setScalar(14 + ease * 22);
          sw.flashMat.opacity = Math.max(0, (1 - p * 1.45) * 0.85);
        }
      }

      this.controls.update();
      this.renderFrame();

      // Throttle DOM label updates to ~30 Hz for higher FPS (immediate on camera/state change)
      if (this.labelsDirty || now - this.lastLabelTime >= 33) {
        this.projectLabels();
        this.lastLabelTime = now;
        this.labelsDirty = false;
      }

      if (this.isSoftwareGl) {
        afterDraw(this.renderer, () => {
          if (!this.disposed && !this.contextLost) this.raf = requestAnimationFrame(this.loop);
        }, (id) => this.timers.push(id));
      } else {
        this.raf = requestAnimationFrame(this.loop);
      }
    } catch (err) {
      console.error('GalaxyMap3D render loop error:', err);
      this.onError?.(err instanceof Error ? `3D map render error: ${err.message}` : '3D map render failed.');
    }
  };

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.timers.forEach((id) => window.clearTimeout(id));
    this.resizeObserver.disconnect();
    const dom = this.renderer.domElement;
    dom.removeEventListener('pointerdown', this.handlePointerDown);
    dom.removeEventListener('pointerup', this.handlePointerUp);
    dom.removeEventListener('dblclick', this.handleDoubleClick);
    dom.removeEventListener('contextmenu', this.handleContextMenu);
    dom.removeEventListener('webglcontextlost', this.handleContextLost);
    dom.removeEventListener('webglcontextrestored', this.handleContextRestored);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.clearHeldKeys);
    document.removeEventListener('visibilitychange', this.clearHeldKeys);
    if (this.previewRouteMesh) {
      this.scene.remove(this.previewRouteMesh);
      this.previewRouteMesh.geometry.dispose();
      (this.previewRouteMesh.material as THREE.Material).dispose();
      this.previewRouteMesh = null;
    }
    this.shockwaveGeo.dispose();
    this.controls.dispose();
    disposeObject3D(this.scene);
    this.envTex.dispose();
    this.unsubscribeGfx?.();
    this.unsubscribeGfx = null;
    this.postPipeline?.dispose();
    this.postPipeline = null;
    releaseWebGLContext(this.renderer);
    if (dom.parentNode === this.container) {
      this.container.removeChild(dom);
    }
  }
}
