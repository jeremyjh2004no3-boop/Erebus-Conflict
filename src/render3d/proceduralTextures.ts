import * as THREE from 'three';
import { mulberry32 } from './threeCore';

export type PlanetArchetype =
  | 'fortified_world'
  | 'industrial_world'
  | 'black_hole'
  | 'broken_planet'
  | 'star'
  | 'asteroid_belt'
  | 'gas_giant'
  | 'ice_world'
  | 'desert_world';

export interface PlanetTextureSet {
  colorMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  emissiveMap?: THREE.CanvasTexture;
  cloudMap?: THREE.CanvasTexture;
  ringMap?: THREE.CanvasTexture;
}

export interface HullTextureSet {
  albedoMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

// Fast deterministic periodic hash/noise for seamless spherical equirectangular textures
function hash3(ix: number, iy: number, iz: number, seed: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(iz, 2147483647) + Math.imul(seed, 1274126177);
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

function noise3(x: number, y: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const fx = smooth(x - ix);
  const fy = smooth(y - iy);
  const fz = smooth(z - iz);

  const n000 = hash3(ix, iy, iz, seed);
  const n100 = hash3(ix + 1, iy, iz, seed);
  const n010 = hash3(ix, iy + 1, iz, seed);
  const n110 = hash3(ix + 1, iy + 1, iz, seed);
  const n001 = hash3(ix, iy, iz + 1, seed);
  const n101 = hash3(ix + 1, iy, iz + 1, seed);
  const n011 = hash3(ix, iy + 1, iz + 1, seed);
  const n111 = hash3(ix + 1, iy + 1, iz + 1, seed);

  const nx00 = n000 + (n100 - n000) * fx;
  const nx10 = n010 + (n110 - n010) * fx;
  const nx01 = n001 + (n101 - n001) * fx;
  const nx11 = n011 + (n111 - n011) * fx;
  const nxy0 = nx00 + (nx10 - nx00) * fy;
  const nxy1 = nx01 + (nx11 - nx01) * fy;
  return nxy0 + (nxy1 - nxy0) * fz;
}

function fbmSphere(u: number, v: number, freq: number, octaves: number, seed: number): number {
  const theta = u * Math.PI * 2;
  const phi = v * Math.PI;
  const sx = Math.sin(phi) * Math.cos(theta) * freq;
  const sy = Math.cos(phi) * freq;
  const sz = Math.sin(phi) * Math.sin(theta) * freq;
  let val = 0;
  let amp = 0.5;
  let mul = 1;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    val += noise3(sx * mul, sy * mul, sz * mul, seed + o * 97) * amp;
    norm += amp;
    amp *= 0.5;
    mul *= 2.05;
  }
  return val / norm;
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const hue = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0, g = 0, b = 0;
  if (hue < 60) { r = c; g = x; }
  else if (hue < 120) { r = x; g = c; }
  else if (hue < 180) { g = c; b = x; }
  else if (hue < 240) { g = x; b = c; }
  else if (hue < 300) { r = x; b = c; }
  else { r = c; b = x; }
  return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
}

const planetCache = new Map<string, PlanetTextureSet>();

export function generatePlanetTextureSet(
  archetype: PlanetArchetype,
  hue: number,
  seed: number,
  hasRing = false,
  anisotropy = 4
): PlanetTextureSet {
  const key = `${archetype}_${hue}_${seed}_${hasRing ? 1 : 0}`;
  const cached = planetCache.get(key);
  if (cached) return cached;

  const w = 256;
  const h = 128;
  const colorCanvas = document.createElement('canvas');
  const bumpCanvas = document.createElement('canvas');
  colorCanvas.width = bumpCanvas.width = w;
  colorCanvas.height = bumpCanvas.height = h;
  const cctx = colorCanvas.getContext('2d')!;
  const bctx = bumpCanvas.getContext('2d')!;
  const cimg = cctx.createImageData(w, h);
  const bimg = bctx.createImageData(w, h);

  let emissiveCanvas: HTMLCanvasElement | undefined;
  let eimg: ImageData | undefined;
  if (archetype === 'fortified_world' || archetype === 'industrial_world' || archetype === 'broken_planet') {
    emissiveCanvas = document.createElement('canvas');
    emissiveCanvas.width = w;
    emissiveCanvas.height = h;
    eimg = emissiveCanvas.getContext('2d')!.createImageData(w, h);
  }

  for (let y = 0; y < h; y++) {
    const v = y / (h - 1);
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const idx = (y * w + x) * 4;
      const n = fbmSphere(u, v, archetype === 'gas_giant' ? 2.4 : 3.2, 4, seed);
      const detail = fbmSphere(u, v, 8.5, 2, seed + 511);

      let r = 100, g = 110, b = 130, bv = 128;
      let er = 0, eg = 0, eb = 0;

      if (archetype === 'fortified_world') {
        // Thanaric Aurelia Citadel: gunmetal continents, crimson basins, amber city grid
        const land = smooth(Math.max(0, Math.min(1, (n - 0.36) * 2.8)));
        const [br, bg, bb] = hslToRgb(14, 0.28 + detail * 0.22, 0.14 + land * 0.19);
        const [dr, dg, db] = hslToRgb(220, 0.14, 0.10 + detail * 0.08);
        r = dr + (br - dr) * land;
        g = dg + (bg - dg) * land;
        b = db + (bb - db) * land;
        bv = 70 + land * 145 + detail * 30;
        const grid = Math.abs(Math.sin(u * 90) * Math.sin(v * 48));
        if (land > 0.55 && grid > 0.86 && detail > 0.48) {
          er = 255; eg = 148; eb = 52;
        }
      } else if (archetype === 'industrial_world') {
        // Vantex Jungseol Anchor: deep indigo oceans, clean slate/titanium land, cyan arc cities
        const land = n > 0.46 ? 1 : 0;
        const coast = smooth(Math.max(0, Math.min(1, (n - 0.38) * 3.2)));
        const [sr, sg, sb] = hslToRgb(205, 0.48, 0.16 + detail * 0.1);
        const [lr, lg, lb] = hslToRgb(210, 0.16, 0.34 + detail * 0.22);
        r = sr + (lr - sr) * coast;
        g = sg + (lg - sg) * coast;
        b = sb + (lb - sb) * coast;
        bv = 60 + coast * 150 + detail * 25;
        if (land && Math.sin(u * 112 + detail * 4) > 0.92 && Math.sin(v * 56) > 0.65) {
          er = 70; eg = 205; eb = 255;
        }
      } else if (archetype === 'broken_planet') {
        // Obsidian Maw: dark volcanic obsidian crust with glowing magma-violet tectonic cracks
        const crack = Math.abs(n - 0.52) < 0.038 || Math.abs(detail - 0.49) < 0.022;
        const baseL = 0.09 + n * 0.16 + detail * 0.08;
        [r, g, b] = hslToRgb(hue, 0.26, baseL);
        bv = crack ? 20 : 125 + n * 105;
        if (crack) {
          const hot = detail > 0.5;
          er = hot ? 195 : 255;
          eg = hot ? 110 : 96;
          eb = hot ? 255 : 185;
          r = Math.min(255, r + 95);
          g = Math.min(255, g + 35);
          b = Math.min(255, b + 115);
        }
      } else if (archetype === 'gas_giant') {
        // Swirling banded cloud decks + subtle storm oval
        const lat = v + (n - 0.5) * 0.12;
        const band = 0.5 + 0.5 * Math.sin(lat * 26 + detail * 3.2);
        const fine = 0.5 + 0.5 * Math.sin(lat * 58 - n * 6.0);
        const stormDist = Math.hypot((u - 0.62) * 3.2, (v - 0.58) * 6.2);
        const storm = Math.max(0, 1 - stormDist / 0.55);
        const l = 0.28 + band * 0.26 + fine * 0.09 + storm * 0.14;
        [r, g, b] = hslToRgb(hue + band * 24 - 12 + storm * 30, 0.44 + band * 0.22, Math.min(0.84, l));
        bv = 110 + band * 35 + storm * 40;
      } else if (archetype === 'ice_world') {
        // Glacial plates, pale cyan ridges, frost cracks
        const ridge = Math.abs(detail - 0.5);
        const l = 0.54 + n * 0.28 - (ridge < 0.04 ? 0.18 : 0);
        [r, g, b] = hslToRgb(hue, 0.34, Math.max(0.24, Math.min(0.92, l)));
        bv = 140 + n * 95 - (ridge < 0.04 ? 90 : 0);
      } else if (archetype === 'desert_world') {
        // Rust canyon plains, dust basins, crater rims
        const l = 0.24 + n * 0.28 + (detail - 0.5) * 0.14;
        [r, g, b] = hslToRgb(hue, 0.48 + n * 0.22, Math.max(0.12, Math.min(0.76, l)));
        bv = 85 + n * 145 + detail * 25;
      } else {
        // Rocky asteroid/planetoid fallback
        const l = 0.22 + n * 0.25 + detail * 0.1;
        [r, g, b] = hslToRgb(hue, 0.14, l);
        bv = 70 + n * 150;
      }

      cimg.data[idx] = r;
      cimg.data[idx + 1] = g;
      cimg.data[idx + 2] = b;
      cimg.data[idx + 3] = 255;

      const bClamped = Math.max(0, Math.min(255, bv));
      bimg.data[idx] = bClamped;
      bimg.data[idx + 1] = bClamped;
      bimg.data[idx + 2] = bClamped;
      bimg.data[idx + 3] = 255;

      if (eimg) {
        eimg.data[idx] = er;
        eimg.data[idx + 1] = eg;
        eimg.data[idx + 2] = eb;
        eimg.data[idx + 3] = 255;
      }
    }
  }

