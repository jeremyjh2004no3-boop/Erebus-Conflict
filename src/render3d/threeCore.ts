import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { loadGraphicsSettings, type GraphicsSettings } from './graphicsSettings';

export type GraphicsQuality = 'low' | 'medium' | 'high';

let cachedIsSoftwareGl: boolean | null = null;

/** Detect software WebGL (SwiftShader, llvmpipe, WARP) from the GPU renderer string. */
export function detectSoftwareGl(): boolean {
  if (cachedIsSoftwareGl !== null) return cachedIsSoftwareGl;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) {
      cachedIsSoftwareGl = true;
      return true;
    }
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    cachedIsSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    cachedIsSoftwareGl = true;
  }
  return cachedIsSoftwareGl;
}

export function loadSavedQuality(): GraphicsQuality {
  try {
    const v = localStorage.getItem('erebus_gfx_quality');
    if (v === 'low' || v === 'medium' || v === 'high') return v;
  } catch {
    // ignore storage errors
  }
  return 'high';
}

export function saveQuality(q: GraphicsQuality): void {
  try {
    localStorage.setItem('erebus_gfx_quality', q);
  } catch {
    // ignore storage errors
  }
}

export interface ThreeRendererBundle {
  renderer: THREE.WebGLRenderer;
  isSoftwareGl: boolean;
  pixelRatio: number;
}

