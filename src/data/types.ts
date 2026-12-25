export type FactionId = 'thanaric' | 'vantex';

export type Difficulty = 'easy' | 'normal' | 'hard';

export type ShipClass =
  | 'base'
  | 'structure'
  | 'capital'
  | 'cruiser'
  | 'frigate'
  | 'corvette'
  | 'fighter'
  | 'interceptor'
  | 'bomber';

export type WeaponKind =
  | 'plasma'
  | 'ion'
  | 'railgun'
  | 'missile'
  | 'torpedo'
  | 'flak'
  | 'pointDefense'
  | 'beam'
  | 'supercannon'
  | 'gravityBomb'
  | 'disruptor';

export type AbilityId =
  | 'command_aura'
  | 'shield_project'
  | 'shock_drive'
  | 'supercannon'
  | 'active_cloak'
  | 'target_mark'
  | 'repair_drones'
  | 'boarding_craft'
  | 'bomber_fab'
  | 'shield_disrupt'
  | 'subsystem_disable'
  | 'hangar_coord'
  | 'base_repair';

export type OrderType = 'idle' | 'move' | 'attack' | 'defend' | 'escort' | 'retreat';

export type FormationType = 'line_of_battle' | 'wedge' | 'screen';

export type MoonType = 'mining' | 'habitat' | 'refinery' | 'listening_post' | 'shipwright';

export interface MoonDef {
  id: string;
  parentSectorId: string;
  name: string;
  type: MoonType;
  radius: number;
  orbit: number;
  speed: number;
  tiltX: number;
  tiltZ: number;
  color: number;
  phase: number;
  style: 'rocky' | 'icy' | 'volcanic' | 'dust';
  showOrbitLine?: boolean;
}

export interface MoonState {
  id: string;
  parentSectorId: string;
  owner: FactionId | null;
  integrity: number; // 0..100, recovers over time after raids
  militia: number; // 0..100 (or 145 upgraded), defends against raids/captures
  unrestTimer: number; // seconds remaining after parent planet flips owner
  upgraded: boolean; // max 1 upgrade per moon
  raidedBy: FactionId | null;
  raidTimer: number; // active raid countdown
  captureProgress: number; // 0..100
  capturingFaction: FactionId | null;
}

export interface TechNodeDef {
  id: string;
  faction: FactionId;
  name: string;
  description: string;
  tier: 1 | 2 | 3 | 4;
  branch: 'hull' | 'ordnance' | 'command';
  prereqs: string[];
  creditCost: number;
  alloyCost: number;
  researchTime: number;
  unlocksUnits: string[];
  effect: {
    shieldBonus?: number;
    armorBonus?: number;
    weaponDamageBonus?: number;
    fighterSpeedBonus?: number;
    buildSpeedBonus?: number;
    sensorBonus?: number;
  };
}

export interface CampaignAlert {
  id: string;
  kind: 'moon_attacked' | 'incoming_fleet' | 'upkeep_warning' | 'info' | 'tech_done' | 'siege_started' | 'siege_relieved';
  message: string;
  sectorId?: string;
  moonId?: string;
  createdAt: number;
  ttl: number;
}

export type GameScreen = 'title' | 'galaxy' | 'battle' | 'gallery';

export type GameMode = 'skirmish' | 'campaign';

export interface WeaponDef {
  id: string;
  name: string;
  kind: WeaponKind;
  damage: number;
  range: number;
  cooldown: number;
  projectileSpeed: number;
  shieldMult: number;
  armorMult: number;
  hullMult: number;
  /** How well this weapon tracks small evasive targets (1 = perfect, 0.25 = poor vs fighters) */
  tracking: number;
  /** Area-of-effect splash radius in world pixels */
  splashRadius: number;
  /** Can point defense shoot this projectile down? */
  interceptable: boolean;
  /** Fires this many shots in a tight burst */
  burstCount: number;
  /** Burst delay in seconds */
  burstInterval: number;
  /** Optional charge-up telegraph duration in seconds (Supercannon) */
  chargeTime?: number;
  /** Can disable enemy subsystems on hit */
  subsystemDamage?: number;
  /** Slows enemy movement on hit (seconds) */
  slowDuration?: number;
  /** Preferred target classes */
  preferredTargets: ShipClass[];
  /** Visual turret size */
  turretSize: number;
  /** Color override (defaults to faction weapon tint) */
  color?: string;
}

export interface HardpointDef {
  weaponId: string;
  /** Local offset relative to ship center (x = forward, y = starboard) in unscaled hull pixels */
  x: number;
  y: number;
  /** Firing arc in degrees (360 = full turret) */
  arc: number;
  /** Visual turret mount */
  hasTurret: boolean;
}

export interface HangarWingDef {
  unitId: string;
  squadronSize: number;
  squadronCount: number;
  /** Cost per replacement craft */
  rebuildCost: number;
  /** Seconds to rebuild one craft */
  rebuildTime: number;
}

export interface UnitAbilityDef {
  id: AbilityId;
  name: string;
  description: string;
  range: number;
  cooldown: number;
  value: number;
}

