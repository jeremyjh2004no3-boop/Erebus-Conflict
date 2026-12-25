/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  CampaignState,
  Difficulty,
  FactionId,
  GameScreen,
  OrderType,
} from './data/types';
import { UNITS } from './data/units';
import { audio } from './engine/audio';
import {
  applyBattleResultToCampaign,
  buildBattleForSector,
  createInitialCampaign,
  loadCampaignFromStorage,
  saveCampaignToStorage,
  stepCampaign,
} from './engine/campaign';
import { BattleSimulation, WORLD_H, WORLD_W } from './engine/simulation';
import { StrategicAI } from './ai/strategicAI';
import { TacticalAI } from './ai/tacticalAI';
import { BattleRenderer } from './render/battleRenderer';
import { BattleRenderer3D } from './render3d/BattleRenderer3D';
import {
  afterDraw,
  loadSavedQuality,
  readMemoryMB,
  saveQuality,
  type GraphicsQuality,
} from './render3d/threeCore';
import { TitleScreen } from './ui/TitleScreen';
import { ShipGallery } from './ui/ShipGallery';
import { GalaxyView } from './ui/GalaxyView';
import { BattleHUD, type BattleHUDSnapshot } from './ui/BattleHUD';
import { TutorialModal } from './ui/TutorialModal';
import { GraphicsSettingsModal } from './ui/GraphicsSettingsModal';
import { GameOverModal } from './ui/GameOverModal';
import { LoadingOverlay } from './ui/LoadingOverlay';
import { DebugOverlay } from './ui/DebugOverlay';

const EMPTY_HUD: BattleHUDSnapshot = {
  sectorName: 'Erebus Skirmish Zone',
  credits: 0,
  playerShipCount: 0,
  enemyShipCount: 0,
  playerFighterCount: 0,
  enemyFighterCount: 0,
  selectedCount: 0,
  primarySelected: null,
  paused: false,
  speed: 1,
  revealAll: false,
  activeOrderMode: null,
  assignedGroups: [],
  elapsed: 0,
  activeFormation: 'line_of_battle',
  crossingTActive: false,
};