export function createThreeRenderer(
  quality: GraphicsQuality = 'high',
  alpha = false
): ThreeRendererBundle {
  const isSoftwareGl = detectSoftwareGl();
  const maxDpr = isSoftwareGl ? 1 : quality === 'low' ? 1 : quality === 'medium' ? 1.0 : Math.min(window.devicePixelRatio || 1, 1.5);
  const renderer = new THREE.WebGLRenderer({
    antialias: !isSoftwareGl && quality !== 'low',
    alpha,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(maxDpr);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.02;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = !isSoftwareGl && quality === 'high';
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  return { renderer, isSoftwareGl, pixelRatio: maxDpr };
}

export interface CinematicPostBundle {
  composer: EffectComposer;
  bloomPass: UnrealBloomPass;
  cinematicPass: ShaderPass;
  fxaaPass: ShaderPass;
  updateSettings: (settings: GraphicsSettings) => void;
  setSize: (width: number, height: number) => void;
  setTime: (time: number) => void;
  dispose: () => void;
}

/** Single-pass NaN-safe Color Grading + Chromatic Aberration + Vignette + Film Grain shader. */
const CinematicGradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uContrast: { value: 1.06 },
    uSaturation: { value: 1.08 },
    uTemperature: { value: 0.02 },
    uChromaticAberration: { value: 0.0012 },
    uVignette: { value: 0.22 },
    uFilmGrain: { value: 0.015 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uContrast;
    uniform float uSaturation;
    uniform float uTemperature;
    uniform float uChromaticAberration;
    uniform float uVignette;
    uniform float uFilmGrain;
    varying vec2 vUv;

    vec3 sanitizeHdr(vec3 c) {
      // Guard against NaN / Inf / negative HDR fireflies (WebGL1 & WebGL2 safe)
      float r = (c.r >= 0.0 && c.r < 1e5) ? min(c.r, 6.0) : 0.0;
      float g = (c.g >= 0.0 && c.g < 1e5) ? min(c.g, 6.0) : 0.0;
      float b = (c.b >= 0.0 && c.b < 1e5) ? min(c.b, 6.0) : 0.0;
      return vec3(r, g, b);
    }

    float hash12(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    void main() {
      vec2 centered = vUv - vec2(0.5);
      float dist = length(centered);

      vec3 col;
      if (uChromaticAberration > 0.00005) {
        vec2 dir = dist > 0.0001 ? centered / dist : vec2(0.0);
        float offset = uChromaticAberration * smoothstep(0.18, 0.78, dist);
        float r = texture2D(tDiffuse, clamp(vUv + dir * offset, 0.0, 1.0)).r;
        float g = texture2D(tDiffuse, vUv).g;
        float b = texture2D(tDiffuse, clamp(vUv - dir * offset, 0.0, 1.0)).b;
        col = vec3(r, g, b);
      } else {
        col = texture2D(tDiffuse, vUv).rgb;
      }
      col = sanitizeHdr(col);

      // Subtle color temperature shift (cool shadow / warm highlight feel)
      col.r *= (1.0 + uTemperature * 0.55);
      col.b *= (1.0 - uTemperature * 0.55);

      // Saturation & Contrast around perceptual midpoint (applied in linear space)
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(luma), col, uSaturation);
      col = pow(max(col, vec3(0.0)), vec3(1.0 / max(0.5, uContrast * 0.16 + 0.84)));
      col = (col - 0.18) * (0.94 + (uContrast - 1.0) * 0.9) + 0.18;
      col = max(col, vec3(0.0));

      // Subtle edge vignette
      if (uVignette > 0.001) {
        float vig = smoothstep(0.42, 0.95, dist);
        col *= max(0.2, 1.0 - vig * uVignette);
      }

      // Optional subtle monochrome film grain
      if (uFilmGrain > 0.0005) {
        float gNoise = hash12(vUv * 1280.0 + fract(uTime * 17.3) * 191.0) - 0.5;
        col = max(vec3(0.0), col + gNoise * uFilmGrain);
      }

      gl_FragColor = vec4(sanitizeHdr(col), 1.0);
    }
  `,
};

/**
 * Full adjustable AAA post-processing pipeline:
 * RenderPass -> Half-res Selective HDR UnrealBloomPass -> Single-pass Cinematic Grade -> OutputPass (ACES) -> Optional FXAA.
 */
export function createPostPipeline(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  width: number,
  height: number,
  initialSettings?: GraphicsSettings
): CinematicPostBundle {
  const settings = initialSettings ?? loadGraphicsSettings();
  const safeW = Math.max(1, Math.floor(width));
  const safeH = Math.max(1, Math.floor(height));
  const dpr = renderer.getPixelRatio();

  const composer = new EffectComposer(renderer);
  composer.setPixelRatio(dpr);
  composer.setSize(safeW, safeH);
  composer.addPass(new RenderPass(scene, camera));

  // Half-res selective HDR bloom (only pixels > threshold, tight radius)
  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(Math.max(1, safeW >> 1), Math.max(1, safeH >> 1)),
    settings.bloomStrength,
    settings.bloomRadius,
    settings.bloomThreshold
  );
  bloomPass.enabled = settings.bloomEnabled && settings.bloomStrength > 0.001;
  composer.addPass(bloomPass);

  // Single-pass Color Grading + Chromatic Aberration + Vignette + Film Grain
  const cinematicPass = new ShaderPass(CinematicGradeShader);
  composer.addPass(cinematicPass);

  // ACES Filmic tone mapping + sRGB conversion
  composer.addPass(new OutputPass());

  // Post-tone-map FXAA pass for clean anti-aliased silhouettes & thin weapon edges
  const fxaaPass = new ShaderPass(FXAAShader);
  fxaaPass.uniforms['resolution'].value.set(1 / Math.max(1, safeW * dpr), 1 / Math.max(1, safeH * dpr));
  fxaaPass.enabled = settings.antiAliasing === 'fxaa';
  composer.addPass(fxaaPass);

  const updateSettings = (s: GraphicsSettings) => {
    renderer.toneMappingExposure = s.exposure;
    bloomPass.enabled = s.bloomEnabled && s.bloomStrength > 0.001;
    bloomPass.strength = s.bloomStrength;
    bloomPass.radius = s.bloomRadius;
    bloomPass.threshold = s.bloomThreshold;
    cinematicPass.uniforms.uContrast.value = s.contrast;
    cinematicPass.uniforms.uSaturation.value = s.saturation;
    cinematicPass.uniforms.uTemperature.value = s.temperature;
    cinematicPass.uniforms.uChromaticAberration.value = s.chromaticAberration;
    cinematicPass.uniforms.uVignette.value = s.vignette;
    cinematicPass.uniforms.uFilmGrain.value = s.filmGrain;
    fxaaPass.enabled = s.antiAliasing === 'fxaa';
  };
  updateSettings(settings);

  const setSize = (w: number, h: number) => {
    const nw = Math.max(1, Math.floor(w));
    const nh = Math.max(1, Math.floor(h));
    const pr = renderer.getPixelRatio();
    composer.setPixelRatio(pr);
    composer.setSize(nw, nh);
    bloomPass.setSize(Math.max(1, nw >> 1), Math.max(1, nh >> 1));
    fxaaPass.uniforms['resolution'].value.set(1 / Math.max(1, nw * pr), 1 / Math.max(1, nh * pr));
  };

  return {
    composer,
    bloomPass,
    cinematicPass,
    fxaaPass,
    updateSettings,
    setSize,
    setTime: (time: number) => {
      cinematicPass.uniforms.uTime.value = time;
    },
    dispose: () => {
      bloomPass.dispose();
      composer.dispose();
    },
  };
}

/**
 * Non-spinning, NaN-safe additive Fresnel hexagonal energy shield shell.
 * Illuminates cleanly around hull silhouette and flares toward the incoming hit vector without rotating!
 */
export function createShieldShellMaterial(colorHex: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uIntensity: { value: 0 },
      uTime: { value: 0 },
      uHitDir: { value: new THREE.Vector3(1, 0.1, 0) },
      uHasHitDir: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormalWorld;
      varying vec3 vViewDir;
      varying vec3 vLocalDir;
      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vNormalWorld = normalize(mat3(modelMatrix) * normal + vec3(0.0, 0.0001, 0.0));
        vec3 toCam = cameraPosition - worldPos.xyz;
        vViewDir = normalize(toCam + vec3(0.0, 0.0001, 0.0));
        vLocalDir = normalize(position + vec3(0.0001));
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uIntensity;
      uniform float uTime;
      uniform vec3 uHitDir;
      uniform float uHasHitDir;
      varying vec3 vNormalWorld;
      varying vec3 vViewDir;
      varying vec3 vLocalDir;

      // Crisp static hexagonal lattice (does NOT spin the shield bubble!)
      float hexGrid(vec2 p) {
        p *= 14.0;
        const vec2 s = vec2(1.0, 1.7320508);
        vec4 hC = floor(vec4(p, p - vec2(0.5, 1.0)) / s.xyxy) + 0.5;
        vec4 h = vec4(p - hC.xy * s, p - (hC.zw + 0.5) * s);
        vec2 g = dot(h.xy, h.xy) < dot(h.zw, h.zw) ? h.xy : h.zw;
        float d = max(dot(abs(g), normalize(vec2(1.0, 1.7320508))), abs(g.x));
        return smoothstep(0.41, 0.50, d);
      }

      void main() {
        if (uIntensity <= 0.005) discard;
        vec3 N = normalize(vNormalWorld + vec3(0.0, 0.0001, 0.0));
        vec3 V = normalize(vViewDir + vec3(0.0, 0.0001, 0.0));
        float ndotv = clamp(abs(dot(N, V)), 0.0, 1.0);
        float fresnel = pow(max(0.0, 1.0 - ndotv), 2.35);

        // Triplanar-style spherical coords mapped statically onto hull shell
        vec2 hexUv = vec2(vLocalDir.x + vLocalDir.z * 0.5, vLocalDir.y + vLocalDir.z * 0.866);
        float grid = hexGrid(hexUv);

        // Directional impact flare expanding statically from the hit point
        float impactFocus = 0.62;
        if (uHasHitDir > 0.5) {
          vec3 hd = normalize(uHitDir + vec3(0.0001));
          float align = clamp(dot(vLocalDir, hd), -1.0, 1.0);
          float hotspot = pow(max(0.0, align * 0.5 + 0.5), 4.0);
          float ringPos = 1.0 - clamp(uIntensity * 0.85, 0.0, 0.95);
          float wave = exp(-pow((align - (1.0 - ringPos * 1.4)) * 5.5, 2.0));
          impactFocus = 0.35 + hotspot * 1.25 + wave * 0.65;
        }

        // Subtle high-frequency energy shimmer (stationary geometry, zero spinning!)
        float shimmer = 0.88 + 0.12 * sin(uTime * 16.0 + vLocalDir.x * 12.0);
        float alpha = clamp((fresnel * 0.85 + grid * 0.34 + 0.08) * impactFocus * uIntensity * shimmer, 0.0, 0.92);
        vec3 hotCore = mix(uColor, vec3(0.95, 0.98, 1.0), clamp(grid * 0.42 + fresnel * 0.42, 0.0, 0.88));
        vec3 outCol = min(hotCore * (1.05 + uIntensity * 1.5), vec3(3.2));
        gl_FragColor = vec4(outCol, alpha);
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.FrontSide,
  });
}

export function createBloomComposer(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  width: number,
  height: number,
  strength = 0.18,
  radius = 0.24,
  threshold = 1.05
): { composer: EffectComposer; bloomPass: UnrealBloomPass } {
  const safeW = Math.max(1, Math.floor(width));
  const safeH = Math.max(1, Math.floor(height));
  const composer = new EffectComposer(renderer);
  composer.setPixelRatio(renderer.getPixelRatio());
  composer.setSize(safeW, safeH);
  composer.addPass(new RenderPass(scene, camera));
  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(Math.max(1, safeW >> 1), Math.max(1, safeH >> 1)),
    strength,
    radius,
    threshold
  );
  composer.addPass(bloomPass);
  composer.addPass(new OutputPass());
  return { composer, bloomPass };
}

export function createStudioEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const tex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  pmrem.dispose();
  return tex;
}

/** Fence-paced callback for software WebGL continuous loops (never bare setTimeout). */
export function afterDraw(
  renderer: THREE.WebGLRenderer,
  cb: () => void,
  registerTimer: (id: number) => void
): void {
  const gl = renderer.getContext() as WebGL2RenderingContext | null;
  if (!gl || typeof gl.fenceSync !== 'function') {
    registerTimer(window.setTimeout(cb, 80));
    return;
  }
  const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  if (!sync) {
    registerTimer(window.setTimeout(cb, 80));
    return;
  }
  gl.flush();
  const poll = () => {
    const state = gl.getSyncParameter(sync, gl.SYNC_STATUS);
    if (state === gl.UNSIGNALED) {
      registerTimer(window.setTimeout(poll, 5));
    } else {
      gl.deleteSync(sync);
      registerTimer(window.setTimeout(cb, 65));
    }
  };
  registerTimer(window.setTimeout(poll, 5));
}

let cachedGlowTex: THREE.CanvasTexture | null = null;
export function getRadialGlowTexture(): THREE.CanvasTexture {
  if (cachedGlowTex) return cachedGlowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(128, 128, 12, 128, 128, 128);
  grad.addColorStop(0, 'rgba(255,244,210,1.0)');
  grad.addColorStop(0.18, 'rgba(255,195,88,0.72)');
  grad.addColorStop(0.46, 'rgba(255,120,30,0.22)');
  grad.addColorStop(1, 'rgba(255,80,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.userData = { shared: true };
  cachedGlowTex = tex;
  return tex;
}

let cachedSoftCircleTex: THREE.CanvasTexture | null = null;
export function getSoftCircleTexture(): THREE.CanvasTexture {
  if (cachedSoftCircleTex) return cachedSoftCircleTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.45)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.userData = { shared: true };
  cachedSoftCircleTex = tex;
  return tex;
}

/** Deterministic PRNG for procedural assets. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createStarfield(
  count: number,
  innerRadius: number,
  outerRadius: number,
  size: number,
  seed = 1337,
  colorHex = 0xcfe2ff
): THREE.Points {
  const rand = mulberry32(seed);
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const base = new THREE.Color(colorHex);
  const warm = new THREE.Color(0xffe0b8);
  const cool = new THREE.Color(0x9ecaff);
  const tmp = new THREE.Color();

  for (let i = 0; i < count; i++) {
    const r = innerRadius + rand() * (outerRadius - innerRadius);
    const theta = rand() * Math.PI * 2;
    const phi = Math.acos(2 * rand() - 1);
    positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    positions[i * 3 + 1] = r * Math.cos(phi);
    positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);

    const pick = rand();
    tmp.copy(pick < 0.16 ? warm : pick < 0.42 ? cool : base);
    const bright = 0.55 + rand() * 0.45;
    colors[i * 3] = tmp.r * bright;
    colors[i * 3 + 1] = tmp.g * bright;
    colors[i * 3 + 2] = tmp.b * bright;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const mat = new THREE.PointsMaterial({
    size,
    sizeAttenuation: true,
    vertexColors: true,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
  });
  return new THREE.Points(geo, mat);
}

/** Sun shader reused conceptually from 3d-planet.html reference. */
export function createSunShaderMaterial(
  coreHex = 0xfff0aa,
  edgeHex = 0xff7014,
  intensity = 1.32
): THREE.ShaderMaterial {
  const core = new THREE.Color(coreHex);
  const edge = new THREE.Color(edgeHex);
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uCoreColor: { value: core },
      uEdgeColor: { value: edge },
      uIntensity: { value: intensity },
    },
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vWorldPos;
      varying vec3 vLocalPos;
      void main() {
        vLocalPos = position;
        vNormal = normalize(mat3(modelMatrix) * normal);
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uCoreColor;
      uniform vec3 uEdgeColor;
      uniform float uIntensity;
      varying vec3 vNormal;
      varying vec3 vWorldPos;
      varying vec3 vLocalPos;
      void main() {
        vec3 N = normalize(vNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float facing = max(dot(N, V), 0.0);
        float rim = pow(1.0 - facing, 1.8);
        float gran = 0.5 + 0.5 * sin(vLocalPos.x * 7.0 + uTime * 0.9) * cos(vLocalPos.y * 8.0 - uTime * 0.7) * sin(vLocalPos.z * 6.5 + uTime * 0.5);
        vec3 color = mix(uEdgeColor, uCoreColor, pow(facing, 0.58) * (0.86 + gran * 0.2));
        color += uEdgeColor * rim * 0.55;
        gl_FragColor = vec4(color * uIntensity, 1.0);
      }
    `,
  });
}

