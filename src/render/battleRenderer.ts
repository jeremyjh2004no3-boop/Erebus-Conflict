import type { BattleSimulation, ShipEntity } from '../engine/simulation';
import { WORLD_H, WORLD_W } from '../engine/simulation';
import { FACTIONS } from '../data/factions';
import { UNITS } from '../data/units';
import { WEAPONS } from '../data/weapons';
import { getShipSprite } from './shipSprites';

export interface CameraState {
  x: number;
  y: number;
  zoom: number;
}

interface Star {
  x: number;
  y: number;
  size: number;
  alpha: number;
  parallax: number;
  tint: string;
}

export class BattleRenderer {
  private stars: Star[] = [];
  private nebulaCanvas: HTMLCanvasElement | null = null;
  private nebulaHueKey = '';

  constructor() {
    // Deterministic layered parallax starfield
    let seed = 4219;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    const tints = ['#dbeafe', '#e2e8f0', '#fef3c7', '#cbd5e1', '#bae6fd'];
    for (let i = 0; i < 320; i++) {
      const layer = i % 3;
      this.stars.push({
        x: rand() * WORLD_W,
        y: rand() * WORLD_H,
        size: layer === 0 ? 0.9 : layer === 1 ? 1.35 : 1.9,
        alpha: layer === 0 ? 0.35 + rand() * 0.25 : layer === 1 ? 0.45 + rand() * 0.3 : 0.6 + rand() * 0.35,
        parallax: layer === 0 ? 0.14 : layer === 1 ? 0.28 : 0.46,
        tint: tints[Math.floor(rand() * tints.length)],
      });
    }
  }

