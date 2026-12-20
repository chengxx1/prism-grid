import { JuiceSystem } from './juice';
import { PrismRenderer } from './renderer';
import {
  canPlaceShape,
  generateFairRack,
  getPredictedClears,
  getValidPlacements,
} from './shapes';
import { soundEngine } from './soundEngine';
import {
  BoardCell,
  DragState,
  GameDebugState,
  GamePhase,
  GameSnapshot,
  GhostPreview,
  GRID_SIZE,
  GridCoord,
  LayoutMetrics,
  LayoutMode,
  ScreenRect,
  TRAY_SIZE,
  TrayPiece,
} from './types';

export interface EngineCallbacks {
  onFirstFrameRendered: () => void;
  onStateChange: (snapshot: GameSnapshot) => void;
  onScoreProgress: (
    score: number,
    bestScore: number,
    maxStreak: number,
    linesCleared: number,
    isNewBest: boolean,
  ) => void;
  onGameOver: (
    score: number,
    bestScore: number,
    maxStreak: number,
    linesCleared: number,
  ) => void;
  measurePortraitHeaderBottom: () => number;
  onLayoutModeChange: (mode: LayoutMode) => void;
}

export class PrismGridEngine {
  private canvas: HTMLCanvasElement;
  private renderer: PrismRenderer;
  private juice = new JuiceSystem();
  private callbacks: EngineCallbacks;

  private phase: GamePhase = 'title';
  private phaseBeforePause: GamePhase = 'title';
  private pausedByHost = false;
  private userPaused = false;

  private board: Array<Array<BoardCell | null>> = [];
  private tray: TrayPiece[] = [];
  private trayPlaceable: boolean[] = [true, true, true];
  private nextPieceUid = 1;

  private score = 0;
  private bestScore = 0;
  private streak = 0;
  private maxStreak = 0;
  private linesCleared = 0;
  private placedCount = 0;
  private isNewBestRun = false;
  private lastComboLabel = 'READY';

  private selectedTrayIndex: number | null = null;
  private drag: DragState | null = null;
  private ghost: GhostPreview | null = null;
  private kbCursor: GridCoord = { r: 3, c: 3 };
  private keyboardActive = false;
  private invalidShakeTime = 0;

  private layout: LayoutMetrics;
  private elapsed = 0;
  private lastFrameMs = 0;
  private rafId: number | null = null;
  private firstFrameSent = false;

  constructor(canvas: HTMLCanvasElement, callbacks: EngineCallbacks) {
    this.canvas = canvas;
    this.callbacks = callbacks;
    this.renderer = new PrismRenderer(canvas);
    this.board = this.createEmptyBoard();
    this.layout = this.computeLayout();
    this.dealFreshRack(false);

    this.bindEvents();
    this.installDebugHooks();
    this.emitSnapshot();
  }

  public get reducedMotion(): boolean {
    return this.juice.reducedMotion;
  }

  public toggleReducedMotion(): boolean {
    this.juice.reducedMotion = !this.juice.reducedMotion;
    return this.juice.reducedMotion;
  }

  public setInitialProgress(bestScore: number): void {
    if (bestScore > this.bestScore) {
      this.bestScore = bestScore;
      this.emitSnapshot();
    }
  }

  public startLoop(): void {
    // Resize & render first visual frame right away so canvas is populated before firstFrameReady()
    this.handleResize();
    const shake = this.juice.update(0, 0);
    this.renderFrame(shake);

    if (!this.firstFrameSent) {
      this.firstFrameSent = true;
      this.callbacks.onFirstFrameRendered();
    }

    this.lastFrameMs = performance.now();
    const tick = (now: number) => {
      const realDt = Math.min(0.05, Math.max(0, (now - this.lastFrameMs) / 1000));
      this.lastFrameMs = now;
      this.step(realDt, now);
      this.rafId = window.requestAnimationFrame(tick);
    };
    this.rafId = window.requestAnimationFrame(tick);
  }