  cctx.putImageData(cimg, 0, 0);
  bctx.putImageData(bimg, 0, 0);

  const colorMap = new THREE.CanvasTexture(colorCanvas);
  colorMap.colorSpace = THREE.SRGBColorSpace;
  colorMap.wrapS = THREE.RepeatWrapping;
  colorMap.anisotropy = anisotropy;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.colorSpace = THREE.NoColorSpace;
  bumpMap.wrapS = THREE.RepeatWrapping;

  const set: PlanetTextureSet = { colorMap, bumpMap };

  if (emissiveCanvas && eimg) {
    emissiveCanvas.getContext('2d')!.putImageData(eimg, 0, 0);
    const em = new THREE.CanvasTexture(emissiveCanvas);
    em.colorSpace = THREE.SRGBColorSpace;
    em.wrapS = THREE.RepeatWrapping;
    set.emissiveMap = em;
  }

  if (archetype === 'industrial_world' || archetype === 'ice_world') {
    const cloudCanvas = document.createElement('canvas');
    cloudCanvas.width = 256;
    cloudCanvas.height = 128;
    const clctx = cloudCanvas.getContext('2d')!;
    const climg = clctx.createImageData(256, 128);
    for (let y = 0; y < 128; y++) {
      const v = y / 127;
      for (let x = 0; x < 256; x++) {
        const u = x / 256;
        const c = fbmSphere(u, v, 4.0, 3, seed + 888);
        const alpha = Math.max(0, Math.min(255, (c - 0.52) * 520));
        const idx = (y * 256 + x) * 4;
        climg.data[idx] = 225;
        climg.data[idx + 1] = 238;
        climg.data[idx + 2] = 255;
        climg.data[idx + 3] = alpha;
      }
    }
    clctx.putImageData(climg, 0, 0);
    const cloudMap = new THREE.CanvasTexture(cloudCanvas);
    cloudMap.colorSpace = THREE.SRGBColorSpace;
    cloudMap.wrapS = THREE.RepeatWrapping;
    set.cloudMap = cloudMap;
  }

