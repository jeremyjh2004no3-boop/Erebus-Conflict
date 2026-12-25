import { X, AlertTriangle } from 'lucide-react';
import type { CampaignState } from '../data/types';
import { ECONOMY_CONFIG, getTimeToAfford, getUnitBuildTime, getUnitEffectiveCost, getUnitFleetSupply, getUnitUpkeep, isCapitalShip, isEscalatingUnit } from '../data/economyConfig';
import { getFactionUnits } from '../data/units';
import {
  calculateFactionFleetCap,
  calculateFactionFleetSupply,
  calculateFactionIncomeBreakdown,
  countOwnedAndQueuedUnit,
} from '../engine/rules';
import { getProductionMultiplier } from '../engine/campaign';
import { isUnitUnlocked } from '../data/techTree';

interface EconomyDebugPanelProps {
  campaign: CampaignState;
  onClose: () => void;
}

export function EconomyDebugPanel({ campaign, onClose }: EconomyDebugPanelProps) {
  const pf = campaign.playerFaction;
  const bd = calculateFactionIncomeBreakdown(campaign, pf);
  const fleetCap = calculateFactionFleetCap(campaign, pf);
  const fleetUsed = calculateFactionFleetSupply(campaign, pf);
  const prodMult = getProductionMultiplier(campaign, pf);
  const credits = campaign.credits[pf];
  const alloys = campaign.alloys?.[pf] ?? 0;
  const queuedCredits = campaign.buildQueues[pf].reduce((sum, q) => sum + q.cost, 0);
  const queuedAlloys = campaign.buildQueues[pf].reduce((sum, q) => sum + (q.alloyCost ?? 0), 0);
  const units = getFactionUnits(pf, false).filter((u) => !u.isStarfighter);
  const completedTechs = campaign.completedResearch[pf];

  const formatTime = (sec: number): string => {
    if (!Number.isFinite(sec)) return '∞';
    if (sec <= 0) return 'Now';
    if (sec < 60) return `${Math.ceil(sec)}s`;
    const m = Math.floor(sec / 60);
    const s = Math.ceil(sec % 60);
    return `${m}m ${s.toString().padStart(2, '0')}s`;
  };

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 p-4">
      <div className="w-full max-w-4xl max-h-[86vh] flex flex-col border border-slate-700 bg-[#090f19] text-slate-100 shadow-2xl">
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800">
          <div>
            <h2 className="text-sm font-bold uppercase tracking-[0.16em] text-amber-300">
              Economy Debug Ledger
            </h2>
            <p className="text-[11px] text-slate-400">
              All rates sourced from single economy configuration · Credits halved ({ECONOMY_CONFIG.creditIncomeMultiplier}×)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close economy debug panel"
            className="hud-btn p-1.5 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto hud-scroll space-y-4">
          {campaign.constructionPaused?.[pf] && (
            <div className="flex items-center gap-2 border border-red-500/60 bg-red-950/40 px-3 py-2 text-xs text-red-200">
              <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
              <span>
                Construction paused: Treasury hit 0 Credits under fleet upkeep load. Capture Mining moons or lose excess ships to recover.
              </span>
            </div>
          )}

          {/* Top Summary Grid */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs font-mono-hud">
            <div className="border border-slate-800 bg-slate-900/60 p-3">
              <div className="text-[10px] uppercase tracking-wider text-slate-400">Credits Treasury</div>
              <div className="text-lg font-bold text-amber-300 mt-0.5">{Math.floor(credits)}</div>
              <div className="text-[11px] text-slate-400 mt-1">
                Gross <span className="text-emerald-400">+{bd.grossCredits.toFixed(1)}/s</span> · Upkeep <span className="text-red-400">-{bd.upkeep.toFixed(1)}/s</span>
              </div>
              <div className={`text-[11px] font-semibold mt-0.5 ${bd.netCredits >= 0 ? 'text-emerald-300' : 'text-red-400'}`}>
                Net {bd.netCredits >= 0 ? '+' : ''}{bd.netCredits.toFixed(1)}/s
              </div>
            </div>

            <div className="border border-slate-800 bg-slate-900/60 p-3">
              <div className="text-[10px] uppercase tracking-wider text-slate-400">Alloys Stockpile</div>
              <div className="text-lg font-bold text-cyan-300 mt-0.5">{Math.floor(alloys)}</div>
              <div className="text-[11px] text-slate-400 mt-1">
                Income <span className="text-cyan-400">+{bd.alloys.toFixed(1)}/s</span>
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                Moons +{bd.moonAlloys.toFixed(1)}/s
              </div>
            </div>

            <div className="border border-slate-800 bg-slate-900/60 p-3">
              <div className="text-[10px] uppercase tracking-wider text-slate-400">Fleet Supply Cap</div>
              <div className="text-lg font-bold text-slate-100 mt-0.5">{fleetUsed} / {fleetCap}</div>
              <div className="text-[11px] text-slate-400 mt-1">
                Base {ECONOMY_CONFIG.baseFleetCap} + {ECONOMY_CONFIG.fleetCapPerSector}/sector
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                Moon Credits +{bd.moonCredits.toFixed(1)}/s
              </div>
            </div>

            <div className="border border-slate-800 bg-slate-900/60 p-3">
              <div className="text-[10px] uppercase tracking-wider text-slate-400">Active Spending &amp; Bonuses</div>
              <div className="text-sm font-bold text-slate-100 mt-0.5">
                {queuedCredits} cr / {queuedAlloys} al
              </div>
              <div className="text-[11px] text-slate-400 mt-1">
                Shipwright +{Math.round(bd.prodSpeedBonus * 100)}% speed
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                Refinery +{Math.round(bd.repairBonus * 100)}% · Sensor +{Math.round(bd.sensorBonus * 100)}%
              </div>
            </div>
          </div>

          {/* Unit Affordability Table */}
          <div>
            <div className="text-[11px] uppercase tracking-wider text-slate-300 font-semibold mb-2">
              Ship Costs, Upkeep &amp; Time-to-Afford
            </div>
            <div className="border border-slate-800 overflow-x-auto">
              <table className="w-full text-left text-[11px] font-mono-hud border-collapse">
                <thead className="bg-slate-900 text-slate-400 uppercase text-[10px]">
                  <tr>
                    <th className="py-2 px-2.5 border-b border-slate-800">Unit</th>
                    <th className="py-2 px-2 border-b border-slate-800">Class</th>
                    <th className="py-2 px-2 border-b border-slate-800 text-right">Credits</th>
                    <th className="py-2 px-2 border-b border-slate-800 text-right">Alloys</th>
                    <th className="py-2 px-2 border-b border-slate-800 text-right">Upkeep/s</th>
                    <th className="py-2 px-2 border-b border-slate-800 text-right">Supply</th>
                    <th className="py-2 px-2 border-b border-slate-800 text-right">Build</th>
                    <th className="py-2 px-2 border-b border-slate-800 text-right">Wait (Cr / Al)</th>
                    <th className="py-2 px-2.5 border-b border-slate-800 text-center">Tech</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {units.map((u) => {
                    const owned = countOwnedAndQueuedUnit(campaign, pf, u.id);
                    const cost = getUnitEffectiveCost(u, owned);
                    const supply = getUnitFleetSupply(u);
                    const upkeep = getUnitUpkeep(u);
                    const buildTime = getUnitBuildTime(u, prodMult);
                    const waitTotal = getTimeToAfford(credits, alloys, bd.netCredits, bd.alloys, cost.credits, cost.alloys);
                    const crNeed = Math.max(0, cost.credits - credits);
                    const alNeed = Math.max(0, cost.alloys - alloys);
                    const crSec = crNeed <= 0 ? 0 : bd.netCredits > 0.01 ? crNeed / bd.netCredits : Infinity;
                    const alSec = alNeed <= 0 ? 0 : bd.alloys > 0.01 ? alNeed / bd.alloys : Infinity;
                    const waitVal = waitTotal === null ? Infinity : waitTotal;
                    const unlocked = isUnitUnlocked(pf, u.id, completedTechs);
                    const cap = isCapitalShip(u);
                    const esc = isEscalatingUnit(u.id);
                    return (
                      <tr key={u.id} className={unlocked ? 'hover:bg-slate-800/40' : 'opacity-60 hover:bg-slate-800/20'}>
                        <td className="py-1.5 px-2.5 font-sans font-medium text-slate-100">
                          {u.name}
                          {cap && <span className="ml-1.5 text-[9px] uppercase text-amber-400">Cap</span>}
                          {esc && owned > 0 && (
                            <span className="ml-1.5 text-[9px] text-orange-300">+{owned * 25}%</span>
                          )}
                        </td>
                        <td className="py-1.5 px-2 capitalize text-slate-400">{u.shipClass}</td>
                        <td className="py-1.5 px-2 text-right text-amber-300">{cost.credits}</td>
                        <td className="py-1.5 px-2 text-right text-cyan-300">{cost.alloys}</td>
                        <td className="py-1.5 px-2 text-right text-red-300">-{upkeep.toFixed(2)}</td>
                        <td className="py-1.5 px-2 text-right text-slate-200">{supply}</td>
                        <td className="py-1.5 px-2 text-right text-slate-300">{Math.round(buildTime)}s</td>
                        <td className={`py-1.5 px-2 text-right font-semibold ${waitVal === 0 ? 'text-emerald-400' : !Number.isFinite(waitVal) ? 'text-red-400' : 'text-slate-200'}`}>
                          {formatTime(waitVal)}
                          {waitVal > 0 && (
                            <span className="text-[9px] text-slate-500 ml-1">
                              ({formatTime(crSec)}/{formatTime(alSec)})
                            </span>
                          )}
                        </td>
                        <td className="py-1.5 px-2.5 text-center">
                          <span className={unlocked ? 'text-emerald-400' : 'text-slate-500'}>
                            {unlocked ? 'Open' : 'Locked'}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
