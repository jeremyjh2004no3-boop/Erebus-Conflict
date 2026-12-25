import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { FactionId, UnitDef } from '../data/types';
import { CAPITAL_WARSHIP_SCALE, UNITS } from '../data/units';
import {
  getCarrierRunwayTexture,
  getFactionDecalTexture,
  getHullNumberTexture,
  getShipHullMaps,
} from './proceduralTextures';
import { createShieldShellMaterial } from './threeCore';

export interface ShipTurretRig {
  pivot: THREE.Group;
  barrelGroup: THREE.Group;
  hardpointIndex: number;
  muzzleLocalDist: number;
  localOffset: THREE.Vector3;
}

export interface EngineNozzleAnchor {
  offset: THREE.Vector3;
  radius: number;
}

export interface AfterburnerConeRef {
  pivot: THREE.Group;
  outerMat: THREE.ShaderMaterial;
  innerMat: THREE.ShaderMaterial;
  baseRadius: number;
  baseLen: number;
  phase: number;
}

export interface BuiltShipModel {
  root: THREE.Group;
  body: THREE.Group;
  turrets: ShipTurretRig[];
  engineGlows: THREE.Mesh[];
  engineNozzles: EngineNozzleAnchor[];
  afterburners: AfterburnerConeRef[];
  shieldMesh: THREE.Mesh;
  radius: number;
}

interface FactionMaterialPack {
  hull: THREE.MeshStandardMaterial;
  hullDark: THREE.MeshStandardMaterial;
  accent: THREE.MeshStandardMaterial;
  trim: THREE.MeshStandardMaterial;
  deck: THREE.MeshStandardMaterial;
  windowGlow: THREE.MeshBasicMaterial;
  engineGlow: THREE.MeshBasicMaterial;
  energyAccent: THREE.MeshBasicMaterial;
  shieldColor: number;
  cockpit: THREE.MeshPhysicalMaterial;
  turretMetal: THREE.MeshStandardMaterial;
  navRed: THREE.MeshBasicMaterial;
  navGreen: THREE.MeshBasicMaterial;
  isThanaric: boolean;
}

const matCache = new Map<FactionId, FactionMaterialPack>();

function getFactionMaterials(faction: FactionId): FactionMaterialPack {
  const cached = matCache.get(faction);
  if (cached) return cached;

  const hullMaps = getShipHullMaps(4);

  const isThanaric = faction === 'thanaric';
  const hull = new THREE.MeshStandardMaterial({
    color: isThanaric ? 0x626b78 : 0xcad3de,
    map: hullMaps.albedoMap,
    bumpMap: hullMaps.bumpMap,
    bumpScale: 0.46,
    roughnessMap: hullMaps.roughnessMap,
    roughness: isThanaric ? 0.90 : 0.86,
    metalness: isThanaric ? 0.48 : 0.28,
  });
  hull.userData.shared = true;

  const hullDark = new THREE.MeshStandardMaterial({
    color: isThanaric ? 0x2b313c : 0x3b4757,
    map: hullMaps.albedoMap,
    bumpMap: hullMaps.bumpMap,
    bumpScale: 0.36,
    roughnessMap: hullMaps.roughnessMap,
    roughness: 0.88,
    metalness: 0.52,
  });
  hullDark.userData.shared = true;

  const accent = new THREE.MeshStandardMaterial({
    color: isThanaric ? 0x992b24 : 0x244263,
    bumpMap: hullMaps.bumpMap,
    bumpScale: 0.28,
    roughnessMap: hullMaps.roughnessMap,
    roughness: 0.82,
    metalness: 0.32,
  });
  accent.userData.shared = true;

  const trim = new THREE.MeshStandardMaterial({
    color: isThanaric ? 0xd4a84f : 0x72c2e8,
    bumpMap: hullMaps.bumpMap,
    bumpScale: 0.16,
    roughnessMap: hullMaps.roughnessMap,
    roughness: 0.62,
    metalness: isThanaric ? 0.68 : 0.48,
    emissive: isThanaric ? 0x2a1803 : 0x082a3d,
    emissiveIntensity: 0.18,
  });
  trim.userData.shared = true;

  const deck = new THREE.MeshStandardMaterial({
    color: isThanaric ? 0x171b22 : 0x1c2531,
    bumpMap: hullMaps.bumpMap,
    bumpScale: 0.22,
    roughnessMap: hullMaps.roughnessMap,
    roughness: 0.96,
    metalness: 0.18,
  });
  deck.userData.shared = true;

  // Selective HDR emissives (> 1.05 threshold triggers tight bloom strictly on glows, zero muddy fog)
  const windowGlow = new THREE.MeshBasicMaterial({
    color: new THREE.Color(isThanaric ? 0xf2be6e : 0x82d4f5).multiplyScalar(1.25),
    toneMapped: false,
  });
  windowGlow.userData.shared = true;

  const engineGlow = new THREE.MeshBasicMaterial({
    color: new THREE.Color(isThanaric ? 0xff822e : 0x3eb8ff).multiplyScalar(1.65),
    toneMapped: false,
  });
  engineGlow.userData.shared = true;

  const energyAccent = new THREE.MeshBasicMaterial({
    color: new THREE.Color(isThanaric ? 0xeb9834 : 0x3cb4eb).multiplyScalar(1.38),
    toneMapped: false,
  });
  energyAccent.userData.shared = true;

  const shieldColor = isThanaric ? 0xf5a847 : 0x38bdf8;

  const cockpit = new THREE.MeshPhysicalMaterial({
    color: isThanaric ? 0x1d1614 : 0x10273b,
    roughness: 0.22,
    metalness: 0.28,
    clearcoat: 0.55,
    clearcoatRoughness: 0.24,
    emissive: isThanaric ? 0x421a06 : 0x0a486b,
    emissiveIntensity: 0.34,
  });
  cockpit.userData.shared = true;

  const turretMetal = new THREE.MeshStandardMaterial({
    color: isThanaric ? 0x4e5764 : 0x7a8a9c,
    bumpMap: hullMaps.bumpMap,
    bumpScale: 0.22,
    roughnessMap: hullMaps.roughnessMap,
    roughness: 0.78,
    metalness: 0.54,
  });
  turretMetal.userData.shared = true;

  const navRed = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0xff3828).multiplyScalar(1.65),
    toneMapped: false,
  });
  navRed.userData.shared = true;

  const navGreen = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0x28ff7a).multiplyScalar(1.55),
    toneMapped: false,
  });
  navGreen.userData.shared = true;

  const pack: FactionMaterialPack = {
    hull, hullDark, accent, trim, deck, windowGlow, engineGlow, energyAccent, shieldColor, cockpit, turretMetal, navRed, navGreen, isThanaric,
  };
  matCache.set(faction, pack);
  return pack;
}

/** Shared tapered cone geometry: base at x=0, tip pointing aft along -X to x=-1. */
let cachedPlumeGeo: THREE.BufferGeometry | null = null;
function getPlumeConeGeo(): THREE.BufferGeometry {
  if (cachedPlumeGeo) return cachedPlumeGeo;
  const g = new THREE.CylinderGeometry(0.14, 1.0, 1.0, 14, 6, true);
  // Rotate so cylinder +Y tip points to -X and base sits at +Y=-0.5 -> shifted to x=0
  g.rotateZ(Math.PI / 2);
  g.translate(-0.5, 0, 0);
  g.userData.shared = true;
  cachedPlumeGeo = g;
  return g;
}

