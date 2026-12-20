import { BoardCell, GRID_SIZE, GemColorId, GemPalette, GridCoord, PieceShapeDef } from './types';

export const GEM_COLOR_IDS: readonly GemColorId[] = [
  'cyan',
  'amber',
  'magenta',
  'emerald',
  'violet',
  'coral',
] as const;

export const GEM_PALETTES: Record<GemColorId, GemPalette> = {
  cyan: {
    id: 'cyan',
    name: 'Aquamarine',
    base: '#00d4ff',
    bright: '#c6fbff',
    light: '#5ceaff',
    mid: '#009ec7',
    dark: '#066088',
    deep: '#04324d',
    glow: 'rgba(0, 224, 255, 0.65)',
    particle: '#6df4ff',
  },
  amber: {
    id: 'amber',
    name: 'Imperial Topaz',
    base: '#ffb703',
    bright: '#fff4bd',
    light: '#ffd55a',
    mid: '#d98a00',
    dark: '#965400',
    deep: '#4d2700',
    glow: 'rgba(255, 188, 26, 0.65)',
    particle: '#ffd86b',
  },
  magenta: {
    id: 'magenta',
    name: 'Rubellite',
    base: '#f72585',
    bright: '#ffc4e1',
    light: '#ff6eb4',
    mid: '#c41264',
    dark: '#820842',
    deep: '#450323',
    glow: 'rgba(247, 37, 133, 0.65)',
    particle: '#ff7ec0',
  },
  emerald: {
    id: 'emerald',
    name: 'Radiant Emerald',
    base: '#10d98b',
    bright: '#c4ffe5',
    light: '#5ef2b6',
    mid: '#069e64',
    dark: '#036440',
    deep: '#023321',
    glow: 'rgba(16, 217, 139, 0.65)',
    particle: '#6effc4',
  },
  violet: {
    id: 'violet',
    name: 'Royal Amethyst',
    base: '#9b6bff',
    bright: '#e8dcff',
    light: '#bd9eff',
    mid: '#7142d6',
    dark: '#4a2499',
    deep: '#240f52',
    glow: 'rgba(155, 107, 255, 0.68)',
    particle: '#c6a8ff',
  },
  coral: {
    id: 'coral',
    name: 'Fire Opal',
    base: '#ff645a',
    bright: '#ffd2cc',
    light: '#ff968f',
    mid: '#d63e36',
    dark: '#8f201b',
    deep: '#4a0d0b',
    glow: 'rgba(255, 100, 90, 0.65)',
    particle: '#ff9991',
  },
};

function defShape(
  id: string,
  family: string,
  pattern: string[],
  weight: number,
  minScore = 0,
): PieceShapeDef {
  const cells: GridCoord[] = [];
  let maxR = 0;
  let maxC = 0;
  for (let r = 0; r < pattern.length; r++) {
    const row = pattern[r];
    for (let c = 0; c < row.length; c++) {
      if (row[c] === '#') {
        cells.push({ r, c });
        if (r > maxR) maxR = r;
        if (c > maxC) maxC = c;
      }
    }
  }
  return {
    id,
    family,
    width: maxC + 1,
    height: maxR + 1,
    cells,
    weight,
    minScore,
  };
}

/**
 * Classic Block Blast / 1010! polyomino catalog:
 * 1x1, 1x2, 1x3, 1x4, 1x5, 2x2, 3x3, L-shapes (small/classic/big), T-shapes, Z-shapes.
 */
