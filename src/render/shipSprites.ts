import type { FactionId, UnitDef } from '../data/types';

export interface SpriteEntry {
  canvas: HTMLCanvasElement;
  logicalW: number;
  logicalH: number;
  scale: number;
}

const spriteCache = new Map<string, SpriteEntry>();

/** Crisp symmetrical angular polygon with optional chamfered segments (never blobby!) */
function traceSymAngular(ctx: CanvasRenderingContext2D, pts: [number, number][]): void {
  if (pts.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(pts[i][0], pts[i][1]);
  }
  for (let i = pts.length - 1; i >= 0; i--) {
    const [px, py] = pts[i];
    if (py === 0 && (i === 0 || i === pts.length - 1)) continue;
    ctx.lineTo(px, -py);
  }
  ctx.closePath();
}

/** Draw subtle horizontal metallic hull brushing + directional lighting sheen */
function applyMetallicShade(ctx: CanvasRenderingContext2D, L: number, W: number, p: Palette): void {
  ctx.save();
  ctx.clip();
  // Diagonal key-light specular streak
  const sheen = ctx.createLinearGradient(L * 0.4, -W * 1.1, -L * 0.4, W * 1.1);
  sheen.addColorStop(0, 'rgba(255,255,255,0.16)');
  sheen.addColorStop(0.28, 'rgba(255,255,255,0.03)');
  sheen.addColorStop(0.55, 'rgba(0,0,0,0.08)');
  sheen.addColorStop(1, 'rgba(0,0,0,0.36)');
  ctx.fillStyle = sheen;
  ctx.fillRect(-L * 1.2, -W * 1.2, L * 2.4, W * 2.4);

  // Subtle bulkhead rib seams along length
  ctx.strokeStyle = p.seam;
  ctx.globalAlpha = 0.35;
  ctx.lineWidth = 0.65;
  const step = Math.max(8, L * 0.22);
  ctx.beginPath();
  for (let x = -L * 0.85; x < L * 0.9; x += step) {
    ctx.moveTo(x, -W * 1.1);
    ctx.lineTo(x, W * 1.1);
  }
  ctx.stroke();

  // Centerline shadow ridge (creates strong 3D hull bevel!)
  ctx.globalAlpha = 0.25;
  ctx.fillStyle = 'rgba(0,0,0,0.6)';
  ctx.fillRect(-L, 0, L * 2, W * 1.1);
  ctx.restore();
}

function drawLines(
  ctx: CanvasRenderingContext2D,
  lines: [number, number, number, number][],
  color: string,
  lw = 0.75,
  sym = true
): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = lw;
  ctx.beginPath();
  for (const [x1, y1, x2, y2] of lines) {
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    if (sym && (y1 !== 0 || y2 !== 0)) {
      ctx.moveTo(x1, -y1);
      ctx.lineTo(x2, -y2);
    }
  }
  ctx.stroke();
  ctx.restore();
}

