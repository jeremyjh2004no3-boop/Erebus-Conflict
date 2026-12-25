import { X, Trash2 } from 'lucide-react';
import { clearBattleLog, loadBattleLog } from '../data/battleConfig';
import type { StrategicAIDebugInfo } from '../ai/strategicAI';
import type { TacticalAIDebugInfo } from '../ai/tacticalAI';

interface DebugOverlayProps {
  visible: boolean;
  fps: number;
  memoryMb: number | null;
  activeScene: string;
  sceneSwitches: number;
  strategicAI: StrategicAIDebugInfo | null;
  tacticalAI: TacticalAIDebugInfo | null;
  onClose: () => void;
  align?: 'left' | 'right';
}

export function DebugOverlay({
  visible,
  fps,
  memoryMb,
  activeScene,
  sceneSwitches,
  strategicAI,
  tacticalAI,
  onClose,
  align = 'right',
}: DebugOverlayProps) {
  if (!visible) return null;
  const log = loadBattleLog();

  return (
    <div
      data-testid="debug-overlay"
      className={`fixed ${align === 'left' ? 'top-28 left-3' : 'top-14 right-3'} z-40 w-[308px] max-h-[72vh] flex flex-col border border-slate-700 bg-[#070d17]/95 text-slate-100 text-[11px] font-mono-hud shadow-2xl`}
    >
      <div className="flex items-center justify-between px-3 py-2 border-b border-slate-800">
        <span className="text-amber-300 font-bold uppercase tracking-wider">Telemetry &amp; AI Plans</span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close debug overlay"
          className="text-slate-400 hover:text-white cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="p-3 space-y-3 overflow-y-auto hud-scroll">
        {/* Performance */}
        <div className="grid grid-cols-2 gap-1.5 border border-slate-800 bg-slate-900/60 p-2">
          <div>
            <span className="text-slate-400">FPS: </span>
            <span className={fps >= 45 ? 'text-emerald-400' : fps >= 25 ? 'text-amber-300' : 'text-red-400'}>
              {fps.toFixed(0)}
            </span>
          </div>
          <div>
            <span className="text-slate-400">Mem: </span>
            <span className="text-cyan-300">
              {memoryMb !== null ? `${memoryMb.toFixed(1)} MB` : 'n/a'}
            </span>
          </div>
          <div>
            <span className="text-slate-400">Scene: </span>
            <span className="text-slate-100 uppercase">{activeScene}</span>
          </div>
          <div>
            <span className="text-slate-400">Switches: </span>
            <span className="text-slate-200">{sceneSwitches}</span>
          </div>
        </div>

        {/* Strategic AI */}
        {strategicAI && (
          <div className="border border-slate-800 bg-slate-900/50 p-2 space-y-1">
            <div className="text-[10px] uppercase tracking-wider text-sky-300 font-bold">
              Strategic AI · {strategicAI.personality}
            </div>
            <div className="text-slate-300">Plan: {strategicAI.summary}</div>
            <div className="text-slate-400">
              Home Guard: {strategicAI.homeGuardCount} · Defense: {strategicAI.defenseCount} · Attack: {strategicAI.attackCount}
            </div>
            {strategicAI.topTarget && (
              <div className="text-amber-200/90">
                Top Target: {strategicAI.topTarget}
              </div>
            )}
            {strategicAI.econPlan && (
              <div className="text-cyan-200/90">Econ: {strategicAI.econPlan}</div>
            )}
          </div>
        )}

        {/* Battle AI */}
        {tacticalAI && (
          <div className="border border-slate-800 bg-slate-900/50 p-2 space-y-1">
            <div className="text-[10px] uppercase tracking-wider text-emerald-300 font-bold">
              Battle AI · {tacticalAI.personality}
            </div>
            <div className="text-slate-200">
              Posture: <span className="text-amber-300 uppercase">{tacticalAI.plan}</span> · {tacticalAI.formation}
            </div>
            <div className="text-slate-400">{tacticalAI.reason}</div>
            <div className="text-slate-400">
              Line: {tacticalAI.lineCount} · Escort: {tacticalAI.escortCount} · Retreat: {tacticalAI.retreatingCount}
            </div>
          </div>
        )}

        {/* Battle Duration & Loss Log */}
        <div className="border border-slate-800 bg-slate-900/50 p-2 space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[10px] uppercase tracking-wider text-slate-300 font-bold">
              Battle Log ({log.length})
            </span>
            {log.length > 0 && (
              <button
                type="button"
                onClick={() => clearBattleLog()}
                aria-label="Clear battle log"
                className="text-slate-500 hover:text-red-300 cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            )}
          </div>
          {log.length === 0 ? (
            <div className="text-slate-500">No completed battles logged yet.</div>
          ) : (
            <div className="space-y-1 max-h-36 overflow-y-auto hud-scroll">
              {log.slice(0, 8).map((entry) => {
                const m = Math.floor(entry.durationSec / 60);
                const s = Math.floor(entry.durationSec % 60).toString().padStart(2, '0');
                return (
                  <div key={entry.id} className="border-t border-slate-800/70 pt-1 text-[10px]">
                    <div className="flex justify-between text-slate-200">
                      <span className="truncate">{entry.sectorName} ({entry.kind})</span>
                      <span className="text-amber-300 ml-2">{m}:{s}</span>
                    </div>
                    <div className="text-slate-400">
                      Win: {entry.winner} · Lost {entry.playerLost}/{entry.enemyLost}
                      {entry.autoResolved ? ' · Auto' : ''}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