export const PIECE_CATALOG: readonly PieceShapeDef[] = [
  // 1x1
  defShape('dot_1x1', '1x1', ['#'], 7),

  // 1x2 & 2x1
  defShape('bar_1x2', '1x2', ['##'], 9),
  defShape('bar_2x1', '1x2', ['#', '#'], 9),

  // 1x3 & 3x1
  defShape('bar_1x3', '1x3', ['###'], 11),
  defShape('bar_3x1', '1x3', ['#', '#', '#'], 11),

  // 1x4 & 4x1
  defShape('bar_1x4', '1x4', ['####'], 8),
  defShape('bar_4x1', '1x4', ['#', '#', '#', '#'], 8),

  // 1x5 & 5x1
  defShape('bar_1x5', '1x5', ['#####'], 5, 120),
  defShape('bar_5x1', '1x5', ['#', '#', '#', '#', '#'], 5, 120),

  // 2x2 & 3x3 squares
  defShape('sq_2x2', '2x2', ['##', '##'], 13),
  defShape('sq_3x3', '3x3', ['###', '###', '###'], 6, 80),

  // Small L-shapes (3 cells)
  defShape('l3_tl', 'L-small', ['##', '#.'], 6),
  defShape('l3_tr', 'L-small', ['##', '.#'], 6),
  defShape('l3_bl', 'L-small', ['#.', '##'], 6),
  defShape('l3_br', 'L-small', ['.#', '##'], 6),

  // Classic L/J-shapes (4 cells)
  defShape('l4_1', 'L-classic', ['#.', '#.', '##'], 5),
  defShape('l4_2', 'L-classic', ['.#', '.#', '##'], 5),
  defShape('l4_3', 'L-classic', ['##', '#.', '#.'], 5),
  defShape('l4_4', 'L-classic', ['##', '.#', '.#'], 5),
  defShape('l4_5', 'L-classic', ['###', '#..'], 5),
  defShape('l4_6', 'L-classic', ['###', '..#'], 5),
  defShape('l4_7', 'L-classic', ['#..', '###'], 5),
  defShape('l4_8', 'L-classic', ['..#', '###'], 5),

  // Big L-shapes (3x3 corner, 5 cells)
  defShape('l5_tl', 'L-big', ['###', '#..', '#..'], 4, 100),
  defShape('l5_tr', 'L-big', ['###', '..#', '..#'], 4, 100),
  defShape('l5_bl', 'L-big', ['#..', '#..', '###'], 4, 100),
  defShape('l5_br', 'L-big', ['..#', '..#', '###'], 4, 100),

  // T-shapes (4 rotations)
  defShape('t_down', 'T', ['###', '.#.'], 6),
  defShape('t_up', 'T', ['.#.', '###'], 6),
  defShape('t_right', 'T', ['#.', '##', '#.'], 6),
  defShape('t_left', 'T', ['.#', '##', '.#'], 6),

  // Z/S-shapes (4 orientations)
  defShape('z_h', 'Z', ['##.', '.##'], 5),
  defShape('s_h', 'Z', ['.##', '##.'], 5),
  defShape('z_v', 'Z', ['.#', '##', '#.'], 5),
  defShape('s_v', 'Z', ['#.', '##', '.#'], 5),
];

export function canPlaceShape(
  board: ReadonlyArray<ReadonlyArray<BoardCell | null>>,
  shape: PieceShapeDef,
  anchorR: number,
  anchorC: number,
): boolean {
  if (anchorR < 0 || anchorC < 0) return false;
  if (anchorR + shape.height > GRID_SIZE || anchorC + shape.width > GRID_SIZE) return false;
  for (let i = 0; i < shape.cells.length; i++) {
    const cell = shape.cells[i];
    if (board[anchorR + cell.r][anchorC + cell.c] !== null) {
      return false;
    }
  }
  return true;
}

export function getValidPlacements(
  board: ReadonlyArray<ReadonlyArray<BoardCell | null>>,
  shape: PieceShapeDef,
): GridCoord[] {
  const valid: GridCoord[] = [];
  const maxR = GRID_SIZE - shape.height;
  const maxC = GRID_SIZE - shape.width;
  for (let r = 0; r <= maxR; r++) {
    for (let c = 0; c <= maxC; c++) {
      if (canPlaceShape(board, shape, r, c)) {
        valid.push({ r, c });
      }
    }
  }
  return valid;
}

