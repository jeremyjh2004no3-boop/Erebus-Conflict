import type { FactionId, ShipClass, UnitDef } from './types';

/**
 * SINGLE SOURCE OF TRUTH FOR ALL EREBUS CONFLICT ECONOMY NUMBERS.
 * Tweak balance here — campaign rules, UI panels, Economy Debug Panel, and AI all read from this file.
 */
export const ECONOMY_CONFIG = {
  /** All credit income (sectors, structures, moons) is multiplied by this factor. */
  creditIncomeMultiplier: 0.5,

  /** Starting stockpiles for both factions (exact same rules for player & AI). */
  startingCredits: 720,
  startingAlloys: 240,

  /** Passive Alloy extraction per second from owned sectors by richness. */
  sectorAlloyIncome: {
    low: 1.4,
    medium: 2.6,
    high: 4.4,
  } as Record<'low' | 'medium' | 'high', number>,

  /** Structure credit (pre-halving base overridden explicitly) & alloy yields. */
  structures: {
    defense_station: { credits: 280, alloys: 45, buildTime: 18, incomeCredits: 0, incomeAlloys: 0, fleetCapBonus: 0, sensorBonus: 140, prodSpeedBonus: 0 },
    orbital_shipyard: { credits: 340, alloys: 85, buildTime: 24, incomeCredits: 0, incomeAlloys: 0, fleetCapBonus: 10, sensorBonus: 0, prodSpeedBonus: 0.25 },
    sensor_array: { credits: 200, alloys: 25, buildTime: 12, incomeCredits: 0, incomeAlloys: 0, fleetCapBonus: 0, sensorBonus: 340, prodSpeedBonus: 0 },
    mining_station: { credits: 240, alloys: 30, buildTime: 16, incomeCredits: 14, incomeAlloys: 2.4, fleetCapBonus: 0, sensorBonus: 0, prodSpeedBonus: 0 },
  },

  /** Fleet cap sources. */
  baseFleetCap: 20,
  fleetCapPerSector: 4,

  /** Ship cost multipliers applied to base UnitDef.cost. */
  costMultipliers: {
    capital: 2.5,
    cruiser: 1.5,
    frigate: 1.0,
    corvette: 1.0,
    fighter: 1.0,
    interceptor: 1.0,
    bomber: 1.0,
    base: 1.0,
    structure: 1.0,
  } as Record<ShipClass, number>,

  /** Base Alloy cost required to construct each ship class (small ships require 0). */
  alloyCostByClass: {
    capital: 160,
    cruiser: 48,
    frigate: 12,
    corvette: 0,
    fighter: 0,
    interceptor: 0,
    bomber: 0,
    base: 0,
    structure: 0,
  } as Record<ShipClass, number>,

  /** Specific Alloy cost overrides for flagship dreadnoughts & carriers. */
  alloyCostOverrides: {
    imperator: 340,
    xeraphen: 260,
    aurelius: 220,
    alpha: 240,
    zanshin: 250,
    revered: 190,
    victrix: 185,
    mars: 160,
    yongsa: 155,
    defiler: 140,
  } as Record<string, number>,

  /** Per-second credit upkeep by ship class. */
  upkeepPerSecond: {
    capital: 4.8,
    cruiser: 1.9,
    frigate: 0.75,
    corvette: 0.35,
    fighter: 0,
    interceptor: 0,
    bomber: 0,
    base: 0,
    structure: 0,
  } as Record<ShipClass, number>,

  /** Capital ship construction constraints. */
  capitalBuildTimeMin: 60,
  capitalBuildTimeMax: 150,
  maxConcurrentCapitalsPerFacility: 1,

  /** Unit IDs subject to +25% escalating cost per extra unit owned/queued. */
  escalatingUnitIds: ['aurelius', 'imperator', 'alpha', 'revered'] as readonly string[],
  escalatingStepMultiplier: 0.25,

  /** Fleet supply overrides to ensure capital ships consume substantially more cap. */
  supplyOverrides: {
    imperator: 14,
    xeraphen: 11,
    aurelius: 11,
    alpha: 11,
    zanshin: 11,
    revered: 9,
    victrix: 9,
    mars: 8,
    yongsa: 8,
    defiler: 7,
  } as Record<string, number>,

  /** Capturable Moon rules (Mount & Blade village-fief model). */
  moons: {
    captureTime: 10.0,
    unrestDuration: 45.0,
    unrestOutputMultiplier: 0.35,
    raidDuration: 6.0,
    raidCreditSteal: 135,
    raidAlloySteal: 32,
    raidIntegrityDamage: 48,
    integrityRecoveryPerSec: 1.4,
    militiaMax: 100,
    militiaRecoveryPerSec: 1.6,
    militiaUpgradeBonus: 45,
    upgradeCreditCost: 260,
    upgradeAlloyCost: 45,
    upgradeOutputMultiplier: 1.6,
    /** Raw (pre-halving) credit yield & secondary bonuses per moon type. */
    yields: {
      mining: { credits: 11, alloys: 2.5, fleetCap: 0, repairBonus: 0, prodSpeedBonus: 0, sensorBonus: 0 },
      habitat: { credits: 4, alloys: 0, fleetCap: 7, repairBonus: 0, prodSpeedBonus: 0, sensorBonus: 0 },
      refinery: { credits: 3.5, alloys: 0.6, fleetCap: 0, repairBonus: 0.35, prodSpeedBonus: 0, sensorBonus: 0 },
      listening_post: { credits: 3, alloys: 0, fleetCap: 0, repairBonus: 0, prodSpeedBonus: 0, sensorBonus: 240 },
      shipwright: { credits: 4, alloys: 0.4, fleetCap: 0, repairBonus: 0, prodSpeedBonus: 0.22, sensorBonus: 0 },
    },
  },

  /** Sector capture timer (seconds holding undefended planet). */
  sectorCaptureTime: 12.0,

  /** Distance-based hyperlane travel time constants (in world units). */
  travelBaseSeconds: 2.2,
  travelSecondsPerWorldUnit: 0.085,
  travelMinSeconds: 4.5,
  travelMaxSeconds: 22.0,
} as const;

