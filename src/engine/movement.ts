// Pure 2D naval movement, collision avoidance, formations, fire arcs, and Crossing-the-T geometry.
// Decoupled from Three.js and campaign state so it can be unit-tested directly with node:test.

export type FormationType = 'line_of_battle' | 'wedge' | 'screen';

export type ArcZone = 'bow' | 'port' | 'starboard' | 'stern';

export type WeaponArcType = 'spinal' | 'broadside' | 'turret_360' | 'dorsal' | 'aft';

export interface MovementBody {
  id: string;
  faction: 'thanaric' | 'vantex';
  isFighter: boolean;
  /** Ship class rank for yield priority: larger yields to nothing, smaller yields to larger. */
  rank: number;
  x: number;
  y: number;
  /** Facing angle in radians (0 = +X, PI/2 = +Y). */
  heading: number;
  /** Scalar forward speed (ships never slide sideways). */
  speed: number;
  /** Velocity components derived from heading * speed (for fighters, may include subtle drift). */
  vx: number;
  vy: number;
  /** Half-length along heading axis. */
  halfLength: number;
  /** Half-width perpendicular to heading axis. */
  halfWidth: number;
  /** Larger safety bubble radius for early prediction. */
  safetyRadius: number;
  /** Physical mass proportional to displacement. */
  mass: number;
  maxSpeed: number;
  acceleration: number;
  deceleration: number;
  turnRate: number;
  /** Desired point (formation slot or standoff point). */
  targetX: number;
  targetY: number;
  /** Desired final heading once arrived (optional). */
  desiredHeading?: number;
  /** Altitude for starfighters passing above/below warships. */
  alt?: number;
  /** Active speed limit (e.g. slowest ship in formation). */
  speedCap?: number;
}

export interface FleetSlot {
  id: string;
  x: number;
  y: number;
  heading: number;
}

