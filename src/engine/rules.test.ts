import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyDamage,
  updateShieldRegen,
  isDetectedBySensor,
  stepSectorCapture,
  SHIELD_REGEN_DELAY,
  getEffectiveSpeed,
  calculateFactionIncome,
  calculateFactionIncomeBreakdown,
  calculateFactionFleetCap,
  areSectorsConnected,
} from './rules';
import { UNITS, PLAYABLE_UNIT_IDS } from '../data/units';
import { WEAPONS } from '../data/weapons';
import { GALAXY_SECTORS } from '../data/galaxy';
import { ECONOMY_CONFIG, getUnitBuildTime, getUnitEffectiveCost } from '../data/economyConfig';
import { isUnitUnlocked, STARTER_UNLOCKED_UNITS, TECH_TREE } from '../data/techTree';
import {
  createInitialCampaign,
  getFacilityCapitalSlotCount,
  queueUnitBuild,
  stepCampaign,
  transferPlanetMoons,
} from './campaign';
import type { CampaignState } from '../data/types';

test('all 35 playable units have valid weapon, hangar, and stat references', () => {
  assert.equal(PLAYABLE_UNIT_IDS.length, 35);
  for (const id of PLAYABLE_UNIT_IDS) {
    const u = UNITS[id];
    assert.ok(u, `Missing unit ${id}`);
    for (const hp of u.hardpoints) {
      assert.ok(WEAPONS[hp.weaponId], `Unit ${id} references unknown weapon ${hp.weaponId}`);
    }
    for (const h of u.hangars) {
      assert.ok(UNITS[h.unitId], `Unit ${id} hangar references unknown fighter ${h.unitId}`);
    }
  }
});

test('only Revenant Defender among starfighters has energy shields', () => {
  for (const id of PLAYABLE_UNIT_IDS) {
    const u = UNITS[id];
    if (u.isStarfighter) {
      if (u.id === 'revenant') {
        assert.ok(u.maxShield > 0, 'Revenant must have shields');
      } else {
        assert.equal(u.maxShield, 0, `${u.name} should have no shields`);
      }
    }
  }
});

test('damage applies Shield -> Armor -> Hull with Ion x2 vs shield and Railgun x1.5 vs armor', () => {
  const targetDef = UNITS['mars'];
  const ion = WEAPONS['ion_medium'];
  const res1 = applyDamage(
    { shield: 100, armor: 100, hull: 100, timeSinceHit: 0, subsystemEngine: 100, subsystemWeapon: 100, marked: false },
    targetDef,
    ion,
    40,
    { accuracyRoll: 0.01 }
  );
  assert.equal(res1.shield, 20);
  assert.equal(res1.armor, 100);
  assert.equal(res1.hull, 100);

  const rail = WEAPONS['railgun_light'];
  const res2 = applyDamage(
    { shield: 0, armor: 100, hull: 100, timeSinceHit: 0, subsystemEngine: 100, subsystemWeapon: 100, marked: false },
    targetDef,
    rail,
    40,
    { accuracyRoll: 0.01 }
  );
  assert.equal(res2.armor, 40);
  assert.equal(res2.hull, 100);
});

test('rear hits deal heavier engine subsystem damage than frontal hits', () => {
  const targetDef = UNITS['legatus'];
  const plasma = WEAPONS['plasma_heavy'];
  const front = applyDamage(
    { shield: 0, armor: 200, hull: 200, timeSinceHit: 0, subsystemEngine: 100, subsystemWeapon: 100, marked: false },
    targetDef,
    plasma,
    100,
    { accuracyRoll: 0.01, rearHit: false }
  );
  const rear = applyDamage(
    { shield: 0, armor: 200, hull: 200, timeSinceHit: 0, subsystemEngine: 100, subsystemWeapon: 100, marked: false },
    targetDef,
    plasma,
    100,
    { accuracyRoll: 0.01, rearHit: true }
  );
  assert.ok(rear.subsystemEngine < front.subsystemEngine, 'Rear hit should cripple engines harder');
});

