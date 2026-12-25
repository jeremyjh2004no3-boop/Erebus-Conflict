import { CheckCircle2, Lock, FlaskConical, X } from 'lucide-react';
import type { CampaignState, TechNodeDef } from '../data/types';
import { areTechPrereqsMet, TECH_TREE } from '../data/techTree';
import { UNITS } from '../data/units';
import { FACTIONS } from '../data/factions';
import { queueResearch, saveCampaignToStorage } from '../engine/campaign';
import { audio } from '../engine/audio';

interface TechTreePanelProps {
  campaign: CampaignState;
  onNotify: (msg: string | null) => void;
  onCampaignChange: () => void;
  onClose: () => void;
}

const TREE_W = 920;
const TREE_H = 592;
const CARD_W = 252;
const CARD_H = 120;
const CAPSTONE_W = 324;

interface NodeBox {
  x: number;
  y: number;
  w: number;
  h: number;
  cx: number;
}

function getTierY(tier: number): number {
  switch (tier) {
    case 1:
      return 30;
    case 2:
      return 176;
    case 3:
      return 322;
    default:
      return 468;
  }
}

function computeNodeLayout(nodes: TechNodeDef[]): Map<string, NodeBox> {
  const layout = new Map<string, NodeBox>();
  for (const n of nodes) {
    const y = getTierY(n.tier);
    const w = n.tier === 4 ? CAPSTONE_W : CARD_W;
    let cx = 460;
    if (n.tier < 4) {
      if (n.branch === 'hull') cx = 186;
      else if (n.branch === 'ordnance') cx = 734;
      else cx = 460;
    }
    layout.set(n.id, {
      x: cx - w / 2,
      y,
      w,
      h: CARD_H,
      cx,
    });
  }
  return layout;
}

const BRANCH_META: Record<string, { label: string; accent: string }> = {
  hull: { label: 'Hull & Keels', accent: 'text-amber-300 border-amber-500/40' },
  command: { label: 'Fleet Command', accent: 'text-sky-300 border-sky-500/40' },
  ordnance: { label: 'Ordnance & Wings', accent: 'text-rose-300 border-rose-500/40' },
};