export function isCapitalShip(unit: UnitDef): boolean {
  return unit.shipClass === 'capital';
}

export function isEscalatingUnit(unitId: string): boolean {
  return ECONOMY_CONFIG.escalatingUnitIds.includes(unitId);
}

export function getUnitFleetSupply(unit: UnitDef): number {
  return ECONOMY_CONFIG.supplyOverrides[unit.id] ?? unit.fleetSupply;
}

export function getUnitUpkeep(unit: UnitDef): number {
  const base = ECONOMY_CONFIG.upkeepPerSecond[unit.shipClass] ?? 0;
  if (unit.id === 'imperator' || unit.id === 'alpha') return Number((base * 1.25).toFixed(2));
  return base;
}

/**
 * Calculates effective Credits + Alloys cost applying:
 * - Capital 2.5x / Cruiser 1.5x / smaller 1.0x multipliers
 * - +25% escalating cost per extra carrier or dreadnought already owned or queued
 */
export function getUnitEffectiveCost(
  unit: UnitDef,
  existingOwnedAndQueuedCount = 0,
): { credits: number; alloys: number; escalationMult: number } {
  const classMult = ECONOMY_CONFIG.costMultipliers[unit.shipClass] ?? 1;
  const escalationMult = isEscalatingUnit(unit.id)
    ? 1 + Math.max(0, existingOwnedAndQueuedCount) * ECONOMY_CONFIG.escalatingStepMultiplier
    : 1;
  const credits = Math.round(unit.cost * classMult * escalationMult);
  const baseAlloys = ECONOMY_CONFIG.alloyCostOverrides[unit.id] ?? ECONOMY_CONFIG.alloyCostByClass[unit.shipClass] ?? 0;
  const alloys = Math.round(baseAlloys * escalationMult);
  return { credits, alloys, escalationMult };
}

/**
 * Calculates build time:
 * - Capital ships strictly take between 60 and 150 seconds (before shipyard speed bonuses).
 */
