import type {
  CampaignState,
  FactionId,
  ShipClass,
  UnitDef,
  WeaponDef,
} from '../data/types';
import {
  ECONOMY_CONFIG,
  getMoonYield,
  getUnitFleetSupply,
  getUnitUpkeep,
  halveCredits,
} from '../data/economyConfig';
import { BATTLE_CONFIG } from '../data/battleConfig';
import { GALAXY_SECTORS, SECTOR_BY_ID } from '../data/galaxy';
import { MOON_BY_ID, MOONS } from '../data/moons';
import { STRUCTURES } from '../data/structures';
import { UNITS } from '../data/units';

export const SHIELD_REGEN_DELAY = 6.0;
export const BASE_FLEET_CAP = ECONOMY_CONFIG.baseFleetCap;
export const TARGET_MARK_DAMAGE_MULT = 1.25;
export const COMMAND_AURA_FIRE_RATE_BONUS = 0.2;
export const SECTOR_CAPTURE_TIME = ECONOMY_CONFIG.sectorCaptureTime;

export interface DamageState {
  shield: number;
  armor: number;
  hull: number;
  timeSinceHit: number;
  subsystemEngine: number; // 0..100
  subsystemWeapon: number; // 0..100
  marked: boolean;
}

export interface DamageResult {
  shield: number;
  armor: number;
  hull: number;
  shieldDamage: number;
  armorDamage: number;
  hullDamage: number;
  evaded: boolean;
  subsystemEngine: number;
  subsystemWeapon: number;
  destroyed: boolean;
  hitLayer: 'shield' | 'armor' | 'hull' | 'evaded';
}

export interface FactionIncomeBreakdown {
  grossCredits: number;
  upkeep: number;
  netCredits: number;
  alloys: number;
  moonCredits: number;
  moonAlloys: number;
  repairBonus: number;
  prodSpeedBonus: number;
  sensorBonus: number;
}

/**
 * Pure damage application following Erebus Conflict rules:
 * 1. Evasion & tracking penalty (large weapons track small craft poorly)
 * 2. Target mark bonus (+25% damage when marked by Ghost / Hornet)
 * 3. Crossing the T / rear engine hit modifiers
 * 4. Order: Shield -> Armor -> Hull
 * 5. Weapon multipliers per layer (Ion x2 shield / x0.5 armor, Railgun x1.5 armor)
 * 6. Rear hits damage engines significantly harder
 */
