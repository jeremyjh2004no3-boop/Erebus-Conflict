import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canFireInArc,
  computeFleetSpeedCap,
  computeFormationSlots,
  evaluateCrossingTheT,
  isRearEngineHit,
  resolveHullSeparations,
  shipClassRank,
  shipHullDimensions,
  stepMovementBody,
  testObbOverlap,
  type MovementBody,
} from './movement';

function makeBody(
  id: string,
  faction: 'thanaric' | 'vantex',
  shipClass: string,
  x: number,
  y: number,
  heading: number,
  targetX: number,
  targetY: number,
  radius = 40
): MovementBody {
  const dims = shipHullDimensions(radius, shipClass);
  const rank = shipClassRank(shipClass);
  const maxSpeed = shipClass === 'capital' ? 34 : shipClass === 'cruiser' ? 48 : shipClass === 'frigate' ? 62 : 84;
  return {
    id,
    faction,
    isFighter: shipClass === 'fighter',
    rank,
    x,
    y,
    heading,
    speed: 0,
    vx: 0,
    vy: 0,
    halfLength: dims.halfLength,
    halfWidth: dims.halfWidth,
    safetyRadius: dims.safetyRadius,
    mass: dims.mass,
    maxSpeed,
    acceleration: maxSpeed * 0.45,
    deceleration: maxSpeed * 0.65,
    turnRate: shipClass === 'capital' ? 0.32 : shipClass === 'cruiser' ? 0.55 : 0.95,
    targetX,
    targetY,
    alt: shipClass === 'fighter' ? 28 : 0,
  };
}

function assertNoHullOverlaps(bodies: MovementBody[], label: string) {
  for (let i = 0; i < bodies.length; i++) {
    for (let j = i + 1; j < bodies.length; j++) {
      const a = bodies[i];
      const b = bodies[j];
      if (a.isFighter || b.isFighter) continue;
      const overlap = testObbOverlap(
        a.x,
        a.y,
        a.heading,
        a.halfLength,
        a.halfWidth,
        b.x,
        b.y,
        b.heading,
        b.halfLength,
        b.halfWidth,
        0
      );
      assert.equal(overlap, null, `${label}: Hulls overlapped between ${a.id} and ${b.id}`);
    }
  }
}

test('head-on fleets steer clear and never overlap hulls', () => {
  const fleetA = [
    makeBody('a1', 'thanaric', 'cruiser', 1000, 1950, 0, 3000, 1950, 38),
    makeBody('a2', 'thanaric', 'frigate', 1000, 2050, 0, 3000, 2050, 26),
  ];
  const fleetB = [
    makeBody('b1', 'vantex', 'cruiser', 2200, 1950, Math.PI, 400, 1950, 38),
    makeBody('b2', 'vantex', 'frigate', 2200, 2050, Math.PI, 400, 2050, 26),
  ];
  const all = [...fleetA, ...fleetB];

  const dt = 0.05;
  for (let step = 0; step < 900; step++) {
    for (const b of all) stepMovementBody(b, all, dt, 6800, 4000);
    resolveHullSeparations(all, 10);
    assertNoHullOverlaps(all, `head-on step ${step}`);
  }
});

test('crossing paths: smaller ship yields to larger ship without overlap', () => {
  const capital = makeBody('cap', 'thanaric', 'capital', 1800, 2000, 0, 3600, 2000, 56);
  const corvette = makeBody('cor', 'thanaric', 'corvette', 2400, 1550, Math.PI / 2, 2400, 2600, 20);
  const all = [capital, corvette];

  const dt = 0.05;
  for (let step = 0; step < 800; step++) {
    for (const b of all) stepMovementBody(b, all, dt, 6800, 4000);
    resolveHullSeparations(all, 10);
    assertNoHullOverlaps(all, `crossing step ${step}`);
  }
  assert.ok(capital.x > 2600, 'Capital should maintain course and cross intersection');
});

