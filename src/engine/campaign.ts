import type {
  CampaignAlert,
  CampaignState,
  Difficulty,
  FactionId,
  FleetComposition,
  MoonState,
  SectorState,
  StrategicFleet,
  StructureDef,
} from '../data/types';
import {
  computeTravelDurationFromDistance,
  ECONOMY_CONFIG,
  getUnitBuildTime,
  getUnitEffectiveCost,
  isCapitalShip,
} from '../data/economyConfig';
import { FACTIONS } from '../data/factions';
import { GALAXY_SECTORS, getSectorDistance, SECTOR_BY_ID } from '../data/galaxy';
import { getMoonsForSector, MOON_BY_ID, MOONS } from '../data/moons';
import { STRUCTURES } from '../data/structures';
import { areTechPrereqsMet, getTechNodeById, getUnlockTechForUnit, isUnitUnlocked } from '../data/techTree';
import { UNITS } from '../data/units';
import {
  areSectorsConnected,
  calculateFactionFleetCap,
  calculateFactionFleetSupply,
  calculateFactionIncomeBreakdown,
  canMoveFleetAlongLane,
  checkCampaignWinner,
  computeFleetSiegeSpeedMult,
  computeSiegeDurationSec,
  countOwnedAndQueuedUnit,
  stepSectorCapture,
} from './rules';
import { BATTLE_CONFIG } from '../data/battleConfig';
import { audio } from './audio';
import { BattleSimulation, WORLD_H, WORLD_W, type BattleResearchBonus, type BattleSummary } from './simulation';

const STORAGE_KEY = 'erebus_conflict_campaign_save_v1';