/** Back-side additive Fresnel atmosphere halo for planets. */
export function createAtmosphereMesh(
  radius: number,
  colorHex: number,
  intensity = 0.48,
  power = 3.6
): THREE.Mesh {
  const geo = new THREE.SphereGeometry(radius * 1.08, 32, 32);
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uIntensity: { value: intensity },
      uPower: { value: power },
    },
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vWorldPos;
      void main() {
        vNormal = normalize(mat3(modelMatrix) * normal);
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uIntensity;
      uniform float uPower;
      varying vec3 vNormal;
      varying vec3 vWorldPos;
      void main() {
        vec3 N = normalize(vNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float d = clamp(dot(-N, V), 0.0, 1.0);
        float rim = smoothstep(0.0, 0.42, d) * pow(1.0 - d, uPower * 0.72);
        gl_FragColor = vec4(uColor * uIntensity, rim * 0.52);
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.BackSide,
  });
  return new THREE.Mesh(geo, mat);
}

/** Erebus Core black hole with swirling accretion disk shader. */
export function createBlackHoleGroup(radius: number): {
  group: THREE.Group;
  update: (time: number) => void;
} {
  const group = new THREE.Group();

  // Event horizon void
  const core = new THREE.Mesh(
    new THREE.SphereGeometry(radius, 36, 36),
    new THREE.MeshBasicMaterial({ color: 0x010205 })
  );
  group.add(core);

  // Photon ring around horizon
  const photonMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vWorldPos;
      void main() {
        vNormal = normalize(mat3(modelMatrix) * normal);
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      varying vec3 vNormal;
      varying vec3 vWorldPos;
      void main() {
        vec3 V = normalize(cameraPosition - vWorldPos);
        float rim = pow(clamp(1.0 - max(dot(normalize(vNormal), V), 0.0), 0.0, 1.0), 3.8);
        vec3 c = mix(vec3(0.28, 0.72, 1.0), vec3(1.0, 0.75, 0.4), 0.35 + 0.25 * sin(uTime * 1.4));
        gl_FragColor = vec4(c * rim * 1.45, rim * 0.85);
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  group.add(new THREE.Mesh(new THREE.SphereGeometry(radius * 1.18, 32, 32), photonMat));

  // Swirling accretion disk
  const diskMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vLocal;
      void main() {
        vUv = uv;
        vLocal = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      varying vec3 vLocal;
      void main() {
        float r = length(vLocal.xy);
        float inner = ${ (radius * 1.25).toFixed(3) };
        float outer = ${ (radius * 3.1).toFixed(3) };
        float t = clamp((r - inner) / (outer - inner), 0.0, 1.0);
        float ang = atan(vLocal.y, vLocal.x);
        float swirl = 0.5 + 0.5 * sin(ang * 5.0 - uTime * 2.0 + t * 14.0);
        float bands = 0.55 + 0.45 * sin(t * 24.0 - uTime * 1.3 + ang * 2.0);
        float fade = smoothstep(0.0, 0.14, t) * (1.0 - smoothstep(0.55, 1.0, t));
        vec3 innerCol = vec3(0.95, 0.97, 1.0);
        vec3 midCol = vec3(0.32, 0.78, 1.0);
        vec3 outerCol = vec3(0.95, 0.46, 0.22);
        vec3 col = mix(innerCol, mix(midCol, outerCol, smoothstep(0.25, 0.95, t)), smoothstep(0.0, 0.45, t));
        float alpha = fade * (0.4 + 0.5 * swirl * bands);
        gl_FragColor = vec4(col * (0.95 + swirl * 0.42), alpha * 0.8);
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const disk = new THREE.Mesh(new THREE.RingGeometry(radius * 1.22, radius * 3.15, 72, 2), diskMat);
  disk.rotation.x = -Math.PI * 0.44;
  disk.rotation.y = 0.22;
  group.add(disk);

  // Subtle perpendicular lensing halo
  const lensHalo = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: getRadialGlowTexture(),
      color: 0x4dbbff,
      transparent: true,
      opacity: 0.18,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  lensHalo.scale.setScalar(radius * 6.8);
  group.add(lensHalo);

  return {
    group,
    update: (time: number) => {
      photonMat.uniforms.uTime.value = time;
      diskMat.uniforms.uTime.value = time;
    },
  };
}

/** Instanced sculpted low-poly asteroid belt (no plain spheres/boxes). */
export function createInstancedAsteroidBelt(
  count: number,
  radius: number,
  width: number,
  thickness: number,
  colorHex: number,
  minScale: number,
  maxScale: number,
  seed = 777
): THREE.InstancedMesh {
  const rand = mulberry32(seed);
  const geo = new THREE.IcosahedronGeometry(1, 1);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const d = 0.78 + 0.26 * Math.sin(x * 4.3 + y * 3.1) + 0.16 * Math.cos(z * 5.2 - x * 2.1);
    pos.setXYZ(i, x * d, y * d * 0.76, z * d);
  }
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.92,
    metalness: 0.08,
    flatShading: true,
  });

  const mesh = new THREE.InstancedMesh(geo, mat, count);
  const dummy = new THREE.Object3D();
  const baseColor = new THREE.Color(colorHex);
  const tint = new THREE.Color();

  for (let i = 0; i < count; i++) {
    const angle = rand() * Math.PI * 2;
    const r = radius + (rand() - 0.5) * width;
    dummy.position.set(
      Math.cos(angle) * r,
      (rand() - 0.5) * thickness,
      Math.sin(angle) * r
    );
    dummy.rotation.set(rand() * Math.PI * 2, rand() * Math.PI * 2, rand() * Math.PI * 2);
    const s = minScale + Math.pow(rand(), 1.6) * (maxScale - minScale);
    dummy.scale.set(s * (0.7 + rand() * 0.6), s * (0.65 + rand() * 0.6), s * (0.7 + rand() * 0.6));
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);

    tint.copy(baseColor).multiplyScalar(0.65 + rand() * 0.65);
    mesh.setColorAt(i, tint);
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingSphere();
  return mesh;
}

export interface MoonSpec {
  radius: number;
  orbit: number;
  speed: number;
  tiltX: number;
  tiltZ: number;
  color: number;
  phase: number;
  style?: 'rocky' | 'icy' | 'volcanic' | 'dust';
  showOrbitLine?: boolean;
}

export interface OrbitingMoonRef {
  pivot: THREE.Group;
  mesh: THREE.Mesh;
  orbit: number;
  speed: number;
  phase: number;
}

let cachedStormTex: THREE.CanvasTexture | null = null;
/** Subtle procedural cyclonic storm-eye sprite for gas giants (zero external URLs). */
export function getStormEyeTexture(): THREE.CanvasTexture {
  if (cachedStormTex) return cachedStormTex;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 128, 64);
  ctx.save();
  ctx.translate(64, 32);
  ctx.scale(1.85, 0.9);
  const g = ctx.createRadialGradient(0, 0, 2, 0, 0, 28);
  g.addColorStop(0, 'rgba(255,218,175,0.68)');
  g.addColorStop(0.32, 'rgba(204,116,74,0.52)');
  g.addColorStop(0.68, 'rgba(136,78,56,0.22)');
  g.addColorStop(1, 'rgba(90,52,38,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, 28, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.userData = { shared: true };
  cachedStormTex = tex;
  return tex;
}

const TEXTURE_KEYS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'bumpMap', 'emissiveMap', 'aoMap', 'alphaMap'] as const;

export function disposeObject3D(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry && !mesh.geometry.userData?.shared) {
      mesh.geometry.dispose();
    }
    if (mesh.material) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        if (!m.userData?.shared) {
          const rec = m as unknown as Record<string, unknown>;
          for (const key of TEXTURE_KEYS) {
            const tex = rec[key] as THREE.Texture | undefined;
            if (tex && !tex.userData?.shared && typeof tex.dispose === 'function') {
              tex.dispose();
            }
          }
          m.dispose();
        }
      }
    }
  });
}

export function releaseWebGLContext(renderer: THREE.WebGLRenderer): void {
  try {
    renderer.renderLists.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
  } catch {
    // ignore context-loss errors on already lost contexts
  }
}

export function readMemoryMB(): number | null {
  if (typeof performance === 'undefined') return null;
  const mem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
  if (!mem || !Number.isFinite(mem.usedJSHeapSize)) return null;
  return mem.usedJSHeapSize / (1024 * 1024);
}

