import { useState } from 'react';
import { RotateCcw, Sliders, X } from 'lucide-react';
import {
  GRAPHICS_PRESETS,
  loadGraphicsSettings,
  saveGraphicsSettings,
  type GraphicsPresetId,
  type GraphicsSettings,
} from '../render3d/graphicsSettings';
import type { GraphicsQuality } from '../render3d/threeCore';
import { audio } from '../engine/audio';

interface GraphicsSettingsModalProps {
  open: boolean;
  onClose: () => void;
  onQualityPreset?: (q: GraphicsQuality) => void;
}

interface SliderRowProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  format?: (v: number) => string;
  disabled?: boolean;
  onChange: (v: number) => void;
}

function SliderRow({ label, value, min, max, step, format, disabled, onChange }: SliderRowProps) {
  return (
    <label className={`flex flex-col gap-1 ${disabled ? 'opacity-45' : ''}`}>
      <div className="flex items-center justify-between text-[11px]">
        <span className="text-slate-300">{label}</span>
        <span className="font-mono-hud text-amber-300">{format ? format(value) : value.toFixed(2)}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full h-1.5 bg-slate-800 accent-sky-400 cursor-pointer disabled:cursor-not-allowed"
      />
    </label>
  );
}

const PRESET_LIST: Array<{ id: GraphicsPresetId; label: string }> = [
  { id: 'low', label: 'Low' },
  { id: 'medium', label: 'Medium' },
  { id: 'high', label: 'High' },
  { id: 'cinematic', label: 'Cinematic' },
];

