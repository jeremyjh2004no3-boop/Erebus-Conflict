import type { CampaignState, FactionId, SectorDef, StrategicFleet } from '../data/types';
import { ECONOMY_CONFIG, getUnitEffectiveCost } from '../data/economyConfig';
import { GALAXY_SECTORS, SECTOR_BY_ID } from '../data/galaxy';
import { getMoonsForSector } from '../data/moons';
import { STRUCTURES } from '../data/structures';
import { areTechPrereqsMet, isUnitUnlocked, TECH_TREE } from '../data/techTree';
import { UNITS } from '../data/units';
import {
  captureMoonOrder,
  moveFleetToSector,
  queueMoonUpgrade,
  queueResearch,
  queueStructureBuild,
  queueUnitBuild,
  raidMoon,
} from '../engine/campaign';
import {
  calculateFactionFleetCap,
  calculateFactionFleetSupply,
  calculateFactionIncomeBreakdown,
  canMoveFleetAlongLane,
  countOwnedAndQueuedUnit,
} from '../engine/rules';

export interface StrategicAIDebugInfo {
  personality: 'aggressive' | 'cautious';
  difficulty: string;
  summary: string;
  homeGuardCount: number;
  defenseCount: number;
  attackCount: number;
  topTarget: string | null;
  econPlan: string | null;
  lastDecisionSec: number;
}

type FleetRole = 'home_guard' | 'defense' | 'attack';

function fleetPower(fleet: StrategicFleet): number {
  let pow = 0;
  for (const s of fleet.ships) {
    const def = UNITS[s.unitId];
    if (!def) continue;
    pow += def.threatRating * (0.45 + 0.55 * s.hullRatio);
  }
  return pow;
}

/**
 * Fair Strategic AI obeying the EXACT SAME economy, alloys, upkeep, fleet cap,
 * fog of war, capital build slots, moon rules, lane-border movement, planetary
 * sieges, and tech tree locks as the player. No hidden cheats.
 */
export class StrategicAI {
  private decisionTimer = 1.2;
  private fleetRoles = new Map<string, FleetRole>();
  private debugInfo: StrategicAIDebugInfo = {
    personality: 'aggressive',
    difficulty: 'normal',
    summary: 'Initializing command evaluation',
    homeGuardCount: 0,
    defenseCount: 0,
    attackCount: 0,
    topTarget: null,
    econPlan: null,
    lastDecisionSec: 0,
  };

  public getDebugInfo(): StrategicAIDebugInfo {
    return this.debugInfo;
  }

  private scoreSectorTarget(
    state: CampaignState,
    aiFaction: FactionId,
    secDef: SectorDef,
    fromSectorId: string,
    personality: 'aggressive' | 'cautious'
  ): number {
    const sec = state.sectors[secDef.id];
    if (!sec) return -999;

    const explored = Boolean(sec.exploredBy?.[aiFaction]);
    const incomeScore = secDef.income * (secDef.richness === 'high' ? 1.4 : secDef.richness === 'medium' ? 1.1 : 0.85);
    const moonDefs = getMoonsForSector(secDef.id);
    const moonBonus = moonDefs.length * 10;

    // Border & exposure evaluation
    const ownedNeighbors = secDef.neighbors.filter((nb) => state.sectors[nb]?.owner === aiFaction).length;
    const enemyNeighbors = secDef.neighbors.filter((nb) => state.sectors[nb]?.owner === state.playerFaction).length;
    const exposurePenalty = enemyNeighbors * (personality === 'cautious' ? 14 : 6);

    let ownershipScore = 0;
    if (sec.owner === null) ownershipScore = 32;
    else if (sec.owner !== aiFaction) ownershipScore = personality === 'aggressive' ? 42 : 24;
    else ownershipScore = -50;

    // Urgency if an owned world is under siege
    const reliefBonus = sec.owner === aiFaction && sec.isBesieged ? 110 : 0;

    // Enemy threat only counts if explored (fair fog of war!)
    let enemyThreat = 0;
    if (explored) {
      const hostiles = state.fleets.filter(
        (f) => f.faction !== aiFaction && f.sectorId === secDef.id && !f.movingToSectorId && f.ships.length > 0
      );
      for (const hf of hostiles) enemyThreat += fleetPower(hf);
      if (sec.owner !== aiFaction && sec.hasBase) enemyThreat += 120;
      if (sec.owner !== aiFaction) enemyThreat += sec.structures.filter((s) => s === 'defense_station').length * 36;
    } else {
      enemyThreat = 15; // cautious uncertainty for unscouted worlds
    }

    const fromMatch = secDef.id === fromSectorId ? -20 : 0;
    const adjacencyBonus = ownedNeighbors * 8;
    const threatPenalty = enemyThreat * (personality === 'cautious' ? 0.52 : 0.3);

    return incomeScore + moonBonus + ownershipScore + reliefBonus + adjacencyBonus + fromMatch - exposurePenalty - threatPenalty;
  }

