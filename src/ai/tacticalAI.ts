import type { BattleSimulation } from '../engine/simulation';
import type { FormationType } from '../data/types';
import { UNITS } from '../data/units';

export type TacticalPlan = 'hold' | 'advance' | 'flank' | 'kite' | 'retreat';

export interface TacticalAIDebugInfo {
  personality: 'aggressive' | 'cautious';
  plan: TacticalPlan;
  formation: FormationType;
  reason: string;
  lineCount: number;
  escortCount: number;
  retreatingCount: number;
}

/**
 * Fair Tactical Battle AI controller.
 * Picks a commander posture (hold / advance / flank / kite / retreat), preserves
 * fleet roles (scouts forward, main line, escorts, carriers rear), pulls battered
 * ships out of the line to regenerate shields, focuses sensible targets, and
 * retreats when clearly losing — using only detected/visible player contacts.
 */
export class TacticalAI {
  private timer = 0;
  private personality: 'aggressive' | 'cautious' = 'cautious';
  private debugInfo: TacticalAIDebugInfo = {
    personality: 'cautious',
    plan: 'hold',
    formation: 'line_of_battle',
    reason: 'Awaiting contact',
    lineCount: 0,
    escortCount: 0,
    retreatingCount: 0,
  };

  public setPersonality(p: 'aggressive' | 'cautious'): void {
    this.personality = p;
  }

  public getDebugInfo(): TacticalAIDebugInfo {
    return this.debugInfo;
  }