function drawDeckTurretDot(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  p: Palette,
  sym = true
): void {
  const drawOne = (yy: number) => {
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.beginPath();
    ctx.arc(x + 0.6, yy + 0.9, r + 0.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = p.hullDark;
    ctx.beginPath();
    ctx.arc(x, yy, r + 0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = p.hullLight;
    ctx.beginPath();
    ctx.arc(x, yy, r * 0.75, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = p.trim;
    ctx.fillRect(x, yy - r * 0.28, r * 1.4, r * 0.22);
    ctx.fillRect(x, yy + r * 0.08, r * 1.4, r * 0.22);
    ctx.restore();
  };
  drawOne(y);
  if (sym && y !== 0) drawOne(-y);
}

function drawWindowStrip(
  ctx: CanvasRenderingContext2D,
  spots: [number, number, number, number][],
  color: string,
  sym = true
): void {
  ctx.save();
  ctx.fillStyle = color;
  for (const [x, y, w, h] of spots) {
    ctx.globalAlpha = 0.22;
    ctx.fillRect(x - w / 2 - 0.8, y - h / 2 - 0.8, w + 1.6, h + 1.6);
    ctx.globalAlpha = 0.95;
    ctx.fillRect(x - w / 2, y - h / 2, w, h);
    if (sym && y !== 0) {
      ctx.globalAlpha = 0.22;
      ctx.fillRect(x - w / 2 - 0.8, -y - h / 2 - 0.8, w + 1.6, h + 1.6);
      ctx.globalAlpha = 0.95;
      ctx.fillRect(x - w / 2, -y - h / 2, w, h);
    }
  }
  ctx.restore();
}

function drawThrusters(
  ctx: CanvasRenderingContext2D,
  nozzles: [number, number, number][],
  glowColor: string,
  housingColor: string
): void {
  ctx.save();
  for (const [x, y, r] of nozzles) {
    const drawOne = (yy: number) => {
      // Shrouded exhaust bell
      ctx.fillStyle = housingColor;
      ctx.beginPath();
      ctx.moveTo(x + r * 1.1, yy - r * 0.72);
      ctx.lineTo(x - r * 0.1, yy - r * 0.95);
      ctx.lineTo(x - r * 0.1, yy + r * 0.95);
      ctx.lineTo(x + r * 1.1, yy + r * 0.72);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.75)';
      ctx.lineWidth = 0.7;
      ctx.stroke();

      // Inner nozzle glow plume
      const g = ctx.createRadialGradient(x - r * 0.25, yy, r * 0.05, x - r * 0.1, yy, r * 1.25);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.32, glowColor);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(x - r * 0.22, yy, r * 1.18, r * 0.72, 0, 0, Math.PI * 2);
      ctx.fill();
    };
    drawOne(y);
    if (y !== 0) drawOne(-y);
  }
  ctx.restore();
}

function drawHangarBay(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  len: number,
  w: number,
  accent: string,
  sym = true
): void {
  const drawOne = (yy: number) => {
    ctx.save();
    ctx.fillStyle = '#060a10';
    ctx.fillRect(x - len / 2, yy - w / 2, len, w);
    ctx.strokeStyle = 'rgba(0,0,0,0.9)';
    ctx.lineWidth = 0.9;
    ctx.strokeRect(x - len / 2, yy - w / 2, len, w);

    // Subtle interior deck ribs
    ctx.strokeStyle = 'rgba(148,163,184,0.16)';
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    for (let rx = x - len * 0.35; rx < x + len * 0.4; rx += Math.max(4, len * 0.18)) {
      ctx.moveTo(rx, yy - w * 0.45);
      ctx.lineTo(rx, yy + w * 0.45);
    }
    ctx.stroke();

    // Guide rails
    ctx.strokeStyle = accent;
    ctx.globalAlpha = 0.7;
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    ctx.moveTo(x - len * 0.46, yy - w * 0.32);
    ctx.lineTo(x + len * 0.46, yy - w * 0.32);
    ctx.moveTo(x - len * 0.46, yy + w * 0.32);
    ctx.lineTo(x + len * 0.46, yy + w * 0.32);
    ctx.stroke();

    // Launch runway dashes
    ctx.globalAlpha = 0.5;
    ctx.setLineDash([2, 2.4]);
    ctx.beginPath();
    ctx.moveTo(x - len * 0.42, yy);
    ctx.lineTo(x + len * 0.42, yy);
    ctx.stroke();
    ctx.restore();
  };
  drawOne(y);
  if (sym && y !== 0) drawOne(-y);
}

interface Palette {
  hullLight: string;
  hullMid: string;
  hullDark: string;
  plateLight: string;
  plateDark: string;
  trim: string;
  accent: string;
  window: string;
  engine: string;
  rim: string;
  seam: string;
  bridgeGlass: string;
}

function getPalette(faction: FactionId): Palette {
  if (faction === 'thanaric') {
    return {
      hullLight: '#6b7280',
      hullMid: '#3a404a',
      hullDark: '#1b1f27',
      plateLight: '#8a2c25',
      plateDark: '#471512',
      trim: '#d6a84c',
      accent: '#ff8a33',
      window: '#ffd485',
      engine: '#ff7a24',
      rim: 'rgba(255, 226, 180, 0.36)',
      seam: 'rgba(7, 9, 13, 0.72)',
      bridgeGlass: '#ffb861',
    };
  }
  return {
    hullLight: '#eef3f8',
    hullMid: '#bac8d8',
    hullDark: '#64748b',
    plateLight: '#364457',
    plateDark: '#1d2633',
    trim: '#38bdf8',
    accent: '#7dd3fc',
    window: '#bae6fd',
    engine: '#53afff',
    rim: 'rgba(255, 255, 255, 0.72)',
    seam: 'rgba(18, 28, 42, 0.55)',
    bridgeGlass: '#38bdf8',
  };
}

function makeHullGrad(ctx: CanvasRenderingContext2D, hw: number, p: Palette): CanvasGradient {
  const g = ctx.createLinearGradient(0, -hw, 0, hw);
  g.addColorStop(0, p.hullLight);
  g.addColorStop(0.48, p.hullMid);
  g.addColorStop(1, p.hullDark);
  return g;
}

function makePlateGrad(ctx: CanvasRenderingContext2D, hw: number, p: Palette): CanvasGradient {
  const g = ctx.createLinearGradient(0, -hw, 0, hw);
  g.addColorStop(0, p.plateLight);
  g.addColorStop(1, p.plateDark);
  return g;
}

function drawBridgeTower(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  len: number,
  w: number,
  p: Palette
): void {
  ctx.save();
  // Grounded drop shadow
  ctx.fillStyle = 'rgba(0,0,0,0.48)';
  ctx.fillRect(x - len / 2 + 1.5, y - w / 2 + 2.2, len, w);

  // Lower command block (chamfered)
  ctx.beginPath();
  ctx.moveTo(x + len * 0.5, y - w * 0.32);
  ctx.lineTo(x + len * 0.5, y + w * 0.32);
  ctx.lineTo(x + len * 0.25, y + w * 0.5);
  ctx.lineTo(x - len * 0.5, y + w * 0.5);
  ctx.lineTo(x - len * 0.5, y - w * 0.5);
  ctx.lineTo(x + len * 0.25, y - w * 0.5);
  ctx.closePath();
  const g = ctx.createLinearGradient(x, y - w / 2, x, y + w / 2);
  g.addColorStop(0, p.hullLight);
  g.addColorStop(1, p.hullDark);
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = p.seam;
  ctx.lineWidth = 0.75;
  ctx.stroke();

  // Upper citadel tier
  ctx.fillStyle = p.plateLight;
  ctx.fillRect(x - len * 0.34, y - w * 0.3, len * 0.64, w * 0.6);
  ctx.strokeStyle = p.seam;
  ctx.lineWidth = 0.6;
  ctx.strokeRect(x - len * 0.34, y - w * 0.3, len * 0.64, w * 0.6);

  // Command viewport slit
  ctx.fillStyle = p.bridgeGlass;
  ctx.fillRect(x + len * 0.18, y - w * 0.24, Math.max(1.4, len * 0.14), w * 0.48);

  // Sensor mast / comms spine
  ctx.strokeStyle = p.trim;
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.moveTo(x - len * 0.15, y);
  ctx.lineTo(x - len * 0.55, y);
  ctx.stroke();
  ctx.restore();
}

function strokeCrispEdge(ctx: CanvasRenderingContext2D, p: Palette, lw = 0.85): void {
  ctx.strokeStyle = p.seam;
  ctx.lineWidth = lw;
  ctx.stroke();
}

function paintUnit(ctx: CanvasRenderingContext2D, def: UnitDef): void {
  const L = def.length / 2;
  const W = def.width / 2;
  const p = getPalette(def.faction);
  const k = def.spriteKey;

  ctx.lineJoin = 'miter';
  ctx.miterLimit = 3;
  ctx.lineCap = 'square';

  // === BASES & ORBITAL STATIONS ===
  if (k === 'thanaric_base') {
    const grad = makeHullGrad(ctx, W, p);
    for (let i = 0; i < 4; i++) {
      ctx.save();
      ctx.rotate((i * Math.PI) / 2);
      ctx.beginPath();
      ctx.moveTo(14, -22);
      ctx.lineTo(L * 0.86, -15);
      ctx.lineTo(L * 0.96, 0);
      ctx.lineTo(L * 0.86, 15);
      ctx.lineTo(14, 22);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();
      applyMetallicShade(ctx, L, 22, p);
      strokeCrispEdge(ctx, p, 1.1);
      ctx.fillStyle = makePlateGrad(ctx, 18, p);
      ctx.fillRect(28, -11, L * 0.46, 22);
      ctx.strokeStyle = p.trim;
      ctx.lineWidth = 0.8;
      ctx.strokeRect(28, -11, L * 0.46, 22);
      drawHangarBay(ctx, L * 0.7, 0, 16, 13, p.accent, false);
      drawDeckTurretDot(ctx, L * 0.56, 0, 3.2, p, false);
      drawWindowStrip(ctx, [[38, 7, 4, 1.5], [50, 7, 4, 1.5], [62, 7, 3, 1.5]], p.window);
      ctx.restore();
    }
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4 + Math.PI / 8;
      const rx = Math.cos(a) * L * 0.6;
      const ry = Math.sin(a) * L * 0.6;
      if (i === 0) ctx.moveTo(rx, ry);
      else ctx.lineTo(rx, ry);
    }
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.strokeStyle = p.trim;
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, L * 0.32, 0, Math.PI * 2);
    ctx.fillStyle = '#0c1119';
    ctx.fill();
    ctx.strokeStyle = p.plateLight;
    ctx.lineWidth = 5;
    ctx.stroke();
    const cg = ctx.createRadialGradient(-4, -4, 2, 0, 0, L * 0.19);
    cg.addColorStop(0, '#ffd478');
    cg.addColorStop(0.5, '#b6432b');
    cg.addColorStop(1, '#261816');
    ctx.fillStyle = cg;
    ctx.beginPath();
    ctx.arc(0, 0, L * 0.17, 0, Math.PI * 2);
    ctx.fill();
    return;
  }

  if (k === 'vantex_base') {
    const grad = makeHullGrad(ctx, W, p);
    for (let i = 0; i < 3; i++) {
      ctx.save();
      ctx.rotate((i * Math.PI * 2) / 3);
      ctx.beginPath();
      ctx.arc(0, 0, L * 0.84, -0.78, 0.78);
      ctx.arc(0, 0, L * 0.62, 0.78, -0.78, true);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();
      strokeCrispEdge(ctx, p, 1.0);
      ctx.strokeStyle = p.trim;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(0, 0, L * 0.73, -0.68, 0.68);
      ctx.stroke();
      ctx.fillStyle = p.plateLight;
      ctx.fillRect(L * 0.24, -10, L * 0.42, 20);
      drawHangarBay(ctx, L * 0.46, 0, 26, 11, p.accent, false);
      ctx.restore();
    }
    ctx.beginPath();
    ctx.arc(0, 0, L * 0.34, 0, Math.PI * 2);
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.strokeStyle = p.trim;
    ctx.lineWidth = 1.6;
    ctx.stroke();
    const rg = ctx.createRadialGradient(-3, -3, 2, 0, 0, L * 0.2);
    rg.addColorStop(0, '#e0f7ff');
    rg.addColorStop(0.5, '#38bdf8');
    rg.addColorStop(1, '#0b1e30');
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.arc(0, 0, L * 0.19, 0, Math.PI * 2);
    ctx.fill();
    return;
  }

  if (k === 'defense_station_thanaric' || k === 'defense_station_vantex') {
    const grad = makeHullGrad(ctx, W, p);
    const arms = k === 'defense_station_thanaric' ? 4 : 6;
    for (let i = 0; i < arms; i++) {
      ctx.save();
      ctx.rotate((i * Math.PI * 2) / arms);
      ctx.beginPath();
      ctx.moveTo(8, -8);
      ctx.lineTo(L * 0.86, -5);
      ctx.lineTo(L * 0.96, 0);
      ctx.lineTo(L * 0.86, 5);
      ctx.lineTo(8, 8);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();
      strokeCrispEdge(ctx, p, 0.8);
      ctx.fillStyle = p.trim;
      ctx.fillRect(L * 0.54, -2, 8, 4);
      ctx.restore();
    }
    ctx.beginPath();
    ctx.arc(0, 0, L * 0.44, 0, Math.PI * 2);
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.strokeStyle = p.trim;
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, L * 0.19, 0, Math.PI * 2);
    ctx.fillStyle = p.engine;
    ctx.fill();
    return;
  }

  // === THANARIC IMPERIAL NAVY (sharp faceted wedges, gunmetal + crimson armor + subtle gold trim) ===
  if (k === 'mars') {
    // SPOTLIGHT: Iconic angular dagger battleship with terraced superstructure & flank hangars
    drawThrusters(ctx, [[-L * 0.9, 0, 6.2], [-L * 0.86, W * 0.42, 4.8], [-L * 0.82, W * 0.72, 3.6]], p.engine, p.hullDark);
    traceSymAngular(ctx, [
      [L * 0.99, 0],
      [L * 0.74, W * 0.17],
      [L * 0.42, W * 0.34],
      [L * 0.12, W * 0.64],
      [-L * 0.04, W * 0.96],
      [-L * 0.42, W * 0.98],
      [-L * 0.74, W * 0.78],
      [-L * 0.9, W * 0.48],
      [-L * 0.86, 0],
    ]);
    ctx.fillStyle = makeHullGrad(ctx, W, p);
    ctx.fill();
    applyMetallicShade(ctx, L, W, p);
    strokeCrispEdge(ctx, p, 1.0);

    // Stepped lower armor deck plates (crimson)
    traceSymAngular(ctx, [
      [L * 0.56, W * 0.12],
      [L * 0.24, W * 0.36],
      [-L * 0.02, W * 0.74],
      [-L * 0.46, W * 0.76],
      [-L * 0.68, W * 0.42],
      [-L * 0.58, W * 0.16],
    ]);
    ctx.fillStyle = makePlateGrad(ctx, W, p);
    ctx.fill();
    strokeCrispEdge(ctx, p, 0.8);

    // Sharp dorsal gunmetal superstructure ridge
    traceSymAngular(ctx, [
      [L * 0.92, 0],
      [L * 0.58, W * 0.13],
      [-L * 0.64, W * 0.22],
      [-L * 0.8, 0],
    ]);
    ctx.fillStyle = makeHullGrad(ctx, W * 0.35, p);
    ctx.fill();
    ctx.strokeStyle = p.trim;
    ctx.lineWidth = 0.65;
    ctx.stroke();

    // Recessed wing hangar bays
    drawHangarBay(ctx, -L * 0.24, W * 0.66, 17, 5.2, p.accent);

    // Crisp panel seams & hull markings
    drawLines(ctx, [
      [L * 0.66, W * 0.08, L * 0.36, W * 0.28],
      [L * 0.24, W * 0.32, -L * 0.44, W * 0.32],
      [-L * 0.48, W * 0.18, -L * 0.74, W * 0.62],
      [L * 0.04, W * 0.44, -L * 0.58, W * 0.48],
    ], p.seam, 0.7);
    drawLines(ctx, [[L * 0.86, W * 0.04, L * 0.48, W * 0.13]], p.trim, 0.9);

    drawBridgeTower(ctx, -L * 0.36, 0, 20, 10.5, p);
    drawDeckTurretDot(ctx, L * 0.48, 0, 2.8, p, false);
    drawDeckTurretDot(ctx, L * 0.06, W * 0.36, 2.2, p, true);
    drawWindowStrip(ctx, [
      [L * 0.42, W * 0.16, 2.2, 1.1],
      [L * 0.28, W * 0.18, 2.2, 1.1],
      [L * 0.12, W * 0.22, 2.2, 1.1],
      [-L * 0.16, W * 0.38, 2.6, 1.1],
      [-L * 0.3, W * 0.38, 2.6, 1.1],
      [-L * 0.54, W * 0.26, 2.6, 1.1],
    ], p.window);
    return;
  }

  if (k === 'imperator') {
    // Colossal angular siege cathedral with split Supercannon spinal channel
    drawThrusters(ctx, [[-L * 0.93, 0, 8], [-L * 0.88, W * 0.36, 6.2], [-L * 0.82, W * 0.66, 5]], p.engine, p.hullDark);
    traceSymAngular(ctx, [
      [L * 0.98, W * 0.12],
      [L * 0.96, W * 0.26],
      [L * 0.56, W * 0.46],
      [L * 0.24, W * 0.82],
      [-L * 0.12, W * 0.98],
      [-L * 0.64, W * 0.92],
      [-L * 0.92, W * 0.52],
      [-L * 0.88, 0],
    ]);
    ctx.fillStyle = makeHullGrad(ctx, W, p);
    ctx.fill();
    applyMetallicShade(ctx, L, W, p);
    strokeCrispEdge(ctx, p, 1.1);

    // Split crimson flank citadels
    traceSymAngular(ctx, [
      [L * 0.84, W * 0.2],
      [L * 0.48, W * 0.38],
      [L * 0.12, W * 0.72],
      [-L * 0.54, W * 0.76],
      [-L * 0.66, W * 0.22],
    ]);
    ctx.fillStyle = makePlateGrad(ctx, W, p);
    ctx.fill();
    ctx.strokeStyle = p.trim;
    ctx.lineWidth = 0.7;
    ctx.stroke();

    // Supercannon spinal rail channel
    ctx.fillStyle = '#070a10';
    ctx.fillRect(L * 0.04, -5.2, L * 0.92, 10.4);
    ctx.strokeStyle = p.hullLight;
    ctx.lineWidth = 0.9;
    ctx.strokeRect(L * 0.04, -5.2, L * 0.92, 10.4);
    const sg = ctx.createLinearGradient(L * 0.04, 0, L * 0.96, 0);
    sg.addColorStop(0, '#d97706');
    sg.addColorStop(0.55, '#fbbf24');
    sg.addColorStop(1, '#fef3c7');
    ctx.fillStyle = sg;
    ctx.fillRect(L * 0.08, -2, L * 0.84, 4);

    drawLines(ctx, [
      [L * 0.64, W * 0.18, L * 0.64, W * 0.4],
      [L * 0.32, W * 0.18, L * 0.32, W * 0.66],
      [0, W * 0.18, 0, W * 0.84],
      [-L * 0.34, W * 0.18, -L * 0.34, W * 0.84],
    ], p.seam, 0.75);

    drawBridgeTower(ctx, -L * 0.42, 0, 26, 14, p);
    drawWindowStrip(ctx, [[L * 0.42, W * 0.3, 3, 1.2], [L * 0.18, W * 0.42, 3, 1.2], [-L * 0.16, W * 0.5, 3.5, 1.2], [-L * 0.42, W * 0.54, 3.5, 1.2]], p.window);
    return;
  }

  if (k === 'xeraphen') {
    // Razor-sharp twin-tusk battlecruiser housing the Thanarite Ion Lance
    drawThrusters(ctx, [[-L * 0.92, 0, 7.2], [-L * 0.85, W * 0.48, 5.4]], p.engine, p.hullDark);
    traceSymAngular(ctx, [
      [L * 0.99, W * 0.1],
      [L * 0.72, W * 0.24],
      [L * 0.26, W * 0.5],
      [-L * 0.08, W * 0.96],
      [-L * 0.46, W * 0.92],
      [-L * 0.88, W * 0.44],
      [-L * 0.84, 0],
    ]);
    ctx.fillStyle = makeHullGrad(ctx, W, p);
    ctx.fill();
    applyMetallicShade(ctx, L, W, p);
    strokeCrispEdge(ctx, p, 1.0);

    // Ion lance forward resonator trench
    ctx.fillStyle = '#080c13';
    ctx.fillRect(L * 0.34, -4, L * 0.64, 8);
    ctx.fillStyle = '#ffd666';
    ctx.fillRect(L * 0.38, -1.8, L * 0.56, 3.6);

    // Crimson swept blades
    traceSymAngular(ctx, [
      [L * 0.46, W * 0.18],
      [-L * 0.08, W * 0.8],
      [-L * 0.48, W * 0.66],
      [-L * 0.42, W * 0.18],
    ]);
    ctx.fillStyle = makePlateGrad(ctx, W, p);
    ctx.fill();
    ctx.strokeStyle = p.trim;
    ctx.lineWidth = 0.65;
    ctx.stroke();

    drawBridgeTower(ctx, -L * 0.34, 0, 21, 11.5, p);
    drawWindowStrip(ctx, [[L * 0.18, W * 0.34, 2.8, 1.1], [-L * 0.12, W * 0.48, 2.8, 1.1], [-L * 0.34, W * 0.38, 2.8, 1.1]], p.window);
    return;
  }

  if (k === 'aurelius') {
    // Broad twin-deck fleet carrier
    drawThrusters(ctx, [[-L * 0.92, W * 0.22, 5.8], [-L * 0.88, W * 0.62, 5]], p.engine, p.hullDark);
    traceSymAngular(ctx, [
      [L * 0.94, W * 0.2],
      [L * 0.86, W * 0.64],
      [L * 0.4, W * 0.94],
      [-L * 0.56, W * 0.96],
      [-L * 0.9, W * 0.72],
      [-L * 0.9, W * 0.22],
      [-L * 0.82, 0],
    ]);
    ctx.fillStyle = makeHullGrad(ctx, W, p);
    ctx.fill();
    applyMetallicShade(ctx, L, W, p);
    strokeCrispEdge(ctx, p, 1.0);

    drawHangarBay(ctx, L * 0.06, W * 0.54, L * 1.18, W * 0.34, p.accent);
    traceSymAngular(ctx, [[L * 0.9, W * 0.14], [L * 0.44, W * 0.26], [-L * 0.74, W * 0.26], [-L * 0.8, 0]]);
    ctx.fillStyle = makePlateGrad(ctx, W, p);
    ctx.fill();
    ctx.strokeStyle = p.trim;
    ctx.lineWidth = 0.7;
    ctx.stroke();

    drawBridgeTower(ctx, -L * 0.28, 0, 24, 13, p);
    drawWindowStrip(ctx, [[L * 0.5, W * 0.16, 2.8, 1.1], [L * 0.2, W * 0.16, 2.8, 1.1], [-L * 0.54, W * 0.16, 2.8, 1.1]], p.window);
    return;
  }

  if (k === 'victrix') {
    // Blunt armored assault wedge
    drawThrusters(ctx, [[-L * 0.9, 0, 6.8], [-L * 0.84, W * 0.5, 5]], p.engine, p.hullDark);
    traceSymAngular(ctx, [
      [L * 0.94, W * 0.24],
      [L * 0.7, W * 0.84],
      [L * 0.14, W * 0.98],
      [-L * 0.58, W * 0.88],
      [-L * 0.88, W * 0.48],
      [-L * 0.86, 0],
    ]);
    ctx.fillStyle = makeHullGrad(ctx, W, p);
    ctx.fill();
    applyMetallicShade(ctx, L, W, p);
    strokeCrispEdge(ctx, p, 1.0);
    traceSymAngular(ctx, [
      [L * 0.96, 0],
      [L * 0.86, W * 0.42],
      [L * 0.42, W * 0.76],
      [L * 0.18, W * 0.44],
      [L * 0.44, 0],
    ]);
    ctx.fillStyle = makePlateGrad(ctx, W, p);
    ctx.fill();
    ctx.strokeStyle = p.trim;
    ctx.lineWidth = 0.85;
    ctx.stroke();
    drawBridgeTower(ctx, -L * 0.28, 0, 19, 11.5, p);
    drawWindowStrip(ctx, [[L * 0.14, W * 0.56, 2.8, 1.1], [-L * 0.18, W * 0.56, 2.8, 1.1]], p.window);
    return;
  }

  if (k === 'legatus' || k === 'praetor' || k === 'aegis') {
    const wide = k === 'aegis';
    const heavy = k === 'praetor';
    drawThrusters(ctx, [[-L * 0.88, 0, heavy ? 5.2 : 4.4], [-L * 0.82, W * 0.5, 3.6]], p.engine, p.hullDark);
    traceSymAngular(ctx, [
      [L * 0.99, 0],
      [L * 0.64, W * (wide ? 0.48 : 0.3)],
      [L * 0.18, W * (wide ? 0.98 : 0.82)],
      [-L * 0.46, W * (wide ? 0.92 : 0.84)],
      [-L * 0.86, W * 0.42],
      [-L * 0.82, 0],
    ]);
    ctx.fillStyle = makeHullGrad(ctx, W, p);
    ctx.fill();
    applyMetallicShade(ctx, L, W, p);
    strokeCrispEdge(ctx, p, 0.9);
    traceSymAngular(ctx, [
      [L * 0.54, W * 0.16],
      [L * 0.12, W * (heavy ? 0.68 : 0.54)],
      [-L * 0.44, W * 0.56],
      [-L * 0.5, W * 0.16],
    ]);
    ctx.fillStyle = makePlateGrad(ctx, W, p);
    ctx.fill();
    ctx.strokeStyle = p.trim;
    ctx.lineWidth = 0.65;
    ctx.stroke();
    if (wide) {
      ctx.strokeStyle = p.accent;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(0, 0, W * 0.34, 0, Math.PI * 2);
      ctx.stroke();
    }
    drawBridgeTower(ctx, -L * 0.3, 0, 14, 8.5, p);
    drawWindowStrip(ctx, [[L * 0.24, W * 0.24, 2, 1], [-L * 0.1, W * 0.4, 2, 1]], p.window);
    return;
  }

  if (k === 'lancer' || k === 'vindicator' || k === 'hound') {
    drawThrusters(ctx, [[-L * 0.88, 0, 3.8], [-L * 0.8, W * 0.46, 2.8]], p.engine, p.hullDark);
    traceSymAngular(ctx, [
      [L * (k === 'lancer' ? 1.0 : 0.92), 0],
      [L * 0.5, W * 0.28],
      [k === 'vindicator' ? L * 0.12 : -L * 0.08, W * 0.94],
      [-L * 0.58, W * 0.78],
      [-L * 0.86, W * 0.34],
      [-L * 0.8, 0],
    ]);
    ctx.fillStyle = makeHullGrad(ctx, W, p);
    ctx.fill();
    applyMetallicShade(ctx, L, W, p);
    strokeCrispEdge(ctx, p, 0.85);
    traceSymAngular(ctx, [[L * 0.48, W * 0.14], [-L * 0.14, W * 0.56], [-L * 0.46, W * 0.24]]);
    ctx.fillStyle = makePlateGrad(ctx, W, p);
    ctx.fill();
    ctx.strokeStyle = p.trim;
    ctx.lineWidth = 0.6;
    ctx.stroke();
    if (k === 'hound') {
      ctx.fillStyle = '#fbbf24';
      ctx.beginPath();
      ctx.arc(L * 0.1, 0, 3.2, 0, Math.PI * 2);
      ctx.fill();
    } else if (k === 'vindicator') {
      ctx.strokeStyle = '#ffd58a';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.arc(L * 0.06, 0, 4.5, 0, Math.PI * 2);
      ctx.stroke();
    }
    drawBridgeTower(ctx, -L * 0.24, 0, 9.5, 6, p);
    return;
  }

  if (k === 'sentinel' || k === 'stalker') {
    drawThrusters(ctx, [[-L * 0.86, W * 0.28, 2.8]], p.engine, p.hullDark);
    traceSymAngular(ctx, [
      [L * 0.99, 0],
      [L * 0.4, W * (k === 'stalker' ? 0.4 : 0.58)],
      [-L * 0.26, W * 0.94],
      [-L * 0.8, W * 0.54],
      [-L * 0.84, 0],
    ]);
    ctx.fillStyle = makeHullGrad(ctx, W, p);
    ctx.fill();
    applyMetallicShade(ctx, L, W, p);
    strokeCrispEdge(ctx, p, 0.85);
    traceSymAngular(ctx, [[L * 0.58, 0], [-L * 0.12, W * 0.44], [-L * 0.54, W * 0.16]]);
    ctx.fillStyle = makePlateGrad(ctx, W, p);
    ctx.fill();
    ctx.fillStyle = p.bridgeGlass;
    ctx.fillRect(L * 0.12, -1.8, 3.6, 3.6);
    return;
  }

  if (k === 'piercer') {
    // SPOTLIGHT: Razor-edged swept Imperial blade fighter with crisp nose strakes & tinted canopy
    drawThrusters(ctx, [[-L * 0.78, W * 0.26, 2.1]], p.engine, p.hullDark);
    traceSymAngular(ctx, [
      [L * 1.0, 0],
      [L * 0.42, W * 0.22],
      [L * 0.08, W * 0.48],
      [-L * 0.24, W * 0.98],
      [-L * 0.68, W * 0.86],
      [-L * 0.54, W * 0.34],
      [-L * 0.84, W * 0.2],
      [-L * 0.76, 0],
    ]);
    ctx.fillStyle = makeHullGrad(ctx, W, p);
    ctx.fill();
    strokeCrispEdge(ctx, p, 0.75);

    // Swept crimson armored wings
    traceSymAngular(ctx, [
      [L * 0.32, W * 0.2],
      [-L * 0.26, W * 0.84],
      [-L * 0.54, W * 0.7],
      [-L * 0.24, W * 0.2],
    ]);
    ctx.fillStyle = makePlateGrad(ctx, W, p);
    ctx.fill();
    drawLines(ctx, [
      [L * 0.46, W * 0.14, -L * 0.44, W * 0.18],
      [L * 0.08, W * 0.48, -L * 0.28, W * 0.88],
    ], p.trim, 0.65);

    // Sharp armored nose guns
    drawLines(ctx, [[L * 0.94, W * 0.06, L * 0.56, W * 0.14]], '#e2e8f0', 0.8);

    // Dark recessed cockpit with warm glint
    traceSymAngular(ctx, [[L * 0.52, 0], [L * 0.2, W * 0.15], [-L * 0.12, W * 0.11], [-L * 0.2, 0]]);
    ctx.fillStyle = '#0e131c';
    ctx.fill();
    ctx.fillStyle = '#ffb85c';
    ctx.fillRect(L * 0.16, -W * 0.08, L * 0.24, W * 0.16);
    return;
  }

  if (k === 'vulture') {
    drawThrusters(ctx, [[-L * 0.82, 0, 2.0]], p.engine, p.hullDark);
    traceSymAngular(ctx, [
      [L * 1.0, 0],
      [L * 0.58, W * 0.18],
      [L * 0.16, W * 0.96],
      [-L * 0.34, W * 0.72],
      [-L * 0.72, W * 0.36],
      [-L * 0.82, 0],
    ]);
    ctx.fillStyle = makePlateGrad(ctx, W, p);
    ctx.fill();
    strokeCrispEdge(ctx, p, 0.7);
    drawLines(ctx, [[L * 0.6, W * 0.12, L * 0.12, W * 0.86]], p.trim, 0.65);
    ctx.fillStyle = '#ffd27a';
    ctx.fillRect(L * 0.18, -W * 0.09, L * 0.28, W * 0.18);
    return;
  }

  if (k === 'aquilus') {
    drawThrusters(ctx, [[-L * 0.8, W * 0.48, 2.5]], p.engine, p.hullDark);
    traceSymAngular(ctx, [
      [L * 0.92, W * 0.18],
      [L * 0.68, W * 0.72],
      [0, W * 0.98],
      [-L * 0.76, W * 0.86],
      [-L * 0.8, 0],
    ]);
    ctx.fillStyle = makeHullGrad(ctx, W, p);
    ctx.fill();
    strokeCrispEdge(ctx, p, 0.75);
    ctx.fillStyle = makePlateGrad(ctx, W, p);
    ctx.fillRect(-L * 0.3, W * 0.32, L * 0.82, W * 0.4);
    ctx.fillRect(-L * 0.3, -W * 0.72, L * 0.82, W * 0.4);
    ctx.strokeStyle = p.trim;
    ctx.lineWidth = 0.6;
    ctx.strokeRect(-L * 0.3, W * 0.32, L * 0.82, W * 0.4);
    ctx.strokeRect(-L * 0.3, -W * 0.72, L * 0.82, W * 0.4);
    ctx.fillStyle = '#ffae42';
    ctx.fillRect(L * 0.16, -2.2, 4.5, 4.4);
    return;
  }

  // === VANTEX NAVAL GROUP (sleek angular ceramic off-white, graphite armor slabs, crisp cyan vents) ===
  if (k === 'defiler') {
    // SPOTLIGHT: Sleek split-prow modular catamaran battleship with recessed cyan reactor trench
    drawThrusters(ctx, [[-L * 0.9, W * 0.24, 5.4], [-L * 0.86, W * 0.62, 4.4]], p.engine, p.plateDark);
    traceSymAngular(ctx, [
      [L * 0.99, W * 0.14],
      [L * 0.88, W * 0.32],
      [L * 0.56, W * 0.42],
      [L * 0.28, W * 0.78],
      [-L * 0.18, W * 0.98],
      [-L * 0.68, W * 0.84],
      [-L * 0.9, W * 0.44],
      [-L * 0.84, W * 0.08],
    ]);
    ctx.fillStyle = makeHullGrad(ctx, W, p);
    ctx.fill();
    applyMetallicShade(ctx, L, W, p);
    strokeCrispEdge(ctx, p, 0.95);

    // Recessed dark inner catamaran trench
    ctx.fillStyle = '#111d2c';
    ctx.fillRect(-L * 0.46, -4.8, L * 1.24, 9.6);
    ctx.strokeStyle = p.seam;
    ctx.lineWidth = 0.8;
    ctx.strokeRect(-L * 0.46, -4.8, L * 1.24, 9.6);
    // Glowing cyan spine rails
    ctx.fillStyle = p.trim;
    ctx.fillRect(-L * 0.36, -1.6, L * 1.0, 3.2);

    // Graphite stepped wing armor plates
    traceSymAngular(ctx, [
      [L * 0.5, W * 0.24],
      [L * 0.12, W * 0.68],
      [-L * 0.56, W * 0.72],
      [-L * 0.66, W * 0.24],
    ]);
    ctx.fillStyle = makePlateGrad(ctx, W, p);
    ctx.fill();
    strokeCrispEdge(ctx, p, 0.75);
    drawLines(ctx, [
      [L * 0.76, W * 0.18, L * 0.48, W * 0.34],
      [L * 0.02, W * 0.24, -L * 0.56, W * 0.56],
    ], p.trim, 0.65);

    drawHangarBay(ctx, -L * 0.12, W * 0.5, 16, 5, p.accent);
    drawBridgeTower(ctx, -L * 0.32, 0, 19, 10.5, p);
    drawDeckTurretDot(ctx, L * 0.28, W * 0.36, 2.3, p, true);
    drawWindowStrip(ctx, [[L * 0.48, W * 0.28, 2.6, 1.1], [L * 0.16, W * 0.42, 2.6, 1.1], [-L * 0.42, W * 0.44, 2.6, 1.1]], p.window);
    return;
  }

  if (k === 'alpha') {
    drawThrusters(ctx, [[-L * 0.92, W * 0.22, 6.4], [-L * 0.88, W * 0.64, 5.2]], p.engine, p.plateDark);
    traceSymAngular(ctx, [
      [L * 0.96, W * 0.22],
      [L * 0.88, W * 0.74],
      [L * 0.28, W * 0.98],
      [-L * 0.62, W * 0.98],
      [-L * 0.92, W * 0.72],
      [-L * 0.92, W * 0.18],
      [-L * 0.84, 0],
    ]);
    ctx.fillStyle = makeHullGrad(ctx, W, p);
    ctx.fill();
    applyMetallicShade(ctx, L, W, p);
    strokeCrispEdge(ctx, p, 1.0);
    drawHangarBay(ctx, L * 0.06, W * 0.54, L * 1.32, W * 0.38, p.accent);
    traceSymAngular(ctx, [[L * 0.9, W * 0.16], [L * 0.52, W * 0.26], [-L * 0.74, W * 0.26], [-L * 0.82, 0]]);
    ctx.fillStyle = makePlateGrad(ctx, W, p);
    ctx.fill();
    ctx.strokeStyle = p.trim;
    ctx.lineWidth = 0.7;
    ctx.stroke();
    drawBridgeTower(ctx, -L * 0.26, 0, 24, 13, p);
    return;
  }

  if (k === 'zanshin') {
    drawThrusters(ctx, [[-L * 0.9, 0, 6.4], [-L * 0.84, W * 0.5, 4.8]], p.engine, p.plateDark);
    traceSymAngular(ctx, [
      [L * 0.99, 0],
      [L * 0.74, W * 0.22],
      [L * 0.34, W * 0.44],
      [-L * 0.04, W * 0.98],
      [-L * 0.48, W * 0.88],
      [-L * 0.9, W * 0.4],
      [-L * 0.86, 0],
    ]);
    ctx.fillStyle = makeHullGrad(ctx, W, p);
    ctx.fill();
    applyMetallicShade(ctx, L, W, p);
    strokeCrispEdge(ctx, p, 1.0);
    traceSymAngular(ctx, [[L * 0.58, W * 0.16], [-L * 0.06, W * 0.8], [-L * 0.5, W * 0.64], [-L * 0.36, W * 0.16]]);
    ctx.fillStyle = makePlateGrad(ctx, W, p);
    ctx.fill();
    ctx.strokeStyle = p.trim;
    ctx.lineWidth = 0.7;
    ctx.stroke();
    ctx.fillStyle = p.accent;
    ctx.fillRect(L * 0.32, -2, L * 0.54, 4);
    drawHangarBay(ctx, -L * 0.28, W * 0.48, 16, 5.2, p.accent);
    drawBridgeTower(ctx, -L * 0.32, 0, 21, 11.5, p);
    return;
  }

  if (k === 'revered') {
    drawThrusters(ctx, [[-L * 0.9, W * 0.24, 5.5], [-L * 0.84, W * 0.66, 4.6]], p.engine, p.plateDark);
    traceSymAngular(ctx, [
      [L * 0.88, W * 0.32],
      [L * 0.64, W * 0.9],
      [-L * 0.52, W * 0.96],
      [-L * 0.88, W * 0.62],
      [-L * 0.84, 0],
    ]);
    ctx.fillStyle = makeHullGrad(ctx, W, p);
    ctx.fill();
    applyMetallicShade(ctx, L, W, p);
    strokeCrispEdge(ctx, p, 0.95);
    ctx.fillStyle = '#0c1f2e';
    ctx.fillRect(-L * 0.36, -W * 0.34, L * 0.86, W * 0.68);
    ctx.strokeStyle = p.accent;
    ctx.lineWidth = 1.1;
    ctx.strokeRect(-L * 0.36, -W * 0.34, L * 0.86, W * 0.68);
    ctx.fillStyle = '#7dd3fc';
    for (let i = -2; i <= 2; i++) {
      ctx.fillRect(L * 0.06 + i * 8 - 1.5, -W * 0.24, 3, W * 0.48);
    }
    drawHangarBay(ctx, L * 0.04, W * 0.62, L * 0.9, W * 0.22, p.accent);
    drawBridgeTower(ctx, -L * 0.5, 0, 17, 11, p);
    return;
  }

  if (k === 'yongsa') {
    drawThrusters(ctx, [[-L * 0.9, W * 0.2, 5.4], [-L * 0.84, W * 0.56, 4.2]], p.engine, p.plateDark);
    traceSymAngular(ctx, [
      [L * 0.96, W * 0.14],
      [L * 0.6, W * 0.48],
      [L * 0.06, W * 0.94],
      [-L * 0.62, W * 0.86],
      [-L * 0.88, W * 0.42],
      [-L * 0.82, 0],
    ]);
    ctx.fillStyle = makeHullGrad(ctx, W, p);
    ctx.fill();
    applyMetallicShade(ctx, L, W, p);
    strokeCrispEdge(ctx, p, 0.95);
    drawHangarBay(ctx, L * 0.05, 0, L * 0.92, W * 0.32, p.accent, false);
    traceSymAngular(ctx, [[L * 0.48, W * 0.32], [-L * 0.2, W * 0.72], [-L * 0.54, W * 0.54], [-L * 0.44, W * 0.28]]);
    ctx.fillStyle = makePlateGrad(ctx, W, p);
    ctx.fill();
    ctx.strokeStyle = p.trim;
    ctx.lineWidth = 0.65;
    ctx.stroke();
    drawBridgeTower(ctx, -L * 0.42, 0, 18, 10, p);
    return;
  }

  if (k === 'falk' || k === 'striker') {
    drawThrusters(ctx, [[-L * 0.88, 0, 4.6], [-L * 0.82, W * 0.5, 3.5]], p.engine, p.plateDark);
    traceSymAngular(ctx, [
      [L * 0.96, W * 0.1],
      [L * 0.58, W * 0.4],
      [L * 0.04, W * 0.96],
      [-L * 0.56, W * 0.86],
      [-L * 0.86, W * 0.36],
      [-L * 0.82, 0],
    ]);
    ctx.fillStyle = makeHullGrad(ctx, W, p);
    ctx.fill();
    applyMetallicShade(ctx, L, W, p);
    strokeCrispEdge(ctx, p, 0.85);
    if (k === 'falk') {
      drawHangarBay(ctx, 0, 0, L * 0.8, W * 0.32, p.accent, false);
    } else {
      ctx.fillStyle = makePlateGrad(ctx, W, p);
      ctx.fillRect(-L * 0.32, W * 0.28, L * 0.78, W * 0.34);
      ctx.fillRect(-L * 0.32, -W * 0.62, L * 0.78, W * 0.34);
      ctx.strokeStyle = p.trim;
      ctx.lineWidth = 0.65;
      ctx.strokeRect(-L * 0.32, W * 0.28, L * 0.78, W * 0.34);
      ctx.strokeRect(-L * 0.32, -W * 0.62, L * 0.78, W * 0.34);
    }
    drawBridgeTower(ctx, -L * 0.38, 0, 13, 8.5, p);
    return;
  }

  if (k === 'ghost' || k === 'bastion') {
    drawThrusters(ctx, [[-L * 0.88, 0, 3.8], [-L * 0.8, W * 0.48, 3.0]], p.engine, p.plateDark);
    traceSymAngular(ctx, [
      [L * 0.98, 0],
      [L * 0.55, W * 0.36],
      [k === 'bastion' ? L * 0.14 : -L * 0.06, W * 0.95],
      [-L * 0.56, W * 0.8],
      [-L * 0.86, W * 0.38],
      [-L * 0.8, 0],
    ]);
    ctx.fillStyle = k === 'ghost' ? makePlateGrad(ctx, W, p) : makeHullGrad(ctx, W, p);
    ctx.fill();
    applyMetallicShade(ctx, L, W, p);
    ctx.strokeStyle = p.trim;
    ctx.lineWidth = 0.75;
    ctx.stroke();
    if (k === 'bastion') {
      drawHangarBay(ctx, L * 0.04, 0, 18, 8.5, '#67e8f9', false);
    }
    drawBridgeTower(ctx, -L * 0.26, 0, 9.5, 6, p);
    return;
  }

  if (k === 'wasp' || k === 'mantis' || k === 'hornet') {
    drawThrusters(ctx, [[-L * 0.86, W * 0.28, 2.5]], p.engine, p.plateDark);
    traceSymAngular(ctx, [
      [L * 0.98, k === 'mantis' ? W * 0.16 : 0],
      [L * 0.44, W * 0.46],
      [-L * 0.14, W * 0.98],
      [-L * 0.76, W * 0.58],
      [-L * 0.82, 0],
    ]);
    ctx.fillStyle = k === 'mantis' ? makePlateGrad(ctx, W, p) : makeHullGrad(ctx, W, p);
    ctx.fill();
    strokeCrispEdge(ctx, p, 0.75);
    ctx.fillStyle = p.bridgeGlass;
    ctx.fillRect(L * 0.12, -1.8, 4.2, 3.6);
    return;
  }

  if (k === 'lynx') {
    // SPOTLIGHT: Crisp off-white forward-swept modular twin-fin strike fighter
    drawThrusters(ctx, [[-L * 0.78, W * 0.24, 2.1]], p.engine, p.plateDark);
    traceSymAngular(ctx, [
      [L * 1.0, 0],
      [L * 0.52, W * 0.2],
      [L * 0.22, W * 0.98],
      [-L * 0.18, W * 0.82],
      [-L * 0.44, W * 0.48],
      [-L * 0.82, W * 0.28],
      [-L * 0.76, 0],
    ]);
    ctx.fillStyle = makeHullGrad(ctx, W, p);
    ctx.fill();
    strokeCrispEdge(ctx, p, 0.7);

    // Graphite wing armor panels
    traceSymAngular(ctx, [
      [L * 0.28, W * 0.36],
      [L * 0.12, W * 0.9],
      [-L * 0.18, W * 0.78],
      [-L * 0.22, W * 0.32],
    ]);
    ctx.fillStyle = makePlateGrad(ctx, W, p);
    ctx.fill();
    drawLines(ctx, [[L * 0.38, W * 0.24, -L * 0.32, W * 0.24]], p.trim, 0.7);

    // Sleek dark canopy with cyan glass slit
    traceSymAngular(ctx, [[L * 0.56, 0], [L * 0.22, W * 0.15], [-L * 0.12, W * 0.11], [-L * 0.22, 0]]);
    ctx.fillStyle = '#0e1726';
    ctx.fill();
    ctx.fillStyle = p.trim;
    ctx.fillRect(L * 0.18, -W * 0.08, L * 0.24, W * 0.16);
    return;
  }

  if (k === 'phantom' || k === 'spectre') {
    drawThrusters(ctx, [[-L * 0.82, 0, 2.0]], p.engine, p.plateDark);
    traceSymAngular(ctx, [
      [L * 1.0, 0],
      [L * 0.5, W * 0.2],
      [-L * 0.1, W * 0.98],
      [-L * 0.74, W * 0.48],
      [-L * 0.58, 0],
    ]);
    ctx.fillStyle = k === 'spectre' ? makePlateGrad(ctx, W, p) : makeHullGrad(ctx, W, p);
    ctx.fill();
    ctx.strokeStyle = p.trim;
    ctx.lineWidth = 0.7;
    ctx.stroke();
    ctx.fillStyle = p.accent;
    ctx.fillRect(L * 0.2, -W * 0.08, L * 0.26, W * 0.16);
    return;
  }

  if (k === 'reaper') {
    drawThrusters(ctx, [[-L * 0.82, W * 0.46, 2.4]], p.engine, p.plateDark);
    traceSymAngular(ctx, [
      [L * 0.9, W * 0.22],
      [L * 0.62, W * 0.78],
      [-L * 0.24, W * 0.98],
      [-L * 0.8, W * 0.72],
      [-L * 0.76, 0],
    ]);
    ctx.fillStyle = makeHullGrad(ctx, W, p);
    ctx.fill();
    ctx.strokeStyle = p.trim;
    ctx.lineWidth = 0.75;
    ctx.stroke();
    ctx.fillStyle = makePlateGrad(ctx, W, p);
    ctx.fillRect(-L * 0.22, -W * 0.26, L * 0.74, W * 0.52);
    ctx.fillStyle = p.accent;
    ctx.fillRect(L * 0.16, -2, 5, 4);
    return;
  }

  // Revenant Defender (shielded elite heavy assault fighter)
  drawThrusters(ctx, [[-L * 0.84, W * 0.36, 2.5], [-L * 0.8, 0, 2.2]], p.engine, p.plateDark);
  traceSymAngular(ctx, [
    [L * 1.0, W * 0.14],
    [L * 0.66, W * 0.48],
    [L * 0.22, W * 0.96],
    [-L * 0.48, W * 0.92],
    [-L * 0.84, W * 0.45],
    [-L * 0.78, 0],
  ]);
  ctx.fillStyle = makeHullGrad(ctx, W, p);
  ctx.fill();
  ctx.strokeStyle = '#7dd3fc';
  ctx.lineWidth = 1.0;
  ctx.stroke();
  traceSymAngular(ctx, [[L * 0.52, W * 0.18], [L * 0.08, W * 0.72], [-L * 0.44, W * 0.62], [-L * 0.3, W * 0.16]]);
  ctx.fillStyle = makePlateGrad(ctx, W, p);
  ctx.fill();
  ctx.fillStyle = '#e0f2fe';
  ctx.fillRect(L * 0.12, -W * 0.12, L * 0.26, W * 0.24);
}

