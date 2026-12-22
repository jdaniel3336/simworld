// RuneScape-style view: isometric tile grid, camera follows the character from behind and above.
import { elevationAt, lightAt } from './sim.js';

const TW = 56;   // tile width on screen
const TH = 28;   // tile height on screen
const EL = 9;    // pixels per elevation step

// Convert world tile coords to screen pixels (before camera offset).
export function project(x, y, elevation = 0) {
  return {
    sx: (x - y) * (TW / 2),
    sy: (x + y) * (TH / 2) - elevation * EL,
  };
}

function grassColor(x, y, elevation) {
  const n = ((x * 73856093) ^ (y * 19349663)) & 15;
  const base = 96 + n;
  const lift = elevation * 4;
  return `rgb(${base - 40 + lift}, ${base + 40 + lift}, ${base - 50 + lift})`;
}

function drawDiamond(ctx, sx, sy, fill, edge) {
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.lineTo(sx + TW / 2, sy + TH / 2);
  ctx.lineTo(sx, sy + TH);
  ctx.lineTo(sx - TW / 2, sy + TH / 2);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (edge) {
    ctx.strokeStyle = edge;
    ctx.lineWidth = 1;
    ctx.stroke();
  }
}

function drawTree(ctx, sx, sy) {
  ctx.fillStyle = '#5a3b1e';
  ctx.fillRect(sx - 3, sy - 22, 6, 22);
  ctx.beginPath();
  ctx.fillStyle = '#2e6b2a';
  ctx.arc(sx, sy - 34, 16, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#3f8a37';
  ctx.beginPath();
  ctx.arc(sx - 4, sy - 51, 9, 0, Math.PI * 2);
  ctx.fill();
}

function drawRock(ctx, sx, sy) {
  ctx.fillStyle = '#7d7d80';
  ctx.beginPath();
  ctx.ellipse(sx, sy + 6, 12, 8, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#9a9aa0';
  ctx.beginPath();
  ctx.ellipse(sx - 2, sy + 4, 6, 4, 0, 0, Math.PI * 2);
  ctx.fill();
}

function drawStandingStone(ctx, sx, sy) {
  ctx.fillStyle = '#b7b6a2';
  ctx.beginPath();
  ctx.moveTo(sx - 10, sy + 5);
  ctx.lineTo(sx - 8, sy - 44);
  ctx.lineTo(sx + 3, sy - 51);
  ctx.lineTo(sx + 11, sy - 42);
  ctx.lineTo(sx + 9, sy + 5);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#666b5e';
  ctx.stroke();
  ctx.fillStyle = '#6b8058';
  ctx.fillRect(sx - 8, sy - 3, 16, 6);
}

// A wall block: a box on the tile, with its top face at height h.
function drawWall(ctx, sx, sy) {
  const h = 16;
  ctx.fillStyle = '#5a3c20';
  ctx.beginPath();
  ctx.moveTo(sx - TW / 2, sy + TH / 2 - h);
  ctx.lineTo(sx, sy + TH - h);
  ctx.lineTo(sx, sy + TH);
  ctx.lineTo(sx - TW / 2, sy + TH / 2);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#7a5530';
  ctx.beginPath();
  ctx.moveTo(sx + TW / 2, sy + TH / 2 - h);
  ctx.lineTo(sx, sy + TH - h);
  ctx.lineTo(sx, sy + TH);
  ctx.lineTo(sx + TW / 2, sy + TH / 2);
  ctx.closePath();
  ctx.fill();
  drawDiamond(ctx, sx, sy - h, '#8c6a3d');
}

// The doorway: a dark panel when shut, an open black gap when open.
function drawDoor(ctx, sx, sy, open) {
  drawDiamond(ctx, sx, sy - 16, open ? '#120c06' : '#4a2f16');
}

function drawCabin(ctx, sx, sy) {
  // Walls
  ctx.fillStyle = '#7a4f2a';
  ctx.fillRect(sx - 22, sy - 30, 44, 30);
  ctx.strokeStyle = '#4e3017';
  ctx.strokeRect(sx - 22, sy - 30, 44, 30);
  // Log lines
  ctx.strokeStyle = '#5c3a1d';
  for (let i = 1; i < 4; i++) {
    ctx.beginPath();
    ctx.moveTo(sx - 22, sy - 30 + i * 7.5);
    ctx.lineTo(sx + 22, sy - 30 + i * 7.5);
    ctx.stroke();
  }
  // Roof
  ctx.fillStyle = '#4a2f18';
  ctx.beginPath();
  ctx.moveTo(sx - 28, sy - 28);
  ctx.lineTo(sx, sy - 50);
  ctx.lineTo(sx + 28, sy - 28);
  ctx.closePath();
  ctx.fill();
  // Door
  ctx.fillStyle = '#2b1a0c';
  ctx.fillRect(sx - 5, sy - 16, 10, 16);
}

function drawCharacter(ctx, sx, sy, moving) {
  const bob = moving ? Math.sin(performance.now() / 90) * 1.5 : 0;
  // Shadow
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.beginPath();
  ctx.ellipse(sx, sy + 2, 8, 4, 0, 0, Math.PI * 2);
  ctx.fill();
  // Body
  ctx.fillStyle = '#3b5b8c';
  ctx.fillRect(sx - 6, sy - 24 + bob, 12, 16);
  // Legs
  ctx.fillStyle = '#2a2a33';
  ctx.fillRect(sx - 5, sy - 9, 4, 9);
  ctx.fillRect(sx + 1, sy - 9, 4, 9);
  // Head
  ctx.fillStyle = '#e2b48a';
  ctx.beginPath();
  ctx.arc(sx, sy - 30 + bob, 6, 0, Math.PI * 2);
  ctx.fill();
  // Hair
  ctx.fillStyle = '#3a2a1a';
  ctx.beginPath();
  ctx.arc(sx, sy - 33 + bob, 6, Math.PI, 0);
  ctx.fill();
}

function wrapText(ctx, text, maxWidth) {
  const words = text.split(' ');
  const lines = [];
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = w;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function drawThought(ctx, sx, sy, text) {
  ctx.font = '12px system-ui, sans-serif';
  const lines = wrapText(ctx, text, 220);
  const w = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 14;
  const h = lines.length * 15 + 10;
  const x = sx - w / 2;
  const y = sy - 70 - h;
  ctx.fillStyle = 'rgba(20,20,28,0.85)';
  ctx.strokeStyle = '#c9b77a';
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 8);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#f0e6c8';
  lines.forEach((l, i) => ctx.fillText(l, x + 7, y + 17 + i * 15));
}

// Main draw. `view` = { canvas, ctx, cameraX, cameraY } computed from the character.
export function render(sim, ctx, canvas, ui = {}) {
  const c = sim.character;
  const world = sim.world;
  const cam = project(c.x, c.y, world.tiles[c.y][c.x].elevation);
  const ox = canvas.width / 2 - cam.sx;
  const oy = canvas.height / 2 - cam.sy;

  ctx.fillStyle = '#0b1a12';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.save();
  ctx.translate(ox, oy);

  // Visible tile range (generous margin).
  const R = 16;
  const tiles = [];
  for (let y = Math.max(0, c.y - R); y <= Math.min(world.size - 1, c.y + R); y++) {
    for (let x = Math.max(0, c.x - R); x <= Math.min(world.size - 1, c.x + R); x++) {
      tiles.push({ x, y, elevation: world.tiles[y][x].elevation });
    }
  }
  tiles.sort((a, b) => (a.x + a.y) - (b.x + b.y));
  const stone = world.objects.find((o) => o.id === 'standing-stone');
  for (const t of tiles) {
    const { sx, sy } = project(t.x, t.y, t.elevation);
    const fill = stone && Math.abs(t.x - stone.x) <= 1 && Math.abs(t.y - stone.y) <= 1 ? '#839266' : grassColor(t.x, t.y, t.elevation);
    // Elevation side walls where the tile is higher than its south neighbour
    drawDiamond(ctx, sx, sy, fill, 'rgba(0,0,0,0.12)');
    if (t.elevation > 0) {
      const down = (world.tiles[t.y + 1]?.[t.x]?.elevation ?? 0);
      const drop = t.elevation - down;
      if (drop > 0) {
        ctx.fillStyle = '#4a3a22';
        ctx.fillRect(sx - TW / 2, sy + TH / 2, TW / 2, drop * EL);
        ctx.fillRect(sx, sy + TH, TW / 2, drop * EL);
      }
    }
  }

  // Objects and character, sorted back to front.
  const drawables = [];
  for (const o of world.objects) {
    drawables.push({ depth: o.x + o.y, draw: () => {
      const { sx, sy } = project(o.x, o.y, world.tiles[o.y][o.x].elevation);
      const cy = sy + TH / 2;
      if (o.kind === 'tree') drawTree(ctx, sx, cy);
      else if (o.kind === 'rock') drawRock(ctx, sx, cy);
      else if (o.kind === 'standing stone') drawStandingStone(ctx, sx, cy);
      else if (o.kind === 'cabin') drawCabin(ctx, sx, cy);
      else if (o.kind === 'wall') drawWall(ctx, sx, cy);
      else if (o.kind === 'door') drawDoor(ctx, sx, cy, o.open);
    } });
  }
  drawables.push({ depth: c.x + c.y + 0.5, draw: () => {
    const cy = cam.sy + TH / 2;
    drawCharacter(ctx, cam.sx, cy, sim.character.path.length > 0);
  } });
  drawables.sort((a, b) => a.depth - b.depth);
  for (const d of drawables) d.draw();

  // Focus line from character to focused object.
  if (c.focus) {
    const obj = world.objects.find((o) => o.id === c.focus.objectId);
    if (obj) {
      const p = project(obj.x, obj.y, world.tiles[obj.y][obj.x].elevation);
      ctx.strokeStyle = 'rgba(255,220,120,0.7)';
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(cam.sx, cam.sy - 20);
      ctx.lineTo(p.sx, p.sy + TH / 2 - 10);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  if (ui.thought) drawThought(ctx, cam.sx, cam.sy + TH / 2, ui.thought);
  ctx.restore();

  // Night: darken the scene by the simulation's clock. The HUD below stays bright.
  const dark = 1 - lightAt(sim.tick);
  if (dark > 0.02) {
    ctx.fillStyle = `rgba(5, 10, 40, ${(dark * 0.6).toFixed(3)})`;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }

  // HUD: awareness of the focused object
  if (c.focus) {
    const obj = world.objects.find((o) => o.id === c.focus.objectId);
    if (obj) {
      const rows = Object.entries(obj.awareness);
      const x = 12, y = canvas.height - 16 - rows.length * 18 - 18;
      ctx.fillStyle = 'rgba(10,10,14,0.75)';
      ctx.fillRect(x, y, 200, rows.length * 18 + 22);
      ctx.fillStyle = '#f0e6c8';
      ctx.font = '12px system-ui, sans-serif';
      ctx.fillText(`Focus: ${obj.kind}`, x + 8, y + 14);
      rows.forEach(([k, v], i) => {
        const by = y + 22 + i * 18;
        ctx.fillStyle = '#333';
        ctx.fillRect(x + 80, by, 110, 10);
        ctx.fillStyle = '#e0b84a';
        ctx.fillRect(x + 80, by, 110 * v, 10);
        ctx.fillStyle = '#f0e6c8';
        ctx.fillText(k, x + 8, by + 9);
      });
    }
  }
}

export { elevationAt };
