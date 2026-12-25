import type {
  Difficulty,
  FactionId,
  FleetComposition,
  FormationType,
  OrderType,
  UnitDef,
  WeaponDef,
} from '../data/types';
import { FACTIONS } from '../data/factions';
import { UNITS } from '../data/units';
import { WEAPONS } from '../data/weapons';
import { appendBattleLog, BATTLE_CONFIG, type BattleKind } from '../data/battleConfig';
import { audio } from './audio';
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
  type MovementBody,
  type WeaponArcType,
} from './movement';
import {
  applyDamage,
  COMMAND_AURA_FIRE_RATE_BONUS,
  getEffectiveSpeed,
  isDetectedBySensor,
  scoreTargetPreference,
  SHIELD_REGEN_DELAY,
  updateShieldRegen,
} from './rules';

export const WORLD_W = 8400;
export const WORLD_H = 5000;
const MAX_PARTICLES = 1400;
const MAX_TRAIL_POINTS = 20;

export interface TurretState {
  weaponId: string;
  x: number;
  y: number;
  arc: number;
  hasTurret: boolean;
  angle: number;
  cooldown: number;
  burstRemaining: number;
  burstTimer: number;
  recoil: number;
  chargeTimer: number;
  chargeTargetId: number | null;
}

export interface HangarSlot {
  unitId: string;
  maxCount: number;
  dockedCount: number;
  activeIds: number[];
  rebuildCost: number;
  rebuildTime: number;
  rebuildTimer: number;
}

export interface TrailPoint {
  x: number;
  y: number;
}

export interface ShipEntity {
  id: number;
  unitId: string;
  faction: FactionId;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  shield: number;
  maxShield: number;
  armor: number;
  maxArmor: number;
  hull: number;
  maxHull: number;
  timeSinceHit: number;
  subsystemEngine: number;
  subsystemWeapon: number;
  order: OrderType;
  orderX: number;
  orderY: number;
  orderTargetId: number | null;
  targetId: number | null;
  turrets: TurretState[];
  hangars: HangarSlot[];
  fightersRecalled: boolean;
  carrierId: number | null;
  selected: boolean;
  detected: boolean;
  /** True when enemy contact is visually/sensor identified (otherwise shown as unknown radar contact). */
  identified: boolean;
  cloaked: boolean;
  markedTimer: number;
  slowTimer: number;
  boardedTimer: number;
  commandBuffTimer: number;
  fighterBuffTimer: number;
  shieldProjectBonus: number;
  hitFlashTimer: number;
  abilityCooldowns: Record<string, number>;
  trail: TrailPoint[];
  trailTick: number;
  /** Non-zero while breaking apart in staged capital destruction */
  dyingTimer: number;
  dyingDuration: number;
  nextSubExplosion: number;
  /** Forward scalar speed & altitude for non-sliding naval physics and fighter clearance */
  speed: number;
  alt: number;
  desiredHeading?: number;
  /** Carrier squadron sortie ordnance & return-to-rearm timer */
  ordnance: number;
  maxOrdnance: number;
  rearming: boolean;
  /** Timed retreat spool/turn state */
  retreatTimer: number;
  /** Tactical indicator for Crossing the T */
  crossingTStatus: 'crossing' | 'crossed' | null;
  /** Onboard heavy munitions / missile salvos remaining & max */
  ammo: number;
  maxAmmo: number;
  enginesAlerted?: boolean;
  weaponsAlerted?: boolean;
  /** Campaign ship tracking ID so surviving ships return damaged */
  campaignShipId?: string;
}

export interface Projectile {
  id: number;
  faction: FactionId;
  sourceId: number;
  weaponId: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  targetId: number | null;
  damage: number;
  life: number;
  hp: number; // used for interceptable missiles/torpedoes
  interceptable: boolean;
  color: string;
  trail: TrailPoint[];
}

export interface BeamEffect {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  width: number;
  life: number;
  maxLife: number;
  kind: 'ion_lance' | 'supercannon' | 'shield_tether' | 'repair_beam';
}

export interface ShockwaveRing {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  color: string;
  life: number;
  maxLife: number;
  width: number;
}

export interface ShieldRipple {
  shipId: number;
  angle: number;
  color: string;
  life: number;
  maxLife: number;
}

export interface SupportCraft {
  id: number;
  kind: 'repair_drone' | 'boarding_pod' | 'relief_shuttle';
  faction: FactionId;
  sourceId: number;
  targetId: number;
  x: number;
  y: number;
  angle: number;
  life: number;
  speed: number;
}

export interface DebrisChunk {
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  spin: number;
  size: number;
  color: string;
  accent: string;
  life: number;
  maxLife: number;
}

export interface Particle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  alpha: number;
  life: number;
  maxLife: number;
}

export interface BattleResearchBonus {
  shieldBonus: number;
  armorBonus: number;
  weaponDamageBonus: number;
  fighterSpeedBonus: number;
  sensorBonus: number;
}

export interface BattleSummary {
  winner: FactionId;
  duration: number;
  shipsLost: Record<FactionId, number>;
  shipsDestroyed: Record<FactionId, number>;
  survivingPlayerShips: FleetComposition[];
  survivingEnemyShips: FleetComposition[];
  playerBaseHpRatio: number;
  enemyBaseHpRatio: number;
}

export interface OrderPing {
  x: number;
  y: number;
  color: string;
  life: number;
  maxLife: number;
}

export class BattleSimulation {
  public playerFaction: FactionId;
  public enemyFaction: FactionId;
  public difficulty: Difficulty;
  public sectorId: string | null;
  public sectorName: string;
  public planetHue: number;
  public nebulaTint: string;
  public isDemo: boolean;

  public ships: ShipEntity[] = [];
  public projectiles: Projectile[] = [];
  public beams: BeamEffect[] = [];
  public rings: ShockwaveRing[] = [];
  public ripples: ShieldRipple[] = [];
  public supportCraft: SupportCraft[] = [];
  public debris: DebrisChunk[] = [];
  public orderPings: OrderPing[] = [];
  public particles: Particle[] = [];
  private particleCursor = 0;

  public credits: Record<FactionId, number> = { thanaric: 500, vantex: 500 };
  public research: Record<FactionId, BattleResearchBonus> = {
    thanaric: { shieldBonus: 0, armorBonus: 0, weaponDamageBonus: 0, fighterSpeedBonus: 0, sensorBonus: 0 },
    vantex: { shieldBonus: 0, armorBonus: 0, weaponDamageBonus: 0, fighterSpeedBonus: 0, sensorBonus: 0 },
  };
  public controlGroups: Record<number, number[]> = {};

  public elapsed = 0;
  public paused = false;
  public speed = 1;
  public hitstopTimer = 0;
  public shakeTrauma = 0;
  public winner: FactionId | null = null;
  public gameOverBeat = 0;
  public shipsLost: Record<FactionId, number> = { thanaric: 0, vantex: 0 };
  public shipsDestroyed: Record<FactionId, number> = { thanaric: 0, vantex: 0 };
  public fighterAutoRebuild = true;
  public revealAll = false;
  public activeFormation: FormationType = 'line_of_battle';
  public enemyFormation: FormationType = 'line_of_battle';
  public crossingTActive = false;
  public battleKind: BattleKind = 'skirmish';
  public reinforcementWaveCount: Record<FactionId, number> = { thanaric: 0, vantex: 0 };
  public reinforcementTimer: number = BATTLE_CONFIG.reinforcements.waveIntervalSec;
  public reinforcementPool: Record<FactionId, string[]> = { thanaric: [], vantex: [] };
  private loggedBattle = false;
  private lastCrossingTAlert = false;

  public nextId = 1;