  public update(sim: BattleSimulation, dt: number): void {
    if (sim.paused || sim.winner) return;
    this.timer -= dt;
    if (this.timer > 0) return;

    this.timer = sim.difficulty === 'hard' ? 1.2 : sim.difficulty === 'normal' ? 2.1 : 3.2;

    const enemyShips = sim.ships.filter((s) => s.faction === sim.enemyFaction && s.dyingTimer <= 0);
    // Fair fog of war: only see detected contacts or non-cloaked ships in sensor range
    const visiblePlayerShips = sim.ships.filter(
      (s) => s.faction === sim.playerFaction && s.dyingTimer <= 0 && (s.detected || !UNITS[s.unitId].cloaked)
    );
    if (enemyShips.length === 0 || visiblePlayerShips.length === 0) {
      this.debugInfo = {
        personality: this.personality,
        plan: 'hold',
        formation: sim.enemyFormation,
        reason: 'Scanning for contacts',
        lineCount: 0,
        escortCount: 0,
        retreatingCount: 0,
      };
      return;
    }

    const myPower = sim.getFleetPower(sim.enemyFaction);
    const enemyPower = Math.max(1, sim.getFleetPower(sim.playerFaction));
    const powerRatio = myPower / enemyPower;

    const hasCarriers = enemyShips.some((s) => UNITS[s.unitId].hangars.length > 0 && UNITS[s.unitId].shipClass === 'capital');
    const enemyBase = enemyShips.find((s) => UNITS[s.unitId].shipClass === 'base');
    const enemyAvgHp = enemyShips.reduce((a, s) => a + s.hull / Math.max(1, s.maxHull), 0) / enemyShips.length;
    const retreatRatio = this.personality === 'cautious' ? 0.52 : 0.36;

    // Commander chooses overarching plan
    let plan: TacticalPlan = 'advance';
    let reason = 'Advancing into weapon envelope';
    let formation: FormationType = 'line_of_battle';

    if (sim.difficulty !== 'easy' && powerRatio < retreatRatio && !enemyBase) {
      plan = 'retreat';
      formation = 'screen';
      reason = `Outmatched (${powerRatio.toFixed(2)}x power) — withdrawing`;
    } else if (hasCarriers && (enemyAvgHp < 0.72 || this.personality === 'cautious')) {
      plan = powerRatio < 0.85 ? 'kite' : 'hold';
      formation = 'screen';
      reason = plan === 'kite' ? 'Screening carriers & kiting threat' : 'Holding carrier screen line';
    } else if (sim.difficulty === 'hard' && powerRatio >= 1.05 && this.personality === 'aggressive') {
      plan = 'flank';
      formation = 'wedge';
      reason = 'Flanking with wedge formation';
    } else if (powerRatio >= 0.9 || this.personality === 'aggressive') {
      plan = 'advance';
      formation = 'line_of_battle';
      reason = 'Broadside Line of Battle engagement';
    } else {
      plan = 'kite';
      formation = 'line_of_battle';
      reason = 'Maintaining standoff range';
    }

    sim.enemyFormation = formation;

    // Sensible target focus: wounded capital/cruiser > threatening carrier/siege > closest
    const focusTarget = [...visiblePlayerShips].sort((a, b) => {
      const score = (s: typeof a) => {
        const d = UNITS[s.unitId];
        const hpFrac = s.hull / Math.max(1, s.maxHull);
        let v = d.threatRating * 1.4;
        if (d.shipClass === 'capital') v += 30;
        if (d.shipClass === 'cruiser') v += 16;
        if (d.hangars.length > 0) v += 18;
        if (hpFrac < 0.45) v += 28; // finish wounded ships
        return v;
      };
      return score(b) - score(a);
    })[0];

    const dir = sim.enemyFaction === 'thanaric' ? 1 : -1;
    const retreatAnchorX = enemyBase ? enemyBase.x : sim.enemyFaction === 'thanaric' ? 220 : 6580;
    const retreatAnchorY = enemyBase ? enemyBase.y : 2100;

    let lineCount = 0;
    let escortCount = 0;
    let retreatingCount = 0;

    for (const s of enemyShips) {
      const def = UNITS[s.unitId];
      if (def.shipClass === 'base' || def.shipClass === 'structure' || def.isStarfighter) continue;

      const hpRatio = s.hull / Math.max(1, s.maxHull);
      const shieldRatio = s.maxShield > 0 ? s.shield / s.maxShield : 1;

      // Full commander retreat order
      if (plan === 'retreat') {
        s.order = 'retreat';
        s.orderX = retreatAnchorX;
        s.orderY = retreatAnchorY;
        s.retreatTimer = Math.max(s.retreatTimer, 4.5);
        retreatingCount++;
        continue;
      }

      // Pull damaged capitals/cruisers out of the line to regenerate shields
      const pullThreshold = this.personality === 'cautious' ? 0.42 : 0.28;
      if (
        (def.shipClass === 'capital' || def.shipClass === 'cruiser') &&
        shieldRatio < 0.12 &&
        hpRatio < pullThreshold + 0.28 &&
        sim.difficulty !== 'easy'
      ) {
        s.order = 'retreat';
        s.orderX = s.x - dir * 780;
        s.orderY = s.y + (Math.sin(s.id) * 260);
        s.retreatTimer = Math.max(s.retreatTimer, 3.2);
        retreatingCount++;
        continue;
      }

      // Carriers hold back and keep squadrons operating
      if (def.hangars.length > 0 && def.shipClass === 'capital') {
        if (s.fightersRecalled) sim.launchAllWings(s);
        s.order = 'defend';
        s.orderX = enemyBase ? enemyBase.x + dir * 640 : focusTarget.x - dir * 1350;
        s.orderY = enemyBase ? enemyBase.y : s.y;
        escortCount++;
        continue;
      }

      // Escorts protect carriers / flagship
      if (s.unitId === 'vindicator' || s.unitId === 'bastion' || s.unitId === 'aegis' || def.shipClass === 'corvette') {
        const vip = enemyShips.find(
          (a) =>
            a.id !== s.id &&
            UNITS[a.unitId].shipClass === 'capital' &&
            (UNITS[a.unitId].hangars.length > 0 || a.unitId === 'imperator' || a.unitId === 'alpha')
        );
        if (vip && (formation === 'screen' || def.shipClass === 'corvette')) {
          s.order = 'escort';
          s.orderTargetId = vip.id;
          escortCount++;
          continue;
        }
      }

      // Flanking / kiting / line engagement
      lineCount++;
      if (plan === 'flank') {
        const flankOffsetY = s.id % 2 === 0 ? -520 : 520;
        s.order = 'attack';
        s.orderTargetId = focusTarget.id;
        s.orderX = focusTarget.x;
        s.orderY = Math.max(300, Math.min(3900, focusTarget.y + flankOffsetY));
      } else if (plan === 'kite') {
        s.order = 'attack';
        s.orderTargetId = focusTarget.id;
        s.orderX = focusTarget.x - dir * 980;
        s.orderY = s.y;
      } else if (s.order === 'idle' || s.order === 'retreat') {
        if (hpRatio > 0.5 || !enemyBase) {
          s.order = 'attack';
          s.orderTargetId = focusTarget.id;
          s.orderX = focusTarget.x;
          s.orderY = focusTarget.y;
        }
      }
    }

    this.debugInfo = {
      personality: this.personality,
      plan,
      formation,
      reason,
      lineCount,
      escortCount,
      retreatingCount,
    };
  }
}
