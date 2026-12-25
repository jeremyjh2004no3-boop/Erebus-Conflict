import { LOADING_TIPS } from '../data/battleConfig';

interface LoadingOverlayProps {
  visible: boolean;
  progress: number; // 0..100 real step progress
  label: string;
  tipIndex: number;
}

export function LoadingOverlay({ visible, progress, label, tipIndex }: LoadingOverlayProps) {
  if (!visible) return null;
  const pct = Math.max(0, Math.min(100, Math.round(progress)));
  const tip = LOADING_TIPS[Math.abs(tipIndex) % LOADING_TIPS.length];

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={`Loading ${label}`}
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#050911] p-6"
    >
      <div className="w-full max-w-md border border-slate-700 bg-[#09111d] p-6 space-y-4">
        <div className="flex items-baseline justify-between gap-3">
          <div className="text-xs font-mono-hud uppercase tracking-[0.22em] text-sky-300">
            Transitioning Sector
          </div>
          <div className="text-xs font-mono-hud text-amber-300 font-semibold">{pct}%</div>
        </div>

        <div className="text-base font-bold text-slate-100">{label}</div>

        <div className="h-2 w-full bg-slate-900 border border-slate-800 overflow-hidden">
          <div
            className="h-full bg-sky-400 transition-[width] duration-75"
            style={{ width: `${pct}%` }}
          />
        </div>

        <p className="text-xs text-slate-400 leading-relaxed border-t border-slate-800 pt-3">
          <span className="text-amber-300/90 font-semibold uppercase tracking-wider text-[10px] mr-1.5">Tip</span>
          {tip}
        </p>
      </div>
    </div>
  );
}