  constructor(options: {
    playerFaction: FactionId;
    difficulty: Difficulty;
    sectorId?: string | null;
    sectorName?: string;
    planetHue?: number;
    nebulaTint?: string;
    isDemo?: boolean;
    playerBonus?: Partial<BattleResearchBonus>;
    enemyBonus?: Partial<BattleResearchBonus>;
  }) {
    this.playerFaction = options.playerFaction;
    this.enemyFaction = options.playerFaction === 'thanaric' ? 'vantex' : 'thanaric';
    this.difficulty = options.difficulty;
    this.sectorId = options.sectorId ?? null;
    this.sectorName = options.sectorName ?? 'Erebus Skirmish Zone';
    this.planetHue = options.planetHue ?? 205;
    this.nebulaTint = options.nebulaTint ?? 'rgba(56, 130, 185, 0.16)';
    this.isDemo = options.isDemo ?? false;

    if (options.playerBonus) {
      this.research[this.playerFaction] = { ...this.research[this.playerFaction], ...options.playerBonus };
    }
    if (options.enemyBonus) {
      this.research[this.enemyFaction] = { ...this.research[this.enemyFaction], ...options.enemyBonus };
    }

    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particles.push({
        active: false,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        size: 2,
        color: '#ffffff',
        alpha: 1,
        life: 0,
        maxLife: 1,
      });
    }
  }

  public spawnParticle(
    x: number,
    y: number,
    vx: number,
    vy: number,
    size: number,
    color: string,
    maxLife: number,
    alpha = 1
  ): void {
    const p = this.particles[this.particleCursor];
    this.particleCursor = (this.particleCursor + 1) % MAX_PARTICLES;
    p.active = true;
    p.x = x;
    p.y = y;
    p.vx = vx;
    p.vy = vy;
    p.size = size;
    p.color = color;
    p.alpha = alpha;
    p.life = maxLife;
    p.maxLife = maxLife;
  }

  public spawnShip(
    unitId: string,
    faction: FactionId,
    x: number,
    y: number,
    angle = 0,
    opts: {
      carrierId?: number | null;
      campaignShipId?: string;
      hullRatio?: number;
      armorRatio?: number;
      shieldRatio?: number;
      subsystemEngine?: number;
      subsystemWeapon?: number;
      spawnWings?: boolean;
    } = {}
  ): ShipEntity | null {
    const def = UNITS[unitId];
    if (!def) return null;
    const res = this.research[faction];
    const poolMult = BATTLE_CONFIG.poolScaleByClass[def.shipClass] ?? 1.0;
    const maxShield = Math.round(def.maxShield * (1 + res.shieldBonus) * poolMult);
    const maxArmor = Math.round(def.maxArmor * (1 + res.armorBonus) * poolMult);
    const maxHull = Math.round(def.maxHull * poolMult);

    const turrets: TurretState[] = def.hardpoints.map((hp) => ({
      weaponId: hp.weaponId,
      x: hp.x,
      y: hp.y,
      arc: hp.arc,
      hasTurret: hp.hasTurret,
      angle,
      cooldown: Math.random() * 0.4,
      burstRemaining: 0,
      burstTimer: 0,
      recoil: 0,
      chargeTimer: 0,
      chargeTargetId: null,
    }));

    const hangars: HangarSlot[] = def.hangars.map((h) => ({
      unitId: h.unitId,
      maxCount: h.squadronSize * h.squadronCount,
      dockedCount: h.squadronSize * h.squadronCount,
      activeIds: [],
      rebuildCost: h.rebuildCost,
      rebuildTime: h.rebuildTime,
      rebuildTimer: 0,
    }));

    const ship: ShipEntity = {
      id: this.nextId++,
      unitId,
      faction,
      x,
      y,
      vx: 0,
      vy: 0,
      angle,
      shield: maxShield * (opts.shieldRatio ?? 1),
      maxShield,
      armor: maxArmor * (opts.armorRatio ?? 1),
      maxArmor,
      hull: maxHull * (opts.hullRatio ?? 1),
      maxHull,
      timeSinceHit: SHIELD_REGEN_DELAY + 1,
      subsystemEngine: opts.subsystemEngine ?? 100,
      subsystemWeapon: opts.subsystemWeapon ?? 100,
      order: 'idle',
      orderX: x,
      orderY: y,
      orderTargetId: null,
      targetId: null,
      turrets,
      hangars,
      fightersRecalled: false,
      carrierId: opts.carrierId ?? null,
      selected: false,
      detected: faction === this.playerFaction,
      identified: faction === this.playerFaction,
      cloaked: def.cloaked,
      markedTimer: 0,
      slowTimer: 0,
      boardedTimer: 0,
      commandBuffTimer: 0,
      fighterBuffTimer: 0,
      shieldProjectBonus: 0,
      hitFlashTimer: 0,
      abilityCooldowns: {},
      trail: [],
      trailTick: 0,
      dyingTimer: 0,
      dyingDuration: 0,
      nextSubExplosion: 0,
      speed: 0,
      alt: def.isStarfighter ? 26 + (this.nextId % 3) * 14 : 0,
      desiredHeading: angle,
      ordnance: def.isStarfighter ? (def.shipClass === 'bomber' ? 6 : 16) : 0,
      maxOrdnance: def.isStarfighter ? (def.shipClass === 'bomber' ? 6 : 16) : 0,
      rearming: false,
      retreatTimer: 0,
      crossingTStatus: null,
      ammo: BATTLE_CONFIG.ammo.defaultSalvosByClass[def.shipClass] ?? 10,
      maxAmmo: BATTLE_CONFIG.ammo.defaultSalvosByClass[def.shipClass] ?? 10,
      campaignShipId: opts.campaignShipId,
    };

    this.ships.push(ship);

    if (opts.spawnWings !== false && hangars.length > 0) {
      this.launchAllWings(ship);
    }

    return ship;
  }

  public launchAllWings(carrier: ShipEntity): void {
    carrier.fightersRecalled = false;
    for (const h of carrier.hangars) {
      while (h.dockedCount > 0) {
        h.dockedCount--;
        const spread = (Math.random() - 0.5) * Math.PI * 1.4;
        const dist = (UNITS[carrier.unitId]?.radius ?? 30) + 18 + Math.random() * 20;
        const fx = carrier.x + Math.cos(carrier.angle + spread) * dist;
        const fy = carrier.y + Math.sin(carrier.angle + spread) * dist;
        const wing = this.spawnShip(h.unitId, carrier.faction, fx, fy, carrier.angle, {
          carrierId: carrier.id,
          spawnWings: false,
        });
        if (wing) {
          wing.order = 'escort';
          wing.orderTargetId = carrier.id;
          h.activeIds.push(wing.id);
        }
      }
    }
  }

  public recallAllWings(carrier: ShipEntity): void {
    carrier.fightersRecalled = true;
    for (const h of carrier.hangars) {
      for (const fid of h.activeIds) {
        const fighter = this.getShip(fid);
        if (fighter && fighter.dyingTimer <= 0) {
          fighter.order = 'retreat';
          fighter.orderTargetId = carrier.id;
          fighter.orderX = carrier.x;
          fighter.orderY = carrier.y;
        }
      }
    }
  }

  public setupSkirmish(): void {
    this.ships = [];
    this.projectiles = [];
    this.beams = [];
    this.rings = [];
    this.ripples = [];
    this.supportCraft = [];
    this.debris = [];
    this.orderPings = [];
    this.elapsed = 0;
    this.winner = null;
    this.gameOverBeat = 0;
    this.credits = { thanaric: 650, vantex: 650 };

    const leftFaction: FactionId = this.playerFaction;
    const rightFaction: FactionId = this.enemyFaction;

    // Home bases at opposite ends of the vast naval battlefield
    this.spawnShip(FACTIONS[leftFaction].baseUnitId, leftFaction, 640, WORLD_H / 2, 0);
    this.spawnShip(FACTIONS[rightFaction].baseUnitId, rightFaction, WORLD_W - 640, WORLD_H / 2, Math.PI);

    const spawnFormation = (faction: FactionId, baseX: number, dir: 1 | -1) => {
      const fleet = FACTIONS[faction].skirmishFleet;
      const unitsToPlace: Array<{ id: string; unitId: string; shipClass: string; radius: number }> = [];
      let idx = 0;
      for (const entry of fleet) {
        const def = UNITS[entry.unitId];
        for (let i = 0; i < entry.count; i++) {
          unitsToPlace.push({
            id: `init_${idx++}`,
            unitId: entry.unitId,
            shipClass: def.shipClass,
            radius: def.radius,
          });
        }
      }
      const slots = computeFormationSlots(
        unitsToPlace,
        baseX,
        WORLD_H / 2,
        dir === 1 ? 0 : Math.PI,
        faction === this.playerFaction ? this.activeFormation : this.enemyFormation,
        1.25
      );
      unitsToPlace.forEach((u, i) => {
        const slot = slots[i] ?? { x: baseX, y: WORLD_H / 2 + (i - 3) * 260, heading: dir === 1 ? 0 : Math.PI };
        const ship = this.spawnShip(u.unitId, faction, slot.x, slot.y, slot.heading);
        if (ship && this.isDemo) {
          ship.order = 'attack';
          ship.orderX = WORLD_W / 2;
          ship.orderY = WORLD_H / 2;
        }
      });
    };

    spawnFormation(leftFaction, 1380, 1);
    spawnFormation(rightFaction, WORLD_W - 1380, -1);
    this.battleKind = 'skirmish';
    this.loggedBattle = false;
    this.reinforcementTimer = BATTLE_CONFIG.reinforcements.waveIntervalSec;
    this.reinforcementWaveCount = { thanaric: 0, vantex: 0 };

    // Select player's flagship capital by default
    const cap = this.ships.find((s) => s.faction === this.playerFaction && UNITS[s.unitId].shipClass === 'capital');
    if (cap) cap.selected = true;
  }

  public getShip(id: number | null): ShipEntity | undefined {
    if (id === null) return undefined;
    return this.ships.find((s) => s.id === id);
  }

  public getSelectedShips(): ShipEntity[] {
    return this.ships.filter((s) => s.selected && s.faction === this.playerFaction && s.dyingTimer <= 0);
  }

  public selectInRect(x1: number, y1: number, x2: number, y2: number, additive = false): void {
    const minX = Math.min(x1, x2);
    const maxX = Math.max(x1, x2);
    const minY = Math.min(y1, y2);
    const maxY = Math.max(y1, y2);
    if (!additive) {
      for (const s of this.ships) s.selected = false;
    }
    let foundNonFighter = false;
    const hits: ShipEntity[] = [];
    for (const s of this.ships) {
      if (s.faction !== this.playerFaction || s.dyingTimer > 0) continue;
      const r = UNITS[s.unitId].radius;
      if (s.x + r >= minX && s.x - r <= maxX && s.y + r >= minY && s.y - r <= maxY) {
        hits.push(s);
        if (!UNITS[s.unitId].isStarfighter) foundNonFighter = true;
      }
    }
    for (const h of hits) {
      if (foundNonFighter && UNITS[h.unitId].isStarfighter && hits.length > 4) continue;
      h.selected = true;
    }
  }

  public selectAtPoint(wx: number, wy: number, additive = false): ShipEntity | null {
    let best: ShipEntity | null = null;
    let bestDist = Infinity;
    for (const s of this.ships) {
      if (s.dyingTimer > 0) continue;
      if (s.faction !== this.playerFaction && !s.detected && !this.revealAll) continue;
      const def = UNITS[s.unitId];
      const r = Math.max(18, def.radius + 6);
      const d = Math.hypot(s.x - wx, s.y - wy);
      if (d <= r && d < bestDist) {
        best = s;
        bestDist = d;
      }
    }
    if (!additive) {
      for (const s of this.ships) s.selected = false;
    }
    if (best && best.faction === this.playerFaction) {
      best.selected = true;
    }
    return best;
  }

  public setFormation(formation: FormationType, ships?: ShipEntity[]): void {
    this.activeFormation = formation;
    const group = (ships ?? this.getSelectedShips()).filter(
      (s) => UNITS[s.unitId].shipClass !== 'base' && UNITS[s.unitId].shipClass !== 'structure' && !UNITS[s.unitId].isStarfighter
    );
    if (group.length === 0) return;
    const cx = group.reduce((a, s) => a + s.x, 0) / group.length;
    const cy = group.reduce((a, s) => a + s.y, 0) / group.length;
    const avgHeading = group[0].angle;
    this.issueOrder('move', cx, cy, null, group, avgHeading);
  }

  public issueOrder(
    order: OrderType,
    wx: number,
    wy: number,
    targetId: number | null = null,
    ships?: ShipEntity[],
    headingOverride?: number
  ): void {
    const group = ships ?? this.getSelectedShips();
    if (group.length === 0) return;

    const movable = group.filter(
      (s) => UNITS[s.unitId].shipClass !== 'base' && UNITS[s.unitId].shipClass !== 'structure'
    );
    if (movable.length === 0) return;

    const cx = movable.reduce((a, s) => a + s.x, 0) / movable.length;
    const cy = movable.reduce((a, s) => a + s.y, 0) / movable.length;
    const groupHeading = headingOverride ?? (Math.hypot(wx - cx, wy - cy) > 25 ? Math.atan2(wy - cy, wx - cx) : movable[0].angle);

    // Assign each warship its own non-overlapping formation slot at destination
    const formation = movable[0].faction === this.playerFaction ? this.activeFormation : this.enemyFormation;
    const slotList = computeFormationSlots(
      movable.map((s) => ({
        id: String(s.id),
        shipClass: UNITS[s.unitId].shipClass,
        radius: UNITS[s.unitId].radius,
      })),
      wx,
      wy,
      groupHeading,
      formation,
      1.15
    );
    const slotMap = new Map(slotList.map((sl) => [sl.id, sl]));

    movable.forEach((s) => {
      s.order = order;
      s.orderTargetId = targetId;
      const slot = slotMap.get(String(s.id));
      if (order === 'move' || order === 'defend') {
        s.orderX = Math.max(110, Math.min(WORLD_W - 110, slot ? slot.x : wx));
        s.orderY = Math.max(110, Math.min(WORLD_H - 110, slot ? slot.y : wy));
        s.desiredHeading = slot ? slot.heading : groupHeading;
      } else if (order === 'retreat') {
        s.orderX = wx;
        s.orderY = wy;
        // Retreating takes time (turning/spooling hyperdrive) and exposes rear engines
        s.retreatTimer = Math.max(
          s.retreatTimer,
          UNITS[s.unitId].shipClass === 'capital'
            ? BATTLE_CONFIG.retreat.spoolTimeCapital
            : BATTLE_CONFIG.retreat.spoolTimeSmall
        );
        audio.playRetreatChime();
      } else {
        s.orderX = slot ? slot.x : wx;
        s.orderY = slot ? slot.y : wy;
      }
      if (order === 'attack' && targetId !== null) {
        s.targetId = targetId;
      }
    });

    const pingColor =
      order === 'attack' ? '#ef4444' :
      order === 'defend' ? '#f59e0b' :
      order === 'escort' ? '#38bdf8' :
      order === 'retreat' ? '#a78bfa' : '#4ade80';
    this.orderPings.push({ x: wx, y: wy, color: pingColor, life: 0.65, maxLife: 0.65 });
    audio.playOrderConfirm();
  }

  public saveControlGroup(num: number): void {
    const ids = this.getSelectedShips().map((s) => s.id);
    if (ids.length > 0) this.controlGroups[num] = ids;
  }

  public recallControlGroup(num: number): boolean {
    const ids = this.controlGroups[num];
    if (!ids || ids.length === 0) return false;
    let found = false;
    for (const s of this.ships) {
      const match = ids.includes(s.id) && s.faction === this.playerFaction && s.dyingTimer <= 0;
      s.selected = match;
      if (match) found = true;
    }
    return found;
  }

  public step(rawDt: number): void {
    const clampedDt = Math.min(rawDt, 0.05);
    this.shakeTrauma = Math.max(0, this.shakeTrauma - clampedDt * 1.9);

    if (this.paused) return;

    if (this.hitstopTimer > 0) {
      this.hitstopTimer -= clampedDt;
      this.updateVisualFX(clampedDt * 0.35);
      return;
    }

    const dt = clampedDt * this.speed;
    this.elapsed += dt;

    // Gentle passive resource flow in skirmish so carriers can rebuild wings
    this.credits.thanaric += dt * 4.5;
    this.credits.vantex += dt * 4.5;

    // Reset transient aura flags
    for (const s of this.ships) {
      s.shieldProjectBonus = 0;
      if (s.commandBuffTimer > 0) s.commandBuffTimer -= dt;
      if (s.fighterBuffTimer > 0) s.fighterBuffTimer -= dt;
      if (s.markedTimer > 0) s.markedTimer -= dt;
      if (s.slowTimer > 0) s.slowTimer -= dt;
      if (s.boardedTimer > 0) s.boardedTimer -= dt;
      if (s.hitFlashTimer > 0) s.hitFlashTimer -= dt;
      s.timeSinceHit += dt;
    }

    this.updateSensorDetection();
    this.updateAbilities(dt);
    this.updateHangars(dt);
    this.updateShips(dt);
    this.updateSupportCraft(dt);
    this.updateProjectiles(dt);
    this.updateVisualFX(dt);
    this.checkWinCondition(clampedDt);
  }

  private updateSensorDetection(): void {
    const bonusPlayer = this.research[this.playerFaction].sensorBonus;

    for (const s of this.ships) {
      if (s.dyingTimer > 0) continue;
      if (s.faction === this.playerFaction) {
        s.detected = true;
        s.identified = true;
        continue;
      }
      const def = UNITS[s.unitId];
      if (this.revealAll) {
        s.detected = true;
        s.identified = true;
        continue;
      }

      // Two-stage naval sensors:
      // - Identified when inside a friendly ship/scout's sensorRange (spotters share targets!)
      // - Unknown radar contact visible at 1.65x sensor range for non-cloaked warships
      let identified = false;
      let contact = false;
      for (const obs of this.ships) {
        if (obs.faction !== this.playerFaction || obs.dyingTimer > 0) continue;
        const obsDef = UNITS[obs.unitId];
        if (
          isDetectedBySensor(
            obs.x,
            obs.y,
            obsDef.sensorRange,
            s.x,
            s.y,
            def.cloaked,
            def.stealthFactor,
            bonusPlayer
          )
        ) {
          identified = true;
          contact = true;
          break;
        }
        if (
          !def.cloaked &&
          isDetectedBySensor(
            obs.x,
            obs.y,
            obsDef.sensorRange * 1.65,
            s.x,
            s.y,
            false,
            1,
            bonusPlayer
          )
        ) {
          contact = true;
        }
      }
      s.identified = identified;
      s.detected = contact;
    }
  }

  private updateAbilities(dt: number): void {
    for (const s of this.ships) {
      if (s.dyingTimer > 0) continue;
      const def = UNITS[s.unitId];
      if (def.abilities.length === 0) continue;

      for (const ab of def.abilities) {
        const rem = (s.abilityCooldowns[ab.id] ?? 0) - dt;
        if (rem > 0) {
          s.abilityCooldowns[ab.id] = rem;
          continue;
        }

        if (ab.id === 'command_aura') {
          for (const ally of this.ships) {
            if (ally.faction !== s.faction || ally.dyingTimer > 0 || ally.id === s.id) continue;
            if (Math.hypot(ally.x - s.x, ally.y - s.y) <= ab.range) {
              ally.commandBuffTimer = 1.4;
            }
          }
          s.abilityCooldowns[ab.id] = 0.6;
        } else if (ab.id === 'hangar_coord') {
          for (const ally of this.ships) {
            if (ally.faction !== s.faction || ally.dyingTimer > 0) continue;
            if (UNITS[ally.unitId].isStarfighter && Math.hypot(ally.x - s.x, ally.y - s.y) <= ab.range) {
              ally.fighterBuffTimer = 1.4;
            }
          }
          s.abilityCooldowns[ab.id] = 0.6;
        } else if (ab.id === 'shield_project') {
          let projected = 0;
          for (const ally of this.ships) {
            if (ally.faction !== s.faction || ally.dyingTimer > 0 || ally.id === s.id) continue;
            if (ally.maxShield <= 0 || ally.shield >= ally.maxShield * 0.99) continue;
            if (Math.hypot(ally.x - s.x, ally.y - s.y) <= ab.range) {
              ally.shieldProjectBonus += ab.value;
              this.beams.push({
                x1: s.x,
                y1: s.y,
                x2: ally.x,
                y2: ally.y,
                color: '#ffd670',
                width: 2.2,
                life: 0.45,
                maxLife: 0.45,
                kind: 'shield_tether',
              });
              projected++;
              if (projected >= 2) break;
            }
          }
          s.abilityCooldowns[ab.id] = 0.55;
        } else if (ab.id === 'base_repair') {
          for (const ally of this.ships) {
            if (ally.faction !== s.faction || ally.dyingTimer > 0 || ally.id === s.id) continue;
            if (Math.hypot(ally.x - s.x, ally.y - s.y) <= ab.range) {
              if (ally.hull < ally.maxHull || ally.armor < ally.maxArmor || ally.subsystemEngine < 100 || ally.subsystemWeapon < 100) {
                ally.armor = Math.min(ally.maxArmor, ally.armor + ab.value * 0.5);
                ally.hull = Math.min(ally.maxHull, ally.hull + ab.value * 0.5);
                ally.subsystemEngine = Math.min(100, ally.subsystemEngine + 6);
                ally.subsystemWeapon = Math.min(100, ally.subsystemWeapon + 6);
                this.beams.push({
                  x1: s.x,
                  y1: s.y,
                  x2: ally.x,
                  y2: ally.y,
                  color: s.faction === 'thanaric' ? '#ffbe66' : '#5eead4',
                  width: 2,
                  life: 0.4,
                  maxLife: 0.4,
                  kind: 'repair_beam',
                });
              }
            }
          }
          s.abilityCooldowns[ab.id] = 0.7;
        } else if (ab.id === 'shock_drive') {
          const hasEnemy = this.ships.some(
            (e) => e.faction !== s.faction && e.dyingTimer <= 0 && Math.hypot(e.x - s.x, e.y - s.y) <= ab.range
          );
          if (hasEnemy) {
            this.rings.push({
              x: s.x,
              y: s.y,
              radius: 16,
              maxRadius: ab.range,
              color: '#f59e0b',
              life: 0.65,
              maxLife: 0.65,
              width: 3,
            });
            for (const e of this.ships) {
              if (e.faction === s.faction || e.dyingTimer > 0) continue;
              if (Math.hypot(e.x - s.x, e.y - s.y) <= ab.range) {
                e.slowTimer = Math.max(e.slowTimer, 4.2);
                e.subsystemWeapon = Math.max(20, e.subsystemWeapon - 12);
              }
            }
            s.abilityCooldowns[ab.id] = ab.cooldown;
          } else {
            s.abilityCooldowns[ab.id] = 0.8;
          }
        } else if (ab.id === 'target_mark') {
          let bestEnemy: ShipEntity | null = null;
          let bestThreat = 0;
          for (const e of this.ships) {
            if (e.faction === s.faction || e.dyingTimer > 0) continue;
            const d = Math.hypot(e.x - s.x, e.y - s.y);
            if (d <= ab.range) {
              const t = UNITS[e.unitId].threatRating + (e.markedTimer <= 0 ? 25 : 0);
              if (t > bestThreat) {
                bestThreat = t;
                bestEnemy = e;
              }
            }
          }
          if (bestEnemy) {
            bestEnemy.markedTimer = 6.5;
            s.abilityCooldowns[ab.id] = ab.cooldown;
          } else {
            s.abilityCooldowns[ab.id] = 1.0;
          }
        } else if (ab.id === 'repair_drones') {
          let wounded: ShipEntity | null = null;
          let worstRatio = 0.99;
          for (const ally of this.ships) {
            if (ally.faction !== s.faction || ally.dyingTimer > 0 || ally.id === s.id) continue;
            if (Math.hypot(ally.x - s.x, ally.y - s.y) <= ab.range) {
              const r = (ally.hull + ally.armor) / Math.max(1, ally.maxHull + ally.maxArmor);
              if (r < worstRatio) {
                worstRatio = r;
                wounded = ally;
              }
            }
          }
          if (wounded) {
            this.supportCraft.push({
              id: this.nextId++,
              kind: 'repair_drone',
              faction: s.faction,
              sourceId: s.id,
              targetId: wounded.id,
              x: s.x,
              y: s.y,
              angle: s.angle,
              life: 3.4,
              speed: 195,
            });
            s.abilityCooldowns[ab.id] = 2.6;
          } else {
            s.abilityCooldowns[ab.id] = 0.8;
          }
        } else if (ab.id === 'boarding_craft') {
          // Priority 1: relief shuttle to clear enemy boarders on an ally
          const boardedAlly = this.ships.find(
            (a) => a.faction === s.faction && a.dyingTimer <= 0 && a.boardedTimer > 0 && Math.hypot(a.x - s.x, a.y - s.y) <= ab.range
          );
          if (boardedAlly) {
            this.supportCraft.push({
              id: this.nextId++,
              kind: 'relief_shuttle',
              faction: s.faction,
              sourceId: s.id,
              targetId: boardedAlly.id,
              x: s.x,
              y: s.y,
              angle: s.angle,
              life: 6,
              speed: 185,
            });
            s.abilityCooldowns[ab.id] = ab.cooldown * 0.7;
          } else {
            // Priority 2: boarding pod to disable enemy capital/cruiser
            const enemy = this.ships.find(
              (e) =>
                e.faction !== s.faction &&
                e.dyingTimer <= 0 &&
                !UNITS[e.unitId].isStarfighter &&
                UNITS[e.unitId].shipClass !== 'base' &&
                Math.hypot(e.x - s.x, e.y - s.y) <= ab.range
            );
            if (enemy) {
              this.supportCraft.push({
                id: this.nextId++,
                kind: 'boarding_pod',
                faction: s.faction,
                sourceId: s.id,
                targetId: enemy.id,
                x: s.x,
                y: s.y,
                angle: s.angle,
                life: 7,
                speed: 150,
              });
              s.abilityCooldowns[ab.id] = ab.cooldown;
            } else {
              s.abilityCooldowns[ab.id] = 1.2;
            }
          }
        }
      }
    }
  }

  private updateHangars(dt: number): void {
    for (const s of this.ships) {
      if (s.dyingTimer > 0 || s.hangars.length === 0) continue;
      const isRevered = s.unitId === 'revered';

      for (const h of s.hangars) {
        // Prune dead fighters from active list
        h.activeIds = h.activeIds.filter((id) => {
          const f = this.getShip(id);
          return f && f.dyingTimer <= 0;
        });

        // Re-dock returning fighters when recalled
        if (s.fightersRecalled) {
          for (let i = h.activeIds.length - 1; i >= 0; i--) {
            const f = this.getShip(h.activeIds[i]);
            if (f && Math.hypot(f.x - s.x, f.y - s.y) <= (UNITS[s.unitId].radius + 24)) {
              this.ships = this.ships.filter((x) => x.id !== f.id);
              h.activeIds.splice(i, 1);
              h.dockedCount = Math.min(h.maxCount, h.dockedCount + 1);
            }
          }
        }

        // Rebuild missing craft automatically when resources allow (or free-ish for Revered bomber fab)
        const total = h.dockedCount + h.activeIds.length;
        if (total < h.maxCount && this.fighterAutoRebuild) {
          const cost = isRevered ? Math.round(h.rebuildCost * 0.5) : h.rebuildCost;
          if (this.credits[s.faction] >= cost) {
            h.rebuildTimer += dt;
            if (h.rebuildTimer >= h.rebuildTime) {
              h.rebuildTimer = 0;
              this.credits[s.faction] -= cost;
              h.dockedCount++;
              if (!s.fightersRecalled) {
                this.launchAllWings(s);
              }
            }
          }
        } else {
          h.rebuildTimer = 0;
        }
      }
    }
  }

  private updateShips(dt: number): void {
    const toRemove = new Set<number>();

    for (const s of this.ships) {
      const def = UNITS[s.unitId];

      // Staged capital ship destruction
      if (s.dyingTimer > 0) {
        s.dyingTimer -= dt;
        s.nextSubExplosion -= dt;
        if (s.nextSubExplosion <= 0) {
          s.nextSubExplosion = 0.14 + Math.random() * 0.18;
          const ox = (Math.random() - 0.5) * def.length * 0.8;
          const oy = (Math.random() - 0.5) * def.width * 0.8;
          const rx = s.x + ox * Math.cos(s.angle) - oy * Math.sin(s.angle);
          const ry = s.y + ox * Math.sin(s.angle) + oy * Math.cos(s.angle);
          this.spawnExplosion(rx, ry, 'medium', s.faction);
          audio.playExplosion('medium');
        }
        if (s.dyingTimer <= 0) {
          this.spawnExplosion(s.x, s.y, 'large', s.faction);
          this.spawnDebrisBurst(s, def);
          this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.55);
          this.hitstopTimer = 0.04;
          audio.playExplosion('large');
          toRemove.add(s.id);
        }
        continue;
      }

      // Shield regeneration (faster when ship pulls out of the line / retreats!)
      const outOfLine = s.order === 'retreat' || s.timeSinceHit >= BATTLE_CONFIG.outOfLineShieldRegenDelay + 2.5;
      const regenBonus = s.shieldProjectBonus + (outOfLine ? def.shieldRegenRate * (BATTLE_CONFIG.outOfLineShieldRegenMult - 1) : 0);
      s.shield = updateShieldRegen(
        s.shield,
        s.maxShield,
        def.shieldRegenRate,
        s.timeSinceHit,
        dt,
        regenBonus
      );

      // Ammo resupply: rapid near friendly carriers/bases, slow synthesis out of fire
      if (!def.isStarfighter && s.ammo < s.maxAmmo) {
        const nearSupply = this.ships.some(
          (ally) =>
            ally.faction === s.faction &&
            ally.dyingTimer <= 0 &&
            (UNITS[ally.unitId].shipClass === 'base' || UNITS[ally.unitId].hangars.length > 0) &&
            Math.hypot(ally.x - s.x, ally.y - s.y) <= BATTLE_CONFIG.ammo.resupplyRangeFromCarrierOrBase
        );
        const prevAmmo = Math.floor(s.ammo);
        const rate = nearSupply
          ? BATTLE_CONFIG.ammo.resupplyRatePerSec
          : s.timeSinceHit > 6
            ? BATTLE_CONFIG.ammo.slowSelfResupplyRate
            : 0;
        s.ammo = Math.min(s.maxAmmo, s.ammo + rate * dt);
        if (nearSupply && Math.floor(s.ammo) > prevAmmo && s.faction === this.playerFaction && s.ammo >= s.maxAmmo) {
          audio.playResupplyChime();
        }
      }

      // Damaged hull smoke & sparks
      if (!def.isStarfighter && s.hull < s.maxHull * 0.65 && Math.random() < dt * 7) {
        this.spawnParticle(
          s.x + (Math.random() - 0.5) * def.radius,
          s.y + (Math.random() - 0.5) * def.radius,
          (Math.random() - 0.5) * 20,
          (Math.random() - 0.5) * 20,
          3 + Math.random() * 4,
          Math.random() < 0.45 ? '#ff7b29' : '#64748b',
          0.55 + Math.random() * 0.4,
          0.7
        );
      }

      // Autonomous target selection
      if (def.hardpoints.length > 0) {
        this.updateTargeting(s, def);
      }

      // Carrier fighter sortie rearm loop
      if (def.isStarfighter && s.carrierId !== null && s.ordnance <= 0 && !s.rearming) {
        const c = this.getShip(s.carrierId);
        if (c && c.dyingTimer <= 0) {
          s.rearming = true;
          s.order = 'retreat';
          s.orderTargetId = c.id;
        }
      }
      if (s.rearming && s.carrierId !== null) {
        const c = this.getShip(s.carrierId);
        if (!c || c.dyingTimer > 0) {
          s.rearming = false;
        } else if (Math.hypot(c.x - s.x, c.y - s.y) <= UNITS[c.unitId].radius + 32) {
          s.ordnance = s.maxOrdnance;
          s.rearming = false;
          s.order = 'escort';
          s.orderTargetId = c.id;
          audio.playFighterDock();
        }
      }

      // Timed retreat spool countdown
      if (s.retreatTimer > 0) {
        s.retreatTimer = Math.max(0, s.retreatTimer - dt);
      }

      // Fire turrets (with fire arcs & Crossing the T)
      this.updateTurrets(s, def, dt);

      // Update motion trail
      s.trailTick += dt;
      if (def.speed > 0 && s.trailTick >= (def.isStarfighter ? 0.045 : 0.09)) {
        s.trailTick = 0;
        const speedMag = Math.hypot(s.vx, s.vy);
        if (speedMag > 4) {
          const tailX = s.x - Math.cos(s.angle) * (def.length * 0.46);
          const tailY = s.y - Math.sin(s.angle) * (def.length * 0.46);
          s.trail.push({ x: tailX, y: tailY });
          if (s.trail.length > (def.isStarfighter ? MAX_TRAIL_POINTS : 16)) {
            s.trail.shift();
          }
        }
      }
    }

    // Step all mobile ships together through predictive CPA collision avoidance & OBB separation
    this.updateFleetPhysics(dt);

    // Evaluate Crossing-the-T status for HUD indicator
    let anyCrossing = false;
    for (const s of this.ships) {
      s.crossingTStatus = null;
      if (s.dyingTimer > 0 || UNITS[s.unitId].isStarfighter || UNITS[s.unitId].shipClass === 'base') continue;
      const t = this.getShip(s.targetId);
      if (!t || t.dyingTimer > 0 || UNITS[t.unitId].isStarfighter) continue;
      const ev = evaluateCrossingTheT(s.x, s.y, s.angle, t.x, t.y, t.angle);
      if (ev.crossing) {
        s.crossingTStatus = 'crossing';
        if (s.faction === this.playerFaction) anyCrossing = true;
      } else if (ev.crossed) {
        s.crossingTStatus = 'crossed';
      }
    }
    this.crossingTActive = anyCrossing;

    if (toRemove.size > 0) {
      this.ships = this.ships.filter((s) => !toRemove.has(s.id));
    }
  }

  private updateFleetPhysics(dt: number): void {
    const mobile = this.ships.filter((s) => s.dyingTimer <= 0 && UNITS[s.unitId].speed > 0);
    if (mobile.length === 0) return;

    // Group speed limit: fleets move at their slowest warship's speed while moving in order
    const movingPlayerCap = computeFleetSpeedCap(
      mobile
        .filter((s) => s.faction === this.playerFaction && s.order === 'move')
        .map((s) => ({
          maxSpeed: getEffectiveSpeed(UNITS[s.unitId].speed, s.subsystemEngine, s.slowTimer, s.boardedTimer),
          isFighter: UNITS[s.unitId].isStarfighter,
        }))
    );
    const movingEnemyCap = computeFleetSpeedCap(
      mobile
        .filter((s) => s.faction === this.enemyFaction && s.order === 'move')
        .map((s) => ({
          maxSpeed: getEffectiveSpeed(UNITS[s.unitId].speed, s.subsystemEngine, s.slowTimer, s.boardedTimer),
          isFighter: UNITS[s.unitId].isStarfighter,
        }))
    );

    const bodies: MovementBody[] = mobile.map((s) => {
      const def = UNITS[s.unitId];
      const dims = shipHullDimensions(def.radius, def.shipClass);
      const fighterSpeedMult = def.isStarfighter
        ? 1 + this.research[s.faction].fighterSpeedBonus + (s.fighterBuffTimer > 0 ? 0.2 : 0)
        : 1;
      const maxSpeed = getEffectiveSpeed(def.speed * fighterSpeedMult, s.subsystemEngine, s.slowTimer, s.boardedTimer);

      // Compute weapon standoff target so warships NEVER ram the target's center
      let targetX = s.orderX;
      let targetY = s.orderY;
      let desiredHeading = s.desiredHeading;
      const target = this.getShip(s.targetId);

      let maxRange = 0;
      for (const hp of def.hardpoints) {
        const w = WEAPONS[hp.weaponId];
        if (!w) continue;
        if (w.kind !== 'pointDefense' && w.kind !== 'flak' && w.range > maxRange) {
          maxRange = w.range;
        }
      }
      if (maxRange <= 0) maxRange = 460;

      const isCarrierOrArtillery =
        def.id === 'imperator' || def.id === 'aurelius' || def.id === 'revered' || def.id === 'alpha' || def.id === 'striker';
      const standoff = isCarrierOrArtillery ? maxRange * 0.92 : def.shipClass === 'capital' || def.shipClass === 'cruiser' ? maxRange * 0.78 : maxRange * 0.68;

      if (s.order === 'escort' && s.orderTargetId !== null) {
        const vip = this.getShip(s.orderTargetId);
        if (vip && vip.dyingTimer <= 0) {
          if (def.isStarfighter && !s.rearming && target && target.dyingTimer <= 0 && Math.hypot(target.x - vip.x, target.y - vip.y) < 1200) {
            targetX = target.x;
            targetY = target.y;
          } else {
            const orbitAngle = this.elapsed * (def.isStarfighter ? 0.9 : 0.14) + (s.id % 12) * 0.52;
            const orbitR = UNITS[vip.unitId].radius + (def.isStarfighter ? 96 : 165);
            targetX = vip.x + Math.cos(orbitAngle) * orbitR;
            targetY = vip.y + Math.sin(orbitAngle) * orbitR;
          }
        } else {
          s.order = 'idle';
        }
      } else if (s.order === 'retreat') {
        if (s.carrierId !== null && def.isStarfighter) {
          const c = this.getShip(s.carrierId);
          if (c && c.dyingTimer <= 0) {
            targetX = c.x;
            targetY = c.y;
          }
        } else {
          const base = this.ships.find((b) => b.faction === s.faction && UNITS[b.unitId].shipClass === 'base' && b.dyingTimer <= 0);
          if (base) {
            targetX = base.x + (s.faction === 'thanaric' ? 300 : -300);
            targetY = base.y;
          }
        }
      } else if ((s.order === 'attack' || s.order === 'idle' || s.order === 'defend') && target && target.dyingTimer <= 0) {
        const d = Math.hypot(target.x - s.x, target.y - s.y);
        if (s.order === 'defend' && Math.hypot(target.x - s.orderX, target.y - s.orderY) > 960) {
          targetX = s.orderX;
          targetY = s.orderY;
        } else if (def.isStarfighter) {
          const angleTo = Math.atan2(s.y - target.y, s.x - target.x);
          const orbitR = def.shipClass === 'bomber' ? 170 : 112;
          if (d < orbitR + 50) {
            targetX = target.x + Math.cos(angleTo + 1.0) * (orbitR + 36);
            targetY = target.y + Math.sin(angleTo + 1.0) * (orbitR + 36);
          } else {
            targetX = target.x;
            targetY = target.y;
          }
        } else {
          const awayAngle = Math.atan2(s.y - target.y, s.x - target.x);
          // Broadside captains present their flank perpendicular to target once in standoff range!
          const flankSide = s.id % 2 === 0 ? 1 : -1;
          const broadsideHeading = Math.atan2(target.y - s.y, target.x - s.x) + flankSide * (Math.PI * 0.5);
          if (d < standoff * 0.72) {
            targetX = target.x + Math.cos(awayAngle + flankSide * 0.35) * standoff;
            targetY = target.y + Math.sin(awayAngle + flankSide * 0.35) * standoff;
          } else if (d > standoff * 1.06) {
            targetX = target.x + Math.cos(awayAngle) * (standoff * 0.94);
            targetY = target.y + Math.sin(awayAngle) * (standoff * 0.94);
          } else {
            // Hold naval broadside station
            targetX = s.x;
            targetY = s.y;
            desiredHeading =
              def.id === 'imperator' ? Math.atan2(target.y - s.y, target.x - s.x) : broadsideHeading;
          }
        }
      }

      const accel = def.isStarfighter ? 140 : Math.max(8, maxSpeed * 0.55);
      const decel = def.isStarfighter ? 180 : Math.max(10, maxSpeed * 0.72);
      const speedCap =
        s.order === 'move' && !def.isStarfighter
          ? s.faction === this.playerFaction
            ? movingPlayerCap
            : movingEnemyCap
          : maxSpeed;

      return {
        id: String(s.id),
        faction: s.faction,
        isFighter: def.isStarfighter,
        rank: shipClassRank(def.shipClass),
        x: s.x,
        y: s.y,
        heading: s.angle,
        speed: s.speed,
        vx: s.vx,
        vy: s.vy,
        halfLength: dims.halfLength,
        halfWidth: dims.halfWidth,
        safetyRadius: dims.safetyRadius,
        mass: dims.mass,
        maxSpeed,
        acceleration: accel,
        deceleration: decel,
        turnRate: def.turnRate,
        targetX,
        targetY,
        desiredHeading,
        alt: s.alt,
        speedCap,
      };
    });

    // Also include static structures/bases as immovable high-mass obstacles so ships steer around them
    const staticObstacles: MovementBody[] = this.ships
      .filter((s) => s.dyingTimer <= 0 && UNITS[s.unitId].speed === 0)
      .map((s) => {
        const def = UNITS[s.unitId];
        const dims = shipHullDimensions(def.radius, def.shipClass);
        return {
          id: String(s.id),
          faction: s.faction,
          isFighter: false,
          rank: 10,
          x: s.x,
          y: s.y,
          heading: s.angle,
          speed: 0,
          vx: 0,
          vy: 0,
          halfLength: dims.halfLength,
          halfWidth: dims.halfWidth,
          safetyRadius: dims.safetyRadius * 1.15,
          mass: 100000,
          maxSpeed: 0,
          acceleration: 0,
          deceleration: 0,
          turnRate: 0,
          targetX: s.x,
          targetY: s.y,
        };
      });

    const allBodies = [...bodies, ...staticObstacles];
    for (const b of bodies) {
      stepMovementBody(b, allBodies, dt, WORLD_W, WORLD_H);
    }
    resolveHullSeparations(allBodies, 10);

    // Sync physics back onto ShipEntity instances
    for (let i = 0; i < mobile.length; i++) {
      const s = mobile[i];
      const b = bodies[i];
      s.x = b.x;
      s.y = b.y;
      s.angle = b.heading;
      s.speed = b.speed;
      s.vx = b.vx;
      s.vy = b.vy;
      s.alt = b.alt ?? s.alt;
    }
  }

  private updateTargeting(s: ShipEntity, def: UnitDef): void {
    const primaryWeapon = WEAPONS[def.hardpoints[0].weaponId];
    const current = this.getShip(s.targetId);
    const keepCurrent =
      current &&
      current.dyingTimer <= 0 &&
      current.faction !== s.faction &&
      (current.detected || this.revealAll) &&
      Math.hypot(current.x - s.x, current.y - s.y) <= Math.max(primaryWeapon.range * 1.4, def.sensorRange * 1.1);

    if (s.order === 'attack' && s.orderTargetId !== null) {
      const ordTarget = this.getShip(s.orderTargetId);
      if (ordTarget && ordTarget.dyingTimer <= 0 && ordTarget.faction !== s.faction) {
        s.targetId = ordTarget.id;
        return;
      }
    }

    if (keepCurrent && Math.random() > 0.04) return;

    let bestId: number | null = null;
    let bestScore = -9999;
    const scanRange = Math.max(def.sensorRange * 1.35, primaryWeapon.range * 1.35, 1300);

    for (const e of this.ships) {
      if (e.faction === s.faction || e.dyingTimer > 0) continue;
      if (e.faction === this.enemyFaction && !e.detected && !this.revealAll) continue;
      const d = Math.hypot(e.x - s.x, e.y - s.y);
      if (d > scanRange && !def.isStarfighter) continue;
      const sc = scoreTargetPreference(def, primaryWeapon, UNITS[e.unitId], d, e.markedTimer > 0);
      if (sc > bestScore) {
        bestScore = sc;
        bestId = e.id;
      }
    }
    s.targetId = bestId;
  }

  private updateTurrets(s: ShipEntity, def: UnitDef, dt: number): void {
    const weaponEfficiency = s.boardedTimer > 0 ? 0.15 : s.subsystemWeapon > 35 ? 0.6 + (s.subsystemWeapon / 100) * 0.4 : 0.35;
    const fireRateMult = (s.commandBuffTimer > 0 ? 1 + COMMAND_AURA_FIRE_RATE_BONUS : 1) * weaponEfficiency;
    const damageBonus = (1 + this.research[s.faction].weaponDamageBonus) * (s.fighterBuffTimer > 0 && def.isStarfighter ? 1.2 : 1);

    const cosA = Math.cos(s.angle);
    const sinA = Math.sin(s.angle);

    for (const t of s.turrets) {
      const weapon = WEAPONS[t.weaponId];
      if (!weapon) continue;

      if (t.recoil > 0) t.recoil = Math.max(0, t.recoil - dt * 16);

      // Compute turret world mount position
      const wx = s.x + t.x * cosA - t.y * sinA;
      const wy = s.y + t.x * sinA + t.y * cosA;

      // Active Imperator Supercannon charge-up telegraph
      if (t.chargeTimer > 0) {
        t.chargeTimer -= dt;
        const ct = this.getShip(t.chargeTargetId);
        if (ct) {
          t.angle = Math.atan2(ct.y - wy, ct.x - wx);
        }
        if (t.chargeTimer <= 0) {
          this.fireSupercannon(s, wx, wy, t, weapon, damageBonus);
          t.cooldown = weapon.cooldown;
          t.chargeTargetId = null;
        }
        continue;
      }

      // Burst firing queue
      if (t.burstRemaining > 0) {
        t.burstTimer -= dt;
        if (t.burstTimer <= 0) {
          t.burstRemaining--;
          t.burstTimer = weapon.burstInterval;
          const bTarget = this.getShip(s.targetId);
          if (bTarget && bTarget.dyingTimer <= 0) {
            this.fireWeapon(s, wx, wy, t, weapon, bTarget, damageBonus);
          }
        }
        continue;
      }

      t.cooldown -= dt * fireRateMult;
      if (t.cooldown > 0) continue;

      // Layered Defense Priority 1/2: Point Defense & Flak intercept incoming enemy missiles/torpedoes
      if (weapon.kind === 'pointDefense' || weapon.kind === 'flak') {
        const missile = this.projectiles.find(
          (p) => p.interceptable && p.faction !== s.faction && Math.hypot(p.x - wx, p.y - wy) <= weapon.range
        );
        if (missile) {
          t.angle = Math.atan2(missile.y - wy, missile.x - wx);
          t.cooldown = weapon.cooldown;
          t.recoil = 2.5;
          missile.hp -= weapon.damage;
          this.spawnParticle(missile.x, missile.y, (Math.random() - 0.5) * 60, (Math.random() - 0.5) * 60, 4, '#ffd670', 0.25);
          this.beams.push({
            x1: wx,
            y1: wy,
            x2: missile.x,
            y2: missile.y,
            color: s.faction === 'thanaric' ? '#ffbe66' : '#7dd3fc',
            width: 1.4,
            life: 0.08,
            maxLife: 0.08,
            kind: 'repair_beam',
          });
          audio.playWeapon('pointDefense');
          continue;
        }
      }

      // Starfighter rearming: skip firing while returning to carrier
      if (def.isStarfighter && s.rearming) continue;

      // Acquire best target within turret range (allowing spotter-assisted fire beyond own sight!)
      let target = this.getShip(s.targetId);
      if (
        !target ||
        target.dyingTimer > 0 ||
        target.faction === s.faction ||
        (!target.identified && !this.revealAll && target.faction === this.enemyFaction) ||
        Math.hypot(target.x - wx, target.y - wy) > weapon.range
      ) {
        let bestD = weapon.range;
        target = undefined;
        for (const e of this.ships) {
          if (e.faction === s.faction || e.dyingTimer > 0) continue;
          if (e.faction === this.enemyFaction && !e.identified && !this.revealAll) continue;
          const d = Math.hypot(e.x - wx, e.y - wy);
          if (d <= bestD) {
            bestD = d;
            target = e;
          }
        }
      }

      if (!target) continue;

      const aimAngle = Math.atan2(target.y - wy, target.x - wx);
      // Fire arcs: forward spinal weapons, broadside guns, dorsal turrets with aft blind spot
      const arcType: WeaponArcType =
        weapon.kind === 'supercannon' || t.arc <= 90
          ? 'spinal'
          : Math.abs(t.y) >= 10 && t.arc <= 250
          ? 'broadside'
          : t.arc < 300
          ? 'dorsal'
          : 'turret_360';
      if (!canFireInArc(s.angle, aimAngle, arcType)) continue;

      t.angle = aimAngle;

      if (weapon.kind === 'supercannon' && weapon.chargeTime) {
        t.chargeTimer = weapon.chargeTime;
        t.chargeTargetId = target.id;
        audio.playSupercannonCharge();
        continue;
      }

      // Enforce onboard ammo for heavy ordnance (missiles, torpedoes, gravity bombs)
      const usesAmmo = weapon.kind === 'missile' || weapon.kind === 'torpedo' || weapon.kind === 'gravityBomb';
      if (usesAmmo && !def.isStarfighter) {
        if (s.ammo < 1) continue;
        s.ammo = Math.max(0, s.ammo - 1);
      }

      // Cap how many starfighters can swarm one ship simultaneously
      if (def.isStarfighter) {
        const tDef = UNITS[target.unitId];
        const maxSwarm = BATTLE_CONFIG.maxFightersAttackingPerShip[tDef.shipClass] ?? 6;
        const alreadyAttacking = this.ships.filter(
          (f) => f.id !== s.id && f.faction === s.faction && UNITS[f.unitId].isStarfighter && f.targetId === target.id
        ).length;
        if (alreadyAttacking >= maxSwarm) continue;
      }

      t.cooldown = weapon.cooldown;
      if (def.isStarfighter && s.ordnance > 0) {
        s.ordnance = Math.max(0, s.ordnance - 1);
      }
      this.fireWeapon(s, wx, wy, t, weapon, target, damageBonus);
      if (weapon.burstCount > 1) {
        t.burstRemaining = weapon.burstCount - 1;
        t.burstTimer = weapon.burstInterval;
      }
    }
  }

  private fireSupercannon(
    source: ShipEntity,
    wx: number,
    wy: number,
    t: TurretState,
    weapon: WeaponDef,
    damageBonus: number
  ): void {
    const target = this.getShip(t.chargeTargetId);
    const ex = target ? target.x : wx + Math.cos(t.angle) * weapon.range * 0.8;
    const ey = target ? target.y : wy + Math.sin(t.angle) * weapon.range * 0.8;

    this.beams.push({
      x1: wx,
      y1: wy,
      x2: ex,
      y2: ey,
      color: '#ffbe42',
      width: 18,
      life: 0.72,
      maxLife: 0.72,
      kind: 'supercannon',
    });
    this.rings.push({
      x: ex,
      y: ey,
      radius: 12,
      maxRadius: weapon.splashRadius * 1.25,
      color: '#ffae34',
      life: 0.65,
      maxLife: 0.65,
      width: 5,
    });
    this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.65);
    this.hitstopTimer = 0.055;
    audio.playWeapon('supercannon');
    this.applySplashDamage(ex, ey, source.faction, weapon, weapon.damage, damageBonus);
    this.spawnExplosion(ex, ey, 'large', source.faction);
  }

  private fireWeapon(
    source: ShipEntity,
    wx: number,
    wy: number,
    t: TurretState,
    weapon: WeaponDef,
    target: ShipEntity,
    damageBonus: number
  ): void {
    t.recoil = Math.min(5, weapon.turretSize * 0.65);
    const color = weapon.color ?? FACTIONS[source.faction].weaponColor;

    // Instant beam (Thanarite Ion Lance)
    if (weapon.kind === 'beam') {
      this.beams.push({
        x1: wx,
        y1: wy,
        x2: target.x,
        y2: target.y,
        color,
        width: 5.5,
        life: 0.34,
        maxLife: 0.34,
        kind: 'ion_lance',
      });
      this.damageShip(target, weapon, weapon.damage * damageBonus, Math.atan2(wy - target.y, wx - target.x), color);
      audio.playWeapon('beam');
      return;
    }

    const spread = weapon.kind === 'flak' ? 0.14 : weapon.kind === 'missile' ? 0.28 : 0.04;
    const angle = Math.atan2(target.y - wy, target.x - wx) + (Math.random() - 0.5) * spread;
    const speed = weapon.projectileSpeed;

    // Muzzle flash particle
    this.spawnParticle(
      wx + Math.cos(angle) * 6,
      wy + Math.sin(angle) * 6,
      Math.cos(angle) * 40,
      Math.sin(angle) * 40,
      weapon.turretSize * 0.85 + 2,
      '#fff7d6',
      0.11
    );

    this.projectiles.push({
      id: this.nextId++,
      faction: source.faction,
      sourceId: source.id,
      weaponId: weapon.id,
      x: wx,
      y: wy,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      angle,
      targetId: target.id,
      damage: weapon.damage * damageBonus,
      life: weapon.range / Math.max(120, speed) + 1.0,
      hp: weapon.kind === 'torpedo' || weapon.kind === 'gravityBomb' ? 22 : 12,
      interceptable: weapon.interceptable,
      color,
      trail: [{ x: wx, y: wy }],
    });

    if (source.faction === this.playerFaction || Math.random() < 0.45) {
      const pan = Math.max(-0.85, Math.min(0.85, (wx - WORLD_W / 2) / (WORLD_W * 0.48)));
      audio.playWeapon(weapon.kind, pan);
    }
  }

  private updateProjectiles(dt: number): void {
    const alive: Projectile[] = [];

    for (const p of this.projectiles) {
      p.life -= dt;
      if (p.life <= 0 || p.hp <= 0) continue;

      const weapon = WEAPONS[p.weaponId];
      // Guided missiles / torpedoes steer smoothly toward target
      if (p.interceptable && p.targetId !== null) {
        const tgt = this.getShip(p.targetId);
        if (tgt && tgt.dyingTimer <= 0) {
          const desired = Math.atan2(tgt.y - p.y, tgt.x - p.x);
          let diff = desired - p.angle;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          p.angle += Math.max(-dt * 2.8, Math.min(dt * 2.8, diff));
          const spd = Math.hypot(p.vx, p.vy);
          p.vx = Math.cos(p.angle) * spd;
          p.vy = Math.sin(p.angle) * spd;
        }
      }

      p.x += p.vx * dt;
      p.y += p.vy * dt;

      p.trail.push({ x: p.x, y: p.y });
      if (p.trail.length > (p.interceptable ? 10 : 4)) p.trail.shift();

      let hit = false;
      for (const s of this.ships) {
        if (s.faction === p.faction || s.dyingTimer > 0) continue;
        const r = UNITS[s.unitId].radius;
        if ((s.x - p.x) ** 2 + (s.y - p.y) ** 2 <= (r + 5) ** 2) {
          const hitAngle = Math.atan2(p.y - s.y, p.x - s.x);
          if (weapon.splashRadius > 0) {
            this.applySplashDamage(p.x, p.y, p.faction, weapon, p.damage, 1);
            this.rings.push({
              x: p.x,
              y: p.y,
              radius: 4,
              maxRadius: weapon.splashRadius,
              color: p.color,
              life: 0.25,
              maxLife: 0.25,
              width: 2,
            });
          } else {
            this.damageShip(s, weapon, p.damage, hitAngle, p.color);
          }
          hit = true;
          break;
        }
      }
      if (!hit) alive.push(p);
    }

    this.projectiles = alive;
  }

  private applySplashDamage(
    x: number,
    y: number,
    sourceFaction: FactionId,
    weapon: WeaponDef,
    damage: number,
    damageBonus: number
  ): void {
    const r = weapon.splashRadius;
    for (const s of this.ships) {
      if (s.faction === sourceFaction || s.dyingTimer > 0) continue;
      const d = Math.hypot(s.x - x, s.y - y);
      if (d <= r + UNITS[s.unitId].radius) {
        const falloff = Math.max(0.35, 1 - d / (r + UNITS[s.unitId].radius + 10));
        this.damageShip(s, weapon, damage * damageBonus * falloff, Math.atan2(y - s.y, x - s.x), weapon.color ?? '#ffaa44');
      }
    }
  }

  private damageShip(target: ShipEntity, weapon: WeaponDef, amount: number, hitAngle: number, color: string): void {
    const def = UNITS[target.unitId];
    // Scale damage down vs large hulls so equal capital ships duel 3-5 min while small craft die fast
    const classMult = BATTLE_CONFIG.incomingDamageMultByClass[def.shipClass] ?? 1.0;
    const scaledAmount = amount * classMult;

    // Rear engine hit check: shots striking the stern heavily damage engines (extra penalty while retreating!)
    const attackerX = target.x + Math.cos(hitAngle) * 200;
    const attackerY = target.y + Math.sin(hitAngle) * 200;
    const rearHit = isRearEngineHit(target.angle, attackerX, attackerY, target.x, target.y);
    const retreatPenalty = target.order === 'retreat' && rearHit ? BATTLE_CONFIG.retreat.pursuitRiskEngineDmgMult : 1.0;

    const res = applyDamage(
      {
        shield: target.shield,
        armor: target.armor,
        hull: target.hull,
        timeSinceHit: target.timeSinceHit,
        subsystemEngine: target.subsystemEngine,
        subsystemWeapon: target.subsystemWeapon,
        marked: target.markedTimer > 0,
      },
      def,
      weapon,
      scaledAmount * retreatPenalty,
      { rearHit }
    );

    if (res.evaded) return;

    target.shield = res.shield;
    target.armor = res.armor;
    target.hull = res.hull;
    target.subsystemEngine = res.subsystemEngine;
    target.subsystemWeapon = res.subsystemWeapon;
    target.timeSinceHit = 0;
    target.hitFlashTimer = 0.055;

    // Staged damage: disable engines first, then weapons before destruction
    const hullRatio = target.hull / Math.max(1, target.maxHull);
    if (!def.isStarfighter && target.shield <= 0 && target.armor <= target.maxArmor * 0.15) {
      if (hullRatio <= BATTLE_CONFIG.stagedDamage.enginesDisableAtHullRatio && target.subsystemEngine > 25) {
        target.subsystemEngine = Math.max(15, target.subsystemEngine - 35);
        if (!target.enginesAlerted && target.faction === this.playerFaction) {
          target.enginesAlerted = true;
          audio.playSubsystemDisable('engines');
        }
      }
      if (hullRatio <= BATTLE_CONFIG.stagedDamage.weaponsDisableAtHullRatio && target.subsystemWeapon > 25) {
        target.subsystemWeapon = Math.max(15, target.subsystemWeapon - 35);
        if (!target.weaponsAlerted && target.faction === this.playerFaction) {
          target.weaponsAlerted = true;
          audio.playSubsystemDisable('weapons');
        }
      }
    }

    if (weapon.slowDuration) {
      target.slowTimer = Math.max(target.slowTimer, weapon.slowDuration);
    }

    const pan = Math.max(-0.85, Math.min(0.85, (target.x - WORLD_W / 2) / (WORLD_W * 0.48)));
    if (res.hitLayer === 'shield') {
      this.ripples.push({
        shipId: target.id,
        angle: hitAngle,
        color: FACTIONS[target.faction].shieldColor,
        life: 0.34,
        maxLife: 0.34,
      });
      audio.playShieldRipple(pan);
    } else {
      if (res.hitLayer === 'armor') audio.playArmorHit(pan);
      else if (res.hitLayer === 'hull') audio.playHullBreach(pan);
      const ix = target.x + Math.cos(hitAngle) * def.radius * 0.7;
      const iy = target.y + Math.sin(hitAngle) * def.radius * 0.7;
      for (let i = 0; i < 4; i++) {
        const a = hitAngle + (Math.random() - 0.5) * 1.4;
        const spd = 40 + Math.random() * 80;
        this.spawnParticle(ix, iy, Math.cos(a) * spd, Math.sin(a) * spd, 2 + Math.random() * 2, color, 0.25 + Math.random() * 0.15);
      }
    }

    if (res.destroyed && target.dyingTimer <= 0) {
      this.shipsLost[target.faction]++;
      const killerFaction: FactionId = target.faction === 'thanaric' ? 'vantex' : 'thanaric';
      this.shipsDestroyed[killerFaction]++;

      if (def.shipClass === 'capital' || def.shipClass === 'base' || def.shipClass === 'structure') {
        target.dyingDuration = def.shipClass === 'base' ? 2.2 : 1.15;
        target.dyingTimer = target.dyingDuration;
        target.nextSubExplosion = 0.12;
        this.spawnExplosion(target.x, target.y, 'medium', target.faction);
        audio.playExplosion('medium', pan);
      } else {
        this.spawnExplosion(target.x, target.y, def.isStarfighter ? 'small' : 'medium', target.faction);
        if (!def.isStarfighter) this.spawnDebrisBurst(target, def);
        audio.playExplosion(def.isStarfighter ? 'small' : 'medium', pan);
        this.ships = this.ships.filter((s) => s.id !== target.id);
      }
    }
  }

  private updateSupportCraft(dt: number): void {
    const alive: SupportCraft[] = [];
    for (const c of this.supportCraft) {
      c.life -= dt;
      if (c.life <= 0) continue;
      const target = this.getShip(c.targetId);
      if (!target || target.dyingTimer > 0) continue;

      const dx = target.x - c.x;
      const dy = target.y - c.y;
      const d = Math.hypot(dx, dy);
      c.angle = Math.atan2(dy, dx);

      if (d > UNITS[target.unitId].radius + 14) {
        c.x += Math.cos(c.angle) * c.speed * dt;
        c.y += Math.sin(c.angle) * c.speed * dt;
        alive.push(c);
      } else {
        if (c.kind === 'repair_drone') {
          target.armor = Math.min(target.maxArmor, target.armor + 32 * dt);
          target.hull = Math.min(target.maxHull, target.hull + 32 * dt);
          target.subsystemEngine = Math.min(100, target.subsystemEngine + 10 * dt);
          target.subsystemWeapon = Math.min(100, target.subsystemWeapon + 10 * dt);
          this.beams.push({
            x1: c.x,
            y1: c.y,
            x2: target.x,
            y2: target.y,
            color: '#5eead4',
            width: 1.5,
            life: 0.12,
            maxLife: 0.12,
            kind: 'repair_beam',
          });
          alive.push(c);
        } else if (c.kind === 'boarding_pod') {
          target.boardedTimer = Math.max(target.boardedTimer, 6.5);
          target.subsystemEngine = Math.max(20, target.subsystemEngine - 28);
          target.subsystemWeapon = Math.max(20, target.subsystemWeapon - 28);
          this.rings.push({
            x: target.x,
            y: target.y,
            radius: 10,
            maxRadius: 42,
            color: '#fb923c',
            life: 0.45,
            maxLife: 0.45,
            width: 2,
          });
        } else if (c.kind === 'relief_shuttle') {
          target.boardedTimer = 0;
          this.rings.push({
            x: target.x,
            y: target.y,
            radius: 10,
            maxRadius: 42,
            color: '#34d399',
            life: 0.45,
            maxLife: 0.45,
            width: 2,
          });
        }
      }
    }
    this.supportCraft = alive;
  }

  private spawnExplosion(x: number, y: number, size: 'small' | 'medium' | 'large', faction: FactionId): void {
    const count = size === 'large' ? 42 : size === 'medium' ? 20 : 8;
    const maxR = size === 'large' ? 115 : size === 'medium' ? 48 : 18;
    const coreColor = faction === 'thanaric' ? '#ff9d42' : '#7dd3fc';

    this.rings.push({
      x,
      y,
      radius: 4,
      maxRadius: maxR,
      color: size === 'large' ? '#fff3c4' : coreColor,
      life: size === 'large' ? 0.65 : size === 'medium' ? 0.36 : 0.2,
      maxLife: size === 'large' ? 0.65 : size === 'medium' ? 0.36 : 0.2,
      width: size === 'large' ? 4.5 : 2,
    });

    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = (size === 'large' ? 240 : size === 'medium' ? 130 : 75) * (0.25 + Math.random() * 0.85);
      const col = i % 3 === 0 ? '#fff6d1' : i % 3 === 1 ? '#ff7d2a' : coreColor;
      this.spawnParticle(
        x,
        y,
        Math.cos(a) * spd,
        Math.sin(a) * spd,
        (size === 'large' ? 6 : size === 'medium' ? 4 : 2.5) * (0.6 + Math.random()),
        col,
        (size === 'large' ? 1.1 : size === 'medium' ? 0.6 : 0.32) * (0.7 + Math.random() * 0.5)
      );
    }
  }

  private spawnDebrisBurst(s: ShipEntity, def: UnitDef): void {
    const count = def.shipClass === 'capital' || def.shipClass === 'base' ? 9 : 4;
    const f = FACTIONS[s.faction];
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 28 + Math.random() * 75;
      this.debris.push({
        x: s.x + (Math.random() - 0.5) * def.radius,
        y: s.y + (Math.random() - 0.5) * def.radius,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        angle: Math.random() * Math.PI * 2,
        spin: (Math.random() - 0.5) * 2.2,
        size: 5 + Math.random() * Math.min(18, def.radius * 0.36),
        color: f.secondaryColor,
        accent: f.primaryColor,
        life: 3.5 + Math.random() * 3.5,
        maxLife: 7,
      });
    }
  }

  private updateVisualFX(dt: number): void {
    for (const p of this.particles) {
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.96;
      p.vy *= 0.96;
    }

    this.beams = this.beams.filter((b) => {
      b.life -= dt;
      return b.life > 0;
    });

    this.rings = this.rings.filter((r) => {
      r.life -= dt;
      const t = 1 - r.life / r.maxLife;
      r.radius = r.maxRadius * (1 - (1 - t) * (1 - t));
      return r.life > 0;
    });

    this.ripples = this.ripples.filter((rp) => {
      rp.life -= dt;
      return rp.life > 0;
    });

    this.orderPings = this.orderPings.filter((o) => {
      o.life -= dt;
      return o.life > 0;
    });

    this.debris = this.debris.filter((d) => {
      d.life -= dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.vx *= 0.985;
      d.vy *= 0.985;
      d.angle += d.spin * dt;
      return d.life > 0;
    });
  }

  private checkWinCondition(realDt: number): void {
    if (this.isDemo || this.winner) return;

    const pShips = this.ships.filter((s) => s.faction === this.playerFaction && s.dyingTimer <= 0);
    const eShips = this.ships.filter((s) => s.faction === this.enemyFaction && s.dyingTimer <= 0);

    const pBase = pShips.find((s) => UNITS[s.unitId].shipClass === 'base');
    const eBase = eShips.find((s) => UNITS[s.unitId].shipClass === 'base');

    let nextWinner: FactionId | null = null;
    if (this.sectorId) {
      // Campaign battle ends when all enemy/player combat ships (and any base) are destroyed
      const pHasCombat = pShips.some((s) => !UNITS[s.unitId].isStarfighter);
      const eHasCombat = eShips.some((s) => !UNITS[s.unitId].isStarfighter);
      if (!eHasCombat) nextWinner = this.playerFaction;
      else if (!pHasCombat) nextWinner = this.enemyFaction;
    } else {
      // Skirmish ends when enemy base is destroyed (if bases are present) OR all enemy ships are destroyed
      if (eShips.length === 0 || (pBase && !eBase)) nextWinner = this.playerFaction;
      else if (pShips.length === 0 || (eBase && !pBase)) nextWinner = this.enemyFaction;
    }

    // Audio ping when Crossing the T activates
    if (this.crossingTActive && !this.lastCrossingTAlert) {
      audio.playCrossingTheT();
    }
    this.lastCrossingTAlert = this.crossingTActive;

    // Reinforcement waves during major sieges
    if (this.battleKind === 'siege' && this.reinforcementTimer > 0) {
      this.reinforcementTimer -= realDt * this.speed;
      if (this.reinforcementTimer <= 0) {
        this.reinforcementTimer = BATTLE_CONFIG.reinforcements.waveIntervalSec;
        for (const fac of ['thanaric', 'vantex'] as FactionId[]) {
          if (this.reinforcementWaveCount[fac] >= BATTLE_CONFIG.reinforcements.maxWavesPerSide) continue;
          const pool = this.reinforcementPool[fac];
          if (pool.length === 0) continue;
          const waveSize = Math.min(pool.length, 2);
          const edgeX = fac === this.playerFaction ? 260 : WORLD_W - 260;
          const heading = fac === this.playerFaction ? 0 : Math.PI;
          for (let i = 0; i < waveSize; i++) {
            const unitId = pool.shift()!;
            this.spawnShip(unitId, fac, edgeX, WORLD_H / 2 + (i - 0.5) * 260, heading);
          }
          this.reinforcementWaveCount[fac]++;
          audio.playReinforcementHorn();
        }
      }
    }

    if (nextWinner) {
      this.gameOverBeat += realDt;
      if (this.gameOverBeat >= 0.45) {
        this.winner = nextWinner;
        this.recordBattleLog(false);
        if (nextWinner === this.playerFaction) audio.playVictory();
        else audio.playDefeat();
      }
    }
  }

  public getFleetPower(faction: FactionId): number {
    let power = 0;
    for (const s of this.ships) {
      if (s.faction !== faction || s.dyingTimer > 0) continue;
      const def = UNITS[s.unitId];
      if (!def) continue;
      const hpWeight = 0.5 + 0.5 * (s.hull / Math.max(1, s.maxHull));
      power += def.threatRating * hpWeight;
    }
    return power;
  }

  public canAutoResolve(): { available: boolean; favored: FactionId | null; ratio: number } {
    if (this.winner || this.isDemo) return { available: false, favored: null, ratio: 1 };
    const pPow = this.getFleetPower(this.playerFaction);
    const ePow = this.getFleetPower(this.enemyFaction);
    if (pPow <= 0 || ePow <= 0) return { available: false, favored: null, ratio: 1 };
    const ratio = pPow >= ePow ? pPow / ePow : ePow / pPow;
    const favored: FactionId = pPow >= ePow ? this.playerFaction : this.enemyFaction;
    return {
      available: ratio >= BATTLE_CONFIG.autoResolveRatio,
      favored,
      ratio,
    };
  }

  public autoResolve(): FactionId | null {
    const check = this.canAutoResolve();
    if (!check.favored) return null;
    const winFaction = check.favored;
    const loseFaction: FactionId = winFaction === 'thanaric' ? 'vantex' : 'thanaric';
    const survivalFactor = Math.max(0.45, Math.min(0.92, 1 - 0.55 / Math.max(1.2, check.ratio)));

    const kept: ShipEntity[] = [];
    for (const s of this.ships) {
      if (s.faction === loseFaction) {
        if (!UNITS[s.unitId].isStarfighter) this.shipsLost[loseFaction]++;
        this.shipsDestroyed[winFaction]++;
        continue;
      }
      if (UNITS[s.unitId].shipClass !== 'base' && !UNITS[s.unitId].isStarfighter) {
        if (Math.random() > survivalFactor + 0.1) {
          this.shipsLost[winFaction]++;
          this.shipsDestroyed[loseFaction]++;
          continue;
        }
        s.hull = Math.max(s.maxHull * 0.35, s.hull * survivalFactor);
        s.armor = Math.max(s.maxArmor * 0.25, s.armor * survivalFactor);
      }
      kept.push(s);
    }
    this.ships = kept;
    this.winner = winFaction;
    this.recordBattleLog(true);
    if (winFaction === this.playerFaction) audio.playVictory();
    else audio.playDefeat();
    return winFaction;
  }

  private recordBattleLog(autoResolved: boolean): void {
    if (this.loggedBattle || this.isDemo || !this.winner) return;
    this.loggedBattle = true;
    appendBattleLog({
      id: `bl_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      timestamp: Date.now(),
      kind: this.battleKind,
      sectorName: this.sectorName,
      winner: this.winner,
      durationSec: Math.round(this.elapsed),
      playerLost: this.shipsLost[this.playerFaction],
      enemyLost: this.shipsLost[this.enemyFaction],
      autoResolved,
    });
  }

  public getSummary(): BattleSummary | null {
    if (!this.winner) return null;
    const toComp = (s: ShipEntity): FleetComposition => ({
      id: s.campaignShipId ?? `ship_${s.id}`,
      unitId: s.unitId,
      hullRatio: Math.max(0.05, s.hull / Math.max(1, s.maxHull)),
      armorRatio: Math.max(0, s.armor / Math.max(1, s.maxArmor)),
      shieldRatio: s.maxShield > 0 ? Math.max(0, s.shield / s.maxShield) : 0,
      subsystemEngine: s.subsystemEngine,
      subsystemWeapon: s.subsystemWeapon,
    });

    const pBase = this.ships.find((s) => s.faction === this.playerFaction && UNITS[s.unitId].shipClass === 'base');
    const eBase = this.ships.find((s) => s.faction === this.enemyFaction && UNITS[s.unitId].shipClass === 'base');

    return {
      winner: this.winner,
      duration: this.elapsed,
      shipsLost: { ...this.shipsLost },
      shipsDestroyed: { ...this.shipsDestroyed },
      survivingPlayerShips: this.ships
        .filter((s) => s.faction === this.playerFaction && s.dyingTimer <= 0 && !UNITS[s.unitId].isStarfighter && UNITS[s.unitId].shipClass !== 'base' && UNITS[s.unitId].shipClass !== 'structure')
        .map(toComp),
      survivingEnemyShips: this.ships
        .filter((s) => s.faction === this.enemyFaction && s.dyingTimer <= 0 && !UNITS[s.unitId].isStarfighter && UNITS[s.unitId].shipClass !== 'base' && UNITS[s.unitId].shipClass !== 'structure')
        .map(toComp),
      playerBaseHpRatio: pBase ? pBase.hull / pBase.maxHull : 0,
      enemyBaseHpRatio: eBase ? eBase.hull / eBase.maxHull : 0,
    };
  }
}