export function TechTreePanel({ campaign, onNotify, onCampaignChange, onClose }: TechTreePanelProps) {
  const pf = campaign.playerFaction;
  const nodes = TECH_TREE[pf];
  const completed = campaign.completedResearch[pf];
  const layout = computeNodeLayout(nodes);

  const getNodeState = (id: string) => {
    if (completed.includes(id)) return 'complete' as const;
    const queued = campaign.buildQueues[pf].find((q) => q.kind === 'research' && q.targetId === id);
    if (queued) return 'researching' as const;
    if (areTechPrereqsMet(pf, id, completed)) return 'available' as const;
    return 'locked' as const;
  };

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/75 p-3">
      <div className="w-full max-w-[990px] max-h-[92vh] flex flex-col border border-slate-700 bg-[#090f19] text-slate-100 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3 border-b border-slate-800 shrink-0">
          <div>
            <h2 className="text-sm font-bold uppercase tracking-[0.16em] text-sky-300">
              {FACTIONS[pf].shortName} Doctrine &amp; Tech Tree
            </h2>
            <p className="text-[11px] text-slate-400">
              Progress top-to-bottom from Tier 1 hulls &amp; wings down to Tier 4 fleet flagships.
            </p>
          </div>
          <div className="flex items-center gap-4">
            <div className="hidden sm:flex items-center gap-3 text-[10px] font-mono-hud uppercase tracking-wider text-slate-400">
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-0.5 bg-emerald-400 inline-block" /> Researched
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-0.5 bg-sky-400 inline-block" /> Active
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-0.5 bg-slate-600 inline-block" /> Locked
              </span>
            </div>
            <div className="text-xs font-mono-hud flex items-center gap-3 border-l border-slate-800 pl-3">
              <span className="text-amber-300">{Math.floor(campaign.credits[pf])} cr</span>
              <span className="text-cyan-300">{Math.floor(campaign.alloys?.[pf] ?? 0)} al</span>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close tech tree"
              className="hud-btn p-1.5 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Top-to-Bottom Branching Tree Canvas */}
        <div className="flex-1 overflow-auto hud-scroll p-3 bg-[#060b14]">
          <div
            className="relative mx-auto"
            style={{ width: TREE_W, height: TREE_H }}
          >
            {/* Subtle tier band dividers */}
            {[1, 2, 3, 4].map((tier) => {
              const y = getTierY(tier);
              const tNodes = nodes.filter((n) => n.tier === tier);
              const tDone = tNodes.filter((n) => completed.includes(n.id)).length;
              return (
                <div
                  key={`band_${tier}`}
                  className="absolute left-0 right-0 border-t border-slate-800/60 pointer-events-none flex items-start"
                  style={{ top: y - 10, height: CARD_H + 22 }}
                >
                  <div className="text-[10px] font-mono-hud uppercase tracking-[0.2em] text-slate-500 pl-1 pt-2 w-14">
                    <div>T{tier}</div>
                    <div className="text-[9px] text-slate-600">{tDone}/{tNodes.length}</div>
                  </div>
                </div>
              );
            })}

            {/* Column Branch Headers */}
            {([
              ['hull', 186],
              ['command', 460],
              ['ordnance', 734],
            ] as const).map(([key, cx]) => (
              <div
                key={key}
                className={`absolute top-1.5 text-[10px] font-mono-hud uppercase tracking-[0.22em] pb-1 border-b text-center pointer-events-none ${BRANCH_META[key].accent}`}
                style={{ left: cx - 105, width: 210 }}
              >
                {BRANCH_META[key].label}
              </div>
            ))}

            {/* SVG Orthogonal Branch Connectors (top → bottom) */}
            <svg
              width={TREE_W}
              height={TREE_H}
              className="absolute inset-0 pointer-events-none"
              aria-hidden="true"
            >
              {nodes.flatMap((node) => {
                const targetBox = layout.get(node.id);
                if (!targetBox) return [];
                const targetState = getNodeState(node.id);
                return node.prereqs.map((pid, idx) => {
                  const srcBox = layout.get(pid);
                  if (!srcBox) return null;
                  const srcDone = completed.includes(pid);
                  const x1 = srcBox.cx;
                  const y1 = srcBox.y + srcBox.h;
                  // Slight horizontal fan when multiple prerequisites converge onto one card
                  const spread =
                    node.prereqs.length > 1
                      ? (idx - (node.prereqs.length - 1) / 2) * 38
                      : 0;
                  const x2 = targetBox.cx + spread;
                  const y2 = targetBox.y;
                  const midY = y1 + (y2 - y1) * 0.5;
                  const pathD =
                    Math.abs(x1 - x2) < 2
                      ? `M ${x1} ${y1} L ${x2} ${y2}`
                      : `M ${x1} ${y1} L ${x1} ${midY} L ${x2} ${midY} L ${x2} ${y2}`;

                  const stroke = srcDone
                    ? targetState === 'complete'
                      ? '#34d399'
                      : targetState === 'researching'
                      ? '#38bdf8'
                      : '#10b981'
                    : '#334155';
                  const opacity = srcDone ? 0.92 : 0.65;

                  return (
                    <g key={`${pid}-->${node.id}`}>
                      {srcDone && (
                        <path
                          d={pathD}
                          fill="none"
                          stroke={stroke}
                          strokeWidth={5}
                          strokeOpacity={0.18}
                          strokeLinecap="square"
                          strokeLinejoin="miter"
                        />
                      )}
                      <path
                        d={pathD}
                        fill="none"
                        stroke={stroke}
                        strokeWidth={srcDone ? 2.2 : 1.5}
                        strokeOpacity={opacity}
                        strokeDasharray={targetState === 'researching' && srcDone ? '6 4' : undefined}
                      />
                      <circle cx={x1} cy={y1 + 2} r={2.8} fill={stroke} />
                      <polygon
                        points={`${x2 - 4},${y2 - 7} ${x2 + 4},${y2 - 7} ${x2},${y2 - 1}`}
                        fill={stroke}
                      />
                    </g>
                  );
                });
              })}
            </svg>

            {/* Positioned Tech Cards */}
            {nodes.map((node) => {
              const box = layout.get(node.id);
              if (!box) return null;
              const st = getNodeState(node.id);
              const queueItem = campaign.buildQueues[pf].find(
                (q) => q.kind === 'research' && q.targetId === node.id
              );
              const canAfford =
                campaign.credits[pf] >= node.creditCost &&
                (campaign.alloys?.[pf] ?? 0) >= node.alloyCost;
              const pct = queueItem
                ? Math.max(0, Math.min(100, (1 - queueItem.remainingTime / queueItem.totalTime) * 100))
                : 0;
              const isCapstone = node.tier === 4;

              return (
                <div
                  key={node.id}
                  data-testid={`tech-node-${node.id}`}
                  style={{
                    left: box.x,
                    top: box.y,
                    width: box.w,
                    height: box.h,
                  }}
                  className={`absolute border px-2.5 py-2 flex flex-col justify-between overflow-hidden transition-colors ${
                    st === 'complete'
                      ? 'border-emerald-400/80 bg-[#0b1f1a]'
                      : st === 'researching'
                      ? 'border-sky-400 bg-[#091c2b]'
                      : st === 'available'
                      ? isCapstone
                        ? 'border-amber-400/70 bg-[#171610]'
                        : 'border-slate-600 bg-[#0f1726]'
                      : 'border-slate-800 bg-[#0a0f18] opacity-70'
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-1.5">
                      <div className="min-w-0">
                        <div className="text-[9px] font-mono-hud uppercase tracking-[0.16em] text-slate-500 leading-none">
                          {isCapstone ? 'Tier 4 · Capstone' : `Tier ${node.tier} · ${node.branch}`}
                        </div>
                        <div className="text-[11.5px] font-bold text-slate-100 leading-tight truncate mt-0.5">
                          {node.name}
                        </div>
                      </div>
                      {st === 'complete' && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />}
                      {st === 'researching' && <FlaskConical className="w-3.5 h-3.5 text-sky-400 shrink-0" />}
                      {st === 'locked' && <Lock className="w-3.5 h-3.5 text-slate-500 shrink-0" />}
                    </div>

                    <p className="text-[9.5px] text-slate-400 leading-tight mt-1 line-clamp-2">
                      {node.description}
                    </p>
                  </div>

                  <div className="space-y-1">
                    {node.unlocksUnits.length > 0 && (
                      <div className="text-[9.5px] text-sky-200/90 truncate border-t border-slate-800/80 pt-1">
                        <span className="text-slate-500 uppercase tracking-wider mr-1">Unlocks:</span>
                        {node.unlocksUnits.map((uid) => UNITS[uid]?.name ?? uid).join(', ')}
                      </div>
                    )}

                    {st === 'researching' && queueItem && (
                      <div className="space-y-0.5">
                        <div className="flex justify-between text-[9.5px] font-mono-hud text-sky-300">
                          <span>Researching...</span>
                          <span>{Math.ceil(queueItem.remainingTime)}s</span>
                        </div>
                        <div className="h-1.5 bg-slate-800">
                          <div className="h-full bg-sky-400" style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                    )}

                    {st === 'complete' && (
                      <div className="text-[10px] font-mono-hud uppercase tracking-wider text-emerald-400">
                        Completed
                      </div>
                    )}

                    {(st === 'available' || st === 'locked') && (
                      <div className="flex items-center justify-between gap-2">
                        <div className="text-[10px] font-mono-hud leading-tight flex items-center gap-2">
                          <span className={campaign.credits[pf] >= node.creditCost ? 'text-amber-300' : 'text-red-400'}>
                            {node.creditCost}cr
                          </span>
                          <span className={(campaign.alloys?.[pf] ?? 0) >= node.alloyCost ? 'text-cyan-300' : 'text-red-400'}>
                            {node.alloyCost}al
                          </span>
                          <span className="text-slate-500">{node.researchTime}s</span>
                        </div>
                        <button
                          type="button"
                          disabled={st !== 'available' || !canAfford}
                          onClick={() => {
                            const err = queueResearch(campaign, pf, node.id);
                            if (err) onNotify(err);
                            else {
                              audio.playOrderConfirm();
                              saveCampaignToStorage(campaign);
                              onNotify(`Started research: ${node.name}`);
                              onCampaignChange();
                            }
                          }}
                          className="hud-btn px-2 py-0.5 text-[10px] uppercase tracking-wider cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                        >
                          Research
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