  if (hasRing) {
    const rc = document.createElement('canvas');
    rc.width = 512;
    rc.height = 16;
    const rctx = rc.getContext('2d')!;
    const rand = mulberry32(seed + 42);
    for (let x = 0; x < 512; x++) {
      const t = x / 511;
      const bandA = 0.5 + 0.5 * Math.sin(t * 68 + rand() * 0.25);
      const bandB = 0.5 + 0.5 * Math.cos(t * 145);
      // Distinct dual-band Cassini & Encke gaps inspired by the Gautalus system
      const cassiniGap = t > 0.53 && t < 0.60 ? 0.06 : 1.0;
      const enckeGap = t > 0.80 && t < 0.835 ? 0.14 : 1.0;
      const innerFade = Math.min(1, t / 0.12);
      const outerFade = Math.min(1, (1 - t) / 0.1);
      const alpha = Math.max(
        0,
        Math.min(0.88, innerFade * outerFade * (0.18 + bandA * 0.48 + bandB * 0.18) * cassiniGap * enckeGap)
      );
      const lum = 0.56 + bandA * 0.22 - (t > 0.6 ? 0.08 : 0);
      const [rr, rg, rb] = hslToRgb(hue + (t - 0.5) * 28, 0.28, lum);
      rctx.fillStyle = `rgba(${rr},${rg},${rb},${alpha.toFixed(3)})`;
      rctx.fillRect(x, 0, 1, 16);
    }
    const ringMap = new THREE.CanvasTexture(rc);
    ringMap.colorSpace = THREE.SRGBColorSpace;
    ringMap.wrapS = THREE.ClampToEdgeWrapping;
    ringMap.wrapT = THREE.RepeatWrapping;
    set.ringMap = ringMap;
  }

  planetCache.set(key, set);
  return set;
}

const moonCache = new Map<string, { colorMap: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture }>();

