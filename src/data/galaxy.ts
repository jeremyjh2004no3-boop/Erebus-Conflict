import type { SectorDef } from './types';

export const GALAXY_SECTORS: SectorDef[] = [
  {
    id: 'thanaric_prime',
    name: 'Aurelia Citadel',
    x: 110,
    y: 300,
    neighbors: ['kestrel_belt', 'iron_gate', 'vermillion_reach'],
    income: 18,
    buildSlots: 4,
    richness: 'medium',
    description: 'Home fortress of the Thanaric Imperial Navy.',
    planetHue: 14,
    nebulaTint: 'rgba(180, 58, 42, 0.2)',
  },
  {
    id: 'kestrel_belt',
    name: 'Kestrel Belt',
    x: 250,
    y: 145,
    neighbors: ['thanaric_prime', 'iron_gate', 'helios_drift', 'cygnus_rim'],
    income: 14,
    buildSlots: 2,
    richness: 'low',
    description: 'Mineral-thin outer asteroid chain guarding the north flank.',
    planetHue: 28,
    nebulaTint: 'rgba(160, 110, 62, 0.14)',
  },
  {
    id: 'iron_gate',
    name: 'Iron Gate',
    x: 285,
    y: 310,
    neighbors: ['thanaric_prime', 'kestrel_belt', 'vermillion_reach', 'erebus_core', 'obsidian_maw'],
    income: 18,
    buildSlots: 3,
    richness: 'medium',
    description: 'Fortified chokepoint leading directly into the Erebus Core.',
    planetHue: 215,
    nebulaTint: 'rgba(92, 118, 160, 0.16)',
  },
  {
    id: 'vermillion_reach',
    name: 'Vermillion Reach',
    x: 255,
    y: 470,
    neighbors: ['thanaric_prime', 'iron_gate', 'ash_expanse', 'nadir_basin'],
    income: 15,
    buildSlots: 2,
    richness: 'low',
    description: 'Dust-choked southern corridor favored by scout frigates.',
    planetHue: 8,
    nebulaTint: 'rgba(155, 52, 48, 0.16)',
  },
  {
    id: 'helios_drift',
    name: 'Helios Drift',
    x: 440,
    y: 105,
    neighbors: ['kestrel_belt', 'erebus_core', 'solaris_wells', 'cygnus_rim', 'typhon_reach'],
    income: 24,
    buildSlots: 3,
    richness: 'high',
    description: 'Solar-irradiated nebula rich in ship-grade isotopes.',
    planetHue: 42,
    nebulaTint: 'rgba(205, 165, 68, 0.16)',
  },
  {
    id: 'erebus_core',
    name: 'Erebus Core',
    x: 485,
    y: 250,
    neighbors: ['iron_gate', 'helios_drift', 'solaris_wells', 'obsidian_maw', 'cobalt_rift'],
    income: 34,
    buildSlots: 4,
    richness: 'high',
    description: 'Wealthiest central trade hub of the entire Erebus Expanse.',
    planetHue: 196,
    nebulaTint: 'rgba(56, 152, 212, 0.2)',
  },
  {
    id: 'obsidian_maw',
    name: 'Obsidian Maw',
    x: 515,
    y: 385,
    neighbors: ['iron_gate', 'erebus_core', 'ash_expanse', 'cobalt_rift', 'drift_anchor'],
    income: 30,
    buildSlots: 4,
    richness: 'high',
    description: 'High-yield dark-matter basin between major fleet corridors.',
    planetHue: 255,
    nebulaTint: 'rgba(90, 96, 155, 0.2)',
  },
  {
    id: 'ash_expanse',
    name: 'Ash Expanse',
    x: 455,
    y: 515,
    neighbors: ['vermillion_reach', 'obsidian_maw', 'drift_anchor', 'nadir_basin', 'voss_relay'],
    income: 20,
    buildSlots: 3,
    richness: 'medium',
    description: 'Graveyard of ancient dreadnoughts rich in salvage.',
    planetHue: 20,
    nebulaTint: 'rgba(130, 88, 72, 0.15)',
  },
  {
    id: 'solaris_wells',
    name: 'Solaris Wells',
    x: 695,
    y: 135,
    neighbors: ['helios_drift', 'erebus_core', 'cobalt_rift', 'vantex_prime', 'typhon_reach'],
    income: 17,
    buildSlots: 2,
    richness: 'low',
    description: 'Outer relay approach shielding the northern Vantex lanes.',
    planetHue: 184,
    nebulaTint: 'rgba(64, 156, 198, 0.16)',
  },
  {
    id: 'cobalt_rift',
    name: 'Cobalt Rift',
    x: 725,
    y: 295,
    neighbors: ['erebus_core', 'obsidian_maw', 'solaris_wells', 'drift_anchor', 'vantex_prime'],
    income: 19,
    buildSlots: 3,
    richness: 'medium',
    description: 'Electromagnetic nexus defending Vantex orbital approaches.',
    planetHue: 205,
    nebulaTint: 'rgba(48, 134, 210, 0.18)',
  },
  {
    id: 'drift_anchor',
    name: 'Drift Anchor',
    x: 705,
    y: 460,
    neighbors: ['obsidian_maw', 'ash_expanse', 'cobalt_rift', 'vantex_prime', 'voss_relay'],
    income: 15,
    buildSlots: 2,
    richness: 'low',
    description: 'Forward docking buoys along the southern Vantex border.',
    planetHue: 192,
    nebulaTint: 'rgba(58, 130, 170, 0.14)',
  },
  {
    id: 'vantex_prime',
    name: 'Jungseol Anchor',
    x: 890,
    y: 300,
    neighbors: ['solaris_wells', 'cobalt_rift', 'drift_anchor'],
    income: 18,
    buildSlots: 4,
    richness: 'medium',
    description: 'Primary orbital shipyard and HQ of the Vantex Naval Group.',
    planetHue: 198,
    nebulaTint: 'rgba(56, 189, 248, 0.22)',
  },
  {
    id: 'cygnus_rim',
    name: 'Cygnus Rim',
    x: 345,
    y: 25,
    neighbors: ['kestrel_belt', 'helios_drift', 'typhon_reach'],
    income: 16,
    buildSlots: 2,
    richness: 'low',
    description: 'Glacial frontier world ringed by crystalline ice moons.',
    planetHue: 178,
    nebulaTint: 'rgba(72, 168, 198, 0.14)',
  },
  {
    id: 'typhon_reach',
    name: 'Typhon Reach',
    x: 615,
    y: 28,
    neighbors: ['cygnus_rim', 'helios_drift', 'solaris_wells'],
    income: 22,
    buildSlots: 3,
    richness: 'high',
    description: 'Storm-lashed ringed gas giant dominating the northern rim.',
    planetHue: 34,
    nebulaTint: 'rgba(196, 134, 68, 0.16)',
  },
  {
    id: 'nadir_basin',
    name: 'Nadir Basin',
    x: 340,
    y: 585,
    neighbors: ['vermillion_reach', 'ash_expanse', 'voss_relay'],
    income: 16,
    buildSlots: 2,
    richness: 'low',
    description: 'Ochre desert expanse flanked by scarred mining moons.',
    planetHue: 24,
    nebulaTint: 'rgba(164, 96, 56, 0.14)',
  },
  {
    id: 'voss_relay',
    name: 'Voss Relay',
    x: 615,
    y: 580,
    neighbors: ['nadir_basin', 'ash_expanse', 'drift_anchor'],
    income: 21,
    buildSlots: 3,
    richness: 'medium',
    description: 'Outer deep-space beacon orbiting a twin-ringed ice giant.',
    planetHue: 216,
    nebulaTint: 'rgba(64, 118, 198, 0.15)',
  },
  // --- Western Imperial Marches (8 worlds) ---
  {
    id: 'valerion_forge',
    name: 'Valerion Forge',
    x: 42,
    y: 235,
    neighbors: ['thanaric_prime', 'scarlet_bastion', 'cinder_spire', 'talon_drift'],
    income: 24,
    buildSlots: 3,
    richness: 'high',
    description: 'Foundry world feeding heavy hull plates into Aurelia Citadel.',
    planetHue: 18,
    nebulaTint: 'rgba(195, 76, 42, 0.16)',
  },
  {
    id: 'scarlet_bastion',
    name: 'Scarlet Bastion',
    x: 40,
    y: 370,
    neighbors: ['thanaric_prime', 'valerion_forge', 'pyre_reach', 'khor_gate'],
    income: 20,
    buildSlots: 3,
    richness: 'medium',
    description: 'Fortified iron-core redoubt anchoring the southwestern march.',
    planetHue: 4,
    nebulaTint: 'rgba(175, 48, 44, 0.16)',
  },
  {
    id: 'cinder_spire',
    name: 'Cinder Spire',
    x: 135,
    y: 120,
    neighbors: ['valerion_forge', 'kestrel_belt', 'talon_drift', 'aurel_shoals'],
    income: 19,
    buildSlots: 2,
    richness: 'medium',
    description: 'Volcanic spire-world crowned by ash-shrouded orbital docks.',
    planetHue: 22,
    nebulaTint: 'rgba(182, 86, 48, 0.14)',
  },
  {
    id: 'talon_drift',
    name: 'Talon Drift',
    x: 22,
    y: 110,
    neighbors: ['valerion_forge', 'cinder_spire', 'marrow_vault'],
    income: 16,
    buildSlots: 2,
    richness: 'low',
    description: 'Shattered asteroid arc mined by Imperial corvette pickets.',
    planetHue: 36,
    nebulaTint: 'rgba(148, 108, 62, 0.13)',
  },
  {
    id: 'pyre_reach',
    name: 'Pyre Reach',
    x: 132,
    y: 485,
    neighbors: ['scarlet_bastion', 'vermillion_reach', 'khor_gate', 'stygian_belt'],
    income: 18,
    buildSlots: 2,
    richness: 'medium',
    description: 'Heat-scarred arid world guarding the southern borderlanes.',
    planetHue: 12,
    nebulaTint: 'rgba(168, 62, 38, 0.15)',
  },
  {
    id: 'khor_gate',
    name: 'Khor Gate',
    x: 24,
    y: 500,
    neighbors: ['scarlet_bastion', 'pyre_reach', 'abyssal_shelf'],
    income: 22,
    buildSlots: 3,
    richness: 'medium',
    description: 'Ringed amber giant controlling entry into the deep abyss.',
    planetHue: 30,
    nebulaTint: 'rgba(176, 112, 54, 0.15)',
  },
  {
    id: 'aurel_shoals',
    name: 'Aurel Shoals',
    x: 225,
    y: 35,
    neighbors: ['cinder_spire', 'cygnus_rim', 'marrow_vault', 'boreal_crown'],
    income: 21,
    buildSlots: 3,
    richness: 'medium',
    description: 'Glacial reef world laced with lucrative helium-3 currents.',
    planetHue: 168,
    nebulaTint: 'rgba(68, 158, 178, 0.14)',
  },
  {
    id: 'marrow_vault',
    name: 'Marrow Vault',
    x: 78,
    y: 25,
    neighbors: ['talon_drift', 'aurel_shoals', 'boreal_crown'],
    income: 26,
    buildSlots: 3,
    richness: 'high',
    description: 'Cracked mineral core brimming with rare dreadnought alloys.',
    planetHue: 278,
    nebulaTint: 'rgba(116, 78, 154, 0.15)',
  },
  // --- Northern Polar Rim & Outer Halo (7 worlds) ---
  {
    id: 'boreal_crown',
    name: 'Boreal Crown',
    x: 335,
    y: 12,
    neighbors: ['aurel_shoals', 'marrow_vault', 'cygnus_rim', 'frost_veil'],
    income: 23,
    buildSlots: 3,
    richness: 'medium',
    description: 'Dual-ringed ice giant crowned by auroral plasma storms.',
    planetHue: 190,
    nebulaTint: 'rgba(64, 156, 212, 0.15)',
  },
  {
    id: 'frost_veil',
    name: 'Frost Veil',
    x: 495,
    y: 8,
    neighbors: ['boreal_crown', 'hyperion_gate', 'zenith_shelf'],
    income: 19,
    buildSlots: 2,
    richness: 'medium',
    description: 'Frozen halo world veiling long-range listening arrays.',
    planetHue: 204,
    nebulaTint: 'rgba(84, 148, 210, 0.15)',
  },
  {
    id: 'hyperion_gate',
    name: 'Hyperion Gate',
    x: 655,
    y: 12,
    neighbors: ['frost_veil', 'typhon_reach', 'drift_corona', 'zenith_shelf'],
    income: 25,
    buildSlots: 3,
    richness: 'high',
    description: 'Monumental polar junction linking northern trade convoys.',
    planetHue: 46,
    nebulaTint: 'rgba(202, 168, 72, 0.16)',
  },
  {
    id: 'zenith_shelf',
    name: 'Zenith Shelf',
    x: 495,
    y: 56,
    neighbors: ['cygnus_rim', 'typhon_reach', 'frost_veil', 'hyperion_gate'],
    income: 20,
    buildSlots: 3,
    richness: 'medium',
    description: 'Inner polar bastion overlooking the entire northern expanse.',
    planetHue: 186,
    nebulaTint: 'rgba(66, 158, 198, 0.14)',
  },
  {
    id: 'drift_corona',
    name: 'Drift Corona',
    x: 780,
    y: 32,
    neighbors: ['hyperion_gate', 'pale_spire', 'orion_trench', 'pelagic_yard'],
    income: 21,
    buildSlots: 3,
    richness: 'medium',
    description: 'Storm-ringed frontier giant bathed in ionized solar winds.',
    planetHue: 162,
    nebulaTint: 'rgba(62, 168, 162, 0.15)',
  },
  {
    id: 'pale_spire',
    name: 'Pale Spire',
    x: 915,
    y: 38,
    neighbors: ['drift_corona', 'orion_trench', 'stratus_array'],
    income: 17,
    buildSlots: 2,
    richness: 'low',
    description: 'Crystalline ice sentinel guarding the northeastern corner.',
    planetHue: 212,
    nebulaTint: 'rgba(92, 138, 198, 0.14)',
  },
  {
    id: 'orion_trench',
    name: 'Orion Trench',
    x: 815,
    y: 122,
    neighbors: ['solaris_wells', 'drift_corona', 'pale_spire', 'pelagic_yard'],
    income: 22,
    buildSlots: 3,
    richness: 'medium',
    description: 'Broken mineral world straddling high-speed Vantex lanes.',
    planetHue: 238,
    nebulaTint: 'rgba(84, 102, 186, 0.16)',
  },
  // --- Southern Abyss & Salvage Expanse (7 worlds) ---
  {
    id: 'abyssal_shelf',
    name: 'Abyssal Shelf',
    x: 118,
    y: 575,
    neighbors: ['khor_gate', 'stygian_belt', 'sable_mire'],
    income: 20,
    buildSlots: 2,
    richness: 'medium',
    description: 'Dark-crusted frontier planet ringed by derelict hulks.',
    planetHue: 266,
    nebulaTint: 'rgba(96, 72, 148, 0.15)',
  },
  {
    id: 'stygian_belt',
    name: 'Stygian Belt',
    x: 245,
    y: 572,
    neighbors: ['pyre_reach', 'abyssal_shelf', 'nadir_basin', 'sable_mire'],
    income: 16,
    buildSlots: 2,
    richness: 'low',
    description: 'Soot-black rubble stream rich in salvaged armor cores.',
    planetHue: 25,
    nebulaTint: 'rgba(132, 86, 62, 0.14)',
  },
  {
    id: 'sable_mire',
    name: 'Sable Mire',
    x: 375,
    y: 625,
    neighbors: ['abyssal_shelf', 'stygian_belt', 'nadir_basin', 'rust_haven'],
    income: 23,
    buildSlots: 3,
    richness: 'medium',
    description: 'Volatile gas giant simmering beneath indigo cloud bands.',
    planetHue: 288,
    nebulaTint: 'rgba(128, 72, 152, 0.15)',
  },
  {
    id: 'rust_haven',
    name: 'Rust Haven',
    x: 505,
    y: 632,
    neighbors: ['sable_mire', 'eclipse_basin', 'ember_cradle'],
    income: 27,
    buildSlots: 4,
    richness: 'high',
    description: 'Bustling independent salvage capital ripe for conquest.',
    planetHue: 16,
    nebulaTint: 'rgba(176, 84, 52, 0.16)',
  },
  {
    id: 'eclipse_basin',
    name: 'Eclipse Basin',
    x: 638,
    y: 620,
    neighbors: ['rust_haven', 'voss_relay', 'verdigris_rim', 'ember_cradle'],
    income: 22,
    buildSlots: 3,
    richness: 'medium',
    description: 'Tidal-locked world lit by twin copper-orange storm eyes.',
    planetHue: 224,
    nebulaTint: 'rgba(66, 98, 168, 0.15)',
  },
  {
    id: 'ember_cradle',
    name: 'Ember Cradle',
    x: 500,
    y: 562,
    neighbors: ['nadir_basin', 'voss_relay', 'rust_haven', 'eclipse_basin'],
    income: 21,
    buildSlots: 3,
    richness: 'medium',
    description: 'Fractured volcanic core venting molten ore filaments.',
    planetHue: 6,
    nebulaTint: 'rgba(182, 58, 42, 0.16)',
  },
  {
    id: 'verdigris_rim',
    name: 'Verdigris Rim',
    x: 785,
    y: 575,
    neighbors: ['eclipse_basin', 'quartz_chain', 'halcyon_dock'],
    income: 19,
    buildSlots: 2,
    richness: 'medium',
    description: 'Oxidized emerald desert world flanking the southern shipyards.',
    planetHue: 148,
    nebulaTint: 'rgba(58, 152, 118, 0.14)',
  },
  // --- Eastern Vantex Industrial Reach (8 worlds) ---
  {
    id: 'pelagic_yard',
    name: 'Pelagic Yard',
    x: 930,
    y: 198,
    neighbors: ['orion_trench', 'drift_corona', 'vantex_prime', 'stratus_array', 'cerulean_arch'],
    income: 25,
    buildSlots: 3,
    richness: 'high',
    description: 'Oceanic shipyard world assembling Vantex escort wings.',
    planetHue: 194,
    nebulaTint: 'rgba(48, 158, 218, 0.17)',
  },
  {
    id: 'stratus_array',
    name: 'Stratus Array',
    x: 985,
    y: 132,
    neighbors: ['pale_spire', 'pelagic_yard', 'cerulean_arch'],
    income: 18,
    buildSlots: 2,
    richness: 'low',
    description: 'High-orbit sensor ring scanning eastern deep-space approaches.',
    planetHue: 176,
    nebulaTint: 'rgba(64, 168, 186, 0.14)',
  },
  {
    id: 'cerulean_arch',
    name: 'Cerulean Arch',
    x: 960,
    y: 278,
    neighbors: ['vantex_prime', 'pelagic_yard', 'stratus_array', 'kestrel_well', 'kepler_ridge'],
    income: 23,
    buildSlots: 3,
    richness: 'medium',
    description: 'Ringed sapphire hub sustaining eastern carrier task forces.',
    planetHue: 208,
    nebulaTint: 'rgba(56, 146, 224, 0.16)',
  },
  {
    id: 'kestrel_well',
    name: 'Kestrel Well',
    x: 958,
    y: 382,
    neighbors: ['vantex_prime', 'cerulean_arch', 'trench_relay', 'halcyon_dock', 'kepler_ridge'],
    income: 21,
    buildSlots: 3,
    richness: 'medium',
    description: 'Gravity-well fuel depot feeding Vantex dreadnought reserves.',
    planetHue: 188,
    nebulaTint: 'rgba(54, 148, 184, 0.15)',
  },
  {
    id: 'trench_relay',
    name: 'Trench Relay',
    x: 988,
    y: 478,
    neighbors: ['kestrel_well', 'kepler_ridge', 'quartz_chain'],
    income: 17,
    buildSlots: 2,
    richness: 'low',
    description: 'Outer relay outpost bracing against southern raiders.',
    planetHue: 218,
    nebulaTint: 'rgba(68, 118, 188, 0.14)',
  },
  {
    id: 'halcyon_dock',
    name: 'Halcyon Dock',
    x: 818,
    y: 470,
    neighbors: ['drift_anchor', 'kestrel_well', 'verdigris_rim', 'quartz_chain'],
    income: 24,
    buildSlots: 3,
    richness: 'high',
    description: 'Protected industrial basin refitting battle-scarred cruisers.',
    planetHue: 196,
    nebulaTint: 'rgba(56, 162, 208, 0.16)',
  },
  {
    id: 'quartz_chain',
    name: 'Quartz Chain',
    x: 912,
    y: 558,
    neighbors: ['verdigris_rim', 'trench_relay', 'halcyon_dock', 'kepler_ridge'],
    income: 19,
    buildSlots: 2,
    richness: 'medium',
    description: 'Shining silica asteroid arc guarding the southeastern flank.',
    planetHue: 164,
    nebulaTint: 'rgba(72, 168, 164, 0.14)',
  },
  {
    id: 'kepler_ridge',
    name: 'Kepler Ridge',
    x: 1002,
    y: 342,
    neighbors: ['trench_relay', 'quartz_chain', 'cerulean_arch', 'kestrel_well'],
    income: 26,
    buildSlots: 3,
    richness: 'high',
    description: 'Remote fortress-ridge rich in crystalline weapon alloys.',
    planetHue: 230,
    nebulaTint: 'rgba(78, 114, 212, 0.16)',
  },
];