export interface UnitDef {
  id: string;
  faction: FactionId;
  name: string;
  role: string;
  shipClass: ShipClass;
  cost: number;
  buildTime: number;
  fleetSupply: number;
  /** Display hull length in world pixels */
  length: number;
  /** Display hull beam/width in world pixels */
  width: number;
  /** Collision / selection radius */
  radius: number;
  maxShield: number;
  shieldRegenRate: number;
  maxArmor: number;
  maxHull: number;
  speed: number;
  turnRate: number;
  evasion: number;
  sensorRange: number;
  /** True if unit is normally invisible outside enemy sensor detection */
  cloaked: boolean;
  /** Detection distance multiplier when cloaked (smaller = harder to spot) */
  stealthFactor: number;
  isStarfighter: boolean;
  /** Whether fighter wings can build inside carriers */
  hangars: HangarWingDef[];
  hardpoints: HardpointDef[];
  abilities: UnitAbilityDef[];
  description: string;
  /** Visual silhouette key used by shipSprites.ts */
  spriteKey: string;
  /** Tier / prestige for AI evaluation */
  threatRating: number;
  /** Featured in top spotlight of Ship Gallery */
  featured?: boolean;
}

export interface StructureDef {
  id: 'defense_station' | 'orbital_shipyard' | 'sensor_array' | 'mining_station';
  name: string;
  cost: number;
  alloyCost: number;
  buildTime: number;
  description: string;
  incomeBonus: number;
  alloyBonus: number;
  fleetCapBonus: number;
  sensorBonus: number;
  productionSpeedBonus: number;
  /** Spawns this unit on the battlefield if defending */
  battleUnitId?: string;
}

export interface ResearchDef {
  id: string;
  faction: FactionId;
  name: string;
  description: string;
  cost: number;
  researchTime: number;
  effect: {
    shieldBonus?: number;
    armorBonus?: number;
    weaponDamageBonus?: number;
    fighterSpeedBonus?: number;
    buildSpeedBonus?: number;
    sensorBonus?: number;
  };
}

export interface FactionDef {
  id: FactionId;
  name: string;
  shortName: string;
  tagline: string;
  baseUnitId: string;
  baseName: string;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  engineColor: string;
  shieldColor: string;
  weaponColor: string;
  skirmishFleet: { unitId: string; count: number }[];
  campaignStartFleet: { unitId: string; count: number }[];
  research: ResearchDef[];
  productionSpeedMult: number;
}

export interface SectorDef {
  id: string;
  name: string;
  x: number; // Normalized 0..1000 map space
  y: number; // Normalized 0..600 map space
  neighbors: string[];
  income: number;
  buildSlots: number;
  richness: 'low' | 'medium' | 'high';
  description: string;
  planetHue: number;
  nebulaTint: string;
}

export interface FleetComposition {
  id: string;
  unitId: string;
  hullRatio: number;
  armorRatio: number;
  shieldRatio: number;
  subsystemEngine: number;
  subsystemWeapon: number;
}

export interface BuildQueueItem {
  id: string;
  kind: 'unit' | 'structure' | 'research' | 'fighter_refill' | 'moon_upgrade';
  targetId: string;
  label: string;
  remainingTime: number;
  totalTime: number;
  cost: number;
  alloyCost?: number;
  sectorId: string;
  moonId?: string;
}

export interface SectorState {
  id: string;
  owner: FactionId | null;
  exploredBy: Record<FactionId, boolean>;
  structures: StructureDef['id'][];
  captureProgress: number; // 0..100 toward capturingFaction
  capturingFaction: FactionId | null;
  hasBase: boolean;
  baseUnitId: string | null;
  baseHpRatio: number;
  siegeProgress?: number; // 0..100 toward siegeFaction (hostile planets only)
  siegeFaction?: FactionId | null;
  siegeDurationSec?: number; // computed duration based on defenses + base
  isBesieged?: boolean;
}

export interface StrategicFleet {
  id: string;
  faction: FactionId;
  sectorId: string;
  ships: FleetComposition[];
  originSectorId?: string | null;
  movingToSectorId: string | null;
  travelProgress: number; // 0..1
  travelDuration: number;
  patrolMoonId?: string | null;
}

export interface CampaignState {
  difficulty: Difficulty;
  playerFaction: FactionId;
  elapsedTime: number;
  credits: Record<FactionId, number>;
  alloys: Record<FactionId, number>;
  sectors: Record<string, SectorState>;
  moons: Record<string, MoonState>;
  fleets: StrategicFleet[];
  buildQueues: Record<FactionId, BuildQueueItem[]>;
  completedResearch: Record<FactionId, string[]>;
  selectedSectorId: string | null;
  selectedMoonId: string | null;
  selectedFleetId: string | null;
  pendingBattleSectorId: string | null;
  winner: FactionId | null;
  autosaveTimestamp: number;
  battlesWon: number;
  shipsLost: number;
  enemiesDestroyed: number;
  speed: number;
  alerts: CampaignAlert[];
  constructionPaused: Record<FactionId, boolean>;
  aiPersonality?: 'aggressive' | 'cautious';
  cameraState?: { pos: [number, number, number]; target: [number, number, number] } | null;
}
