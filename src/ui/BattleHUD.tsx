import { useEffect, useRef } from 'react';
import {
  Activity,
  Camera,
  Crosshair,
  HelpCircle,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Shield,
  ShieldAlert,
  Sliders,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import type { FactionId, FormationType, OrderType } from '../data/types';
import { BATTLE_CONFIG } from '../data/battleConfig';
import type { GraphicsQuality } from '../render3d/threeCore';
import { UNITS } from '../data/units';
import { WEAPONS } from '../data/weapons';
import { renderShipPreview } from '../render/shipSprites';
import { DebugPanel } from './DebugPanel';
import { audio } from '../engine/audio';

export interface SelectedUnitSnapshot {
  id: number;
  unitId: string;
  faction: FactionId;
  shield: number;
  maxShield: number;
  armor: number;
  maxArmor: number;
  hull: number;
  maxHull: number;
  subsystemEngine: number;
  subsystemWeapon: number;
  order: OrderType;
  cloaked: boolean;
  marked: boolean;
  slowed: boolean;
  boarded: boolean;
  commandBuffed: boolean;
  fightersRecalled: boolean;
  hasHangars: boolean;
  activeFighters: number;
  maxFighters: number;
  dockedFighters: number;
  ammo: number;
  maxAmmo: number;
}

export interface BattleHUDSnapshot {
  sectorName: string;
  credits: number;
  playerShipCount: number;
  enemyShipCount: number;
  playerFighterCount: number;
  enemyFighterCount: number;
  selectedCount: number;
  primarySelected: SelectedUnitSnapshot | null;
  paused: boolean;
  speed: number;
  revealAll: boolean;
  activeOrderMode: OrderType | null;
  assignedGroups: number[];
  elapsed: number;
  activeFormation: FormationType;
  crossingTActive: boolean;
  canAutoResolve?: boolean;
  autoResolveFavored?: FactionId | null;
  autoResolveRatio?: number;
}

interface BattleHUDProps {
  snap: BattleHUDSnapshot;
  playerFaction: FactionId;
  muted: boolean;
  showDebug: boolean;
  isCampaign: boolean;
  isTopDown: boolean;
  quality: GraphicsQuality;
  minimapRef: React.RefObject<HTMLCanvasElement | null>;
  onMinimapInteract: (normX: number, normY: number, isRightClick: boolean) => void;
  onSetOrderMode: (mode: OrderType) => void;
  onQuickOrder: (order: OrderType) => void;
  onSetFormation: (formation: FormationType) => void;
  onToggleFighters: () => void;
  onTogglePause: () => void;
  onSetSpeed: (s: number) => void;
  onToggleTopDown: () => void;
  onFocusSelected: () => void;
  onSetQuality: (q: GraphicsQuality) => void;
  onToggleMute: () => void;
  onToggleDebug: () => void;
  showTelemetry?: boolean;
  onToggleTelemetry?: () => void;
  onAutoResolve?: () => void;
  onOpenTutorial: () => void;
  onOpenGraphics: () => void;
  onRecallGroup: (num: number) => void;
  onSpawnUnit: (unitId: string, faction: FactionId) => void;
  onToggleReveal: () => void;
  onRechargeShields: () => void;
  onExitBattle: () => void;
}

function UnitInfoPortrait({ unitId }: { unitId: string }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const c = ref.current;
    const def = UNITS[unitId];
    if (!c || !def) return;
    renderShipPreview(c, def, -0.35, 1.05);
  }, [unitId]);
  return <canvas ref={ref} style={{ width: '100%', height: '66px' }} className="block" />;
}

