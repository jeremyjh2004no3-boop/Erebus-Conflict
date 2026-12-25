import type { Difficulty, FactionId } from '../data/types';
import { FACTIONS } from '../data/factions';
import { audio } from '../engine/audio';

interface TitleScreenProps {
  faction: FactionId;
  difficulty: Difficulty;
  hasSave: boolean;
  onFactionChange: (f: FactionId) => void;
  onDifficultyChange: (d: Difficulty) => void;
  onStartSkirmish: () => void;
  onStartCampaign: () => void;
  onContinueCampaign: () => void;
  onOpenGallery: () => void;
}

export function TitleScreen({
  faction,
  difficulty,
  hasSave,
  onFactionChange,
  onDifficultyChange,
  onStartSkirmish,
  onStartCampaign,
  onContinueCampaign,
  onOpenGallery,
}: TitleScreenProps) {
  const f = FACTIONS[faction];

  return (
    <div className="fixed inset-0 z-20 flex flex-col justify-between p-8 md:p-12 pointer-events-none">
      {/* Top quiet brand corner */}
      <div className="flex items-center justify-between">
        <div className="text-xs tracking-[0.26em] uppercase text-slate-400">
          Sector Naval Warfare
        </div>
        <button
          type="button"
          onClick={() => {
            audio.unlock();
            audio.playUiClick();
            onOpenGallery();
          }}
          className="pointer-events-auto hud-btn px-4 py-2 text-xs font-medium uppercase tracking-wider whitespace-nowrap shrink-0 cursor-pointer"
        >
          Ship Gallery
        </button>
      </div>

      {/* Main asymmetric left-third title lockup over calm scrim */}
      <div className="max-w-lg pointer-events-auto">
        <div className="mb-5">
          {/* Bespoke inline SVG crest emblem */}
          <svg
            width="68"
            height="44"
            viewBox="0 0 68 44"
            fill="none"
            className="mb-3"
            aria-hidden="true"
          >
            <path
              d="M34 3L62 22L34 41L6 22L34 3Z"
              stroke={faction === 'thanaric' ? '#e4b44f' : '#38bdf8'}
              strokeWidth="1.8"
            />
            <path
              d="M34 10L51 22L34 34L17 22L34 10Z"
              fill={faction === 'thanaric' ? 'rgba(201,59,46,0.32)' : 'rgba(56,189,248,0.25)'}
              stroke={faction === 'thanaric' ? '#d14536' : '#7dd3fc'}
              strokeWidth="1.2"
            />
            <path d="M2 22H18M50 22H66" stroke="rgba(226,232,240,0.45)" strokeWidth="1.2" />
            <circle cx="34" cy="22" r="3" fill={faction === 'thanaric' ? '#e4b44f' : '#e0f2fe'} />
          </svg>
          <h1
            className="text-5xl md:text-6xl font-bold tracking-[0.06em] uppercase text-slate-50 leading-none"
            style={{ textShadow: '0 6px 28px rgba(0,0,0,0.85)' }}
          >
            Erebus Conflict
          </h1>
          <p className="mt-3 text-sm md:text-base text-slate-300/90 max-w-md leading-relaxed">
            Command heavy Imperial dreadnoughts or Vantex carrier swarms across forty-six contested star sectors.
          </p>
        </div>

        {/* Faction selector */}
        <div className="mb-4">
          <div className="text-[11px] uppercase tracking-[0.18em] text-slate-400 mb-2">
            Command Faction
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                audio.unlock();
                audio.playUiClick(520);
                onFactionChange('thanaric');
              }}
              className={`px-4 py-2.5 text-left border transition-colors cursor-pointer ${
                faction === 'thanaric'
                  ? 'bg-[#2a1211]/92 border-[#e4b44f] text-amber-50'
                  : 'bg-[#0b111c]/82 border-slate-700/70 text-slate-300 hover:border-slate-500'
              }`}
            >
              <div className="text-sm font-semibold whitespace-nowrap">Thanaric Empire</div>
              <div className="text-[11px] text-slate-400">Heavy armor · Artillery</div>
            </button>
            <button
              type="button"
              onClick={() => {
                audio.unlock();
                audio.playUiClick(680);
                onFactionChange('vantex');
              }}
              className={`px-4 py-2.5 text-left border transition-colors cursor-pointer ${
                faction === 'vantex'
                  ? 'bg-[#0d2233]/92 border-[#38bdf8] text-sky-50'
                  : 'bg-[#0b111c]/82 border-slate-700/70 text-slate-300 hover:border-slate-500'
              }`}
            >
              <div className="text-sm font-semibold whitespace-nowrap">Vantex Naval Group</div>
              <div className="text-[11px] text-slate-400">Carriers · Stealth swarms</div>
            </button>
          </div>
          <div className="mt-1.5 text-xs text-slate-400">
            {f.tagline}
          </div>
        </div>

        {/* Difficulty selector */}
        <div className="mb-6 flex items-center gap-2">
          <span className="text-[11px] uppercase tracking-[0.16em] text-slate-400 mr-1">
            AI Difficulty
          </span>
          {(['easy', 'normal', 'hard'] as Difficulty[]).map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => {
                audio.unlock();
                audio.playUiClick();
                onDifficultyChange(d);
              }}
              className={`px-3 py-1 text-xs uppercase tracking-wider border cursor-pointer whitespace-nowrap ${
                difficulty === d
                  ? 'bg-slate-200 text-slate-950 border-white font-semibold'
                  : 'bg-[#0b111c]/80 text-slate-300 border-slate-700 hover:border-slate-400'
              }`}
            >
              {d}
            </button>
          ))}
        </div>

        {/* Primary actions */}
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            data-start="true"
            onClick={() => {
              audio.unlock();
              audio.playOrderConfirm();
              onStartCampaign();
            }}
            className={`px-6 py-3 text-sm font-semibold uppercase tracking-[0.12em] whitespace-nowrap cursor-pointer ${
              faction === 'thanaric' ? 'hud-btn-primary-thanaric' : 'hud-btn-primary-vantex'
            }`}
          >
            Start Campaign
          </button>
          <button
            type="button"
            onClick={() => {
              audio.unlock();
              audio.playOrderConfirm();
              onStartSkirmish();
            }}
            className="hud-btn px-5 py-3 text-sm font-semibold uppercase tracking-[0.1em] whitespace-nowrap cursor-pointer"
          >
            Quick Skirmish
          </button>
          {hasSave && (
            <button
              type="button"
              onClick={() => {
                audio.unlock();
                audio.playUiClick();
                onContinueCampaign();
              }}
              className="hud-btn px-4 py-3 text-xs font-medium uppercase tracking-wider whitespace-nowrap cursor-pointer"
            >
              Continue Save
            </button>
          )}
        </div>
      </div>

      {/* Flat borderless bottom control hint */}
      <div className="text-xs text-slate-400/90 tracking-wide">
        Left-Drag Select · Right-Click Order · Right-Drag Rotate · WASD/Arrows Pan · F Focus · 1–5 Orders · 6 Wings · 7–9 Formations · Space Pause
      </div>
    </div>
  );
}