  private ensureNebulaBackdrop(hue: number, tint: string): HTMLCanvasElement {
    const key = `${hue}_${tint}`;
    if (this.nebulaCanvas && this.nebulaHueKey === key) return this.nebulaCanvas;
    this.nebulaHueKey = key;

    const c = document.createElement('canvas');
    c.width = 1024;
    c.height = 640;
    const ctx = c.getContext('2d');
    if (ctx) {
      // Deep dim vacuum gradient
      const bg = ctx.createRadialGradient(512, 320, 40, 512, 320, 700);
      bg.addColorStop(0, '#0c1320');
      bg.addColorStop(0.6, '#070b13');
      bg.addColorStop(1, '#04060b');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, c.width, c.height);

      // Subtle atmospheric nebula clouds
      const drawCloud = (cx: number, cy: number, rx: number, col: string) => {
        const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, rx);
        g.addColorStop(0, col);
        g.addColorStop(0.55, col.replace(/[\d.]+\)$/, '0.05)'));
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(cx, cy, rx, 0, Math.PI * 2);
        ctx.fill();
      };
      drawCloud(250, 210, 320, tint);
      drawCloud(780, 420, 360, 'rgba(42, 72, 128, 0.14)');
      drawCloud(540, 140, 240, 'rgba(130, 62, 58, 0.08)');

      // Distant ringed planet with terminator limb (kept dim so ships pop)
      const px = 790;
      const py = 185;
      const pr = 98;
      // Back ring
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(-0.28);
      ctx.strokeStyle = `hsla(${hue}, 38%, 62%, 0.16)`;
      ctx.lineWidth = 14;
      ctx.beginPath();
      ctx.ellipse(0, 0, pr * 2.15, pr * 0.42, 0, Math.PI, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      // Planet sphere
      const pg = ctx.createRadialGradient(px - pr * 0.42, py - pr * 0.35, pr * 0.08, px, py, pr);
      pg.addColorStop(0, `hsla(${hue}, 42%, 44%, 0.42)`);
      pg.addColorStop(0.52, `hsla(${hue}, 36%, 18%, 0.5)`);
      pg.addColorStop(1, 'rgba(4, 7, 12, 0.92)');
      ctx.fillStyle = pg;
      ctx.beginPath();
      ctx.arc(px, py, pr, 0, Math.PI * 2);
      ctx.fill();
      // Subtle atmospheric crescent rim
      ctx.strokeStyle = `hsla(${hue}, 68%, 72%, 0.24)`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(px, py, pr, Math.PI * 0.9, Math.PI * 1.62);
      ctx.stroke();

      // Front ring
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(-0.28);
      ctx.strokeStyle = `hsla(${hue}, 42%, 68%, 0.22)`;
      ctx.lineWidth = 12;
      ctx.beginPath();
      ctx.ellipse(0, 0, pr * 2.15, pr * 0.42, 0, 0, Math.PI);
      ctx.stroke();
      ctx.restore();
    }

    this.nebulaCanvas = c;
    return c;
  }

  public render(
    ctx: CanvasRenderingContext2D,
    viewW: number,
    viewH: number,
    sim: BattleSimulation,
    cam: CameraState,
    dragRect: { x1: number; y1: number; x2: number; y2: number } | null
  ): void {
    const backdrop = this.ensureNebulaBackdrop(sim.planetHue, sim.nebulaTint);
    ctx.drawImage(backdrop, 0, 0, viewW, viewH);

    // Parallax starfield
    ctx.save();
    for (const st of this.stars) {
      const sx = ((st.x - cam.x * st.parallax) % viewW + viewW) % viewW;
      const sy = ((st.y - cam.y * st.parallax) % viewH + viewH) % viewH;
      ctx.globalAlpha = st.alpha;
      ctx.fillStyle = st.tint;
      ctx.fillRect(sx, sy, st.size, st.size);
    }
    ctx.restore();

    // Camera transform + decaying trauma shake
    const shake = sim.shakeTrauma * sim.shakeTrauma * 14;
    const shakeX = shake > 0.1 ? (Math.random() - 0.5) * shake : 0;
    const shakeY = shake > 0.1 ? (Math.random() - 0.5) * shake : 0;

    ctx.save();
    ctx.translate(viewW / 2 + shakeX, viewH / 2 + shakeY);
    ctx.scale(cam.zoom, cam.zoom);
    ctx.translate(-cam.x, -cam.y);

    // Subtle tactical arena border & grid lines
    ctx.strokeStyle = 'rgba(130, 165, 204, 0.08)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(0, 0, WORLD_W, WORLD_H);
    ctx.beginPath();
    for (let gx = 400; gx < WORLD_W; gx += 400) {
      ctx.moveTo(gx, 0);
      ctx.lineTo(gx, WORLD_H);
    }
    for (let gy = 400; gy < WORLD_H; gy += 400) {
      ctx.moveTo(0, gy);
      ctx.lineTo(WORLD_W, gy);
    }
    ctx.strokeStyle = 'rgba(130, 165, 204, 0.035)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Order movement lines for selected ships
    ctx.save();
    ctx.lineWidth = 1.2 / Math.max(0.5, cam.zoom);
    ctx.setLineDash([7, 6]);
    for (const s of sim.ships) {
      if (!s.selected || s.dyingTimer > 0 || s.order === 'idle') continue;
      let tx = s.orderX;
      let ty = s.orderY;
      if ((s.order === 'attack' || s.order === 'escort') && s.orderTargetId !== null) {
        const tgt = sim.getShip(s.orderTargetId);
        if (tgt) {
          tx = tgt.x;
          ty = tgt.y;
        }
      }
      ctx.strokeStyle =
        s.order === 'attack' ? 'rgba(239, 68, 68, 0.5)' :
        s.order === 'escort' ? 'rgba(56, 189, 248, 0.5)' :
        s.order === 'retreat' ? 'rgba(167, 139, 250, 0.5)' :
        'rgba(74, 222, 128, 0.45)';
      ctx.beginPath();
      ctx.moveTo(s.x, s.y);
      ctx.lineTo(tx, ty);
      ctx.stroke();
    }
    ctx.restore();

    // Order confirmation rings
    for (const o of sim.orderPings) {
      const t = 1 - o.life / o.maxLife;
      ctx.save();
      ctx.strokeStyle = o.color;
      ctx.globalAlpha = 1 - t;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(o.x, o.y, 10 + t * 34, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Active command / hangar coordination auras (subtle floor rings)
    for (const s of sim.ships) {
      if (s.dyingTimer > 0) continue;
      if (s.unitId === 'aurelius') {
        ctx.save();
        ctx.strokeStyle = 'rgba(228, 180, 79, 0.14)';
        ctx.setLineDash([12, 10]);
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(s.x, s.y, 430, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      } else if (s.unitId === 'alpha') {
        ctx.save();
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.13)';
        ctx.setLineDash([12, 10]);
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(s.x, s.y, 520, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }

    // Debris chunks
    for (const d of sim.debris) {
      ctx.save();
      ctx.translate(d.x, d.y);
      ctx.rotate(d.angle);
      ctx.globalAlpha = Math.min(1, d.life / 2);
      ctx.fillStyle = d.color;
      ctx.beginPath();
      ctx.moveTo(-d.size, -d.size * 0.4);
      ctx.lineTo(d.size * 0.8, -d.size * 0.2);
      ctx.lineTo(d.size * 0.4, d.size * 0.6);
      ctx.lineTo(-d.size * 0.7, d.size * 0.5);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = d.accent;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();
    }

    // Engine trails (drawn beneath ships)
    for (const s of sim.ships) {
      if (s.trail.length < 2) continue;
      if (s.faction === sim.enemyFaction && !s.detected && !sim.revealAll) continue;
      const def = UNITS[s.unitId];
      const f = FACTIONS[s.faction];
      ctx.save();
      ctx.lineCap = 'round';
      for (let i = 1; i < s.trail.length; i++) {
        const a = i / s.trail.length;
        ctx.strokeStyle = f.engineColor;
        ctx.globalAlpha = a * (def.isStarfighter ? 0.5 : 0.34) * (s.cloaked ? 0.35 : 1);
        ctx.lineWidth = (def.isStarfighter ? 2.2 : Math.max(3, def.width * 0.14)) * a;
        ctx.beginPath();
        ctx.moveTo(s.trail[i - 1].x, s.trail[i - 1].y);
        ctx.lineTo(s.trail[i].x, s.trail[i].y);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Two-pass ship draw: capitals/structures first, agile starfighters on top (zero allocation)
    for (let pass = 0; pass < 2; pass++) {
      const wantFighter = pass === 1;
      for (const s of sim.ships) {
        if (UNITS[s.unitId].isStarfighter !== wantFighter) continue;
        if (s.faction === sim.enemyFaction && !s.detected && !sim.revealAll) continue;
        this.drawShip(ctx, s, sim, cam.zoom);
      }
    }

    // Support craft (repair drones, boarding pods, relief shuttles)
    for (const c of sim.supportCraft) {
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.rotate(c.angle);
      ctx.fillStyle = c.kind === 'repair_drone' ? '#5eead4' : c.kind === 'boarding_pod' ? '#fb923c' : '#34d399';
      ctx.beginPath();
      ctx.moveTo(5.5, 0);
      ctx.lineTo(-4, -3.2);
      ctx.lineTo(-2.5, 0);
      ctx.lineTo(-4, 3.2);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Projectiles & missile contrails
    for (const p of sim.projectiles) {
      const w = WEAPONS[p.weaponId];
      if (p.trail.length > 1) {
        ctx.save();
        ctx.strokeStyle = p.color;
        ctx.globalAlpha = w.interceptable ? 0.45 : 0.65;
        ctx.lineWidth = w.kind === 'railgun' ? 2.1 : w.kind === 'torpedo' || w.kind === 'gravityBomb' ? 2.8 : 1.7;
        ctx.beginPath();
        ctx.moveTo(p.trail[0].x, p.trail[0].y);
        for (let i = 1; i < p.trail.length; i++) ctx.lineTo(p.trail[i].x, p.trail[i].y);
        ctx.stroke();
        ctx.restore();
      }
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.angle);
      if (w.kind === 'railgun') {
        ctx.fillStyle = '#fffbe6';
        ctx.fillRect(-10, -1.2, 20, 2.4);
      } else if (w.kind === 'torpedo' || w.kind === 'gravityBomb') {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(0, 0, w.kind === 'gravityBomb' ? 4.8 : 3.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(0, 0, 1.8, 0, Math.PI * 2);
        ctx.fill();
      } else if (w.kind === 'missile') {
        ctx.fillStyle = '#e2e8f0';
        ctx.fillRect(-4, -1.2, 8, 2.4);
        ctx.fillStyle = p.color;
        ctx.fillRect(-6, -1, 3, 2);
      } else {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.ellipse(0, 0, 6.2, 2.1, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.ellipse(1, 0, 3.2, 1.0, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // Beams (Ion Lance, Supercannon, Shield Projection, Repair)
    for (const b of sim.beams) {
      const alpha = b.life / b.maxLife;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = b.color;
      ctx.lineCap = 'round';
      ctx.lineWidth = b.kind === 'supercannon' ? b.width * (0.7 + alpha * 0.6) : b.width;
      if (b.kind === 'shield_tether' || b.kind === 'repair_beam') {
        ctx.setLineDash([6, 5]);
      }
      ctx.beginPath();
      ctx.moveTo(b.x1, b.y1);
      ctx.lineTo(b.x2, b.y2);
      ctx.stroke();

      // Hot inner core for heavy beams
      if (b.kind === 'supercannon' || b.kind === 'ion_lance') {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = b.width * 0.36;
        ctx.beginPath();
        ctx.moveTo(b.x1, b.y1);
        ctx.lineTo(b.x2, b.y2);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Shield ripples at impact coordinates
    for (const rp of sim.ripples) {
      const s = sim.getShip(rp.shipId);
      if (!s) continue;
      const def = UNITS[s.unitId];
      const alpha = rp.life / rp.maxLife;
      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.rotate(s.angle);
      const rx = def.length * 0.58;
      const ry = def.width * 0.62;
      ctx.strokeStyle = rp.color;
      ctx.globalAlpha = alpha * 0.25;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();

      // Local bright impact arc
      const localAngle = rp.angle - s.angle;
      ctx.globalAlpha = alpha * 0.95;
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, localAngle - 0.58, localAngle + 0.58);
      ctx.stroke();
      ctx.restore();
    }

    // Shockwave rings
    for (const r of sim.rings) {
      const alpha = r.life / r.maxLife;
      ctx.save();
      ctx.strokeStyle = r.color;
      ctx.globalAlpha = alpha * 0.85;
      ctx.lineWidth = r.width * alpha + 0.6;
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Pooled particles (use fillRect for small sparks for high unit-count speed)
    for (const p of sim.particles) {
      if (!p.active) continue;
      const a = (p.life / p.maxLife) * p.alpha;
      const sz = p.size * (0.45 + 0.55 * (p.life / p.maxLife));
      ctx.globalAlpha = a;
      ctx.fillStyle = p.color;
      if (sz < 2.6) {
        ctx.fillRect(p.x - sz, p.y - sz, sz * 2, sz * 2);
      } else {
        ctx.beginPath();
        ctx.arc(p.x, p.y, sz, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;

    ctx.restore();

    // Screen-space selection drag box
    if (dragRect) {
      const x = Math.min(dragRect.x1, dragRect.x2);
      const y = Math.min(dragRect.y1, dragRect.y2);
      const w = Math.abs(dragRect.x2 - dragRect.x1);
      const h = Math.abs(dragRect.y2 - dragRect.y1);
      ctx.save();
      ctx.fillStyle = 'rgba(56, 189, 248, 0.12)';
      ctx.strokeStyle = 'rgba(125, 211, 252, 0.85)';
      ctx.lineWidth = 1.25;
      ctx.fillRect(x, y, w, h);
      ctx.strokeRect(x, y, w, h);
      ctx.restore();
    }
  }

  private drawShip(ctx: CanvasRenderingContext2D, s: ShipEntity, sim: BattleSimulation, zoom: number): void {
    const def = UNITS[s.unitId];
    const sprite = getShipSprite(def);
    const f = FACTIONS[s.faction];

    // Selection ring
    if (s.selected) {
      ctx.save();
      ctx.strokeStyle = s.faction === 'thanaric' ? '#f5c45e' : '#38bdf8';
      ctx.lineWidth = 1.6 / Math.max(0.55, zoom);
      ctx.beginPath();
      ctx.arc(s.x, s.y, def.radius + 7, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    ctx.save();
    ctx.translate(s.x, s.y);

    // Fast 2.5D cast shadow beneath non-fighter hulls
    if (!def.isStarfighter) {
      ctx.save();
      ctx.translate(6, 9);
      ctx.rotate(s.angle);
      ctx.fillStyle = s.cloaked ? 'rgba(0,0,0,0.12)' : 'rgba(0,0,0,0.34)';
      ctx.beginPath();
      ctx.ellipse(0, 0, def.length * 0.48, def.width * 0.42, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    ctx.rotate(s.angle);
    if (s.cloaked) {
      ctx.globalAlpha = s.faction === sim.playerFaction ? 0.5 : 0.38;
    }
    if (s.dyingTimer > 0) {
      ctx.globalAlpha = Math.max(0.15, s.dyingTimer / s.dyingDuration);
    }

    ctx.drawImage(sprite.canvas, -sprite.logicalW / 2, -sprite.logicalH / 2, sprite.logicalW, sprite.logicalH);

    // Brief white hit flash overlay
    if (s.hitFlashTimer > 0) {
      ctx.save();
      ctx.globalAlpha = 0.42;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.ellipse(0, 0, def.length * 0.45, def.width * 0.42, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Active turrets tracking targets
    for (const t of s.turrets) {
      const w = WEAPONS[t.weaponId];
      if (!w) continue;

      // Imperator Supercannon telegraph & charging plasma ring
      if (t.chargeTimer > 0 && w.chargeTime) {
        const progress = 1 - t.chargeTimer / w.chargeTime;
        const ct = sim.getShip(t.chargeTargetId);
        ctx.save();
        ctx.translate(t.x, t.y);
        // Telegraph targeting laser
        if (ct) {
          const dist = Math.hypot(ct.x - s.x, ct.y - s.y);
          const relA = Math.atan2(ct.y - s.y, ct.x - s.x) - s.angle;
          ctx.save();
          ctx.rotate(relA);
          ctx.strokeStyle = `rgba(255, 190, 66, ${0.25 + progress * 0.6})`;
          ctx.setLineDash([8, 6]);
          ctx.lineWidth = 1.5 + progress * 2;
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(dist, 0);
          ctx.stroke();
          ctx.restore();
        }
        // Growing charge sphere
        const r = 4 + progress * 14;
        const g = ctx.createRadialGradient(0, 0, 1, 0, 0, r * 1.4);
        g.addColorStop(0, '#ffffff');
        g.addColorStop(0.45, '#ffca4b');
        g.addColorStop(1, 'rgba(255,120,20,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(0, 0, r * 1.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      if (!t.hasTurret) continue;
      ctx.save();
      ctx.translate(t.x, t.y);
      ctx.rotate(t.angle - s.angle);
      const sz = w.turretSize;
      // Turret housing
      ctx.fillStyle = s.faction === 'thanaric' ? '#4a505c' : '#cbd5e1';
      ctx.beginPath();
      ctx.arc(0, 0, sz * 0.72, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.6)';
      ctx.lineWidth = 0.7;
      ctx.stroke();
      // Twin barrels with recoil
      const rx = -t.recoil * 0.6;
      ctx.fillStyle = s.faction === 'thanaric' ? '#d9aa4a' : '#38bdf8';
      if (sz >= 5) {
        ctx.fillRect(rx, -sz * 0.34, sz * 1.45, sz * 0.24);
        ctx.fillRect(rx, sz * 0.1, sz * 1.45, sz * 0.24);
      } else {
        ctx.fillRect(rx, -sz * 0.16, sz * 1.4, sz * 0.32);
      }
      ctx.restore();
    }

    ctx.restore();

    // Target Mark crosshair (Ghost / Hornet)
    if (s.markedTimer > 0) {
      ctx.save();
      ctx.strokeStyle = '#f87171';
      ctx.lineWidth = 1.6;
      const r = def.radius + 9;
      ctx.beginPath();
      ctx.arc(s.x, s.y, r, 0, Math.PI * 2);
      ctx.moveTo(s.x - r - 4, s.y);
      ctx.lineTo(s.x - r + 4, s.y);
      ctx.moveTo(s.x + r - 4, s.y);
      ctx.lineTo(s.x + r + 4, s.y);
      ctx.moveTo(s.x, s.y - r - 4);
      ctx.lineTo(s.x, s.y - r + 4);
      ctx.moveTo(s.x, s.y + r - 4);
      ctx.lineTo(s.x, s.y + r + 4);
      ctx.stroke();
      ctx.restore();
    }

    // Boarded warning ring
    if (s.boardedTimer > 0) {
      ctx.save();
      ctx.strokeStyle = '#fb923c';
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(s.x, s.y, def.radius + 5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Compact Shield / Armor / Hull status bars (visible when selected, damaged, or zoomed on capital)
    const damaged = s.hull < s.maxHull * 0.99 || s.armor < s.maxArmor * 0.99 || (s.maxShield > 0 && s.shield < s.maxShield * 0.99);
    if (!def.isStarfighter && (s.selected || damaged || zoom > 1.05)) {
      const bw = Math.max(28, Math.min(72, def.radius * 1.45));
      const bx = s.x - bw / 2;
      const by = s.y - def.radius - 18;
      ctx.save();
      ctx.fillStyle = 'rgba(5, 8, 14, 0.78)';
      ctx.fillRect(bx - 1, by - 1, bw + 2, s.maxShield > 0 ? 11 : 8);

      let yy = by;
      if (s.maxShield > 0) {
        ctx.fillStyle = f.shieldColor;
        ctx.fillRect(bx, yy, bw * Math.max(0, s.shield / s.maxShield), 2.5);
        yy += 3.2;
      }
      ctx.fillStyle = '#eab308';
      ctx.fillRect(bx, yy, bw * Math.max(0, s.armor / Math.max(1, s.maxArmor)), 2.5);
      yy += 3.2;
      const hr = Math.max(0, s.hull / Math.max(1, s.maxHull));
      ctx.fillStyle = hr > 0.5 ? '#22c55e' : hr > 0.25 ? '#f59e0b' : '#ef4444';
      ctx.fillRect(bx, yy, bw * hr, 2.5);
      ctx.restore();
    }
  }

  public renderMinimap(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    sim: BattleSimulation,
    cam: CameraState,
    viewW: number,
    viewH: number
  ): void {
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(5, 9, 16, 0.92)';
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = 'rgba(148, 178, 212, 0.12)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(w / 2, 0);
    ctx.lineTo(w / 2, h);
    ctx.moveTo(0, h / 2);
    ctx.lineTo(w, h / 2);
    ctx.stroke();

    const sx = w / WORLD_W;
    const sy = h / WORLD_H;

    for (const s of sim.ships) {
      if (s.dyingTimer > 0) continue;
      if (s.faction === sim.enemyFaction && !s.detected && !sim.revealAll) continue;
      const def = UNITS[s.unitId];
      ctx.fillStyle = s.selected ? '#fde047' : s.faction === 'thanaric' ? '#ef4444' : '#38bdf8';
      const r = def.shipClass === 'base' ? 4.5 : def.shipClass === 'capital' ? 3 : def.isStarfighter ? 1.1 : 2;
      ctx.fillRect(s.x * sx - r / 2, s.y * sy - r / 2, r, r);
    }

    // Current viewport rectangle
    const vw = (viewW / cam.zoom) * sx;
    const vh = (viewH / cam.zoom) * sy;
    const vx = cam.x * sx - vw / 2;
    const vy = cam.y * sy - vh / 2;
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.72)';
    ctx.lineWidth = 1;
    ctx.strokeRect(vx, vy, vw, vh);
  }
}
