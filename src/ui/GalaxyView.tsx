import { useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Check,
  FlaskConical,
  HelpCircle,
  Moon,
  Navigation,
  Pause,
  Play,
  RotateCcw,
  Shield,
  Sliders,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { CampaignState, FleetComposition } from '../data/types';
import { FACTIONS } from '../data/factions';
import { getSectorDistance, GALAXY_SECTORS, SECTOR_BY_ID } from '../data/galaxy';
import { STRUCTURE_LIST, STRUCTURES } from '../data/structures';
import { getFactionUnits, UNITS } from '../data/units';
import { getMoonsForSector, MOON_TYPE_META } from '../data/moons';
import { getUnlockTechForUnit, isUnitUnlocked } from '../data/techTree';
import {
  computeTravelDurationFromDistance,
  ECONOMY_CONFIG,
  getUnitBuildTime,
  getUnitEffectiveCost,
  getUnitFleetSupply,
  isCapitalShip,
  isEscalatingUnit,
} from '../data/economyConfig';
import {
  assignFleetPatrolMoon,
  captureMoonOrder,
  getFacilityCapitalSlotCount,
  getProductionMultiplier,
  moveFleetToSector,
  queueMoonUpgrade,
  queueStructureBuild,
  queueUnitBuild,
  raidMoon,
  recallMovingFleet,
  saveCampaignToStorage,
} from '../engine/campaign';
import {
  calculateFactionFleetCap,
  calculateFactionFleetSupply,
  calculateFactionIncomeBreakdown,
  canMoveFleetAlongLane,
  computeFleetSiegeSpeedMult,
  countOwnedAndQueuedUnit,
  getMoonBonusSummary,
} from '../engine/rules';
import { audio } from '../engine/audio';
import { GalaxyMap3D, type GalaxyProjectedLabel, type ZoomTier } from '../render3d/GalaxyMap3D';
import { EconomyDebugPanel } from './EconomyDebugPanel';
import { TechTreePanel } from './TechTreePanel';
import { SystemMinimap } from './SystemMinimap';

interface GalaxyViewProps {
  campaign: CampaignState;
  paused: boolean;
  muted: boolean;
  onTogglePause: () => void;
  onSetSpeed: (speed: 1 | 2 | 4) => void;
  onToggleMute: () => void;
  showTelemetry?: boolean;
  onToggleTelemetry?: () => void;
  onOpenTutorial: () => void;
  onOpenGraphics: () => void;
  onOpenGallery: () => void;
  onReturnTitle: () => void;
  onCampaignChange: () => void;
}

export function GalaxyView({
  campaign,
  paused,
  muted,
  onTogglePause,
  onSetSpeed,
  onToggleMute,
  showTelemetry,
  onToggleTelemetry,
  onOpenTutorial,
  onOpenGraphics,
  onOpenGallery,
  onReturnTitle,
  onCampaignChange,
}: GalaxyViewProps) {
  const [buildTab, setBuildTab] = useState<'ships' | 'structures' | 'moons'>('ships');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [mapError, setMapError] = useState<string | null>(null);
  const [mountAttempt, setMountAttempt] = useState(0);
  const [zoomTier, setZoomTier] = useState<ZoomTier>('system');
  const [showEconomy, setShowEconomy] = useState(false);
  const [showTechTree, setShowTechTree] = useState(false);

  // Decoupled fleet targeting state
  const [targetingFleetId, setTargetingFleetId] = useState<string | null>(null);
  const [previewDestId, setPreviewDestId] = useState<string | null>(null);
  const [splitShipIds, setSplitShipIds] = useState<Record<string, boolean>>({});
  const [showSplitList, setShowSplitList] = useState(false);

  const mapMountRef = useRef<HTMLDivElement | null>(null);
  const map3dRef = useRef<GalaxyMap3D | null>(null);
  const labelElsRef = useRef<Record<string, HTMLDivElement | null>>({});

  const targetingFleetIdRef = useRef<string | null>(null);
  targetingFleetIdRef.current = targetingFleetId;

  const handleSectorClickRef = useRef<(sectorId: string) => void>(() => {});
  const handleSectorDblClickRef = useRef<(sectorId: string) => void>(() => {});
  const handleSectorRightClickRef = useRef<(sectorId: string) => void>(() => {});
  const handleMoonClickRef = useRef<(moonId: string, parentSectorId: string) => void>(() => {});
  const handleFleetClickRef = useRef<(fleetId: string) => void>(() => {});

  const pf = campaign.playerFaction;
  const incomeBd = calculateFactionIncomeBreakdown(campaign, pf);
  const fleetCap = calculateFactionFleetCap(campaign, pf);
  const fleetUsed = calculateFactionFleetSupply(campaign, pf);
  const prodMult = getProductionMultiplier(campaign, pf);
  const completedTechs = campaign.completedResearch[pf];
  const alloys = campaign.alloys?.[pf] ?? 0;
  const campaignSpeed = campaign.speed ?? 1;

  const fallbackSectorId = pf === 'thanaric' ? 'thanaric_prime' : 'vantex_prime';
  const selectedSecDef =
    (campaign.selectedSectorId ? SECTOR_BY_ID[campaign.selectedSectorId] : null) ??
    SECTOR_BY_ID[fallbackSectorId];
  const selectedSec = campaign.sectors[selectedSecDef.id];
  const sectorMoons = getMoonsForSector(selectedSecDef.id);
  const fleetsInSector = campaign.fleets.filter(
    (f) => f.sectorId === selectedSecDef.id && !f.movingToSectorId && f.ships.length > 0
  );
  const playerFleetsHere = fleetsInSector.filter((f) => f.faction === pf);
  const enemyFleetsHere = fleetsInSector.filter((f) => f.faction !== pf);
  const incomingFleetsHere = campaign.fleets.filter(
    (f) => f.movingToSectorId === selectedSecDef.id && f.ships.length > 0
  );

  // Only show a fleet as selected if explicitly selected in campaign state
  const selectedFleet =
    campaign.fleets.find((f) => f.id === campaign.selectedFleetId && f.faction === pf && f.ships.length > 0) ??
    null;

  const canBuildShipsHere =
    selectedSec.owner === pf && (selectedSec.hasBase || selectedSec.structures.includes('orbital_shipyard'));
  const capSlots = canBuildShipsHere
    ? getFacilityCapitalSlotCount(campaign, pf, selectedSecDef.id)
    : { max: 0, used: 0 };
  const buildableUnits = getFactionUnits(pf, false).filter((u) => !u.isStarfighter);

  const notify = (msg: string | null) => {
    setFeedback(msg);
    if (msg) setTimeout(() => setFeedback(null), 3000);
  };

  const resetSplitSelection = (fleetShips: FleetComposition[]) => {
    const next: Record<string, boolean> = {};
    for (const s of fleetShips) next[s.id] = true;
    setSplitShipIds(next);
  };

  const selectFleet = (fleetId: string | null) => {
    campaign.selectedFleetId = fleetId;
    setTargetingFleetId(null);
    setPreviewDestId(null);
    setShowSplitList(false);
    if (fleetId) {
      const flt = campaign.fleets.find((f) => f.id === fleetId);
      if (flt) {
        resetSplitSelection(flt.ships);
        campaign.selectedSectorId = flt.sectorId;
      }
    }
    onCampaignChange();
  };

  const dispatchFleetDirect = (fleetId: string, destSectorId: string, onlyCheckedSplit = false) => {
    const flt = campaign.fleets.find((f) => f.id === fleetId && f.faction === pf);
    if (!flt) return;
    if (flt.movingToSectorId) {
      notify('Fleet is already in transit. Recall it first to redirect.');
      return;
    }
    const laneCheck = canMoveFleetAlongLane(campaign, pf, flt.sectorId, destSectorId);
    if (!laneCheck.allowed) {
      notify(`Blocked: ${laneCheck.reason ?? 'Cannot enter that sector.'}`);
      return;
    }
    const chosenIds = onlyCheckedSplit
      ? flt.ships.filter((s) => splitShipIds[s.id] !== false).map((s) => s.id)
      : flt.ships.map((s) => s.id);
    if (chosenIds.length === 0) {
      notify('Select at least one ship to dispatch.');
      return;
    }
    const err = moveFleetToSector(campaign, flt.id, destSectorId, chosenIds);
    if (err) {
      notify(err);
      return;
    }
    audio.playOrderConfirm();
    saveCampaignToStorage(campaign);
    const destName = SECTOR_BY_ID[destSectorId]?.name ?? destSectorId;
    notify(
      chosenIds.length < flt.ships.length
        ? `Sent ${chosenIds.length} ships to ${destName}`
        : `Fleet en route to ${destName}`
    );
    setTargetingFleetId(null);
    setPreviewDestId(null);
    setShowSplitList(false);
    onCampaignChange();
  };

  const handleSectorClick = (sectorId: string) => {
    audio.playUiClick();

    // If explicitly in Move Fleet targeting mode, clicking a connected sector sets the preview route (does NOT dispatch yet!)
    const activeTargetFleetId = targetingFleetIdRef.current;
    if (activeTargetFleetId) {
      const flt = campaign.fleets.find((f) => f.id === activeTargetFleetId && f.faction === pf);
      if (
        flt &&
        !flt.movingToSectorId &&
        flt.sectorId !== sectorId &&
        SECTOR_BY_ID[flt.sectorId]?.neighbors.includes(sectorId)
      ) {
        setPreviewDestId(sectorId);
        campaign.selectedSectorId = sectorId;
        onCampaignChange();
        return;
      }
      if (flt && flt.sectorId !== sectorId) {
        notify('Select a connected (highlighted) destination sector.');
        return;
      }
    }

    // Standard click: select sector, and auto-select an idle friendly fleet stationed there if none selected
    campaign.selectedSectorId = sectorId;
    campaign.selectedMoonId = null;
    if (!campaign.selectedFleetId) {
      const localFleet = campaign.fleets.find(
        (f) => f.faction === pf && f.sectorId === sectorId && !f.movingToSectorId && f.ships.length > 0
      );
      if (localFleet) {
        campaign.selectedFleetId = localFleet.id;
        resetSplitSelection(localFleet.ships);
      }
    }
    onCampaignChange();
  };

  const handleSectorRightClick = (sectorId: string) => {
    const activeFleet =
      campaign.fleets.find((f) => f.id === campaign.selectedFleetId && f.faction === pf && f.ships.length > 0) ??
      null;
    if (!activeFleet) {
      notify('Select one of your fleets first, then right-click a neighbor planet to move.');
      return;
    }
    if (activeFleet.sectorId === sectorId) return;
    if (!SECTOR_BY_ID[activeFleet.sectorId]?.neighbors.includes(sectorId)) {
      notify('Move one hyperlane at a time — right-click a connected planet.');
      return;
    }
    dispatchFleetDirect(activeFleet.id, sectorId, true);
  };

  const handleSectorDoubleClick = (sectorId: string) => {
    audio.playUiClick();
    campaign.selectedSectorId = sectorId;
    map3dRef.current?.focusSector(sectorId, 'closeup');
    onCampaignChange();
  };

  const handleMoonClick = (moonId: string, parentSectorId: string) => {
    audio.playUiClick();
    campaign.selectedSectorId = parentSectorId;
    campaign.selectedMoonId = moonId;
    setBuildTab('moons');
    onCampaignChange();
  };

  const handleFleetClick = (fleetId: string) => {
    const flt = campaign.fleets.find((f) => f.id === fleetId);
    if (!flt || flt.faction !== pf) {
      if (flt) {
        campaign.selectedSectorId = flt.sectorId;
        onCampaignChange();
      }
      return;
    }
    audio.playUiClick();
    selectFleet(fleetId);
  };

  handleSectorClickRef.current = handleSectorClick;
  handleSectorDblClickRef.current = handleSectorDoubleClick;
  handleSectorRightClickRef.current = handleSectorRightClick;
  handleMoonClickRef.current = handleMoonClick;
  handleFleetClickRef.current = handleFleetClick;

  // Escape exits Move Fleet targeting mode
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showEconomy) {
          setShowEconomy(false);
        } else if (showTechTree) {
          setShowTechTree(false);
        } else if (targetingFleetIdRef.current) {
          setTargetingFleetId(null);
          setPreviewDestId(null);
          notify('Move order cancelled.');
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showEconomy, showTechTree]);

  // Mount Three.js 3D Galaxy Map once per view lifetime
  useEffect(() => {
    const el = mapMountRef.current;
    if (!el) return;

    const applyLabels = (labels: GalaxyProjectedLabel[]) => {
      for (const l of labels) {
        const node = labelElsRef.current[l.id];
        if (!node) continue;
        if (!l.visible) {
          node.style.opacity = '0';
          node.style.pointerEvents = 'none';
          continue;
        }
        node.style.opacity = '1';
        node.style.pointerEvents = 'auto';
        node.style.transform = `translate3d(${l.x}px, ${l.y}px, 0) translate(-50%, 0)`;

        const titleEl = node.querySelector('[data-lbl-name]') as HTMLElement | null;
        if (titleEl) {
          titleEl.textContent = l.name;
          titleEl.style.color = l.blockedReason
            ? '#f87171'
            : l.isMoveTarget
            ? '#6ee7b7'
            : l.isSelected
            ? '#ffffff'
            : l.explored
            ? '#e2e8f0'
            : '#64748b';
        }
        const metaEl = node.querySelector('[data-lbl-meta]') as HTMLElement | null;
        if (metaEl) {
          const moonTag = l.moonCount > 0 ? ` · ${l.ownedMoons}/${l.moonCount}m` : '';
          const etaTag = l.etaSeconds !== null ? ` · ETA ${Math.ceil(l.etaSeconds)}s` : '';
          if (l.blockedReason) {
            metaEl.textContent = `Blocked: ${l.blockedReason}`;
            metaEl.style.color = '#fca5a5';
          } else if (l.isBesieged) {
            const sEta = l.siegeEtaSec !== null ? `${Math.floor(l.siegeEtaSec / 60)}:${Math.floor(l.siegeEtaSec % 60).toString().padStart(2, '0')}` : '—';
            metaEl.textContent = `SIEGE ${Math.round(l.siegeProgress)}% (${sEta})`;
            metaEl.style.color = '#fdba74';
          } else {
            metaEl.style.color = '';
            metaEl.textContent = l.explored
              ? `+${l.income}/s${moonTag}${etaTag}`
              : l.incomingEnemy
              ? 'Incoming!'
              : '';
          }
        }
        const pBadge = node.querySelector('[data-lbl-p]') as HTMLElement | null;
        if (pBadge) {
          pBadge.style.display = l.playerShips > 0 ? 'inline-block' : 'none';
          pBadge.textContent = `${l.playerShips}`;
        }
        const eBadge = node.querySelector('[data-lbl-e]') as HTMLElement | null;
        if (eBadge) {
          eBadge.style.display = l.enemyShips > 0 ? 'inline-block' : 'none';
          eBadge.textContent = `${l.enemyShips}`;
        }
        const warnEl = node.querySelector('[data-lbl-warn]') as HTMLElement | null;
        if (warnEl) {
          const showWarn = l.hasRaidedMoon || l.incomingEnemy || l.isBesieged;
          warnEl.style.display = showWarn ? 'inline-block' : 'none';
          warnEl.textContent = l.isBesieged ? 'SIEGE' : l.incomingEnemy ? '!' : 'R';
        }
      }
    };

    setMapError(null);
    let gmap: GalaxyMap3D | null = null;
    try {
      gmap = new GalaxyMap3D(el, campaign, {
        onSectorClick: (sectorId) => handleSectorClickRef.current(sectorId),
        onSectorDoubleClick: (sectorId) => handleSectorDblClickRef.current(sectorId),
        onSectorRightClick: (sectorId) => handleSectorRightClickRef.current(sectorId),
        onMoonClick: (moonId, parentSectorId) => handleMoonClickRef.current(moonId, parentSectorId),
        onFleetClick: (fleetId) => handleFleetClickRef.current(fleetId),
        onLabelsUpdate: applyLabels,
        onZoomTierChange: (tier) => setZoomTier(tier),
        onError: (msg) => setMapError(msg),
      });
      map3dRef.current = gmap;
      if (campaign.cameraState) {
        gmap.setCameraState(campaign.cameraState);
      }
    } catch (err) {
      console.error('Failed to initialize 3D Galaxy Map:', err);
      setMapError(
        err instanceof Error
          ? `Could not start the 3D strategic map: ${err.message}`
          : 'WebGL or 3D scene initialization failed.'
      );
    }

    return () => {
      if (gmap) {
        campaign.cameraState = gmap.getCameraState();
        gmap.dispose();
      }
      map3dRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mountAttempt]);

  // Sync targeting preview state to 3D map
  useEffect(() => {
    map3dRef.current?.setTargetingState(targetingFleetId, previewDestId);
  }, [targetingFleetId, previewDestId]);

  // Push latest campaign snapshot into 3D scene whenever React ticks
  useEffect(() => {
    map3dRef.current?.syncCampaign(campaign);
  });

  // Confirm explicit fleet move
  const confirmFleetMove = () => {
    if (!targetingFleetId || !previewDestId) return;
    const flt = campaign.fleets.find((f) => f.id === targetingFleetId && f.faction === pf);
    if (!flt) {
      setTargetingFleetId(null);
      setPreviewDestId(null);
      return;
    }
    const chosenIds = flt.ships.filter((s) => splitShipIds[s.id] !== false).map((s) => s.id);
    if (chosenIds.length === 0) {
      notify('Select at least one ship to dispatch.');
      return;
    }
    const err = moveFleetToSector(campaign, flt.id, previewDestId, chosenIds);
    if (err) {
      notify(err);
    } else {
      audio.playOrderConfirm();
      saveCampaignToStorage(campaign);
      const destName = SECTOR_BY_ID[previewDestId]?.name ?? previewDestId;
      notify(
        chosenIds.length < flt.ships.length
          ? `Split ${chosenIds.length} ships toward ${destName}`
          : `Fleet ordered to ${destName}`
      );
      setTargetingFleetId(null);
      setPreviewDestId(null);
      setShowSplitList(false);
    }
    onCampaignChange();
  };

  const previewLaneCheck =
    targetingFleetId && previewDestId
      ? (() => {
          const flt = campaign.fleets.find((f) => f.id === targetingFleetId);
          if (!flt) return null;
          return canMoveFleetAlongLane(campaign, pf, flt.sectorId, previewDestId);
        })()
      : null;

  const previewEta =
    targetingFleetId && previewDestId && previewLaneCheck?.allowed
      ? (() => {
          const flt = campaign.fleets.find((f) => f.id === targetingFleetId);
          if (!flt) return null;
          return computeTravelDurationFromDistance(getSectorDistance(flt.sectorId, previewDestId));
        })()
      : null;

  const activeAlerts = (campaign.alerts ?? []).slice(-3);
  const selectedShipCountForSplit = selectedFleet
    ? selectedFleet.ships.filter((s) => splitShipIds[s.id] !== false).length
    : 0;

  return (
    <div className="fixed inset-0 z-20 bg-[#05080f] text-slate-100 flex flex-col overflow-hidden">
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-2 px-3.5 py-2 border-b border-slate-800 bg-[#090f19]">
        <div className="flex items-center gap-3 min-w-0">
          <div className="text-sm font-bold uppercase tracking-[0.14em] whitespace-nowrap">
            Erebus System
          </div>
          <div className="flex items-center gap-2.5 text-[11px] font-mono-hud whitespace-nowrap">
            <div title={`Gross +${incomeBd.grossCredits.toFixed(1)}/s · Upkeep -${incomeBd.upkeep.toFixed(1)}/s`}>
              <span className="text-slate-400 mr-1">Cr</span>
              <span className="text-amber-300 font-semibold">{Math.floor(campaign.credits[pf])}</span>
              <span className={`ml-1 ${incomeBd.netCredits >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                {incomeBd.netCredits >= 0 ? '+' : ''}{incomeBd.netCredits.toFixed(1)}/s
              </span>
              <span className="text-slate-500 ml-1 hidden 2xl:inline">
                ({incomeBd.grossCredits.toFixed(1)}-{incomeBd.upkeep.toFixed(1)})
              </span>
            </div>
            <div className="h-3.5 w-px bg-slate-700" />
            <div>
              <span className="text-slate-400 mr-1">Alloys</span>
              <span className="text-cyan-300 font-semibold">{Math.floor(alloys)}</span>
              <span className="text-cyan-400 ml-1">+{incomeBd.alloys.toFixed(1)}/s</span>
            </div>
            <div className="h-3.5 w-px bg-slate-700" />
            <div>
              <span className="text-slate-400 mr-1">Cap</span>
              <span className="text-slate-100 font-semibold">{fleetUsed}/{fleetCap}</span>
            </div>
            <div className="h-3.5 w-px bg-slate-700 hidden lg:block" />
            <div className="hidden lg:block">
              <span className="text-slate-400 mr-1">Worlds</span>
              <span className="text-slate-100 font-semibold">
                {Object.values(campaign.sectors).filter((s) => s.owner === pf).length}/{GALAXY_SECTORS.length}
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {/* Speed controls: Pause, 1x, 2x, 4x */}
          <div className="flex items-center border border-slate-700/80 bg-[#070c14]">
            <button
              type="button"
              onClick={onTogglePause}
              aria-label={paused ? 'Resume' : 'Pause'}
              className={`px-2 py-1.5 text-[11px] flex items-center gap-1 cursor-pointer ${
                paused ? 'bg-amber-500/20 text-amber-200 font-semibold' : 'text-slate-300 hover:bg-slate-800'
              }`}
            >
              {paused ? <Play className="w-3 h-3" /> : <Pause className="w-3 h-3" />}
            </button>
            {([1, 2, 4] as const).map((spd) => (
              <button
                key={spd}
                type="button"
                onClick={() => {
                  audio.playUiClick(580 + spd * 50);
                  onSetSpeed(spd);
                }}
                className={`px-2 py-1.5 text-[11px] font-mono-hud cursor-pointer border-l border-slate-800 ${
                  !paused && campaignSpeed === spd
                    ? 'bg-slate-200 text-slate-950 font-semibold'
                    : 'text-slate-400 hover:text-white hover:bg-slate-800'
                }`}
              >
                {spd}x
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => {
              audio.playUiClick();
              setShowTechTree(true);
            }}
            className="hud-btn px-2.5 py-1.5 text-[11px] uppercase tracking-wider flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <FlaskConical className="w-3.5 h-3.5 text-sky-300" />
            Tech Tree
          </button>
          <button
            type="button"
            onClick={() => {
              audio.playUiClick();
              setShowEconomy(true);
            }}
            className="hud-btn px-2.5 py-1.5 text-[11px] uppercase tracking-wider flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <BarChart3 className="w-3.5 h-3.5 text-amber-300" />
            Economy
          </button>
          <button
            type="button"
            onClick={onOpenGallery}
            className="hud-btn px-2.5 py-1.5 text-[11px] uppercase tracking-wider cursor-pointer whitespace-nowrap hidden xl:inline-block"
          >
            Gallery
          </button>
          {onToggleTelemetry && (
            <button
              type="button"
              onClick={onToggleTelemetry}
              className={`hud-btn px-2.5 py-1.5 text-[11px] uppercase tracking-wider flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                showTelemetry ? 'border-amber-400 text-amber-200 bg-amber-950/50' : ''
              }`}
              title="Debug Overlay (F3)"
            >
              <Activity className="w-3.5 h-3.5" />
              Debug
            </button>
          )}
          <button
            type="button"
            onClick={onOpenTutorial}
            aria-label="Help"
            className="hud-btn p-1.5 cursor-pointer"
          >
            <HelpCircle className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            data-testid="open-graphics-btn"
            onClick={() => {
              audio.playUiClick();
              onOpenGraphics();
            }}
            aria-label="Graphics and post-processing settings"
            title="Graphics & Post-Processing Settings"
            className="hud-btn p-1.5 cursor-pointer"
          >
            <Sliders className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onToggleMute}
            aria-label={muted ? 'Unmute' : 'Mute'}
            className="hud-btn p-1.5 cursor-pointer"
          >
            {muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={onReturnTitle}
            className="hud-btn px-2.5 py-1.5 text-[11px] uppercase tracking-wider cursor-pointer whitespace-nowrap"
          >
            Menu
          </button>
        </div>
      </div>

      {/* Main Split: 3D Star System Map + Sector Management Sidebar */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Interactive 3D Three.js Star System Map */}
        <div className="flex-1 relative overflow-hidden bg-[#04070e]">
          <div ref={mapMountRef} data-testid="galaxy-3d-canvas" className="w-full h-full block" />

          {/* Direct-DOM projected HTML sector labels */}
          <div className="absolute inset-0 pointer-events-none overflow-hidden">
            {GALAXY_SECTORS.map((s) => (
              <div
                key={`lbl_${s.id}`}
                ref={(el) => {
                  labelElsRef.current[s.id] = el;
                }}
                onClick={() => handleSectorClickRef.current(s.id)}
                onDoubleClick={() => handleSectorDblClickRef.current(s.id)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  handleSectorRightClickRef.current(s.id);
                }}
                style={{ opacity: 0, willChange: 'transform' }}
                className="absolute top-0 left-0 cursor-pointer select-none flex flex-col items-center whitespace-nowrap"
              >
                <div className="flex items-center gap-1">
                  <span
                    data-lbl-p=""
                    style={{ display: 'none' }}
                    className={`px-1 py-px text-[10px] font-mono-hud font-bold text-white border border-white/80 ${
                      pf === 'thanaric' ? 'bg-[#b8322a]' : 'bg-[#0284c7]'
                    }`}
                  />
                  <span
                    data-lbl-name=""
                    className="text-[11px] font-semibold tracking-wide"
                    style={{ textShadow: '0 1px 4px #000, 0 0 8px #000, 0 0 12px #000' }}
                  >
                    {s.name}
                  </span>
                  <span
                    data-lbl-e=""
                    style={{ display: 'none' }}
                    className={`px-1 py-px text-[10px] font-mono-hud font-bold text-white border border-red-300/90 ${
                      pf === 'thanaric' ? 'bg-[#0284c7]' : 'bg-[#b8322a]'
                    }`}
                  />
                  <span
                    data-lbl-warn=""
                    style={{ display: 'none' }}
                    className="px-1 py-px text-[9px] font-mono-hud font-bold text-white bg-amber-600 border border-amber-200"
                  />
                </div>
                <span
                  data-lbl-meta=""
                  className="text-[9px] font-mono-hud text-slate-300/90"
                  style={{ textShadow: '0 1px 4px #000, 0 0 8px #000' }}
                />
              </div>
            ))}
          </div>

          {mapError && (
            <div role="alert" className="absolute inset-0 z-20 flex items-center justify-center bg-[#04070e]/95 p-6">
              <div className="max-w-md w-full border border-red-500/50 bg-[#0b1220] p-5 text-center space-y-3">
                <div className="text-xs font-mono-hud uppercase tracking-[0.2em] text-red-400">
                  3D Map Error
                </div>
                <p className="text-sm text-slate-200 leading-relaxed">{mapError}</p>
                <p className="text-xs text-slate-400">
                  Check that WebGL is enabled in your browser, or retry. Your campaign save has not been deleted.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    audio.playUiClick();
                    setMountAttempt((n) => n + 1);
                  }}
                  className="hud-btn px-4 py-2 text-xs uppercase tracking-wider cursor-pointer"
                >
                  Retry 3D Map
                </button>
              </div>
            </div>
          )}

          {/* Top-left Reset View + Hints */}
          <div className="absolute top-3 left-3 flex items-center gap-2.5 flex-wrap">
            <button
              type="button"
              onClick={() => {
                audio.playUiClick();
                map3dRef.current?.resetView();
              }}
              className="hud-btn px-2.5 py-1.5 text-[11px] uppercase tracking-wider flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset View
            </button>
            <button
              type="button"
              onClick={() => {
                audio.playUiClick();
                map3dRef.current?.focusSector(selectedSecDef.id, 'closeup');
              }}
              className="hud-btn px-2.5 py-1.5 text-[11px] uppercase tracking-wider flex items-center gap-1.5 cursor-pointer"
            >
              <Moon className="w-3.5 h-3.5" />
              Inspect World
            </button>
            <span className="text-[10px] font-mono-hud uppercase tracking-wider px-2 py-1 border border-slate-700/70 bg-[#070d18]/80 text-slate-300">
              {zoomTier}
            </span>
            <span className="text-[11px] text-slate-300/90 pointer-events-none hidden lg:inline" style={{ textShadow: '0 1px 4px #000' }}>
              WASD / Drag pan · Right-click neighbor to move fleet · Double-click planet to zoom
            </span>
          </div>

          {/* Alerts Banner (top-right inside map) */}
          {(activeAlerts.length > 0 || campaign.constructionPaused?.[pf]) && (
            <div className="absolute top-3 right-3 flex flex-col gap-1.5 max-w-xs pointer-events-none">
              {campaign.constructionPaused?.[pf] && (
                <div className="flex items-center gap-2 px-3 py-1.5 border border-red-500/70 bg-red-950/85 text-[11px] text-red-100">
                  <AlertTriangle className="w-3.5 h-3.5 text-red-300 shrink-0" />
                  <span>Construction paused — treasury at 0 under upkeep</span>
                </div>
              )}
              {activeAlerts.map((al) => (
                <div
                  key={al.id}
                  onClick={() => {
                    if (al.sectorId) {
                      campaign.selectedSectorId = al.sectorId;
                      map3dRef.current?.focusSector(al.sectorId, 'sector');
                      onCampaignChange();
                    }
                  }}
                  className={`pointer-events-auto cursor-pointer flex items-center gap-2 px-3 py-1.5 border text-[11px] ${
                    al.kind === 'incoming_fleet' || al.kind === 'moon_attacked'
                      ? 'border-amber-400/70 bg-amber-950/85 text-amber-100'
                      : 'border-slate-600 bg-[#0a1220]/90 text-slate-200'
                  }`}
                >
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{al.message}</span>
                </div>
              ))}
            </div>
          )}

          {/* Bottom-left System Minimap */}
          <div className="absolute bottom-3 left-3">
            <SystemMinimap
              campaign={campaign}
              targetingFleetId={targetingFleetId}
              onFocusSector={(secId) => {
                audio.playUiClick();
                campaign.selectedSectorId = secId;
                map3dRef.current?.focusSector(secId, 'sector');
                onCampaignChange();
              }}
            />
          </div>

          {/* Feedback Toast */}
          {feedback && (
            <div className="absolute top-14 left-1/2 -translate-x-1/2 border border-amber-400/60 bg-[#0a1220]/95 px-4 py-1.5 text-xs text-amber-200 pointer-events-none z-20 whitespace-nowrap">
              {feedback}
            </div>
          )}

          {/* Decoupled Selected Fleet Command Bar (bottom-center, clear of minimap) */}
          {selectedFleet && (
            <div className="absolute bottom-3 left-[calc(50%+86px)] -translate-x-1/2 w-[min(520px,calc(100%-210px))] border border-slate-600 bg-[#090f1a]/95 p-3 shadow-2xl z-10">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div className="min-w-0">
                  <div className="text-[10px] font-mono-hud uppercase tracking-wider text-amber-300">
                    Selected Fleet · {selectedFleet.ships.length} ships
                  </div>
                  <div className="text-xs text-slate-200 truncate">
                    {selectedFleet.movingToSectorId
                      ? `In transit: ${SECTOR_BY_ID[selectedFleet.originSectorId ?? selectedFleet.sectorId]?.name ?? ''} → ${SECTOR_BY_ID[selectedFleet.movingToSectorId]?.name ?? ''} (ETA ${Math.ceil((1 - selectedFleet.travelProgress) * selectedFleet.travelDuration)}s)`
                      : `Orbiting ${SECTOR_BY_ID[selectedFleet.sectorId]?.name ?? selectedFleet.sectorId}`}
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  {selectedFleet.movingToSectorId ? (
                    <button
                      type="button"
                      onClick={() => {
                        const err = recallMovingFleet(campaign, selectedFleet.id);
                        if (err) notify(err);
                        else {
                          audio.playOrderConfirm();
                          saveCampaignToStorage(campaign);
                        }
                        onCampaignChange();
                      }}
                      className="hud-btn px-3 py-1.5 text-[11px] uppercase tracking-wider text-amber-200 border-amber-400/60 cursor-pointer"
                    >
                      Recall Fleet
                    </button>
                  ) : targetingFleetId === selectedFleet.id ? (
                    <>
                      {previewDestId && (
                        <button
                          type="button"
                          disabled={previewLaneCheck !== null && !previewLaneCheck.allowed}
                          onClick={confirmFleetMove}
                          className="px-3 py-1.5 text-[11px] uppercase tracking-wider flex items-center gap-1 bg-emerald-700 hover:bg-emerald-600 disabled:bg-slate-800 disabled:border-red-500/50 disabled:text-red-300 border border-emerald-400 text-white font-semibold cursor-pointer disabled:cursor-not-allowed"
                        >
                          <Check className="w-3.5 h-3.5" />
                          {previewLaneCheck && !previewLaneCheck.allowed
                            ? 'Blocked'
                            : `Confirm Move (${selectedShipCountForSplit})${previewEta !== null ? ` · ${Math.ceil(previewEta)}s` : ''}`}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setTargetingFleetId(null);
                          setPreviewDestId(null);
                        }}
                        className="hud-btn px-2.5 py-1.5 text-[11px] uppercase tracking-wider cursor-pointer"
                      >
                        Cancel
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          audio.playUiClick();
                          setShowSplitList((v) => !v);
                        }}
                        className="hud-btn px-2.5 py-1.5 text-[11px] uppercase tracking-wider cursor-pointer"
                      >
                        {showSplitList ? 'Hide Ships' : `Ships (${selectedShipCountForSplit}/${selectedFleet.ships.length})`}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          audio.playUiClick();
                          resetSplitSelection(selectedFleet.ships);
                          setTargetingFleetId(selectedFleet.id);
                          setPreviewDestId(null);
                          notify('Click a highlighted connected destination, then Confirm Move.');
                        }}
                        className="px-3 py-1.5 text-[11px] uppercase tracking-wider flex items-center gap-1 bg-sky-800 hover:bg-sky-700 border border-sky-400 text-white font-semibold cursor-pointer"
                      >
                        <Navigation className="w-3.5 h-3.5" />
                        Move Fleet
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    aria-label="Deselect fleet"
                    onClick={() => {
                      audio.playUiClick();
                      selectFleet(null);
                    }}
                    className="hud-btn p-1.5 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {targetingFleetId === selectedFleet.id && (
                <div
                  className={`mt-2 pt-2 border-t border-slate-800 text-[11px] flex items-center justify-between gap-2 ${
                    previewLaneCheck && !previewLaneCheck.allowed ? 'text-red-300' : 'text-emerald-300'
                  }`}
                >
                  <span>
                    {previewDestId
                      ? previewLaneCheck && !previewLaneCheck.allowed
                        ? `Route blocked: ${previewLaneCheck.reason}`
                        : `Preview route to ${SECTOR_BY_ID[previewDestId]?.name} · ETA ${previewEta !== null ? `${Math.ceil(previewEta)}s` : '—'}`
                      : 'Targeting mode: click a connected planet on the map or minimap to preview route.'}
                  </span>
                  <span className="text-slate-400 text-[10px] font-mono-hud shrink-0">ESC to cancel</span>
                </div>
              )}

              {/* Direct 1-click destination buttons for human-friendly fleet movement */}
              {!selectedFleet.movingToSectorId && (
                <div className="mt-2 pt-2 border-t border-slate-800">
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span className="text-[10px] font-mono-hud uppercase tracking-wider text-slate-400">
                      Move directly to connected world (or right-click planet):
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {(SECTOR_BY_ID[selectedFleet.sectorId]?.neighbors ?? []).map((nbId) => {
                      const nbDef = SECTOR_BY_ID[nbId];
                      if (!nbDef) return null;
                      const nbState = campaign.sectors[nbId];
                      const check = canMoveFleetAlongLane(campaign, pf, selectedFleet.sectorId, nbId);
                      const eta = computeTravelDurationFromDistance(getSectorDistance(selectedFleet.sectorId, nbId));
                      const ownerColor =
                        nbState?.owner === pf
                          ? 'bg-emerald-400'
                          : nbState?.owner
                          ? 'bg-red-400'
                          : 'bg-slate-400';
                      return (
                        <button
                          key={nbId}
                          type="button"
                          disabled={!check.allowed}
                          data-testid={`quick-move-${nbId}`}
                          title={check.allowed ? `Dispatch to ${nbDef.name} (ETA ${Math.ceil(eta)}s)` : `Blocked: ${check.reason}`}
                          onClick={() => dispatchFleetDirect(selectedFleet.id, nbId, true)}
                          className={`px-2 py-1 text-[11px] border flex items-center gap-1.5 transition-colors ${
                            check.allowed
                              ? 'border-slate-600 bg-slate-900/90 text-slate-100 hover:border-emerald-400 hover:bg-emerald-950/50 cursor-pointer'
                              : 'border-red-900/50 bg-slate-950/60 text-slate-500 cursor-not-allowed opacity-70'
                          }`}
                        >
                          <span className={`w-1.5 h-1.5 shrink-0 ${ownerColor}`} />
                          <span className="font-medium">{nbDef.name}</span>
                          <span className="text-[10px] font-mono-hud text-slate-400">
                            {check.allowed ? `${Math.ceil(eta)}s` : 'Blocked'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {showSplitList && !selectedFleet.movingToSectorId && (
                <div className="mt-2 pt-2 border-t border-slate-800">
                  <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-slate-400 mb-1.5">
                    <span>Select ships to dispatch (split fleet)</span>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => resetSplitSelection(selectedFleet.ships)}
                        className="text-sky-300 hover:underline cursor-pointer"
                      >
                        All
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const empty: Record<string, boolean> = {};
                          for (const s of selectedFleet.ships) empty[s.id] = false;
                          setSplitShipIds(empty);
                        }}
                        className="text-slate-400 hover:underline cursor-pointer"
                      >
                        None
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-1 max-h-28 overflow-y-auto hud-scroll">
                    {selectedFleet.ships.map((s) => {
                      const checked = splitShipIds[s.id] !== false;
                      return (
                        <label
                          key={s.id}
                          className="flex items-center gap-1.5 px-2 py-1 text-[11px] border border-slate-800 bg-slate-900/60 cursor-pointer hover:border-slate-600"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) =>
                              setSplitShipIds((prev) => ({ ...prev, [s.id]: e.target.checked }))
                            }
                            className="accent-sky-400"
                          />
                          <span className="truncate text-slate-200">{UNITS[s.unitId]?.name ?? s.unitId}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right Sector & Production Sidebar */}
        <aside className="w-[356px] shrink-0 border-l border-slate-800 bg-[#090f19] flex flex-col overflow-hidden">
          <div className="p-3.5 border-b border-slate-800">
            <div className="flex items-center justify-between">
              <div className="text-[10px] uppercase tracking-[0.2em] text-slate-400">
                {selectedSec.owner ? `${FACTIONS[selectedSec.owner].shortName} World` : 'Neutral World'}
              </div>
              <div className="text-[11px] font-mono-hud flex gap-2">
                <span className="text-emerald-400">
                  +{Math.round(selectedSecDef.income * ECONOMY_CONFIG.creditIncomeMultiplier * 10) / 10} cr/s
                </span>
                <span className="text-cyan-400">
                  +{ECONOMY_CONFIG.sectorAlloyIncome[selectedSecDef.richness]} al/s
                </span>
              </div>
            </div>
            <h2 className="text-lg font-bold text-slate-50 mt-0.5">{selectedSecDef.name}</h2>
            <p className="text-[11px] text-slate-400 mt-0.5 leading-snug">{selectedSecDef.description}</p>
            <div className="mt-2 flex items-center gap-3 text-[11px] text-slate-300 font-mono-hud flex-wrap">
              <span>Slots: {selectedSec.structures.length}/{selectedSecDef.buildSlots}</span>
              <span>Moons: {sectorMoons.length}</span>
              {selectedSec.hasBase && (
                <span className="text-amber-300 flex items-center gap-1">
                  <Shield className="w-3 h-3" /> Home Base
                </span>
              )}
            </div>
            {selectedSec.structures.length > 0 && (
              <div className="mt-1.5 flex flex-wrap gap-x-2 gap-y-0.5 text-[10px] text-sky-300">
                {selectedSec.structures.map((st, idx) => (
                  <span key={`${st}_${idx}`}>{STRUCTURES[st].name}</span>
                ))}
              </div>
            )}

            {/* Planetary Siege Progress Bar */}
            {(selectedSec.isBesieged || (selectedSec.siegeProgress ?? 0) > 0) && (
              <div className="mt-2.5 border border-orange-500/60 bg-orange-950/35 p-2 space-y-1">
                <div className="flex items-center justify-between text-[10px] font-mono-hud uppercase tracking-wider text-orange-200">
                  <span className="font-bold">{selectedSec.isBesieged ? 'Planetary Siege' : 'Siege Recovering'}</span>
                  <span>{Math.round(selectedSec.siegeProgress ?? 0)}%</span>
                </div>
                <div className="h-1.5 w-full bg-slate-900 border border-orange-900 overflow-hidden">
                  <div
                    className="h-full bg-orange-400"
                    style={{ width: `${Math.max(0, Math.min(100, selectedSec.siegeProgress ?? 0))}%` }}
                  />
                </div>
                <div className="text-[10px] text-orange-200/80 flex justify-between">
                  <span>{selectedSec.isBesieged ? 'Income & production halted' : 'Defender clearing damage'}</span>
                  {selectedSec.isBesieged && selectedSec.siegeDurationSec && (() => {
                    const attacker = campaign.fleets.find(
                      (f) => f.faction === selectedSec.siegeFaction && f.sectorId === selectedSecDef.id && !f.movingToSectorId && f.ships.length > 0
                    );
                    const mult = attacker ? computeFleetSiegeSpeedMult(attacker.ships) : 1;
                    const rate = (100 / Math.max(60, selectedSec.siegeDurationSec)) * mult;
                    const rem = Math.max(0, (100 - (selectedSec.siegeProgress ?? 0)) / Math.max(0.01, rate));
                    const mm = Math.floor(rem / 60);
                    const ss = Math.floor(rem % 60).toString().padStart(2, '0');
                    return <span className="font-mono-hud">{mm}:{ss} left</span>;
                  })()}
                </div>
              </div>
            )}

            {/* Stationed & Incoming Fleets */}
            {(playerFleetsHere.length > 0 || enemyFleetsHere.length > 0 || incomingFleetsHere.length > 0) && (
              <div className="mt-2.5 pt-2 border-t border-slate-800/80 space-y-1">
                {playerFleetsHere.map((flt) => (
                  <button
                    key={flt.id}
                    type="button"
                    onClick={() => {
                      audio.playUiClick();
                      selectFleet(flt.id);
                    }}
                    className={`w-full text-left px-2 py-1.5 border text-[11px] cursor-pointer flex items-center justify-between ${
                      selectedFleet?.id === flt.id
                        ? 'border-amber-400 bg-amber-950/30 text-amber-100'
                        : 'border-slate-700 bg-slate-900/60 text-slate-200 hover:border-slate-500'
                    }`}
                  >
                    <span className="font-semibold">Allied Fleet ({flt.ships.length} ships)</span>
                    <span className="text-[10px] uppercase text-sky-300">
                      {selectedFleet?.id === flt.id ? 'Selected' : 'Select'}
                    </span>
                  </button>
                ))}
                {enemyFleetsHere.map((flt) => (
                  <div
                    key={flt.id}
                    className="px-2 py-1 border border-red-900/60 bg-red-950/30 text-[11px] text-red-200 flex justify-between"
                  >
                    <span>Hostile Fleet</span>
                    <span className="font-mono-hud">{flt.ships.length} ships</span>
                  </div>
                ))}
                {incomingFleetsHere.map((flt) => (
                  <div
                    key={flt.id}
                    className="px-2 py-1 border border-amber-800/50 bg-amber-950/20 text-[10px] font-mono-hud text-amber-200 flex justify-between"
                  >
                    <span>{flt.faction === pf ? 'Inbound Allied' : 'Incoming Hostile'} ({flt.ships.length})</span>
                    <span>ETA {Math.ceil((1 - flt.travelProgress) * flt.travelDuration)}s</span>
                  </div>
                ))}
              </div>
            )}

            {/* Quick "Send Fleet Here" from Sector Inspector when an adjacent idle fleet can enter */}
            {(() => {
              const adjFleets = campaign.fleets.filter(
                (f) =>
                  f.faction === pf &&
                  !f.movingToSectorId &&
                  f.ships.length > 0 &&
                  f.sectorId !== selectedSecDef.id &&
                  selectedSecDef.neighbors.includes(f.sectorId) &&
                  canMoveFleetAlongLane(campaign, pf, f.sectorId, selectedSecDef.id).allowed
              );
              if (adjFleets.length === 0) return null;
              return (
                <div className="mt-2.5 pt-2 border-t border-slate-800/80 space-y-1">
                  <div className="text-[10px] font-mono-hud uppercase tracking-wider text-emerald-300/90">
                    Dispatch Nearby Fleet Here
                  </div>
                  {adjFleets.slice(0, 2).map((flt) => {
                    const eta = computeTravelDurationFromDistance(getSectorDistance(flt.sectorId, selectedSecDef.id));
                    return (
                      <button
                        key={`send_${flt.id}`}
                        type="button"
                        onClick={() => dispatchFleetDirect(flt.id, selectedSecDef.id, false)}
                        className="w-full px-2.5 py-1.5 border border-emerald-500/60 bg-emerald-950/40 hover:bg-emerald-900/60 text-emerald-100 text-[11px] flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <span className="truncate flex items-center gap-1.5 font-medium">
                          <Navigation className="w-3 h-3 shrink-0" />
                          From {SECTOR_BY_ID[flt.sectorId]?.name ?? flt.sectorId} ({flt.ships.length})
                        </span>
                        <span className="font-mono-hud text-[10px] text-emerald-300 shrink-0">
                          {Math.ceil(eta)}s
                        </span>
                      </button>
                    );
                  })}
                </div>
              );
            })()}
          </div>

          {/* Build Tabs */}
          <div className="grid grid-cols-3 border-b border-slate-800 text-[11px] uppercase tracking-wider">
            {([
              ['ships', 'Ships'],
              ['structures', 'Structures'],
              ['moons', `Moons (${sectorMoons.length})`],
            ] as const).map(([tab, label]) => (
              <button
                key={tab}
                type="button"
                onClick={() => {
                  audio.playUiClick();
                  setBuildTab(tab);
                }}
                className={`py-2 cursor-pointer border-b-2 transition-colors ${
                  buildTab === tab
                    ? 'border-sky-400 text-white bg-slate-900/70 font-semibold'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Tab Body */}
          <div className="flex-1 overflow-y-auto hud-scroll p-3 space-y-2">
            {buildTab === 'ships' && (
              <>
                {!canBuildShipsHere && (
                  <div className="text-xs text-slate-500 p-3 border border-slate-800 text-center">
                    Select your Home Base or a sector with an Orbital Shipyard to construct warships.
                  </div>
                )}
                {canBuildShipsHere && (
                  <div className="text-[10px] font-mono-hud uppercase tracking-wider text-slate-400 flex justify-between px-1 pb-1">
                    <span>Capital Bays: {capSlots.used}/{capSlots.max}</span>
                    <span>Speed: {Math.round(prodMult * 100)}%</span>
                  </div>
                )}
                {buildableUnits.map((u) => {
                  const unlocked = isUnitUnlocked(pf, u.id, completedTechs);
                  const unlockTech = !unlocked ? getUnlockTechForUnit(pf, u.id) : null;
                  const ownedCount = countOwnedAndQueuedUnit(campaign, pf, u.id);
                  const cost = getUnitEffectiveCost(u, ownedCount);
                  const supply = getUnitFleetSupply(u);
                  const buildTime = getUnitBuildTime(u, prodMult);
                  const isCap = isCapitalShip(u);
                  const capFull = isCap && capSlots.used >= capSlots.max;
                  const disabled =
                    !canBuildShipsHere ||
                    !unlocked ||
                    capFull ||
                    campaign.credits[pf] < cost.credits ||
                    alloys < cost.alloys ||
                    fleetUsed + supply > fleetCap;

                  return (
                    <button
                      key={u.id}
                      type="button"
                      disabled={disabled}
                      onClick={() => {
                        const err = queueUnitBuild(campaign, pf, u.id, selectedSecDef.id);
                        if (err) notify(err);
                        else {
                          audio.playOrderConfirm();
                          saveCampaignToStorage(campaign);
                          onCampaignChange();
                        }
                      }}
                      className="w-full text-left p-2.5 border border-slate-800 hover:border-slate-600 disabled:opacity-45 bg-slate-900/50 cursor-pointer disabled:cursor-not-allowed flex justify-between items-center gap-2"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-100 truncate">
                          {u.name}
                          {isCap && <span className="ml-1.5 text-[9px] text-amber-300 uppercase">Cap</span>}
                          {isEscalatingUnit(u.id) && ownedCount > 0 && (
                            <span className="ml-1 text-[9px] text-orange-300">+{ownedCount * 25}%</span>
                          )}
                        </div>
                        <div className="text-[10px] text-slate-400 truncate">
                          {!unlocked
                            ? `Locked · Tech: ${unlockTech?.name ?? 'Research'}`
                            : `${u.role} · Sup ${supply} · ${Math.round(buildTime)}s`}
                        </div>
                      </div>
                      <div className="text-[10px] font-mono-hud shrink-0 text-right">
                        <div className={campaign.credits[pf] >= cost.credits ? 'text-amber-300' : 'text-red-400'}>
                          {cost.credits} cr
                        </div>
                        <div className={alloys >= cost.alloys ? 'text-cyan-300' : 'text-red-400'}>
                          {cost.alloys} al
                        </div>
                      </div>
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => setShowTechTree(true)}
                  className="w-full hud-btn py-2 text-[11px] uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer mt-2"
                >
                  <FlaskConical className="w-3.5 h-3.5 text-sky-300" />
                  Open Tech Tree
                </button>
              </>
            )}

            {buildTab === 'structures' && (
              <>
                {selectedSec.owner !== pf && (
                  <div className="text-xs text-slate-500 p-3 border border-slate-800 text-center">
                    Capture this world to construct orbital installations.
                  </div>
                )}
                {STRUCTURE_LIST.map((st) => {
                  const queuedCount = campaign.buildQueues[pf].filter(
                    (q) => q.kind === 'structure' && q.sectorId === selectedSecDef.id
                  ).length;
                  const full = selectedSec.structures.length + queuedCount >= selectedSecDef.buildSlots;
                  const alloyCost = st.alloyCost ?? 0;
                  const disabled =
                    selectedSec.owner !== pf ||
                    full ||
                    campaign.credits[pf] < st.cost ||
                    alloys < alloyCost;
                  return (
                    <button
                      key={st.id}
                      type="button"
                      disabled={disabled}
                      onClick={() => {
                        const err = queueStructureBuild(campaign, pf, st.id, selectedSecDef.id);
                        if (err) notify(err);
                        else {
                          audio.playOrderConfirm();
                          saveCampaignToStorage(campaign);
                          onCampaignChange();
                        }
                      }}
                      className="w-full text-left p-2.5 border border-slate-800 hover:border-slate-600 disabled:opacity-40 bg-slate-900/50 cursor-pointer disabled:cursor-not-allowed"
                    >
                      <div className="flex justify-between items-baseline gap-2">
                        <span className="text-xs font-semibold text-slate-100">{st.name}</span>
                        <span className="text-[10px] font-mono-hud text-amber-300 shrink-0">
                          {st.cost} cr {alloyCost > 0 ? `/ ${alloyCost} al` : ''}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400 mt-1 leading-snug">{st.description}</div>
                    </button>
                  );
                })}
              </>
            )}

            {buildTab === 'moons' && (
              <>
                {sectorMoons.length === 0 ? (
                  <div className="text-xs text-slate-500 p-3 border border-slate-800 text-center">
                    This anomaly has no bound moons.
                  </div>
                ) : (
                  sectorMoons.map((mDef) => {
                    const summary = getMoonBonusSummary(campaign, mDef.id);
                    const mState = summary?.state;
                    const meta = MOON_TYPE_META[mDef.type];
                    const isSelectedMoon = campaign.selectedMoonId === mDef.id;
                    const isRaided = Boolean(mState?.raidedBy && mState.raidedBy !== mState.owner);
                    const hasPlayerFleetHere = playerFleetsHere.length > 0;
                    const upgradeQueued = campaign.buildQueues[pf].some(
                      (q) => q.kind === 'moon_upgrade' && q.moonId === mDef.id
                    );

                    const outputLabel = (() => {
                      const y = summary?.yield;
                      if (!y) return 'Inactive';
                      switch (mDef.type) {
                        case 'mining':
                          return `+${y.credits.toFixed(1)} cr/s · +${y.alloys.toFixed(1)} al/s`;
                        case 'habitat':
                          return `+${Math.round(y.fleetCap)} fleet cap`;
                        case 'refinery':
                          return `+${Math.round(y.repairBonus * 100)}% repair/rearm`;
                        case 'listening_post':
                          return `+${Math.round(y.sensorBonus * 100)}% sensor warning`;
                        case 'shipwright':
                          return `+${Math.round(y.prodSpeedBonus * 100)}% build speed`;
                      }
                    })();

                    return (
                      <div
                        key={mDef.id}
                        className={`p-2.5 border space-y-1.5 ${
                          isSelectedMoon
                            ? 'border-amber-400 bg-slate-900/90'
                            : 'border-slate-800 bg-slate-900/50'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="text-xs font-bold text-slate-100">{mDef.name}</div>
                            <div className="text-[10px] text-slate-400">
                              {meta.label} · {mState?.owner ? FACTIONS[mState.owner].shortName : 'Neutral'}
                              {mState?.upgraded ? ' · Upgraded' : ''}
                            </div>
                          </div>
                          <span
                            className={`text-[10px] font-mono-hud px-1.5 py-0.5 border ${
                              isRaided
                                ? 'border-red-400 text-red-300'
                                : mState && mState.unrestTimer > 0
                                  ? 'border-amber-400 text-amber-300'
                                  : summary?.activeForParent
                                    ? 'border-emerald-500/60 text-emerald-300'
                                    : 'border-slate-600 text-slate-400'
                            }`}
                          >
                            {isRaided
                              ? 'RAIDED'
                              : mState && mState.unrestTimer > 0
                                ? `UNREST ${Math.ceil(mState.unrestTimer)}s`
                                : summary?.activeForParent
                                  ? 'ACTIVE'
                                  : 'SEVERED'}
                          </span>
                        </div>

                        <div className="flex justify-between text-[10px] font-mono-hud text-slate-300">
                          <span>{outputLabel}</span>
                          <span>HP {Math.round(mState?.integrity ?? 100)}% · Mil {mState?.militia ?? 0}</span>
                        </div>

                        <div className="flex flex-wrap gap-1 pt-1">
                          {mState?.owner === pf ? (
                            <>
                              {!mState.upgraded && (
                                <button
                                  type="button"
                                  disabled={
                                    upgradeQueued ||
                                    campaign.credits[pf] < ECONOMY_CONFIG.moons.upgradeCreditCost ||
                                    alloys < ECONOMY_CONFIG.moons.upgradeAlloyCost
                                  }
                                  onClick={() => {
                                    const err = queueMoonUpgrade(campaign, pf, mDef.id);
                                    if (err) notify(err);
                                    else {
                                      audio.playOrderConfirm();
                                      saveCampaignToStorage(campaign);
                                      onCampaignChange();
                                    }
                                  }}
                                  className="hud-btn px-2 py-1 text-[10px] cursor-pointer disabled:opacity-40"
                                >
                                  {upgradeQueued
                                    ? 'Upgrading...'
                                    : `Upgrade (${ECONOMY_CONFIG.moons.upgradeCreditCost}cr/${ECONOMY_CONFIG.moons.upgradeAlloyCost}al)`}
                                </button>
                              )}
                              {selectedFleet && selectedFleet.sectorId === selectedSecDef.id && !selectedFleet.movingToSectorId && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const nextMoon = selectedFleet.patrolMoonId === mDef.id ? null : mDef.id;
                                    const err = assignFleetPatrolMoon(campaign, selectedFleet.id, nextMoon);
                                    if (err) notify(err);
                                    else {
                                      audio.playUiClick();
                                      notify(nextMoon ? `Fleet patrolling ${mDef.name}` : 'Patrol cleared.');
                                      onCampaignChange();
                                    }
                                  }}
                                  className="hud-btn px-2 py-1 text-[10px] cursor-pointer"
                                >
                                  {selectedFleet.patrolMoonId === mDef.id ? 'Stop Patrol' : 'Patrol'}
                                </button>
                              )}
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                disabled={!hasPlayerFleetHere || enemyFleetsHere.length > 0}
                                onClick={() => {
                                  const err = captureMoonOrder(campaign, pf, mDef.id);
                                  if (err) notify(err);
                                  else {
                                    audio.playOrderConfirm();
                                    notify(`Capturing ${mDef.name}...`);
                                    onCampaignChange();
                                  }
                                }}
                                className="hud-btn px-2 py-1 text-[10px] cursor-pointer disabled:opacity-40"
                              >
                                Capture
                              </button>
                              <button
                                type="button"
                                disabled={!hasPlayerFleetHere || isRaided}
                                onClick={() => {
                                  const err = raidMoon(campaign, pf, mDef.id);
                                  if (err) notify(err);
                                  else {
                                    audio.playOrderConfirm();
                                    notify(`Raiding ${mDef.name}`);
                                    onCampaignChange();
                                  }
                                }}
                                className="hud-btn px-2 py-1 text-[10px] text-amber-200 border-amber-500/50 cursor-pointer disabled:opacity-40"
                              >
                                Raid
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </>
            )}
          </div>

          {/* Active Build Queue */}
          <div className="p-3 border-t border-slate-800 bg-[#070c15]">
            <div className="flex items-center justify-between text-[10px] uppercase tracking-widest text-slate-400 mb-1.5">
              <span>Production Queue ({campaign.buildQueues[pf].length})</span>
              {campaign.constructionPaused?.[pf] && (
                <span className="text-red-400 font-semibold">PAUSED</span>
              )}
            </div>
            {campaign.buildQueues[pf].length === 0 ? (
              <div className="text-[11px] text-slate-600">No active construction orders.</div>
            ) : (
              <div className="space-y-1.5 max-h-24 overflow-y-auto hud-scroll">
                {campaign.buildQueues[pf].map((item) => {
                  const pct = Math.max(0, Math.min(100, (1 - item.remainingTime / item.totalTime) * 100));
                  return (
                    <div key={item.id} className="text-[11px]">
                      <div className="flex justify-between text-slate-300 font-mono-hud">
                        <span className="truncate">{item.label}</span>
                        <span className="text-slate-500 ml-2">{Math.ceil(item.remainingTime)}s</span>
                      </div>
                      <div className="h-1 bg-slate-800 mt-0.5">
                        <div
                          className={`h-full ${campaign.constructionPaused?.[pf] ? 'bg-red-500' : 'bg-sky-400'}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </aside>
      </div>

      {showEconomy && <EconomyDebugPanel campaign={campaign} onClose={() => setShowEconomy(false)} />}
      {showTechTree && (
        <TechTreePanel
          campaign={campaign}
          onNotify={notify}
          onCampaignChange={onCampaignChange}
          onClose={() => setShowTechTree(false)}
        />
      )}
    </div>
  );
}