/** Procedural matte cratered moon textures (rocky, icy, volcanic, dusty) — zero external URLs. */
export function generateMoonTextureSet(
  style: 'rocky' | 'icy' | 'volcanic' | 'dust',
  colorHex: number,
  seed: number
): { colorMap: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
  const key = `${style}_${colorHex}_${seed}`;
  const cached = moonCache.get(key);
  if (cached) return cached;

  const w = 128;
  const h = 64;
  const cc = document.createElement('canvas');
  const bc = document.createElement('canvas');
  cc.width = bc.width = w;
  cc.height = bc.height = h;
  const cctx = cc.getContext('2d')!;
  const bctx = bc.getContext('2d')!;
  const cimg = cctx.createImageData(w, h);
  const bimg = bctx.createImageData(w, h);

  const base = new THREE.Color(colorHex);
  const rand = mulberry32(seed + 313);
  const craters: Array<{ u: number; v: number; r: number }> = [];
  const craterCount = style === 'icy' ? 14 : style === 'dust' ? 18 : 26;
  for (let i = 0; i < craterCount; i++) {
    craters.push({ u: rand(), v: 0.14 + rand() * 0.72, r: 0.03 + rand() * 0.085 });
  }

  for (let y = 0; y < h; y++) {
    const v = y / (h - 1);
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const n = fbmSphere(u, v, 3.6, 3, seed);
      const fine = fbmSphere(u, v, 9.2, 2, seed + 173);
      let height = n * 0.65 + fine * 0.35;
      let tintMul = 0.72 + n * 0.38 + (fine - 0.5) * 0.18;

      if (style === 'icy') {
        const crack = Math.abs(fine - 0.5) < 0.032 ? 0.28 : 0;
        height -= crack;
        tintMul = 0.8 + n * 0.28 - crack * 0.35;
      } else if (style === 'volcanic') {
        const mare = n < 0.42 ? 0.22 : 0;
        tintMul = 0.58 + n * 0.42 - mare;
      }

      for (let i = 0; i < craters.length; i++) {
        const c = craters[i];
        let du = Math.abs(u - c.u);
        if (du > 0.5) du = 1 - du;
        const dv = (v - c.v) * 1.15;
        const dist = Math.hypot(du * 1.7, dv);
        if (dist < c.r) {
          const t = dist / c.r;
          if (t < 0.78) {
            height -= (1 - t / 0.78) * 0.28;
            tintMul *= 0.86 + t * 0.14;
          } else {
            const rim = Math.sin(((t - 0.78) / 0.22) * Math.PI);
            height += rim * 0.22;
            tintMul *= 1 + rim * 0.14;
          }
        }
      }

      const idx = (y * w + x) * 4;
      cimg.data[idx] = Math.max(0, Math.min(255, Math.round(base.r * 255 * tintMul)));
      cimg.data[idx + 1] = Math.max(0, Math.min(255, Math.round(base.g * 255 * tintMul)));
      cimg.data[idx + 2] = Math.max(0, Math.min(255, Math.round(base.b * 255 * tintMul)));
      cimg.data[idx + 3] = 255;

      const bv = Math.max(0, Math.min(255, Math.round(height * 210 + 25)));
      bimg.data[idx] = bv;
      bimg.data[idx + 1] = bv;
      bimg.data[idx + 2] = bv;
      bimg.data[idx + 3] = 255;
    }
  }

  cctx.putImageData(cimg, 0, 0);
  bctx.putImageData(bimg, 0, 0);
  const colorMap = new THREE.CanvasTexture(cc);
  colorMap.colorSpace = THREE.SRGBColorSpace;
  colorMap.wrapS = THREE.RepeatWrapping;
  const bumpMap = new THREE.CanvasTexture(bc);
  bumpMap.colorSpace = THREE.NoColorSpace;
  bumpMap.wrapS = THREE.RepeatWrapping;

  const set = { colorMap, bumpMap };
  moonCache.set(key, set);
  return set;
}

let cachedHullMaps: HullTextureSet | null = null;

