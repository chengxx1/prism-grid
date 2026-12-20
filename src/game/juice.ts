import { GEM_PALETTES } from './shapes';
import { GemColorId } from './types';

export type FeedbackTier = 'small' | 'medium' | 'large';

export interface ShatterParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  rotation: number;
  vRot: number;
  color: string;
  highlight: string;
  age: number;
  life: number;
  kind: 'shard' | 'spark';
}

export interface ClearBeam {
  orientation: 'row' | 'col';
  index: number;
  color: string;
  age: number;
  life: number;
}

export interface ShockwaveRing {
  x: number;
  y: number;
  maxRadius: number;
  color: string;
  age: number;
  life: number;
}

export interface ClearingCellGhost {
  r: number;
  c: number;
  color: GemColorId;
  delay: number;
  age: number;
  life: number;
}

export interface FloatingPopup {
  x: number;
  y: number;
  text: string;
  subtext?: string;
  color: string;
  scale: number;
  age: number;
  life: number;
}

export interface ShakeSample {
  offsetX: number;
  offsetY: number;
  roll: number;
}

/**
 * Easing helpers (ease-out back for pops, ease-out cubic for settling).
 */
export function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  const x = Math.max(0, Math.min(1, t)) - 1;
  return 1 + c3 * x * x * x + c1 * x * x;
}

export function easeOutCubic(t: number): number {
  const x = 1 - Math.max(0, Math.min(1, t));
  return 1 - x * x * x;
}

/**
 * Manages tiered game-feel feedback following game-feel best practices:
 * - Trauma^2 decaying screen shake in real time (survives hit-stop cleanly).
 * - Single-owner real-time hit-stop that survives overlapping events.
 * - Crystal shatter particles, beams, shockwaves, clearing cascades, floating popups.
 * - Accessibility reduced-motion mode (replaces shake & bright flash cleanly).
 */
export class JuiceSystem {
  public particles: ShatterParticle[] = [];
  public beams: ClearBeam[] = [];
  public shockwaves: ShockwaveRing[] = [];
  public clearingCells: ClearingCellGhost[] = [];
  public popups: FloatingPopup[] = [];

  private trauma = 0;
  private shakeClock = 0;
  private readonly traumaDecay = 2.15;
  private readonly maxOffsetX = 11;
  private readonly maxOffsetY = 8;
  private readonly maxRoll = 0.014;

  // Single-owner real-time hit-stop
  private hitStopUntilMs = 0;
  private hitStopSlowScale = 0.06;

  // Gentle prism flash tint (WCAG safe: low peak alpha, slow decay)
  private boardFlashAlpha = 0;
  private boardFlashColor = '#ffffff';

  public reducedMotion = false;