// Guarantee strictly symmetric bidirectional hyperlane adjacency across all 46 worlds
export const SECTOR_BY_ID: Record<string, SectorDef> = Object.fromEntries(
  GALAXY_SECTORS.map((s) => [s.id, s])
);
for (const s of GALAXY_SECTORS) {
  for (const nb of s.neighbors) {
    const target = SECTOR_BY_ID[nb];
    if (target && !target.neighbors.includes(s.id)) {
      target.neighbors.push(s.id);
    }
  }
}

export interface SystemCoords3D {
  x: number;
  y: number;
  z: number;
}

/**
 * Vast central-star orbital coordinates (>= 4x farther apart than the legacy map).
 * The single central star sits at (0, 0, 0). Exact same `neighbors` hyperlanes are preserved.
 */
export const SUN_SAFE_RADIUS = 56;

export const SECTOR_SYSTEM_POSITIONS: Record<string, SystemCoords3D> = {
  thanaric_prime: { x: -284, y: 10, z: 8 },
  kestrel_belt: { x: -168, y: 24, z: -112 },
  iron_gate: { x: -152, y: 6, z: 14 },
  vermillion_reach: { x: -148, y: -24, z: 136 },
  helios_drift: { x: -78, y: 16, z: -102 },
  erebus_core: { x: -38, y: 10, z: -58 },
  obsidian_maw: { x: 40, y: -14, z: 64 },
  ash_expanse: { x: -34, y: -18, z: 132 },
  solaris_wells: { x: 148, y: 18, z: -108 },
  cobalt_rift: { x: 162, y: -6, z: 12 },
  drift_anchor: { x: 152, y: -22, z: 128 },
  vantex_prime: { x: 288, y: 12, z: -6 },
  cygnus_rim: { x: -106, y: 34, z: -242 },
  typhon_reach: { x: 112, y: 28, z: -236 },
  nadir_basin: { x: -114, y: -32, z: 244 },
  voss_relay: { x: 118, y: -28, z: 238 },
  // Western Imperial Marches
  valerion_forge: { x: -412, y: 18, z: -62 },
  scarlet_bastion: { x: -422, y: -6, z: 68 },
  cinder_spire: { x: -312, y: 26, z: -168 },
  talon_drift: { x: -468, y: 24, z: -182 },
  pyre_reach: { x: -314, y: -18, z: 182 },
  khor_gate: { x: -472, y: -16, z: 194 },
  aurel_shoals: { x: -224, y: 34, z: -278 },
  marrow_vault: { x: -388, y: 38, z: -304 },
  // Northern Polar Rim & Outer Halo
  boreal_crown: { x: -134, y: 42, z: -372 },
  frost_veil: { x: -8, y: 46, z: -396 },
  hyperion_gate: { x: 126, y: 40, z: -376 },
  zenith_shelf: { x: 2, y: 26, z: -294 },
  drift_corona: { x: 264, y: 36, z: -312 },
  pale_spire: { x: 408, y: 34, z: -288 },
  orion_trench: { x: 288, y: 22, z: -186 },
  // Southern Abyss & Salvage Expanse
  abyssal_shelf: { x: -336, y: -38, z: 318 },
  stygian_belt: { x: -218, y: -34, z: 326 },
  sable_mire: { x: -102, y: -44, z: 386 },
  rust_haven: { x: 14, y: -46, z: 402 },
  eclipse_basin: { x: 128, y: -40, z: 382 },
  ember_cradle: { x: 4, y: -24, z: 294 },
  verdigris_rim: { x: 268, y: -36, z: 318 },
  // Eastern Vantex Industrial Reach
  pelagic_yard: { x: 384, y: 18, z: -112 },
  stratus_array: { x: 486, y: 22, z: -186 },
  cerulean_arch: { x: 438, y: 8, z: -28 },
  kestrel_well: { x: 432, y: -8, z: 88 },
  trench_relay: { x: 492, y: -18, z: 198 },
  halcyon_dock: { x: 296, y: -24, z: 188 },
  quartz_chain: { x: 408, y: -32, z: 286 },
  kepler_ridge: { x: 516, y: -22, z: 62 },
};

