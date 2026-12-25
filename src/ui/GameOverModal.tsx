import type { FactionId } from '../data/types';

interface GameOverModalProps {
  winner: FactionId;
  playerFaction: FactionId;
  duration: number;
  destroyed: number;
  lost: number;
  isCampaignBattle?: boolean;
  isCampaignEnd?: boolean;
  onPrimaryAction: () => void;
  onReturnTitle: () => void;
}

export function GameOverModal({
  winner,
  playerFaction,
  duration,
  destroyed,
  lost,
  isCampaignBattle,
  isCampaignEnd,
  onPrimaryAction,
  onReturnTitle,
}: GameOverModalProps) {
  const victory = winner === playerFaction;
  const mins = Math.floor(duration / 60);
  const secs = Math.floor(duration % 60).toString().padStart(2, '0');

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 p-4">
      <div className="hud-panel-strong max-w-md w-full p-7 text-center">
        <div
          className={`text-xs uppercase tracking-[0.26em] mb-1 ${
            victory ? 'text-emerald-300' : 'text-red-400'
          }`}
        >
          {isCampaignEnd ? 'Galactic War Concluded' : isCampaignBattle ? 'Sector Engagement Complete' : 'Skirmish Complete'}
        </div>
        <h2 className="text-3xl font-bold uppercase tracking-wider text-slate-50">
          {victory ? 'Victory' : 'Defeat'}
        </h2>

        <div className="grid grid-cols-3 gap-3 my-6 py-4 border-y border-slate-800 font-mono-hud">
          <div>
            <div className="text-[10px] uppercase text-slate-400">Duration</div>
            <div className="text-lg font-semibold text-slate-100">{mins}:{secs}</div>
          </div>
          <div>
            <div className="text-[10px] uppercase text-slate-400">Destroyed</div>
            <div className="text-lg font-semibold text-emerald-300">{destroyed}</div>
          </div>
          <div>
            <div className="text-[10px] uppercase text-slate-400">Lost</div>
            <div className="text-lg font-semibold text-red-300">{lost}</div>
          </div>
        </div>

        <div className="flex items-center justify-center gap-3">
          <button
            type="button"
            data-start="true"
            onClick={onPrimaryAction}
            className={`px-5 py-2.5 text-xs font-semibold uppercase tracking-wider cursor-pointer ${
              playerFaction === 'thanaric' ? 'hud-btn-primary-thanaric' : 'hud-btn-primary-vantex'
            }`}
          >
            {isCampaignBattle && !isCampaignEnd ? 'Return to Galaxy Map' : 'Play Again'}
          </button>
          <button
            type="button"
            onClick={onReturnTitle}
            className="hud-btn px-4 py-2.5 text-xs font-medium uppercase tracking-wider cursor-pointer"
          >
            Title Screen
          </button>
        </div>
      </div>
    </div>
  );
}