/** Shared seamless brushed-metal panel/rivet PBR texture for all 3D warships. */
export function getShipHullMaps(anisotropy = 4): HullTextureSet {
  if (cachedHullMaps) return cachedHullMaps;

  const size = 512;
  const albedoC = document.createElement('canvas');
  const bumpC = document.createElement('canvas');
  const roughC = document.createElement('canvas');
  albedoC.width = bumpC.width = roughC.width = size;
  albedoC.height = bumpC.height = roughC.height = size;
  const actx = albedoC.getContext('2d')!;
  const bctx = bumpC.getContext('2d')!;
  const rctx = roughC.getContext('2d')!;

  actx.fillStyle = '#c8cdd5';
  actx.fillRect(0, 0, size, size);
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, size, size);
  rctx.fillStyle = '#b4b4b4';
  rctx.fillRect(0, 0, size, size);

  const rand = mulberry32(9001);

  // Subtle brushed metal directional streaks
  for (let i = 0; i < 720; i++) {
    const y = rand() * size;
    const x = rand() * size;
    const w = 22 + rand() * 96;
    const lum = Math.round(176 + (rand() - 0.5) * 42);
    actx.fillStyle = `rgba(${lum},${lum},${lum},0.16)`;
    actx.fillRect(x, y, w, 1 + (rand() > 0.72 ? 1 : 0));
  }

  // Armor plating rectangles with tonal variation + matte naval roughness variation
  const cols = 8;
  const rows = 8;
  const cw = size / cols;
  const ch = size / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const shade = Math.round(186 + (rand() - 0.5) * 44);
      actx.fillStyle = `rgba(${shade},${shade},${shade},0.36)`;
      actx.fillRect(c * cw + 2, r * ch + 2, cw - 4, ch - 4);

      // Varied warship armor roughness (0.34..0.90 -> 86..230) so worn plates & bevels catch crisp highlights while grime stays matte
      const wearBias = rand() > 0.76 ? -48 : 0;
      const rv = Math.max(86, Math.min(232, Math.round(142 + rand() * 82 + wearBias)));
      rctx.fillStyle = `rgb(${rv},${rv},${rv})`;
      rctx.fillRect(c * cw + 2, r * ch + 2, cw - 4, ch - 4);

      const bv = Math.round(118 + (rand() - 0.5) * 44);
      bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
      bctx.fillRect(c * cw + 2, r * ch + 2, cw - 4, ch - 4);

      // Panel seam groove + crisp metallic inner edge-wear bevel (shinier in roughnessMap!)
      actx.strokeStyle = 'rgba(26,30,38,0.78)';
      actx.lineWidth = 2;
      actx.strokeRect(c * cw + 1, r * ch + 1, cw - 2, ch - 2);
      actx.strokeStyle = 'rgba(242,246,252,0.24)';
      actx.lineWidth = 1;
      actx.strokeRect(c * cw + 3, r * ch + 3, cw - 6, ch - 6);

      bctx.strokeStyle = '#262626';
      bctx.lineWidth = 2.2;
      bctx.strokeRect(c * cw + 1, r * ch + 1, cw - 2, ch - 2);
      // Darker soot inside groove (high roughness), subtle worn metallic lip (lower roughness)
      rctx.strokeStyle = '#ededed';
      rctx.lineWidth = 2;
      rctx.strokeRect(c * cw + 1, r * ch + 1, cw - 2, ch - 2);
      rctx.strokeStyle = '#787878';
      rctx.lineWidth = 1;
      rctx.strokeRect(c * cw + 3, r * ch + 3, cw - 6, ch - 6);

      // Subtle directional grime/exhaust streaks trailing from panel seams
      if (rand() > 0.42) {
        const sx = c * cw + 6 + rand() * (cw - 14);
        const sy = r * ch + 3;
        const sh = 10 + rand() * (ch * 0.65);
        const g = actx.createLinearGradient(sx, sy, sx, sy + sh);
        g.addColorStop(0, 'rgba(20,24,30,0.34)');
        g.addColorStop(1, 'rgba(20,24,30,0)');
        actx.fillStyle = g;
        actx.fillRect(sx, sy, 3 + rand() * 5, sh);
        const rg = rctx.createLinearGradient(sx, sy, sx, sy + sh);
        rg.addColorStop(0, 'rgba(235,235,235,0.62)');
        rg.addColorStop(1, 'rgba(180,180,180,0)');
        rctx.fillStyle = rg;
        rctx.fillRect(sx, sy, 3 + rand() * 5, sh);
      }

      // Recessed maintenance hatches & micro-ventilation louvres
      const roll = rand();
      if (roll > 0.60) {
        actx.fillStyle = 'rgba(40,46,56,0.64)';
        actx.fillRect(c * cw + cw * 0.22, r * ch + ch * 0.26, cw * 0.28, ch * 0.18);
        bctx.fillStyle = '#3c3c3c';
        bctx.fillRect(c * cw + cw * 0.22, r * ch + ch * 0.26, cw * 0.28, ch * 0.18);
        rctx.fillStyle = '#e0e0e0';
        rctx.fillRect(c * cw + cw * 0.22, r * ch + ch * 0.26, cw * 0.28, ch * 0.18);
      } else if (roll < 0.30) {
        for (let lv = 0; lv < 4; lv++) {
          actx.fillStyle = 'rgba(30,34,42,0.62)';
          actx.fillRect(c * cw + cw * 0.18, r * ch + ch * (0.28 + lv * 0.1), cw * 0.56, 2);
          bctx.fillStyle = '#333333';
          bctx.fillRect(c * cw + cw * 0.18, r * ch + ch * (0.28 + lv * 0.1), cw * 0.56, 2);
        }
      }
      // Subtle weathered seam edge rivets (slightly polished highlights)
      actx.fillStyle = 'rgba(240,244,248,0.28)';
      actx.fillRect(c * cw + 5, r * ch + 5, 2, 2);
      actx.fillRect(c * cw + cw - 7, r * ch + 5, 2, 2);
      actx.fillRect(c * cw + 5, r * ch + ch - 7, 2, 2);
      actx.fillRect(c * cw + cw - 7, r * ch + ch - 7, 2, 2);
      actx.fillRect(c * cw + cw * 0.5 - 1, r * ch + 5, 2, 2);
      actx.fillRect(c * cw + cw * 0.5 - 1, r * ch + ch - 7, 2, 2);
      rctx.fillStyle = '#6c6c6c';
      rctx.fillRect(c * cw + 5, r * ch + 5, 2, 2);
      rctx.fillRect(c * cw + cw - 7, r * ch + 5, 2, 2);
      rctx.fillRect(c * cw + 5, r * ch + ch - 7, 2, 2);
      rctx.fillRect(c * cw + cw - 7, r * ch + ch - 7, 2, 2);
    }
  }

  // Secondary cross-bulkhead micro-seams (horizontal & vertical)
  actx.strokeStyle = 'rgba(22,27,36,0.48)';
  actx.lineWidth = 1;
  bctx.strokeStyle = 'rgba(40,40,40,0.55)';
  bctx.lineWidth = 1;
  for (let i = 0; i < 16; i++) {
    const p = i * (size / 16);
    actx.beginPath();
    actx.moveTo(0, p);
    actx.lineTo(size, p);
    actx.stroke();
    bctx.beginPath();
    bctx.moveTo(0, p);
    bctx.lineTo(size, p);
    bctx.stroke();
    if (i % 2 === 1) {
      actx.beginPath();
      actx.moveTo(p, 0);
      actx.lineTo(p, size);
      actx.stroke();
    }
  }

  // Subtle low-frequency tonal weathering blotches across full armor sheet
  for (let i = 0; i < 36; i++) {
    const bx = rand() * size;
    const by = rand() * size;
    const br = 28 + rand() * 68;
    const dark = rand() > 0.35;
    const g = actx.createRadialGradient(bx, by, 2, bx, by, br);
    g.addColorStop(0, dark ? 'rgba(20,24,32,0.12)' : 'rgba(230,236,245,0.08)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    actx.fillStyle = g;
    actx.fillRect(bx - br, by - br, br * 2, br * 2);
  }

  const albedoMap = new THREE.CanvasTexture(albedoC);
  albedoMap.colorSpace = THREE.SRGBColorSpace;
  albedoMap.wrapS = albedoMap.wrapT = THREE.RepeatWrapping;
  albedoMap.anisotropy = anisotropy;

  const bumpMap = new THREE.CanvasTexture(bumpC);
  bumpMap.colorSpace = THREE.NoColorSpace;
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;

  const roughnessMap = new THREE.CanvasTexture(roughC);
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;

  cachedHullMaps = { albedoMap, bumpMap, roughnessMap };
  return cachedHullMaps;
}