export function getSectorSystemPos(sectorId: string): SystemCoords3D {
  const pos = SECTOR_SYSTEM_POSITIONS[sectorId];
  if (pos) return pos;
  const s = SECTOR_BY_ID[sectorId];
  if (!s) return { x: 0, y: 0, z: 0 };
  return { x: (s.x - 500) * 0.55, y: 0, z: (s.y - 300) * 0.55 };
}

export function getSectorDistance(fromId: string, toId: string): number {
  const a = getSectorSystemPos(fromId);
  const b = getSectorSystemPos(toId);
  return Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
}

/**
 * Returns symmetric 3D control points for a hyperlane curve between two sectors.
 * Any course that would pass within `SUN_SAFE_RADIUS` of the central star at (0,0,0)
 * is smoothly bowed outward around the sun in the orbital plane.
 */
export function getSunSafeLanePoints(
  fromId: string,
  toId: string,
  archY = 6.5,
  safeRadius = SUN_SAFE_RADIUS
): SystemCoords3D[] {
  const reversed = fromId > toId;
  const idA = reversed ? toId : fromId;
  const idB = reversed ? fromId : toId;
  const a = getSectorSystemPos(idA);
  const b = getSectorSystemPos(idB);

  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dz = b.z - a.z;
  const lenSq = dx * dx + dy * dy + dz * dz;

  // Closest point on straight segment to origin (0,0,0)
  const tClosest = lenSq > 1e-6 ? Math.max(0, Math.min(1, -(a.x * dx + a.y * dy + a.z * dz) / lenSq)) : 0.5;
  const cx = a.x + dx * tClosest;
  const cy = a.y + dy * tClosest;
  const cz = a.z + dz * tClosest;
  const closestDist = Math.hypot(cx, cy, cz);

  const clearance = safeRadius + 10;
  let pts: SystemCoords3D[];

  if (closestDist >= clearance) {
    pts = [
      { ...a },
      {
        x: (a.x + b.x) * 0.5,
        y: (a.y + b.y) * 0.5 + archY,
        z: (a.z + b.z) * 0.5,
      },
      { ...b },
    ];
  } else {
    // Pick outward horizontal perpendicular around the sun (XZ plane)
    const xzLen = Math.hypot(dx, dz);
    let px = xzLen > 1e-4 ? -dz / xzLen : 0;
    let pz = xzLen > 1e-4 ? dx / xzLen : 1;

    // Bend toward whichever side the closest point (or midpoint) already favors
    const refX = Math.hypot(cx, cz) > 1 ? cx : (a.x + b.x) * 0.5;
    const refZ = Math.hypot(cx, cz) > 1 ? cz : (a.z + b.z) * 0.5;
    const sideDot = refX * px + refZ * pz;
    if (sideDot < -1e-3) {
      px = -px;
      pz = -pz;
    } else if (Math.abs(sideDot) <= 1e-3) {
      // Deterministic tie-break based on canonical id pair
      const hash = idA.charCodeAt(0) + idB.charCodeAt(0);
      if (hash % 2 === 1) {
        px = -px;
        pz = -pz;
      }
    }

    const pushMag = Math.max(clearance - closestDist + 8, 22);
    const makePt = (t: number, weight: number, yBoost: number): SystemCoords3D => {
      let x = a.x + dx * t + px * pushMag * weight;
      let y = a.y + dy * t + yBoost;
      let z = a.z + dz * t + pz * pushMag * weight;
      // Guarantee radial distance from the central sun
      const d = Math.hypot(x, y, z);
      const minR = safeRadius + 8;
      if (d < minR) {
        const horiz = Math.hypot(x, z);
        if (horiz > 1e-4) {
          const targetHoriz = Math.sqrt(Math.max(0, minR * minR - y * y));
          const scale = Math.max(targetHoriz / horiz, minR / Math.max(d, 1e-4));
          x *= scale;
          z *= scale;
        } else {
          x = px * minR;
          z = pz * minR;
        }
      }
      return { x, y, z };
    };

    pts = [
      { ...a },
      makePt(0.25, 0.72, archY * 0.65),
      makePt(0.5, 1.0, archY),
      makePt(0.75, 0.72, archY * 0.65),
      { ...b },
    ];
  }

  return reversed ? pts.reverse() : pts;
}

