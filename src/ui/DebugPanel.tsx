import { useState } from 'react';
import { X } from 'lucide-react';
import type { FactionId } from '../data/types';
import { getFactionUnits } from '../data/units';
import { audio } from '../engine/audio';

interface DebugPanelProps {
  revealAll: boolean;
  onSpawnUnit: (unitId: string, faction: FactionId) => void;
  onToggleReveal: () => void;
  onRechargeShields: () => void;
  onClose: () => void;
}

export function DebugPanel({
  revealAll,
  onSpawnUnit,
  onToggleReveal,
  onRechargeShields,
  onClose,
}: DebugPanelProps) {
  const [faction, setFaction] = useState<FactionId>('thanaric');
  const units = getFactionUnits(faction, false);

  return (
    <div className="hud-panel-strong w-[270px] max-h-[58vh] flex flex-col text-xs pointer-events-auto">
      <div className="flex items-center justify-between px-3 py-2 border-b border-slate-700/80">
        <span className="font-semibold uppercase tracking-wider text-slate-100">
          Unit Spawner
        </span>
        <button
          type="button"
          aria-label="Close spawner"
          onClick={onClose}
          className="text-slate-400 hover:text-white cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="grid grid-cols-2 border-b border-slate-800">
        <button
          type="button"
          onClick={() => setFaction('thanaric')}
          className={`py-1.5 text-[11px] uppercase tracking-wider cursor-pointer ${
            faction === 'thanaric' ? 'bg-red-900/60 text-amber-200 font-semibold' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          Thanaric
        </button>
        <button
          type="button"
          onClick={() => setFaction('vantex')}
          className={`py-1.5 text-[11px] uppercase tracking-wider cursor-pointer ${
            faction === 'vantex' ? 'bg-sky-900/60 text-sky-200 font-semibold' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          Vantex
        </button>
      </div>

      <div className="flex-1 overflow-y-auto hud-scroll p-2 space-y-1">
        {units.map((u) => (
          <button
            key={u.id}
            type="button"
            onClick={() => {
              audio.playUiClick(faction === 'thanaric' ? 520 : 680);
              onSpawnUnit(u.id, faction);
            }}
            className="w-full text-left px-2 py-1.5 hover:bg-slate-800/80 border border-transparent hover:border-slate-600/60 flex items-center justify-between cursor-pointer"
          >
            <span className="text-slate-200 truncate">{u.name}</span>
            <span className="text-[10px] text-slate-500 uppercase ml-2 shrink-0">{u.shipClass}</span>
          </button>
        ))}
      </div>

      <div className="p-2 border-t border-slate-800 grid grid-cols-2 gap-1.5">
        <button
          type="button"
          onClick={onToggleReveal}
          className={`py-1.5 px-2 text-[10px] uppercase tracking-wider border cursor-pointer ${
            revealAll
              ? 'bg-emerald-900/60 border-emerald-500/70 text-emerald-200'
              : 'bg-slate-900 border-slate-700 text-slate-300'
          }`}
        >
          {revealAll ? 'Stealth: Shown' : 'Reveal Stealth'}
        </button>
        <button
          type="button"
          onClick={onRechargeShields}
          className="py-1.5 px-2 text-[10px] uppercase tracking-wider bg-slate-900 border border-slate-700 text-slate-300 hover:border-slate-500 cursor-pointer"
        >
          Full Shields
        </button>
      </div>
    </div>
  );
}