  public destroy(): void {
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  public startGame(): void {
    if (this.pausedByHost) return;
    soundEngine.unlock();
    soundEngine.playUiClick();
    this.resetRunState();
    this.phase = 'playing';
    this.phaseBeforePause = 'playing';
    this.userPaused = false;
    this.emitSnapshot();
  }

  public restartGame(): void {
    // Strictly guarded against host pause per YouTube Playables certification
    if (this.pausedByHost) return;
    soundEngine.unlock();
    soundEngine.playUiClick();
    this.resetRunState();
    this.phase = 'playing';
    this.phaseBeforePause = 'playing';
    this.userPaused = false;
    this.emitSnapshot();
  }

  public toggleUserPause(): void {
    if (this.pausedByHost) return;
    if (this.phase === 'playing') {
      soundEngine.unlock();
      soundEngine.playUiClick();
      this.userPaused = true;
      this.phaseBeforePause = 'playing';
      this.phase = 'paused';
      this.cancelActiveDrag();
      this.emitSnapshot();
    } else if (this.phase === 'paused' && this.userPaused) {
      soundEngine.unlock();
      soundEngine.playUiClick();
      this.userPaused = false;
      this.phase = this.phaseBeforePause === 'playing' ? 'playing' : 'playing';
      this.emitSnapshot();
    }
  }

  public setHostPaused(paused: boolean): void {
    if (paused) {
      if (!this.pausedByHost) {
        this.pausedByHost = true;
        if (this.phase !== 'paused') {
          this.phaseBeforePause = this.phase;
        }
        this.phase = 'paused';
        this.cancelActiveDrag();
        this.juice.reset();
        this.emitSnapshot();
      }
    } else if (this.pausedByHost) {
      this.pausedByHost = false;
      if (this.userPaused) {
        this.phase = 'paused';
      } else {
        this.phase = this.phaseBeforePause;
      }
      this.emitSnapshot();
    }
  }

  private resetRunState(): void {
    this.board = this.createEmptyBoard();
    this.score = 0;
    this.streak = 0;
    this.maxStreak = 0;
    this.linesCleared = 0;
    this.placedCount = 0;
    this.isNewBestRun = false;
    this.lastComboLabel = 'READY';
    this.selectedTrayIndex = null;
    this.drag = null;
    this.ghost = null;
    this.keyboardActive = false;
    this.kbCursor = { r: 3, c: 3 };
    this.invalidShakeTime = 0;
    this.juice.reset();
    this.dealFreshRack(true);
  }

  private createEmptyBoard(): Array<Array<BoardCell | null>> {
    return Array.from({ length: GRID_SIZE }, () =>
      Array.from({ length: GRID_SIZE }, () => null),
    );
  }

  private dealFreshRack(playSound: boolean): void {
    const rack = generateFairRack(this.board, this.score);
    this.tray = rack.map((item, idx) => ({
      index: idx,
      uid: this.nextPieceUid++,
      shape: item.shape,
      color: item.color,
      used: false,
      dealAnim: -idx * 0.16,
      returnAnim: null,
    }));
    this.recomputeTrayPlaceable();
    if (playSound) {
      soundEngine.playRackDeal();
    }
  }

  private recomputeTrayPlaceable(): void {
    this.trayPlaceable = this.tray.map(
      (piece) => !piece.used && getValidPlacements(this.board, piece.shape).length > 0,
    );
  }

  private countBoardFilled(): number {
    let count = 0;
    for (let r = 0; r < GRID_SIZE; r++) {
      for (let c = 0; c < GRID_SIZE; c++) {
        if (this.board[r][c] !== null) count++;
      }
    }
    return count;
  }

  private step(realDt: number, nowMs: number): void {
    const isFrozen = this.phase === 'paused';
    const timeScale = isFrozen ? 0 : this.juice.getTimeScale(nowMs);
    const simDt = realDt * timeScale;

    if (!isFrozen) {
      this.elapsed += realDt;

      // Update board tile placement squash/stretch ages
      for (let r = 0; r < GRID_SIZE; r++) {
        for (let c = 0; c < GRID_SIZE; c++) {
          const cell = this.board[r][c];
          if (cell && cell.placedAge < 0.3) {
            cell.placedAge += realDt;
          }
        }
      }

      // Update tray deal & return animations in real time
      for (let i = 0; i < this.tray.length; i++) {
        const piece = this.tray[i];
        if (piece.dealAnim < 1) {
          piece.dealAnim = Math.min(1, piece.dealAnim + realDt * 4.2);
        }
        if (piece.returnAnim && piece.returnAnim.active) {
          piece.returnAnim.elapsed += realDt;
          if (piece.returnAnim.elapsed >= piece.returnAnim.duration) {
            piece.returnAnim = null;
          }
        }
      }

      // Smoothly ease touch finger-lift & pickup scale
      if (this.drag) {
        this.drag.pickupProgress = Math.min(1, this.drag.pickupProgress + realDt * 9.5);
        const lerp = 1 - Math.exp(-realDt * 24);
        this.drag.liftOffsetY += (this.drag.targetLiftY - this.drag.liftOffsetY) * lerp;
        this.updateDragGhost();
      }

      if (this.invalidShakeTime > 0) {
        this.invalidShakeTime = Math.max(0, this.invalidShakeTime - realDt);
      }
    }

    const shake = isFrozen ? { offsetX: 0, offsetY: 0, roll: 0 } : this.juice.update(realDt, simDt);
    this.renderFrame(shake);
  }

  private renderFrame(shake: { offsetX: number; offsetY: number; roll: number }): void {
    this.renderer.render(
      this.layout,
      {
        phase: this.phase,
        board: this.board,
        tray: this.tray,
        trayPlaceable: this.trayPlaceable,
        selectedTrayIndex: this.selectedTrayIndex,
        drag: this.drag,
        ghost: this.ghost,
        streak: this.streak,
        elapsed: this.elapsed,
        shake,
        invalidShakeTime: this.invalidShakeTime,
      },
      this.juice,
    );
  }

  private computeLayout(): LayoutMetrics {
    const viewWidth = Math.max(320, window.innerWidth);
    const viewHeight = Math.max(420, window.innerHeight);
    const mode: LayoutMode = viewWidth >= 860 && viewWidth > viewHeight ? 'landscape' : 'portrait';

    // Sync HUD layout attribute BEFORE measuring portrait header height
    this.callbacks.onLayoutModeChange(mode);

    let boardPad = 10;
    let cellSize = 48;
    let boardSize = cellSize * GRID_SIZE;
    let boardX = 0;
    let boardY = 0;
    let trayHeight = 120;
    let gap = 18;

    if (mode === 'landscape') {
      const sideHudReserve = Math.min(276, Math.max(220, Math.round(viewWidth * 0.22)));
      const availW = Math.max(280, viewWidth - sideHudReserve * 2);
      const availH = Math.max(360, viewHeight - 36);
      boardPad = 10;
      gap = 16;
      trayHeight = Math.max(108, Math.min(138, Math.round(availH * 0.2)));
      const maxBoard = Math.min(availW - boardPad * 2, availH - trayHeight - gap - boardPad * 2);
      cellSize = Math.max(28, Math.floor(maxBoard / GRID_SIZE));
      boardSize = cellSize * GRID_SIZE;

      const totalH = boardSize + boardPad * 2 + gap + trayHeight;
      boardX = Math.round((viewWidth - boardSize) * 0.5);
      boardY = Math.round((viewHeight - totalH) * 0.5 + boardPad);
    } else {
      const measuredTop = this.callbacks.measurePortraitHeaderBottom();
      const topReserve = Math.max(104, Math.min(156, Math.ceil(measuredTop) + 10));
      const bottomReserve = 16;
      const availW = Math.max(260, viewWidth - 24);
      const availH = Math.max(280, viewHeight - topReserve - bottomReserve);
      boardPad = 8;
      gap = Math.max(14, Math.min(22, Math.round(availH * 0.032)));
      trayHeight = Math.max(104, Math.min(132, Math.round(availH * 0.19)));
      const maxBoard = Math.min(availW - boardPad * 2, availH - trayHeight - gap - boardPad * 2);
      cellSize = Math.max(24, Math.floor(maxBoard / GRID_SIZE));
      boardSize = cellSize * GRID_SIZE;

      const totalH = boardSize + boardPad * 2 + gap + trayHeight;
      const leftoverH = Math.max(0, availH - totalH);
      boardX = Math.round((viewWidth - boardSize) * 0.5);
      boardY = Math.round(topReserve + leftoverH * 0.38 + boardPad);
    }

    const trayX = boardX - boardPad;
    const trayWidth = boardSize + boardPad * 2;
    const trayY = boardY + boardSize + boardPad + gap;

    const trayOuterPad = 8;
    const slotGap = 8;
    const slotW = (trayWidth - trayOuterPad * 2 - slotGap * (TRAY_SIZE - 1)) / TRAY_SIZE;
    const slotH = trayHeight - trayOuterPad * 2;

    const slotRects = Array.from({ length: TRAY_SIZE }, (_, i) => {
      const sx = trayX + trayOuterPad + i * (slotW + slotGap);
      const sy = trayY + trayOuterPad;
      return {
        x: sx,
        y: sy,
        w: slotW,
        h: slotH,
        cx: sx + slotW * 0.5,
        cy: sy + slotH * 0.5,
      };
    });

    const trayCellSize = Math.max(
      13,
      Math.min(cellSize * 0.46, (slotH - 22) / 3.1, (slotW - 20) / 3.4),
    );

    return {
      mode,
      viewWidth,
      viewHeight,
      boardX,
      boardY,
      boardSize,
      boardPad,
      cellSize,
      trayX,
      trayY,
      trayWidth,
      trayHeight,
      slotRects,
      trayCellSize,
    };
  }

  public handleResize = (): void => {
    this.layout = this.computeLayout();
    this.renderer.resize(this.layout.viewWidth, this.layout.viewHeight);
    this.emitSnapshot();
  };

  private clientToCanvas(clientX: number, clientY: number): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: clientX - rect.left,
      y: clientY - rect.top,
    };
  }

  private hitTestTraySlot(px: number, py: number): number | null {
    const pad = 8;
    for (let i = 0; i < this.layout.slotRects.length; i++) {
      const s = this.layout.slotRects[i];
      if (px >= s.x - pad && px <= s.x + s.w + pad && py >= s.y - pad && py <= s.y + s.h + pad) {
        return i;
      }
    }
    return null;
  }

  private pointToBoardCell(px: number, py: number): GridCoord | null {
    const { boardX, boardY, boardSize, cellSize } = this.layout;
    if (px < boardX || px >= boardX + boardSize || py < boardY || py >= boardY + boardSize) {
      return null;
    }
    const c = Math.floor((px - boardX) / cellSize);
    const r = Math.floor((py - boardY) / cellSize);
    if (r < 0 || r >= GRID_SIZE || c < 0 || c >= GRID_SIZE) return null;
    return { r, c };
  }

  /**
   * Resolves a dragged piece's visual center into the cleanest valid board anchor.
   * Balances crisp human centered-drop intuition with edge/corner magnetism so both
   * mouse/touch dragging and direct cell-targeted drags snap cleanly.
   */
  private resolveDragAnchor(
    pieceIndex: number,
    visualX: number,
    visualY: number,
  ): GridCoord | null {
    const piece = this.tray[pieceIndex];
    if (!piece || piece.used) return null;

    const { boardX, boardY, boardSize, cellSize } = this.layout;
    const halfW = (piece.shape.width * cellSize) * 0.5;
    const halfH = (piece.shape.height * cellSize) * 0.5;
    const margin = cellSize * 0.48;

    // Require piece bounding box to overlap the 8x8 board (prevents accidental placement while in tray)
    if (
      visualX + halfW < boardX - margin ||
      visualX - halfW > boardX + boardSize + margin ||
      visualY + halfH < boardY - margin ||
      visualY - halfH > boardY + boardSize + margin
    ) {
      return null;
    }

    const floatC = (visualX - boardX) / cellSize - piece.shape.width * 0.5;
    const floatR = (visualY - boardY) / cellSize - piece.shape.height * 0.5;
    const roundR = Math.round(floatR);
    const roundC = Math.round(floatC);

    // 1. Exact centered cell
    if (canPlaceShape(this.board, piece.shape, roundR, roundC)) {
      return { r: roundR, c: roundC };
    }

    // 2. Gentle magnetic tolerance around centered anchor
    let best: { r: number; c: number; dist: number } | null = null;
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (dr === 0 && dc === 0) continue;
        const candR = roundR + dr;
        const candC = roundC + dc;
        const dist = Math.hypot(candR - floatR, candC - floatC);
        if (dist <= 0.78 && canPlaceShape(this.board, piece.shape, candR, candC)) {
          if (!best || dist < best.dist) {
            best = { r: candR, c: candC, dist };
          }
        }
      }
    }
    if (best) return { r: best.r, c: best.c };

    // 3. Top-left cell directly under pointer (edge/corner assist & exact cell-targeted drop)
    const ptrCell = this.pointToBoardCell(visualX, visualY);
    if (ptrCell && canPlaceShape(this.board, piece.shape, ptrCell.r, ptrCell.c)) {
      return ptrCell;
    }

    return null;
  }

  /**
   * Resolves click-to-place or hover-on-cell anchor for a selected piece.
   * Checks exact clicked cell `(r, c)` as top-left anchor first (matching validCells),
   * then centered fallback if the user clicks near the right/bottom edge.
   */
  private resolveClickAnchor(pieceIndex: number, cell: GridCoord): { anchor: GridCoord; valid: boolean } {
    const piece = this.tray[pieceIndex];
    const shape = piece.shape;

    if (canPlaceShape(this.board, shape, cell.r, cell.c)) {
      return { anchor: { r: cell.r, c: cell.c }, valid: true };
    }

    const centeredR = Math.max(0, Math.min(GRID_SIZE - shape.height, cell.r - Math.floor(shape.height / 2)));
    const centeredC = Math.max(0, Math.min(GRID_SIZE - shape.width, cell.c - Math.floor(shape.width / 2)));
    if (canPlaceShape(this.board, shape, centeredR, centeredC)) {
      return { anchor: { r: centeredR, c: centeredC }, valid: true };
    }

    const clampedR = Math.max(0, Math.min(GRID_SIZE - shape.height, cell.r));
    const clampedC = Math.max(0, Math.min(GRID_SIZE - shape.width, cell.c));
    return {
      anchor: { r: clampedR, c: clampedC },
      valid: canPlaceShape(this.board, shape, clampedR, clampedC),
    };
  }

  private buildGhost(
    pieceIndex: number,
    anchorR: number,
    anchorC: number,
    valid: boolean,
    source: GhostPreview['source'],
  ): GhostPreview {
    const piece = this.tray[pieceIndex];
    const clears = valid
      ? getPredictedClears(this.board, piece.shape, anchorR, anchorC)
      : { clearRows: [], clearCols: [] };
    return {
      pieceIndex,
      anchorR,
      anchorC,
      valid,
      clearRows: clears.clearRows,
      clearCols: clears.clearCols,
      source,
    };
  }

  private updateDragGhost(): void {
    if (!this.drag) return;
    const visualX = this.drag.currentX;
    const visualY = this.drag.currentY + this.drag.liftOffsetY;
    const anchor = this.resolveDragAnchor(this.drag.pieceIndex, visualX, visualY);
    if (anchor) {
      this.ghost = this.buildGhost(this.drag.pieceIndex, anchor.r, anchor.c, true, 'drag');
    } else {
      this.ghost = null;
    }
  }

  private updateKeyboardGhost(): void {
    if (this.selectedTrayIndex === null) {
      this.ghost = null;
      return;
    }
    const piece = this.tray[this.selectedTrayIndex];
    if (!piece || piece.used) {
      this.ghost = null;
      return;
    }
    const maxR = GRID_SIZE - piece.shape.height;
    const maxC = GRID_SIZE - piece.shape.width;
    this.kbCursor.r = Math.max(0, Math.min(maxR, this.kbCursor.r));
    this.kbCursor.c = Math.max(0, Math.min(maxC, this.kbCursor.c));
    const valid = canPlaceShape(this.board, piece.shape, this.kbCursor.r, this.kbCursor.c);
    this.ghost = this.buildGhost(
      this.selectedTrayIndex,
      this.kbCursor.r,
      this.kbCursor.c,
      valid,
      'keyboard',
    );
  }

  private selectTrayPieceForKeyboard(index: number, snapToValid = true): void {
    const piece = this.tray[index];
    if (!piece || piece.used) return;
    this.selectedTrayIndex = index;
    this.keyboardActive = true;
    const maxR = GRID_SIZE - piece.shape.height;
    const maxC = GRID_SIZE - piece.shape.width;
    this.kbCursor.r = Math.max(0, Math.min(maxR, this.kbCursor.r));
    this.kbCursor.c = Math.max(0, Math.min(maxC, this.kbCursor.c));

    if (snapToValid && !canPlaceShape(this.board, piece.shape, this.kbCursor.r, this.kbCursor.c)) {
      const valids = getValidPlacements(this.board, piece.shape);
      if (valids.length > 0) {
        // Choose valid cell closest to current cursor
        let best = valids[0];
        let bestD = Infinity;
        for (const v of valids) {
          const d = Math.hypot(v.r - this.kbCursor.r, v.c - this.kbCursor.c);
          if (d < bestD) {
            bestD = d;
            best = v;
          }
        }
        this.kbCursor = { r: best.r, c: best.c };
      }
    }
    this.updateKeyboardGhost();
  }

  private cancelActiveDrag(): void {
    if (!this.drag) return;
    const piece = this.tray[this.drag.pieceIndex];
    if (piece && !piece.used) {
      piece.returnAnim = {
        active: true,
        fromX: this.drag.currentX,
        fromY: this.drag.currentY + this.drag.liftOffsetY,
        fromScale: this.layout.cellSize * 0.94,
        elapsed: 0,
        duration: 0.17,
      };
    }
    this.drag = null;
    if (this.ghost?.source === 'drag') {
      this.ghost = null;
    }
  }

  private commitPlacement(pieceIndex: number, anchorR: number, anchorC: number): boolean {
    const piece = this.tray[pieceIndex];
    if (!piece || piece.used) return false;
    if (!canPlaceShape(this.board, piece.shape, anchorR, anchorC)) return false;

    const { boardX, boardY, cellSize, boardSize } = this.layout;
    const placedPositions: Array<{ x: number; y: number }> = [];
    let sumC = 0;

    for (let i = 0; i < piece.shape.cells.length; i++) {
      const cell = piece.shape.cells[i];
      const r = anchorR + cell.r;
      const c = anchorC + cell.c;
      this.board[r][c] = {
        color: piece.color,
        placedAge: 0,
        phase: Math.random() * 5.5,
      };
      sumC += c;
      placedPositions.push({
        x: boardX + (c + 0.5) * cellSize,
        y: boardY + (r + 0.5) * cellSize,
      });
    }

    piece.used = true;
    piece.returnAnim = null;
    this.placedCount += 1;

    const placePts = piece.shape.cells.length * 10;
    const avgColNorm = (sumC / Math.max(1, piece.shape.cells.length)) / (GRID_SIZE - 1);
    const centerPos = placedPositions.reduce(
      (acc, p) => ({ x: acc.x + p.x / placedPositions.length, y: acc.y + p.y / placedPositions.length }),
      { x: 0, y: 0 },
    );

    // Check completed rows & columns simultaneously
    const clearRows: number[] = [];
    const clearCols: number[] = [];
    for (let r = 0; r < GRID_SIZE; r++) {
      if (this.board[r].every((c) => c !== null)) clearRows.push(r);
    }
    for (let c = 0; c < GRID_SIZE; c++) {
      let full = true;
      for (let r = 0; r < GRID_SIZE; r++) {
        if (this.board[r][c] === null) {
          full = false;
          break;
        }
      }
      if (full) clearCols.push(c);
    }

    const lineCount = clearRows.length + clearCols.length;
    let totalGain = placePts;

    if (lineCount > 0) {
      this.streak += 1;
      if (this.streak > this.maxStreak) this.maxStreak = this.streak;
      this.linesCleared += lineCount;

      const multiFactor =
        lineCount >= 5 ? 10.0 : lineCount === 4 ? 7.0 : lineCount === 3 ? 4.5 : lineCount === 2 ? 2.5 : 1.0;
      const streakFactor = 1 + (this.streak - 1) * 0.5;
      const clearPts = Math.round(lineCount * 100 * multiFactor * streakFactor);

      // Collect unique cleared cells before wiping them
      const seen = new Set<number>();
      const clearedCells: Array<{ r: number; c: number; color: TrayPiece['color']; x: number; y: number }> = [];
      const markClear = (r: number, c: number) => {
        const key = r * GRID_SIZE + c;
        if (seen.has(key)) return;
        seen.add(key);
        const existing = this.board[r][c];
        if (!existing) return;
        clearedCells.push({
          r,
          c,
          color: existing.color,
          x: boardX + (c + 0.5) * cellSize,
          y: boardY + (r + 0.5) * cellSize,
        });
      };

      for (const r of clearRows) {
        for (let c = 0; c < GRID_SIZE; c++) markClear(r, c);
      }
      for (const c of clearCols) {
        for (let r = 0; r < GRID_SIZE; r++) markClear(r, c);
      }
      for (const cell of clearedCells) {
        this.board[cell.r][cell.c] = null;
      }

      const allClear = this.countBoardFilled() === 0;
      const allClearBonus = allClear ? 1000 : 0;
      totalGain = placePts + clearPts + allClearBonus;
      this.score += totalGain;

      this.lastComboLabel = allClear
        ? 'PRISM NOVA!'
        : lineCount >= 4
          ? `QUAD x${lineCount}`
          : lineCount === 3
            ? 'TRIPLE PRISM'
            : lineCount === 2
              ? 'DOUBLE PRISM'
              : this.streak >= 2
                ? `STREAK x${this.streak}`
                : 'LINE CLEAR';

      this.juice.triggerLineClearFeedback({
        clearRows,
        clearCols,
        clearedCells,
        accentColor: piece.color,
        points: totalGain,
        streak: this.streak,
        allClear,
        cellSize,
        boardCenterX: boardX + boardSize * 0.5,
        boardCenterY: boardY + boardSize * 0.5,
      });
      soundEngine.playClear(lineCount, this.streak, allClear);
    } else {
      this.streak = 0;
      this.score += placePts;
      this.lastComboLabel = 'STEADY';
      this.juice.triggerPlacementFeedback(placedPositions, piece.color, cellSize);
      this.juice.spawnPlacementPopup(centerPos.x, centerPos.y - 10, placePts, piece.color);
      soundEngine.playPlace(piece.shape.cells.length, avgColNorm);
    }

    let isNewBestTurn = false;
    if (this.score > this.bestScore) {
      this.bestScore = this.score;
      this.isNewBestRun = true;
      isNewBestTurn = true;
    }

    this.callbacks.onScoreProgress(
      this.score,
      this.bestScore,
      this.maxStreak,
      this.linesCleared,
      isNewBestTurn,
    );

    // Clear active interaction
    this.drag = null;
    this.ghost = null;
    this.selectedTrayIndex = null;

    // Deal fresh smart-fair rack if all 3 pieces have been used
    if (this.tray.every((p) => p.used)) {
      this.dealFreshRack(true);
    } else {
      this.recomputeTrayPlaceable();
    }

    // Check Game Over: if no remaining unused tray piece fits anywhere on the 8x8 board
    const anyMoveAvailable = this.tray.some((p, idx) => !p.used && this.trayPlaceable[idx]);
    if (!anyMoveAvailable) {
      this.phase = 'gameover';
      this.phaseBeforePause = 'gameover';
      this.keyboardActive = false;
      soundEngine.playGameOver();
      this.callbacks.onGameOver(this.score, this.bestScore, this.maxStreak, this.linesCleared);
    } else if (this.keyboardActive) {
      const nextIdx = this.tray.findIndex((p, idx) => !p.used && this.trayPlaceable[idx]);
      if (nextIdx >= 0) {
        this.selectTrayPieceForKeyboard(nextIdx, true);
      }
    }

    this.emitSnapshot();
    return true;
  }

  private bindEvents(): void {
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown);
    this.canvas.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    window.addEventListener('pointercancel', this.handlePointerCancel);
  }

  private handlePointerDown = (e: PointerEvent): void => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (this.pausedByHost || this.phase !== 'playing') return;

    soundEngine.unlock();
    const { x, y } = this.clientToCanvas(e.clientX, e.clientY);

    // 1. Hit-test 3-piece tray
    const slotIdx = this.hitTestTraySlot(x, y);
    if (slotIdx !== null) {
      const piece = this.tray[slotIdx];
      if (piece && !piece.used) {
        e.preventDefault();
        this.keyboardActive = false;
        piece.returnAnim = null;
        const isTouch = e.pointerType === 'touch';
        const targetLiftY = isTouch ? -Math.max(78, this.layout.cellSize * 2.05) : 0;

        this.drag = {
          pieceIndex: slotIdx,
          pointerId: e.pointerId,
          pointerType: e.pointerType || 'mouse',
          startX: x,
          startY: y,
          currentX: x,
          currentY: y,
          liftOffsetY: 0,
          targetLiftY,
          pickupProgress: 0,
          startedAt: performance.now(),
          movedBeyondTap: false,
        };
        soundEngine.playPickup();
        try {
          this.canvas.setPointerCapture(e.pointerId);
        } catch {
          // Synthetic pointer events in tests may not have an active capture pointer
        }
        this.updateDragGhost();
        return;
      }
    }

    // 2. Click-piece-then-click-cell placement fallback
    if (this.selectedTrayIndex !== null) {
      const cell = this.pointToBoardCell(x, y);
      if (cell) {
        e.preventDefault();
        const resolved = this.resolveClickAnchor(this.selectedTrayIndex, cell);
        if (resolved.valid) {
          this.commitPlacement(this.selectedTrayIndex, resolved.anchor.r, resolved.anchor.c);
        } else {
          this.invalidShakeTime = 0.22;
          this.ghost = this.buildGhost(
            this.selectedTrayIndex,
            resolved.anchor.r,
            resolved.anchor.c,
            false,
            'hover',
          );
          soundEngine.playInvalid();
        }
        return;
      } else {
        // Clicking empty backdrop deselects
        this.selectedTrayIndex = null;
        this.ghost = null;
      }
    }
  };

  private handlePointerMove = (e: PointerEvent): void => {
    if (this.pausedByHost || this.phase !== 'playing') return;
    const { x, y } = this.clientToCanvas(e.clientX, e.clientY);

    if (this.drag && e.pointerId === this.drag.pointerId) {
      this.drag.currentX = x;
      this.drag.currentY = y;
      if (!this.drag.movedBeyondTap && Math.hypot(x - this.drag.startX, y - this.drag.startY) > 9) {
        this.drag.movedBeyondTap = true;
      }
      this.updateDragGhost();
      return;
    }

    // Hover preview when a tray piece is selected via click-to-select
    if (this.selectedTrayIndex !== null && !this.drag) {
      const piece = this.tray[this.selectedTrayIndex];
      if (!piece || piece.used) return;
      const cell = this.pointToBoardCell(x, y);
      if (cell) {
        this.keyboardActive = false;
        const resolved = this.resolveClickAnchor(this.selectedTrayIndex, cell);
        this.ghost = this.buildGhost(
          this.selectedTrayIndex,
          resolved.anchor.r,
          resolved.anchor.c,
          resolved.valid,
          'hover',
        );
      } else if (this.ghost?.source === 'hover') {
        this.ghost = null;
      }
    }
  };

  private handlePointerUp = (e: PointerEvent): void => {
    if (!this.drag || e.pointerId !== this.drag.pointerId) return;

    const { x, y } = this.clientToCanvas(e.clientX, e.clientY);
    this.drag.currentX = x;
    this.drag.currentY = y;
    const dist = Math.hypot(x - this.drag.startX, y - this.drag.startY);
    if (dist > 9) this.drag.movedBeyondTap = true;

    const dragElapsed = performance.now() - this.drag.startedAt;
    const pieceIdx = this.drag.pieceIndex;

    try {
      if (this.canvas.hasPointerCapture(e.pointerId)) {
        this.canvas.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore
    }

    // Quick stationary tap on tray piece -> toggle Click-to-Select fallback!
    if (!this.drag.movedBeyondTap && dragElapsed < 350) {
      this.drag = null;
      if (this.selectedTrayIndex === pieceIdx) {
        this.selectedTrayIndex = null;
        this.ghost = null;
      } else {
        this.selectedTrayIndex = pieceIdx;
        this.ghost = null;
      }
      return;
    }

    // Evaluate final drop coordinate (use targetLiftY immediately for fast touch flicks)
    const dropLiftY = this.drag.pointerType === 'touch' ? this.drag.targetLiftY : 0;
    const anchor = this.resolveDragAnchor(pieceIdx, x, y + dropLiftY);
    if (anchor) {
      this.commitPlacement(pieceIdx, anchor.r, anchor.c);
    } else {
      soundEngine.playReturn();
      this.cancelActiveDrag();
    }
  };

  private handlePointerCancel = (e: PointerEvent): void => {
    if (!this.drag || e.pointerId !== this.drag.pointerId) return;
    this.cancelActiveDrag();
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (this.pausedByHost) return;

    const key = e.key;
    const isNavKey =
      key === 'ArrowUp' ||
      key === 'ArrowDown' ||
      key === 'ArrowLeft' ||
      key === 'ArrowRight' ||
      key === ' ' ||
      key === 'Enter';

    if (this.phase === 'title') {
      if (key === ' ' || key === 'Enter') {
        e.preventDefault();
        this.startGame();
      }
      return;
    }

    if (this.phase === 'gameover') {
      if (key === ' ' || key === 'Enter') {
        e.preventDefault();
        this.restartGame();
      }
      return;
    }

    if (key === 'p' || key === 'P' || key === 'Escape') {
      e.preventDefault();
      this.toggleUserPause();
      return;
    }

    if (this.phase !== 'playing') return;

    soundEngine.unlock();

    if (key === '1' || key === '2' || key === '3') {
      e.preventDefault();
      const idx = Number(key) - 1;
      if (this.tray[idx] && !this.tray[idx].used) {
        this.selectTrayPieceForKeyboard(idx, true);
        soundEngine.playPickup();
      }
      return;
    }

    if (key === 'Tab') {
      e.preventDefault();
      const start = this.selectedTrayIndex === null ? 0 : (this.selectedTrayIndex + 1) % TRAY_SIZE;
      for (let step = 0; step < TRAY_SIZE; step++) {
        const idx = (start + step) % TRAY_SIZE;
        if (this.tray[idx] && !this.tray[idx].used) {
          this.selectTrayPieceForKeyboard(idx, true);
          soundEngine.playPickup();
          break;
        }
      }
      return;
    }

    let dr = 0;
    let dc = 0;
    if (key === 'ArrowUp' || key === 'w' || key === 'W') dr = -1;
    else if (key === 'ArrowDown' || key === 's' || key === 'S') dr = 1;
    else if (key === 'ArrowLeft' || key === 'a' || key === 'A') dc = -1;
    else if (key === 'ArrowRight' || key === 'd' || key === 'D') dc = 1;

    if (dr !== 0 || dc !== 0) {
      e.preventDefault();
      if (this.selectedTrayIndex === null || this.tray[this.selectedTrayIndex]?.used) {
        const firstIdx = this.tray.findIndex((p) => !p.used);
        if (firstIdx >= 0) {
          this.selectTrayPieceForKeyboard(firstIdx, true);
        }
        return;
      }
      this.keyboardActive = true;
      this.kbCursor.r += dr;
      this.kbCursor.c += dc;
      this.updateKeyboardGhost();
      return;
    }

    if (key === ' ' || key === 'Enter') {
      if (isNavKey) e.preventDefault();
      if (this.selectedTrayIndex === null) {
        const firstIdx = this.tray.findIndex((p) => !p.used);
        if (firstIdx >= 0) {
          this.selectTrayPieceForKeyboard(firstIdx, true);
          soundEngine.playPickup();
        }
        return;
      }
      if (!this.ghost || this.ghost.pieceIndex !== this.selectedTrayIndex) {
        this.updateKeyboardGhost();
      }
      if (this.ghost && this.ghost.valid) {
        this.commitPlacement(this.selectedTrayIndex, this.ghost.anchorR, this.ghost.anchorC);
      } else {
        this.invalidShakeTime = 0.22;
        soundEngine.playInvalid();
      }
    }
  };

  private emitSnapshot(): void {
    this.callbacks.onStateChange({
      phase: this.phase,
      score: this.score,
      bestScore: this.bestScore,
      streak: this.streak,
      maxStreak: this.maxStreak,
      linesCleared: this.linesCleared,
      placedCount: this.placedCount,
      pausedByHost: this.pausedByHost,
      layoutMode: this.layout.mode,
      isNewBestRun: this.isNewBestRun,
      lastComboLabel: this.lastComboLabel,
    });
  }

  private getDebugState(): GameDebugState {
    return {
      phase: this.phase,
      score: this.score,
      bestScore: this.bestScore,
      streak: this.streak,
      linesCleared: this.linesCleared,
      placedCount: this.placedCount,
      trayPieces: this.tray.map((p) => ({
        index: p.index,
        width: p.shape.width,
        height: p.shape.height,
        used: p.used,
        validCells: p.used ? [] : getValidPlacements(this.board, p.shape),
      })),
      boardFilledCount: this.countBoardFilled(),
      pausedByHost: this.pausedByHost,
      layoutMode: this.layout.mode,
    };
  }

  private getCellRect(r: number, c: number): ScreenRect | null {
    if (!Number.isInteger(r) || !Number.isInteger(c)) return null;
    if (r < 0 || r >= GRID_SIZE || c < 0 || c >= GRID_SIZE) return null;
    const rect = this.canvas.getBoundingClientRect();
    const x = rect.left + this.layout.boardX + c * this.layout.cellSize;
    const y = rect.top + this.layout.boardY + r * this.layout.cellSize;
    const w = this.layout.cellSize;
    const h = this.layout.cellSize;
    return {
      x,
      y,
      left: x,
      top: y,
      right: x + w,
      bottom: y + h,
      width: w,
      height: h,
      cx: x + w * 0.5,
      cy: y + h * 0.5,
    };
  }

  private getTrayRect(index: number): ScreenRect | null {
    if (!Number.isInteger(index) || index < 0 || index >= this.layout.slotRects.length) {
      return null;
    }
    const rect = this.canvas.getBoundingClientRect();
    const s = this.layout.slotRects[index];
    const x = rect.left + s.x;
    const y = rect.top + s.y;
    return {
      x,
      y,
      left: x,
      top: y,
      right: x + s.w,
      bottom: y + s.h,
      width: s.w,
      height: s.h,
      cx: x + s.w * 0.5,
      cy: y + s.h * 0.5,
    };
  }

  private installDebugHooks(): void {
    window.__gameDebug = () => this.getDebugState();
    window.__getCellRect = (r: number, c: number) => this.getCellRect(r, c);
    window.__getTrayRect = (i: number) => this.getTrayRect(i);
  }
}