export function getUnitBuildTime(unit: UnitDef, productionMultiplier = 1): number {
  const mult = Math.max(0.4, productionMultiplier);
  if (isCapitalShip(unit)) {
    // Map existing capital buildTime (17..36) cleanly onto 60..150s
    const norm = Math.max(0, Math.min(1, (unit.buildTime - 17) / (36 - 17)));
    const baseCapTime =
      ECONOMY_CONFIG.capitalBuildTimeMin +
      norm * (ECONOMY_CONFIG.capitalBuildTimeMax - ECONOMY_CONFIG.capitalBuildTimeMin);
    return Math.max(ECONOMY_CONFIG.capitalBuildTimeMin, Math.min(ECONOMY_CONFIG.capitalBuildTimeMax, Math.round(baseCapTime / mult)));
  }
  return Math.max(3, Math.round(unit.buildTime / mult));
}

/**
 * Helper for Economy Debug Panel: computes seconds needed to afford a credit/alloy price.
 * Returns null if net income is <= 0 when a shortage remains.
 */
export function getTimeToAfford(
  currentCredits: number,
  currentAlloys: number,
  netCreditRate: number,
  alloyRate: number,
  costCredits: number,
  costAlloys: number,
): number | null {
  const needCredits = Math.max(0, costCredits - currentCredits);
  const needAlloys = Math.max(0, costAlloys - currentAlloys);
  if (needCredits <= 0 && needAlloys <= 0) return 0;
  if (needCredits > 0 && netCreditRate <= 0.01) return null;
  if (needAlloys > 0 && alloyRate <= 0.01) return null;
  const tCred = needCredits > 0 ? needCredits / netCreditRate : 0;
  const tAlloy = needAlloys > 0 ? needAlloys / alloyRate : 0;
  return Math.max(tCred, tAlloy);
}

/**
 * Computes halved credit yield from a raw value (used for sectors, structures, and moons).
 */
export function halveCredits(raw: number): number {
  return raw * ECONOMY_CONFIG.creditIncomeMultiplier;
}

export function getMoonYield(
  moonType: keyof typeof ECONOMY_CONFIG.moons.yields,
  upgraded: boolean,
  integrityRatio: number,
  unrestTimer: number,
  isRaidedOrEnemyHeld: boolean,
): { credits: number; alloys: number; fleetCap: number; repairBonus: number; prodSpeedBonus: number; sensorBonus: number } {
  if (isRaidedOrEnemyHeld) {
    return { credits: 0, alloys: 0, fleetCap: 0, repairBonus: 0, prodSpeedBonus: 0, sensorBonus: 0 };
  }
  const base = ECONOMY_CONFIG.moons.yields[moonType];
  const upgMult = upgraded ? ECONOMY_CONFIG.moons.upgradeOutputMultiplier : 1;
  const healthMult = Math.max(0.25, Math.min(1, integrityRatio));
  const unrestMult = unrestTimer > 0 ? ECONOMY_CONFIG.moons.unrestOutputMultiplier : 1;
  const factor = upgMult * healthMult * unrestMult;

  return {
    credits: halveCredits(base.credits) * factor,
    alloys: base.alloys * factor,
    fleetCap: Math.round(base.fleetCap * (upgraded ? 1.5 : 1) * (unrestTimer > 0 ? 0.5 : 1)),
    repairBonus: base.repairBonus * factor,
    prodSpeedBonus: base.prodSpeedBonus * factor,
    sensorBonus: Math.round(base.sensorBonus * factor),
  };
}

export function computeTravelDurationFromDistance(worldDistance: number): number {
  const raw = ECONOMY_CONFIG.travelBaseSeconds + worldDistance * ECONOMY_CONFIG.travelSecondsPerWorldUnit;
  return Math.max(ECONOMY_CONFIG.travelMinSeconds, Math.min(ECONOMY_CONFIG.travelMaxSeconds, Number(raw.toFixed(1))));
}

export function getFactionLabelShort(faction: FactionId): string {
  return faction === 'thanaric' ? 'Thanaric' : 'Vantex';
}