test('shields only regenerate after 6 seconds without damage', () => {
  assert.equal(updateShieldRegen(50, 200, 20, SHIELD_REGEN_DELAY - 0.1, 1), 50);
  assert.equal(updateShieldRegen(50, 200, 20, SHIELD_REGEN_DELAY, 1), 70);
  assert.equal(updateShieldRegen(195, 200, 20, SHIELD_REGEN_DELAY + 2, 1), 200);
});

test('target marking increases damage by 25%', () => {
  const targetDef = UNITS['legatus'];
  const plasma = WEAPONS['plasma_medium'];
  const unmarked = applyDamage(
    { shield: 500, armor: 500, hull: 500, timeSinceHit: 0, subsystemEngine: 100, subsystemWeapon: 100, marked: false },
    targetDef,
    plasma,
    100,
    { accuracyRoll: 0.01 }
  );
  const marked = applyDamage(
    { shield: 500, armor: 500, hull: 500, timeSinceHit: 0, subsystemEngine: 100, subsystemWeapon: 100, marked: true },
    targetDef,
    plasma,
    100,
    { accuracyRoll: 0.01 }
  );
  assert.equal(unmarked.shieldDamage, 100);
  assert.equal(marked.shieldDamage, 125);
});

test('large weapons have lower hit chance against small evasive fighters', () => {
  const fighter = UNITS['phantom'];
  const heavy = WEAPONS['plasma_heavy'];
  const flak = WEAPONS['flak_rapid'];
  const heavyMiss = applyDamage(
    { shield: 0, armor: 10, hull: 30, timeSinceHit: 0, subsystemEngine: 100, subsystemWeapon: 100, marked: false },
    fighter,
    heavy,
    50,
    { accuracyRoll: 0.45 }
  );
  const flakHit = applyDamage(
    { shield: 0, armor: 10, hull: 30, timeSinceHit: 0, subsystemEngine: 100, subsystemWeapon: 100, marked: false },
    fighter,
    flak,
    12,
    { accuracyRoll: 0.45 }
  );
  assert.equal(heavyMiss.evaded, true);
  assert.equal(flakHit.evaded, false);
});

test('cloaked units evade detection outside reduced sensor range', () => {
  assert.equal(isDetectedBySensor(0, 0, 500, 300, 0, true, 0.4), false);
  assert.equal(isDetectedBySensor(0, 0, 500, 150, 0, true, 0.4), true);
  assert.equal(isDetectedBySensor(0, 0, 500, 450, 0, false, 1.0), true);
});

test('boarding and engine damage reduce ship speed cleanly', () => {
  assert.equal(getEffectiveSpeed(100, 100, 0, 0), 100);
  assert.equal(getEffectiveSpeed(100, 100, 2, 0), 50);
  assert.equal(getEffectiveSpeed(100, 100, 0, 3), 15);
  assert.equal(getEffectiveSpeed(100, 20, 0, 0), 30);
});

test('sector capture completes after holding an uncontested sector', () => {
  const step1 = stepSectorCapture(0, null, null, 'thanaric', 6);
  assert.equal(step1.captured, false);
  assert.equal(Math.round(step1.progress), 50);
  const step2 = stepSectorCapture(step1.progress, step1.capturingFaction, step1.owner, 'thanaric', 6.1);
  assert.equal(step2.captured, true);
  assert.equal(step2.owner, 'thanaric');
});