  constructor() {
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      try {
        this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      } catch {
        this.reducedMotion = false;
      }
    }
  }

  public reset(): void {
    this.particles.length = 0;
    this.beams.length = 0;
    this.shockwaves.length = 0;
    this.clearingCells.length = 0;
    this.popups.length = 0;
    this.trauma = 0;
    this.hitStopUntilMs = 0;
    this.boardFlashAlpha = 0;
  }

  public addTrauma(amount: number): void {
    if (this.reducedMotion) return;
    this.trauma = Math.min(1, this.trauma + Math.max(0, amount));
  }

  public triggerHitStop(durationSec: number, slowScale = 0.06): void {
    if (this.reducedMotion || durationSec <= 0) return;
    const now = performance.now();
    const targetUntil = now + durationSec * 1000;
    // Share one deadline so overlapping hits extend rather than cut short
    this.hitStopUntilMs = Math.max(this.hitStopUntilMs, targetUntil);
    this.hitStopSlowScale = Math.max(0, Math.min(0.4, slowScale));
  }

  public getTimeScale(nowMs: number): number {
    if (this.hitStopUntilMs > 0) {
      if (nowMs >= this.hitStopUntilMs) {
        this.hitStopUntilMs = 0;
        return 1.0;
      }
      return this.hitStopSlowScale;
    }
    return 1.0;
  }

  public triggerBoardFlash(color: string, alpha: number): void {
    // Keep flash strictly gentle & reduced-motion friendly
    const capped = this.reducedMotion ? Math.min(0.1, alpha * 0.35) : Math.min(0.24, alpha);
    this.boardFlashColor = color;
    this.boardFlashAlpha = Math.max(this.boardFlashAlpha, capped);
  }

  public getBoardFlash(): { color: string; alpha: number } {
    return { color: this.boardFlashColor, alpha: this.boardFlashAlpha };
  }

  public triggerPlacementFeedback(
    cellsScreenPos: Array<{ x: number; y: number }>,
    colorId: GemColorId,
    cellSize: number,
  ): void {
    const pal = GEM_PALETTES[colorId];
    this.addTrauma(0.11);

    // Subtle crystal sparkle motes around placed piece
    const count = Math.min(10, Math.max(3, cellsScreenPos.length + 2));
    for (let i = 0; i < count; i++) {
      const origin = cellsScreenPos[i % cellsScreenPos.length];
      const angle = Math.random() * Math.PI * 2;
      const speed = 28 + Math.random() * 68;
      this.particles.push({
        x: origin.x + (Math.random() - 0.5) * cellSize * 0.65,
        y: origin.y + (Math.random() - 0.5) * cellSize * 0.65,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 18,
        size: 2.2 + Math.random() * 2.8,
        rotation: Math.random() * Math.PI,
        vRot: (Math.random() - 0.5) * 6,
        color: pal.particle,
        highlight: pal.bright,
        age: 0,
        life: 0.28 + Math.random() * 0.2,
        kind: 'spark',
      });
    }
  }

  public triggerLineClearFeedback(params: {
    clearRows: number[];
    clearCols: number[];
    clearedCells: Array<{ r: number; c: number; color: GemColorId; x: number; y: number }>;
    accentColor: GemColorId;
    points: number;
    streak: number;
    allClear: boolean;
    cellSize: number;
    boardCenterX: number;
    boardCenterY: number;
  }): void {
    const {
      clearRows,
      clearCols,
      clearedCells,
      accentColor,
      points,
      streak,
      allClear,
      cellSize,
      boardCenterX,
      boardCenterY,
    } = params;

    const lineCount = clearRows.length + clearCols.length;
    const tier: FeedbackTier =
      allClear || lineCount >= 2 || streak >= 3 ? 'large' : 'medium';

    // Tiered trauma & hit-stop
    if (tier === 'large') {
      const traumaAmt = allClear ? 0.95 : Math.min(0.92, 0.52 + lineCount * 0.16 + streak * 0.05);
      this.addTrauma(traumaAmt);
      this.triggerHitStop(allClear ? 0.11 : Math.min(0.105, 0.055 + lineCount * 0.015), 0.05);
    } else {
      this.addTrauma(0.36);
      this.triggerHitStop(0.042, 0.08);
    }

    const pal = GEM_PALETTES[accentColor];
    this.triggerBoardFlash(pal.light, tier === 'large' ? 0.2 : 0.11);

    // Prism energy beams for every cleared row and column
    for (const r of clearRows) {
      this.beams.push({
        orientation: 'row',
        index: r,
        color: pal.bright,
        age: 0,
        life: tier === 'large' ? 0.44 : 0.34,
      });
    }
    for (const c of clearCols) {
      this.beams.push({
        orientation: 'col',
        index: c,
        color: pal.bright,
        age: 0,
        life: tier === 'large' ? 0.44 : 0.34,
      });
    }

    // Center of mass of cleared cells for popup & shockwave
    let avgX = boardCenterX;
    let avgY = boardCenterY;
    if (clearedCells.length > 0) {
      avgX = clearedCells.reduce((acc, item) => acc + item.x, 0) / clearedCells.length;
      avgY = clearedCells.reduce((acc, item) => acc + item.y, 0) / clearedCells.length;
    }

    if (tier === 'large') {
      this.shockwaves.push({
        x: avgX,
        y: avgY,
        maxRadius: cellSize * (allClear ? 5.2 : 3.0 + lineCount * 0.55),
        color: allClear ? '#fff4bd' : pal.light,
        age: 0,
        life: 0.48,
      });
    }

    // Clearing cell shatter wave ghosts + faceted crystal shard particles
    const shardsPerCell = tier === 'large' ? (clearedCells.length > 16 ? 2 : 3) : 2;
    clearedCells.forEach((cell, idx) => {
      const cellPal = GEM_PALETTES[cell.color];
      const waveDelay = Math.min(0.11, (cell.r + cell.c) * 0.008);
      this.clearingCells.push({
        r: cell.r,
        c: cell.c,
        color: cell.color,
        delay: waveDelay,
        age: 0,
        life: 0.24,
      });

      for (let s = 0; s < shardsPerCell; s++) {
        if (this.particles.length >= 160) break;
        const angle = (Math.PI * 2 * (s + Math.random() * 0.7)) / shardsPerCell + idx * 0.37;
        const speed = (95 + Math.random() * 195) * (tier === 'large' ? 1.2 : 0.95);
        this.particles.push({
          x: cell.x + (Math.random() - 0.5) * cellSize * 0.35,
          y: cell.y + (Math.random() - 0.5) * cellSize * 0.35,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 65,
          size: cellSize * (0.12 + Math.random() * 0.13),
          rotation: Math.random() * Math.PI * 2,
          vRot: (Math.random() - 0.5) * 12,
          color: cellPal.base,
          highlight: cellPal.bright,
          age: 0,
          life: 0.45 + Math.random() * 0.3,
          kind: s === 0 ? 'shard' : 'spark',
        });
      }
    });

    // Floating score & combo callout popup
    let subtext: string | undefined;
    if (allClear) {
      subtext = 'PRISM CLEAR! +1000';
    } else if (lineCount >= 4) {
      subtext = `QUAD SHATTER x${lineCount}!`;
    } else if (lineCount === 3) {
      subtext = 'TRIPLE PRISM!';
    } else if (lineCount === 2) {
      subtext = 'DOUBLE PRISM!';
    } else if (streak >= 2) {
      subtext = `STREAK x${streak}!`;
    }
    if (!allClear && lineCount >= 2 && streak >= 2) {
      subtext = `${subtext} · STREAK x${streak}`;
    }

    this.popups.push({
      x: avgX,
      y: avgY - cellSize * 0.15,
      text: `+${points}`,
      subtext,
      color: allClear ? '#fff4bd' : lineCount >= 2 ? '#ffe57f' : pal.bright,
      scale: allClear ? 1.32 : lineCount >= 3 ? 1.24 : lineCount === 2 ? 1.14 : 1.0,
      age: 0,
      life: tier === 'large' ? 1.18 : 0.92,
    });
  }

  public spawnPlacementPopup(x: number, y: number, points: number, colorId: GemColorId): void {
    const pal = GEM_PALETTES[colorId];
    this.popups.push({
      x,
      y,
      text: `+${points}`,
      color: pal.bright,
      scale: 0.78,
      age: 0,
      life: 0.62,
    });
  }

  /**
   * Updates all visual feedback.
   * Shake & UI popups decay in REAL time (`realDt`) so they never freeze off-center during hit-stop!
   * Particles & physical waves step with `simDt` so hit-stop creates crisp impact punctuation.
   */
  public update(realDt: number, simDt: number): ShakeSample {
    // 1. Real-time trauma decay & shake evaluation
    if (this.trauma > 0) {
      this.trauma = Math.max(0, this.trauma - this.traumaDecay * realDt);
    }

    let offsetX = 0;
    let offsetY = 0;
    let roll = 0;
    if (this.trauma > 0 && !this.reducedMotion) {
      this.shakeClock += realDt * 34;
      const shake = this.trauma * this.trauma;
      offsetX = Math.sin(this.shakeClock * 1.7) * this.maxOffsetX * shake;
      offsetY = Math.sin(this.shakeClock * 2.3) * this.maxOffsetY * shake;
      roll = Math.sin(this.shakeClock * 1.1) * this.maxRoll * shake;
    }

    // 2. Flash fade in real time
    if (this.boardFlashAlpha > 0) {
      this.boardFlashAlpha = Math.max(0, this.boardFlashAlpha - realDt * 1.2);
    }

    // 3. Particles (simDt so they pause momentarily on impact then burst!)
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.age += simDt;
      if (p.age >= p.life) {
        this.particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * simDt;
      p.y += p.vy * simDt;
      p.vx *= Math.pow(0.18, simDt);
      p.vy += 420 * simDt;
      p.rotation += p.vRot * simDt;
    }

    // 4. Beams
    for (let i = this.beams.length - 1; i >= 0; i--) {
      const b = this.beams[i];
      b.age += simDt;
      if (b.age >= b.life) this.beams.splice(i, 1);
    }

    // 5. Shockwaves
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const s = this.shockwaves[i];
      s.age += simDt;
      if (s.age >= s.life) this.shockwaves.splice(i, 1);
    }

    // 6. Clearing cell shatter wave ghosts
    for (let i = this.clearingCells.length - 1; i >= 0; i--) {
      const c = this.clearingCells[i];
      c.age += simDt;
      if (c.age >= c.delay + c.life) this.clearingCells.splice(i, 1);
    }

    // 7. Floating popups (real time so text stays buttery smooth during hit-stop)
    for (let i = this.popups.length - 1; i >= 0; i--) {
      const pop = this.popups[i];
      pop.age += realDt;
      if (pop.age >= pop.life) this.popups.splice(i, 1);
    }

    return { offsetX, offsetY, roll };
  }
}
