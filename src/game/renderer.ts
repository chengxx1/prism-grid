import { easeOutBack, easeOutCubic, JuiceSystem, ShakeSample } from './juice';
import { GEM_COLOR_IDS, GEM_PALETTES } from './shapes';
import {
  BoardCell,
  DragState,
  GamePhase,
  GemColorId,
  GhostPreview,
  GRID_SIZE,
  LayoutMetrics,
  TrayPiece,
} from './types';

interface AmbientMote {
  nx: number;
  ny: number;
  r: number;
  speedY: number;
  driftX: number;
  phase: number;
  color: string;
}

// Curated obsidian-jewel demo pattern displayed softly behind the Title overlay
const TITLE_DEMO_PATTERN: ReadonlyArray<{ r: number; c: number; color: GemColorId }> = [
  { r: 1, c: 1, color: 'cyan' },
  { r: 1, c: 2, color: 'cyan' },
  { r: 2, c: 1, color: 'cyan' },
  { r: 1, c: 5, color: 'violet' },
  { r: 1, c: 6, color: 'violet' },
  { r: 2, c: 6, color: 'violet' },
  { r: 3, c: 3, color: 'amber' },
  { r: 3, c: 4, color: 'amber' },
  { r: 4, c: 3, color: 'amber' },
  { r: 4, c: 4, color: 'amber' },
  { r: 2, c: 3, color: 'magenta' },
  { r: 3, c: 2, color: 'magenta' },
  { r: 4, c: 5, color: 'emerald' },
  { r: 5, c: 4, color: 'emerald' },
  { r: 5, c: 5, color: 'emerald' },
  { r: 5, c: 1, color: 'coral' },
  { r: 6, c: 1, color: 'coral' },
  { r: 6, c: 2, color: 'coral' },
  { r: 6, c: 5, color: 'cyan' },
  { r: 6, c: 6, color: 'magenta' },
];