export function applyDamage(
  target: DamageState,
  targetDef: UnitDef,
  weapon: WeaponDef,
  rawDamage: number,
  options: {
    accuracyRoll?: number; // 0..1 (deterministic for tests)
    damageBonus?: number; // research/aura/T-crossing multiplier, default 1
    disruptorHit?: boolean;
    rearHit?: boolean;
  } = {}
): DamageResult {
  const accuracyRoll = options.accuracyRoll ?? Math.random();
  const damageBonus = options.damageBonus ?? 1;

  // Hit chance based on weapon tracking vs target evasion
  const evasionPenalty = targetDef.evasion * (1 - weapon.tracking * 0.55);
  const trackingFactor = targetDef.isStarfighter
    ? Math.max(0.18, weapon.tracking)
    : Math.min(1, weapon.tracking + 0.35);
  const hitChance = Math.max(0.12, Math.min(0.98, trackingFactor * (1 - evasionPenalty)));

  if (accuracyRoll > hitChance) {
    return {
      shield: target.shield,
      armor: target.armor,
      hull: target.hull,
      shieldDamage: 0,
      armorDamage: 0,
      hullDamage: 0,
      evaded: true,
      subsystemEngine: target.subsystemEngine,
      subsystemWeapon: target.subsystemWeapon,
      destroyed: false,
      hitLayer: 'evaded',
    };
  }

  let remaining = rawDamage * damageBonus;
  if (target.marked) {
    remaining *= TARGET_MARK_DAMAGE_MULT;
  }
  if (options.rearHit && !targetDef.isStarfighter) {
    // Exposed stern takes extra damage past thinner rear armor
    remaining *= 1.18;
  }

  let shield = target.shield;
  let armor = target.armor;
  let hull = target.hull;
  let shieldDamage = 0;
  let armorDamage = 0;
  let hullDamage = 0;
  let hitLayer: DamageResult['hitLayer'] = 'hull';

  if (shield > 0) {
    const effShieldDmg = remaining * weapon.shieldMult;
    const absorbed = Math.min(shield, effShieldDmg);
    shield -= absorbed;
    shieldDamage = absorbed;
    remaining = effShieldDmg > absorbed && weapon.shieldMult > 0
      ? (effShieldDmg - absorbed) / weapon.shieldMult
      : 0;
    hitLayer = 'shield';
  }

  if (remaining > 0 && armor > 0) {
    const effArmorDmg = remaining * weapon.armorMult;
    const absorbed = Math.min(armor, effArmorDmg);
    armor -= absorbed;
    armorDamage = absorbed;
    remaining = effArmorDmg > absorbed && weapon.armorMult > 0
      ? (effArmorDmg - absorbed) / weapon.armorMult
      : 0;
    if (shieldDamage === 0) hitLayer = 'armor';
  }

  if (remaining > 0 && hull > 0) {
    const effHullDmg = remaining * weapon.hullMult;
    const absorbed = Math.min(hull, effHullDmg);
    hull -= absorbed;
    hullDamage = absorbed;
    if (shieldDamage === 0 && armorDamage === 0) hitLayer = 'hull';
  }

  let subsystemEngine = target.subsystemEngine;
  let subsystemWeapon = target.subsystemWeapon;
  const subDmg = weapon.subsystemDamage ?? 0;

  if (subDmg > 0 && !targetDef.isStarfighter) {
    const subScale = shield > 0 ? (weapon.kind === 'torpedo' || weapon.kind === 'disruptor' ? 0.65 : 0.25) : 1.0;
    subsystemEngine = Math.max(0, subsystemEngine - subDmg * subScale * (options.rearHit ? 0.9 : 0.55));
    subsystemWeapon = Math.max(0, subsystemWeapon - subDmg * subScale * 0.55);
  } else if ((armorDamage > 0 || hullDamage > 0) && targetDef.maxHull > 0 && !targetDef.isStarfighter) {
    const ratio = (armorDamage * 0.25 + hullDamage * 0.65) / targetDef.maxHull;
    if (ratio > 0.02 || options.rearHit) {
      const engMult = options.rearHit ? 48 : 18;
      subsystemEngine = Math.max(0, subsystemEngine - Math.max(options.rearHit ? 4 : 0, ratio * engMult));
      subsystemWeapon = Math.max(0, subsystemWeapon - ratio * 16);
    }
  } else if (options.rearHit && !targetDef.isStarfighter && shieldDamage > 0) {
    // Even through shields, concentrated stern fire rattles engines
    subsystemEngine = Math.max(0, subsystemEngine - 1.5);
  }

  return {
    shield: Math.max(0, shield),
    armor: Math.max(0, armor),
    hull: Math.max(0, hull),
    shieldDamage,
    armorDamage,
    hullDamage,
    evaded: false,
    subsystemEngine,
    subsystemWeapon,
    destroyed: hull <= 0.001,
    hitLayer,
  };
}

export function updateShieldRegen(
  shield: number,
  maxShield: number,
  regenRate: number,
  timeSinceHit: number,
  dt: number,
  projectedBonus = 0
): number {
  if (maxShield <= 0) return 0;
  if (timeSinceHit < SHIELD_REGEN_DELAY && projectedBonus <= 0) return shield;
  const rate = (timeSinceHit >= SHIELD_REGEN_DELAY ? regenRate : 0) + projectedBonus;
  return Math.min(maxShield, shield + rate * dt);
}

export function isDetectedBySensor(
  observerX: number,
  observerY: number,
  observerSensorRange: number,
  targetX: number,
  targetY: number,
  targetCloaked: boolean,
  targetStealthFactor: number,
  bonusSensorRange = 0
): boolean {
  const dx = observerX - targetX;
  const dy = observerY - targetY;
  const distSq = dx * dx + dy * dy;
  const effectiveSensor = (observerSensorRange + bonusSensorRange) * (targetCloaked ? targetStealthFactor : 1.0);
  return distSq <= effectiveSensor * effectiveSensor;
}