export default function App() {
  const [screen, setScreen] = useState<GameScreen>('title');
  const [prevScreenBeforeGallery, setPrevScreenBeforeGallery] = useState<GameScreen>('title');
  const [faction, setFaction] = useState<FactionId>('thanaric');
  const [difficulty, setDifficulty] = useState<Difficulty>('normal');
  const [hasSave, setHasSave] = useState<boolean>(() => Boolean(loadCampaignFromStorage()));
  const [muted, setMuted] = useState<boolean>(false);
  const [showDebug, setShowDebug] = useState<boolean>(false);
  const [showTutorial, setShowTutorial] = useState<boolean>(false);
  const [showGraphics, setShowGraphics] = useState<boolean>(false);
  const [activeOrderMode, setActiveOrderMode] = useState<OrderType | null>(null);
  const [campaignPaused, setCampaignPaused] = useState<boolean>(false);
  const [, setCampaignTick] = useState<number>(0);
  const [hudSnap, setHudSnap] = useState<BattleHUDSnapshot>(EMPTY_HUD);
  const [battleOver, setBattleOver] = useState<boolean>(false);
  const [campaignWinner, setCampaignWinner] = useState<FactionId | null>(null);
  const [isTopDown, setIsTopDown] = useState<boolean>(false);
  const [quality, setQuality] = useState<GraphicsQuality>(() => loadSavedQuality());
  const [loading, setLoading] = useState<{ visible: boolean; progress: number; label: string; tipIndex: number }>({
    visible: false,
    progress: 0,
    label: '',
    tipIndex: 0,
  });
  const [showTelemetry, setShowTelemetry] = useState<boolean>(false);
  const [fps, setFps] = useState<number>(60);
  const [memoryMb, setMemoryMb] = useState<number | null>(null);
  const [sceneSwitches, setSceneSwitches] = useState<number>(0);
  const fpsFramesRef = useRef<number>(0);
  const fpsLastSampleRef = useRef<number>(performance.now());
  const tipCounterRef = useRef<number>(0);

  const battleMountRef = useRef<HTMLDivElement | null>(null);
  const minimapRef = useRef<HTMLCanvasElement | null>(null);

  const screenRef = useRef<GameScreen>('title');
  const simRef = useRef<BattleSimulation | null>(null);
  const renderer3dRef = useRef<BattleRenderer3D | null>(null);
  const minimapRendererRef = useRef<BattleRenderer | null>(null);
  const tacticalAIRef = useRef<TacticalAI>(new TacticalAI());
  const strategicAIRef = useRef<StrategicAI>(new StrategicAI());
  const campaignRef = useRef<CampaignState | null>(null);
  const keysRef = useRef<Set<string>>(new Set());
  const dragRef = useRef<{ active: boolean; x1: number; y1: number; x2: number; y2: number } | null>(null);
  const rightDragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    moved: boolean;
  } | null>(null);
  const activeOrderModeRef = useRef<OrderType | null>(null);
  const campaignPausedRef = useRef<boolean>(false);
  const showTutorialRef = useRef<boolean>(false);
  const dirtyRef = useRef<boolean>(true);
  const qualityRef = useRef<GraphicsQuality>(quality);

  screenRef.current = screen;
  activeOrderModeRef.current = activeOrderMode;
  campaignPausedRef.current = campaignPaused;
  showTutorialRef.current = showTutorial;
  qualityRef.current = quality;

  const pushHudSnapshot = useCallback((sim: BattleSimulation) => {
    const selected = sim.getSelectedShips();
    const p = selected[0] ?? null;
    const pShips = sim.ships.filter((s) => s.faction === sim.playerFaction && s.dyingTimer <= 0);
    const eShips = sim.ships.filter((s) => s.faction === sim.enemyFaction && s.dyingTimer <= 0);
    const activeF = p ? p.hangars.reduce((a, h) => a + h.activeIds.length, 0) : 0;
    const dockedF = p ? p.hangars.reduce((a, h) => a + h.dockedCount, 0) : 0;
    const maxF = p ? p.hangars.reduce((a, h) => a + h.maxCount, 0) : 0;

    setHudSnap({
      sectorName: sim.sectorName,
      credits: sim.credits[sim.playerFaction],
      playerShipCount: pShips.filter((s) => !UNITS[s.unitId].isStarfighter).length,
      enemyShipCount: eShips.filter((s) => !UNITS[s.unitId].isStarfighter).length,
      playerFighterCount: pShips.filter((s) => UNITS[s.unitId].isStarfighter).length,
      enemyFighterCount: eShips.filter((s) => UNITS[s.unitId].isStarfighter).length,
      selectedCount: selected.length,
      primarySelected: p
        ? {
            id: p.id,
            unitId: p.unitId,
            faction: p.faction,
            shield: p.shield,
            maxShield: p.maxShield,
            armor: p.armor,
            maxArmor: p.maxArmor,
            hull: p.hull,
            maxHull: p.maxHull,
            subsystemEngine: p.subsystemEngine,
            subsystemWeapon: p.subsystemWeapon,
            order: p.order,
            cloaked: p.cloaked,
            marked: p.markedTimer > 0,
            slowed: p.slowTimer > 0,
            boarded: p.boardedTimer > 0,
            commandBuffed: p.commandBuffTimer > 0,
            fightersRecalled: p.fightersRecalled,
            hasHangars: p.hangars.length > 0,
            activeFighters: activeF,
            maxFighters: maxF,
            dockedFighters: dockedF,
            ammo: p.ammo,
            maxAmmo: p.maxAmmo,
          }
        : null,
      paused: sim.paused,
      speed: sim.speed,
      revealAll: sim.revealAll,
      activeOrderMode: activeOrderModeRef.current,
      assignedGroups: Object.keys(sim.controlGroups).map(Number),
      elapsed: sim.elapsed,
      activeFormation: sim.activeFormation,
      crossingTActive: sim.crossingTActive,
      ...(() => {
        const ar = sim.canAutoResolve();
        return {
          canAutoResolve: ar.available && !sim.winner,
          autoResolveFavored: ar.favored,
          autoResolveRatio: ar.ratio,
        };
      })(),
    });
  }, []);

  const syncBodyState = useCallback((scr: GameScreen, paused: boolean, over: boolean) => {
    if (scr === 'title') document.body.dataset.state = 'title';
    else if (over) document.body.dataset.state = 'gameover';
    else if (paused) document.body.dataset.state = 'paused';
    else document.body.dataset.state = 'playing';
  }, []);

  const initDemoBattle = useCallback((f: FactionId) => {
    const sim = new BattleSimulation({
      playerFaction: f,
      difficulty: 'normal',
      isDemo: true,
      planetHue: f === 'thanaric' ? 18 : 202,
      nebulaTint: f === 'thanaric' ? 'rgba(182, 56, 38, 0.16)' : 'rgba(56, 152, 212, 0.16)',
    });
    sim.setupSkirmish();
    // Bring ships closer so live title skirmish looks cinematic immediately
    for (const s of sim.ships) {
      if (UNITS[s.unitId].shipClass === 'base') continue;
      s.x = WORLD_W / 2 + (s.x - WORLD_W / 2) * 0.26;
      s.y = WORLD_H / 2 + (s.y - WORLD_H / 2) * 0.55;
      s.order = 'attack';
      s.orderX = WORLD_W / 2;
      s.orderY = WORLD_H / 2;
    }
    simRef.current = sim;
    renderer3dRef.current?.clearDynamicShips();
    renderer3dRef.current?.setCameraPose(WORLD_W / 2 - 240, WORLD_H / 2, 1280, 0.72, -0.35);
    setIsTopDown(false);
  }, []);

  const runSceneTransition = useCallback(
    (label: string, nextScreen: GameScreen, work: (report: (pct: number) => void) => void) => {
      const tipIdx = tipCounterRef.current++;
      setLoading({ visible: true, progress: 12, label, tipIndex: tipIdx });
      setSceneSwitches((n) => n + 1);
      // Use a single animation frame boundary so React paints the real loading screen while GPU teardown/build executes (no artificial delay)
      requestAnimationFrame(() => {
        setLoading({ visible: true, progress: 42, label, tipIndex: tipIdx });
        work((pct) => setLoading({ visible: true, progress: pct, label, tipIndex: tipIdx }));
        setLoading({ visible: true, progress: 88, label, tipIndex: tipIdx });
        setScreen(nextScreen);
        requestAnimationFrame(() => {
          setLoading({ visible: false, progress: 100, label, tipIndex: tipIdx });
        });
      });
    },
    []
  );

  const startSkirmish = useCallback((f = faction, d = difficulty) => {
    runSceneTransition('Erebus Skirmish Zone', 'battle', (report) => {
      const sim = new BattleSimulation({
        playerFaction: f,
        difficulty: d,
        sectorName: 'Erebus Skirmish Zone',
        planetHue: f === 'thanaric' ? 18 : 204,
        nebulaTint: f === 'thanaric' ? 'rgba(182, 56, 38, 0.16)' : 'rgba(56, 138, 198, 0.16)',
      });
      sim.setupSkirmish();
      report(68);
      simRef.current = sim;
      tacticalAIRef.current.setPersonality(Math.random() < 0.5 ? 'aggressive' : 'cautious');
      renderer3dRef.current?.clearDynamicShips();
      renderer3dRef.current?.setCameraPose(1420, WORLD_H / 2, 1650, 0.88, -0.2);
      setIsTopDown(false);
      setBattleOver(false);
      setShowDebug(false);
      setActiveOrderMode(null);
      activeOrderModeRef.current = null;
      dirtyRef.current = true;
      pushHudSnapshot(sim);
      syncBodyState('battle', false, false);
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    });
  }, [faction, difficulty, pushHudSnapshot, runSceneTransition, syncBodyState]);

  const startCampaign = useCallback((existing?: CampaignState) => {
    runSceneTransition('Erebus Star System', 'galaxy', (report) => {
      const c = existing ?? createInitialCampaign(faction, difficulty);
      campaignRef.current = c;
      report(65);
      setFaction(c.playerFaction);
      setDifficulty(c.difficulty);
      setCampaignWinner(c.winner);
      setCampaignPaused(false);
      setBattleOver(false);
      saveCampaignToStorage(c);
      setHasSave(true);
      syncBodyState('galaxy', false, false);
      setCampaignTick((t) => t + 1);
    });
  }, [faction, difficulty, runSceneTransition, syncBodyState]);

  const launchCampaignBattle = useCallback((sectorId: string) => {
    const c = campaignRef.current;
    if (!c) return;
    runSceneTransition(`Orbiting ${c.sectors[sectorId] ? sectorId.replace(/_/g, ' ') : 'Sector'}`, 'battle', (report) => {
      const sim = buildBattleForSector(c, sectorId);
      report(68);
      simRef.current = sim;
      tacticalAIRef.current.setPersonality(c.aiPersonality ?? 'cautious');
      renderer3dRef.current?.clearDynamicShips();
      renderer3dRef.current?.setCameraPose(1420, WORLD_H / 2, 1650, 0.88, -0.2);
      setIsTopDown(false);
      setBattleOver(false);
      setShowDebug(false);
      setActiveOrderMode(null);
      activeOrderModeRef.current = null;
      dirtyRef.current = true;
      pushHudSnapshot(sim);
      syncBodyState('battle', false, false);
    });
  }, [pushHudSnapshot, runSceneTransition, syncBodyState]);

  const screenToWorld = useCallback((clientX: number, clientY: number) => {
    if (!renderer3dRef.current) return { x: WORLD_W / 2, y: WORLD_H / 2 };
    return renderer3dRef.current.screenToWorld(clientX, clientY);
  }, []);

  // Boot 3D battlefield renderer + demo battle + handle ?autostart=1
  useEffect(() => {
    minimapRendererRef.current = new BattleRenderer();
    initDemoBattle(faction);

    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1') {
      startSkirmish(faction, difficulty);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Mount / dispose BattleRenderer3D when visible on title or battle screen (saves WebGL contexts!)
  useEffect(() => {
    const needs3d = screen === 'title' || screen === 'battle';
    if (!needs3d) {
      if (renderer3dRef.current) {
        renderer3dRef.current.dispose();
        renderer3dRef.current = null;
      }
      return;
    }
    const el = battleMountRef.current;
    if (!el || renderer3dRef.current) return;
    const r3d = new BattleRenderer3D(el, qualityRef.current);
    renderer3dRef.current = r3d;
    const sim = simRef.current;
    if (sim && screen === 'battle') {
      r3d.setCameraPose(1420, WORLD_H / 2, 1650, 0.88, -0.2);
    } else if (sim) {
      r3d.setCameraPose(WORLD_W / 2 - 240, WORLD_H / 2, 1280, 0.72, -0.35);
    }
    dirtyRef.current = true;
  }, [screen]);

  useEffect(() => {
    return () => {
      renderer3dRef.current?.dispose();
      renderer3dRef.current = null;
    };
  }, []);

  // Main 60Hz requestAnimationFrame loop outside React state (with afterDraw pacing on software GL)
  useEffect(() => {
    let raf = 0;
    let disposed = false;
    let lastTime = performance.now();
    let hudTimer = 0;
    let campaignUiTimer = 0;
    const timers: number[] = [];

    const scheduleNext = (didDraw3d: boolean) => {
      if (disposed) return;
      const r3d = renderer3dRef.current;
      if (didDraw3d && r3d?.isSoftwareGl) {
        afterDraw(
          (r3d as unknown as { renderer: import('three').WebGLRenderer }).renderer,
          () => {
            if (!disposed) raf = requestAnimationFrame(frame);
          },
          (id) => timers.push(id)
        );
      } else {
        raf = requestAnimationFrame(frame);
      }
    };

    const frame = (now: number) => {
      if (disposed) return;
      const rawDt = Math.max(0, Math.min(0.05, (now - lastTime) / 1000));
      lastTime = now;

      // Lightweight FPS & JS heap sampling (~2 Hz)
      fpsFramesRef.current++;
      const sinceSample = now - fpsLastSampleRef.current;
      if (sinceSample >= 500) {
        const sampledFps = (fpsFramesRef.current * 1000) / Math.max(1, sinceSample);
        fpsFramesRef.current = 0;
        fpsLastSampleRef.current = now;
        setFps(sampledFps);
        setMemoryMb(readMemoryMB());
      }

      const curScreen = screenRef.current;
      let drew3d = false;

      // Strategic campaign ticking when on Galaxy Map (paused during battles/gallery/title!)
      if (curScreen === 'galaxy' && campaignRef.current && !campaignPausedRef.current && !showTutorialRef.current) {
        const c = campaignRef.current;
        const scaledDt = rawDt * (c.speed ?? 1);
        strategicAIRef.current.update(c, scaledDt);
        const res = stepCampaign(c, scaledDt);
        if (c.pendingBattleSectorId) {
          launchCampaignBattle(c.pendingBattleSectorId);
        } else if (c.winner) {
          setCampaignWinner(c.winner);
          setCampaignTick((t) => t + 1);
          syncBodyState('galaxy', false, true);
        } else {
          campaignUiTimer += rawDt;
          if (campaignUiTimer >= 0.25 || res.autoSaved) {
            campaignUiTimer = 0;
            setCampaignTick((t) => t + 1);
          }
        }
      }

      // Battlefield / Title demo 3D simulation
      const sim = simRef.current;
      const r3d = renderer3dRef.current;
      if (sim && r3d && (curScreen === 'title' || curScreen === 'battle')) {
        // Camera keyboard pan in active battle
        let cameraMoved = false;
        if (curScreen === 'battle' && !showTutorialRef.current) {
          const prevX = r3d.targetX;
          const prevZ = r3d.targetZ;
          const panSpd = Math.max(580, r3d.distance * 0.85) * rawDt;
          let rDelta = 0;
          let fDelta = 0;
          if (keysRef.current.has('KeyW') || keysRef.current.has('ArrowUp')) fDelta += panSpd;
          if (keysRef.current.has('KeyS') || keysRef.current.has('ArrowDown')) fDelta -= panSpd;
          if (keysRef.current.has('ArrowLeft') || keysRef.current.has('KeyA')) rDelta -= panSpd;
          if (keysRef.current.has('ArrowRight') || keysRef.current.has('KeyD')) rDelta += panSpd;
          if (rDelta !== 0 || fDelta !== 0) {
            r3d.panByScreenAxes(rDelta, fDelta);
          }
          cameraMoved = r3d.targetX !== prevX || r3d.targetZ !== prevZ;
        }

        // Slow cinematic 3D orbit drift on title screen
        if (curScreen === 'title') {
          r3d.setCameraPose(
            WORLD_W / 2 - 240 + Math.sin(now * 0.00018) * 140,
            WORLD_H / 2 + Math.cos(now * 0.00014) * 70,
            1280,
            0.66,
            -0.35 + Math.sin(now * 0.0001) * 0.45
          );
          if (sim.ships.filter((s) => !UNITS[s.unitId].isStarfighter).length < 5) {
            initDemoBattle(sim.playerFaction);
          }
        }

        if (curScreen === 'battle') {
          tacticalAIRef.current.update(sim, rawDt);
        }
        sim.step(rawDt);

        const shouldDraw =
          curScreen === 'title' ||
          !sim.paused ||
          dirtyRef.current ||
          cameraMoved ||
          Boolean(dragRef.current?.active) ||
          Boolean(rightDragRef.current?.active);

        if (shouldDraw) {
          dirtyRef.current = false;
          const drag = dragRef.current?.active
            ? { x1: dragRef.current.x1, y1: dragRef.current.y1, x2: dragRef.current.x2, y2: dragRef.current.y2 }
            : null;
          r3d.render(sim, rawDt, drag);
          drew3d = true;

          // Minimap render in battle
          if (curScreen === 'battle' && minimapRef.current && minimapRendererRef.current) {
            const mctx = minimapRef.current.getContext('2d');
            if (mctx) {
              const vp = r3d.getMinimapViewport();
              const approxZoom = (minimapRef.current.width > 0 ? window.innerWidth / Math.max(1, vp.vw) : 0.72);
              minimapRendererRef.current.renderMinimap(
                mctx,
                minimapRef.current.width,
                minimapRef.current.height,
                sim,
                { x: vp.cx, y: vp.cy, zoom: approxZoom },
                window.innerWidth,
                window.innerHeight
              );
            }
          }
        }

        // Throttled HUD snapshot push (~7 Hz)
        if (curScreen === 'battle') {
          hudTimer += rawDt;
          if (hudTimer >= 0.14) {
            hudTimer = 0;
            pushHudSnapshot(sim);
            if (sim.winner) {
              setBattleOver(true);
              syncBodyState('battle', false, true);
            }
          }
        }
      }

      scheduleNext(drew3d);
    };

    raf = requestAnimationFrame(frame);
    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      timers.forEach((id) => window.clearTimeout(id));
    };
  }, [initDemoBattle, launchCampaignBattle, pushHudSnapshot, syncBodyState]);

  // Global keyboard bindings
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      keysRef.current.add(e.code);

      if (e.code === 'F3') {
        e.preventDefault();
        setShowTelemetry((v) => !v);
        return;
      }

      if (screenRef.current === 'title' && (e.code === 'Enter' || e.code === 'Space')) {
        e.preventDefault();
        audio.unlock();
        startCampaign();
        return;
      }

      if (screenRef.current !== 'battle') return;
      const sim = simRef.current;
      if (!sim) return;

      if (e.code === 'Space') {
        e.preventDefault();
        sim.paused = !sim.paused;
        dirtyRef.current = true;
        pushHudSnapshot(sim);
        syncBodyState('battle', sim.paused, Boolean(sim.winner));
      } else if (e.code === 'KeyF') {
        const sel = sim.getSelectedShips();
        if (sel.length > 0 && renderer3dRef.current) {
          renderer3dRef.current.focusOnShips(sel);
          dirtyRef.current = true;
        }
      } else if (e.code === 'Escape') {
        setActiveOrderMode(null);
      } else if (e.code.startsWith('Digit')) {
        const num = Number(e.code.replace('Digit', ''));
        if (num >= 1 && num <= 9) {
          if (e.ctrlKey || e.metaKey) {
            e.preventDefault();
            sim.saveControlGroup(num);
            dirtyRef.current = true;
            pushHudSnapshot(sim);
          } else if (e.shiftKey) {
            e.preventDefault();
            sim.recallControlGroup(num);
            dirtyRef.current = true;
            pushHudSnapshot(sim);
          } else {
            // 1-9 tactical commands (keeps WASD strictly for camera panning)
            if (num === 1) {
              if (sim.getSelectedShips().length > 0) setActiveOrderMode('move');
            } else if (num === 2) {
              if (sim.getSelectedShips().length > 0) setActiveOrderMode('attack');
            } else if (num === 3) {
              const sel = sim.getSelectedShips();
              if (sel.length > 0) {
                const avgX = sel.reduce((a, s) => a + s.x, 0) / sel.length;
                const avgY = sel.reduce((a, s) => a + s.y, 0) / sel.length;
                sim.issueOrder('defend', avgX, avgY);
                setActiveOrderMode(null);
              }
            } else if (num === 4) {
              if (sim.getSelectedShips().length > 0) setActiveOrderMode('escort');
            } else if (num === 5) {
              const base = sim.ships.find((s) => s.faction === sim.playerFaction && UNITS[s.unitId].shipClass === 'base');
              sim.issueOrder('retreat', base?.x ?? 260, base?.y ?? WORLD_H / 2);
              setActiveOrderMode(null);
            } else if (num === 6) {
              for (const s of sim.getSelectedShips()) {
                if (s.hangars.length === 0) continue;
                if (s.fightersRecalled) sim.launchAllWings(s);
                else sim.recallAllWings(s);
              }
            } else if (num === 7) {
              const sel = sim.getSelectedShips();
              sim.setFormation('line_of_battle', sel.length > 0 ? sel : undefined);
            } else if (num === 8) {
              const sel = sim.getSelectedShips();
              sim.setFormation('wedge', sel.length > 0 ? sel : undefined);
            } else if (num === 9) {
              const sel = sim.getSelectedShips();
              sim.setFormation('screen', sel.length > 0 ? sel : undefined);
            }
            dirtyRef.current = true;
            pushHudSnapshot(sim);
          }
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.code);
    };

    const clearHeld = () => {
      keysRef.current.clear();
      dragRef.current = null;
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', clearHeld);
    document.addEventListener('visibilitychange', clearHeld);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', clearHeld);
      document.removeEventListener('visibilitychange', clearHeld);
    };
  }, [pushHudSnapshot, startCampaign, syncBodyState]);

  // 3D Viewport pointer handlers (Left-drag select; Right-drag rotates camera; Quick right-click orders!)
  const handleViewportMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (screen !== 'battle') return;
    audio.unlock();
    const sim = simRef.current;
    if (!sim) return;

    const world = screenToWorld(e.clientX, e.clientY);

    if (e.button === 0) {
      if (activeOrderMode === 'attack' || activeOrderMode === 'escort' || activeOrderMode === 'move') {
        const target = sim.ships.find(
          (s) => s.dyingTimer <= 0 && Math.hypot(s.x - world.x, s.y - world.y) <= UNITS[s.unitId].radius + 18
        );
        if (activeOrderMode === 'attack' && target && target.faction !== sim.playerFaction) {
          sim.issueOrder('attack', target.x, target.y, target.id);
        } else if (activeOrderMode === 'escort' && target && target.faction === sim.playerFaction) {
          sim.issueOrder('escort', target.x, target.y, target.id);
        } else {
          sim.issueOrder(activeOrderMode === 'attack' ? 'attack' : 'move', world.x, world.y);
        }
        setActiveOrderMode(null);
        dirtyRef.current = true;
        return;
      }

      dragRef.current = {
        active: true,
        x1: e.clientX,
        y1: e.clientY,
        x2: e.clientX,
        y2: e.clientY,
      };
    } else if (e.button === 2) {
      rightDragRef.current = {
        active: true,
        startX: e.clientX,
        startY: e.clientY,
        lastX: e.clientX,
        lastY: e.clientY,
        moved: false,
      };
    }
  };

  const handleViewportMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (dragRef.current?.active) {
      dragRef.current.x2 = e.clientX;
      dragRef.current.y2 = e.clientY;
    }
    if (rightDragRef.current?.active && renderer3dRef.current) {
      const rd = rightDragRef.current;
      const dx = e.clientX - rd.lastX;
      const dy = e.clientY - rd.lastY;
      rd.lastX = e.clientX;
      rd.lastY = e.clientY;
      if (Math.hypot(e.clientX - rd.startX, e.clientY - rd.startY) > 6) {
        rd.moved = true;
        renderer3dRef.current.rotateBy(dx * 0.006, dy * 0.005);
        setIsTopDown(false);
        dirtyRef.current = true;
      }
    }
  };

  const handleViewportMouseUp = (e: React.MouseEvent<HTMLDivElement>) => {
    if (screen !== 'battle') return;
    const sim = simRef.current;

    if (e.button === 2 && rightDragRef.current?.active) {
      const rd = rightDragRef.current;
      rightDragRef.current = null;
      if (!rd.moved && sim) {
        const world = screenToWorld(e.clientX, e.clientY);
        const target = sim.ships.find(
          (s) =>
            s.dyingTimer <= 0 &&
            (s.detected || sim.revealAll) &&
            Math.hypot(s.x - world.x, s.y - world.y) <= UNITS[s.unitId].radius + 18
        );
        if (target && target.faction !== sim.playerFaction) {
          sim.issueOrder('attack', target.x, target.y, target.id);
        } else {
          sim.issueOrder('move', world.x, world.y);
        }
        setActiveOrderMode(null);
        dirtyRef.current = true;
      }
      return;
    }

    if (!dragRef.current?.active || !sim) return;
    const d = dragRef.current;
    dragRef.current = null;

    const dist = Math.hypot(d.x2 - d.x1, d.y2 - d.y1);
    if (dist < 6) {
      const w = screenToWorld(e.clientX, e.clientY);
      sim.selectAtPoint(w.x, w.y, e.shiftKey);
    } else {
      const p1 = screenToWorld(d.x1, d.y1);
      const p2 = screenToWorld(d.x2, d.y2);
      sim.selectInRect(p1.x, p1.y, p2.x, p2.y, e.shiftKey);
    }
    dirtyRef.current = true;
    pushHudSnapshot(sim);
  };

  const handleViewportWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (screen !== 'battle' || !renderer3dRef.current) return;
    const factor = e.deltaY > 0 ? 1.1 : 0.9;
    renderer3dRef.current.zoomBy(factor);
    dirtyRef.current = true;
  };

  const handleMinimapInteract = (nx: number, ny: number, isRightClick: boolean) => {
    const wx = nx * WORLD_W;
    const wy = ny * WORLD_H;
    if (isRightClick && simRef.current) {
      simRef.current.issueOrder('move', wx, wy);
    } else if (renderer3dRef.current) {
      renderer3dRef.current.setCameraPose(wx, wy);
    }
    dirtyRef.current = true;
  };

  const handleSpawnUnit = (unitId: string, spawnFaction: FactionId) => {
    const sim = simRef.current;
    if (!sim) return;
    const offset = spawnFaction === sim.playerFaction ? -140 : 140;
    const cx = renderer3dRef.current?.targetX ?? WORLD_W / 2;
    const cz = renderer3dRef.current?.targetZ ?? WORLD_H / 2;
    const sx = Math.max(100, Math.min(WORLD_W - 100, cx + offset + (Math.random() - 0.5) * 90));
    const sy = Math.max(100, Math.min(WORLD_H - 100, cz + (Math.random() - 0.5) * 90));
    sim.spawnShip(unitId, spawnFaction, sx, sy, spawnFaction === sim.playerFaction ? 0 : Math.PI);
    dirtyRef.current = true;
    pushHudSnapshot(sim);
  };

  const handleExitBattle = () => {
    const sim = simRef.current;
    const c = campaignRef.current;
    if (sim?.sectorId && c) {
      // Retreating mid-battle returns to exact galaxy map & camera state
      c.pendingBattleSectorId = null;
      runSceneTransition('Erebus Star System', 'galaxy', () => {
        syncBodyState('galaxy', false, false);
        setCampaignTick((t) => t + 1);
      });
    } else {
      runSceneTransition('Main Menu', 'title', () => {
        syncBodyState('title', false, false);
        initDemoBattle(faction);
      });
    }
  };

  const handleBattleEndPrimary = () => {
    const sim = simRef.current;
    const c = campaignRef.current;
    if (sim?.sectorId && c) {
      const summary = sim.getSummary();
      if (summary) {
        applyBattleResultToCampaign(c, sim.sectorId, summary);
      }
      setBattleOver(false);
      setHasSave(true);
      setScreen('galaxy');
      syncBodyState('galaxy', false, Boolean(c.winner));
      setCampaignWinner(c.winner);
      setCampaignTick((t) => t + 1);
    } else {
      startSkirmish(faction, difficulty);
    }
  };

  const simSummary = battleOver ? simRef.current?.getSummary() : null;

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#06090f]">
      {/* Isolated 3D Battlefield Viewport */}
      <div
        ref={battleMountRef}
        className="fixed inset-0 w-full h-full block"
        onMouseDown={handleViewportMouseDown}
        onMouseMove={handleViewportMouseMove}
        onMouseUp={handleViewportMouseUp}
        onWheel={handleViewportWheel}
        onContextMenu={(e) => e.preventDefault()}
      />

      {/* Title Screen */}
      {screen === 'title' && (
        <TitleScreen
          faction={faction}
          difficulty={difficulty}
          hasSave={hasSave}
          onFactionChange={(f) => {
            setFaction(f);
            initDemoBattle(f);
          }}
          onDifficultyChange={setDifficulty}
          onStartSkirmish={() => startSkirmish(faction, difficulty)}
          onStartCampaign={() => startCampaign()}
          onContinueCampaign={() => {
            const loaded = loadCampaignFromStorage();
            if (loaded) startCampaign(loaded);
          }}
          onOpenGallery={() => {
            setPrevScreenBeforeGallery('title');
            runSceneTransition('Fleet Archive', 'gallery', () => {});
          }}
        />
      )}

      {/* Galaxy Strategic Campaign Map */}
      {screen === 'galaxy' && campaignRef.current && (
        <GalaxyView
          campaign={campaignRef.current}
          paused={campaignPaused}
          muted={muted}
          showTelemetry={showTelemetry}
          onToggleTelemetry={() => setShowTelemetry((v) => !v)}
          onTogglePause={() => setCampaignPaused((p) => !p)}
          onSetSpeed={(spd) => {
            if (campaignRef.current) {
              campaignRef.current.speed = spd;
              setCampaignPaused(false);
              setCampaignTick((t) => t + 1);
            }
          }}
          onToggleMute={() => setMuted(audio.toggleMute())}
          onOpenTutorial={() => setShowTutorial(true)}
          onOpenGraphics={() => setShowGraphics(true)}
          onOpenGallery={() => {
            setPrevScreenBeforeGallery('galaxy');
            runSceneTransition('Fleet Archive', 'gallery', () => {});
          }}
          onReturnTitle={() => {
            runSceneTransition('Main Menu', 'title', () => {
              syncBodyState('title', false, false);
              initDemoBattle(faction);
            });
          }}
          onCampaignChange={() => setCampaignTick((t) => t + 1)}
        />
      )}

      {/* Active Tactical Battle HUD */}
      {screen === 'battle' && (
        <BattleHUD
          snap={hudSnap}
          playerFaction={faction}
          muted={muted}
          showDebug={showDebug}
          isCampaign={Boolean(simRef.current?.sectorId)}
          isTopDown={isTopDown}
          quality={quality}
          minimapRef={minimapRef}
          onMinimapInteract={handleMinimapInteract}
          onSetOrderMode={(m) => setActiveOrderMode((cur) => (cur === m ? null : m))}
          onQuickOrder={(o) => {
            const sim = simRef.current;
            if (!sim) return;
            if (o === 'retreat') {
              const base = sim.ships.find((s) => s.faction === sim.playerFaction && UNITS[s.unitId].shipClass === 'base');
              sim.issueOrder('retreat', base?.x ?? 260, base?.y ?? WORLD_H / 2);
            } else {
              const sel = sim.getSelectedShips();
              if (sel.length > 0) {
                const avgX = sel.reduce((a, s) => a + s.x, 0) / sel.length;
                const avgY = sel.reduce((a, s) => a + s.y, 0) / sel.length;
                sim.issueOrder(o, avgX, avgY);
              }
            }
            setActiveOrderMode(null);
            dirtyRef.current = true;
            pushHudSnapshot(sim);
          }}
          onSetFormation={(fmt) => {
            const sim = simRef.current;
            if (!sim) return;
            const sel = sim.getSelectedShips();
            sim.setFormation(fmt, sel.length > 0 ? sel : undefined);
            dirtyRef.current = true;
            pushHudSnapshot(sim);
          }}
          onToggleFighters={() => {
            const sim = simRef.current;
            if (!sim) return;
            for (const s of sim.getSelectedShips()) {
              if (s.hangars.length === 0) continue;
              if (s.fightersRecalled) sim.launchAllWings(s);
              else sim.recallAllWings(s);
            }
            dirtyRef.current = true;
            pushHudSnapshot(sim);
          }}
          onTogglePause={() => {
            if (!simRef.current) return;
            simRef.current.paused = !simRef.current.paused;
            dirtyRef.current = true;
            pushHudSnapshot(simRef.current);
            syncBodyState('battle', simRef.current.paused, Boolean(simRef.current.winner));
          }}
          onSetSpeed={(spd) => {
            if (!simRef.current) return;
            simRef.current.speed = spd;
            simRef.current.paused = false;
            dirtyRef.current = true;
            pushHudSnapshot(simRef.current);
            syncBodyState('battle', false, Boolean(simRef.current.winner));
          }}
          onToggleTopDown={() => {
            if (!renderer3dRef.current) return;
            const next = renderer3dRef.current.toggleTopDown();
            setIsTopDown(next);
            dirtyRef.current = true;
          }}
          onFocusSelected={() => {
            const sim = simRef.current;
            if (!sim || !renderer3dRef.current) return;
            const sel = sim.getSelectedShips();
            if (sel.length > 0) {
              renderer3dRef.current.focusOnShips(sel);
            } else {
              const allied = sim.ships.filter((s) => s.faction === sim.playerFaction && s.dyingTimer <= 0 && !UNITS[s.unitId].isStarfighter);
              if (allied.length > 0) renderer3dRef.current.focusOnShips(allied.slice(0, 4));
            }
            dirtyRef.current = true;
          }}
          onSetQuality={(q) => {
            setQuality(q);
            saveQuality(q);
            renderer3dRef.current?.setQuality(q);
            dirtyRef.current = true;
          }}
          onToggleMute={() => setMuted(audio.toggleMute())}
          onToggleDebug={() => setShowDebug((d) => !d)}
          showTelemetry={showTelemetry}
          onToggleTelemetry={() => setShowTelemetry((v) => !v)}
          onAutoResolve={() => {
            const sim = simRef.current;
            if (!sim) return;
            const win = sim.autoResolve();
            if (win) {
              setBattleOver(true);
              pushHudSnapshot(sim);
              syncBodyState('battle', false, true);
            }
          }}
          onOpenTutorial={() => setShowTutorial(true)}
          onOpenGraphics={() => setShowGraphics(true)}
          onRecallGroup={(n) => {
            if (!simRef.current) return;
            simRef.current.recallControlGroup(n);
            dirtyRef.current = true;
            pushHudSnapshot(simRef.current);
          }}
          onSpawnUnit={handleSpawnUnit}
          onToggleReveal={() => {
            if (!simRef.current) return;
            simRef.current.revealAll = !simRef.current.revealAll;
            dirtyRef.current = true;
            pushHudSnapshot(simRef.current);
          }}
          onRechargeShields={() => {
            if (!simRef.current) return;
            for (const s of simRef.current.ships) {
              if (s.faction === simRef.current.playerFaction) s.shield = s.maxShield;
            }
            dirtyRef.current = true;
            pushHudSnapshot(simRef.current);
          }}
          onExitBattle={handleExitBattle}
        />
      )}

      {/* Ship Gallery */}
      {screen === 'gallery' && (
        <ShipGallery
          onBack={() =>
            runSceneTransition(
              prevScreenBeforeGallery === 'galaxy' ? 'Erebus Star System' : 'Main Menu',
              prevScreenBeforeGallery,
              () => {}
            )
          }
        />
      )}

      {/* Real-progress Scene Loading Overlay */}
      <LoadingOverlay
        visible={loading.visible}
        progress={loading.progress}
        label={loading.label}
        tipIndex={loading.tipIndex}
      />

      {/* Debug Telemetry & AI Plans Overlay (F3) */}
      <DebugOverlay
        visible={showTelemetry}
        fps={fps}
        memoryMb={memoryMb}
        activeScene={screen}
        sceneSwitches={sceneSwitches}
        strategicAI={screen === 'galaxy' || campaignRef.current ? strategicAIRef.current.getDebugInfo() : null}
        tacticalAI={screen === 'battle' ? tacticalAIRef.current.getDebugInfo() : null}
        align={screen === 'galaxy' ? 'left' : 'right'}
        onClose={() => setShowTelemetry(false)}
      />

      {/* Tutorial Modal */}
      {showTutorial && <TutorialModal onClose={() => setShowTutorial(false)} />}

      {/* Graphics & Post-Processing Modal */}
      <GraphicsSettingsModal
        open={showGraphics}
        onClose={() => setShowGraphics(false)}
        onQualityPreset={(q) => {
          setQuality(q);
          saveQuality(q);
          renderer3dRef.current?.setQuality(q);
          dirtyRef.current = true;
        }}
      />

      {/* Battle Over Modal */}
      {screen === 'battle' && simSummary && (
        <GameOverModal
          winner={simSummary.winner}
          playerFaction={faction}
          duration={simSummary.duration}
          destroyed={simSummary.shipsDestroyed[faction]}
          lost={simSummary.shipsLost[faction]}
          isCampaignBattle={Boolean(simRef.current?.sectorId)}
          onPrimaryAction={handleBattleEndPrimary}
          onReturnTitle={() => {
            setBattleOver(false);
            setScreen('title');
            syncBodyState('title', false, false);
            initDemoBattle(faction);
          }}
        />
      )}

      {/* Campaign Victory/Defeat Modal */}
      {screen === 'galaxy' && campaignWinner && campaignRef.current && (
        <GameOverModal
          winner={campaignWinner}
          playerFaction={campaignRef.current.playerFaction}
          duration={campaignRef.current.elapsedTime}
          destroyed={campaignRef.current.enemiesDestroyed}
          lost={campaignRef.current.shipsLost}
          isCampaignEnd={true}
          onPrimaryAction={() => startCampaign()}
          onReturnTitle={() => {
            setCampaignWinner(null);
            setScreen('title');
            syncBodyState('title', false, false);
            initDemoBattle(faction);
          }}
        />
      )}
    </div>
  );
}
