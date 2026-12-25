/**
 * Adjustable AAA post-processing & visual feel settings.
 * Persisted to localStorage and broadcast live to active 3D renderers.
 */

export type GraphicsPresetId = 'low' | 'medium' | 'high' | 'cinematic';
export type AntiAliasingMode = 'none' | 'fxaa';

export interface GraphicsSettings {
  preset: GraphicsPresetId;
  /** Selective HDR Bloom (only pixels brighter than threshold bloom). */
  bloomEnabled: boolean;
  bloomStrength: number; // 0 .. 0.65
  bloomRadius: number; // 0.05 .. 0.6
  bloomThreshold: number; // 0.85 .. 1.45 (default 1.05 = tight HDR only)
  /** Post-process anti-aliasing pass. */
  antiAliasing: AntiAliasingMode;
  /** ACES Filmic exposure multiplier. */
  exposure: number; // 0.75 .. 1.35
  /** Single-pass Color Grading controls. */
  contrast: number; // 0.85 .. 1.30
  saturation: number; // 0.75 .. 1.40
  /** Color warmth tint (-0.15 cool blue .. +0.15 warm amber). */
  temperature: number;
  /** Subtle radial chromatic aberration at screen edges. */
  chromaticAberration: number; // 0 .. 0.006
  /** Subtle edge vignette darkening. */
  vignette: number; // 0 .. 0.75
  /** Optional subtle film grain texture. */
  filmGrain: number; // 0 .. 0.10
  /** Screen shake intensity multiplier. */
  screenShake: number; // 0 .. 1.5
}

export const GRAPHICS_PRESETS: Record<GraphicsPresetId, GraphicsSettings> = {
  low: {
    preset: 'low',
    bloomEnabled: false,
    bloomStrength: 0.0,
    bloomRadius: 0.2,
    bloomThreshold: 1.12,
    antiAliasing: 'none',
    exposure: 1.02,
    contrast: 1.02,
    saturation: 1.0,
    temperature: 0.0,
    chromaticAberration: 0.0,
    vignette: 0.0,
    filmGrain: 0.0,
    screenShake: 0.7,
  },
  medium: {
    preset: 'medium',
    bloomEnabled: true,
    bloomStrength: 0.18,
    bloomRadius: 0.22,
    bloomThreshold: 1.08,
    antiAliasing: 'none',
    exposure: 1.03,
    contrast: 1.04,
    saturation: 1.05,
    temperature: 0.01,
    chromaticAberration: 0.0,
    vignette: 0.16,
    filmGrain: 0.0,
    screenShake: 0.9,
  },
  high: {
    preset: 'high',
    bloomEnabled: true,
    bloomStrength: 0.22,
    bloomRadius: 0.24,
    bloomThreshold: 1.05,
    antiAliasing: 'fxaa',
    exposure: 1.04,
    contrast: 1.06,
    saturation: 1.08,
    temperature: 0.02,
    chromaticAberration: 0.0012,
    vignette: 0.22,
    filmGrain: 0.015,
    screenShake: 1.0,
  },
  cinematic: {
    preset: 'cinematic',
    bloomEnabled: true,
    bloomStrength: 0.30,
    bloomRadius: 0.28,
    bloomThreshold: 1.05,
    antiAliasing: 'fxaa',
    exposure: 1.06,
    contrast: 1.11,
    saturation: 1.14,
    temperature: 0.03,
    chromaticAberration: 0.0022,
    vignette: 0.34,
    filmGrain: 0.028,
    screenShake: 1.15,
  },
};

const STORAGE_KEY = 'erebus_gfx_settings_v2';

type Listener = (settings: GraphicsSettings) => void;
const listeners = new Set<Listener>();

function clamp(v: number, min: number, max: number, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : fallback;
}

export function sanitizeGraphicsSettings(raw: Partial<GraphicsSettings> | null | undefined): GraphicsSettings {
  const base = GRAPHICS_PRESETS.high;
  if (!raw || typeof raw !== 'object') return { ...base };
  const preset: GraphicsPresetId =
    raw.preset === 'low' || raw.preset === 'medium' || raw.preset === 'high' || raw.preset === 'cinematic'
      ? raw.preset
      : 'high';
  return {
    preset,
    bloomEnabled: typeof raw.bloomEnabled === 'boolean' ? raw.bloomEnabled : base.bloomEnabled,
    bloomStrength: clamp(raw.bloomStrength as number, 0, 0.65, base.bloomStrength),
    bloomRadius: clamp(raw.bloomRadius as number, 0.05, 0.6, base.bloomRadius),
    bloomThreshold: clamp(raw.bloomThreshold as number, 0.85, 1.45, base.bloomThreshold),
    antiAliasing: raw.antiAliasing === 'none' || raw.antiAliasing === 'fxaa' ? raw.antiAliasing : base.antiAliasing,
    exposure: clamp(raw.exposure as number, 0.75, 1.35, base.exposure),
    contrast: clamp(raw.contrast as number, 0.85, 1.3, base.contrast),
    saturation: clamp(raw.saturation as number, 0.75, 1.4, base.saturation),
    temperature: clamp(raw.temperature as number, -0.15, 0.15, base.temperature),
    chromaticAberration: clamp(raw.chromaticAberration as number, 0, 0.006, base.chromaticAberration),
    vignette: clamp(raw.vignette as number, 0, 0.75, base.vignette),
    filmGrain: clamp(raw.filmGrain as number, 0, 0.1, base.filmGrain),
    screenShake: clamp(raw.screenShake as number, 0, 1.5, base.screenShake),
  };
}

let currentSettings: GraphicsSettings | null = null;

export function loadGraphicsSettings(): GraphicsSettings {
  if (currentSettings) return { ...currentSettings };
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      currentSettings = sanitizeGraphicsSettings(JSON.parse(saved));
      return { ...currentSettings };
    }
    // Migrate legacy quality key if present
    const legacy = localStorage.getItem('erebus_gfx_quality');
    if (legacy === 'low' || legacy === 'medium' || legacy === 'high') {
      currentSettings = { ...GRAPHICS_PRESETS[legacy] };
      return { ...currentSettings };
    }
  } catch {
    // ignore storage errors
  }
  currentSettings = { ...GRAPHICS_PRESETS.high };
  return { ...currentSettings };
}

export function saveGraphicsSettings(next: GraphicsSettings): GraphicsSettings {
  const clean = sanitizeGraphicsSettings(next);
  currentSettings = clean;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(clean));
    // Keep legacy quality key loosely synced for any readers
    const legacy = clean.preset === 'cinematic' ? 'high' : clean.preset;
    localStorage.setItem('erebus_gfx_quality', legacy);
  } catch {
    // ignore storage errors
  }
  for (const fn of listeners) {
    try {
      fn({ ...clean });
    } catch {
      // ignore listener errors
    }
  }
  return { ...clean };
}

export function subscribeGraphicsSettings(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