export function scoreTargetPreference(
  attackerDef: UnitDef,
  weapon: WeaponDef,
  targetDef: UnitDef,
  distance: number,
  isMarked: boolean
): number {
  let score = 0;
  const tc: ShipClass = targetDef.shipClass;

  if (weapon.preferredTargets.includes(tc)) score += 60;

  if (attackerDef.shipClass === 'interceptor') {
    if (targetDef.isStarfighter) score += 90;
    else score -= 40;
  } else if (attackerDef.shipClass === 'bomber') {
    if (tc === 'capital' || tc === 'base' || tc === 'structure') score += 95;
    else if (tc === 'cruiser') score += 45;
    else if (targetDef.isStarfighter) score -= 60;
  } else if (attackerDef.shipClass === 'fighter') {
    if (targetDef.isStarfighter || tc === 'corvette') score += 55;
    else score += 15;
  }

  if (isMarked) score += 28;
  score -= distance * 0.045;
  if (tc === 'capital') score += Math.min(20, targetDef.threatRating * 0.25);

  return score;
}

/**
 * Full economy breakdown for a faction from sectors, structures, bound moons, and ship upkeep.
 * Applies single economyConfig.ts rules identically to player & AI.
 */
export function calculateFactionIncomeBreakdown(
  campaign: CampaignState,
  faction: FactionId
): FactionIncomeBreakdown {
  let grossCredits = 0;
  let alloys = 0;
  let moonCredits = 0;
  let moonAlloys = 0;
  let repairBonus = 0;
  let prodSpeedBonus = 0;
  let sensorBonus = 0;

  for (const sector of GALAXY_SECTORS) {
    const state = campaign.sectors[sector.id];
    if (!state || state.owner !== faction) continue;
    // Besieged planets lose income and structure bonuses
    if (state.isBesieged) continue;
    grossCredits += halveCredits(sector.income);
    alloys += ECONOMY_CONFIG.sectorAlloyIncome[sector.richness] ?? 1.4;
    for (const stId of state.structures) {
      const st = STRUCTURES[stId];
      if (!st) continue;
      grossCredits += st.incomeBonus;
      alloys += st.alloyBonus;
      prodSpeedBonus += st.productionSpeedBonus;
      sensorBonus += st.sensorBonus;
    }
  }

  // Capturable bound moons supply their parent planet's owner ONLY when held and not raided!
  const moonsMap = campaign.moons ?? {};
  for (const mDef of MOONS) {
    const mState = moonsMap[mDef.id];
    if (!mState) continue;
    const parent = campaign.sectors[mDef.parentSectorId];
    if (!parent || parent.owner !== faction || parent.isBesieged) continue;
    const enemyHeldOrRaided = mState.owner !== faction || Boolean(mState.raidedBy && mState.raidedBy !== faction);
    const y = getMoonYield(
      mDef.type,
      mState.upgraded,
      mState.integrity / 100,
      mState.unrestTimer,
      enemyHeldOrRaided
    );
    grossCredits += y.credits;
    moonCredits += y.credits;
    alloys += y.alloys;
    moonAlloys += y.alloys;
    repairBonus += y.repairBonus;
    prodSpeedBonus += y.prodSpeedBonus;
    sensorBonus += y.sensorBonus;
  }

  let upkeep = 0;
  for (const fleet of campaign.fleets) {
    if (fleet.faction !== faction) continue;
    for (const ship of fleet.ships) {
      const def = UNITS[ship.unitId];
      if (def) upkeep += getUnitUpkeep(def);
    }
  }

  return {
    grossCredits: Number(grossCredits.toFixed(2)),
    upkeep: Number(upkeep.toFixed(2)),
    netCredits: Number((grossCredits - upkeep).toFixed(2)),
    alloys: Number(alloys.toFixed(2)),
    moonCredits: Number(moonCredits.toFixed(2)),
    moonAlloys: Number(moonAlloys.toFixed(2)),
    repairBonus: Number(repairBonus.toFixed(2)),
    prodSpeedBonus: Number(prodSpeedBonus.toFixed(2)),
    sensorBonus: Math.round(sensorBonus),
  };
}

/**
 * Convenience helper returning net credits/sec (gross halved income minus fleet upkeep).
 */
export function calculateFactionIncome(campaign: CampaignState, faction: FactionId): number {
  return calculateFactionIncomeBreakdown(campaign, faction).netCredits;
}