test('galaxy connectivity, halved credit economy, upkeep, alloys, and fleet cap match economyConfig', () => {
  assert.equal(GALAXY_SECTORS.length, 46);
  assert.equal(areSectorsConnected('thanaric_prime', 'iron_gate'), true);
  assert.equal(areSectorsConnected('thanaric_prime', 'vantex_prime'), false);

  // Verify every hyperlane link is bidirectional & all 46 worlds are reachable from thanaric_prime
  const byId = new Map(GALAXY_SECTORS.map((s) => [s.id, s]));
  for (const s of GALAXY_SECTORS) {
    assert.ok(s.neighbors.length > 0, `Sector ${s.id} must have at least one hyperlane`);
    for (const nb of s.neighbors) {
      const target = byId.get(nb);
      assert.ok(target, `Sector ${s.id} references unknown neighbor ${nb}`);
      assert.ok(target.neighbors.includes(s.id), `Hyperlane ${s.id} -> ${nb} is not symmetric`);
    }
  }
  const visited = new Set<string>(['thanaric_prime']);
  const queue = ['thanaric_prime'];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (const nb of byId.get(cur)!.neighbors) {
      if (!visited.has(nb)) {
        visited.add(nb);
        queue.push(nb);
      }
    }
  }
  assert.equal(visited.size, GALAXY_SECTORS.length, 'All 46 sectors must form a single connected graph');

  const mockCampaign = {
    difficulty: 'normal',
    playerFaction: 'thanaric',
    elapsedTime: 0,
    credits: { thanaric: 500, vantex: 500 },
    alloys: { thanaric: 200, vantex: 200 },
    sectors: {
      thanaric_prime: {
        id: 'thanaric_prime',
        owner: 'thanaric',
        exploredBy: { thanaric: true, vantex: false },
        structures: ['mining_station', 'orbital_shipyard'],
        captureProgress: 0,
        capturingFaction: null,
        hasBase: true,
        baseUnitId: 'thanaric_base',
        baseHpRatio: 1,
      },
    },
    moons: {},
    fleets: [],
    buildQueues: { thanaric: [], vantex: [] },
    completedResearch: { thanaric: [], vantex: [] },
    selectedSectorId: null,
    selectedMoonId: null,
    selectedFleetId: null,
    pendingBattleSectorId: null,
    winner: null,
    autosaveTimestamp: 0,
    battlesWon: 0,
    shipsLost: 0,
    enemiesDestroyed: 0,
    speed: 1,
    alerts: [],
    constructionPaused: { thanaric: false, vantex: false },
  } as unknown as CampaignState;

  const bd = calculateFactionIncomeBreakdown(mockCampaign, 'thanaric');
  assert.equal(bd.grossCredits, (18 + 14) * ECONOMY_CONFIG.creditIncomeMultiplier);
  assert.equal(calculateFactionIncome(mockCampaign, 'thanaric'), bd.netCredits);
  assert.ok(bd.alloys > 0, 'Should generate alloys from sector and mining station');
  assert.equal(
    calculateFactionFleetCap(mockCampaign, 'thanaric'),
    ECONOMY_CONFIG.baseFleetCap + ECONOMY_CONFIG.fleetCapPerSector + ECONOMY_CONFIG.structures.orbital_shipyard.fleetCapBonus
  );
});

test('capital/cruiser cost multipliers, +25% escalating cost, and 60-150s capital build time', () => {
  const cap = UNITS['imperator'];
  const cruiser = UNITS['legatus'];
  const corvette = UNITS['vindicator'];

  const baseCap = getUnitEffectiveCost(cap, 0);
  const secondCap = getUnitEffectiveCost(cap, 1);
  assert.equal(baseCap.credits, Math.round(cap.cost * 2.5));
  assert.equal(secondCap.credits, Math.round(baseCap.credits * 1.25));

  const cruiserCost = getUnitEffectiveCost(cruiser, 0);
  assert.equal(cruiserCost.credits, Math.round(cruiser.cost * 1.5));

  const corvCost = getUnitEffectiveCost(corvette, 0);
  assert.equal(corvCost.credits, Math.round(corvette.cost * 1.0));

  const capTime = getUnitBuildTime(cap, 1);
  assert.ok(capTime >= 60 && capTime <= 150, `Capital build time ${capTime}s out of 60..150s`);
});

