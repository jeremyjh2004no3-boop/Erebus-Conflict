import type { FactionId, ShipClass } from './types';

/**
 * SINGLE SOURCE OF TRUTH FOR BATTLE PACING, DURABILITY, AMMO, SIEGE WAVES, AND AUTO-RESOLVE.
 * Target durations at 1x speed:
 *  - Skirmish: 5 to 8 minutes (300..480s)
 *  - Fleet battle: 10 to 18 minutes (600..1080s)
 *  - Major siege: 20 to 30 minutes (1200..1800s)
 */
export const BATTLE_CONFIG = {
  /** Target duration bands (seconds at 1x speed). */
  targets: {
    skirmish: { minSec: 300, maxSec: 480 },
    fleet: { minSec: 600, maxSec: 1080 },
    siege: { minSec: 1200, maxSec: 1800 },
  },

  /**
   * Incoming damage multiplier against each target ship class.
   * Heavy reduction against capitals so equal capital ships take ~3-5 minutes 1v1,
   * while small craft (fighters/corvettes) still die quickly.
   */
  incomingDamageMultByClass: {
    fighter: 1.0,
    corvette: 0.92,
    frigate: 0.56,
    cruiser: 0.34,
    capital: 0.16,
    structure: 0.14,
    base: 0.11,
  } as Record<ShipClass, number>,

  /** Extra multiplier on shields/armor/hull pools for large hulls to reinforce long naval duels. */
  poolScaleByClass: {
    fighter: 1.0,
    corvette: 1.0,
    frigate: 1.25,
    cruiser: 1.55,
    capital: 2.15,
    structure: 2.3,
    base: 2.75,
  } as Record<ShipClass, number>,

  /** Staged damage thresholds (fraction of max hull remaining). */
  stagedDamage: {
    enginesDisableAtHullRatio: 0.58,
    weaponsDisableAtHullRatio: 0.36,
    engineHitDamageMult: 1.35,
  },

  /** Starting standoff distance multiplier so scouts and fighters make first contact. */
  startingFormationOffsetX: 2550, // places fleets ~5100 units apart on the 6800-wide battlefield

  /** Max starfighter squadrons / individual fighters allowed to swarm one target ship at once. */
  maxFightersAttackingPerShip: {
    fighter: 2,
    corvette: 3,
    frigate: 5,
    cruiser: 7,
    capital: 10,
    structure: 10,
    base: 14,
  } as Record<ShipClass, number>,

  /** Shield recovery boost when a ship pulls out of combat / retreats behind the line. */
  outOfLineShieldRegenDelay: 5.5,
  outOfLineShieldRegenMult: 2.4,

  /** Ammunition & Ordnance resupply (applies to missiles, torpedoes, gravity bombs, heavy salvos). */
  ammo: {
    defaultSalvosByClass: {
      fighter: 6,
      corvette: 8,
      frigate: 12,
      cruiser: 16,
      capital: 22,
      structure: 28,
      base: 40,
    } as Record<ShipClass, number>,
    resupplyRangeFromCarrierOrBase: 620,
    resupplyRatePerSec: 1.4, // ammo restored per sec near carrier/base/refinery
    slowSelfResupplyRate: 0.08, // slow ammo synthesis out of fire
  },

  /** Retreat rules. */
  retreat: {
    spoolTimeCapital: 5.5,
    spoolTimeSmall: 3.0,
    retreatEdgeMargin: 180,
    pursuitRiskEngineDmgMult: 1.45,
  },

  /** Siege reinforcement waves arriving from friendly neighboring worlds & moons. */
  reinforcements: {
    waveIntervalSec: 135, // every ~2.25 minutes in major siege
    maxWavesPerSide: 3,
    shipsPerWaveBase: 2,
    bonusPerFriendlyNeighbor: 1,
    bonusPerMoon: 0.5,
  },

  /** Battle speeds supported in UI. */
  speeds: [0.5, 1, 2, 4] as readonly number[],

  /** Auto-resolve threshold: ratio of power (either side >= ratio allows clean one-sided auto-resolve). */
  autoResolveRatio: 1.35,

  /** Planetary Siege (strategic map time in seconds). */
  siege: {
    neutralCaptureTime: 18, // brief hold, no siege for neutral planets
    baseDurationSec: 150, // 2.5 minutes base
    maxDurationSec: 360, // 6 minutes max for fortified Home Base
    defenseStationExtraSec: 45,
    homeBaseExtraSec: 120,
    recoveryRatePerSec: 0.32, // percentage points/sec when attacker leaves
    shipSpeedWeights: {
      fighter: 0,
      corvette: 0.12,
      frigate: 0.28,
      cruiser: 0.55,
      capital: 1.15,
      structure: 0,
      base: 0,
    } as Record<ShipClass, number>,
  },
} as const;

export type BattleKind = 'skirmish' | 'fleet' | 'siege';

export interface BattleLogEntry {
  id: string;
  timestamp: number;
  kind: BattleKind;
  sectorName: string;
  winner: FactionId;
  durationSec: number;
  playerLost: number;
  enemyLost: number;
  autoResolved?: boolean;
}

const LOG_KEY = 'erebus_battle_log_v1';

export function loadBattleLog(): BattleLogEntry[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(LOG_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr.slice(0, 40) : [];
  } catch {
    return [];
  }
}

export function appendBattleLog(entry: BattleLogEntry): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const prev = loadBattleLog();
    prev.unshift(entry);
    localStorage.setItem(LOG_KEY, JSON.stringify(prev.slice(0, 40)));
  } catch {
    // ignore storage quota errors
  }
}

export function clearBattleLog(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(LOG_KEY);
  } catch {
    // ignore
  }
}

export const LOADING_TIPS: readonly string[] = [
  'Pull battered capitals out of the firing line to regenerate shields before armor fails.',
  'Scouts spot distant enemies so your capital guns can open fire beyond their own sight range.',
  'Hostile worlds require a planetary siege after clearing defenders and defense stations.',
  'Raiding an enemy moon strips its bonus from the parent planet and slows their war effort.',
  'Use Line of Battle for broadsides, Wedge to break through, and Screen to guard carriers.',
  'Rear engine hits disable propulsion rapidly — watch your aft blind spot when retreating.',
  'Heavy warships shorten planetary sieges significantly compared to corvette raids.',
  'You can pause at any time during battle to issue formation orders and inspect fire arcs.',
  'Torpedoes and missiles use onboard ammunition; keep carriers nearby to resupply.',
  'Enemy Home Bases cannot be assaulted until you control at least one neighboring world.',
];