export function BattleHUD({
  snap,
  playerFaction,
  muted,
  showDebug,
  isCampaign,
  isTopDown,
  quality,
  minimapRef,
  onMinimapInteract,
  onSetOrderMode,
  onQuickOrder,
  onSetFormation,
  onToggleFighters,
  onTogglePause,
  onSetSpeed,
  onToggleTopDown,
  onFocusSelected,
  onSetQuality,
  onToggleMute,
  onToggleDebug,
  showTelemetry,
  onToggleTelemetry,
  onAutoResolve,
  onOpenTutorial,
  onOpenGraphics,
  onRecallGroup,
  onSpawnUnit,
  onToggleReveal,
  onRechargeShields,
  onExitBattle,
}: BattleHUDProps) {
  const primary = snap.primarySelected;
  const primaryDef = primary ? UNITS[primary.unitId] : null;
  const mins = Math.floor(snap.elapsed / 60);
  const secs = Math.floor(snap.elapsed % 60).toString().padStart(2, '0');

  const handleMinimapMouse = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    onMinimapInteract(nx, ny, e.button === 2);
  };

  return (
    <div className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between p-3">
      {/* TOP BAR */}
      <div className="flex items-start justify-between gap-3">
        {/* Top-left fleet & resource readout */}
        <div className="hud-panel px-4 py-2 flex items-center gap-5 pointer-events-auto">
          <div>
            <div className="text-[10px] uppercase tracking-[0.18em] text-slate-400">
              {snap.sectorName}
            </div>
            <div className="text-sm font-semibold text-slate-100 font-mono-hud">
              {mins}:{secs}
            </div>
          </div>
          <div className="h-6 w-px bg-slate-700/70" />
          <div>
            <div className="text-[10px] uppercase tracking-[0.16em] text-slate-400">Credits</div>
            <div className="text-sm font-semibold text-amber-300 font-mono-hud">
              {Math.floor(snap.credits)}
            </div>
          </div>
          <div className="h-6 w-px bg-slate-700/70" />
          <div className="flex items-center gap-4 text-xs font-mono-hud">
            <div>
              <span className="text-slate-400 mr-1.5">Allied</span>
              <span className={playerFaction === 'thanaric' ? 'text-amber-300 font-semibold' : 'text-sky-300 font-semibold'}>
                {snap.playerShipCount}
              </span>
              <span className="text-slate-500 text-[11px] ml-1">+{snap.playerFighterCount}</span>
            </div>
            <div>
              <span className="text-slate-400 mr-1.5">Hostile</span>
              <span className={playerFaction === 'thanaric' ? 'text-sky-300 font-semibold' : 'text-red-400 font-semibold'}>
                {snap.enemyShipCount}
              </span>
              <span className="text-slate-500 text-[11px] ml-1">+{snap.enemyFighterCount}</span>
            </div>
          </div>
          {snap.crossingTActive && (
            <>
              <div className="h-6 w-px bg-slate-700/70" />
              <div className="text-[11px] font-mono-hud uppercase tracking-wider text-amber-300 font-bold">
                Crossing the T
              </div>
            </>
          )}
        </div>

        {/* Top-right utility & speed controls */}
        <div className="flex flex-col items-end gap-2">
          <div className="hud-panel px-1.5 py-1 flex items-center gap-1 pointer-events-auto">
            <button
              type="button"
              tabIndex={-1}
              aria-label={snap.paused ? 'Resume battle' : 'Pause battle'}
              onClick={(e) => {
                e.currentTarget.blur();
                onTogglePause();
              }}
              className={`p-1.5 cursor-pointer border ${
                snap.paused ? 'bg-amber-500/20 border-amber-400/70 text-amber-200' : 'border-transparent text-slate-300 hover:bg-slate-800'
              }`}
              title="Pause (Space)"
            >
              {snap.paused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
            </button>
            {BATTLE_CONFIG.speeds.map((spd) => (
              <button
                key={spd}
                type="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.currentTarget.blur();
                  audio.playUiClick(580 + spd * 60);
                  onSetSpeed(spd);
                }}
                className={`px-2 py-1 text-[11px] font-mono-hud cursor-pointer border ${
                  !snap.paused && snap.speed === spd
                    ? 'bg-slate-200 text-slate-950 border-white font-semibold'
                    : 'border-transparent text-slate-400 hover:text-white hover:bg-slate-800'
                }`}
              >
                {spd}x
              </button>
            ))}
            {snap.canAutoResolve && onAutoResolve && (
              <>
                <div className="h-4 w-px bg-slate-700/70 mx-0.5" />
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={(e) => {
                    e.currentTarget.blur();
                    audio.playUiClick(720);
                    onAutoResolve();
                  }}
                  className="px-2 py-1 text-[11px] uppercase tracking-wider flex items-center gap-1 cursor-pointer border border-amber-400/70 bg-amber-950/60 text-amber-200 hover:bg-amber-900/70"
                  title={`Auto-resolve one-sided battle (${(snap.autoResolveRatio ?? 1).toFixed(2)}x power advantage)`}
                >
                  <Zap className="w-3 h-3" />
                  Auto-Resolve
                </button>
              </>
            )}
            <div className="h-4 w-px bg-slate-700/70 mx-0.5" />
            <button
              type="button"
              tabIndex={-1}
              aria-label="Toggle top-down camera"
              onClick={(e) => {
                e.currentTarget.blur();
                audio.playUiClick();
                onToggleTopDown();
              }}
              className={`px-2 py-1 text-[11px] uppercase tracking-wider flex items-center gap-1 cursor-pointer border ${
                isTopDown ? 'bg-sky-900/60 border-sky-400/70 text-sky-200' : 'border-transparent text-slate-300 hover:bg-slate-800'
              }`}
              title="Toggle Top-Down / Angled 3D Camera"
            >
              <Camera className="w-3.5 h-3.5" />
              {isTopDown ? 'Top' : '3D'}
            </button>
            <button
              type="button"
              tabIndex={-1}
              aria-label="Focus selected ships"
              onClick={(e) => {
                e.currentTarget.blur();
                audio.playUiClick();
                onFocusSelected();
              }}
              className="px-2 py-1 text-[11px] uppercase tracking-wider cursor-pointer border border-transparent text-slate-300 hover:bg-slate-800"
              title="Focus Selected (F)"
            >
              Focus
            </button>
            <button
              type="button"
              tabIndex={-1}
              data-testid="open-graphics-btn"
              aria-label="Graphics and post-processing settings"
              onClick={(e) => {
                e.currentTarget.blur();
                audio.playUiClick();
                onOpenGraphics();
              }}
              className="px-2 py-1 text-[11px] uppercase tracking-wider flex items-center gap-1 cursor-pointer border border-transparent text-slate-300 hover:bg-slate-800 hover:text-white"
              title="Graphics & Post-Processing Settings"
            >
              <Sliders className="w-3.5 h-3.5" />
              FX
            </button>
            <div className="h-4 w-px bg-slate-700/70 mx-0.5" />
            <button
              type="button"
              tabIndex={-1}
              aria-label="Toggle unit spawner"
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleDebug();
              }}
              className={`px-2 py-1 text-[11px] uppercase tracking-wider flex items-center gap-1 cursor-pointer border ${
                showDebug ? 'bg-sky-900/60 border-sky-400/70 text-sky-200' : 'border-transparent text-slate-300 hover:bg-slate-800'
              }`}
              title="Sandbox Unit Spawner"
            >
              <Plus className="w-3.5 h-3.5" />
              Spawn
            </button>
            {onToggleTelemetry && (
              <button
                type="button"
                tabIndex={-1}
                aria-label="Toggle telemetry overlay"
                onClick={(e) => {
                  e.currentTarget.blur();
                  onToggleTelemetry();
                }}
                className={`px-2 py-1 text-[11px] uppercase tracking-wider flex items-center gap-1 cursor-pointer border ${
                  showTelemetry ? 'bg-amber-900/60 border-amber-400/70 text-amber-200' : 'border-transparent text-slate-300 hover:bg-slate-800'
                }`}
                title="Debug Overlay (F3)"
              >
                <Activity className="w-3.5 h-3.5" />
                Debug
              </button>
            )}
            <button
              type="button"
              tabIndex={-1}
              aria-label="Open tutorial"
              onClick={(e) => {
                e.currentTarget.blur();
                onOpenTutorial();
              }}
              className="p-1.5 text-slate-300 hover:bg-slate-800 cursor-pointer"
              title="Help & Controls"
            >
              <HelpCircle className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              tabIndex={-1}
              aria-label={muted ? 'Unmute audio' : 'Mute audio'}
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleMute();
              }}
              className="p-1.5 text-slate-300 hover:bg-slate-800 cursor-pointer"
              title="Toggle Sound"
            >
              {muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onExitBattle();
              }}
              className="px-2.5 py-1 text-[11px] uppercase tracking-wider text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer whitespace-nowrap"
            >
              {isCampaign ? 'Retreat to Map' : 'Menu'}
            </button>
          </div>

          {showDebug && (
            <DebugPanel
              revealAll={snap.revealAll}
              onSpawnUnit={onSpawnUnit}
              onToggleReveal={onToggleReveal}
              onRechargeShields={onRechargeShields}
              onClose={onToggleDebug}
            />
          )}
        </div>
      </div>

      {/* BOTTOM DOCK */}
      <div className="flex items-end justify-between gap-2.5">
        {/* Bottom-left Minimap */}
        <div className="hud-panel p-1.5 pointer-events-auto shrink-0">
          <canvas
            ref={minimapRef}
            width={176}
            height={112}
            onMouseDown={handleMinimapMouse}
            onContextMenu={(e) => e.preventDefault()}
            className="block cursor-crosshair border border-slate-800"
            aria-label="Tactical minimap"
          />
          <div className="flex items-center justify-between mt-1 px-0.5 text-[10px] text-slate-400">
            <span>Map</span>
            <span>Groups:</span>
            <div className="flex gap-0.5">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => onRecallGroup(n)}
                  className={`w-4 h-4 text-[9px] font-mono-hud cursor-pointer border ${
                    snap.assignedGroups.includes(n)
                      ? 'bg-slate-700 border-slate-400 text-white'
                      : 'bg-slate-900 border-slate-800 text-slate-500'
                  }`}
                  title={`Group ${n} (Ctrl+${n} to assign, Shift+${n} to recall)`}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Bottom-center Orders & Formations (compact 2-row dock) */}
        <div className="hud-panel px-2 py-1.5 flex flex-col items-center gap-1 pointer-events-auto">
          <div className="flex items-center gap-1">
            <OrderBtn
              label="Move"
              hotkey="1"
              active={snap.activeOrderMode === 'move'}
              onClick={() => onSetOrderMode('move')}
            />
            <OrderBtn
              label="Attack"
              hotkey="2"
              icon={<Crosshair className="w-3 h-3" />}
              active={snap.activeOrderMode === 'attack'}
              onClick={() => onSetOrderMode('attack')}
            />
            <OrderBtn
              label="Defend"
              hotkey="3"
              icon={<Shield className="w-3 h-3" />}
              active={snap.activeOrderMode === 'defend'}
              onClick={() => onQuickOrder('defend')}
            />
            <OrderBtn
              label="Escort"
              hotkey="4"
              active={snap.activeOrderMode === 'escort'}
              onClick={() => onSetOrderMode('escort')}
            />
            <OrderBtn
              label="Retreat"
              hotkey="5"
              icon={<RotateCcw className="w-3 h-3" />}
              onClick={() => onQuickOrder('retreat')}
            />
          </div>
          <div className="flex items-center gap-1">
            {primary?.hasHangars && (
              <>
                <button
                  type="button"
                  onClick={onToggleFighters}
                  className="hud-btn px-2 py-1 text-[10px] uppercase tracking-wider cursor-pointer whitespace-nowrap"
                >
                  {primary.fightersRecalled ? 'Launch Wings' : 'Recall Wings'}{' '}
                  <span className="text-slate-400 font-mono-hud">[6]</span>
                </button>
                <div className="h-4 w-px bg-slate-700/80 mx-0.5" />
              </>
            )}
            <div className="flex items-center gap-1" role="group" aria-label="Fleet formation">
              {([
                ['line_of_battle', 'Line', '7'],
                ['wedge', 'Wedge', '8'],
                ['screen', 'Screen', '9'],
              ] as const).map(([fmt, label, key]) => (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => {
                    audio.playUiClick();
                    onSetFormation(fmt);
                  }}
                  className={`px-2 py-1 text-[10px] uppercase tracking-wider border cursor-pointer whitespace-nowrap ${
                    snap.activeFormation === fmt
                      ? 'bg-amber-900/60 border-amber-400 text-amber-100 font-semibold'
                      : 'hud-btn'
                  }`}
                  title={`Formation: ${label} [${key}]`}
                >
                  {label} <span className="text-slate-400 font-mono-hud">[{key}]</span>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Bottom-right Unit Info Panel */}
        <div className="hud-panel w-[264px] p-2.5 pointer-events-auto shrink-0">
          {primary && primaryDef ? (
            <div className="space-y-2.5">
              <div className="flex gap-2.5 items-center">
                <div className="w-[92px] shrink-0 bg-[#070c14] border border-slate-800">
                  <UnitInfoPortrait unitId={primary.unitId} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-[10px] uppercase tracking-wider text-slate-400">
                    {primaryDef.shipClass}
                    {snap.selectedCount > 1 ? ` · +${snap.selectedCount - 1} more` : ''}
                  </div>
                  <div className="text-sm font-bold text-slate-50 truncate">{primaryDef.name}</div>
                  <div className="text-[11px] text-slate-400 truncate">{primaryDef.role}</div>
                  <div className="text-[10px] uppercase tracking-wider text-sky-300/90 mt-0.5">
                    Order: {primary.order}
                  </div>
                </div>
              </div>

              {/* Shield / Armor / Hull bars */}
              <div className="space-y-1 font-mono-hud text-[11px]">
                {primary.maxShield > 0 && (
                  <StatBar
                    label="SHD"
                    value={primary.shield}
                    max={primary.maxShield}
                    barColor={playerFaction === 'thanaric' ? 'bg-amber-400' : 'bg-sky-400'}
                  />
                )}
                <StatBar label="ARM" value={primary.armor} max={primary.maxArmor} barColor="bg-yellow-500" />
                <StatBar label="HUL" value={primary.hull} max={primary.maxHull} barColor="bg-emerald-400" />
              </div>

              {/* Subsystems & Ammo */}
              {!primaryDef.isStarfighter && (
                <div className="grid grid-cols-3 gap-2 pt-1.5 border-t border-slate-800/80 text-[10px] font-mono-hud">
                  <div>
                    <span className="text-slate-500 uppercase">Eng </span>
                    <span className={primary.subsystemEngine < 50 ? 'text-red-400 font-semibold' : 'text-slate-200'}>
                      {Math.round(primary.subsystemEngine)}%
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 uppercase">Wpn </span>
                    <span className={primary.subsystemWeapon < 50 ? 'text-red-400 font-semibold' : 'text-slate-200'}>
                      {Math.round(primary.subsystemWeapon)}%
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 uppercase">Ammo </span>
                    <span className={primary.ammo < 1 ? 'text-red-400 font-semibold' : 'text-cyan-200'}>
                      {Math.floor(primary.ammo)}/{primary.maxAmmo}
                    </span>
                  </div>
                </div>
              )}
              {(primary.subsystemEngine <= 0 || primary.subsystemWeapon <= 0) && (
                <div className="flex gap-2 text-[10px] uppercase tracking-wider font-bold text-red-400">
                  {primary.subsystemEngine <= 0 && <span>Engines Disabled</span>}
                  {primary.subsystemWeapon <= 0 && <span>Weapons Disabled</span>}
                </div>
              )}

              {primary.hasHangars && (
                <div className="text-[11px] flex justify-between text-slate-300 border-t border-slate-800/80 pt-1.5 font-mono-hud">
                  <span className="text-slate-400">Squadrons</span>
                  <span>
                    {primary.activeFighters} active · {primary.dockedFighters} docked / {primary.maxFighters}
                  </span>
                </div>
              )}

              {/* Active Statuses */}
              {(primary.cloaked || primary.marked || primary.slowed || primary.boarded || primary.commandBuffed) && (
                <div className="flex flex-wrap gap-x-2 gap-y-0.5 text-[10px] uppercase tracking-wider border-t border-slate-800/80 pt-1.5">
                  {primary.cloaked && <span className="text-indigo-300">Cloaked</span>}
                  {primary.commandBuffed && <span className="text-amber-300">Command Buff</span>}
                  {primary.marked && <span className="text-red-400">Marked +25%</span>}
                  {primary.slowed && <span className="text-orange-300">Slowed</span>}
                  {primary.boarded && (
                    <span className="text-red-300 flex items-center gap-0.5">
                      <ShieldAlert className="w-3 h-3" /> Boarded
                    </span>
                  )}
                </div>
              )}

              {/* Compact Weapon & Ability Summary */}
              {primaryDef.abilities.length > 0 && (
                <div className="text-[11px] text-slate-300 border-t border-slate-800/80 pt-1.5 leading-snug">
                  <span className="text-amber-300 font-medium">{primaryDef.abilities[0].name}:</span>{' '}
                  <span className="text-slate-400">{primaryDef.abilities[0].description}</span>
                </div>
              )}
              {primaryDef.abilities.length === 0 && primaryDef.hardpoints.length > 0 && (
                <div className="text-[10px] text-slate-400 border-t border-slate-800/80 pt-1.5 truncate">
                  {Array.from(new Set(primaryDef.hardpoints.map((h) => WEAPONS[h.weaponId]?.name))).join(' · ')}
                </div>
              )}
            </div>
          ) : (
            <div className="py-5 text-center text-xs text-slate-500">
              Select a warship or drag a fleet to view telemetry and issue orders.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function OrderBtn({
  label,
  hotkey,
  icon,
  active,
  onClick,
}: {
  label: string;
  hotkey?: string;
  icon?: React.ReactNode;
  active?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={() => {
        audio.playUiClick();
        onClick();
      }}
      className={`px-2 py-1 text-[11px] uppercase tracking-wider flex items-center gap-1 border cursor-pointer whitespace-nowrap transition-colors ${
        active
          ? 'bg-sky-900/70 border-sky-400 text-sky-100 font-semibold'
          : 'hud-btn'
      }`}
    >
      {icon}
      <span>{label}</span>
      {hotkey && <span className="text-[10px] text-slate-400 font-mono-hud">[{hotkey}]</span>}
    </button>
  );
}

function StatBar({
  label,
  value,
  max,
  barColor,
}: {
  label: string;
  value: number;
  max: number;
  barColor: string;
}) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return (
    <div className="flex items-center gap-2">
      <span className="w-7 text-[10px] text-slate-400">{label}</span>
      <div className="flex-1 h-1.5 bg-slate-900 border border-slate-800 overflow-hidden">
        <div className={`h-full ${barColor}`} style={{ width: `${pct}%` }} />
      </div>
      <span className="w-10 text-right text-[10px] text-slate-300">{Math.round(value)}</span>
    </div>
  );
}