export function normalizeAngle(a: number): number {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

export function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function dist2D(ax: number, ay: number, bx: number, by: number): number {
  return Math.hypot(bx - ax, by - ay);
}

/**
 * Class rank & mass table for naval displacement and right-of-way.
 * Higher rank has right-of-way; lower rank gives way.
 */
export function shipClassRank(shipClass: string): number {
  switch (shipClass) {
    case 'capital':
      return 6;
    case 'carrier':
      return 5;
    case 'cruiser':
      return 4;
    case 'destroyer':
      return 3;
    case 'frigate':
      return 2;
    case 'corvette':
      return 1;
    default:
      return 0; // starfighters
  }
}

export function shipHullDimensions(radius: number, shipClass: string): {
  halfLength: number;
  halfWidth: number;
  safetyRadius: number;
  mass: number;
} {
  // Warships are elongated hull footprints (capsule/OBB), not tiny circles.
  const isFighter = shipClass === 'fighter' || shipClass === 'interceptor' || shipClass === 'bomber';
  if (isFighter) {
    return {
      halfLength: Math.max(4, radius * 1.15),
      halfWidth: Math.max(3, radius * 0.8),
      safetyRadius: radius * 2.2,
      mass: 1,
    };
  }
  const lengthMul =
    shipClass === 'capital' ? 1.85 :
    shipClass === 'carrier' ? 1.75 :
    shipClass === 'cruiser' ? 1.65 :
    shipClass === 'destroyer' ? 1.55 :
    shipClass === 'frigate' ? 1.45 :
    1.35;
  const widthMul =
    shipClass === 'capital' ? 0.68 :
    shipClass === 'carrier' ? 0.72 :
    shipClass === 'cruiser' ? 0.60 :
    shipClass === 'destroyer' ? 0.54 :
    shipClass === 'frigate' ? 0.52 :
    0.50;
  const halfLength = radius * lengthMul;
  const halfWidth = radius * widthMul;
  const safetyMul =
    shipClass === 'capital' ? 2.55 :
    shipClass === 'carrier' ? 2.65 :
    shipClass === 'cruiser' ? 2.4 :
    2.25;
  const mass = Math.max(4, Math.pow(radius / 10, 2.6) * (shipClass === 'capital' ? 3.2 : 1.5));
  return {
    halfLength,
    halfWidth,
    safetyRadius: Math.max(halfLength * 1.28, radius * safetyMul),
    mass,
  };
}

/**
 * Braking distance required to stop cleanly from `speed` with `deceleration`.
 */
export function computeBrakingDistance(speed: number, deceleration: number): number {
  if (deceleration <= 0) return speed * 4;
  return (speed * speed) / (2 * deceleration);
}

/**
 * Oriented Bounding Box (OBB) overlap test using Separating Axis Theorem (SAT).
 * Returns minimum translation vector (MTV) pointing from B to A, or null if separated.
 */
export function testObbOverlap(
  ax: number, ay: number, aHeading: number, aHalfLen: number, aHalfWid: number,
  bx: number, by: number, bHeading: number, bHalfLen: number, bHalfWid: number,
  padding = 0,
): { nx: number; ny: number; depth: number } | null {
  const aL = aHalfLen + padding * 0.5;
  const aW = aHalfWid + padding * 0.5;
  const bL = bHalfLen + padding * 0.5;
  const bW = bHalfWid + padding * 0.5;

  const ac = Math.cos(aHeading), as = Math.sin(aHeading);
  const bc = Math.cos(bHeading), bs = Math.sin(bHeading);

  const axes = [
    { x: ac, y: as },
    { x: -as, y: ac },
    { x: bc, y: bs },
    { x: -bs, y: bc },
  ];

  const dx = ax - bx;
  const dy = ay - by;

  let minOverlap = Infinity;
  let bestAxisX = 1;
  let bestAxisY = 0;

  for (const axis of axes) {
    const aProj =
      aL * Math.abs(ac * axis.x + as * axis.y) +
      aW * Math.abs(-as * axis.x + ac * axis.y);
    const bProj =
      bL * Math.abs(bc * axis.x + bs * axis.y) +
      bW * Math.abs(-bs * axis.x + bc * axis.y);
    const dist = Math.abs(dx * axis.x + dy * axis.y);
    const overlap = aProj + bProj - dist;
    if (overlap <= 0) return null;
    if (overlap < minOverlap) {
      minOverlap = overlap;
      bestAxisX = axis.x;
      bestAxisY = axis.y;
    }
  }

  // Ensure MTV points from B -> A
  if (dx * bestAxisX + dy * bestAxisY < 0) {
    bestAxisX = -bestAxisX;
    bestAxisY = -bestAxisY;
  }

  // Deterministic tie-breaker when centers coincide
  if (Math.abs(dx) < 1e-4 && Math.abs(dy) < 1e-4) {
    bestAxisX = -as;
    bestAxisY = ac;
  }

  return { nx: bestAxisX, ny: bestAxisY, depth: minOverlap };
}

/**
 * Computes conservative circular radius for fast broad-phase rejection.
 */
export function hullBoundingRadius(b: { halfLength: number; halfWidth: number }): number {
  return Math.hypot(b.halfLength, b.halfWidth);
}

/**
 * Closest Point of Approach (CPA) between two moving bodies within `horizon` seconds.
 * Returns { t, dist } where `t` is in [0, horizon].
 */
export function predictCPA(
  ax: number, ay: number, avx: number, avy: number,
  bx: number, by: number, bvx: number, bvy: number,
  horizon = 5.5,
): { t: number; dist: number; sepX: number; sepY: number } {
  const rx = ax - bx;
  const ry = ay - by;
  const rvx = avx - bvx;
  const rvy = avy - bvy;
  const rv2 = rvx * rvx + rvy * rvy;
  let t = 0;
  if (rv2 > 1e-4) {
    t = clamp(-(rx * rvx + ry * rvy) / rv2, 0, horizon);
  }
  const sepX = rx + rvx * t;
  const sepY = ry + rvy * t;
  return { t, dist: Math.hypot(sepX, sepY), sepX, sepY };
}

/**
 * Assigns each ship in a group its own non-overlapping formation slot at (destX, destY)
 * facing `heading`. Uses actual hull sizes so giant capitals never crowd each other.
 */
export function computeFormationSlots(
  ships: Array<{ id: string; shipClass: string; radius: number; halfLength?: number; halfWidth?: number }>,
  destX: number,
  destY: number,
  heading: number,
  formation: FormationType,
  extraSpacing = 1.0,
): FleetSlot[] {
  if (ships.length === 0) return [];
  if (ships.length === 1) {
    return [{ id: ships[0].id, x: destX, y: destY, heading }];
  }

  const fx = Math.cos(heading);
  const fy = Math.sin(heading);
  // Starboard (right) vector
  const rx = -fy;
  const ry = fx;

  const sorted = [...ships].sort((a, b) => {
    const rDiff = shipClassRank(b.shipClass) - shipClassRank(a.shipClass);
    if (rDiff !== 0) return rDiff;
    return b.radius - a.radius;
  });

  const getDims = (s: { shipClass: string; radius: number; halfLength?: number; halfWidth?: number }) => {
    if (s.halfLength && s.halfWidth) return { halfLength: s.halfLength, halfWidth: s.halfWidth };
    return shipHullDimensions(s.radius, s.shipClass);
  };

  const slots: FleetSlot[] = [];

  if (formation === 'line_of_battle') {
    // Broadside naval line: ships deployed abreast (perpendicular to heading? No, in naval
    // Line of Battle facing the target, ships stand abeam along the flank line perpendicular to
    // the advance so ALL broadsides clear forward—or in classic column perpendicular to threat.
    // We place heavy ships center, lighter ships extending both flanks along a wide line,
    // second row behind if > 7 ships.
    const maxPerRow = 7;
    const rows: typeof sorted[] = [];
    for (let i = 0; i < sorted.length; i += maxPerRow) {
      rows.push(sorted.slice(i, i + maxPerRow));
    }
    let rowOffset = 0;
    for (let r = 0; r < rows.length; r++) {
      const row = rows[r];
      const maxLen = Math.max(...row.map((s) => getDims(s).halfLength * 2));
      if (r > 0) rowOffset -= (maxLen + 115) * extraSpacing;
      // Place ships center-out: 0, +1, -1, +2, -2...
      const stepWidths = row.map((s) => Math.max(getDims(s).halfLength * 2.2, s.radius * 4.4) * extraSpacing);
      const totalSpan = stepWidths.reduce((sum, w) => sum + w, 0) + Math.max(0, row.length - 1) * 44 * extraSpacing;
      let cursor = -totalSpan * 0.5;
      // Alternate so largest are near center
      const ordered = new Array<typeof sorted[number]>(row.length);
      let left = Math.floor((row.length - 1) / 2);
      let right = left + 1;
      for (let i = 0; i < row.length; i++) {
        if (i % 2 === 0 && left >= 0) ordered[left--] = row[i];
        else if (right < row.length) ordered[right++] = row[i];
        else ordered[left--] = row[i];
      }
      for (let i = 0; i < ordered.length; i++) {
        const s = ordered[i];
        const w = Math.max(getDims(s).halfLength * 2.2, s.radius * 4.4) * extraSpacing;
        const lateral = cursor + w * 0.5;
        cursor += w + 44 * extraSpacing;
        // Gentle crescent curve toward the front so end ships don't mask each other
        const curve = Math.abs(lateral) * 0.06;
        const forward = rowOffset + curve;
        slots.push({
          id: s.id,
          x: destX + fx * forward + rx * lateral,
          y: destY + fy * forward + ry * lateral,
          heading,
        });
      }
    }
    return slots;
  }

  if (formation === 'wedge') {
    // Tip-forward assault chevron for punching through enemy lines
    let row = 0;
    let placed = 0;
    while (placed < sorted.length) {
      const countInRow = Math.min(sorted.length - placed, row === 0 ? 1 : row + 1);
      const rowShips = sorted.slice(placed, placed + countInRow);
      const rowBack = -row * 145 * extraSpacing;
      const spreadStep = Math.max(125, ...rowShips.map((s) => s.radius * 4.2)) * extraSpacing;
      const startLat = -((countInRow - 1) * spreadStep) * 0.5;
      for (let i = 0; i < rowShips.length; i++) {
        const s = rowShips[i];
        const lat = startLat + i * spreadStep;
        slots.push({
          id: s.id,
          x: destX + fx * rowBack + rx * lat,
          y: destY + fy * rowBack + ry * lat,
          heading,
        });
      }
      placed += countInRow;
      row++;
    }
    return slots;
  }

  // 'screen': Carriers & heavy capitals sit in the protected core; escorts form a protective ring outside.
  const core = sorted.filter((s) => s.shipClass === 'carrier' || s.shipClass === 'capital');
  const escorts = sorted.filter((s) => s.shipClass !== 'carrier' && s.shipClass !== 'capital');

  if (core.length === 0) {
    // No capitals/carriers — put biggest in center and rest in ring
    core.push(escorts.shift()!);
  }

  const coreStep = Math.max(165, ...core.map((s) => getDims(s).halfLength * 2.8)) * extraSpacing;
  for (let i = 0; i < core.length; i++) {
    const lat = (i - (core.length - 1) * 0.5) * coreStep;
    const forward = core[i].shipClass === 'carrier' ? -60 * extraSpacing : 0;
    slots.push({
      id: core[i].id,
      x: destX + fx * forward + rx * lat,
      y: destY + fy * forward + ry * lat,
      heading,
    });
  }

  // Place escorts on concentric forward-biased rings around the core
  const baseRadius = Math.max(230, core.length * 95 + 140) * extraSpacing;
  let ring = 0;
  let idx = 0;
  while (idx < escorts.length) {
    const radius = baseRadius + ring * 145 * extraSpacing;
    const circumference = 2 * Math.PI * radius;
    const avgSpace = 135 * extraSpacing;
    const maxOnRing = Math.max(6, Math.floor(circumference / avgSpace));
    const count = Math.min(escorts.length - idx, maxOnRing);
    for (let i = 0; i < count; i++) {
      // Bias slightly forward (angle centered around 0 = bow)
      const angle = (i / count) * Math.PI * 2;
      const localF = Math.cos(angle) * radius;
      const localR = Math.sin(angle) * radius;
      slots.push({
        id: escorts[idx++].id,
        x: destX + fx * localF + rx * localR,
        y: destY + fy * localF + ry * localR,
        heading,
      });
    }
    ring++;
  }
  return slots;
}

/**
 * Returns the slowest ship's maxSpeed so a fleet moves cohesively as a formation.
 */
export function computeFleetSpeedCap(ships: Array<{ maxSpeed: number; isFighter?: boolean }>): number {
  const warships = ships.filter((s) => !s.isFighter);
  if (warships.length === 0) return Infinity;
  let minSpeed = Infinity;
  for (const w of warships) {
    if (w.maxSpeed < minSpeed) minSpeed = w.maxSpeed;
  }
  return minSpeed;
}

/**
 * Single simulation step for a MovementBody with:
 * - Multi-second predictive CPA collision avoidance (smaller ships yield to larger ships)
 * - Mass, acceleration, braking distance, turn rate (no instant turns or sideways sliding)
 * - Smooth arrival and optional final alignment
 */
export function stepMovementBody(
  body: MovementBody,
  neighbors: MovementBody[],
  dt: number,
  worldW: number,
  worldH: number,
): void {
  const dtx = Math.min(0.05, Math.max(0.001, dt));

  const toTx = body.targetX - body.x;
  const toTy = body.targetY - body.y;
  const distToTarget = Math.hypot(toTx, toTy);
  const arrivalRadius = Math.max(18, body.halfLength * 0.45);

  let desiredDirX = distToTarget > 1 ? toTx / distToTarget : Math.cos(body.heading);
  let desiredDirY = distToTarget > 1 ? toTy / distToTarget : Math.sin(body.heading);
  let desiredSpeed = Math.min(body.maxSpeed, body.speedCap ?? body.maxSpeed);

  // Braking profile so heavy ships decelerate early before reaching their slot
  const brakeDist = computeBrakingDistance(body.speed, body.deceleration);
  if (distToTarget < arrivalRadius) {
    desiredSpeed = 0;
  } else if (distToTarget < brakeDist + arrivalRadius * 1.8) {
    const t = clamp((distToTarget - arrivalRadius) / Math.max(1, brakeDist + arrivalRadius * 1.2), 0, 1);
    desiredSpeed *= Math.max(0.08, Math.sqrt(t));
  }

  // Predictive CPA collision avoidance (warships vs warships; fighters fly above/below warships)
  let avoidX = 0;
  let avoidY = 0;
  let slowFactor = 1.0;

  const horizon = body.isFighter ? 2.2 : 6.5;

  for (const other of neighbors) {
    if (other.id === body.id) continue;

    // Starfighters may pass above or below warships — avoid only other fighters at same altitude,
    // while adjusting altitude cleanly over warship hulls.
    if (body.isFighter && !other.isFighter) continue;
    if (!body.isFighter && other.isFighter) continue;
    if (body.isFighter && other.isFighter) {
      const altDiff = Math.abs((body.alt ?? 24) - (other.alt ?? 24));
      if (altDiff > 16) continue;
    }

    const combinedSafety =
      (body.isFighter ? body.safetyRadius + other.safetyRadius : body.safetyRadius + other.safetyRadius * 0.92);
    const currentDist = dist2D(body.x, body.y, other.x, other.y);
    if (currentDist > combinedSafety + (body.maxSpeed + other.maxSpeed) * horizon * 0.75) {
      continue;
    }

    // Determine right-of-way: smaller ships yield strongly to larger ships.
    let yieldWeight = 0.5;
    if (body.rank < other.rank) {
      yieldWeight = 0.95; // Give way aggressively
    } else if (body.rank > other.rank) {
      yieldWeight = other.faction === body.faction ? 0.14 : 0.22; // Capitals hold course mostly
    } else if (body.id > other.id) {
      // Deterministic starboard rule break for equal ranks to prevent deadlocks
      yieldWeight = 0.65;
    } else {
      yieldWeight = 0.35;
    }

    const cpa = predictCPA(
      body.x, body.y, body.vx, body.vy,
      other.x, other.y, other.vx, other.vy,
      horizon,
    );

    const clearance = Math.max(
      combinedSafety * 0.85,
      hullBoundingRadius(body) + hullBoundingRadius(other) + (body.isFighter ? 8 : 34),
    );

    if (cpa.dist < clearance) {
      const urgency = clamp(1 - cpa.dist / clearance, 0, 1);
      const timeFactor = clamp(1 - cpa.t / (horizon + 0.5), 0.2, 1);
      const strength = urgency * (0.45 + 0.85 * timeFactor) * yieldWeight;

      // Steer perpendicularly to the right (starboard pass) when approaching head-on
      let sx = cpa.sepX;
      let sy = cpa.sepY;
      let sl = Math.hypot(sx, sy);
      if (sl < 1) {
        // Head-on dead center — deterministic starboard turn (-sin(heading), cos(heading))
        sx = -Math.sin(body.heading);
        sy = Math.cos(body.heading);
        sl = 1;
      } else {
        sx /= sl;
        sy /= sl;
      }

      // Add subtle lateral starboard bias to resolve head-on symmetry cleanly
      const headCos = Math.cos(body.heading);
      const headSin = Math.sin(body.heading);
      const relX = other.x - body.x;
      const relY = other.y - body.y;
      const isAhead = relX * headCos + relY * headSin > 0;
      const starX = -headSin;
      const starY = headCos;

      if (isAhead) {
        const bias = body.faction === 'thanaric' ? 0.48 : 0.48;
        avoidX += (sx + starX * bias) * strength * 2.2;
        avoidY += (sy + starY * bias) * strength * 2.2;

        // If smaller ship is heading straight into a larger ship ahead, throttle down early!
        if (currentDist < clearance * 1.15 && (body.rank <= other.rank || currentDist < clearance * 0.78)) {
          slowFactor = Math.min(slowFactor, clamp(1 - strength * 1.1, 0.12, 1));
        }
      } else {
        avoidX += sx * strength * 1.4;
        avoidY += sy * strength * 1.4;
      }
    }

    // Close-range static cushion so hulls repel softly before ever touching
    const minHard = hullBoundingRadius(body) + hullBoundingRadius(other) + (body.isFighter ? 6 : 26);
    if (currentDist < minHard && currentDist > 0.01) {
      const push = clamp((minHard - currentDist) / minHard, 0, 1) * yieldWeight * 2.6;
      avoidX += ((body.x - other.x) / currentDist) * push;
      avoidY += ((body.y - other.y) / currentDist) * push;
      if (body.rank < other.rank) {
        slowFactor = Math.min(slowFactor, 0.25);
      }
    }
  }

  // Combine goal steering with predictive avoidance
  let steerX = desiredDirX * (distToTarget > arrivalRadius ? 1 : 0) + avoidX;
  let steerY = desiredDirY * (distToTarget > arrivalRadius ? 1 : 0) + avoidY;
  const steerLen = Math.hypot(steerX, steerY);

  let targetHeading = body.heading;
  if (distToTarget <= arrivalRadius && Math.hypot(avoidX, avoidY) < 0.25) {
    if (body.desiredHeading !== undefined) {
      targetHeading = body.desiredHeading;
    }
  } else if (steerLen > 0.04) {
    targetHeading = Math.atan2(steerY, steerX);
  }

  // Turn rate constraint — NO instant turns
  const angleDiff = normalizeAngle(targetHeading - body.heading);
  const maxTurn = body.turnRate * dtx;
  body.heading = normalizeAngle(body.heading + clamp(angleDiff, -maxTurn, maxTurn));

  // Forward thrust only (no sideways sliding for warships!)
  const headingAlignment = Math.cos(Math.abs(angleDiff));
  if (distToTarget > arrivalRadius) {
    // Warships throttle back when making sharp turns so turning circle looks realistic
    const turnThrottle = body.isFighter ? 0.72 : clamp(0.28 + headingAlignment * 0.72, 0.25, 1.0);
    desiredSpeed *= turnThrottle * slowFactor;
  } else if (Math.hypot(avoidX, avoidY) > 0.35) {
    // Allow slight nudge speed if another ship encroaches into our slot
    desiredSpeed = Math.min(body.maxSpeed * 0.32, Math.hypot(avoidX, avoidY) * body.maxSpeed * 0.22);
  }

  // Apply acceleration / deceleration limits
  if (body.speed < desiredSpeed) {
    body.speed = Math.min(desiredSpeed, body.speed + body.acceleration * dtx);
  } else {
    body.speed = Math.max(desiredSpeed, body.speed - body.deceleration * dtx);
  }

  // Velocity strictly aligned with heading (zero sideways slip!)
  body.vx = Math.cos(body.heading) * body.speed;
  body.vy = Math.sin(body.heading) * body.speed;

  body.x += body.vx * dtx;
  body.y += body.vy * dtx;

  // Starfighter vertical altitude clearance over warships
  if (body.isFighter) {
    let desiredAlt = 26;
    for (const other of neighbors) {
      if (other.isFighter) continue;
      const d = dist2D(body.x, body.y, other.x, other.y);
      const clearanceR = hullBoundingRadius(other) + 42;
      if (d < clearanceR) {
        // Alternate flying high vs diving low based on ship id hash
        const high = (body.id.charCodeAt(body.id.length - 1) % 2) === 0;
        desiredAlt = high ? 62 : -22;
        break;
      }
    }
    const currentAlt = body.alt ?? 26;
    body.alt = currentAlt + (desiredAlt - currentAlt) * Math.min(1, dtx * 3.5);
  }

  // Soft boundary clamp with heading reflection inside arena
  const margin = Math.max(90, body.halfLength + 30);
  body.x = clamp(body.x, margin, worldW - margin);
  body.y = clamp(body.y, margin, worldH - margin);
}

/**
 * Last-resort deadlock-free OBB hull separation so warships NEVER intersect,
 * weighted inversely by mass so corvettes shift out of the way of dreadnoughts.
 */
export function resolveHullSeparations(bodies: MovementBody[], padding = 10): void {
  const n = bodies.length;
  for (let pass = 0; pass < 3; pass++) {
    let anyOverlap = false;
    for (let i = 0; i < n; i++) {
      const a = bodies[i];
      if (a.isFighter) continue;
      const aBound = hullBoundingRadius(a) + padding;
      for (let j = i + 1; j < n; j++) {
        const b = bodies[j];
        if (b.isFighter) continue;
        const bBound = hullBoundingRadius(b) + padding;
        const maxR = aBound + bBound;
        const dx = a.x - b.x;
        const dy = a.y - b.y;
        if (dx * dx + dy * dy > maxR * maxR) continue;

        const hit = testObbOverlap(
          a.x, a.y, a.heading, a.halfLength, a.halfWidth,
          b.x, b.y, b.heading, b.halfLength, b.halfWidth,
          padding,
        );
        if (!hit) continue;
        anyOverlap = true;

        const invA = 1 / Math.max(1, a.mass);
        const invB = 1 / Math.max(1, b.mass);
        const invSum = invA + invB;
        const pushA = hit.depth * (invA / invSum);
        const pushB = hit.depth * (invB / invSum);

        a.x += hit.nx * pushA;
        a.y += hit.ny * pushA;
        b.x -= hit.nx * pushB;
        b.y -= hit.ny * pushB;
      }
    }
    if (!anyOverlap) break;
  }
}

/**
 * Classifies the relative bearing of a target or attacker relative to a ship's heading.
 */
export function getArcZone(shipHeading: number, angleToPoint: number): ArcZone {
  const rel = normalizeAngle(angleToPoint - shipHeading);
  const absRel = Math.abs(rel);
  if (absRel <= (40 * Math.PI) / 180) return 'bow';
  if (absRel >= (140 * Math.PI) / 180) return 'stern';
  return rel > 0 ? 'starboard' : 'port';
}

/**
 * Determines whether a weapon mounted with `arcType` can engage a target at `angleToTarget`
 * from a ship facing `shipHeading`. Includes turret blind spots directly aft for spinal/dorsal mounts.
 */
export function canFireInArc(
  shipHeading: number,
  angleToTarget: number,
  arcType: WeaponArcType,
): boolean {
  const rel = Math.abs(normalizeAngle(angleToTarget - shipHeading));
  const deg = (rel * 180) / Math.PI;
  switch (arcType) {
    case 'spinal':
      return deg <= 28; // Narrow forward spinal cannon cone
    case 'broadside':
      return deg >= 35 && deg <= 145; // Port & starboard broadside arcs (dead zones bow & stern)
    case 'dorsal':
      return deg <= 152; // Turret blind spot directly behind engines (28 deg aft cone)
    case 'aft':
      return deg >= 120; // Rear defense / chase guns
    case 'turret_360':
    default:
      return true;
  }
}

/**
 * Returns true when an incoming shot strikes the ship's vulnerable rear engine arc.
 */
export function isRearEngineHit(defenderHeading: number, attackerX: number, attackerY: number, defenderX: number, defenderY: number): boolean {
  const incomingAngle = Math.atan2(attackerY - defenderY, attackerX - defenderX);
  return getArcZone(defenderHeading, incomingAngle) === 'stern';
}

/**
 * Detects "Crossing the T": evaluates whether `ship`'s broadside faces an enemy line
 * while the enemy is oriented bow-on/stern-on toward `ship`.
 * Returns bonus multiplier (>1 when ship crosses enemy T, <1 when enemy crosses ship's T).
 */
export function evaluateCrossingTheT(
  attackerX: number, attackerY: number, attackerHeading: number,
  targetX: number, targetY: number, targetHeading: number,
): { crossing: boolean; crossed: boolean; damageMultiplier: number } {
  const toTarget = Math.atan2(targetY - attackerY, targetX - attackerX);
  const toAttacker = Math.atan2(attackerY - targetY, attackerX - targetX);

  const atkZone = getArcZone(attackerHeading, toTarget);
  const tgtZone = getArcZone(targetHeading, toAttacker);

  const atkBroadside = atkZone === 'port' || atkZone === 'starboard';
  const tgtEndOn = tgtZone === 'bow' || tgtZone === 'stern';
  const tgtBroadside = tgtZone === 'port' || tgtZone === 'starboard';
  const atkEndOn = atkZone === 'bow' || atkZone === 'stern';

  if (atkBroadside && tgtEndOn) {
    return { crossing: true, crossed: false, damageMultiplier: tgtZone === 'stern' ? 1.55 : 1.32 };
  }
  if (atkEndOn && tgtBroadside) {
    return { crossing: false, crossed: true, damageMultiplier: 0.78 };
  }
  return { crossing: false, crossed: false, damageMultiplier: 1.0 };
}