export interface RenderState {
  phase: GamePhase;
  board: ReadonlyArray<ReadonlyArray<BoardCell | null>>;
  tray: ReadonlyArray<TrayPiece>;
  trayPlaceable: ReadonlyArray<boolean>;
  selectedTrayIndex: number | null;
  drag: DragState | null;
  ghost: GhostPreview | null;
  streak: number;
  elapsed: number;
  shake: ShakeSample;
  invalidShakeTime: number;
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

export class PrismRenderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private dpr = 1;
  private tileCacheSize = 0;
  private tileCacheDpr = 0;
  private gemSprites = new Map<GemColorId, HTMLCanvasElement>();
  private motes: AmbientMote[] = [];

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) {
      throw new Error('Could not acquire 2D canvas context');
    }
    this.ctx = ctx;
    this.initAmbientMotes();
  }

  private initAmbientMotes(): void {
    const colors = GEM_COLOR_IDS.map((id) => GEM_PALETTES[id].particle);
    for (let i = 0; i < 28; i++) {
      this.motes.push({
        nx: Math.random(),
        ny: Math.random(),
        r: 1.1 + Math.random() * 2.1,
        speedY: 0.008 + Math.random() * 0.015,
        driftX: (Math.random() - 0.5) * 0.012,
        phase: Math.random() * Math.PI * 2,
        color: colors[i % colors.length],
      });
    }
  }

  public resize(viewWidth: number, viewHeight: number): void {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const backingW = Math.max(1, Math.round(viewWidth * this.dpr));
    const backingH = Math.max(1, Math.round(viewHeight * this.dpr));
    if (this.canvas.width !== backingW || this.canvas.height !== backingH) {
      this.canvas.width = backingW;
      this.canvas.height = backingH;
    }
    this.canvas.style.width = `${viewWidth}px`;
    this.canvas.style.height = `${viewHeight}px`;
  }

  private ensureGemSpriteCache(cellSize: number): void {
    const px = Math.max(16, Math.round(cellSize));
    if (this.tileCacheSize === px && this.tileCacheDpr === this.dpr && this.gemSprites.size === 6) {
      return;
    }
    this.tileCacheSize = px;
    this.tileCacheDpr = this.dpr;
    this.gemSprites.clear();

    for (const id of GEM_COLOR_IDS) {
      this.gemSprites.set(id, this.bakeGemSprite(id, px, this.dpr));
    }
  }

  /**
   * Pre-bakes a razor-sharp multi-faceted crystal tile into an offscreen high-DPI canvas.
   */
  private bakeGemSprite(colorId: GemColorId, size: number, dpr: number): HTMLCanvasElement {
    const pal = GEM_PALETTES[colorId];
    const off = document.createElement('canvas');
    off.width = Math.ceil(size * dpr);
    off.height = Math.ceil(size * dpr);
    const c = off.getContext('2d')!;
    c.scale(dpr, dpr);

    const pad = Math.max(1.5, size * 0.055);
    const x = pad;
    const y = pad;
    const w = size - pad * 2;
    const h = size - pad * 2;
    const r = Math.max(4, w * 0.16);

    // Soft outer contact shadow for jewel elevation
    c.save();
    roundRectPath(c, x, y + 1.2, w, h, r);
    c.fillStyle = 'rgba(2, 4, 12, 0.55)';
    c.fill();
    c.restore();

    // Clip to outer rounded crystal perimeter
    c.save();
    roundRectPath(c, x, y, w, h, r);
    c.clip();

    // Base fill
    c.fillStyle = pal.base;
    c.fillRect(x, y, w, h);

    // Inner crown table rectangle
    const inset = w * 0.21;
    const ix = x + inset;
    const iy = y + inset;
    const iw = w - inset * 2;
    const ih = h - inset * 2;

    // 4 directional bevel trapezoids around the crown table
    // Top bevel (brightest catch-light)
    const topGrad = c.createLinearGradient(x, y, x, iy);
    topGrad.addColorStop(0, pal.bright);
    topGrad.addColorStop(1, pal.light);
    c.fillStyle = topGrad;
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x + w, y);
    c.lineTo(ix + iw, iy);
    c.lineTo(ix, iy);
    c.closePath();
    c.fill();

    // Left bevel (mid-bright illumination)
    const leftGrad = c.createLinearGradient(x, y, ix, y);
    leftGrad.addColorStop(0, pal.light);
    leftGrad.addColorStop(1, pal.base);
    c.fillStyle = leftGrad;
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(ix, iy);
    c.lineTo(ix, iy + ih);
    c.lineTo(x, y + h);
    c.closePath();
    c.fill();

    // Right bevel (rich refractive shadow)
    const rightGrad = c.createLinearGradient(ix + iw, y, x + w, y);
    rightGrad.addColorStop(0, pal.mid);
    rightGrad.addColorStop(1, pal.dark);
    c.fillStyle = rightGrad;
    c.beginPath();
    c.moveTo(x + w, y);
    c.lineTo(x + w, y + h);
    c.lineTo(ix + iw, iy + ih);
    c.lineTo(ix + iw, iy);
    c.closePath();
    c.fill();

    // Bottom bevel (deepest jewel facet)
    const botGrad = c.createLinearGradient(x, iy + ih, x, y + h);
    botGrad.addColorStop(0, pal.dark);
    botGrad.addColorStop(1, pal.deep);
    c.fillStyle = botGrad;
    c.beginPath();
    c.moveTo(ix, iy + ih);
    c.lineTo(ix + iw, iy + ih);
    c.lineTo(x + w, y + h);
    c.lineTo(x, y + h);
    c.closePath();
    c.fill();

    // Inner luminous crown table with internal fire radial gradient
    const tableGrad = c.createRadialGradient(
      ix + iw * 0.3,
      iy + ih * 0.25,
      iw * 0.05,
      ix + iw * 0.55,
      iy + ih * 0.6,
      iw * 0.92,
    );
    tableGrad.addColorStop(0, pal.bright);
    tableGrad.addColorStop(0.32, pal.light);
    tableGrad.addColorStop(0.75, pal.base);
    tableGrad.addColorStop(1, pal.mid);
    c.fillStyle = tableGrad;
    roundRectPath(c, ix, iy, iw, ih, Math.max(2, r * 0.45));
    c.fill();

    // Diagonal crystal refractive sheen across upper-left crown
    c.fillStyle = 'rgba(255, 255, 255, 0.26)';
    c.beginPath();
    c.moveTo(ix, iy);
    c.lineTo(ix + iw * 0.85, iy);
    c.lineTo(ix, iy + ih * 0.85);
    c.closePath();
    c.fill();

    // Subtle internal facet cross-glint lines
    c.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    c.lineWidth = 0.85;
    c.beginPath();
    c.moveTo(x + 2, y + 2);
    c.lineTo(ix, iy);
    c.moveTo(x + w - 2, y + 2);
    c.lineTo(ix + iw, iy);
    c.stroke();

    // Crisp inner table rim highlight
    c.strokeStyle = 'rgba(255, 255, 255, 0.44)';
    c.lineWidth = 1;
    roundRectPath(c, ix + 0.5, iy + 0.5, iw - 1, ih - 1, Math.max(2, r * 0.42));
    c.stroke();

    // Specular star-point sparkle at upper-left crown vertex
    const gx = ix + iw * 0.16;
    const gy = iy + ih * 0.16;
    const glintGrad = c.createRadialGradient(gx, gy, 0, gx, gy, iw * 0.34);
    glintGrad.addColorStop(0, 'rgba(255, 255, 255, 0.92)');
    glintGrad.addColorStop(0.35, 'rgba(255, 255, 255, 0.32)');
    glintGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    c.fillStyle = glintGrad;
    c.beginPath();
    c.arc(gx, gy, iw * 0.34, 0, Math.PI * 2);
    c.fill();

    c.restore();

    // Outer subtle luminous top-left rim edge
    c.save();
    roundRectPath(c, x + 0.5, y + 0.5, w - 1, h - 1, r);
    const rimGrad = c.createLinearGradient(x, y, x + w, y + h);
    rimGrad.addColorStop(0, 'rgba(255, 255, 255, 0.58)');
    rimGrad.addColorStop(0.45, 'rgba(255, 255, 255, 0.12)');
    rimGrad.addColorStop(1, 'rgba(0, 0, 0, 0.45)');
    c.strokeStyle = rimGrad;
    c.lineWidth = 1.1;
    c.stroke();
    c.restore();

    return off;
  }

  public render(layout: LayoutMetrics, state: RenderState, juice: JuiceSystem): void {
    const ctx = this.ctx;
    this.ensureGemSpriteCache(layout.cellSize);

    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    // 1. Deep Obsidian Jewel-Box Backdrop
    this.drawBackdrop(ctx, layout, state);

    // 2. Apply visual-only camera shake around board center (never affects hit rects!)
    const boardCenterX = layout.boardX + layout.boardSize * 0.5;
    const boardCenterY = layout.boardY + layout.boardSize * 0.5;
    const hasShake =
      Math.abs(state.shake.offsetX) > 0.05 ||
      Math.abs(state.shake.offsetY) > 0.05 ||
      Math.abs(state.shake.roll) > 0.0001;

    ctx.save();
    if (hasShake) {
      ctx.translate(boardCenterX + state.shake.offsetX, boardCenterY + state.shake.offsetY);
      ctx.rotate(state.shake.roll);
      ctx.translate(-boardCenterX, -boardCenterY);
    }

    // 3. 8x8 Obsidian Vault Frame & Sockets
    this.drawBoardFrameAndSockets(ctx, layout, state);

    // 4. Predicted Line-Clear Pre-Glow (behind placed & ghost gems)
    if (state.ghost && state.ghost.valid) {
      this.drawPredictedClearTracks(ctx, layout, state.ghost, state.tray, state.elapsed);
    }

    // 5. Board Gems (or living prismatic demo pattern on Title screen)
    if (state.phase === 'title') {
      this.drawTitleShowcaseGems(ctx, layout, state.elapsed);
    } else {
      this.drawBoardGems(ctx, layout, state);
    }

    // 6. Live Translucent Ghost Preview (with predicted line-clear shimmer on top)
    if (state.ghost && state.phase === 'playing') {
      this.drawGhostPreview(ctx, layout, state.ghost, state.tray, state.elapsed, state.invalidShakeTime);
    }

    // 7. Clearing Wave Ghosts, Prism Beams, Shockwaves & Gentle Board Flash
    this.drawClearEffects(ctx, layout, juice);

    ctx.restore(); // end shake transform

    // 8. 3-Piece Polyomino Gem Tray
    this.drawTray(ctx, layout, state);

    // 9. Active Dragged Piece (floating above board & tray with elevation shadow)
    if (state.drag && state.phase === 'playing') {
      this.drawDraggedPiece(ctx, layout, state.drag, state.tray);
    }

    // 10. Shatter Particles & Floating Score / Combo Popups (unshaken crisp foreground)
    this.drawParticles(ctx, juice);
    this.drawPopups(ctx, juice);

    ctx.restore();
  }

  private drawBackdrop(ctx: CanvasRenderingContext2D, layout: LayoutMetrics, state: RenderState): void {
    const { viewWidth: w, viewHeight: h } = layout;

    // Deep volcanic obsidian base gradient
    const bg = ctx.createRadialGradient(
      w * 0.5,
      h * 0.34,
      Math.min(w, h) * 0.06,
      w * 0.5,
      h * 0.52,
      Math.max(w, h) * 0.88,
    );
    bg.addColorStop(0, '#141933');
    bg.addColorStop(0.45, '#0b0e1e');
    bg.addColorStop(1, '#05070e');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Subtle geometric obsidian prism facets in the background
    ctx.save();
    ctx.strokeStyle = 'rgba(130, 165, 255, 0.045)';
    ctx.lineWidth = 1;
    const cx = layout.boardX + layout.boardSize * 0.5;
    const cy = layout.boardY + layout.boardSize * 0.5;
    const span = Math.max(w, h) * 0.72;
    const slowRot = state.elapsed * 0.035;
    for (let k = 0; k < 2; k++) {
      const r = span * (0.48 + k * 0.24);
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const ang = slowRot * (k === 0 ? 1 : -0.6) + (i * Math.PI) / 3;
        const px = cx + Math.cos(ang) * r;
        const py = cy + Math.sin(ang) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();
    }
    ctx.restore();

    // Dynamic prism aura behind board tinted by active piece or streak
    let auraColor = 'rgba(0, 212, 255, 0.11)';
    const activePieceIdx = state.drag?.pieceIndex ?? state.selectedTrayIndex;
    if (activePieceIdx !== null && state.tray[activePieceIdx] && !state.tray[activePieceIdx].used) {
      const pal = GEM_PALETTES[state.tray[activePieceIdx].color];
      auraColor = pal.glow.replace('0.65', '0.16').replace('0.68', '0.16');
    } else if (state.streak >= 2) {
      auraColor = 'rgba(255, 183, 3, 0.14)';
    }

    const aura = ctx.createRadialGradient(
      cx,
      cy,
      layout.boardSize * 0.15,
      cx,
      cy,
      layout.boardSize * 0.85,
    );
    aura.addColorStop(0, auraColor);
    aura.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = aura;
    ctx.fillRect(0, 0, w, h);

    // Subtle floating crystalline dust motes
    ctx.save();
    for (let i = 0; i < this.motes.length; i++) {
      const m = this.motes[i];
      const py = ((m.ny - state.elapsed * m.speedY) % 1 + 1) % 1;
      const px = ((m.nx + Math.sin(state.elapsed * 0.6 + m.phase) * 0.015 + state.elapsed * m.driftX) % 1 + 1) % 1;
      const twinkle = 0.25 + 0.55 * (0.5 + 0.5 * Math.sin(state.elapsed * 1.9 + m.phase));
      ctx.globalAlpha = twinkle * 0.26;
      ctx.fillStyle = m.color;
      ctx.beginPath();
      ctx.arc(px * w, py * h, m.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawBoardFrameAndSockets(
    ctx: CanvasRenderingContext2D,
    layout: LayoutMetrics,
    state: RenderState,
  ): void {
    const { boardX, boardY, boardSize, boardPad, cellSize } = layout;
    const fx = boardX - boardPad;
    const fy = boardY - boardPad;
    const fw = boardSize + boardPad * 2;
    const fh = boardSize + boardPad * 2;
    const outerRadius = Math.max(12, boardPad * 1.5);

    // Outer jewel-box shadow
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
    ctx.shadowBlur = 28;
    ctx.shadowOffsetY = 10;
    roundRectPath(ctx, fx, fy, fw, fh, outerRadius);
    const frameGrad = ctx.createLinearGradient(fx, fy, fx + fw, fy + fh);
    frameGrad.addColorStop(0, '#1a213d');
    frameGrad.addColorStop(0.5, '#0e1326');
    frameGrad.addColorStop(1, '#141a33');
    ctx.fillStyle = frameGrad;
    ctx.fill();
    ctx.restore();

    // Subtle inner glow perimeter (warms to gold/magenta on active streaks!)
    ctx.save();
    roundRectPath(ctx, fx + 0.75, fy + 0.75, fw - 1.5, fh - 1.5, outerRadius);
    const borderGrad = ctx.createLinearGradient(fx, fy, fx + fw, fy + fh);
    if (state.streak >= 2) {
      const pulse = 0.55 + 0.3 * Math.sin(state.elapsed * 5.0);
      borderGrad.addColorStop(0, `rgba(255, 214, 102, ${pulse})`);
      borderGrad.addColorStop(0.5, `rgba(247, 37, 133, ${pulse * 0.8})`);
      borderGrad.addColorStop(1, `rgba(0, 224, 255, ${pulse})`);
    } else {
      borderGrad.addColorStop(0, 'rgba(116, 226, 255, 0.34)');
      borderGrad.addColorStop(0.5, 'rgba(139, 92, 246, 0.22)');
      borderGrad.addColorStop(1, 'rgba(116, 226, 255, 0.28)');
    }
    ctx.strokeStyle = borderGrad;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();

    // Recessed inner obsidian well
    const wellRadius = Math.max(8, outerRadius - boardPad * 0.5);
    roundRectPath(ctx, boardX - 2, boardY - 2, boardSize + 4, boardSize + 4, wellRadius);
    ctx.fillStyle = '#070a15';
    ctx.fill();

    // 8x8 precision recessed gem sockets
    const socketGap = Math.max(2, Math.round(cellSize * 0.06));
    const socketSize = cellSize - socketGap * 2;
    const socketRad = Math.max(4, socketSize * 0.14);

    for (let r = 0; r < GRID_SIZE; r++) {
      for (let c = 0; c < GRID_SIZE; c++) {
        const sx = boardX + c * cellSize + socketGap;
        const sy = boardY + r * cellSize + socketGap;

        // Subtle 4x4 quadrant tone shift for ultra-fast spatial reading
        const quadrantAlt = ((r >> 2) + (c >> 2)) % 2 === 0;
        roundRectPath(ctx, sx, sy, socketSize, socketSize, socketRad);
        ctx.fillStyle = quadrantAlt ? '#0f1428' : '#0c1122';
        ctx.fill();

        // Top inner recess shadow & bottom faint rim catch
        ctx.strokeStyle = quadrantAlt
          ? 'rgba(130, 165, 255, 0.085)'
          : 'rgba(110, 145, 235, 0.065)';
        ctx.lineWidth = 1;
        ctx.stroke();

        // Micro central precision diamond dot
        const mx = sx + socketSize * 0.5;
        const my = sy + socketSize * 0.5;
        ctx.fillStyle = 'rgba(148, 178, 255, 0.1)';
        ctx.beginPath();
        ctx.moveTo(mx, my - 1.5);
        ctx.lineTo(mx + 1.5, my);
        ctx.lineTo(mx, my + 1.5);
        ctx.lineTo(mx - 1.5, my);
        ctx.closePath();
        ctx.fill();
      }
    }
  }

  private drawTitleShowcaseGems(
    ctx: CanvasRenderingContext2D,
    layout: LayoutMetrics,
    elapsed: number,
  ): void {
    const { boardX, boardY, cellSize } = layout;
    for (let i = 0; i < TITLE_DEMO_PATTERN.length; i++) {
      const item = TITLE_DEMO_PATTERN[i];
      const sprite = this.gemSprites.get(item.color);
      if (!sprite) continue;
      const x = boardX + item.c * cellSize;
      const y = boardY + item.r * cellSize;
      const wave = 0.94 + 0.06 * Math.sin(elapsed * 2.1 + item.r * 0.65 + item.c * 0.55);
      ctx.save();
      ctx.translate(x + cellSize * 0.5, y + cellSize * 0.5);
      ctx.scale(wave, wave);
      ctx.globalAlpha = 0.88;
      ctx.drawImage(sprite, -cellSize * 0.5, -cellSize * 0.5, cellSize, cellSize);
      ctx.restore();
    }
  }

  private drawBoardGems(
    ctx: CanvasRenderingContext2D,
    layout: LayoutMetrics,
    state: RenderState,
  ): void {
    const { boardX, boardY, cellSize } = layout;
    const clearRowSet =
      state.ghost && state.ghost.valid ? new Set(state.ghost.clearRows) : null;
    const clearColSet =
      state.ghost && state.ghost.valid ? new Set(state.ghost.clearCols) : null;
    const previewPulse = 0.5 + 0.5 * Math.sin(state.elapsed * 9.5);
    const activeColor =
      state.ghost && state.tray[state.ghost.pieceIndex]
        ? GEM_PALETTES[state.tray[state.ghost.pieceIndex].color]
        : null;

    for (let r = 0; r < GRID_SIZE; r++) {
      for (let c = 0; c < GRID_SIZE; c++) {
        const cell = state.board[r][c];
        if (!cell) continue;
        const sprite = this.gemSprites.get(cell.color);
        if (!sprite) continue;

        const cx = boardX + (c + 0.5) * cellSize;
        const cy = boardY + (r + 0.5) * cellSize;

        // Placement squash & stretch pop animation (returns strictly to 1.0!)
        let sx = 1;
        let sy = 1;
        if (cell.placedAge < 0.2) {
          const t = cell.placedAge / 0.2;
          const back = easeOutBack(t);
          sx = 1.15 - 0.15 * back;
          sy = 0.85 + 0.15 * back;
        }

        const willClear =
          (clearRowSet !== null && clearRowSet.has(r)) ||
          (clearColSet !== null && clearColSet.has(c));

        ctx.save();
        ctx.translate(cx, cy);
        if (willClear) {
          const boost = 1 + 0.045 * previewPulse;
          ctx.scale(sx * boost, sy * boost);
          ctx.shadowColor = activeColor ? activeColor.bright : '#ffffff';
          ctx.shadowBlur = 14 + 8 * previewPulse;
        } else if (sx !== 1 || sy !== 1) {
          ctx.scale(sx, sy);
        }

        ctx.drawImage(sprite, -cellSize * 0.5, -cellSize * 0.5, cellSize, cellSize);

        // Luminous predictive highlight tint when this cell is part of a would-be-cleared line
        if (willClear) {
          const pad = Math.max(1.5, cellSize * 0.06);
          roundRectPath(
            ctx,
            -cellSize * 0.5 + pad,
            -cellSize * 0.5 + pad,
            cellSize - pad * 2,
            cellSize - pad * 2,
            Math.max(4, cellSize * 0.15),
          );
          ctx.fillStyle = `rgba(255, 255, 255, ${0.18 + 0.22 * previewPulse})`;
          ctx.fill();
          ctx.strokeStyle = activeColor ? activeColor.bright : '#ffffff';
          ctx.lineWidth = 1.6;
          ctx.stroke();
        } else {
          // Subtle living crystal glint wave every ~6 seconds per tile
          const shimmerCycle = (state.elapsed * 0.45 + cell.phase) % 5.5;
          if (shimmerCycle < 0.38) {
            const p = shimmerCycle / 0.38;
            const alpha = Math.sin(p * Math.PI) * 0.28;
            ctx.fillStyle = `rgba(255, 255, 255, ${alpha})`;
            ctx.beginPath();
            ctx.arc(-cellSize * 0.14, -cellSize * 0.14, cellSize * 0.13, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        ctx.restore();
      }
    }
  }

  private drawPredictedClearTracks(
    ctx: CanvasRenderingContext2D,
    layout: LayoutMetrics,
    ghost: GhostPreview,
    tray: ReadonlyArray<TrayPiece>,
    elapsed: number,
  ): void {
    if (ghost.clearRows.length === 0 && ghost.clearCols.length === 0) return;
    const piece = tray[ghost.pieceIndex];
    if (!piece) return;
    const pal = GEM_PALETTES[piece.color];
    const pulse = 0.55 + 0.45 * Math.sin(elapsed * 9.5);
    const { boardX, boardY, boardSize, cellSize } = layout;

    ctx.save();
    for (const r of ghost.clearRows) {
      const y = boardY + r * cellSize + 1.5;
      roundRectPath(ctx, boardX + 1.5, y, boardSize - 3, cellSize - 3, Math.max(6, cellSize * 0.15));
      ctx.fillStyle = pal.glow.replace(/[\d.]+\)$/, `${0.2 + 0.16 * pulse})`);
      ctx.fill();
      ctx.strokeStyle = pal.bright;
      ctx.globalAlpha = 0.55 + 0.35 * pulse;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    for (const c of ghost.clearCols) {
      const x = boardX + c * cellSize + 1.5;
      roundRectPath(ctx, x, boardY + 1.5, cellSize - 3, boardSize - 3, Math.max(6, cellSize * 0.15));
      ctx.fillStyle = pal.glow.replace(/[\d.]+\)$/, `${0.2 + 0.16 * pulse})`);
      ctx.fill();
      ctx.strokeStyle = pal.bright;
      ctx.globalAlpha = 0.55 + 0.35 * pulse;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }

  private drawGhostPreview(
    ctx: CanvasRenderingContext2D,
    layout: LayoutMetrics,
    ghost: GhostPreview,
    tray: ReadonlyArray<TrayPiece>,
    elapsed: number,
    invalidShakeTime: number,
  ): void {
    const piece = tray[ghost.pieceIndex];
    if (!piece || piece.used) return;
    const pal = GEM_PALETTES[piece.color];
    const sprite = this.gemSprites.get(piece.color);
    const { boardX, boardY, cellSize } = layout;
    const pulse = 0.5 + 0.5 * Math.sin(elapsed * 7.5);
    const shakeX = invalidShakeTime > 0 ? Math.sin(invalidShakeTime * 68) * 5 * (invalidShakeTime / 0.22) : 0;

    ctx.save();
    for (let i = 0; i < piece.shape.cells.length; i++) {
      const cell = piece.shape.cells[i];
      const r = ghost.anchorR + cell.r;
      const c = ghost.anchorC + cell.c;
      if (r < 0 || r >= GRID_SIZE || c < 0 || c >= GRID_SIZE) continue;

      const x = boardX + c * cellSize + shakeX;
      const y = boardY + r * cellSize;
      const pad = Math.max(2, cellSize * 0.06);

      if (ghost.valid) {
        if (sprite) {
          ctx.globalAlpha = 0.44 + 0.14 * pulse;
          ctx.drawImage(sprite, x, y, cellSize, cellSize);
        }
        ctx.globalAlpha = 0.85;
        roundRectPath(
          ctx,
          x + pad,
          y + pad,
          cellSize - pad * 2,
          cellSize - pad * 2,
          Math.max(4, cellSize * 0.15),
        );
        ctx.strokeStyle =
          ghost.clearRows.length > 0 || ghost.clearCols.length > 0 ? '#ffffff' : pal.bright;
        ctx.lineWidth = ghost.clearRows.length > 0 || ghost.clearCols.length > 0 ? 2.2 : 1.6;
        ctx.stroke();
      } else {
        ctx.globalAlpha = 0.72;
        roundRectPath(
          ctx,
          x + pad,
          y + pad,
          cellSize - pad * 2,
          cellSize - pad * 2,
          Math.max(4, cellSize * 0.15),
        );
        ctx.fillStyle = 'rgba(255, 76, 97, 0.22)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 118, 134, 0.85)';
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  private drawClearEffects(
    ctx: CanvasRenderingContext2D,
    layout: LayoutMetrics,
    juice: JuiceSystem,
  ): void {
    const { boardX, boardY, boardSize, cellSize } = layout;

    // 1. Clearing cell shatter wave ghosts
    for (let i = 0; i < juice.clearingCells.length; i++) {
      const item = juice.clearingCells[i];
      if (item.age < item.delay) {
        // Still waiting for cascade wave -> hold gleaming bright crystal!
        const sprite = this.gemSprites.get(item.color);
        if (sprite) {
          const x = boardX + item.c * cellSize;
          const y = boardY + item.r * cellSize;
          ctx.save();
          ctx.drawImage(sprite, x, y, cellSize, cellSize);
          ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
          roundRectPath(ctx, x + 2, y + 2, cellSize - 4, cellSize - 4, cellSize * 0.15);
          ctx.fill();
          ctx.restore();
        }
        continue;
      }

      const t = Math.min(1, (item.age - item.delay) / item.life);
      const pal = GEM_PALETTES[item.color];
      const cx = boardX + (item.c + 0.5) * cellSize;
      const cy = boardY + (item.r + 0.5) * cellSize;
      // Pop slightly outward then implode into radiant diamond spark
      const scale = t < 0.25 ? 1 + (t / 0.25) * 0.16 : 1.16 * (1 - easeOutCubic((t - 0.25) / 0.75));
      const alpha = 1 - t;

      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(Math.max(0.01, scale), Math.max(0.01, scale));
      ctx.globalAlpha = alpha;
      const sprite = this.gemSprites.get(item.color);
      if (sprite) {
        ctx.drawImage(sprite, -cellSize * 0.5, -cellSize * 0.5, cellSize, cellSize);
      }
      ctx.fillStyle = pal.bright;
      ctx.globalAlpha = alpha * 0.75;
      roundRectPath(
        ctx,
        -cellSize * 0.44,
        -cellSize * 0.44,
        cellSize * 0.88,
        cellSize * 0.88,
        cellSize * 0.15,
      );
      ctx.fill();
      ctx.restore();
    }

    // 2. Luminous row/col energy beams
    for (let i = 0; i < juice.beams.length; i++) {
      const b = juice.beams[i];
      const t = Math.min(1, b.age / b.life);
      const alpha = (1 - t) * (1 - t);
      const thickness = cellSize * (0.82 * (1 - t * 0.65));

      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = alpha * 0.72;
      if (b.orientation === 'row') {
        const cy = boardY + (b.index + 0.5) * cellSize;
        const grad = ctx.createLinearGradient(boardX, cy - thickness * 0.5, boardX, cy + thickness * 0.5);
        grad.addColorStop(0, 'rgba(255,255,255,0)');
        grad.addColorStop(0.5, b.color);
        grad.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = grad;
        ctx.fillRect(boardX - 6, cy - thickness * 0.5, boardSize + 12, thickness);
      } else {
        const cx = boardX + (b.index + 0.5) * cellSize;
        const grad = ctx.createLinearGradient(cx - thickness * 0.5, boardY, cx + thickness * 0.5, boardY);
        grad.addColorStop(0, 'rgba(255,255,255,0)');
        grad.addColorStop(0.5, b.color);
        grad.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = grad;
        ctx.fillRect(cx - thickness * 0.5, boardY - 6, thickness, boardSize + 12);
      }
      ctx.restore();
    }

    // 3. Expanding prism shockwave rings
    for (let i = 0; i < juice.shockwaves.length; i++) {
      const s = juice.shockwaves[i];
      const t = Math.min(1, s.age / s.life);
      const rad = easeOutCubic(t) * s.maxRadius;
      ctx.save();
      ctx.globalAlpha = (1 - t) * 0.75;
      ctx.strokeStyle = s.color;
      ctx.lineWidth = Math.max(1.2, 4.5 * (1 - t));
      ctx.beginPath();
      ctx.arc(s.x, s.y, rad, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 4. Subtle tinted board flash (WCAG safe)
    const flash = juice.getBoardFlash();
    if (flash.alpha > 0.005) {
      ctx.save();
      roundRectPath(ctx, boardX, boardY, boardSize, boardSize, 10);
      ctx.fillStyle = flash.color;
      ctx.globalAlpha = flash.alpha;
      ctx.fill();
      ctx.restore();
    }
  }

  private drawTray(ctx: CanvasRenderingContext2D, layout: LayoutMetrics, state: RenderState): void {
    const { trayX, trayY, trayWidth, trayHeight, slotRects, trayCellSize } = layout;

    // Tray container obsidian bar
    ctx.save();
    roundRectPath(ctx, trayX, trayY, trayWidth, trayHeight, 16);
    const trayGrad = ctx.createLinearGradient(trayX, trayY, trayX, trayY + trayHeight);
    trayGrad.addColorStop(0, 'rgba(18, 24, 48, 0.88)');
    trayGrad.addColorStop(1, 'rgba(9, 12, 26, 0.94)');
    ctx.fillStyle = trayGrad;
    ctx.fill();
    ctx.strokeStyle = 'rgba(128, 170, 255, 0.2)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.restore();

    for (let i = 0; i < slotRects.length; i++) {
      const slot = slotRects[i];
      const piece = state.tray[i];
      const isSelected = state.selectedTrayIndex === i && piece && !piece.used;
      const isDragged = state.drag?.pieceIndex === i;
      const isPlaceable = state.trayPlaceable[i] ?? true;

      // Pedestal slot well
      ctx.save();
      roundRectPath(ctx, slot.x, slot.y, slot.w, slot.h, 12);
      if (isSelected) {
        const pal = GEM_PALETTES[piece.color];
        ctx.fillStyle = 'rgba(26, 36, 68, 0.86)';
        ctx.fill();
        ctx.shadowColor = pal.glow;
        ctx.shadowBlur = 16;
        ctx.strokeStyle = pal.bright;
        ctx.lineWidth = 2;
        ctx.stroke();
      } else {
        ctx.fillStyle = 'rgba(8, 11, 23, 0.72)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(120, 152, 230, 0.12)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      ctx.restore();

      // Subtle slot number keycap badge (1 / 2 / 3) on desktop landscape
      if (layout.mode === 'landscape') {
        ctx.save();
        ctx.font = '600 10px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
        ctx.fillStyle = isSelected ? 'rgba(255, 255, 255, 0.85)' : 'rgba(155, 176, 224, 0.36)';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillText(String(i + 1), slot.x + 8, slot.y + 6);
        ctx.restore();
      }

      if (!piece || piece.used || isDragged) continue;

      // Fit piece cleanly inside slot bounds
      const maxCellW = (slot.w - 22) / Math.max(1, piece.shape.width);
      const maxCellH = (slot.h - 22) / Math.max(1, piece.shape.height);
      const baseCell = Math.min(trayCellSize, maxCellW, maxCellH);

      let drawCx = slot.cx;
      let drawCy = slot.cy;
      let cellPx = baseCell;

      // Return-to-tray spring animation after a cancelled drag
      if (piece.returnAnim && piece.returnAnim.active) {
        const t = easeOutCubic(Math.min(1, piece.returnAnim.elapsed / piece.returnAnim.duration));
        drawCx = piece.returnAnim.fromX + (slot.cx - piece.returnAnim.fromX) * t;
        drawCy = piece.returnAnim.fromY + (slot.cy - piece.returnAnim.fromY) * t;
        cellPx = piece.returnAnim.fromScale + (baseCell - piece.returnAnim.fromScale) * t;
      } else {
        // Deal pop-in animation
        const dealScale = piece.dealAnim < 1 ? easeOutBack(piece.dealAnim) : 1;
        // Selected subtle float lift
        const selectFloat = isSelected ? -3.5 + Math.sin(state.elapsed * 5.2) * 1.6 : 0;
        const selectScale = isSelected ? 1.09 : 1;
        drawCy += selectFloat;
        cellPx = baseCell * dealScale * selectScale;
      }

      const alpha = isPlaceable ? 1 : 0.42;
      this.drawPolyominoCentered(ctx, piece, drawCx, drawCy, cellPx, alpha, isSelected);
    }
  }

  private drawDraggedPiece(
    ctx: CanvasRenderingContext2D,
    layout: LayoutMetrics,
    drag: DragState,
    tray: ReadonlyArray<TrayPiece>,
  ): void {
    const piece = tray[drag.pieceIndex];
    if (!piece || piece.used) return;

    const t = easeOutBack(Math.min(1, drag.pickupProgress));
    const startScale = layout.trayCellSize;
    const targetScale = layout.cellSize * 0.98;
    const cellPx = startScale + (targetScale - startScale) * Math.min(1.06, t);

    const drawX = drag.currentX;
    const drawY = drag.currentY + drag.liftOffsetY;

    // Elevated drop shadow underneath dragged piece
    ctx.save();
    ctx.globalAlpha = 0.35;
    const totalW = piece.shape.width * cellPx;
    const totalH = piece.shape.height * cellPx;
    const ox = drawX - totalW * 0.5;
    const oy = drawY - totalH * 0.5;
    ctx.fillStyle = '#02040a';
    for (let i = 0; i < piece.shape.cells.length; i++) {
      const c = piece.shape.cells[i];
      roundRectPath(
        ctx,
        ox + c.c * cellPx + 3,
        oy + c.r * cellPx + 10,
        cellPx - 4,
        cellPx - 4,
        Math.max(4, cellPx * 0.16),
      );
      ctx.fill();
    }
    ctx.restore();

    this.drawPolyominoCentered(ctx, piece, drawX, drawY, cellPx, 0.98, true);
  }

  private drawPolyominoCentered(
    ctx: CanvasRenderingContext2D,
    piece: TrayPiece,
    cx: number,
    cy: number,
    cellPx: number,
    alpha: number,
    glow: boolean,
  ): void {
    if (cellPx <= 1) return;
    const sprite = this.gemSprites.get(piece.color);
    if (!sprite) return;
    const pal = GEM_PALETTES[piece.color];

    const totalW = piece.shape.width * cellPx;
    const totalH = piece.shape.height * cellPx;
    const ox = cx - totalW * 0.5;
    const oy = cy - totalH * 0.5;

    ctx.save();
    ctx.globalAlpha = alpha;
    if (glow) {
      ctx.shadowColor = pal.glow;
      ctx.shadowBlur = 14;
    }
    for (let i = 0; i < piece.shape.cells.length; i++) {
      const cell = piece.shape.cells[i];
      ctx.drawImage(sprite, ox + cell.c * cellPx, oy + cell.r * cellPx, cellPx, cellPx);
    }
    ctx.restore();
  }

  private drawParticles(ctx: CanvasRenderingContext2D, juice: JuiceSystem): void {
    if (juice.particles.length === 0) return;
    ctx.save();
    for (let i = 0; i < juice.particles.length; i++) {
      const p = juice.particles[i];
      const t = Math.min(1, p.age / p.life);
      const alpha = (1 - t) * (1 - t * 0.4);
      const s = p.size * (1 - t * 0.45);

      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rotation);
      ctx.globalAlpha = alpha;

      if (p.kind === 'shard') {
        // Faceted diamond crystal shard
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.moveTo(0, -s);
        ctx.lineTo(s * 0.68, 0);
        ctx.lineTo(0, s);
        ctx.lineTo(-s * 0.68, 0);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = p.highlight;
        ctx.beginPath();
        ctx.moveTo(0, -s);
        ctx.lineTo(s * 0.68, 0);
        ctx.lineTo(0, -s * 0.1);
        ctx.closePath();
        ctx.fill();
      } else {
        // Luminous star spark
        ctx.fillStyle = p.highlight;
        ctx.beginPath();
        ctx.arc(0, 0, Math.max(1, s * 0.6), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
    ctx.restore();
  }

  private drawPopups(ctx: CanvasRenderingContext2D, juice: JuiceSystem): void {
    if (juice.popups.length === 0) return;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (let i = 0; i < juice.popups.length; i++) {
      const pop = juice.popups[i];
      const t = Math.min(1, pop.age / pop.life);
      const popScale = t < 0.2 ? easeOutBack(t / 0.2) * pop.scale : pop.scale;
      const rise = easeOutCubic(t) * 48;
      const alpha = t < 0.72 ? 1 : Math.max(0, 1 - (t - 0.72) / 0.28);

      ctx.save();
      ctx.translate(pop.x, pop.y - rise);
      ctx.scale(popScale, popScale);
      ctx.globalAlpha = alpha;

      // Main score delta
      ctx.font = '800 26px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 5;
      ctx.strokeStyle = 'rgba(5, 8, 18, 0.9)';
      ctx.strokeText(pop.text, 0, 0);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, 0, 0);

      // Optional combo/streak callout label below score
      if (pop.subtext) {
        ctx.font = '800 13px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
        ctx.lineWidth = 4;
        ctx.strokeStyle = 'rgba(5, 8, 18, 0.92)';
        ctx.strokeText(pop.subtext, 0, 22);
        ctx.fillStyle = '#ffffff';
        ctx.fillText(pop.subtext, 0, 22);
      }

      ctx.restore();
    }
    ctx.restore();
  }
}
