export const GRID_SIZE = 8;
export const TRAY_SIZE = 3;

export type GamePhase = 'title' | 'playing' | 'paused' | 'gameover';
export type LayoutMode = 'landscape' | 'portrait';

export type GemColorId = 'cyan' | 'amber' | 'magenta' | 'emerald' | 'violet' | 'coral';

export interface GemPalette {
  id: GemColorId;
  name: string;
  base: string;
  bright: string;
  light: string;
  mid: string;
  dark: string;
  deep: string;
  glow: string;
  particle: string;
}

export interface GridCoord {
  r: number;
  c: number;
}

export interface PieceShapeDef {
  id: string;
  family: string;
  width: number;
  height: number;
  cells: ReadonlyArray<GridCoord>;
  weight: number;
  minScore?: number;
}

export interface TrayPiece {
  index: number;
  uid: number;
  shape: PieceShapeDef;
  color: GemColorId;
  used: boolean;
  /** Spawn pop-in progress 0..1 */
  dealAnim: number;
  /** Return spring animation from drag cancel */
  returnAnim: {
    active: boolean;
    fromX: number;
    fromY: number;
    fromScale: number;
    elapsed: number;
    duration: number;
  } | null;
}

export interface BoardCell {
  color: GemColorId;
  /** Placement squash/stretch animation time (seconds since placed) */
  placedAge: number;
  /** Subtle ambient sparkle phase offset */
  phase: number;
}

export interface ScreenRect {
  x: number;
  y: number;
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
  cx: number;
  cy: number;
}

export interface LayoutMetrics {
  mode: LayoutMode;
  viewWidth: number;
  viewHeight: number;
  boardX: number;
  boardY: number;
  boardSize: number;
  boardPad: number;
  cellSize: number;
  trayX: number;
  trayY: number;
  trayWidth: number;
  trayHeight: number;
  slotRects: Array<{ x: number; y: number; w: number; h: number; cx: number; cy: number }>;
  trayCellSize: number;
}

export interface GhostPreview {
  pieceIndex: number;
  anchorR: number;
  anchorC: number;
  valid: boolean;
  clearRows: number[];
  clearCols: number[];
  source: 'drag' | 'hover' | 'keyboard';
}

export interface DragState {
  pieceIndex: number;
  pointerId: number;
  pointerType: string;
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
  /** Smoothly eased finger-lift offset (upward on touch, 0 on mouse) */
  liftOffsetY: number;
  targetLiftY: number;
  pickupProgress: number;
  startedAt: number;
  movedBeyondTap: boolean;
}

export interface GameSnapshot {
  phase: GamePhase;
  score: number;
  bestScore: number;
  streak: number;
  maxStreak: number;
  linesCleared: number;
  placedCount: number;
  pausedByHost: boolean;
  layoutMode: LayoutMode;
  isNewBestRun: boolean;
  lastComboLabel: string;
}

export interface TrayPieceDebugInfo {
  index: number;
  width: number;
  height: number;
  used: boolean;
  validCells: GridCoord[];
}

export interface GameDebugState {
  phase: GamePhase;
  score: number;
  bestScore: number;
  streak: number;
  linesCleared: number;
  placedCount: number;
  trayPieces: TrayPieceDebugInfo[];
  boardFilledCount: number;
  pausedByHost: boolean;
  layoutMode: LayoutMode;
}

declare global {
  interface Window {
    __gameDebug?: () => GameDebugState;
    __getCellRect?: (r: number, c: number) => ScreenRect | null;
    __getTrayRect?: (index: number) => ScreenRect | null;
  }
}