export function calculateFactionUpkeep(campaign: CampaignState, faction: FactionId): number {
  return calculateFactionIncomeBreakdown(campaign, faction).upkeep;
}

/**
 * Calculates fleet supply cap from base cap + owned territory + Orbital Shipyards + Habitat moons.
 */
export function calculateFactionFleetCap(campaign: CampaignState, faction: FactionId): number {
  let cap = ECONOMY_CONFIG.baseFleetCap;
  for (const sector of GALAXY_SECTORS) {
    const state = campaign.sectors[sector.id];
    if (!state || state.owner !== faction) continue;
    cap += ECONOMY_CONFIG.fleetCapPerSector;
    for (const stId of state.structures) {
      cap += STRUCTURES[stId]?.fleetCapBonus ?? 0;
    }
  }
  const moonsMap = campaign.moons ?? {};
  for (const mDef of MOONS) {
    const mState = moonsMap[mDef.id];
    if (!mState) continue;
    const parent = campaign.sectors[mDef.parentSectorId];
    if (!parent || parent.owner !== faction) continue;
    const enemyHeldOrRaided = mState.owner !== faction || Boolean(mState.raidedBy && mState.raidedBy !== faction);
    const y = getMoonYield(mDef.type, mState.upgraded, mState.integrity / 100, mState.unrestTimer, enemyHeldOrRaided);
    cap += y.fleetCap;
  }
  return cap;
}

/**
 * Calculates current fleet supply used (live fleets + queued ships).
 */
export function calculateFactionFleetSupply(campaign: CampaignState, faction: FactionId): number {
  let used = 0;
  for (const fleet of campaign.fleets) {
    if (fleet.faction !== faction) continue;
    for (const ship of fleet.ships) {
      const def = UNITS[ship.unitId];
      if (def) used += getUnitFleetSupply(def);
    }
  }
  for (const item of campaign.buildQueues[faction]) {
    if (item.kind === 'unit') {
      const def = UNITS[item.targetId];
      if (def) used += getUnitFleetSupply(def);
    }
  }
  return used;
}

/**
 * Counts how many copies of a unit are owned across all fleets plus queued (for escalating carrier/dreadnought cost).
 */
export function countOwnedAndQueuedUnit(campaign: CampaignState, faction: FactionId, unitId: string): number {
  let count = 0;
  for (const fleet of campaign.fleets) {
    if (fleet.faction !== faction) continue;
    for (const s of fleet.ships) {
      if (s.unitId === unitId) count++;
    }
  }
  for (const q of campaign.buildQueues[faction]) {
    if (q.kind === 'unit' && q.targetId === unitId) count++;
  }
  return count;
}

export function getMoonBonusSummary(campaign: CampaignState, moonId: string) {
  const mDef = MOON_BY_ID[moonId];
  const mState = campaign.moons?.[moonId];
  if (!mDef || !mState) return null;
  const parent = campaign.sectors[mDef.parentSectorId];
  const heldByParent = parent?.owner !== null && mState.owner === parent?.owner;
  const raided = Boolean(mState.raidedBy && mState.raidedBy !== mState.owner);
  return {
    def: mDef,
    state: mState,
    activeForParent: heldByParent && !raided,
    yield: getMoonYield(
      mDef.type,
      mState.upgraded,
      mState.integrity / 100,
      mState.unrestTimer,
      !heldByParent || raided
    ),
  };
}

export function areSectorsConnected(fromId: string, toId: string): boolean {
  const from = SECTOR_BY_ID[fromId];
  return Boolean(from && from.neighbors.includes(toId));
}

/**
 * Shared lane-border movement rule enforced identically for Player & AI:
 * - Fleets move one connected hyperlane at a time.
 * - Entering friendly space is always permitted (including retreat/recall).
 * - Fleets cannot pass through a neutral or enemy planet before capturing it.
 * - Entering a neutral or enemy planet (including enemy Home Base) requires
 *   bordering territory you own.
 */