test('20 ships sent to one point form unique slots with zero hull overlaps', () => {
  const ships: Array<{ body: MovementBody; shipClass: string; radius: number }> = [];
  for (let i = 0; i < 20; i++) {
    const cls = i < 2 ? 'capital' : i < 7 ? 'cruiser' : i < 14 ? 'frigate' : 'corvette';
    const r = cls === 'capital' ? 52 : cls === 'cruiser' ? 36 : cls === 'frigate' ? 26 : 20;
    const col = i % 5;
    const row = Math.floor(i / 5);
    ships.push({
      body: makeBody(`s${i}`, 'thanaric', cls, 800 + col * 190, 1400 + row * 180, 0, 3400, 2000, r),
      shipClass: cls,
      radius: r,
    });
  }

  const slots = computeFormationSlots(
    ships.map(({ body, shipClass, radius }) => ({
      id: body.id,
      shipClass,
      radius,
      halfLength: body.halfLength,
      halfWidth: body.halfWidth,
    })),
    3400,
    2000,
    0,
    'line_of_battle'
  );
  assert.equal(slots.length, 20);
  const slotMap = new Map(slots.map((sl) => [sl.id, sl]));
  for (const { body } of ships) {
    const sl = slotMap.get(body.id)!;
    body.targetX = sl.x;
    body.targetY = sl.y;
    body.desiredHeading = sl.heading;
  }

  // Unique non-overlapping slots check
  for (let i = 0; i < slots.length; i++) {
    for (let j = i + 1; j < slots.length; j++) {
      const d = Math.hypot(slots[i].x - slots[j].x, slots[i].y - slots[j].y);
      assert.ok(d > 50, `Formation slots ${i} and ${j} too close: ${d.toFixed(1)}`);
    }
  }

  const bodies = ships.map((s) => s.body);
  const dt = 0.05;
  for (let step = 0; step < 1200; step++) {
    for (const s of bodies) stepMovementBody(s, bodies, dt, 6800, 4000);
    resolveHullSeparations(bodies, 10);
    assertNoHullOverlaps(bodies, `20-ship converge step ${step}`);
  }
});

test('formation slots adjust layouts and fleet speed cap matches slowest warship', () => {
  const specs = [
    { id: 'c1', shipClass: 'capital', radius: 56, halfLength: 90, halfWidth: 32 },
    { id: 'e1', shipClass: 'frigate', radius: 26, halfLength: 36, halfWidth: 18 },
    { id: 'e2', shipClass: 'frigate', radius: 26, halfLength: 36, halfWidth: 18 },
  ];
  const line = computeFormationSlots(specs, 2000, 2000, 0, 'line_of_battle');
  const wedge = computeFormationSlots(specs, 2000, 2000, 0, 'wedge');
  const screen = computeFormationSlots(specs, 2000, 2000, 0, 'screen');
  assert.equal(line.length, 3);
  assert.equal(wedge.length, 3);
  assert.equal(screen.length, 3);

  const cap = computeFleetSpeedCap([
    { maxSpeed: 32, isFighter: false },
    { maxSpeed: 85, isFighter: false },
    { maxSpeed: 210, isFighter: true },
  ]);
  assert.equal(cap, 32);
});

test('fire arcs, aft blind spots, rear engine hits, and Crossing the T work cleanly', () => {
  // Ship heading East (0 rad)
  assert.equal(canFireInArc(0, 0, 'spinal'), true);
  assert.equal(canFireInArc(0, Math.PI / 2, 'spinal'), false);
  assert.equal(canFireInArc(0, Math.PI / 2, 'broadside'), true);
  assert.equal(canFireInArc(0, Math.PI, 'dorsal'), false); // aft blind spot
  assert.equal(canFireInArc(0, 0, 'dorsal'), true);

  assert.equal(isRearEngineHit(0, -300, 0, 0, 0), true);
  assert.equal(isRearEngineHit(0, 300, 0, 0, 0), false);

  // Broadside ship (heading South = PI/2) crossing the bow of column ship (heading East = 0)
  const cross = evaluateCrossingTheT(500, 0, Math.PI / 2, 0, 0, 0);
  assert.equal(cross.crossing, true);
  assert.equal(cross.crossed, false);
  assert.ok(cross.damageMultiplier > 1.2);
});