export function GraphicsSettingsModal({ open, onClose, onQualityPreset }: GraphicsSettingsModalProps) {
  const [settings, setSettings] = useState<GraphicsSettings>(() => loadGraphicsSettings());

  if (!open) return null;

  const apply = (next: GraphicsSettings) => {
    const saved = saveGraphicsSettings(next);
    setSettings(saved);
  };

  const applyPreset = (id: GraphicsPresetId) => {
    audio.playUiClick(620);
    const preset = { ...GRAPHICS_PRESETS[id] };
    apply(preset);
    if (onQualityPreset) {
      onQualityPreset(id === 'cinematic' ? 'high' : id);
    }
  };

  const patch = (partial: Partial<GraphicsSettings>) => {
    apply({ ...settings, ...partial });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-xs p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-label="Graphics and Post-Processing Settings"
        data-testid="graphics-settings-modal"
        className="w-full max-w-2xl border border-slate-600/90 bg-[#080e1a]/97 shadow-2xl text-slate-100 overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-700/80 bg-[#0b1323]">
          <div className="flex items-center gap-2">
            <Sliders className="w-4 h-4 text-sky-400" />
            <div>
              <div className="text-[10px] font-mono-hud uppercase tracking-[0.2em] text-sky-300/90">
                Visual Pipeline
              </div>
              <div className="text-sm font-semibold tracking-wide">Graphics & Post-Processing</div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => applyPreset('high')}
              className="hud-btn px-2.5 py-1 text-[11px] uppercase tracking-wider flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              Defaults
            </button>
            <button
              type="button"
              aria-label="Close graphics settings"
              onClick={onClose}
              className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Presets */}
        <div className="px-4 py-2.5 border-b border-slate-800 flex items-center gap-2 flex-wrap bg-[#070c16]">
          <span className="text-[10px] font-mono-hud uppercase tracking-widest text-slate-400 mr-1">
            Preset
          </span>
          {PRESET_LIST.map((p) => (
            <button
              key={p.id}
              type="button"
              data-testid={`gfx-preset-${p.id}`}
              onClick={() => applyPreset(p.id)}
              className={`px-3 py-1 text-[11px] uppercase tracking-wider border cursor-pointer ${
                settings.preset === p.id
                  ? 'bg-sky-800/80 border-sky-400 text-white font-semibold'
                  : 'border-slate-700 bg-slate-900/60 text-slate-300 hover:border-slate-500 hover:text-white'
              }`}
            >
              {p.label}
            </button>
          ))}
          <span className="ml-auto text-[10px] text-slate-500">
            Updates live & saves automatically
          </span>
        </div>

        {/* Control Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-4">
          {/* Column 1: Bloom, AA, Exposure */}
          <div className="space-y-3 border border-slate-800 bg-[#0a1222]/65 p-3">
            <div className="text-[10px] font-mono-hud uppercase tracking-[0.18em] text-amber-300/90">
              Lighting & Selective HDR Bloom
            </div>

            <div className="flex items-center justify-between text-[11px]">
              <span className="text-slate-300">Selective HDR Bloom</span>
              <button
                type="button"
                data-testid="gfx-toggle-bloom"
                onClick={() => patch({ bloomEnabled: !settings.bloomEnabled })}
                className={`px-2.5 py-0.5 border font-mono-hud uppercase cursor-pointer ${
                  settings.bloomEnabled
                    ? 'bg-emerald-900/60 border-emerald-400/70 text-emerald-200'
                    : 'bg-slate-900 border-slate-700 text-slate-400'
                }`}
              >
                {settings.bloomEnabled ? 'On' : 'Off'}
              </button>
            </div>

            <SliderRow
              label="Bloom Intensity"
              value={settings.bloomStrength}
              min={0}
              max={0.65}
              step={0.01}
              disabled={!settings.bloomEnabled}
              onChange={(v) => patch({ bloomStrength: v })}
            />
            <SliderRow
              label="Bloom Tightness (Radius)"
              value={settings.bloomRadius}
              min={0.05}
              max={0.6}
              step={0.01}
              disabled={!settings.bloomEnabled}
              onChange={(v) => patch({ bloomRadius: v })}
            />
            <SliderRow
              label="HDR Threshold"
              value={settings.bloomThreshold}
              min={0.85}
              max={1.45}
              step={0.01}
              disabled={!settings.bloomEnabled}
              onChange={(v) => patch({ bloomThreshold: v })}
            />

            <div className="h-px bg-slate-800 my-1" />

            <div className="flex items-center justify-between text-[11px]">
              <span className="text-slate-300">Anti-Aliasing</span>
              <div className="flex items-center gap-1">
                {(['none', 'fxaa'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    data-testid={`gfx-aa-${mode}`}
                    onClick={() => patch({ antiAliasing: mode })}
                    className={`px-2 py-0.5 border font-mono-hud uppercase text-[10px] cursor-pointer ${
                      settings.antiAliasing === mode
                        ? 'bg-sky-800/70 border-sky-400 text-white'
                        : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {mode === 'none' ? 'Off' : 'FXAA'}
                  </button>
                ))}
              </div>
            </div>

            <SliderRow
              label="ACES Exposure"
              value={settings.exposure}
              min={0.75}
              max={1.35}
              step={0.01}
              onChange={(v) => patch({ exposure: v })}
            />
          </div>

          {/* Column 2: Color Grading, Lens, Feel */}
          <div className="space-y-3 border border-slate-800 bg-[#0a1222]/65 p-3">
            <div className="text-[10px] font-mono-hud uppercase tracking-[0.18em] text-sky-300/90">
              Color Grading, Lens & Feel
            </div>

            <SliderRow
              label="Contrast"
              value={settings.contrast}
              min={0.85}
              max={1.3}
              step={0.01}
              onChange={(v) => patch({ contrast: v })}
            />
            <SliderRow
              label="Saturation"
              value={settings.saturation}
              min={0.75}
              max={1.4}
              step={0.01}
              onChange={(v) => patch({ saturation: v })}
            />
            <SliderRow
              label="Color Temperature"
              value={settings.temperature}
              min={-0.15}
              max={0.15}
              step={0.01}
              format={(v) => (v > 0.004 ? `Warm +${v.toFixed(2)}` : v < -0.004 ? `Cool ${v.toFixed(2)}` : 'Neutral')}
              onChange={(v) => patch({ temperature: v })}
            />

            <div className="h-px bg-slate-800 my-1" />

            <SliderRow
              label="Chromatic Aberration"
              value={settings.chromaticAberration}
              min={0}
              max={0.006}
              step={0.0002}
              format={(v) => `${(v * 1000).toFixed(1)}`}
              onChange={(v) => patch({ chromaticAberration: v })}
            />
            <SliderRow
              label="Vignette"
              value={settings.vignette}
              min={0}
              max={0.75}
              step={0.01}
              format={(v) => `${Math.round(v * 100)}%`}
              onChange={(v) => patch({ vignette: v })}
            />
            <SliderRow
              label="Film Grain"
              value={settings.filmGrain}
              min={0}
              max={0.1}
              step={0.002}
              format={(v) => `${Math.round(v * 1000)}`}
              onChange={(v) => patch({ filmGrain: v })}
            />
            <SliderRow
              label="Impact Screen Shake"
              value={settings.screenShake}
              min={0}
              max={1.5}
              step={0.05}
              format={(v) => `${Math.round(v * 100)}%`}
              onChange={(v) => patch({ screenShake: v })}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