export function canMoveFleetAlongLane(
  campaign: CampaignState,
  faction: FactionId,
  fromId: string,
  toId: string
): { allowed: boolean; reason?: string } {
  if (fromId === toId) return { allowed: false, reason: 'Already at this planet.' };
  if (!areSectorsConnected(fromId, toId)) {
    return { allowed: false, reason: 'No direct hyperlane connection.' };
  }
  const fromSec = campaign.sectors[fromId];
  const toSec = campaign.sectors[toId];
  const toDef = SECTOR_BY_ID[toId];
  if (!fromSec || !toSec || !toDef) {
    return { allowed: false, reason: 'Unknown sector.' };
  }

  // Always allow moving into friendly territory (supply, defense, recall, retreat)
  if (toSec.owner === faction) {
    return { allowed: true };
  }

  // Cannot skip past an uncaptured neutral or hostile world
  if (fromSec.owner !== faction) {
    return {
      allowed: false,
      reason: 'Capture this planet before advancing deeper into hostile or neutral space.',
    };
  }

  // Enemy Home Base specifically requires holding an adjacent planet
  const isEnemyHomeBase = toSec.owner !== null && toSec.owner !== faction && toSec.hasBase;
  const bordersFriendly = toDef.neighbors.some((nb) => campaign.sectors[nb]?.owner === faction);
  if (isEnemyHomeBase && !bordersFriendly) {
    return {
      allowed: false,
      reason: 'Enemy Home Base cannot be attacked until you hold an adjacent planet.',
    };
  }
  if (!bordersFriendly) {
    return {
      allowed: false,
      reason: 'Target does not border territory you control.',
    };
  }
  return { allowed: true };
}

export function computeSiegeDurationSec(sec: CampaignState['sectors'][string]): number {
  const defCount = sec.structures.filter((s) => s === 'defense_station').length;
  const raw =
    BATTLE_CONFIG.siege.baseDurationSec +
    defCount * BATTLE_CONFIG.siege.defenseStationExtraSec +
    (sec.hasBase ? BATTLE_CONFIG.siege.homeBaseExtraSec : 0);
  return Math.max(120, Math.min(BATTLE_CONFIG.siege.maxDurationSec, raw));
}

export function computeFleetSiegeSpeedMult(ships: Array<{ unitId: string }>): number {
  let weight = 0;
  for (const s of ships) {
    const def = UNITS[s.unitId];
    if (!def) continue;
    weight += BATTLE_CONFIG.siege.shipSpeedWeights[def.shipClass] ?? 0.1;
  }
  // Base 1.0x up to 3.2x with a heavy capital siege armada
  return Math.max(0.75, Math.min(3.2, 0.7 + weight * 0.35));
}

export function stepSectorCapture(
  currentProgress: number,
  currentCapturing: FactionId | null,
  owner: FactionId | null,
  presentFaction: FactionId | null,
  dt: number
): { progress: number; capturingFaction: FactionId | null; owner: FactionId | null; captured: boolean } {
  if (!presentFaction) {
    return {
      progress: Math.max(0, currentProgress - (dt / SECTOR_CAPTURE_TIME) * 60),
      capturingFaction: currentCapturing,
      owner,
      captured: false,
    };
  }
  if (presentFaction === owner) {
    return { progress: 0, capturingFaction: null, owner, captured: false };
  }

  let next = currentCapturing === presentFaction ? currentProgress : 0;
  next += (dt / SECTOR_CAPTURE_TIME) * 100;
  if (next >= 100) {
    return { progress: 0, capturingFaction: null, owner: presentFaction, captured: true };
  }
  return { progress: next, capturingFaction: presentFaction, owner, captured: false };
}

export function checkCampaignWinner(campaign: CampaignState): FactionId | null {
  const thanaricHome = campaign.sectors['thanaric_prime'];
  const vantexHome = campaign.sectors['vantex_prime'];
  if (!thanaricHome || thanaricHome.owner !== 'thanaric' || !thanaricHome.hasBase) {
    return 'vantex';
  }
  if (!vantexHome || vantexHome.owner !== 'vantex' || !vantexHome.hasBase) {
    return 'thanaric';
  }
  return null;
}

export function getEffectiveSpeed(
  baseSpeed: number,
  subsystemEngine: number,
  slowTimer: number,
  boardedTimer: number
): number {
  if (boardedTimer > 0) return baseSpeed * 0.15;
  const engineFactor = subsystemEngine > 35 ? 0.55 + (subsystemEngine / 100) * 0.45 : 0.3;
  const slowFactor = slowTimer > 0 ? 0.5 : 1.0;
  return baseSpeed * engineFactor * slowFactor;
}