// =========================================================================
// CRISP PROCEDURAL NAVAL DECALS (EMBLEMS, STRIPES, HULL IDs, RUNWAY DECKS)
// =========================================================================

const decalCache = new Map<string, THREE.CanvasTexture>();

export type DecalFaction = 'thanaric' | 'vantex';
export type FactionDecalVariant = 'emblem' | 'stripe' | 'hazard';

function finalizeDecalTex(canvas: HTMLCanvasElement, anisotropy = 4): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/** High-contrast vector faction emblems, recognition stripes, and hangar hazard bars. */
export function getFactionDecalTexture(
  faction: DecalFaction,
  variant: FactionDecalVariant,
  anisotropy = 4
): THREE.CanvasTexture {
  const key = `decal_${faction}_${variant}`;
  const cached = decalCache.get(key);
  if (cached) return cached;

  const isThan = faction === 'thanaric';

  if (variant === 'emblem') {
    const size = 512;
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const ctx = c.getContext('2d')!;
    const cx = size * 0.5;
    const cy = size * 0.5;

    ctx.lineJoin = 'miter';
    ctx.lineCap = 'butt';

    if (isThan) {
      // Thanaric Imperial Sun-Spear Aquila crest
      // Outer dark contrast silhouette
      ctx.fillStyle = 'rgba(12, 14, 18, 0.72)';
      ctx.beginPath();
      ctx.moveTo(cx, cy - 196);
      ctx.lineTo(cx + 58, cy - 78);
      ctx.lineTo(cx + 228, cy - 102);
      ctx.lineTo(cx + 152, cy - 16);
      ctx.lineTo(cx + 188, cy + 44);
      ctx.lineTo(cx + 68, cy + 72);
      ctx.lineTo(cx, cy + 196);
      ctx.lineTo(cx - 68, cy + 72);
      ctx.lineTo(cx - 188, cy + 44);
      ctx.lineTo(cx - 152, cy - 16);
      ctx.lineTo(cx - 228, cy - 102);
      ctx.lineTo(cx - 58, cy - 78);
      ctx.closePath();
      ctx.fill();

      // Swept gold wing blades
      ctx.fillStyle = '#e5b85c';
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(cx + s * 40, cy - 62);
        ctx.lineTo(cx + s * 212, cy - 86);
        ctx.lineTo(cx + s * 172, cy - 38);
        ctx.lineTo(cx + s * 56, cy - 18);
        ctx.closePath();
        ctx.fill();

        ctx.beginPath();
        ctx.moveTo(cx + s * 44, cy - 8);
        ctx.lineTo(cx + s * 174, cy + 32);
        ctx.lineTo(cx + s * 126, cy + 48);
        ctx.lineTo(cx + s * 40, cy + 28);
        ctx.closePath();
        ctx.fill();
      }

      // Inner crimson diamond shield
      ctx.fillStyle = '#b42b24';
      ctx.strokeStyle = '#f2ce78';
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.moveTo(cx, cy - 152);
      ctx.lineTo(cx + 80, cy);
      ctx.lineTo(cx, cy + 152);
      ctx.lineTo(cx - 80, cy);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Central gilded sun-spear
      ctx.fillStyle = '#f5d78c';
      ctx.beginPath();
      ctx.moveTo(cx, cy - 184);
      ctx.lineTo(cx + 22, cy - 28);
      ctx.lineTo(cx + 38, cy);
      ctx.lineTo(cx + 16, cy + 34);
      ctx.lineTo(cx, cy + 178);
      ctx.lineTo(cx - 16, cy + 34);
      ctx.lineTo(cx - 38, cy);
      ctx.lineTo(cx - 22, cy - 28);
      ctx.closePath();
      ctx.fill();

      // Dark center jewel
      ctx.fillStyle = '#6c1714';
      ctx.beginPath();
      ctx.moveTo(cx, cy - 28);
      ctx.lineTo(cx + 18, cy);
      ctx.lineTo(cx, cy + 28);
      ctx.lineTo(cx - 18, cy);
      ctx.closePath();
      ctx.fill();
    } else {
      // Vantex Winged Hex Delta insignia
      // Outer hex frame
      const drawHex = (r: number) => {
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
          const a = (i * Math.PI) / 3 - Math.PI / 2;
          const x = cx + Math.cos(a) * r;
          const y = cy + Math.sin(a) * r;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.closePath();
      };

      ctx.fillStyle = 'rgba(10, 22, 38, 0.80)';
      drawHex(188);
      ctx.fill();
      ctx.strokeStyle = '#68ccf5';
      ctx.lineWidth = 14;
      drawHex(174);
      ctx.stroke();

      // Crisp split swept delta wings breaking horizontally past the hex
      ctx.fillStyle = '#e8f4fc';
      ctx.strokeStyle = '#0e243d';
      ctx.lineWidth = 8;
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(cx + s * 14, cy - 118);
        ctx.lineTo(cx + s * 116, cy + 54);
        ctx.lineTo(cx + s * 218, cy + 16);
        ctx.lineTo(cx + s * 196, cy + 68);
        ctx.lineTo(cx + s * 66, cy + 94);
        ctx.lineTo(cx + s * 14, cy + 10);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }

      // Inner cyan chevron core
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.moveTo(cx, cy - 146);
      ctx.lineTo(cx + 38, cy - 28);
      ctx.lineTo(cx, cy + 20);
      ctx.lineTo(cx - 38, cy - 28);
      ctx.closePath();
      ctx.fill();

      // Lower stability bar
      ctx.fillStyle = '#e2eff8';
      ctx.fillRect(cx - 54, cy + 114, 108, 18);
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(cx - 34, cy + 142, 68, 10);
    }

    const tex = finalizeDecalTex(c, anisotropy);
    decalCache.set(key, tex);
    return tex;
  }

  if (variant === 'stripe') {
    const w = 512;
    const h = 128;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!;

    const mainCol = isThan ? '#b62d26' : '#2563a6';
    const pinCol = isThan ? '#e8bd62' : '#7ad6fc';
    const darkCol = isThan ? 'rgba(18,14,14,0.65)' : 'rgba(10,20,34,0.65)';

    // Clean dual naval racing stripes running horizontally along ship X-axis
    ctx.fillStyle = darkCol;
    ctx.fillRect(0, 14, w, 100);
    ctx.fillStyle = mainCol;
    ctx.fillRect(0, 22, w, 46);
    ctx.fillStyle = pinCol;
    ctx.fillRect(0, 76, w, 14);
    ctx.fillStyle = mainCol;
    ctx.fillRect(0, 96, w, 10);

    // Subtle crisp forward chevron cutouts at leading edge
    ctx.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 3; i++) {
      const ox = 360 + i * 44;
      ctx.beginPath();
      ctx.moveTo(ox, 0);
      ctx.lineTo(ox + 22, 0);
      ctx.lineTo(ox - 10, h);
      ctx.lineTo(ox - 32, h);
      ctx.closePath();
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';

    // Crisp calibration hash marks along stripe base
    ctx.fillStyle = isThan ? 'rgba(245,224,168,0.85)' : 'rgba(220,242,255,0.85)';
    for (let x = 24; x < 310; x += 48) {
      ctx.fillRect(x, 108, 12, 8);
    }

    const tex = finalizeDecalTex(c, anisotropy);
    decalCache.set(key, tex);
    return tex;
  }

  // 'hazard' — sharp industrial angled chevron warning strip
  const w = 512;
  const h = 96;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#181c24';
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = isThan ? '#df9c28' : '#3fb9eb';
  for (let x = -h; x < w + h; x += 56) {
    ctx.beginPath();
    ctx.moveTo(x, h);
    ctx.lineTo(x + 28, h);
    ctx.lineTo(x + 28 + h * 0.65, 0);
    ctx.lineTo(x + h * 0.65, 0);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = '#0e1116';
  ctx.fillRect(0, 0, w, 10);
  ctx.fillRect(0, h - 10, w, 10);
  ctx.fillStyle = isThan ? '#e8bd62' : '#9ee0fa';
  ctx.fillRect(0, 10, w, 4);
  ctx.fillRect(0, h - 14, w, 4);

  const tex = finalizeDecalTex(c, anisotropy);
  decalCache.set(key, tex);
  return tex;
}