/** NaN-safe additive volumetric Mach afterburner shader (WebGL1/2 compatible). */
function createAfterburnerMaterial(isThanaric: boolean, isCore: boolean): THREE.ShaderMaterial {
  const coreHex = isCore ? 0xffffff : isThanaric ? 0xffd27a : 0xccf4ff;
  const plumeHex = isThanaric ? (isCore ? 0xffaa38 : 0xff4c18) : (isCore ? 0x62d8ff : 0x0c78ff);
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    toneMapped: false,
    uniforms: {
      uTime: { value: 0 },
      uIntensity: { value: 0.72 },
      uCoreColor: { value: new THREE.Color(coreHex) },
      uPlumeColor: { value: new THREE.Color(plumeHex) },
      uIsCore: { value: isCore ? 1.0 : 0.0 },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormalW;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormalW = normalize(normalMatrix * normal + vec3(0.0, 0.0, 0.0001));
        vViewDir = normalize(-mvPos.xyz + vec3(0.0, 0.0, 0.0001));
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uIntensity;
      uniform vec3 uCoreColor;
      uniform vec3 uPlumeColor;
      uniform float uIsCore;
      varying vec2 vUv;
      varying vec3 vNormalW;
      varying vec3 vViewDir;
      void main() {
        // CylinderGeometry uv.y runs 0 at base (nozzle throat) -> 1 at tip (-X tail)
        float t = clamp(vUv.y, 0.0, 1.0);
        float edge = clamp(abs(dot(normalize(vNormalW + vec3(0.0, 0.0, 0.0001)), normalize(vViewDir + vec3(0.0, 0.0, 0.0001)))), 0.0, 1.0);
        float softEdge = pow(max(0.0, edge), mix(1.35, 0.85, uIsCore));
        float axialFade = pow(max(0.0, 1.0 - t), mix(1.75, 2.25, uIsCore));
        float throat = smoothstep(0.0, 0.06, t);
        // Standing Mach shock diamond oscillations travelling aft
        float mach = 0.72 + 0.28 * sin(t * 28.0 - uTime * 26.0);
        float diamond = mix(0.84 + 0.22 * mach, 0.90 + 0.35 * pow(max(0.0, 0.5 + 0.5 * sin(t * 22.0 - uTime * 22.0)), 3.0), uIsCore);
        float alpha = softEdge * axialFade * mix(0.65, 1.0, throat) * uIntensity * mix(1.05, 1.65, uIsCore) * diamond;
        vec3 col = mix(uPlumeColor, uCoreColor, pow(max(0.0, 1.0 - t), 2.1) * (0.45 + 0.55 * uIsCore));
        col *= mix(1.45, 2.15, uIsCore) * (0.5 + 0.65 * uIntensity);
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
      }
    `,
  });
}

/** Build a symmetrical beveled hull slab from XZ half-outline points (nose = +X, starboard = +Z). */
function makeExtrudedSymHull(
  points: [number, number][],
  thickness: number,
  bevelSize = 1.2,
  bevelThickness = 1.0
): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) {
    shape.lineTo(points[i][0], points[i][1]);
  }
  for (let i = points.length - 1; i >= 0; i--) {
    if (points[i][1] !== 0) {
      shape.lineTo(points[i][0], -points[i][1]);
    }
  }
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelSegments: 2,
    steps: 1,
    bevelSize,
    bevelThickness,
  });
  // Rotate so shape (X, Y) maps to horizontal (X, Z) and extrusion depth runs vertically along +Y centered at 0
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, -thickness * 0.5, 0);
  geo.computeVertexNormals();
  return geo;
}

/** Build an asymmetric beveled polygon slab in XZ plane. */
function makeExtrudedPolyXZ(
  pts: [number, number][],
  thickness: number,
  bevel = 0.8
): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i][0], pts[i][1]);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: bevel > 0,
    bevelSegments: 1,
    steps: 1,
    bevelSize: bevel,
    bevelThickness: bevel * 0.8,
  });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, -thickness * 0.5, 0);
  geo.computeVertexNormals();
  return geo;
}

function addBox(
  parent: THREE.Object3D,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  mat: THREE.Material
): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}

function addEngineNozzle(
  parent: THREE.Object3D,
  x: number,
  y: number,
  z: number,
  r: number,
  len: number,
  mats: FactionMaterialPack,
  glowList: THREE.Mesh[]
): void {
  // Armored mounting collar + inner thermal baffle ring
  const collar = new THREE.Mesh(
    new THREE.CylinderGeometry(r * 1.22, r * 1.14, len * 0.34, 14),
    mats.hull
  );
  collar.rotation.z = Math.PI / 2;
  collar.position.set(x + len * 0.26, y, z);
  parent.add(collar);

  const shroud = new THREE.Mesh(
    new THREE.CylinderGeometry(r * 0.84, r * 1.16, len, 14),
    mats.hullDark
  );
  shroud.rotation.z = Math.PI / 2;
  shroud.position.set(x, y, z);
  parent.add(shroud);

  // Recessed glowing reactor bell core throat
  const core = new THREE.Mesh(
    new THREE.CylinderGeometry(r * 0.68, r * 0.68, len * 0.24, 12),
    mats.engineGlow
  );
  core.rotation.z = Math.PI / 2;
  core.position.set(x - len * 0.42, y, z);
  parent.add(core);
  glowList.push(core);

  // Volumetric layered Mach afterburner plume pivoted cleanly at nozzle mouth
  const mouthX = x - len * 0.45;
  const plumePivot = new THREE.Group();
  plumePivot.position.set(mouthX, y, z);
  plumePivot.userData.isAfterburner = true;

  const plumeLen = Math.max(len * 3.1, r * 5.2);
  const outerMat = createAfterburnerMaterial(mats.isThanaric, false);
  const outerMesh = new THREE.Mesh(getPlumeConeGeo(), outerMat);
  outerMesh.scale.set(plumeLen, r * 0.94, r * 0.94);
  outerMesh.userData.isAfterburner = true;
  outerMesh.renderOrder = 3;
  plumePivot.add(outerMesh);

  const innerMat = createAfterburnerMaterial(mats.isThanaric, true);
  const innerMesh = new THREE.Mesh(getPlumeConeGeo(), innerMat);
  innerMesh.scale.set(plumeLen * 0.58, r * 0.48, r * 0.48);
  innerMesh.userData.isAfterburner = true;
  innerMesh.renderOrder = 4;
  plumePivot.add(innerMesh);

  parent.add(plumePivot);

  // Record anchor + cone refs on root body userData for live speed scaling & exhaust trails
  if (!Array.isArray(parent.userData.engineNozzles)) parent.userData.engineNozzles = [];
  if (!Array.isArray(parent.userData.afterburners)) parent.userData.afterburners = [];
  (parent.userData.engineNozzles as EngineNozzleAnchor[]).push({
    offset: new THREE.Vector3(mouthX, y, z),
    radius: r,
  });
  (parent.userData.afterburners as AfterburnerConeRef[]).push({
    pivot: plumePivot,
    outerMat,
    innerMat,
    baseRadius: r,
    baseLen: plumeLen,
    phase: Math.abs(x * 0.37 + z * 1.13 + y * 0.51),
  });
}

// =========================================================================
// CRISP FLUSH NAVAL DECAL PLATES & SYMMETRIC RUNNING LIGHTS
// Zero random scattered blobs — deliberate painted markings & hardpoints
// =========================================================================

const decalMatCache = new Map<string, THREE.MeshStandardMaterial>();

function getDecalMaterial(tex: THREE.CanvasTexture, opaque = false): THREE.MeshStandardMaterial {
  const key = `${tex.uuid}_${opaque ? 'o' : 't'}`;
  const cached = decalMatCache.get(key);
  if (cached) return cached;
  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    transparent: !opaque,
    depthWrite: opaque,
    roughness: 0.72,
    metalness: 0.10,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    alphaTest: opaque ? 0 : 0.04,
  });
  mat.userData.shared = true;
  decalMatCache.set(key, mat);
  return mat;
}

/** Flush horizontal decal plate laid flat in the XZ plane (facing +Y up). */
function addDecalPlate(
  parent: THREE.Object3D,
  tex: THREE.CanvasTexture,
  w: number,
  d: number,
  x: number,
  y: number,
  z: number,
  rotY = 0,
  opaque = false
): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(w, d);
  geo.rotateX(-Math.PI / 2);
  const m = new THREE.Mesh(geo, getDecalMaterial(tex, opaque));
  m.position.set(x, y, z);
  if (rotY !== 0) m.rotation.y = rotY;
  m.renderOrder = opaque ? 0 : 1;
  m.userData.isDecal = true;
  parent.add(m);
  return m;
}

/** Flush vertical decal plate mounted on a broadside flank facing +Z (side=1) or -Z (side=-1). */
function addSideDecalPlate(
  parent: THREE.Object3D,
  tex: THREE.CanvasTexture,
  w: number,
  h: number,
  x: number,
  y: number,
  z: number,
  side: 1 | -1
): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(w, h);
  const m = new THREE.Mesh(geo, getDecalMaterial(tex, false));
  m.position.set(x, y, z);
  m.rotation.y = side > 0 ? 0 : Math.PI;
  m.renderOrder = 1;
  m.userData.isDecal = true;
  parent.add(m);
  return m;
}

/** Small, clean symmetric port (red) / starboard (green) navigation beacons at actual prow/stern hardpoints. */
function addHullNavLights(
  body: THREE.Group,
  rawUnit: UnitDef,
  mats: FactionMaterialPack
): void {
  if (rawUnit.isStarfighter || rawUnit.shipClass === 'base' || rawUnit.shipClass === 'structure') return;
  const hl = rawUnit.length * 0.5;
  const hw = rawUnit.width * 0.5;
  const r =
    rawUnit.shipClass === 'capital' ? 0.62
    : rawUnit.shipClass === 'cruiser' ? 0.48
    : rawUnit.shipClass === 'frigate' ? 0.36
    : 0.28;
  const y =
    rawUnit.shipClass === 'capital' ? 3.8
    : rawUnit.shipClass === 'cruiser' ? 2.6
    : rawUnit.shipClass === 'frigate' ? 1.8
    : 1.3;

  const anchors: Array<[number, number]> = rawUnit.shipClass === 'corvette'
    ? [[hl * 0.52, hw * 0.52], [-hl * 0.72, hw * 0.62]]
    : [[hl * 0.68, hw * 0.36], [0, hw * 0.88], [-hl * 0.82, hw * 0.72]];

  const beaconGeo = new THREE.SphereGeometry(r, 8, 6);
  for (const [ax, az] of anchors) {
    for (const s of [-1, 1]) {
      const m = new THREE.Mesh(beaconGeo, s > 0 ? mats.navGreen : mats.navRed);
      m.position.set(ax, y, s * az);
      m.userData.isNavLight = true;
      body.add(m);
    }
  }
}

const HULL_CODES: Record<string, string> = {
  mars: 'DD-01',
  imperator: 'BB-01',
  alpha: 'CV-01',
  aurelius: 'CV-02',
  revered: 'CV-04',
  xeraphen: 'BC-03',
  praetor: 'CA-07',
  striker: 'CG-12',
  aegis: 'CL-05',
  lancer: 'FF-08',
  vindicator: 'FF-14',
  bastion: 'AR-02',
  hound: 'DE-09',
  sentinel: 'CT-04',
  stalker: 'SR-06',
  wasp: 'CT-11',
  hornet: 'CT-18',
  ghost: 'SR-03',
  mantis: 'SK-07',
};

function getHullCode(unitId: string): string {
  return HULL_CODES[unitId] ?? '01';
}

function addWindowStrip(
  parent: THREE.Object3D,
  x: number,
  y: number,
  z: number,
  lenX: number,
  count: number,
  mats: FactionMaterialPack,
  height = 0.65
): void {
  const seg = Math.max(0.55, lenX / (count * 2));
  const step = lenX / Math.max(1, count);
  for (let i = 0; i < count; i++) {
    const px = x - lenX * 0.5 + step * (i + 0.5);
    addBox(parent, seg, height, 0.5, px, y, z, mats.windowGlow);
  }
}

function addAntenna(
  parent: THREE.Object3D,
  x: number,
  y: number,
  z: number,
  height: number,
  mats: FactionMaterialPack
): void {
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.36, height, 6), mats.hullDark);
  mast.position.set(x, y + height * 0.5, z);
  parent.add(mast);
  // Crossbar dipole
  addBox(parent, 0.28, 0.22, height * 0.32, x, y + height * 0.72, z, mats.turretMetal);
  const tip = new THREE.Mesh(new THREE.SphereGeometry(0.3, 6, 6), mats.energyAccent);
  tip.position.set(x, y + height, z);
  parent.add(tip);
}

function addRadarDish(
  parent: THREE.Object3D,
  x: number,
  y: number,
  z: number,
  scale: number,
  mats: FactionMaterialPack
): void {
  const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.45 * scale, 0.7 * scale, 2.2 * scale, 8), mats.hullDark);
  pedestal.position.set(x, y + 1.1 * scale, z);
  parent.add(pedestal);
  const bar = addBox(parent, 0.85 * scale, 1.1 * scale, 4.6 * scale, x, y + 2.5 * scale, z, mats.turretMetal);
  bar.rotation.y = 0.25;
  addBox(parent, 0.35 * scale, 0.35 * scale, 4.9 * scale, x + 0.35 * scale, y + 2.5 * scale, z, mats.trim);
}

function addVentralKeel(
  parent: THREE.Object3D,
  len: number,
  depth: number,
  width: number,
  x: number,
  yTop: number,
  mats: FactionMaterialPack
): void {
  const keel = addBox(parent, len, depth, width, x, yTop - depth * 0.5, 0, mats.hullDark);
  keel.castShadow = false;
  addBox(parent, len * 0.72, depth * 0.55, width * 0.58, x - len * 0.04, yTop - depth * 1.1, 0, mats.deck);
}

function addBroadsideCasemates(
  parent: THREE.Object3D,
  xStart: number,
  xEnd: number,
  y: number,
  zHalf: number,
  count: number,
  scale: number,
  mats: FactionMaterialPack
): void {
  const step = count > 1 ? (xEnd - xStart) / (count - 1) : 0;
  for (let i = 0; i < count; i++) {
    const px = count > 1 ? xStart + i * step : (xStart + xEnd) * 0.5;
    for (const s of [-1, 1]) {
      const gunGroup = new THREE.Group();
      gunGroup.position.set(px, y, s * zHalf);
      // Slight forward-angled sponson bias matching broadside firing lines
      gunGroup.rotation.y = s * -0.10;

      // Armored casemate backing block + beveled top hood + trim collar
      addBox(gunGroup, 4.4 * scale, 2.2 * scale, 2.1 * scale, 0, 0, -s * 0.35 * scale, mats.hullDark);
      addBox(gunGroup, 3.6 * scale, 0.55 * scale, 2.5 * scale, 0, 1.15 * scale, s * 0.25 * scale, mats.hull);
      addBox(gunGroup, 3.2 * scale, 1.55 * scale, 1.5 * scale, 0, -0.05 * scale, s * 0.55 * scale, mats.turretMetal);
      // Recessed dark gun embrasure slit
      addBox(gunGroup, 2.6 * scale, 0.72 * scale, 0.55 * scale, 0, 0.0, s * 1.18 * scale, mats.deck);
      // Twin protruding casemate barrels with recoil sleeves & muzzle collars
      for (const bx of [-0.62 * scale, 0.62 * scale]) {
        const sleeve = new THREE.Mesh(
          new THREE.CylinderGeometry(0.28 * scale, 0.31 * scale, 1.3 * scale, 8),
          mats.turretMetal
        );
        sleeve.rotation.x = Math.PI / 2;
        sleeve.position.set(bx, 0, s * 1.55 * scale);
        gunGroup.add(sleeve);

        const barrel = new THREE.Mesh(
          new THREE.CylinderGeometry(0.16 * scale, 0.22 * scale, 3.6 * scale, 8),
          mats.hullDark
        );
        barrel.rotation.x = Math.PI / 2;
        barrel.position.set(bx, 0, s * 2.55 * scale);
        gunGroup.add(barrel);

        const muzzle = new THREE.Mesh(
          new THREE.CylinderGeometry(0.23 * scale, 0.20 * scale, 0.45 * scale, 8),
          mats.trim
        );
        muzzle.rotation.x = Math.PI / 2;
        muzzle.position.set(bx, 0, s * 4.28 * scale);
        gunGroup.add(muzzle);
      }
      parent.add(gunGroup);
    }
  }
}

function addRadiatorFin(
  parent: THREE.Object3D,
  x: number,
  y: number,
  z: number,
  len: number,
  height: number,
  mats: FactionMaterialPack
): void {
  addBox(parent, len, height, 0.65, x, y, z, mats.hullDark);
  addBox(parent, len * 0.85, height * 0.22, 0.82, x, y + height * 0.35, z, mats.accent);
}

function addBridgeTower(
  parent: THREE.Object3D,
  x: number,
  yBase: number,
  z: number,
  len: number,
  width: number,
  height: number,
  mats: FactionMaterialPack
): void {
  // Lower armored plinth & chamfered side buttresses
  addBox(parent, len * 1.16, height * 0.36, width * 1.08, x - len * 0.04, yBase + height * 0.18, z, mats.hullDark);
  addBox(parent, len * 0.96, height * 0.12, width * 1.14, x - len * 0.04, yBase + height * 0.36, z, mats.trim);
  // Main citadel conning tier
  addBox(parent, len * 0.86, height * 0.42, width * 0.82, x - len * 0.06, yBase + height * 0.62, z, mats.hull);
  // Side armored sponson deck wings
  for (const s of [-1, 1]) {
    addBox(parent, len * 0.54, height * 0.16, width * 0.24, x + len * 0.04, yBase + height * 0.72, z + s * width * 0.52, mats.hullDark);
  }
  // Upper armored command bridge + crisp wrap-around forward/flank visor hood
  addBox(parent, len * 0.54, height * 0.28, width * 1.08, x + len * 0.04, yBase + height * 0.96, z, mats.hullDark);
  addBox(parent, len * 0.58, height * 0.08, width * 1.12, x + len * 0.06, yBase + height * 1.10, z, mats.hull);
  // Lit command bridge visor slit wrapping forward face & wingtips
  addBox(parent, len * 0.12, height * 0.10, width * 0.96, x + len * 0.29, yBase + height * 0.96, z, mats.windowGlow);
  addBox(parent, len * 0.26, height * 0.09, width * 0.06, x + len * 0.16, yBase + height * 0.96, z + width * 0.53, mats.windowGlow);
  addBox(parent, len * 0.26, height * 0.09, width * 0.06, x + len * 0.16, yBase + height * 0.96, z - width * 0.53, mats.windowGlow);

  // Twin aft armored exhaust funnel cowls
  for (const s of [-1, 1]) {
    addBox(parent, len * 0.26, height * 0.52, width * 0.20, x - len * 0.44, yBase + height * 0.62, z + s * width * 0.20, mats.hullDark);
    addBox(parent, len * 0.22, height * 0.08, width * 0.16, x - len * 0.44, yBase + height * 0.90, z + s * width * 0.20, mats.deck);
  }

  // Heavy optical rangefinder wingbar atop bridge with end optic housings
  addBox(parent, len * 0.18, height * 0.14, width * 0.92, x + len * 0.04, yBase + height * 1.20, z, mats.turretMetal);
  for (const s of [-1, 1]) {
    addBox(parent, len * 0.24, height * 0.18, width * 0.12, x + len * 0.04, yBase + height * 1.20, z + s * width * 0.48, mats.hullDark);
    addBox(parent, len * 0.06, height * 0.10, width * 0.08, x + len * 0.16, yBase + height * 1.20, z + s * width * 0.48, mats.energyAccent);
  }

  addWindowStrip(parent, x - len * 0.06, yBase + height * 0.62, z + width * 0.42, len * 0.58, 4, mats, height * 0.085);
  addWindowStrip(parent, x - len * 0.06, yBase + height * 0.62, z - width * 0.42, len * 0.58, 4, mats, height * 0.085);
  addRadarDish(parent, x - len * 0.08, yBase + height * 1.18, z, Math.max(0.7, width * 0.068), mats);
  addAntenna(parent, x - len * 0.20, yBase + height * 1.12, z + width * 0.28, height * 0.62, mats);
  addAntenna(parent, x - len * 0.20, yBase + height * 1.12, z - width * 0.28, height * 0.48, mats);
}

/** High-clarity sculpted naval artillery turret: stepped barbette, sloped cupola, rangefinder ears, bustle, recoil sleeves, bore evacuators & muzzle brakes. */
function buildTurretMesh(
  size: number,
  twin: boolean,
  mats: FactionMaterialPack
): { pivot: THREE.Group; barrelGroup: THREE.Group; muzzleDist: number } {
  const pivot = new THREE.Group();

  // Stepped circular armored barbette foundation + deck trim ring
  const baseOuter = new THREE.Mesh(
    new THREE.CylinderGeometry(size * 1.02, size * 1.18, size * 0.30, 14),
    mats.hullDark
  );
  baseOuter.position.y = size * 0.14;
  pivot.add(baseOuter);

  const trimRing = new THREE.Mesh(
    new THREE.CylinderGeometry(size * 0.96, size * 0.98, size * 0.10, 14),
    mats.trim
  );
  trimRing.position.y = size * 0.32;
  pivot.add(trimRing);

  const ringNeck = new THREE.Mesh(
    new THREE.CylinderGeometry(size * 0.86, size * 0.92, size * 0.20, 14),
    mats.hullDark
  );
  ringNeck.position.y = size * 0.44;
  pivot.add(ringNeck);

  // Sloped armored main turret cupola & forward cheek armor
  const housing = addBox(pivot, size * 1.56, size * 0.56, size * 1.24, -size * 0.08, size * 0.72, 0, mats.hull);
  housing.rotation.z = -0.04;
  // Slightly wider angled lower armor skirt
  addBox(pivot, size * 1.66, size * 0.26, size * 1.38, -size * 0.06, size * 0.54, 0, mats.turretMetal);
  // Sloped heavy top turret roof plate + commander hatch
  addBox(pivot, size * 1.12, size * 0.14, size * 1.04, -size * 0.14, size * 1.02, 0, mats.hullDark);
  const hatch = new THREE.Mesh(new THREE.CylinderGeometry(size * 0.22, size * 0.24, size * 0.12, 8), mats.turretMetal);
  hatch.position.set(-size * 0.42, size * 1.11, -size * 0.22);
  pivot.add(hatch);

  // Aft armored ammo bustle counterweight + subtle glowing breech vent slits
  addBox(pivot, size * 0.62, size * 0.48, size * 1.06, -size * 0.92, size * 0.70, 0, mats.hullDark);
  addBox(pivot, size * 0.08, size * 0.12, size * 0.66, -size * 1.24, size * 0.72, 0, mats.energyAccent);

  // Flank armored optical rangefinder ears with dark lens faces
  for (const s of [-1, 1]) {
    addBox(pivot, size * 0.34, size * 0.24, size * 0.36, -size * 0.12, size * 0.86, s * size * 0.76, mats.turretMetal);
    addBox(pivot, size * 0.10, size * 0.14, size * 0.20, size * 0.06, size * 0.86, s * size * 0.80, mats.cockpit);
  }

  // Sloped armored gun mantlet collar + recessed dark embrasure
  addBox(pivot, size * 0.40, size * 0.48, size * 0.98, size * 0.66, size * 0.70, 0, mats.turretMetal);
  addBox(pivot, size * 0.18, size * 0.36, size * 0.84, size * 0.78, size * 0.70, 0, mats.deck);

  // Elevated naval gun barrels (recoil jacket + bore evacuator + tapered barrel + muzzle brake!)
  const barrelGroup = new THREE.Group();
  barrelGroup.position.set(size * 0.48, size * 0.72, 0);
  barrelGroup.rotation.z = 0.08;
  const bLen = size * 2.38;

  const addNavalBarrel = (zOff: number, radMul: number, lenMul: number) => {
    const bl = bLen * lenMul;
    const baseR = size * 0.20 * radMul;
    const tipR = size * 0.125 * radMul;

    // Armored recoil jacket sleeve
    const sleeve = new THREE.Mesh(
      new THREE.CylinderGeometry(baseR * 1.28, baseR * 1.38, bl * 0.32, 10),
      mats.turretMetal
    );
    sleeve.rotation.z = Math.PI / 2;
    sleeve.position.set(bl * 0.20, 0, zOff);
    barrelGroup.add(sleeve);

    // Main tapered cannon tube
    const tube = new THREE.Mesh(
      new THREE.CylinderGeometry(tipR, baseR, bl, 10),
      mats.hullDark
    );
    tube.rotation.z = Math.PI / 2;
    tube.position.set(bl * 0.50, 0, zOff);
    barrelGroup.add(tube);

    // Mid-barrel cylindrical bore evacuator / fume extractor bulge
    const evac = new THREE.Mesh(
      new THREE.CylinderGeometry(baseR * 0.96, baseR * 1.04, bl * 0.16, 10),
      mats.hull
    );
    evac.rotation.z = Math.PI / 2;
    evac.position.set(bl * 0.62, 0, zOff);
    barrelGroup.add(evac);

    // Flared muzzle brake ring + crisp bore tip highlight
    const muzzle = new THREE.Mesh(
      new THREE.CylinderGeometry(tipR * 1.48, tipR * 1.24, size * 0.24 * radMul, 10),
      mats.trim
    );
    muzzle.rotation.z = Math.PI / 2;
    muzzle.position.set(bl * 0.98, 0, zOff);
    barrelGroup.add(muzzle);

    const bore = new THREE.Mesh(
      new THREE.CylinderGeometry(tipR * 0.72, tipR * 0.72, size * 0.08 * radMul, 8),
      mats.deck
    );
    bore.rotation.z = Math.PI / 2;
    bore.position.set(bl * 1.02, 0, zOff);
    barrelGroup.add(bore);
  };

  if (twin) {
    addNavalBarrel(-size * 0.28, 0.92, 1.0);
    addNavalBarrel(size * 0.28, 0.92, 1.0);
  } else {
    addNavalBarrel(0, 1.22, 1.12);
  }

  pivot.add(barrelGroup);
  return { pivot, barrelGroup, muzzleDist: size * 0.48 + bLen * 1.05 };
}

// =========================================================================
// INDIVIDUAL HERO & ROLE SILHOUETTE BUILDERS
// =========================================================================

function buildMarsDestroyer(body: THREE.Group, mats: FactionMaterialPack, glows: THREE.Mesh[]): void {
  // Primary angular wedge hull
  const main = new THREE.Mesh(
    makeExtrudedSymHull(
      [
        [62, 0],
        [52, 8],
        [16, 21],
        [-30, 26],
        [-54, 21],
        [-60, 12],
        [-60, 0],
      ],
      9.5,
      1.8,
      1.6
    ),
    mats.hull
  );
  body.add(main);

  // Split crimson armor prow plates + gold trim spine
  const prowL = new THREE.Mesh(
    makeExtrudedPolyXZ([[58, 3], [22, 16], [8, 12], [44, 2]], 2.2, 0.5),
    mats.accent
  );
  prowL.position.y = 5.4;
  body.add(prowL);
  const prowR = new THREE.Mesh(
    makeExtrudedPolyXZ([[58, -3], [44, -2], [8, -12], [22, -16]], 2.2, 0.5),
    mats.accent
  );
  prowR.position.y = 5.4;
  body.add(prowR);

  // Dorsal spine armor ridge + gold bevel strip
  addBox(body, 90, 3.2, 10, -4, 6.4, 0, mats.hullDark);
  addBox(body, 66, 1.0, 2.2, 6, 8.2, 0, mats.trim);

  // Heavy flanking plasma sponsons (secondary read)
  for (const s of [-1, 1]) {
    const sponson = new THREE.Mesh(
      makeExtrudedPolyXZ(
        [
          [20, s * 17],
          [-26, s * 22],
          [-38, s * 28],
          [-4, s * 29],
          [22, s * 23],
        ],
        6.2,
        0.9
      ),
      mats.hullDark
    );
    sponson.position.y = 0.6;
    body.add(sponson);
    addBox(body, 28, 1.2, 2.0, -4, 4.2, s * 24, mats.accent);
    // Ventral/side recessed modular hangar slit + armored framing
    addBox(body, 20, 2.4, 2.2, -14, -1.6, s * 26.5, mats.deck);
    addBox(body, 16, 0.5, 0.7, -14, -1.6, s * 27.6, mats.energyAccent);
    // Aft dorsal radiator fins
    addRadiatorFin(body, -44, 4.2, s * 15, 16, 5.2, mats);
  }

  // Armored ventral keel & forward sensor chin dome
  addVentralKeel(body, 74, 5.4, 15, -6, -4.4, mats);
  const chinDome = new THREE.Mesh(new THREE.SphereGeometry(4.2, 10, 8), mats.hullDark);
  chinDome.scale.set(1.8, 0.6, 1.0);
  chinDome.position.set(34, -4.8, 0);
  body.add(chinDome);

  // Broadside secondary naval gun casemates
  addBroadsideCasemates(body, -2, 26, 2.2, 20.5, 4, 1.05, mats);

  // Armored prow ram ridge
  addBox(body, 14, 4.2, 5.2, 56, 0.5, 0, mats.hullDark);
  addBox(body, 10, 1.0, 2.0, 56, 5.8, 0, mats.trim);

  // Dual armored bridge citadel
  addBridgeTower(body, -30, 6.5, 0, 22, 17, 13.5, mats);
  // Broadside lit porthole windows
  addWindowStrip(body, 18, 2.6, 16, 22, 4, mats, 0.65);
  addWindowStrip(body, 18, 2.6, -16, 22, 4, mats, 0.65);

  // Crisp painted Thanaric decals: bow emblems, recognition stripes, hull ID & hangar hazard bars
  const thanEmblem = getFactionDecalTexture('thanaric', 'emblem');
  const thanStripe = getFactionDecalTexture('thanaric', 'stripe');
  const thanHazard = getFactionDecalTexture('thanaric', 'hazard');
  const marsId = getHullNumberTexture('DD-01', 'thanaric');
  addDecalPlate(body, thanStripe, 30, 4.4, -20, 6.45, 16.5, -0.10);
  addDecalPlate(body, thanStripe, 30, 4.4, -20, 6.45, -16.5, 0.10);
  addDecalPlate(body, thanEmblem, 10.5, 10.5, 36, 6.48, 0);
  addDecalPlate(body, marsId, 11.5, 5.8, -42, 6.46, 0);
  for (const s of [-1, 1]) {
    addSideDecalPlate(body, thanHazard, 18, 1.3, -14, 0.1, s * 27.7, s as 1 | -1);
  }

  // 4 shrouded heavy Imperial engines
  addEngineNozzle(body, -60, 0.8, -13, 4.2, 8.5, mats, glows);
  addEngineNozzle(body, -60, 0.8, -5.2, 4.8, 9.5, mats, glows);
  addEngineNozzle(body, -60, 0.8, 5.2, 4.8, 9.5, mats, glows);
  addEngineNozzle(body, -60, 0.8, 13, 4.2, 8.5, mats, glows);
}

function buildImperatorDreadnought(body: THREE.Group, mats: FactionMaterialPack, glows: THREE.Mesh[]): void {
  // Twin-forked colossal siege hull flanking central Supercannon trench
  for (const s of [-1, 1]) {
    const fork = new THREE.Mesh(
      makeExtrudedPolyXZ(
        [
          [85, s * 5.2],
          [82, s * 13.5],
          [24, s * 27],
          [-48, s * 36],
          [-78, s * 30],
          [-84, s * 16],
          [-82, s * 4.5],
        ],
        13.5,
        1.8
      ),
      mats.hull
    );
    body.add(fork);

    // Massive crimson dreadnought armor plates & gold edging
    const plate = new THREE.Mesh(
      makeExtrudedPolyXZ(
        [
          [72, s * 7.8],
          [16, s * 22],
          [-34, s * 28],
          [-48, s * 14],
          [14, s * 9.5],
        ],
        3.0,
        0.7
      ),
      mats.accent
    );
    plate.position.y = 7.4;
    body.add(plate);
    addBox(body, 66, 1.2, 2.2, 34, 9.1, s * 13.5, mats.trim);
    addWindowStrip(body, 14, 4.0, s * 24, 34, 5, mats, 0.9);
  }

  // Spine chassis tying aft engine block together
  addBox(body, 108, 11.5, 18, -32, -0.5, 0, mats.hullDark);

  // COLOSSAL Supercannon recessed accelerator barrel & glowing plasma coils
  addBox(body, 102, 5.2, 7.6, 30, 1.0, 0, mats.hullDark);
  for (let i = 0; i < 6; i++) {
    const cx = -2 + i * 14.5;
    addBox(body, 3.2, 6.2, 10.6, cx, 1.6, 0, mats.energyAccent);
  }
  // Supercannon firing muzzle core
  const muzzleCore = new THREE.Mesh(new THREE.CylinderGeometry(2.8, 2.8, 14, 12), mats.energyAccent);
  muzzleCore.rotation.z = Math.PI / 2;
  muzzleCore.position.set(78, 1.2, 0);
  body.add(muzzleCore);
  glows.push(muzzleCore);

  // Heavy side armored bastions + broadside gun decks + dorsal armor arches
  for (const s of [-1, 1]) {
    addBox(body, 40, 8.2, 9.5, -18, 4.8, s * 30, mats.hullDark);
    addBox(body, 18, 2.2, 1.6, -18, 9.2, s * 30, mats.trim);
    addRadiatorFin(body, -58, 5.8, s * 22, 22, 7.2, mats);
    // Side keel armor buttress beneath each twin fork
    addBox(body, 96, 5.2, 14, -8, -8.5, s * 16, mats.hullDark);
    // Prow reinforced ramming blade
    addBox(body, 14, 7.0, 4.2, 86, -0.5, s * 9.5, mats.turretMetal);
  }
  addBroadsideCasemates(body, -34, 48, 2.0, 31, 6, 1.25, mats);
  // Structural cross-arches spanning the Supercannon accelerator trench
  for (let i = 0; i < 3; i++) {
    addBox(body, 5.5, 2.4, 21, 6 + i * 24, 6.2, 0, mats.hullDark);
  }

  // Triple-tier Imperial Cathedral Bridge + twin secondary sensor masts
  addBridgeTower(body, -46, 6.5, 0, 34, 24, 20, mats);
  addRadarDish(body, -16, 10.6, 18, 1.15, mats);
  addRadarDish(body, -16, 10.6, -18, 1.15, mats);

  // Crisp Dreadnought hull decals: Imperial emblems on twin armor forks, "BB-01" ID & trench hazard warning bars
  const impEmblem = getFactionDecalTexture('thanaric', 'emblem');
  const impStripe = getFactionDecalTexture('thanaric', 'stripe');
  const impHazard = getFactionDecalTexture('thanaric', 'hazard');
  const impId = getHullNumberTexture('BB-01', 'thanaric');
  for (const s of [-1, 1]) {
    addDecalPlate(body, impEmblem, 15, 15, 16, 9.7, s * 17.5);
    addDecalPlate(body, impId, 16, 8, 52, 9.7, s * 12.2);
    addDecalPlate(body, impStripe, 36, 5.2, -32, 9.65, s * 24.5);
    addDecalPlate(body, impHazard, 72, 2.5, 32, 8.65, s * 7.2);
    addSideDecalPlate(body, impId, 18, 6.2, 30, 1.8, s * 26.8, s as 1 | -1);
  }

  // 6 heavy thruster bells
  for (const z of [-24, -14, -5.5, 5.5, 14, 24]) {
    addEngineNozzle(body, -83, 0.5, z, Math.abs(z) < 10 ? 5.8 : 4.6, 11, mats, glows);
  }
}

function buildAlphaCarrier(body: THREE.Group, mats: FactionMaterialPack, glows: THREE.Mesh[]): void {
  // Twin modular catamaran armored hulls around long OPEN flight deck
  for (const s of [-1, 1]) {
    const hull = new THREE.Mesh(
      makeExtrudedPolyXZ(
        [
          [72, s * 10],
          [56, s * 22],
          [16, s * 35],
          [-56, s * 35],
          [-72, s * 24],
          [-72, s * 11],
        ],
        10.0,
        1.5
      ),
      mats.hull
    );
    body.add(hull);

    // Dark graphite wing ribs & reactor side pods
    addBox(body, 74, 3.6, 8.5, -6, 6.2, s * 24, mats.hullDark);
    addBox(body, 36, 4.5, 6.5, -24, 1.8, s * 35.5, mats.accent);
    addBox(body, 28, 1.2, 1.6, 22, 6.5, s * 16.5, mats.energyAccent);
  }

  // Long recessed OPEN illuminated central flight deck runway + crisp painted runway markings!
  addBox(body, 134, 2.4, 23, -2, -2.2, 0, mats.deck);
  addDecalPlate(body, getCarrierRunwayTexture('vantex'), 128, 21.5, -2, -0.92, 0, 0, true);
  // Subtle recessed edge runway guidance strips
  for (let i = 0; i < 6; i++) {
    const rx = -46 + i * 20;
    addBox(body, 5.5, 0.35, 0.7, rx, -0.75, -10.8, mats.energyAccent);
    addBox(body, 5.5, 0.35, 0.7, rx, -0.75, 10.8, mats.energyAccent);
  }
  // Aft hangar gantry arch + overhead crane truss spanning over runway
  addBox(body, 18, 9.5, 29, -56, 4.8, 0, mats.hullDark);
  addBox(body, 20, 1.5, 31, -56, 9.6, 0, mats.hull);
  addBox(body, 4.5, 1.1, 22, -46.8, 7.6, 0, mats.energyAccent);
  addDecalPlate(body, getFactionDecalTexture('vantex', 'hazard'), 3.2, 22, -47.2, 10.42, 0, Math.PI / 2);
  addBox(body, 6.5, 1.6, 30, 12, 8.2, 0, mats.turretMetal);
  // Heavy underside cross-bracing keel trusses connecting twin hulls
  for (const kx of [-44, -12, 20, 44]) {
    addBox(body, 8.5, 3.8, 34, kx, -5.2, 0, mats.hullDark);
  }
  addBroadsideCasemates(body, -30, 30, 1.5, 35.8, 4, 1.0, mats);

  // Offset Vantex command island tower (starboard side, real carrier silhouette!)
  addBridgeTower(body, -14, 7.6, 24, 26, 12, 15, mats);
  addRadarDish(body, 24, 7.4, -24, 1.05, mats);
  addWindowStrip(body, 28, 2.8, -32, 24, 4, mats, 0.65);
  addWindowStrip(body, 28, 2.8, 32, 24, 4, mats, 0.65);

  // Crisp Vantex Winged Hex emblems, racing stripes & stenciled "CV-01" hull numbers
  const vanEmblem = getFactionDecalTexture('vantex', 'emblem');
  const vanStripe = getFactionDecalTexture('vantex', 'stripe');
  const cvId = getHullNumberTexture('CV-01', 'vantex');
  for (const s of [-1, 1]) {
    addDecalPlate(body, vanEmblem, 13.5, 13.5, 42, 6.62, s * 18.5);
    addDecalPlate(body, cvId, 16, 7.8, -46, 8.12, s * 24.5);
    addDecalPlate(body, vanStripe, 34, 4.4, 12, 8.12, s * 24.5);
    addSideDecalPlate(body, cvId, 16, 5.8, 36, 1.4, s * 33.8, s as 1 | -1);
  }

  // Modular engine banks on twin sterns
  addEngineNozzle(body, -73, 0, -24, 4.6, 9, mats, glows);
  addEngineNozzle(body, -73, 0, -16, 4.2, 8.5, mats, glows);
  addEngineNozzle(body, -73, 0, 16, 4.2, 8.5, mats, glows);
  addEngineNozzle(body, -73, 0, 24, 4.6, 9, mats, glows);
}

function buildWaspCorvette(body: THREE.Group, mats: FactionMaterialPack, glows: THREE.Mesh[]): void {
  // Compact aggressive twin-mandible Vantex gunship corvette
  const chassis = new THREE.Mesh(
    makeExtrudedSymHull(
      [
        [10, 0],
        [18, 4.6],
        [19.5, 8.2],
        [4, 10.2],
        [-12, 9.0],
        [-18, 5.5],
        [-18, 0],
      ],
      4.4,
      0.85,
      0.75
    ),
    mats.hull
  );
  body.add(chassis);

  // Ventral keel + armored dorsal superstructure
  addVentralKeel(body, 22, 2.2, 6.8, -1, -2.1, mats);
  addBox(body, 15, 2.0, 9.6, -2, 2.8, 0, mats.hullDark);
  addBox(body, 9, 0.9, 6.2, -3.5, 4.0, 0, mats.hull);
  addBox(body, 5.5, 1.35, 4.2, 5.5, 3.1, 0, mats.cockpit);
  addAntenna(body, -6.5, 4.2, 0, 5.0, mats);
  for (const s of [-1, 1]) {
    // Twin forward mandible gun barrels + capacitor strips
    addBox(body, 14, 2.2, 2.8, 12, 0.2, s * 6.6, mats.hull);
    addBox(body, 6.5, 0.75, 1.0, 17.2, 0.85, s * 6.6, mats.energyAccent);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.52, 7.2, 6), mats.turretMetal);
    barrel.rotation.z = Math.PI / 2;
    barrel.position.set(20.5, 0.1, s * 6.6);
    body.add(barrel);
    // Outrigger radiator fins
    addRadiatorFin(body, -10, 0.6, s * 9.8, 9.5, 3.2, mats);
    addWindowStrip(body, -2, 1.0, s * 9.3, 12, 3, mats, 0.55);
    addEngineNozzle(body, -17.5, 0.2, s * 5.2, 2.5, 5.6, mats, glows);
  }
}

function buildPiercerFighter(body: THREE.Group, mats: FactionMaterialPack, glows: THREE.Mesh[]): void {
  // Crisp angular swept-blade Thanaric fighter with nose spike & ventral intake
  const fuse = new THREE.Mesh(
    makeExtrudedSymHull(
      [
        [12.2, 0],
        [4.8, 2.1],
        [-7.8, 2.7],
        [-10.8, 1.4],
        [-10.8, 0],
      ],
      2.2,
      0.38,
      0.36
    ),
    mats.hull
  );
  body.add(fuse);

  // Dorsal spine & ventral intake scoop
  addBox(body, 10.5, 0.9, 1.5, -2.5, 1.35, 0, mats.hullDark);
  addBox(body, 5.8, 0.85, 2.2, 0.6, -1.2, 0, mats.hullDark);
  addBox(body, 3.2, 0.25, 0.8, 8.8, 0.9, 0, mats.trim);

  // Swept armored crimson wing blades & twin vertical tail fins
  for (const s of [-1, 1]) {
    const wing = new THREE.Mesh(
      makeExtrudedPolyXZ(
        [
          [3.6, s * 2.0],
          [-6.0, s * 9.0],
          [-10.0, s * 8.0],
          [-7.6, s * 2.2],
        ],
        0.95,
        0.22
      ),
      mats.accent
    );
    wing.position.y = -0.2;
    body.add(wing);
    // Wingtip laser cannon barrel + vertical stabilizer + gold trim
    const cannon = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 6.8, 6), mats.turretMetal);
    cannon.rotation.z = Math.PI / 2;
    cannon.position.set(1.2, 0.2, s * 7.2);
    body.add(cannon);
    addBox(body, 4.4, 0.35, 0.6, -5.8, 0.55, s * 4.7, mats.trim);
    const fin = addBox(body, 3.6, 2.2, 0.4, -7.8, 1.6, s * 2.4, mats.hullDark);
    fin.rotation.x = s * 0.32;
    addEngineNozzle(body, -10.6, 0, s * 1.45, 1.2, 3.0, mats, glows);
  }
  // Raised cockpit canopy
  const canopy = new THREE.Mesh(new THREE.BoxGeometry(5.0, 1.38, 2.2), mats.cockpit);
  canopy.position.set(1.4, 1.45, 0);
  body.add(canopy);
}

function buildLynxFighter(body: THREE.Group, mats: FactionMaterialPack, glows: THREE.Mesh[]): void {
  // Sleek modular split-wing Vantex delta fighter with forward canards & twin booms
  const fuse = new THREE.Mesh(
    makeExtrudedSymHull(
      [
        [11.4, 0],
        [4.2, 1.9],
        [-7.2, 2.3],
        [-9.8, 1.2],
        [-9.8, 0],
      ],
      2.0,
      0.34,
      0.32
    ),
    mats.hull
  );
  body.add(fuse);
  addBox(body, 7.8, 0.75, 1.4, -2.2, 1.2, 0, mats.hullDark);
  addBox(body, 5.2, 0.72, 1.9, 1.2, -1.05, 0, mats.hullDark);

  for (const s of [-1, 1]) {
    // Forward canard fins
    const canard = new THREE.Mesh(
      makeExtrudedPolyXZ([[6.8, s * 1.4], [2.2, s * 4.4], [1.2, s * 3.9], [3.0, s * 1.6]], 0.52, 0.14),
      mats.hullDark
    );
    body.add(canard);
    // Split main wings with cyan glow strip & wingtip rails
    const wing = new THREE.Mesh(
      makeExtrudedPolyXZ([[1.2, s * 1.9], [-5.2, s * 9.3], [-9.4, s * 7.4], [-6.8, s * 1.9]], 0.78, 0.2),
      mats.hull
    );
    body.add(wing);
    addBox(body, 5.0, 0.36, 0.55, -4.6, 0.58, s * 5.2, mats.energyAccent);
    addBox(body, 4.4, 1.5, 0.45, -7.2, 0.9, s * 8.6, mats.hullDark);
    const cannon = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 5.6, 6), mats.turretMetal);
    cannon.rotation.z = Math.PI / 2;
    cannon.position.set(-1.6, 0.15, s * 8.6);
    body.add(cannon);
    addEngineNozzle(body, -9.8, 0, s * 1.75, 1.1, 2.8, mats, glows);
  }
  const canopy = new THREE.Mesh(new THREE.BoxGeometry(4.8, 1.28, 2.0), mats.cockpit);
  canopy.position.set(1.7, 1.28, 0);
  body.add(canopy);
}

// --- DEDICATED SMALL WARSHIP BUILDERS (Corvettes & Frigates) ---

function buildSentinelCorvette(unit: UnitDef, body: THREE.Group, mats: FactionMaterialPack, glows: THREE.Mesh[]): void {
  const hl = unit.length * 0.5;
  const hw = unit.width * 0.5;
  const hull = new THREE.Mesh(
    makeExtrudedSymHull(
      [[hl, 0], [hl * 0.62, hw * 0.48], [hl * 0.08, hw * 0.88], [-hl * 0.68, hw * 0.92], [-hl, hw * 0.56], [-hl, 0]],
      4.4, 0.75, 0.65
    ),
    mats.hull
  );
  body.add(hull);
  addVentralKeel(body, unit.length * 0.58, 2.0, hw * 0.55, -hl * 0.1, -2.0, mats);
  // Crimson armored spine + raised command blister + radar dish
  addBox(body, unit.length * 0.62, 1.5, hw * 0.48, -hl * 0.1, 2.6, 0, mats.accent);
  addBox(body, unit.length * 0.28, 2.1, hw * 0.36, -hl * 0.24, 3.8, 0, mats.hullDark);
  addBox(body, unit.length * 0.1, 0.8, hw * 0.3, -hl * 0.08, 4.1, 0, mats.windowGlow);
  addRadarDish(body, -hl * 0.32, 4.8, 0, 0.55, mats);
  addBox(body, unit.length * 0.44, 0.45, 1.2, hl * 0.24, 3.1, 0, mats.trim);
  for (const s of [-1, 1]) {
    // Flank twin-linked escort gun pods
    addBox(body, unit.length * 0.32, 1.6, 2.2, hl * 0.26, 0.8, s * hw * 0.62, mats.hullDark);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.4, 5.2, 6), mats.turretMetal);
    barrel.rotation.z = Math.PI / 2;
    barrel.position.set(hl * 0.54, 0.8, s * hw * 0.62);
    body.add(barrel);
    addWindowStrip(body, -hl * 0.08, 0.8, s * hw * 0.82, unit.length * 0.36, 3, mats, 0.45);
    addEngineNozzle(body, -hl, 0.1, s * hw * 0.34, 1.9, 4.8, mats, glows);
  }
}

function buildStalkerCorvette(unit: UnitDef, body: THREE.Group, mats: FactionMaterialPack, glows: THREE.Mesh[]): void {
  const hl = unit.length * 0.5;
  const hw = unit.width * 0.5;
  const hull = new THREE.Mesh(
    makeExtrudedSymHull(
      [[hl * 0.68, 0], [hl * 0.18, hw * 0.62], [-hl * 0.55, hw * 0.96], [-hl, hw * 0.42], [-hl, 0]],
      3.8, 0.68, 0.58
    ),
    mats.hullDark
  );
  body.add(hull);
  addVentralKeel(body, unit.length * 0.5, 1.7, hw * 0.42, -hl * 0.12, -1.7, mats);
  // Forward-swept twin recon sensor booms with glowing optic tips
  for (const s of [-1, 1]) {
    addBox(body, unit.length * 0.52, 1.15, 1.55, hl * 0.56, 0.4, s * hw * 0.28, mats.hull);
    const optic = new THREE.Mesh(new THREE.SphereGeometry(0.75, 8, 8), mats.energyAccent);
    optic.position.set(hl * 0.86, 0.4, s * hw * 0.28);
    body.add(optic);
    glows.push(optic);
    addRadiatorFin(body, -hl * 0.42, 0.8, s * hw * 0.78, unit.length * 0.26, 2.8, mats);
    addEngineNozzle(body, -hl, 0, s * hw * 0.24, 1.55, 4.2, mats, glows);
  }
  addBox(body, unit.length * 0.34, 1.4, hw * 0.32, -hl * 0.16, 2.4, 0, mats.accent);
  addAntenna(body, -hl * 0.28, 3.0, 0, 6.2, mats);
  addBox(body, 3.2, 0.75, 2.0, hl * 0.08, 2.5, 0, mats.cockpit);
}

function buildLancerFrigate(unit: UnitDef, body: THREE.Group, mats: FactionMaterialPack, glows: THREE.Mesh[]): void {
  const hl = unit.length * 0.5;
  const hw = unit.width * 0.5;
  // Elongated Imperial lance-destroyer hull with twin forward rail prongs
  const hull = new THREE.Mesh(
    makeExtrudedSymHull(
      [[hl * 0.48, 0], [hl * 0.18, hw * 0.72], [-hl * 0.38, hw * 0.94], [-hl * 0.86, hw * 0.82], [-hl, hw * 0.52], [-hl, 0]],
      5.6, 0.95, 0.85
    ),
    mats.hull
  );
  body.add(hull);
  addVentralKeel(body, unit.length * 0.62, 2.8, hw * 0.56, -hl * 0.16, -2.5, mats);

  // Twin projecting spinal lance rails flanking glowing capacitor conduit
  for (const s of [-1, 1]) {
    addBox(body, unit.length * 0.66, 2.1, 2.4, hl * 0.54, 0.9, s * 3.4, mats.hullDark);
    addBox(body, unit.length * 0.48, 0.85, 0.95, hl * 0.58, 2.0, s * 3.4, mats.trim);
    const conduit = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, unit.length * 0.56, 8), mats.energyAccent);
    conduit.rotation.z = Math.PI / 2;
    conduit.position.set(hl * 0.48, 0.9, s * 1.9);
    body.add(conduit);
    glows.push(conduit);
    addBroadsideCasemates(body, -hl * 0.34, hl * 0.08, 0.5, hw * 0.72, 2, 0.65, mats);
    addRadiatorFin(body, -hl * 0.62, 2.4, s * hw * 0.52, unit.length * 0.2, 3.4, mats);
    addEngineNozzle(body, -hl, 0.2, s * hw * 0.34, 2.1, 5.4, mats, glows);
  }
  addEngineNozzle(body, -hl, 0.2, 0, 2.5, 5.8, mats, glows);
  addBox(body, unit.length * 0.48, 1.8, hw * 0.52, -hl * 0.36, 3.2, 0, mats.accent);
  addBridgeTower(body, -hl * 0.42, 3.8, 0, unit.length * 0.22, hw * 0.54, 6.2, mats);
}

function buildVindicatorFrigate(unit: UnitDef, body: THREE.Group, mats: FactionMaterialPack, glows: THREE.Mesh[]): void {
  const hl = unit.length * 0.5;
  const hw = unit.width * 0.5;
  // Armored escort missile frigate with broad shoulder VLS pods
  const hull = new THREE.Mesh(
    makeExtrudedSymHull(
      [[hl, 0], [hl * 0.55, hw * 0.54], [0, hw * 0.92], [-hl * 0.76, hw * 0.92], [-hl, hw * 0.58], [-hl, 0]],
      5.4, 0.9, 0.8
    ),
    mats.hull
  );
  body.add(hull);
  addVentralKeel(body, unit.length * 0.58, 2.6, hw * 0.62, -hl * 0.08, -2.4, mats);

  // Twin broadside armored VLS missile cell bays with glowing warhead hatches
  for (const s of [-1, 1]) {
    addBox(body, unit.length * 0.52, 2.8, hw * 0.38, hl * 0.05, 3.0, s * hw * 0.54, mats.hullDark);
    for (let m = 0; m < 3; m++) {
      addBox(body, 2.4, 0.65, 2.2, -hl * 0.14 + m * (unit.length * 0.16), 4.6, s * hw * 0.54, mats.energyAccent);
    }
    addBox(body, unit.length * 0.36, 0.5, 0.9, hl * 0.18, 2.8, s * hw * 0.76, mats.accent);
    addWindowStrip(body, -hl * 0.04, 0.8, s * hw * 0.86, unit.length * 0.42, 3, mats, 0.55);
    addEngineNozzle(body, -hl, 0.2, s * hw * 0.36, 2.4, 5.4, mats, glows);
  }
  addBox(body, unit.length * 0.28, 2.6, hw * 0.42, -hl * 0.34, 3.6, 0, mats.accent);
  addRadarDish(body, -hl * 0.34, 5.0, 0, 0.68, mats);
  addAntenna(body, -hl * 0.5, 4.8, hw * 0.18, 4.6, mats);
}

function buildHornetCorvette(unit: UnitDef, body: THREE.Group, mats: FactionMaterialPack, glows: THREE.Mesh[]): void {
  const hl = unit.length * 0.5;
  const hw = unit.width * 0.5;
  const hull = new THREE.Mesh(
    makeExtrudedSymHull(
      [[hl, 0], [hl * 0.5, hw * 0.36], [-hl * 0.2, hw * 0.52], [-hl * 0.88, hw * 0.48], [-hl, 0]],
      4.0, 0.72, 0.62
    ),
    mats.hull
  );
  body.add(hull);
  addVentralKeel(body, unit.length * 0.48, 1.8, hw * 0.38, -hl * 0.08, -1.8, mats);
  addBox(body, unit.length * 0.54, 0.65, 1.4, hl * 0.16, 2.35, 0, mats.energyAccent);
  addBox(body, 4.8, 1.4, 3.0, hl * 0.12, 2.6, 0, mats.cockpit);
  // Twin forward-canted outrigger gun wings
  for (const s of [-1, 1]) {
    const outrigger = new THREE.Mesh(
      makeExtrudedPolyXZ(
        [[hl * 0.65, s * hw * 0.92], [hl * 0.05, s * hw * 0.42], [-hl * 0.55, s * hw * 0.48], [-hl * 0.3, s * hw * 0.98]],
        1.45, 0.32
      ),
      mats.hullDark
    );
    body.add(outrigger);
    addBox(body, unit.length * 0.38, 0.95, 1.6, hl * 0.34, 0.4, s * hw * 0.86, mats.hull);
    const cannon = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.35, 5.4, 6), mats.turretMetal);
    cannon.rotation.z = Math.PI / 2;
    cannon.position.set(hl * 0.66, 0.4, s * hw * 0.86);
    body.add(cannon);
    addEngineNozzle(body, -hl * 0.96, 0, s * hw * 0.28, 1.85, 4.6, mats, glows);
  }
}

function buildGhostCorvette(unit: UnitDef, body: THREE.Group, mats: FactionMaterialPack, glows: THREE.Mesh[]): void {
  const hl = unit.length * 0.5;
  const hw = unit.width * 0.5;
  // Angular flying-wing stealth reconnaissance corvette
  const wingHull = new THREE.Mesh(
    makeExtrudedSymHull(
      [[hl, 0], [hl * 0.22, hw * 0.56], [-hl * 0.18, hw], [-hl * 0.72, hw * 0.72], [-hl * 0.56, hw * 0.24], [-hl * 0.92, 0]],
      3.4, 0.72, 0.55
    ),
    mats.hullDark
  );
  body.add(wingHull);
  // Faceted upper stealth armor ridge
  addBox(body, unit.length * 0.48, 1.5, hw * 0.34, hl * 0.05, 2.0, 0, mats.hull);
  addBox(body, unit.length * 0.22, 0.85, hw * 0.26, hl * 0.22, 2.8, 0, mats.cockpit);
  for (const s of [-1, 1]) {
    // Glowing cyan stealth intake slits & canted wingtip stabilizers
    addBox(body, unit.length * 0.28, 0.38, 0.9, -hl * 0.08, 1.85, s * hw * 0.38, mats.energyAccent);
    const tip = addBox(body, unit.length * 0.26, 2.6, 0.48, -hl * 0.34, 1.2, s * hw * 0.96, mats.hull);
    tip.rotation.x = s * 0.4;
    addEngineNozzle(body, -hl * 0.78, 0.1, s * hw * 0.2, 1.3, 3.8, mats, glows);
  }
}

function buildMantisCorvette(unit: UnitDef, body: THREE.Group, mats: FactionMaterialPack, glows: THREE.Mesh[]): void {
  const hl = unit.length * 0.5;
  const hw = unit.width * 0.5;
  // Scythe-winged Vantex ambush strike corvette with central reactor core
  const bodyHull = new THREE.Mesh(
    makeExtrudedSymHull(
      [[hl, 0], [hl * 0.45, hw * 0.32], [-hl * 0.52, hw * 0.56], [-hl, hw * 0.34], [-hl, 0]],
      4.2, 0.78, 0.65
    ),
    mats.hullDark
  );
  body.add(bodyHull);
  addVentralKeel(body, unit.length * 0.52, 1.9, hw * 0.36, -hl * 0.1, -1.9, mats);
  const core = new THREE.Mesh(new THREE.CylinderGeometry(1.8, 1.8, 1.2, 10), mats.energyAccent);
  core.position.set(-hl * 0.06, 2.6, 0);
  body.add(core);
  glows.push(core);
  addBox(body, 4.4, 1.2, 2.4, hl * 0.28, 2.3, 0, mats.cockpit);
  for (const s of [-1, 1]) {
    // Sweeping mantis scythe forward wing-blades
    const scythe = new THREE.Mesh(
      makeExtrudedPolyXZ(
        [
          [hl * 0.88, s * hw * 0.72],
          [hl * 0.42, s * hw],
          [-hl * 0.45, s * hw * 0.76],
          [-hl * 0.2, s * hw * 0.42],
          [hl * 0.32, s * hw * 0.62],
        ],
        1.3, 0.28
      ),
      mats.hull
    );
    body.add(scythe);
    addBox(body, unit.length * 0.28, 0.42, 0.75, hl * 0.45, 0.9, s * hw * 0.78, mats.energyAccent);
    const fin = addBox(body, unit.length * 0.22, 3.2, 0.48, -hl * 0.72, 1.8, s * hw * 0.42, mats.hull);
    fin.rotation.x = s * 0.28;
    addEngineNozzle(body, -hl, 0.1, s * hw * 0.24, 1.75, 4.4, mats, glows);
  }
}

// =========================================================================
// ROLE-SPECIFIC SILHOUETTES FOR ALL REMAINING 29 UNITS + 2 DEFENSE STATIONS
// =========================================================================

function buildGenericUnitSilhouette(unit: UnitDef, body: THREE.Group, mats: FactionMaterialPack, glows: THREE.Mesh[]): void {
  const L = unit.length;
  const W = unit.width;
  const hl = L * 0.5;
  const hw = W * 0.5;
  const id = unit.id;

  // --- BASES & ORBITAL STATIONS ---
  if (id === 'thanaric_base') {
    const core = new THREE.Mesh(new THREE.CylinderGeometry(36, 46, 28, 8), mats.hullDark);
    body.add(core);
    const upper = new THREE.Mesh(new THREE.CylinderGeometry(24, 34, 18, 8), mats.hull);
    upper.position.y = 20;
    body.add(upper);
    const spire = new THREE.Mesh(new THREE.ConeGeometry(16, 28, 8), mats.accent);
    spire.position.y = 42;
    body.add(spire);
    // 4 fortified bastion arms
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      const arm = new THREE.Group();
      arm.rotation.y = a;
      addBox(arm, 58, 12, 22, 54, 0, 0, mats.hull);
      addBox(arm, 20, 16, 26, 72, 2, 0, mats.accent);
      addBox(arm, 46, 2.4, 3.2, 50, 7.2, 0, mats.trim);
      addWindowStrip(arm, 52, 2.5, 11.4, 30, 4, mats, 1.1);
      body.add(arm);
    }
    const coreGlow = new THREE.Mesh(new THREE.TorusGeometry(28, 2.2, 8, 24), mats.energyAccent);
    coreGlow.rotation.x = Math.PI / 2;
    coreGlow.position.y = 12;
    body.add(coreGlow);
    glows.push(coreGlow);
    return;
  }

  if (id === 'vantex_base') {
    // Rotating industrial orbital shipyard ring with radial drydock gantries
    const ring = new THREE.Mesh(new THREE.TorusGeometry(74, 8.5, 10, 32), mats.hull);
    ring.rotation.x = Math.PI / 2;
    body.add(ring);
    const innerRing = new THREE.Mesh(new THREE.TorusGeometry(56, 3.2, 8, 32), mats.hullDark);
    innerRing.rotation.x = Math.PI / 2;
    body.add(innerRing);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(24, 28, 26, 12), mats.hullDark);
    body.add(hub);
    const energy = new THREE.Mesh(new THREE.TorusGeometry(28, 2.0, 8, 24), mats.energyAccent);
    energy.rotation.x = Math.PI / 2;
    body.add(energy);
    glows.push(energy);
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3;
      const spoke = new THREE.Group();
      spoke.rotation.y = a;
      addBox(spoke, 52, 6.5, 7.5, 48, 0, 0, mats.hullDark);
      addBox(spoke, 14, 11, 14, 74, 1.5, 0, mats.accent);
      addBox(spoke, 2.5, 2.5, 16, 74, 7.6, 0, mats.energyAccent);
      body.add(spoke);
    }
    return;
  }

  if (unit.shipClass === 'structure') {
    // Defense Station
    const oct = new THREE.Mesh(new THREE.CylinderGeometry(hw * 0.6, hw * 0.72, 16, 8), mats.hullDark);
    body.add(oct);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(hw * 0.85, 4.2, 8, 16), mats.hull);
    ring.rotation.x = Math.PI / 2;
    body.add(ring);
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      addBox(body, Math.cos(a) === 0 ? 10 : 28, 8, Math.sin(a) === 0 ? 10 : 28, Math.cos(a) * hw * 0.65, 2, Math.sin(a) * hw * 0.65, mats.accent);
    }
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(5.5, 10, 10), mats.energyAccent);
    beacon.position.y = 12;
    body.add(beacon);
    glows.push(beacon);
    return;
  }

  // --- CARRIERS ---
  if (id === 'aurelius' || id === 'revered') {
    const isThan = unit.faction === 'thanaric';
    for (const s of [-1, 1]) {
      const side = new THREE.Mesh(
        makeExtrudedPolyXZ(
          [[hl, s * hw * 0.34], [hl * 0.65, s * hw * 0.88], [-hl * 0.82, s * hw * 0.94], [-hl, s * hw * 0.62], [-hl, s * hw * 0.36]],
          9.0, 1.4
        ),
        mats.hull
      );
      body.add(side);
      addBox(body, L * 0.6, 2.2, hw * 0.25, -hl * 0.08, 5.2, s * hw * 0.62, isThan ? mats.accent : mats.hullDark);
    }
    addBox(body, L * 0.9, 2.0, hw * 0.72, -2, -1.8, 0, mats.deck);
    addDecalPlate(body, getCarrierRunwayTexture(isThan ? 'thanaric' : 'vantex'), L * 0.86, hw * 0.66, -2, -0.72, 0, 0, true);
    const cFac = isThan ? 'thanaric' : 'vantex';
    const cEmblem = getFactionDecalTexture(cFac, 'emblem');
    const cId = getHullNumberTexture(getHullCode(id), cFac);
    for (const s of [-1, 1]) {
      addDecalPlate(body, cEmblem, Math.min(13, hw * 0.42), Math.min(13, hw * 0.42), hl * 0.42, 6.42, s * hw * 0.62);
      addDecalPlate(body, cId, Math.min(14, hw * 0.44), Math.min(7, hw * 0.22), -hl * 0.52, 6.42, s * hw * 0.62);
    }
    addBridgeTower(body, -hl * 0.28, 6.2, isThan ? 0 : hw * 0.64, 24, 12, 13, mats);
    for (const z of [-hw * 0.62, -hw * 0.38, hw * 0.38, hw * 0.62]) {
      addEngineNozzle(body, -hl, 0, z, 3.8, 8, mats, glows);
    }
    return;
  }

  // --- SPECIALIZED CAPITALS ---
  if (id === 'xeraphen') {
    // Twin ion-lance battlecruiser prongs
    for (const s of [-1, 1]) {
      const prong = new THREE.Mesh(
        makeExtrudedPolyXZ([[hl, s * 4], [hl * 0.4, s * hw * 0.7], [-hl * 0.85, s * hw * 0.95], [-hl, s * hw * 0.5], [-hl * 0.9, s * 2]], 10, 1.5),
        mats.hull
      );
      body.add(prong);
      addBox(body, L * 0.45, 2.5, 4.5, hl * 0.45, 1.5, s * 6.5, mats.accent);
      addBox(body, L * 0.3, 1.2, 1.4, hl * 0.62, 2.6, s * 5.2, mats.energyAccent);
    }
    addBox(body, L * 0.68, 9, 14, -hl * 0.22, 0, 0, mats.hullDark);
    addBridgeTower(body, -hl * 0.38, 6.0, 0, 28, 18, 15, mats);
    for (const z of [-14, -5, 5, 14]) addEngineNozzle(body, -hl * 0.96, 0.5, z, 4.4, 9.5, mats, glows);
    return;
  }

  if (id === 'aegis') {
    // Cruiser with unmistakable glowing **SHIELD EMITTER RINGS** flanking hull
    const hull = new THREE.Mesh(
      makeExtrudedSymHull([[hl, 0], [hl * 0.4, hw * 0.72], [-hl * 0.6, hw * 0.82], [-hl, hw * 0.45], [-hl, 0]], 7.5, 1.2, 1.1),
      mats.hull
    );
    body.add(hull);
    for (const s of [-1, 1]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(hw * 0.48, 1.6, 8, 20), mats.trim);
      ring.position.set(4, 1.5, s * hw * 0.68);
      ring.rotation.x = Math.PI / 2;
      body.add(ring);
      const emitter = new THREE.Mesh(new THREE.SphereGeometry(3.2, 10, 10), mats.energyAccent);
      emitter.position.set(4, 2.0, s * hw * 0.68);
      body.add(emitter);
      glows.push(emitter);
    }
    addBridgeTower(body, -hl * 0.35, 5.2, 0, 16, 12, 10, mats);
    addEngineNozzle(body, -hl, 0, -8, 3.2, 6.5, mats, glows);
    addEngineNozzle(body, -hl, 0, 8, 3.2, 6.5, mats, glows);
    return;
  }

  if (id === 'hound') {
    // Interdiction frigate with twin forward **DISRUPTOR PRONGS**
    const hull = new THREE.Mesh(
      makeExtrudedSymHull([[hl * 0.38, 0], [-hl * 0.25, hw * 0.92], [-hl * 0.9, hw * 0.6], [-hl, 0]], 5.5, 0.9, 0.9),
      mats.hull
    );
    body.add(hull);
    for (const s of [-1, 1]) {
      addBox(body, L * 0.54, 2.8, 3.2, hl * 0.52, 0.6, s * hw * 0.46, mats.hullDark);
      const coil = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, L * 0.38, 8), mats.energyAccent);
      coil.rotation.z = Math.PI / 2;
      coil.position.set(hl * 0.6, 1.2, s * hw * 0.34);
      body.add(coil);
      glows.push(coil);
    }
    addBridgeTower(body, -hl * 0.45, 3.6, 0, 11, 8, 6.5, mats);
    addEngineNozzle(body, -hl * 0.94, 0, 0, 3.0, 5.5, mats, glows);
    return;
  }

  if (id === 'praetor') {
    // Heavy railgun cruiser — long split barrel spine
    const hull = new THREE.Mesh(
      makeExtrudedSymHull([[hl * 0.72, 0], [hl * 0.28, hw * 0.85], [-hl * 0.68, hw * 0.95], [-hl, hw * 0.52], [-hl, 0]], 8.0, 1.2, 1.1),
      mats.hull
    );
    body.add(hull);
    for (const s of [-1, 1]) {
      addBox(body, L * 0.68, 2.4, 2.8, hl * 0.46, 2.8, s * 3.8, mats.hullDark);
    }
    addBox(body, L * 0.52, 1.2, 2.0, hl * 0.52, 3.8, 0, mats.trim);
    addBridgeTower(body, -hl * 0.42, 5.2, 0, 18, 13, 10, mats);
    addEngineNozzle(body, -hl, 0, -9, 3.4, 7, mats, glows);
    addEngineNozzle(body, -hl, 0, 9, 3.4, 7, mats, glows);
    return;
  }

  if (id === 'striker') {
    // Missile assault cruiser — stepped dorsal VLS missile pods
    const hull = new THREE.Mesh(
      makeExtrudedSymHull([[hl, 0], [hl * 0.38, hw * 0.86], [-hl * 0.85, hw * 0.88], [-hl, hw * 0.48], [-hl, 0]], 7.2, 1.1, 1.0),
      mats.hull
    );
    body.add(hull);
    for (const s of [-1, 1]) {
      addBox(body, L * 0.46, 4.2, hw * 0.46, hl * 0.08, 4.5, s * hw * 0.42, mats.hullDark);
      for (let m = 0; m < 4; m++) {
        addBox(body, 2.6, 1.0, 2.6, -hl * 0.1 + m * 8.5, 6.9, s * hw * 0.42, mats.energyAccent);
      }
    }
    addBridgeTower(body, -hl * 0.45, 5.0, 0, 15, 11, 9, mats);
    addEngineNozzle(body, -hl, 0, -8, 3.1, 6.5, mats, glows);
    addEngineNozzle(body, -hl, 0, 8, 3.1, 6.5, mats, glows);
    return;
  }

  if (id === 'bastion') {
    // Repair/support frigate with gantry arms & glowing repair bay
    addBox(body, L * 0.82, 7.2, W * 0.72, -hl * 0.08, 0, 0, mats.hull);
    for (const s of [-1, 1]) {
      addBox(body, L * 0.36, 4.2, 5.5, hl * 0.56, 0.5, s * hw * 0.62, mats.hullDark);
      addBox(body, 4.2, 1.6, 1.6, hl * 0.78, 1.2, s * hw * 0.52, mats.energyAccent);
    }
    addBox(body, 14, 2.8, 14, 4, 4.5, 0, mats.deck);
    const repCore = new THREE.Mesh(new THREE.CylinderGeometry(4.5, 4.5, 2.2, 12), mats.energyAccent);
    repCore.position.set(4, 5.5, 0);
    body.add(repCore);
    glows.push(repCore);
    addEngineNozzle(body, -hl * 0.9, 0, -8, 2.8, 6, mats, glows);
    addEngineNozzle(body, -hl * 0.9, 0, 8, 2.8, 6, mats, glows);
    return;
  }

  // --- BOMBERS (Visible slung payloads + twin tail fins + armored nose!) ---
  if (unit.shipClass === 'bomber') {
    const fuse = new THREE.Mesh(
      makeExtrudedSymHull([[hl, 0], [hl * 0.45, hw * 0.38], [-hl * 0.75, hw * 0.42], [-hl, hw * 0.25], [-hl, 0]], 3.0, 0.5, 0.45),
      mats.hull
    );
    body.add(fuse);
    addBox(body, L * 0.36, 1.1, hw * 0.28, -hl * 0.18, 1.9, 0, mats.hullDark);
    for (const s of [-1, 1]) {
      addBox(body, L * 0.54, 1.25, W * 0.36, -hl * 0.08, 0, s * hw * 0.58, unit.faction === 'thanaric' ? mats.accent : mats.hullDark);
      const fin = addBox(body, L * 0.22, 2.4, 0.5, -hl * 0.62, 1.4, s * hw * 0.88, mats.hullDark);
      fin.rotation.x = s * 0.22;
      // VISIBLE slung glowing gravity bombs / heavy torpedoes beneath wings
      const bomb = new THREE.Mesh(new THREE.CapsuleGeometry(1.15, 4.4, 4, 6), mats.energyAccent);
      bomb.rotation.z = Math.PI / 2;
      bomb.position.set(hl * 0.08, -1.7, s * hw * 0.54);
      body.add(bomb);
      glows.push(bomb);
      addBox(body, 2.2, 0.6, 1.2, hl * 0.1, -0.9, s * hw * 0.54, mats.turretMetal);
      addEngineNozzle(body, -hl * 0.9, 0.1, s * hw * 0.28, 1.45, 3.4, mats, glows);
    }
    addBox(body, 5.2, 1.65, 2.8, hl * 0.22, 1.85, 0, mats.cockpit);
    return;
  }

  // --- INTERCEPTORS & SPECIAL FIGHTERS ---
  if (unit.shipClass === 'interceptor' || id === 'spectre' || id === 'revenant') {
    const isRevenant = id === 'revenant';
    const isSpectre = id === 'spectre';
    const fuse = new THREE.Mesh(
      makeExtrudedSymHull([[hl, 0], [hl * 0.35, hw * 0.26], [-hl * 0.8, hw * 0.3], [-hl, 0]], isRevenant ? 2.9 : 1.9, 0.32, 0.32),
      isSpectre ? mats.hullDark : mats.hull
    );
    body.add(fuse);
    addBox(body, L * 0.44, 0.72, 1.1, -hl * 0.15, isRevenant ? 1.6 : 1.1, 0, mats.hullDark);
    for (const s of [-1, 1]) {
      const wing = new THREE.Mesh(
        makeExtrudedPolyXZ(
          unit.faction === 'thanaric'
            ? [[hl * 0.55, s * hw * 0.2], [hl * 0.88, s * hw * 0.94], [-hl * 0.3, s * hw * 0.74], [-hl * 0.6, s * hw * 0.24]]
            : [[hl * 0.22, s * hw * 0.2], [-hl * 0.35, s * hw], [-hl * 0.96, s * hw * 0.88], [-hl * 0.6, s * hw * 0.2]],
          0.75, 0.16
        ),
        isRevenant ? mats.hull : mats.accent
      );
      body.add(wing);
      const gun = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, L * 0.28, 6), mats.turretMetal);
      gun.rotation.z = Math.PI / 2;
      gun.position.set(hl * 0.22, 0.2, s * hw * 0.72);
      body.add(gun);
      addBox(body, L * 0.24, 0.28, 0.45, -hl * 0.25, 0.55, s * hw * 0.48, unit.faction === 'thanaric' ? mats.trim : mats.energyAccent);
      addEngineNozzle(body, -hl * 0.88, 0, s * hw * 0.26, isRevenant ? 1.5 : 1.05, 2.9, mats, glows);
    }
    addBox(body, 4.6, 1.25, 2.0, hl * 0.2, 1.35, 0, mats.cockpit);
    if (isRevenant) {
      // Glowing shield emitter halo marking the sole shielded starfighter!
      const halo = new THREE.Mesh(new THREE.TorusGeometry(hw * 1.15, 0.55, 6, 18), mats.energyAccent);
      halo.rotation.x = Math.PI / 2;
      body.add(halo);
      glows.push(halo);
    }
    return;
  }

  // --- GENERIC ROLE-TUNED WARSHIPS (Capital / Cruiser / Frigate / Corvette) ---
  const thick = unit.shipClass === 'capital' ? 10 : unit.shipClass === 'cruiser' ? 7.2 : unit.shipClass === 'frigate' ? 5.0 : 3.8;
  const isThan = unit.faction === 'thanaric';
  const outline: [number, number][] = isThan
    ? [[hl, 0], [hl * 0.55, hw * 0.42], [0, hw * 0.82], [-hl * 0.72, hw * 0.96], [-hl, hw * 0.54], [-hl, 0]]
    : id === 'ghost'
    ? [[hl, 0], [0, hw * 0.92], [-hl * 0.82, hw * 0.42], [-hl, 0]]
    : [[hl, 0], [hl * 0.62, hw * 0.52], [hl * 0.12, hw * 0.86], [-hl * 0.78, hw * 0.76], [-hl, hw * 0.58], [-hl, 0]];

  const mainHull = new THREE.Mesh(
    makeExtrudedSymHull(outline, thick, thick * 0.14, thick * 0.12),
    id === 'ghost' || id === 'lancer' || id === 'mantis' ? mats.hullDark : mats.hull
  );
  body.add(mainHull);

  // Inner armor deck inset (STRICTLY inside hull outline so stripes never stick out!)
  addBox(body, L * 0.56, thick * 0.34, W * 0.42, -hl * 0.08, thick * 0.56, 0, isThan ? mats.accent : mats.hullDark);
  addBox(body, L * 0.42, 0.9, 1.8, hl * 0.12, thick * 0.78, 0, mats.trim);
  // Ventral armored keel for grounded 3D naval mass from angled camera views
  addVentralKeel(body, L * 0.54, thick * 0.52, W * 0.34, -hl * 0.08, -thick * 0.48, mats);

  if (unit.shipClass === 'capital' || unit.shipClass === 'cruiser') {
    const isCap = unit.shipClass === 'capital';
    addBridgeTower(body, -hl * 0.36, thick * 0.55, 0, L * 0.18, W * 0.32, thick * 1.15, mats);
    addBroadsideCasemates(body, -hl * 0.18, hl * 0.36, thick * 0.08, hw * 0.68, isCap ? 5 : 3, isCap ? 0.95 : 0.75, mats);
    for (const s of [-1, 1]) {
      addRadiatorFin(body, -hl * 0.62, thick * 0.55, s * hw * 0.38, L * 0.14, thick * 0.55, mats);
    }
    addWindowStrip(body, hl * 0.12, thick * 0.25, hw * 0.66, L * 0.26, 3, mats, 0.65);
    addWindowStrip(body, hl * 0.12, thick * 0.25, -hw * 0.66, L * 0.26, 3, mats, 0.65);
    for (const s of [-1, 1]) {
      addEngineNozzle(body, -hl, 0.2, s * hw * 0.36, thick * 0.36, 7, mats, glows);
    }
    if (isCap) {
      addEngineNozzle(body, -hl, 0.2, 0, thick * 0.44, 8, mats, glows);
    }
  } else {
    addBox(body, L * 0.22, thick * 0.48, W * 0.28, -hl * 0.22, thick * 0.65, 0, mats.hullDark);
    addBox(body, L * 0.08, thick * 0.25, W * 0.22, -hl * 0.08, thick * 0.72, 0, mats.windowGlow);
    if (unit.shipClass === 'frigate') {
      addRadarDish(body, -hl * 0.28, thick * 0.9, 0, 0.6, mats);
      addBroadsideCasemates(body, -hl * 0.12, hl * 0.22, thick * 0.05, hw * 0.62, 2, 0.6, mats);
    }
    addEngineNozzle(body, -hl, 0, -hw * 0.24, thick * 0.38, 4.5, mats, glows);
    addEngineNozzle(body, -hl, 0, hw * 0.24, thick * 0.38, 4.5, mats, glows);
  }
}

export function buildShipModel(unitId: string, overrideFaction?: FactionId): BuiltShipModel {
  const unit = UNITS[unitId] ?? UNITS['mars'];
  const faction = overrideFaction ?? unit.faction;
  const mats = getFactionMaterials(faction);

  // Builders author geometry in unscaled base dimensions; scale non-starfighters cleanly by 200%!
  const shipScale = unit.isStarfighter ? 1.0 : CAPITAL_WARSHIP_SCALE;
  const rawUnit: UnitDef = shipScale === 1.0
    ? unit
    : {
        ...unit,
        length: unit.length / shipScale,
        width: unit.width / shipScale,
        radius: unit.radius / shipScale,
      };

  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const engineGlows: THREE.Mesh[] = [];
  const turrets: ShipTurretRig[] = [];

  if (unitId === 'mars') buildMarsDestroyer(body, mats, engineGlows);
  else if (unitId === 'imperator') buildImperatorDreadnought(body, mats, engineGlows);
  else if (unitId === 'alpha') buildAlphaCarrier(body, mats, engineGlows);
  else if (unitId === 'wasp') buildWaspCorvette(body, mats, engineGlows);
  else if (unitId === 'piercer') buildPiercerFighter(body, mats, engineGlows);
  else if (unitId === 'lynx') buildLynxFighter(body, mats, engineGlows);
  else if (unitId === 'sentinel') buildSentinelCorvette(rawUnit, body, mats, engineGlows);
  else if (unitId === 'stalker') buildStalkerCorvette(rawUnit, body, mats, engineGlows);
  else if (unitId === 'lancer') buildLancerFrigate(rawUnit, body, mats, engineGlows);
  else if (unitId === 'vindicator') buildVindicatorFrigate(rawUnit, body, mats, engineGlows);
  else if (unitId === 'hornet') buildHornetCorvette(rawUnit, body, mats, engineGlows);
  else if (unitId === 'ghost') buildGhostCorvette(rawUnit, body, mats, engineGlows);
  else if (unitId === 'mantis') buildMantisCorvette(rawUnit, body, mats, engineGlows);
  else buildGenericUnitSilhouette(rawUnit, body, mats, engineGlows);

  // Mount real rotating 3D turrets matching unit.hardpoints (in body's unscaled local space)
  const baseTurretY =
    unit.shipClass === 'base'
      ? 14
      : unit.shipClass === 'structure'
      ? 9
      : unit.shipClass === 'capital'
      ? 7.2
      : unit.shipClass === 'cruiser'
      ? 5.2
      : unit.shipClass === 'frigate'
      ? 3.6
      : 2.6;

  unit.hardpoints.forEach((hp, idx) => {
    if (!hp.hasTurret || unit.isStarfighter) return;
    const tSize =
      hp.weaponId.includes('heavy') || hp.weaponId.includes('siege') || hp.weaponId.includes('super')
        ? 3.2
        : hp.weaponId.includes('medium') || hp.weaponId.includes('ion') || hp.weaponId.includes('missile')
        ? 2.4
        : 1.75;
    const rig = buildTurretMesh(tSize, hp.weaponId.includes('plasma') || hp.weaponId.includes('flak') || hp.weaponId.includes('railgun'), mats);
    rig.pivot.position.set(hp.x / shipScale, baseTurretY, hp.y / shipScale);
    body.add(rig.pivot);
    turrets.push({
      pivot: rig.pivot,
      barrelGroup: rig.barrelGroup,
      hardpointIndex: idx,
      muzzleLocalDist: rig.muzzleDist * shipScale,
      localOffset: new THREE.Vector3(hp.x, (baseTurretY + tSize * 0.58) * shipScale, hp.y),
    });
  });

  // Clean symmetric port/starboard navigation beacons & subtle faction markings on non-hero warships
  if (!unit.isStarfighter) {
    addHullNavLights(body, rawUnit, mats);
    const heroWithDecals = unitId === 'mars' || unitId === 'imperator' || unitId === 'alpha' || unitId === 'aurelius' || unitId === 'revered';
    if (!heroWithDecals && unit.shipClass !== 'base' && unit.shipClass !== 'structure') {
      const dFac = faction === 'thanaric' ? 'thanaric' : 'vantex';
      const emblemTex = getFactionDecalTexture(dFac, 'emblem');
      const stripeTex = getFactionDecalTexture(dFac, 'stripe');
      const idTex = getHullNumberTexture(getHullCode(unitId), dFac);
      const topY =
        unit.shipClass === 'capital' ? 6.6
        : unit.shipClass === 'cruiser' ? 5.05
        : unit.shipClass === 'frigate' ? 3.55
        : 2.85;
      const rw = rawUnit.width;
      const rl = rawUnit.length;
      const eSize = Math.min(11, Math.max(4.2, rw * 0.28));
      addDecalPlate(body, emblemTex, eSize, eSize, rl * 0.18, topY, 0);
      if (unit.shipClass === 'capital' || unit.shipClass === 'cruiser') {
        addDecalPlate(body, idTex, eSize * 1.15, eSize * 0.56, -rl * 0.04, topY, rw * 0.28);
        addDecalPlate(body, stripeTex, rl * 0.28, eSize * 0.38, rl * 0.08, topY - 0.02, -rw * 0.28);
      } else {
        addDecalPlate(body, idTex, eSize * 1.1, eSize * 0.54, -rl * 0.18, topY, 0);
      }
    }
  }

  // Apply uniform 200% scale to all non-starfighter bodies (Star Destroyer vs TIE Fighter scale!)
  body.scale.setScalar(shipScale);

  // Extract scaled nozzle anchors & afterburner cone refs recorded by addEngineNozzle()
  const rawNozzles = (body.userData.engineNozzles as EngineNozzleAnchor[] | undefined) ?? [];
  const engineNozzles: EngineNozzleAnchor[] = rawNozzles.map((n) => ({
    offset: n.offset.clone().multiplyScalar(shipScale),
    radius: n.radius * shipScale,
  }));
  const afterburners = (body.userData.afterburners as AfterburnerConeRef[] | undefined) ?? [];

  // Non-spinning hexagonal Fresnel impact shield bubble (per-ship uniform instance, hidden unless rippled)
  const shieldGeo = new THREE.SphereGeometry(unit.radius * 1.18, 28, 20);
  const shieldMat = createShieldShellMaterial(mats.shieldColor);
  const shieldMesh = new THREE.Mesh(shieldGeo, shieldMat);
  shieldMesh.scale.set(unit.length / Math.max(1, unit.radius * 2.02), 0.44, unit.width / Math.max(1, unit.radius * 1.88));
  shieldMesh.visible = false;
  root.add(shieldMesh);

  return { root, body, turrets, engineGlows, engineNozzles, afterburners, shieldMesh, radius: unit.radius };
}

/** Merged single-geometry prototype for InstancedMesh starfighters. */
const mergedFighterCache = new Map<string, { hullGeo: THREE.BufferGeometry; mat: THREE.MeshStandardMaterial }>();

export function getMergedFighterGeometry(unitId: string): {
  hullGeo: THREE.BufferGeometry;
  mat: THREE.MeshStandardMaterial;
} {
  const cached = mergedFighterCache.get(unitId);
  if (cached) return cached;

  const built = buildShipModel(unitId);
  const parts: THREE.BufferGeometry[] = [];
  built.body.updateMatrixWorld(true);

  built.body.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry || mesh.userData.isAfterburner || mesh.userData.isDecal) return;
    const g = mesh.geometry.clone();
    g.applyMatrix4(mesh.matrixWorld);
    // Ensure consistent non-indexed attributes for mergeGeometries
    const nonIdx = g.index ? g.toNonIndexed() : g;
    if (!nonIdx.getAttribute('normal')) nonIdx.computeVertexNormals();
    if (!nonIdx.getAttribute('uv')) {
      const count = nonIdx.getAttribute('position').count;
      nonIdx.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }
    // Strip tangents/extra attributes that could mismatch
    for (const key of Object.keys(nonIdx.attributes)) {
      if (key !== 'position' && key !== 'normal' && key !== 'uv') {
        nonIdx.deleteAttribute(key);
      }
    }
    // Bake subtle per-part vertex color so single instanced draw call preserves wing/cockpit/engine contrast!
    const matColor = (mesh.material as THREE.MeshStandardMaterial)?.color ?? new THREE.Color(0xffffff);
    const count = nonIdx.getAttribute('position').count;
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      colors[i * 3] = matColor.r;
      colors[i * 3 + 1] = matColor.g;
      colors[i * 3 + 2] = matColor.b;
    }
    nonIdx.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    parts.push(nonIdx);
  });

  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  if (!merged) {
    const fallback = new THREE.ConeGeometry(4, 14, 4);
    fallback.rotateZ(-Math.PI / 2);
    const mat = new THREE.MeshStandardMaterial({ color: 0x99aabb, roughness: 0.45, metalness: 0.55 });
    return { hullGeo: fallback, mat };
  }
  merged.computeBoundingSphere();

  const unit = UNITS[unitId] ?? UNITS['piercer'];
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.68,
    metalness: unit.faction === 'thanaric' ? 0.36 : 0.22,
  });
  const entry = { hullGeo: merged, mat };
  mergedFighterCache.set(unitId, entry);
  return entry;
}

/** Lightweight miniature ship cluster for 3D Galaxy Map fleet markers. */
export function buildGalaxyFleetCluster(faction: FactionId, shipCount: number): THREE.Group {
  const g = new THREE.Group();
  const mats = getFactionMaterials(faction);
  const count = Math.min(4, Math.max(1, Math.ceil(shipCount / 2)));

  for (let i = 0; i < count; i++) {
    const ship = new THREE.Group();
    const len = i === 0 ? 1.55 : 0.95;
    const w = i === 0 ? 0.62 : 0.38;
    const hull = new THREE.Mesh(
      makeExtrudedSymHull([[len, 0], [0, w], [-len * 0.85, w * 0.72], [-len * 0.85, 0]], 0.28, 0.05, 0.04),
      mats.hull
    );
    ship.add(hull);
    const eng = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.16, w * 0.5), mats.engineGlow);
    eng.position.set(-len * 0.95, 0, 0);
    ship.add(eng);

    if (i > 0) {
      const a = ((i - 1) / Math.max(1, count - 1)) * Math.PI * 2 + 0.5;
      ship.position.set(Math.cos(a) * 1.35, (i % 2 === 0 ? 0.25 : -0.18), Math.sin(a) * 1.35);
    }
    g.add(ship);
  }
  return g;
}