let uidCounter = 1;
function uid(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${uidCounter++}`;
}

export function pushAlert(
  state: CampaignState,
  kind: CampaignAlert['kind'],
  message: string,
  extra: { sectorId?: string; moonId?: string; ttl?: number } = {}
): void {
  if (!state.alerts) state.alerts = [];
  // Deduplicate identical active alerts
  if (state.alerts.some((a) => a.message === message && a.ttl > 2)) return;
  state.alerts.unshift({
    id: uid('alt'),
    kind,
    message,
    sectorId: extra.sectorId,
    moonId: extra.moonId,
    createdAt: state.elapsedTime,
    ttl: extra.ttl ?? 9.0,
  });
  if (state.alerts.length > 8) state.alerts.length = 8;
}

function createInitialMoonState(moonId: string, parentSectorId: string, owner: FactionId | null): MoonState {
  return {
    id: moonId,
    parentSectorId,
    owner,
    integrity: 100,
    militia: ECONOMY_CONFIG.moons.militiaMax,
    unrestTimer: 0,
    upgraded: false,
    raidedBy: null,
    raidTimer: 0,
    captureProgress: 0,
    capturingFaction: null,
  };
}

export function createInitialCampaign(playerFaction: FactionId, difficulty: Difficulty): CampaignState {
  const sectors: Record<string, SectorState> = {};
  const moons: Record<string, MoonState> = {};

  for (const s of GALAXY_SECTORS) {
    const isThanaricHome = s.id === 'thanaric_prime';
    const isVantexHome = s.id === 'vantex_prime';
    const owner: FactionId | null = isThanaricHome ? 'thanaric' : isVantexHome ? 'vantex' : null;
    sectors[s.id] = {
      id: s.id,
      owner,
      exploredBy: {
        thanaric: isThanaricHome || SECTOR_BY_ID['thanaric_prime'].neighbors.includes(s.id),
        vantex: isVantexHome || SECTOR_BY_ID['vantex_prime'].neighbors.includes(s.id),
      },
      structures: isThanaricHome ? ['mining_station'] : isVantexHome ? ['mining_station'] : [],
      captureProgress: 0,
      capturingFaction: null,
      hasBase: isThanaricHome || isVantexHome,
      baseUnitId: isThanaricHome ? 'thanaric_base' : isVantexHome ? 'vantex_base' : null,
      baseHpRatio: 1,
    };
  }

  for (const m of MOONS) {
    const parentOwner = sectors[m.parentSectorId]?.owner ?? null;
    moons[m.id] = createInitialMoonState(m.id, m.parentSectorId, parentOwner);
  }

  const buildFleetShips = (faction: FactionId): FleetComposition[] => {
    const list: FleetComposition[] = [];
    for (const item of FACTIONS[faction].campaignStartFleet) {
      for (let i = 0; i < item.count; i++) {
        list.push({
          id: uid('ship'),
          unitId: item.unitId,
          hullRatio: 1,
          armorRatio: 1,
          shieldRatio: 1,
          subsystemEngine: 100,
          subsystemWeapon: 100,
        });
      }
    }
    return list;
  };

  const fleets: StrategicFleet[] = [
    {
      id: uid('flt_t'),
      faction: 'thanaric',
      sectorId: 'thanaric_prime',
      ships: buildFleetShips('thanaric'),
      originSectorId: null,
      movingToSectorId: null,
      travelProgress: 0,
      travelDuration: 6.0,
      patrolMoonId: null,
    },
    {
      id: uid('flt_v'),
      faction: 'vantex',
      sectorId: 'vantex_prime',
      ships: buildFleetShips('vantex'),
      originSectorId: null,
      movingToSectorId: null,
      travelProgress: 0,
      travelDuration: 6.0,
      patrolMoonId: null,
    },
  ];

  return {
    difficulty,
    playerFaction,
    elapsedTime: 0,
    credits: {
      thanaric: ECONOMY_CONFIG.startingCredits,
      vantex: ECONOMY_CONFIG.startingCredits,
    },
    alloys: {
      thanaric: ECONOMY_CONFIG.startingAlloys,
      vantex: ECONOMY_CONFIG.startingAlloys,
    },
    sectors,
    moons,
    fleets,
    buildQueues: { thanaric: [], vantex: [] },
    completedResearch: { thanaric: [], vantex: [] },
    selectedSectorId: playerFaction === 'thanaric' ? 'thanaric_prime' : 'vantex_prime',
    selectedMoonId: null,
    selectedFleetId: fleets.find((f) => f.faction === playerFaction)?.id ?? null,
    pendingBattleSectorId: null,
    winner: null,
    autosaveTimestamp: Date.now(),
    battlesWon: 0,
    shipsLost: 0,
    enemiesDestroyed: 0,
    speed: 1,
    alerts: [],
    constructionPaused: { thanaric: false, vantex: false },
    aiPersonality: difficulty === 'hard' ? 'aggressive' : Math.random() < 0.85 ? 'aggressive' : 'cautious',
    cameraState: null,
  };
}

export function saveCampaignToStorage(state: CampaignState): void {
  try {
    state.autosaveTimestamp = Date.now();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota failures
  }
}

/**
 * Gracefully migrates older saves so every new field (moons, alloys, alerts, speed, paused flags)
 * is backfilled without breaking or wiping existing progress.
 */
export function loadCampaignFromStorage(): CampaignState | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CampaignState;
    if (!parsed || !parsed.sectors || !parsed.fleets) return null;

    for (const s of GALAXY_SECTORS) {
      if (!parsed.sectors[s.id]) {
        const exploredByT = s.neighbors.some((nb) => parsed.sectors[nb]?.owner === 'thanaric');
        const exploredByV = s.neighbors.some((nb) => parsed.sectors[nb]?.owner === 'vantex');
        parsed.sectors[s.id] = {
          id: s.id,
          owner: null,
          exploredBy: { thanaric: exploredByT, vantex: exploredByV },
          structures: [],
          captureProgress: 0,
          capturingFaction: null,
          hasBase: false,
          baseUnitId: null,
          baseHpRatio: 1,
        };
      }
    }

    if (!parsed.alloys) {
      parsed.alloys = {
        thanaric: ECONOMY_CONFIG.startingAlloys,
        vantex: ECONOMY_CONFIG.startingAlloys,
      };
    }
    if (!parsed.moons) parsed.moons = {};
    for (const m of MOONS) {
      if (!parsed.moons[m.id]) {
        const parentOwner = parsed.sectors[m.parentSectorId]?.owner ?? null;
        parsed.moons[m.id] = createInitialMoonState(m.id, m.parentSectorId, parentOwner);
      }
    }
    if (typeof parsed.speed !== 'number') parsed.speed = 1;
    if (!Array.isArray(parsed.alerts)) parsed.alerts = [];
    if (parsed.selectedMoonId === undefined) parsed.selectedMoonId = null;
    if (!parsed.constructionPaused) parsed.constructionPaused = { thanaric: false, vantex: false };
    if (!parsed.completedResearch) parsed.completedResearch = { thanaric: [], vantex: [] };
    if (!parsed.aiPersonality) parsed.aiPersonality = parsed.difficulty === 'hard' ? 'aggressive' : Math.random() < 0.85 ? 'aggressive' : 'cautious';
    if (parsed.cameraState === undefined) parsed.cameraState = null;

    for (const s of Object.values(parsed.sectors)) {
      if (typeof s.siegeProgress !== 'number') s.siegeProgress = 0;
      if (s.siegeFaction === undefined) s.siegeFaction = null;
      if (typeof s.isBesieged !== 'boolean') s.isBesieged = false;
      if (typeof s.siegeDurationSec !== 'number') s.siegeDurationSec = 0;
    }

    for (const f of parsed.fleets) {
      if (f.originSectorId === undefined) f.originSectorId = null;
      if (f.patrolMoonId === undefined) f.patrolMoonId = null;
    }

    return parsed;
  } catch {
    return null;
  }
}

export function clearCampaignSave(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}

export function getResearchBonus(state: CampaignState, faction: FactionId): BattleResearchBonus {
  const res: BattleResearchBonus = {
    shieldBonus: 0,
    armorBonus: 0,
    weaponDamageBonus: 0,
    fighterSpeedBonus: 0,
    sensorBonus: 0,
  };
  for (const rId of state.completedResearch[faction] ?? []) {
    // Check new tech tree first, then legacy faction research for old saves
    const node = getTechNodeById(faction, rId);
    const legacy = FACTIONS[faction].research.find((r) => r.id === rId);
    const eff = node?.effect ?? legacy?.effect;
    if (!eff) continue;
    res.shieldBonus += eff.shieldBonus ?? 0;
    res.armorBonus += eff.armorBonus ?? 0;
    res.weaponDamageBonus += eff.weaponDamageBonus ?? 0;
    res.fighterSpeedBonus += eff.fighterSpeedBonus ?? 0;
    res.sensorBonus += eff.sensorBonus ?? 0;
  }
  const inc = calculateFactionIncomeBreakdown(state, faction);
  res.sensorBonus += inc.sensorBonus * 0.45;
  return res;
}

export function getProductionMultiplier(state: CampaignState, faction: FactionId): number {
  const inc = calculateFactionIncomeBreakdown(state, faction);
  let mult = FACTIONS[faction].productionSpeedMult + inc.prodSpeedBonus;
  for (const rId of state.completedResearch[faction] ?? []) {
    const node = getTechNodeById(faction, rId);
    const legacy = FACTIONS[faction].research.find((r) => r.id === rId);
    mult += node?.effect.buildSpeedBonus ?? legacy?.effect.buildSpeedBonus ?? 0;
  }
  return mult;
}

export function getFacilityCapitalSlotCount(state: CampaignState, faction: FactionId, sectorId: string): { max: number; used: number } {
  const sec = state.sectors[sectorId];
  if (!sec || sec.owner !== faction) return { max: 0, used: 0 };
  const hasHome = sec.hasBase ? 1 : 0;
  const shipyards = sec.structures.filter((st) => st === 'orbital_shipyard').length;
  const max = (hasHome + shipyards) * ECONOMY_CONFIG.maxConcurrentCapitalsPerFacility;
  const used = state.buildQueues[faction].filter(
    (q) => q.kind === 'unit' && q.sectorId === sectorId && UNITS[q.targetId] && isCapitalShip(UNITS[q.targetId])
  ).length;
  return { max, used };
}

export function queueUnitBuild(state: CampaignState, faction: FactionId, unitId: string, sectorId: string): string | null {
  const def = UNITS[unitId];
  if (!def) return 'Unknown unit.';
  const sec = state.sectors[sectorId];
  if (!sec || sec.owner !== faction) return 'Sector not controlled.';
  if (!sec.hasBase && !sec.structures.includes('orbital_shipyard')) {
    return 'Requires Home Base or Orbital Shipyard.';
  }

  // Tech tree lock check
  if (!isUnitUnlocked(faction, unitId, state.completedResearch[faction] ?? [])) {
    const req = getUnlockTechForUnit(faction, unitId);
    return req ? `Locked: Research ${req.name} first.` : 'Unit locked by tech tree.';
  }

  // Capital build slot constraint (1 capital at a time per Orbital Shipyard / Home Base)
  if (isCapitalShip(def)) {
    const slots = getFacilityCapitalSlotCount(state, faction, sectorId);
    if (slots.max === 0) return 'Capital ships require Home Base or Orbital Shipyard.';
    if (slots.used >= slots.max) return 'Shipyard capital bay busy (1 capital per facility).';
  }

  const ownedCount = countOwnedAndQueuedUnit(state, faction, unitId);
  const price = getUnitEffectiveCost(def, ownedCount);
  if (state.credits[faction] < price.credits) return `Need ${price.credits} Credits.`;
  if ((state.alloys?.[faction] ?? 0) < price.alloys) return `Need ${price.alloys} Alloys.`;

  const cap = calculateFactionFleetCap(state, faction);
  const used = calculateFactionFleetSupply(state, faction);
  const unitSupply = ECONOMY_CONFIG.supplyOverrides[def.id] ?? def.fleetSupply;
  if (used + unitSupply > cap) return 'Fleet supply cap reached.';

  state.credits[faction] -= price.credits;
  state.alloys[faction] = (state.alloys[faction] ?? 0) - price.alloys;
  const prodMult = getProductionMultiplier(state, faction);
  const totalTime = getUnitBuildTime(def, prodMult);
  state.buildQueues[faction].push({
    id: uid('bq'),
    kind: 'unit',
    targetId: unitId,
    label: def.name,
    remainingTime: totalTime,
    totalTime,
    cost: price.credits,
    alloyCost: price.alloys,
    sectorId,
  });
  return null;
}

export function queueStructureBuild(
  state: CampaignState,
  faction: FactionId,
  structureId: StructureDef['id'],
  sectorId: string
): string | null {
  const def = STRUCTURES[structureId];
  const secDef = SECTOR_BY_ID[sectorId];
  const sec = state.sectors[sectorId];
  if (!def || !secDef || !sec || sec.owner !== faction) return 'Sector not controlled.';
  if (sec.structures.length + state.buildQueues[faction].filter((q) => q.kind === 'structure' && q.sectorId === sectorId).length >= secDef.buildSlots) {
    return 'No free build slots.';
  }
  if (state.credits[faction] < def.cost) return `Need ${def.cost} Credits.`;
  if ((state.alloys?.[faction] ?? 0) < def.alloyCost) return `Need ${def.alloyCost} Alloys.`;

  state.credits[faction] -= def.cost;
  state.alloys[faction] = (state.alloys[faction] ?? 0) - def.alloyCost;
  const prodMult = getProductionMultiplier(state, faction);
  const totalTime = Math.max(6, Math.round(def.buildTime / prodMult));
  state.buildQueues[faction].push({
    id: uid('sq'),
    kind: 'structure',
    targetId: structureId,
    label: def.name,
    remainingTime: totalTime,
    totalTime,
    cost: def.cost,
    alloyCost: def.alloyCost,
    sectorId,
  });
  return null;
}

export function queueResearch(state: CampaignState, faction: FactionId, researchId: string): string | null {
  const node = getTechNodeById(faction, researchId);
  if (!node) return 'Unknown technology.';
  if (state.completedResearch[faction].includes(researchId)) return 'Already researched.';
  if (!areTechPrereqsMet(faction, researchId, state.completedResearch[faction])) {
    return 'Prerequisite research required.';
  }
  if (state.buildQueues[faction].some((q) => q.kind === 'research' && q.targetId === researchId)) {
    return 'Already in progress.';
  }
  if (state.credits[faction] < node.creditCost) return `Need ${node.creditCost} Credits.`;
  if ((state.alloys?.[faction] ?? 0) < node.alloyCost) return `Need ${node.alloyCost} Alloys.`;

  const homeId = faction === 'thanaric' ? 'thanaric_prime' : 'vantex_prime';
  state.credits[faction] -= node.creditCost;
  state.alloys[faction] = (state.alloys[faction] ?? 0) - node.alloyCost;
  state.buildQueues[faction].push({
    id: uid('rq'),
    kind: 'research',
    targetId: researchId,
    label: node.name,
    remainingTime: node.researchTime,
    totalTime: node.researchTime,
    cost: node.creditCost,
    alloyCost: node.alloyCost,
    sectorId: homeId,
  });
  return null;
}

export function queueMoonUpgrade(state: CampaignState, faction: FactionId, moonId: string): string | null {
  const mDef = MOON_BY_ID[moonId];
  const mState = state.moons?.[moonId];
  if (!mDef || !mState) return 'Moon not found.';
  if (mState.owner !== faction) return 'Moon not controlled.';
  if (mState.upgraded) return 'Moon already upgraded.';
  if (state.buildQueues[faction].some((q) => q.kind === 'moon_upgrade' && q.moonId === moonId)) {
    return 'Upgrade already queued.';
  }
  const cCost = ECONOMY_CONFIG.moons.upgradeCreditCost;
  const aCost = ECONOMY_CONFIG.moons.upgradeAlloyCost;
  if (state.credits[faction] < cCost) return `Need ${cCost} Credits.`;
  if ((state.alloys?.[faction] ?? 0) < aCost) return `Need ${aCost} Alloys.`;

  state.credits[faction] -= cCost;
  state.alloys[faction] = (state.alloys[faction] ?? 0) - aCost;
  state.buildQueues[faction].push({
    id: uid('mq'),
    kind: 'moon_upgrade',
    targetId: moonId,
    label: `Upgrade ${mDef.name}`,
    remainingTime: 22,
    totalTime: 22,
    cost: cCost,
    alloyCost: aCost,
    sectorId: mDef.parentSectorId,
    moonId,
  });
  return null;
}

export function raidMoon(state: CampaignState, faction: FactionId, moonId: string): string | null {
  const mDef = MOON_BY_ID[moonId];
  const mState = state.moons?.[moonId];
  if (!mDef || !mState) return 'Moon not found.';
  if (mState.owner === faction) return 'Cannot raid your own moon.';
  const fleet = state.fleets.find(
    (f) => f.faction === faction && f.sectorId === mDef.parentSectorId && !f.movingToSectorId && f.ships.length > 0
  );
  if (!fleet) return 'Requires a fleet orbiting the parent planet.';
  if (mState.raidedBy === faction) return 'Raid already underway.';

  mState.raidedBy = faction;
  mState.raidTimer = ECONOMY_CONFIG.moons.raidDuration;
  const prevOwner = mState.owner;
  if (prevOwner === state.playerFaction) {
    pushAlert(state, 'moon_attacked', `${mDef.name} is being raided!`, {
      sectorId: mDef.parentSectorId,
      moonId,
      ttl: 12,
    });
  }
  return null;
}

export function captureMoonOrder(state: CampaignState, faction: FactionId, moonId: string): string | null {
  const mDef = MOON_BY_ID[moonId];
  const mState = state.moons?.[moonId];
  if (!mDef || !mState) return 'Moon not found.';
  if (mState.owner === faction) return 'Already controlled.';
  const fleet = state.fleets.find(
    (f) => f.faction === faction && f.sectorId === mDef.parentSectorId && !f.movingToSectorId && f.ships.length > 0
  );
  if (!fleet) return 'Move a fleet to the parent planet first.';
  const enemyHere = state.fleets.some(
    (f) => f.faction !== faction && f.sectorId === mDef.parentSectorId && !f.movingToSectorId && f.ships.length > 0
  );
  if (enemyHere) return 'Clear enemy defenders first.';
  mState.capturingFaction = faction;
  fleet.patrolMoonId = moonId;
  if (mState.owner === state.playerFaction) {
    pushAlert(state, 'moon_attacked', `${mDef.name} is under capture attempt!`, {
      sectorId: mDef.parentSectorId,
      moonId,
      ttl: 12,
    });
  }
  return null;
}

export function assignFleetPatrolMoon(state: CampaignState, fleetId: string, moonId: string | null): string | null {
  const fleet = state.fleets.find((f) => f.id === fleetId);
  if (!fleet) return 'Fleet not found.';
  if (moonId === null) {
    fleet.patrolMoonId = null;
    return null;
  }
  const mDef = MOON_BY_ID[moonId];
  if (!mDef || mDef.parentSectorId !== fleet.sectorId) {
    return 'Fleet must orbit the moon’s parent planet.';
  }
  fleet.patrolMoonId = moonId;
  return null;
}

export function moveFleetToSector(
  state: CampaignState,
  fleetId: string,
  targetSectorId: string,
  selectedShipIds?: string[]
): string | null {
  const fleet = state.fleets.find((f) => f.id === fleetId);
  if (!fleet) return 'Fleet not found.';
  if (fleet.movingToSectorId) return 'Fleet already in transit.';
  if (!areSectorsConnected(fleet.sectorId, targetSectorId)) return 'Sectors not directly connected.';
  const laneCheck = canMoveFleetAlongLane(state, fleet.faction, fleet.sectorId, targetSectorId);
  if (!laneCheck.allowed) return laneCheck.reason ?? 'Route blocked.';

  let dispatchFleet = fleet;

  // Support splitting a subset of ships via checkboxes
  if (selectedShipIds && selectedShipIds.length > 0 && selectedShipIds.length < fleet.ships.length) {
    const idSet = new Set(selectedShipIds);
    const movingShips = fleet.ships.filter((s) => idSet.has(s.id));
    const stayingShips = fleet.ships.filter((s) => !idSet.has(s.id));
    if (movingShips.length === 0) return 'No ships selected.';
    fleet.ships = stayingShips;
    const splitFleet: StrategicFleet = {
      id: uid('flt_spl'),
      faction: fleet.faction,
      sectorId: fleet.sectorId,
      ships: movingShips,
      originSectorId: fleet.sectorId,
      movingToSectorId: null,
      travelProgress: 0,
      travelDuration: 6,
      patrolMoonId: null,
    };
    state.fleets.push(splitFleet);
    dispatchFleet = splitFleet;
    if (state.selectedFleetId === fleet.id) {
      state.selectedFleetId = splitFleet.id;
    }
  }

  const dist = getSectorDistance(dispatchFleet.sectorId, targetSectorId);
  dispatchFleet.originSectorId = dispatchFleet.sectorId;
  dispatchFleet.movingToSectorId = targetSectorId;
  dispatchFleet.travelProgress = 0;
  dispatchFleet.travelDuration = computeTravelDurationFromDistance(dist);
  dispatchFleet.patrolMoonId = null;

  // Incoming enemy fleet warning when targeting player territory (especially with Listening Post / Sensor Array)
  const targetSec = state.sectors[targetSectorId];
  if (dispatchFleet.faction !== state.playerFaction && targetSec?.owner === state.playerFaction) {
    const targetName = SECTOR_BY_ID[targetSectorId]?.name ?? targetSectorId;
    pushAlert(state, 'incoming_fleet', `Incoming enemy fleet heading to ${targetName}!`, {
      sectorId: targetSectorId,
      ttl: Math.max(8, dispatchFleet.travelDuration),
    });
  }

  return null;
}

export function recallMovingFleet(state: CampaignState, fleetId: string): string | null {
  const fleet = state.fleets.find((f) => f.id === fleetId);
  if (!fleet) return 'Fleet not found.';
  if (!fleet.movingToSectorId) return 'Fleet is not travelling.';
  const origin = fleet.originSectorId ?? fleet.sectorId;
  const dest = fleet.movingToSectorId;
  const progressDone = Math.max(0.05, Math.min(0.95, fleet.travelProgress));
  fleet.sectorId = dest;
  fleet.originSectorId = dest;
  fleet.movingToSectorId = origin;
  fleet.travelProgress = 1 - progressDone;
  pushAlert(state, 'info', `Fleet recalled toward ${SECTOR_BY_ID[origin]?.name ?? origin}.`, {
    sectorId: origin,
    ttl: 5,
  });
  return null;
}

export function mergeFleetsInSector(state: CampaignState, faction: FactionId, sectorId: string): void {
  const stationary = state.fleets.filter((f) => f.faction === faction && f.sectorId === sectorId && !f.movingToSectorId);
  if (stationary.length <= 1) return;
  const primary = stationary[0];
  for (let i = 1; i < stationary.length; i++) {
    primary.ships.push(...stationary[i].ships);
    state.fleets = state.fleets.filter((f) => f.id !== stationary[i].id);
  }
}

export function transferPlanetMoons(state: CampaignState, sectorId: string, newOwner: FactionId): void {
  for (const mDef of getMoonsForSector(sectorId)) {
    const ms = state.moons[mDef.id];
    if (!ms) continue;
    ms.owner = newOwner;
    ms.unrestTimer = ECONOMY_CONFIG.moons.unrestDuration;
    ms.captureProgress = 0;
    ms.capturingFaction = null;
    ms.raidedBy = null;
    ms.raidTimer = 0;
  }
}

export function stepCampaign(state: CampaignState, dt: number): { autoSaved: boolean } {
  if (state.winner || state.pendingBattleSectorId) return { autoSaved: false };
  state.elapsedTime += dt;

  if (!state.alloys) state.alloys = { thanaric: ECONOMY_CONFIG.startingAlloys, vantex: ECONOMY_CONFIG.startingAlloys };
  if (!state.alerts) state.alerts = [];
  if (!state.constructionPaused) state.constructionPaused = { thanaric: false, vantex: false };

  // Tick alerts
  state.alerts = state.alerts.filter((a) => {
    a.ttl -= dt;
    return a.ttl > 0;
  });

  // Income, Alloys & Upkeep — NEVER let upkeep push credits below zero; pause construction & warn instead!
  for (const faction of ['thanaric', 'vantex'] as FactionId[]) {
    const inc = calculateFactionIncomeBreakdown(state, faction);
    state.alloys[faction] = (state.alloys[faction] ?? 0) + inc.alloys * dt;
    const nextCredits = state.credits[faction] + inc.netCredits * dt;
    if (nextCredits <= 0) {
      state.credits[faction] = 0;
      const wasPaused = state.constructionPaused[faction];
      state.constructionPaused[faction] = true;
      if (!wasPaused && faction === state.playerFaction) {
        pushAlert(state, 'upkeep_warning', 'Credits depleted by upkeep! Construction paused.', { ttl: 10 });
      }
    } else {
      state.credits[faction] = nextCredits;
      state.constructionPaused[faction] = false;
    }
  }

  // Repair docked ships in sectors with a Home Base or Orbital Shipyard (+ Refinery moon bonus!)
  for (const fleet of state.fleets) {
    if (fleet.movingToSectorId) continue;
    const sec = state.sectors[fleet.sectorId];
    if (sec && sec.owner === fleet.faction && (sec.hasBase || sec.structures.includes('orbital_shipyard'))) {
      const inc = calculateFactionIncomeBreakdown(state, fleet.faction);
      const repairMult = 1 + inc.repairBonus;
      for (const s of fleet.ships) {
        s.hullRatio = Math.min(1, s.hullRatio + dt * 0.08 * repairMult);
        s.armorRatio = Math.min(1, s.armorRatio + dt * 0.12 * repairMult);
        s.shieldRatio = 1;
        s.subsystemEngine = Math.min(100, s.subsystemEngine + dt * 14 * repairMult);
        s.subsystemWeapon = Math.min(100, s.subsystemWeapon + dt * 14 * repairMult);
      }
    }
  }

  // Advance build queues (paused if upkeep exhausted credits!)
  for (const faction of ['thanaric', 'vantex'] as FactionId[]) {
    if (state.constructionPaused[faction]) continue;
    const q = state.buildQueues[faction];
    if (q.length === 0) continue;
    const activeKinds = new Set<string>();
    const activeCapFacilities = new Set<string>();
    const remaining = [];
    for (const item of q) {
      const isCapUnit = item.kind === 'unit' && UNITS[item.targetId] && isCapitalShip(UNITS[item.targetId]);
      const itemSec = item.sectorId ? state.sectors[item.sectorId] : null;
      const blockedBySiege = Boolean(itemSec?.isBesieged && (item.kind === 'unit' || item.kind === 'structure'));
      const slotKey = isCapUnit ? `cap:${item.sectorId}` : item.kind;
      const canTick =
        !blockedBySiege &&
        (isCapUnit ? !activeCapFacilities.has(slotKey) : !activeKinds.has(item.kind));

      if (canTick) {
        if (isCapUnit) activeCapFacilities.add(slotKey);
        else activeKinds.add(item.kind);

        item.remainingTime -= dt;
        if (item.remainingTime <= 0) {
          if (item.kind === 'unit') {
            let fleet = state.fleets.find((f) => f.faction === faction && f.sectorId === item.sectorId && !f.movingToSectorId);
            if (!fleet) {
              fleet = {
                id: uid('flt'),
                faction,
                sectorId: item.sectorId,
                ships: [],
                originSectorId: null,
                movingToSectorId: null,
                travelProgress: 0,
                travelDuration: 6.0,
                patrolMoonId: null,
              };
              state.fleets.push(fleet);
            }
            fleet.ships.push({
              id: uid('ship'),
              unitId: item.targetId,
              hullRatio: 1,
              armorRatio: 1,
              shieldRatio: 1,
              subsystemEngine: 100,
              subsystemWeapon: 100,
            });
          } else if (item.kind === 'structure') {
            const sec = state.sectors[item.sectorId];
            if (sec && sec.owner === faction) {
              sec.structures.push(item.targetId as StructureDef['id']);
              if (item.targetId === 'sensor_array') {
                for (const nb of SECTOR_BY_ID[item.sectorId].neighbors) {
                  state.sectors[nb].exploredBy[faction] = true;
                }
              }
            }
          } else if (item.kind === 'research') {
            if (!state.completedResearch[faction].includes(item.targetId)) {
              state.completedResearch[faction].push(item.targetId);
              if (faction === state.playerFaction) {
                pushAlert(state, 'tech_done', `Research complete: ${item.label}`, { ttl: 7 });
              }
            }
          } else if (item.kind === 'moon_upgrade' && item.moonId) {
            const ms = state.moons[item.moonId];
            if (ms && ms.owner === faction) {
              ms.upgraded = true;
              ms.militia = Math.min(
                ECONOMY_CONFIG.moons.militiaMax + ECONOMY_CONFIG.moons.militiaUpgradeBonus,
                ms.militia + ECONOMY_CONFIG.moons.militiaUpgradeBonus
              );
            }
          }
          continue;
        }
      }
      remaining.push(item);
    }
    state.buildQueues[faction] = remaining;
  }

  // Advance moving fleets
  for (const fleet of state.fleets) {
    if (!fleet.movingToSectorId) continue;
    fleet.travelProgress += dt / Math.max(0.5, fleet.travelDuration);
    if (fleet.travelProgress >= 1) {
      fleet.sectorId = fleet.movingToSectorId;
      fleet.originSectorId = null;
      fleet.movingToSectorId = null;
      fleet.travelProgress = 0;
      const sec = state.sectors[fleet.sectorId];
      if (sec) {
        sec.exploredBy[fleet.faction] = true;
        for (const nb of SECTOR_BY_ID[fleet.sectorId].neighbors) {
          state.sectors[nb].exploredBy[fleet.faction] = true;
        }
      }
      mergeFleetsInSector(state, fleet.faction, fleet.sectorId);
    }
  }

  // Step moons: unrest decay, integrity/militia recovery, raids, and captures
  for (const mDef of MOONS) {
    const ms = state.moons[mDef.id];
    if (!ms) continue;
    if (ms.unrestTimer > 0) ms.unrestTimer = Math.max(0, ms.unrestTimer - dt);

    const maxMilitia =
      ECONOMY_CONFIG.moons.militiaMax + (ms.upgraded ? ECONOMY_CONFIG.moons.militiaUpgradeBonus : 0);

    if (ms.raidedBy) {
      const raiderFleet = state.fleets.find(
        (f) => f.faction === ms.raidedBy && f.sectorId === mDef.parentSectorId && !f.movingToSectorId && f.ships.length > 0
      );
      if (!raiderFleet) {
        ms.raidedBy = null;
        ms.raidTimer = 0;
      } else {
        ms.raidTimer -= dt;
        // Militia fights raiders slowly
        ms.militia = Math.max(0, ms.militia - dt * 16);
        if (ms.raidTimer <= 0) {
          const victim = ms.owner;
          const stealCreds = ECONOMY_CONFIG.moons.raidCreditSteal;
          const stealAlloys = ECONOMY_CONFIG.moons.raidAlloySteal;
          if (victim) {
            const actualC = Math.min(state.credits[victim], stealCreds);
            const actualA = Math.min(state.alloys[victim], stealAlloys);
            state.credits[victim] -= actualC;
            state.alloys[victim] -= actualA;
            state.credits[ms.raidedBy] += actualC;
            state.alloys[ms.raidedBy] += actualA;
          } else {
            state.credits[ms.raidedBy] += Math.round(stealCreds * 0.5);
            state.alloys[ms.raidedBy] += Math.round(stealAlloys * 0.5);
          }
          ms.integrity = Math.max(20, ms.integrity - ECONOMY_CONFIG.moons.raidIntegrityDamage);
          ms.raidedBy = null;
          ms.raidTimer = 0;
        }
      }
    } else {
      ms.integrity = Math.min(100, ms.integrity + ECONOMY_CONFIG.moons.integrityRecoveryPerSec * dt);
      ms.militia = Math.min(maxMilitia, ms.militia + ECONOMY_CONFIG.moons.militiaRecoveryPerSec * dt);
    }

    // Moon capture progress when capturing fleet is orbiting unopposed
    if (ms.capturingFaction && ms.capturingFaction !== ms.owner) {
      const capFleet = state.fleets.find(
        (f) => f.faction === ms.capturingFaction && f.sectorId === mDef.parentSectorId && !f.movingToSectorId && f.ships.length > 0
      );
      const defenderPresent = state.fleets.some(
        (f) => f.faction !== ms.capturingFaction && f.sectorId === mDef.parentSectorId && !f.movingToSectorId && f.ships.length > 0
      );
      if (!capFleet || defenderPresent) {
        ms.captureProgress = Math.max(0, ms.captureProgress - dt * 10);
        if (ms.captureProgress <= 0) ms.capturingFaction = null;
      } else if (ms.militia > 0) {
        ms.militia = Math.max(0, ms.militia - dt * 22);
      } else {
        ms.captureProgress += (dt / ECONOMY_CONFIG.moons.captureTime) * 100;
        if (ms.captureProgress >= 100) {
          ms.owner = ms.capturingFaction;
          ms.captureProgress = 0;
          ms.capturingFaction = null;
          ms.raidedBy = null;
          ms.raidTimer = 0;
          ms.militia = 35;
          ms.unrestTimer = ECONOMY_CONFIG.moons.unrestDuration * 0.5;
        }
      }
    }
  }

  // Check sector battles & capture timers
  for (const secDef of GALAXY_SECTORS) {
    const sec = state.sectors[secDef.id];
    const tFleet = state.fleets.find((f) => f.faction === 'thanaric' && f.sectorId === secDef.id && !f.movingToSectorId && f.ships.length > 0);
    const vFleet = state.fleets.find((f) => f.faction === 'vantex' && f.sectorId === secDef.id && !f.movingToSectorId && f.ships.length > 0);

    const hasThanaric = Boolean(tFleet) || (sec.owner === 'thanaric' && (sec.hasBase || sec.structures.includes('defense_station')));
    const hasVantex = Boolean(vFleet) || (sec.owner === 'vantex' && (sec.hasBase || sec.structures.includes('defense_station')));

    if (hasThanaric && hasVantex) {
      const playerPresent = state.playerFaction === 'thanaric' ? Boolean(tFleet) || sec.owner === 'thanaric' : Boolean(vFleet) || sec.owner === 'vantex';
      if (playerPresent) {
        state.pendingBattleSectorId = secDef.id;
        return { autoSaved: false };
      }
      continue;
    }

    const solo: FactionId | null = tFleet ? 'thanaric' : vFleet ? 'vantex' : null;
    const soloFleet = solo === 'thanaric' ? tFleet : solo === 'vantex' ? vFleet : undefined;

    // NEUTRAL PLANETS: brief hold capture, NO siege
    if (sec.owner === null) {
      sec.isBesieged = false;
      sec.siegeProgress = 0;
      sec.siegeFaction = null;
      const cap = stepSectorCapture(
        sec.captureProgress,
        sec.capturingFaction,
        sec.owner,
        solo,
        dt * (12 / Math.max(8, BATTLE_CONFIG.siege.neutralCaptureTime))
      );
      sec.captureProgress = cap.progress;
      sec.capturingFaction = cap.capturingFaction;
      if (cap.captured && cap.owner) {
        sec.owner = cap.owner;
        sec.structures = [];
        sec.exploredBy[cap.owner] = true;
        for (const nb of secDef.neighbors) state.sectors[nb].exploredBy[cap.owner] = true;
        transferPlanetMoons(state, secDef.id, cap.owner);
      }
      continue;
    }

    // HOSTILE PLANETS: require a planetary siege (2-6 min map time; heavy warships speed it up)
    if (solo && solo !== sec.owner && soloFleet) {
      const wasBesieged = Boolean(sec.isBesieged);
      sec.isBesieged = true;
      sec.siegeFaction = solo;
      sec.siegeDurationSec = computeSiegeDurationSec(sec);
      if (!wasBesieged && sec.owner === state.playerFaction) {
        pushAlert(state, 'siege_started', `${secDef.name} is under planetary siege!`, {
          sectorId: secDef.id,
          ttl: 18,
        });
        audio.playSiegeAlarm();
      }
      const speedMult = computeFleetSiegeSpeedMult(soloFleet.ships);
      const rate = (100 / Math.max(60, sec.siegeDurationSec)) * speedMult;
      sec.siegeProgress = Math.min(100, (sec.siegeProgress ?? 0) + rate * dt);
      sec.captureProgress = sec.siegeProgress;
      sec.capturingFaction = solo;

      if (sec.siegeProgress >= 100) {
        const oldOwner = sec.owner;
        sec.owner = solo;
        sec.structures = [];
        sec.hasBase = false;
        sec.baseUnitId = null;
        sec.isBesieged = false;
        sec.siegeProgress = 0;
        sec.siegeFaction = null;
        sec.captureProgress = 0;
        sec.capturingFaction = null;
        sec.exploredBy[solo] = true;
        for (const nb of secDef.neighbors) state.sectors[nb].exploredBy[solo] = true;
        transferPlanetMoons(state, secDef.id, solo);
        pushAlert(
          state,
          'info',
          `${secDef.name} fell to siege (${oldOwner === state.playerFaction ? 'Lost' : 'Captured'})!`,
          { sectorId: secDef.id, ttl: 12 }
        );
      }
    } else {
      // Attacker left or defeated — siege slowly recovers
      if (sec.isBesieged && sec.owner === state.playerFaction) {
        pushAlert(state, 'siege_relieved', `Siege of ${secDef.name} broken!`, {
          sectorId: secDef.id,
          ttl: 10,
        });
      }
      sec.isBesieged = false;
      if ((sec.siegeProgress ?? 0) > 0) {
        sec.siegeProgress = Math.max(0, (sec.siegeProgress ?? 0) - BATTLE_CONFIG.siege.recoveryRatePerSec * dt);
        sec.captureProgress = sec.siegeProgress;
        if (sec.siegeProgress <= 0) {
          sec.siegeFaction = null;
          sec.capturingFaction = null;
        }
      } else {
        sec.captureProgress = 0;
        sec.capturingFaction = null;
      }
    }
  }

  state.winner = checkCampaignWinner(state);

  if (Date.now() - state.autosaveTimestamp > 6000) {
    saveCampaignToStorage(state);
    return { autoSaved: true };
  }
  return { autoSaved: false };
}

export function buildBattleForSector(state: CampaignState, sectorId: string): BattleSimulation {
  const secDef = SECTOR_BY_ID[sectorId];
  const sec = state.sectors[sectorId];
  const playerFaction = state.playerFaction;
  const enemyFaction: FactionId = playerFaction === 'thanaric' ? 'vantex' : 'thanaric';

  const sim = new BattleSimulation({
    playerFaction,
    difficulty: state.difficulty,
    sectorId,
    sectorName: secDef.name,
    planetHue: secDef.planetHue,
    nebulaTint: secDef.nebulaTint,
    playerBonus: getResearchBonus(state, playerFaction),
    enemyBonus: getResearchBonus(state, enemyFaction),
  });
  sim.credits[playerFaction] = state.credits[playerFaction];
  sim.credits[enemyFaction] = state.credits[enemyFaction];

  const spawnFleet = (faction: FactionId, sideX: number, dir: 1 | -1) => {
    if (sec.owner === faction && sec.hasBase && sec.baseUnitId) {
      sim.spawnShip(sec.baseUnitId, faction, sideX - dir * 520, WORLD_H / 2, dir === 1 ? 0 : Math.PI, {
        hullRatio: sec.baseHpRatio,
      });
    }
    if (sec.owner === faction) {
      const defCount = sec.structures.filter((s) => s === 'defense_station').length;
      for (let i = 0; i < defCount; i++) {
        sim.spawnShip(
          faction === 'thanaric' ? 'defense_station_thanaric' : 'defense_station_vantex',
          faction,
          sideX - dir * 200,
          WORLD_H / 2 + (i - (defCount - 1) / 2) * 380,
          dir === 1 ? 0 : Math.PI
        );
      }
    }
    const fleet = state.fleets.find((f) => f.faction === faction && f.sectorId === sectorId && !f.movingToSectorId);
    if (!fleet) return;
    fleet.ships.forEach((sc, idx) => {
      const def = UNITS[sc.unitId];
      if (!def) return;
      const row = idx % 6;
      const col = Math.floor(idx / 6);
      const sx = sideX + dir * (220 + col * 190);
      const sy = WORLD_H / 2 + (row - 2.5) * 205;
      const ent = sim.spawnShip(sc.unitId, faction, sx, sy, dir === 1 ? 0 : Math.PI, {
        campaignShipId: sc.id,
        hullRatio: sc.hullRatio,
        armorRatio: sc.armorRatio,
        shieldRatio: sc.shieldRatio,
        subsystemEngine: sc.subsystemEngine,
        subsystemWeapon: sc.subsystemWeapon,
      });
      if (ent && faction === playerFaction && idx === 0) ent.selected = true;
    });
  };

  spawnFleet(playerFaction, 1180, 1);
  spawnFleet(enemyFaction, WORLD_W - 1180, -1);

  const hasDefStations = sec.structures.includes('defense_station');
  const totalWarships = sim.ships.filter((s) => !UNITS[s.unitId].isStarfighter).length;
  if (sec.hasBase || hasDefStations) {
    sim.battleKind = 'siege';
  } else if (totalWarships >= 10) {
    sim.battleKind = 'fleet';
  } else {
    sim.battleKind = 'skirmish';
  }

  // Populate reinforcement waves for major sieges from nearby friendly worlds & moons
  if (sim.battleKind === 'siege') {
    for (const fac of ['thanaric', 'vantex'] as FactionId[]) {
      const pool: string[] = [];
      const friendlyNeighbors = secDef.neighbors.filter((nb) => state.sectors[nb]?.owner === fac);
      const localMoons = getMoonsForSector(sectorId).filter((m) => state.moons?.[m.id]?.owner === fac);
      const candidates =
        fac === 'thanaric'
          ? ['vigil', 'bastion', 'halberd', 'centurion', 'vindicator']
          : ['vector', 'eclipse', 'crescendo', 'aegis', 'alpha'];
      const neighborShipCount = Math.round(
        friendlyNeighbors.length * BATTLE_CONFIG.reinforcements.bonusPerFriendlyNeighbor +
          localMoons.length * BATTLE_CONFIG.reinforcements.bonusPerMoon
      );
      const total = Math.max(0, Math.min(8, neighborShipCount + (friendlyNeighbors.length > 0 ? 1 : 0)));
      for (let i = 0; i < total; i++) {
        pool.push(candidates[i % candidates.length]);
      }
      sim.reinforcementPool[fac] = pool;
    }
    sim.reinforcementTimer = BATTLE_CONFIG.reinforcements.waveIntervalSec;
  } else {
    sim.reinforcementPool = { thanaric: [], vantex: [] };
    sim.reinforcementTimer = 0;
  }

  return sim;
}

export function applyBattleResultToCampaign(state: CampaignState, sectorId: string, summary: BattleSummary): void {
  const sec = state.sectors[sectorId];
  const playerFaction = state.playerFaction;
  const enemyFaction: FactionId = playerFaction === 'thanaric' ? 'vantex' : 'thanaric';

  state.fleets = state.fleets.filter((f) => !(f.sectorId === sectorId && !f.movingToSectorId));

  if (summary.survivingPlayerShips.length > 0) {
    state.fleets.push({
      id: uid('flt_p'),
      faction: playerFaction,
      sectorId,
      ships: summary.survivingPlayerShips,
      originSectorId: null,
      movingToSectorId: null,
      travelProgress: 0,
      travelDuration: 6.0,
      patrolMoonId: null,
    });
  }
  if (summary.survivingEnemyShips.length > 0) {
    state.fleets.push({
      id: uid('flt_e'),
      faction: enemyFaction,
      sectorId,
      ships: summary.survivingEnemyShips,
      originSectorId: null,
      movingToSectorId: null,
      travelProgress: 0,
      travelDuration: 6.0,
      patrolMoonId: null,
    });
  }

  if (sec.hasBase) {
    if (sec.owner === playerFaction) {
      sec.baseHpRatio = summary.playerBaseHpRatio;
      if (summary.playerBaseHpRatio <= 0.01) {
        sec.hasBase = false;
        sec.owner = enemyFaction;
        transferPlanetMoons(state, sectorId, enemyFaction);
      }
    } else if (sec.owner === enemyFaction) {
      sec.baseHpRatio = summary.enemyBaseHpRatio;
      if (summary.enemyBaseHpRatio <= 0.01) {
        sec.hasBase = false;
        sec.owner = playerFaction;
        transferPlanetMoons(state, sectorId, playerFaction);
      }
    }
  }

  if (summary.winner === playerFaction) {
    state.battlesWon++;
    if (sec.owner !== playerFaction) {
      sec.owner = playerFaction;
      sec.captureProgress = 0;
      sec.capturingFaction = null;
      sec.structures = sec.structures.filter((st) => st !== 'defense_station');
      for (const nb of SECTOR_BY_ID[sectorId].neighbors) {
        state.sectors[nb].exploredBy[playerFaction] = true;
      }
      transferPlanetMoons(state, sectorId, playerFaction);
    }
  }

  state.shipsLost += summary.shipsLost[playerFaction];
  state.enemiesDestroyed += summary.shipsDestroyed[playerFaction];
  state.pendingBattleSectorId = null;
  state.winner = checkCampaignWinner(state);
  saveCampaignToStorage(state);
}