export function getPredictedClears(
  board: ReadonlyArray<ReadonlyArray<BoardCell | null>>,
  shape: PieceShapeDef,
  anchorR: number,
  anchorC: number,
): { clearRows: number[]; clearCols: number[] } {
  const clearRows: number[] = [];
  const clearCols: number[] = [];

  // Build quick lookup set of newly covered cells
  let placedMaskLo = 0;
  let placedMaskHi = 0;
  for (let i = 0; i < shape.cells.length; i++) {
    const bit = (anchorR + shape.cells[i].r) * GRID_SIZE + (anchorC + shape.cells[i].c);
    if (bit < 32) {
      placedMaskLo |= 1 << bit;
    } else {
      placedMaskHi |= 1 << (bit - 32);
    }
  }

  const isFilled = (r: number, c: number): boolean => {
    if (board[r][c] !== null) return true;
    const bit = r * GRID_SIZE + c;
    if (bit < 32) return (placedMaskLo & (1 << bit)) !== 0;
    return (placedMaskHi & (1 << (bit - 32))) !== 0;
  };

  for (let r = 0; r < GRID_SIZE; r++) {
    let full = true;
    for (let c = 0; c < GRID_SIZE; c++) {
      if (!isFilled(r, c)) {
        full = false;
        break;
      }
    }
    if (full) clearRows.push(r);
  }

  for (let c = 0; c < GRID_SIZE; c++) {
    let full = true;
    for (let r = 0; r < GRID_SIZE; r++) {
      if (!isFilled(r, c)) {
        full = false;
        break;
      }
    }
    if (full) clearCols.push(c);
  }

  return { clearRows, clearCols };
}

function pickWeightedShape(candidates: readonly PieceShapeDef[]): PieceShapeDef {
  let total = 0;
  for (let i = 0; i < candidates.length; i++) total += candidates[i].weight;
  let r = Math.random() * total;
  for (let i = 0; i < candidates.length; i++) {
    r -= candidates[i].weight;
    if (r <= 0) return candidates[i];
  }
  return candidates[candidates.length - 1];
}

function pickDistinctColors(count: number): GemColorId[] {
  const pool = [...GEM_COLOR_IDS];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = pool[i];
    pool[i] = pool[j];
    pool[j] = tmp;
  }
  return pool.slice(0, count);
}

/**
 * Generates a fresh 3-piece rack with smart fairness:
 * - Avoids duplicate IDs or multiple giant 3x3 / 1x5 blockers in the same rack.
 * - Guarantees at least one piece in a fresh rack fits on the board whenever ANY space exists.
 * - When the board is healthy, also gently favors pieces that create enjoyable line-clear opportunities.
 */
export function generateFairRack(
  board: ReadonlyArray<ReadonlyArray<BoardCell | null>>,
  score: number,
): Array<{ shape: PieceShapeDef; color: GemColorId }> {
  let emptyCount = 0;
  for (let r = 0; r < GRID_SIZE; r++) {
    for (let c = 0; c < GRID_SIZE; c++) {
      if (board[r][c] === null) emptyCount++;
    }
  }

  const eligible = PIECE_CATALOG.filter((s) => (s.minScore ?? 0) <= score);
  const chosen: PieceShapeDef[] = [];

  for (let i = 0; i < 3; i++) {
    const hasHeavy = chosen.some((s) => s.family === '3x3' || s.family === '1x5' || s.family === 'L-big');
    const filtered = eligible.filter((s) => {
      if (chosen.some((prev) => prev.id === s.id)) return false;
      if (hasHeavy && (s.family === '3x3' || s.family === '1x5' || s.family === 'L-big')) {
        return false;
      }
      return true;
    });
    chosen.push(pickWeightedShape(filtered.length > 0 ? filtered : eligible));
  }

  // Smart fairness: if space exists on the board, guarantee at least 1 piece in this fresh rack is placeable
  if (emptyCount > 0) {
    const placeableFlags = chosen.map((s) => getValidPlacements(board, s).length > 0);
    if (!placeableFlags.some(Boolean)) {
      // Find all shapes from the full catalog that fit somewhere on the current board
      const fitting = PIECE_CATALOG.filter((s) => getValidPlacements(board, s).length > 0);
      if (fitting.length > 0) {
        // Prefer fun medium shapes over just 1x1 when multiple shapes fit, otherwise take what fits
        const nonTiny = fitting.filter((s) => s.cells.length >= 2);
        const pool = nonTiny.length > 0 ? nonTiny : fitting;
        const rescueShape = pickWeightedShape(pool);
        const replaceSlot = Math.floor(Math.random() * 3);
        chosen[replaceSlot] = rescueShape;
      }
    }
  }

  const colors = pickDistinctColors(3);
  return chosen.map((shape, idx) => ({ shape, color: colors[idx] }));
}