test('tech tree ships are locked at start and starter fleet only uses unlocked units', () => {
  const c = createInitialCampaign('thanaric', 'normal');
  assert.equal(isUnitUnlocked('thanaric', 'mars', c.completedResearch.thanaric), false);
  assert.equal(isUnitUnlocked('thanaric', 'imperator', c.completedResearch.thanaric), false);
  assert.equal(isUnitUnlocked('thanaric', 'vindicator', c.completedResearch.thanaric), true);

  for (const s of c.fleets.filter((f) => f.faction === 'thanaric')[0].ships) {
    assert.ok(
      STARTER_UNLOCKED_UNITS.thanaric.includes(s.unitId),
      `Starter fleet contains locked ship ${s.unitId}`
    );
  }

  // Attempting to queue locked cruiser fails
  const lockErr = queueUnitBuild(c, 'thanaric', 'mars', 'thanaric_prime');
  assert.ok(lockErr, 'Locked cruiser must not be buildable before research');
});

test('capital slot limit is 1 per facility and planet flip transfers moons with unrest', () => {
  const c = createInitialCampaign('thanaric', 'normal');
  c.credits.thanaric = 50000;
  c.alloys.thanaric = 50000;
  c.completedResearch.thanaric.push(...TECH_TREE.thanaric.map((t) => t.id));

  const slots = getFacilityCapitalSlotCount(c, 'thanaric', 'thanaric_prime');
  assert.equal(slots.max, 1);

  const err1 = queueUnitBuild(c, 'thanaric', 'aurelius', 'thanaric_prime');
  assert.equal(err1, null);
  const err2 = queueUnitBuild(c, 'thanaric', 'imperator', 'thanaric_prime');
  assert.ok(err2, 'Second concurrent capital at same facility must be blocked');

  transferPlanetMoons(c, 'thanaric_prime', 'vantex');
  const primeMoons = Object.values(c.moons).filter((m) => m.parentSectorId === 'thanaric_prime');
  assert.ok(primeMoons.length > 0);
  for (const m of primeMoons) {
    assert.equal(m.owner, 'vantex');
    assert.ok(m.unrestTimer > 0, 'Transferred moon must begin unrest period');
  }
});

test('upkeep floor never pushes credits below 0 and pauses construction', () => {
  const c = createInitialCampaign('thanaric', 'normal');
  c.credits.thanaric = 0;
  const playerFleet = c.fleets.find((f) => f.faction === 'thanaric')!;
  for (let i = 0; i < 12; i++) {
    playerFleet.ships.push({
      id: `imp_${i}`,
      unitId: 'imperator',
      hullRatio: 1,
      armorRatio: 1,
      shieldRatio: 1,
      subsystemEngine: 100,
      subsystemWeapon: 100,
    });
  }
  c.buildQueues.thanaric.push({
    id: 'qtest',
    kind: 'unit',
    targetId: 'vindicator',
    label: 'Vindicator',
    remainingTime: 10,
    totalTime: 10,
    cost: 100,
    sectorId: 'thanaric_prime',
  });
  stepCampaign(c, 1);
  assert.ok(c.credits.thanaric >= 0, 'Credits must never drop below 0');
  assert.equal(c.constructionPaused.thanaric, true, 'Construction must pause when broke under upkeep');
  assert.equal(c.buildQueues.thanaric[0].remainingTime, 10, 'Paused queue must not advance');
});

test('non-starfighter warships are scaled 200% relative to starfighters with valid finite dimensions', () => {
  assert.ok(UNITS['imperator'].length / UNITS['piercer'].length >= 15, 'Dreadnought should tower over fighters');
  assert.ok(UNITS['mars'].length / UNITS['piercer'].length >= 12, 'Mars Destroyer should dwarf fighters');
  for (const u of Object.values(UNITS)) {
    assert.ok(Number.isFinite(u.length) && u.length > 0, `${u.id} invalid length`);
    assert.ok(Number.isFinite(u.width) && u.width > 0, `${u.id} invalid width`);
    assert.ok(Number.isFinite(u.radius) && u.radius > 0, `${u.id} invalid radius`);
    for (const hp of u.hardpoints) {
      assert.ok(Number.isFinite(hp.x) && Number.isFinite(hp.y), `${u.id} invalid hardpoint`);
    }
  }
});