/** Crisp bold stenciled naval hull designation code (e.g. "CV-01", "DD-04", "IX"). */
export function getHullNumberTexture(
  label: string,
  faction: DecalFaction,
  anisotropy = 4
): THREE.CanvasTexture {
  const key = `hullnum_${faction}_${label}`;
  const cached = decalCache.get(key);
  if (cached) return cached;

  const isThan = faction === 'thanaric';
  const w = 512;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  const ink = isThan ? '#f0dfb4' : '#e6f3fc';
  const accent = isThan ? '#c93a32' : '#38bdf8';

  // Corner tactical bracket ticks
  ctx.strokeStyle = accent;
  ctx.lineWidth = 10;
  const pad = 28;
  const bl = 42;
  ctx.beginPath();
  ctx.moveTo(pad, pad + bl); ctx.lineTo(pad, pad); ctx.lineTo(pad + bl, pad);
  ctx.moveTo(w - pad - bl, pad); ctx.lineTo(w - pad, pad); ctx.lineTo(w - pad, pad + bl);
  ctx.moveTo(pad, h - pad - bl); ctx.lineTo(pad, h - pad); ctx.lineTo(pad + bl, h - pad);
  ctx.moveTo(w - pad - bl, h - pad); ctx.lineTo(w - pad, h - pad); ctx.lineTo(w - pad, h - pad - bl);
  ctx.stroke();

  // Crisp subtle backing rule
  ctx.fillStyle = accent;
  ctx.fillRect(pad + 18, h - pad - 24, w - (pad + 18) * 2, 10);

  // Stenciled hull number typography
  const fontSize = label.length <= 2 ? 156 : label.length <= 4 ? 124 : 96;
  ctx.font = `900 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 14;
  ctx.strokeStyle = 'rgba(10, 12, 18, 0.78)';
  ctx.strokeText(label, w * 0.5, h * 0.45);
  ctx.fillStyle = ink;
  ctx.fillText(label, w * 0.5, h * 0.45);

  const tex = finalizeDecalTex(c, anisotropy);
  decalCache.set(key, tex);
  return tex;
}

/** High-contrast armored carrier flight deck texture with runway lines, launch chevrons & arrestor marks. */
export function getCarrierRunwayTexture(
  faction: DecalFaction,
  anisotropy = 4
): THREE.CanvasTexture {
  const key = `runway_${faction}`;
  const cached = decalCache.get(key);
  if (cached) return cached;

  const isThan = faction === 'thanaric';
  const w = 1024;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  // Armored dark deck surface
  ctx.fillStyle = isThan ? '#181c23' : '#182230';
  ctx.fillRect(0, 0, w, h);

  // Subtle welded flight deck plate grid
  ctx.strokeStyle = 'rgba(255,255,255,0.06)';
  ctx.lineWidth = 2;
  for (let x = 0; x <= w; x += 64) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
  }
  for (let y = 0; y <= h; y += 64) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
  }

  // Soft tire/thruster scorch lane running down center
  const scorch = ctx.createLinearGradient(0, 0, 0, h);
  scorch.addColorStop(0, 'rgba(0,0,0,0)');
  scorch.addColorStop(0.5, 'rgba(8,10,14,0.42)');
  scorch.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = scorch;
  ctx.fillRect(0, 32, w, h - 64);

  const edgeCol = isThan ? '#e8aa35' : '#4cc3f7';
  const lineCol = '#edf2f8';

  // Solid outer foul/safety boundary lines
  ctx.fillStyle = edgeCol;
  ctx.fillRect(18, 16, w - 36, 10);
  ctx.fillRect(18, h - 26, w - 36, 10);

  // Threshold arresting stripes at aft end (x near 0) & forward launch lip (x near w)
  ctx.fillStyle = lineCol;
  for (let i = 0; i < 6; i++) {
    const sy = 40 + i * 32;
    ctx.fillRect(36, sy, 68, 16);
    ctx.fillRect(w - 104, sy, 68, 16);
  }

  // Bold dashed centerline
  for (let x = 152; x < w - 160; x += 72) {
    ctx.fillRect(x, h * 0.5 - 6, 40, 12);
  }

  // Forward launch chevron arrows pointing along +X (nose direction!)
  ctx.strokeStyle = edgeCol;
  ctx.lineWidth = 10;
  for (const ax of [340, 512, 684, 830]) {
    ctx.beginPath();
    ctx.moveTo(ax - 24, 52);
    ctx.lineTo(ax + 18, h * 0.5);
    ctx.lineTo(ax - 24, h - 52);
    ctx.stroke();
  }

  // Crisp stenciled deck numbers
  ctx.save();
  ctx.translate(168, h * 0.5);
  ctx.rotate(Math.PI / 2);
  ctx.font = '900 58px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = lineCol;
  ctx.fillText('01', 0, 0);
  ctx.restore();

  const tex = finalizeDecalTex(c, anisotropy);
  decalCache.set(key, tex);
  return tex;
}