  public update(state: CampaignState, dt: number): void {
    if (state.winner || state.pendingBattleSectorId) return;
    this.decisionTimer -= dt;
    if (this.decisionTimer > 0) return;

    const personality: 'aggressive' | 'cautious' = state.aiPersonality ?? 'aggressive';
    const baseInterval = state.difficulty === 'hard' ? 1.4 : state.difficulty === 'normal' ? 2.2 : 3.6;
    // Slight deterministic jitter so updates never spike with other timers
    this.decisionTimer = baseInterval + (Math.sin(state.elapsedTime * 1.7) * 0.2);

    const aiFaction: FactionId = state.playerFaction === 'thanaric' ? 'vantex' : 'thanaric';
    const enemyFaction = state.playerFaction;
    const homeId = aiFaction === 'thanaric' ? 'thanaric_prime' : 'vantex_prime';
    const home = state.sectors[homeId];
    if (!home || home.owner !== aiFaction) return;

    const income = calculateFactionIncomeBreakdown(state, aiFaction);
    const credits = state.credits[aiFaction];
    const alloys = state.alloys?.[aiFaction] ?? 0;
    let econPlan = 'Balanced expansion';

    // 1. Structures — aggressively develop mining, forward shipyards & border defenses (up to 2/tick)
    const ownedSectors = GALAXY_SECTORS.filter((s) => state.sectors[s.id]?.owner === aiFaction);
    let builtStructures = 0;
    for (const secDef of ownedSectors) {
      if (builtStructures >= 2) break;
      const sec = state.sectors[secDef.id];
      if (!sec || sec.isBesieged) continue;
      if (sec.structures.length >= secDef.buildSlots) continue;
      const queuedHere = state.buildQueues[aiFaction].some((q) => q.kind === 'structure' && q.sectorId === secDef.id);
      if (queuedHere) continue;

      const curCredits = state.credits[aiFaction];
      const curAlloys = state.alloys?.[aiFaction] ?? 0;
      const isBorder = secDef.neighbors.some((nb) => state.sectors[nb]?.owner === enemyFaction);
      if (isBorder && !sec.structures.includes('defense_station') && curCredits >= STRUCTURES.defense_station.cost && curAlloys >= STRUCTURES.defense_station.alloyCost) {
        queueStructureBuild(state, aiFaction, 'defense_station', secDef.id);
        econPlan = `Fortifying ${secDef.name}`;
        builtStructures++;
        continue;
      }
      if (!sec.structures.includes('mining_station') && curCredits >= STRUCTURES.mining_station.cost && curAlloys >= STRUCTURES.mining_station.alloyCost) {
        queueStructureBuild(state, aiFaction, 'mining_station', secDef.id);
        econPlan = `Mining at ${secDef.name}`;
        builtStructures++;
        continue;
      }
      if (!sec.structures.includes('orbital_shipyard') && secDef.richness !== 'low' && curCredits >= STRUCTURES.orbital_shipyard.cost && curAlloys >= STRUCTURES.orbital_shipyard.alloyCost) {
        queueStructureBuild(state, aiFaction, 'orbital_shipyard', secDef.id);
        econPlan = `Shipyard at ${secDef.name}`;
        builtStructures++;
        continue;
      }
      if (!sec.structures.includes('sensor_array') && curCredits >= STRUCTURES.sensor_array.cost && curAlloys >= STRUCTURES.sensor_array.alloyCost) {
        queueStructureBuild(state, aiFaction, 'sensor_array', secDef.id);
        econPlan = `Sensors at ${secDef.name}`;
        builtStructures++;
      }
    }

    // 2. Fair tech tree progression
    if (!state.buildQueues[aiFaction].some((q) => q.kind === 'research')) {
      const nextNode = TECH_TREE[aiFaction].find(
        (n) =>
          !state.completedResearch[aiFaction].includes(n.id) &&
          areTechPrereqsMet(aiFaction, n.id, state.completedResearch[aiFaction]) &&
          credits >= n.creditCost &&
          alloys >= n.alloyCost
      );
      if (nextNode) {
        queueResearch(state, aiFaction, nextNode.id);
        econPlan = `Researching ${nextNode.name}`;
      }
    }

    // 3. Moon upgrades when surplus allows
    if (credits >= ECONOMY_CONFIG.moons.upgradeCreditCost + 150 && alloys >= ECONOMY_CONFIG.moons.upgradeAlloyCost + 35) {
      for (const secDef of ownedSectors) {
        if (state.sectors[secDef.id]?.isBesieged) continue;
        const mDef = getMoonsForSector(secDef.id).find((m) => {
          const ms = state.moons?.[m.id];
          return ms && ms.owner === aiFaction && !ms.upgraded && ms.unrestTimer <= 0;
        });
        if (mDef) {
          queueMoonUpgrade(state, aiFaction, mDef.id);
          econPlan = `Upgrading moon ${mDef.name}`;
          break;
        }
      }
    }

    // 4. Build ships strictly countering scouted player composition & honoring upkeep
    const cap = calculateFactionFleetCap(state, aiFaction);
    const used = calculateFactionFleetSupply(state, aiFaction);
    const reserveCredits = personality === 'cautious' ? 280 : 140;
    const canSustainUpkeep = income.netCredits > (personality === 'cautious' ? 2.5 : 0.8) || credits > reserveCredits + 220;

    // Count scouted enemy ship classes (fair fog of war)
    let scoutedCapitals = 0;
    let scoutedSmall = 0;
    for (const f of state.fleets) {
      if (f.faction !== enemyFaction || f.movingToSectorId) continue;
      if (!state.sectors[f.sectorId]?.exploredBy?.[aiFaction]) continue;
      for (const s of f.ships) {
        const cls = UNITS[s.unitId]?.shipClass;
        if (cls === 'capital' || cls === 'cruiser') scoutedCapitals++;
        else if (cls === 'corvette' || cls === 'frigate') scoutedSmall++;
      }
    }

    if (canSustainUpkeep && used < cap - 1 && state.buildQueues[aiFaction].filter((q) => q.kind === 'unit').length < 4) {
      const unlockedList = Object.values(UNITS).filter(
        (u) =>
          u.faction === aiFaction &&
          !u.isStarfighter &&
          u.shipClass !== 'base' &&
          u.shipClass !== 'structure' &&
          isUnitUnlocked(aiFaction, u.id, state.completedResearch[aiFaction])
      );
      const affordable = unlockedList.filter((u) => {
        const price = getUnitEffectiveCost(u, countOwnedAndQueuedUnit(state, aiFaction, u.id));
        const sup = ECONOMY_CONFIG.supplyOverrides[u.id] ?? u.fleetSupply;
        return state.credits[aiFaction] >= price.credits && (state.alloys?.[aiFaction] ?? 0) >= price.alloys && used + sup <= cap;
      });
      if (affordable.length > 0) {
        // Counter scouted enemy fleet mix
        affordable.sort((a, b) => {
          const score = (u: typeof a) => {
            let v = u.threatRating;
            if (scoutedCapitals >= 2 && (u.shipClass === 'capital' || u.shipClass === 'cruiser')) v += 24;
            if (scoutedSmall >= 4 && (u.shipClass === 'frigate' || u.shipClass === 'corvette')) v += 18;
            if (personality === 'aggressive' && u.shipClass === 'capital') v += 12;
            if (ownedSectors.length < 6 && (u.shipClass === 'corvette' || u.shipClass === 'frigate')) v += 16;
            return v;
          };
          return score(b) - score(a);
        });
        // Build at forward orbital shipyards when available so reinforcements hit the frontier fast
        const forwardShipyard = ownedSectors.find(
          (s) =>
            s.id !== homeId &&
            !state.sectors[s.id]?.isBesieged &&
            state.sectors[s.id]?.structures.includes('orbital_shipyard')
        );
        const buildHome =
          forwardShipyard && Math.random() < 0.55
            ? forwardShipyard.id
            : !home.isBesieged
            ? homeId
            : forwardShipyard?.id ?? homeId;
        if (!state.sectors[buildHome]?.isBesieged) {
          queueUnitBuild(state, aiFaction, affordable[0].id, buildHome);
          econPlan = `Building ${affordable[0].name}`;
        }
      }
    }

    // 5. Assign fleet roles: Home Guard, Defense, Attack
    const allAiFleets = state.fleets.filter((f) => f.faction === aiFaction && f.ships.length > 0);
    const liveIds = new Set(allAiFleets.map((f) => f.id));
    for (const id of this.fleetRoles.keys()) {
      if (!liveIds.has(id)) this.fleetRoles.delete(id);
    }

    let homeGuardCount = 0;
    let defenseCount = 0;
    let attackCount = 0;
    let topTarget: string | null = null;
    let summary = 'Holding territory';

    // Identify any besieged owned sector needing urgent relief
    const besiegedOwned = ownedSectors.find((s) => state.sectors[s.id]?.isBesieged) ?? null;

    // Assign roles cleanly — keep leaner home guard so main fleets expand aggressively across 46 worlds
    const sortedByPower = [...allAiFleets].sort((a, b) => fleetPower(b) - fleetPower(a));
    sortedByPower.forEach((f, idx) => {
      if (f.sectorId === homeId && sortedByPower.length > 2 && idx === sortedByPower.length - 1 && f.ships.length <= 3) {
        this.fleetRoles.set(f.id, 'home_guard');
      } else if (besiegedOwned && idx === 0) {
        this.fleetRoles.set(f.id, 'defense');
      } else if (f.ships.length >= (personality === 'aggressive' ? 2 : 4)) {
        this.fleetRoles.set(f.id, 'attack');
      } else {
        this.fleetRoles.set(f.id, 'defense');
      }
    });

    for (const fleet of allAiFleets) {
      const role = this.fleetRoles.get(fleet.id) ?? 'attack';
      if (role === 'home_guard') homeGuardCount++;
      else if (role === 'defense') defenseCount++;
      else attackCount++;
    }

    // 6. Execute movement & moon raids/captures for idle fleets strictly obeying lane-border rules
    const idleFleets = allAiFleets.filter((f) => !f.movingToSectorId);
    for (const fleet of idleFleets) {
      const role = this.fleetRoles.get(fleet.id) ?? 'attack';
      const secDef = SECTOR_BY_ID[fleet.sectorId];
      if (!secDef) continue;
      const avgHull = fleet.ships.reduce((a, s) => a + s.hullRatio, 0) / Math.max(1, fleet.ships.length);

      // Raid or capture unowned/hostile moons at current world
      const localMoons = getMoonsForSector(fleet.sectorId);
      const targetMoon = localMoons.find((m) => {
        const ms = state.moons?.[m.id];
        return ms && ms.owner !== aiFaction && !ms.capturingFaction && !ms.raidedBy;
      });
      if (targetMoon) {
        const ms = state.moons[targetMoon.id];
        if (ms.owner === enemyFaction && (personality === 'aggressive' || fleet.ships.length < 4)) {
          raidMoon(state, aiFaction, targetMoon.id);
          summary = `Raiding moon ${targetMoon.name}`;
        } else {
          captureMoonOrder(state, aiFaction, targetMoon.id);
          summary = `Capturing moon ${targetMoon.name}`;
        }
        continue;
      }

      // Retreat battered fleet back toward friendly shipyard/home
      const retreatHullThreshold = personality === 'cautious' ? 0.56 : 0.42;
      if (avgHull < retreatHullThreshold && fleet.sectorId !== homeId && state.difficulty !== 'easy') {
        const safeStep = secDef.neighbors.find((nb) => {
          const check = canMoveFleetAlongLane(state, aiFaction, fleet.sectorId, nb);
          return check.allowed && (nb === homeId || state.sectors[nb]?.owner === aiFaction);
        });
        if (safeStep) {
          moveFleetToSector(state, fleet.id, safeStep);
          summary = `Pulling fleet back to ${SECTOR_BY_ID[safeStep]?.name ?? safeStep}`;
          continue;
        }
      }

      // Relieve besieged owned neighbor
      if (besiegedOwned) {
        const towardRelief = secDef.neighbors.find((nb) => {
          if (nb === besiegedOwned.id) return canMoveFleetAlongLane(state, aiFaction, fleet.sectorId, nb).allowed;
          return (
            state.sectors[nb]?.owner === aiFaction &&
            SECTOR_BY_ID[nb]?.neighbors.includes(besiegedOwned.id) &&
            canMoveFleetAlongLane(state, aiFaction, fleet.sectorId, nb).allowed
          );
        });
        if (towardRelief) {
          moveFleetToSector(state, fleet.id, towardRelief);
          topTarget = besiegedOwned.name;
          summary = `Relieving siege at ${besiegedOwned.name}`;
          continue;
        }
      }

      // Home guard only stays pinned when owning a single world or facing direct invasion
      if (role === 'home_guard' && !besiegedOwned && ownedSectors.length > 2 && fleet.ships.length < 4) {
        summary = 'Guarding home sector';
        continue;
      }

      const myPow = fleetPower(fleet);
      const allowedNeighbors = secDef.neighbors
        .map((id) => SECTOR_BY_ID[id])
        .filter((nb): nb is SectorDef => Boolean(nb) && canMoveFleetAlongLane(state, aiFaction, fleet.sectorId, nb.id).allowed);

      if (allowedNeighbors.length === 0) continue;

      const hasAdjacentNeutral = allowedNeighbors.some((nb) => state.sectors[nb.id]?.owner === null);
      // Dispatch rapid expansion detachments (2-3 ships) toward adjacent neutral worlds!
      const minAttackShips = hasAdjacentNeutral && personality === 'aggressive'
        ? 2
        : state.difficulty === 'hard'
        ? personality === 'aggressive' ? 3 : 4
        : state.difficulty === 'normal'
        ? personality === 'aggressive' ? 3 : 5
        : 5;

      if (fleet.ships.length < minAttackShips) {
        summary = `Massing fleet (${fleet.ships.length}/${minAttackShips})`;
        continue;
      }

      const scored = allowedNeighbors
        .map((nb) => {
          let score = this.scoreSectorTarget(state, aiFaction, nb, fleet.sectorId, personality);
          const nbState = state.sectors[nb.id];
          // Avoid hopeless fights if enemy strength is scouted & far stronger
          if (nbState?.exploredBy?.[aiFaction] && nbState.owner !== aiFaction) {
            const defFleets = state.fleets.filter(
              (f) => f.faction !== aiFaction && f.sectorId === nb.id && !f.movingToSectorId && f.ships.length > 0
            );
            const defPow = defFleets.reduce((acc, df) => acc + fleetPower(df), 0) + (nbState.hasBase ? 110 : 0);
            const requiredRatio = personality === 'cautious' ? 0.90 : 0.72;
            if (defPow > 0 && myPow < defPow * requiredRatio && state.difficulty !== 'easy') {
              score -= 140;
            }
          }
          // Cut supply lines by favoring exposed border worlds with moons
          if (nbState?.owner === enemyFaction && getMoonsForSector(nb.id).length > 0) {
            score += 18;
          }
          // Extra drive to grab untouched neutral worlds rapidly
          if (nbState?.owner === null) {
            score += personality === 'aggressive' ? 28 : 14;
          }
          return { nb, score };
        })
        .sort((a, b) => b.score - a.score);

      const best = scored[0];
      if (best && best.score > -18) {
        moveFleetToSector(state, fleet.id, best.nb.id);
        topTarget = best.nb.name;
        summary =
          state.sectors[best.nb.id]?.owner === null
            ? `Expanding to ${best.nb.name}`
            : state.sectors[best.nb.id]?.owner === enemyFaction
            ? `Assaulting ${best.nb.name}`
            : `Repositioning to ${best.nb.name}`;
      }
    }

    this.debugInfo = {
      personality,
      difficulty: state.difficulty,
      summary,
      homeGuardCount,
      defenseCount,
      attackCount,
      topTarget,
      econPlan,
      lastDecisionSec: Math.round(state.elapsedTime),
    };
  }
}