export function getShipSprite(def: UnitDef): SpriteEntry {
  const existing = spriteCache.get(def.id);
  if (existing) return existing;

  const scale = def.isStarfighter ? 4 : def.shipClass === 'corvette' ? 3 : 2.5;
  const pad = 22;
  const logicalW = def.length + pad * 2;
  const logicalH = def.width + pad * 2;
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(logicalW * scale);
  canvas.height = Math.ceil(logicalH * scale);

  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.scale(scale, scale);
    ctx.translate(logicalW / 2, logicalH / 2);
    paintUnit(ctx, def);
  }

  const entry: SpriteEntry = { canvas, logicalW, logicalH, scale };
  spriteCache.set(def.id, entry);
  return entry;
}

/** Draw a live zoomed preview of any unit onto an arbitrary canvas (for Ship Gallery / Unit Info) */
export function renderShipPreview(
  canvas: HTMLCanvasElement,
  def: UnitDef,
  angle = -0.35,
  zoom = 1
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = canvas.clientWidth || canvas.width;
  const h = canvas.clientHeight || canvas.height;
  if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
  }
  ctx.save();
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, w, h);

  const bg = ctx.createRadialGradient(w * 0.5, h * 0.5, 4, w * 0.5, h * 0.5, Math.max(w, h) * 0.58);
  if (def.faction === 'thanaric') {
    bg.addColorStop(0, 'rgba(180, 62, 42, 0.2)');
    bg.addColorStop(1, 'rgba(6, 9, 15, 0)');
  } else {
    bg.addColorStop(0, 'rgba(56, 189, 248, 0.2)');
    bg.addColorStop(1, 'rgba(6, 9, 15, 0)');
  }
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = 'rgba(148, 178, 212, 0.08)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, h / 2);
  ctx.lineTo(w, h / 2);
  ctx.moveTo(w / 2, 0);
  ctx.lineTo(w / 2, h);
  ctx.stroke();

  const sprite = getShipSprite(def);
  const fit = Math.min((w * 0.78) / def.length, (h * 0.72) / def.width) * zoom;

  ctx.translate(w / 2, h / 2);
  ctx.rotate(angle);

  ctx.save();
  ctx.translate(6, 10);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
  ctx.beginPath();
  ctx.ellipse(0, 0, def.length * fit * 0.46, def.width * fit * 0.36, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.drawImage(
    sprite.canvas,
    (-sprite.logicalW * fit) / 2,
    (-sprite.logicalH * fit) / 2,
    sprite.logicalW * fit,
    sprite.logicalH * fit
  );

  ctx.restore();
}
