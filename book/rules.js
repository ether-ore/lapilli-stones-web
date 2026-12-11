// The Lapilli rules kernel, shared by the practice board and the game
// review. Pure: it knows only how stones are placed, how pairs are
// captured, and how a game record is read. No page, no DOM.
//
// Notation matches the book and the app: columns A-T without I,
// rows 1-19 counted from the bottom, the centre point is K10.

(function (createRules) {
  const rules = createRules();
  if (typeof module !== 'undefined' && module.exports) module.exports = rules;
  if (typeof window !== 'undefined') window.LapilliRules = rules;
})(function createRules() {
  'use strict';

  const SIZE = 19;
  const COLS = 'ABCDEFGHJKLMNOPQRST';
  const EMPTY = 0, BLACK = 1, WHITE = 2;
  const DIRECTIONS = [
    [0, 1], [1, 0], [1, 1], [1, -1],
    [0, -1], [-1, 0], [-1, -1], [-1, 1],
  ];

  function emptyBoard() { return new Array(SIZE * SIZE).fill(EMPTY); }
  function at(board, r, c) { return board[r * SIZE + c]; }
  function onBoard(r, c) { return r >= 0 && r < SIZE && c >= 0 && c < SIZE; }
  function other(color) { return color === BLACK ? WHITE : BLACK; }

  // Row 0 is the TOP of the board, which the notation calls 19.
  function squareName(r, c) { return COLS[c] + (SIZE - r); }

  function parseSquare(text) {
    const m = /^([A-HJ-T])(\d{1,2})$/i.exec(String(text).trim());
    if (!m) return null;
    const c = COLS.indexOf(m[1].toUpperCase());
    const row = Number(m[2]);
    if (c < 0 || row < 1 || row > SIZE) return null;
    return [SIZE - row, c];
  }

  // Place a stone with Pente's capture rule: a pair of the opponent's
  // stones flanked on both ends by the mover's stones comes off. Only
  // the stone just placed can close a bracket, so playing INTO a
  // bracket is safe -- the rule is checked outward from the new stone
  // and never the other way around. Returns the captured squares.
  function placeAndCapture(board, r, c, color) {
    board[r * SIZE + c] = color;
    const foe = other(color);
    const captured = [];
    for (const [dr, dc] of DIRECTIONS) {
      const r1 = r + dr, c1 = c + dc;
      const r2 = r + 2 * dr, c2 = c + 2 * dc;
      const r3 = r + 3 * dr, c3 = c + 3 * dc;
      if (!onBoard(r3, c3)) continue;
      if (at(board, r1, c1) === foe && at(board, r2, c2) === foe &&
          at(board, r3, c3) === color) {
        board[r1 * SIZE + c1] = EMPTY;
        board[r2 * SIZE + c2] = EMPTY;
        captured.push([r1, c1], [r2, c2]);
      }
    }
    return captured;
  }

  // A position as a short, readable link fragment:
  //   #b=K10,L11&w=J9&turn=w&cb=1
  // Stones by colour in book notation, whose turn it is, and capture
  // counts (pairs) when non-zero. Anything malformed is skipped, so a
  // hand-typed link degrades gracefully instead of failing.
  function encodePosition(state) {
    const black = [], white = [];
    for (let r = 0; r < SIZE; r++) {
      for (let c = 0; c < SIZE; c++) {
        const v = at(state.board, r, c);
        if (v === BLACK) black.push(squareName(r, c));
        else if (v === WHITE) white.push(squareName(r, c));
      }
    }
    const parts = [];
    if (black.length) parts.push('b=' + black.join(','));
    if (white.length) parts.push('w=' + white.join(','));
    parts.push('turn=' + (state.color === WHITE ? 'w' : 'b'));
    if (state.captures[BLACK]) parts.push('cb=' + state.captures[BLACK]);
    if (state.captures[WHITE]) parts.push('cw=' + state.captures[WHITE]);
    return parts.join('&');
  }

  function decodePosition(fragment) {
    const params = new URLSearchParams(String(fragment).replace(/^#/, ''));
    if (!params.has('b') && !params.has('w')) return null;
    const board = emptyBoard();
    for (const [key, color] of [['b', BLACK], ['w', WHITE]]) {
      for (const sq of (params.get(key) || '').split(',')) {
        const p = parseSquare(sq);
        if (p) board[p[0] * SIZE + p[1]] = color;
      }
    }
    const count = (k) => Math.max(0, parseInt(params.get(k) || '0', 10) || 0);
    return {
      board,
      color: params.get('turn') === 'w' ? WHITE : BLACK,
      captures: { [BLACK]: count('cb'), [WHITE]: count('cw') },
    };
  }

  // A pasted game record, in any of the notations a reader meets:
  //   the book and the app:  1. K10  2. K8 ... 17. H7 (×J8, K9)
  //   Pente.org:             1. K10 - N10  2. N7 - L8 ...
  //   a table:               1 <tab> K10 <tab> L10
  // Only the points matter, in order: move numbers, dashes, tabs and
  // [header] lines are ignored. A parenthesis after a move is that
  // move's capture note -- checked against the rule, never played.
  function parseGame(text) {
    const raw = String(text);
    if (/\[\s*Capture\s+"keryo"\s*\]/i.test(raw)) {
      return { error: 'This record uses Keryo captures (three stones at a time). '
        + 'This board plays standard pair captures only.' };
    }
    const body = raw.replace(/\[[^\]\n]*\]/g, ' ');
    const POINT = /[A-HJ-T](?:1[0-9]|[1-9])(?![0-9])/gi;
    const token = /\(([^)]*)\)|(^|[^A-Za-z0-9])([A-HJ-T](?:1[0-9]|[1-9]))(?![0-9])/gi;
    const moves = [];
    let m;
    while ((m = token.exec(body))) {
      if (m[1] !== undefined) {
        if (moves.length) {
          moves[moves.length - 1].noted =
            (m[1].match(POINT) || []).map((s) => s.toUpperCase());
        }
        continue;
      }
      const square = m[3].toUpperCase();
      moves.push({ square, rc: parseSquare(square), noted: null });
    }
    if (!moves.length) return { error: 'No moves found. Moves look like K10 or N7.' };
    return { moves };
  }

  // Play a parsed record from an empty board, White first -- as in
  // the book, the app, and Pente.org. Returns every position along
  // the way, so Undo can step back one move at a time, or an error
  // naming the move that cannot be played.
  function replayGame(moves) {
    const board = emptyBoard();
    const captures = { [BLACK]: 0, [WHITE]: 0 };
    let color = WHITE;
    let last = null;
    const positions = [];
    const pos = () => ({ board: board.slice(), captures: { ...captures }, color, last });
    for (let i = 0; i < moves.length; i++) {
      const { square, rc, noted } = moves[i];
      const [r, c] = rc;
      if (at(board, r, c) !== EMPTY) {
        return { error: `Move ${i + 1}, ${square}: that point is already taken.` };
      }
      positions.push(pos());
      const taken = placeAndCapture(board, r, c, color).map(([a, b]) => squareName(a, b));
      if (noted && noted.slice().sort().join() !== taken.slice().sort().join()) {
        const said = noted.length ? noted.join(', ') : 'nothing';
        const did = taken.length ? taken.join(', ') : 'nothing';
        return { error: `Move ${i + 1}, ${square}: the record says it captured ${said}, `
          + `but here it captures ${did}.` };
      }
      captures[color] += taken.length / 2;
      color = other(color);
      last = [r, c];
    }
    positions.push(pos());
    return { positions };
  }

  return {
    createRules,
    SIZE, COLS, EMPTY, BLACK, WHITE, DIRECTIONS,
    emptyBoard, at, onBoard, other, squareName, parseSquare, placeAndCapture,
    encodePosition, decodePosition, parseGame, replayGame,
  };
});
