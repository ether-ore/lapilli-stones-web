// Game review: read your own Lapilli Stones or Pente.org game exports and
// show, from your side of the board, what tends to go wrong -- where wins
// slipped, where losses were decided, and how much notice you had.
//
// Everything runs in this browser. Your games are read on your own machine
// and never uploaded anywhere.
//
// The rules live in rules.js (shared with the practice board). The threat
// and blame analysis below uses one-ply win/fork detection by direct simulation
// (captures included, multi-pair captures included), and a one-/two-ply
// "where was this loss decided" trace. Nothing here searches deeper than
// two plies, and it never claims to.

// The downloaded workbook embeds this same pure engine to check a reader's
// own moves offline, including defenses other than the selected example.
function createReviewTactics(R) {
  'use strict';
  const { SIZE, at, onBoard, other, placeAndCapture } = R;
  const WHITE = R.WHITE, BLACK = R.BLACK, EMPTY = R.EMPTY;
  const CAPTURE_WIN = 5;                 // captured pairs needed to win
  const AXES = [[0, 1], [1, 0], [1, 1], [1, -1]];
  const idx = (r, c) => r * SIZE + c;

  // ---- engine primitives (operate on a position {board, caps}) ----

  function makesFive(board, r, c, color) {
    for (const [dr, dc] of AXES) {
      let n = 1;
      for (const s of [1, -1]) {
        let rr = r + dr * s, cc = c + dc * s;
        while (onBoard(rr, cc) && at(board, rr, cc) === color) { n++; rr += dr * s; cc += dc * s; }
      }
      if (n >= 5) return true;
    }
    return false;
  }

  // Play one stone on a COPY; resolve captures; adjudicate the win exactly as
  // the engine does (five in a row, or reaching the capture threshold, with a
  // single placement allowed to take several pairs at once).
  function playSim(pos, r, c, color) {
    const board = pos.board.slice();
    const caps = { [WHITE]: pos.caps[WHITE], [BLACK]: pos.caps[BLACK] };
    const taken = placeAndCapture(board, r, c, color);
    caps[color] += taken.length / 2;
    let winner = null, reason = null;
    if (makesFive(board, r, c, color)) { winner = color; reason = 'five'; }
    else if (caps[color] >= CAPTURE_WIN) { winner = color; reason = 'captures'; }
    return { board, caps, taken, winner, reason };
  }

  // Empty points 8-adjacent to a `who` stone, used for move ordering.
  function nearEmpties(board, who) {
    const out = new Set();
    for (let r = 0; r < SIZE; r++) {
      for (let c = 0; c < SIZE; c++) {
        if (at(board, r, c) !== who) continue;
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            if (!dr && !dc) continue;
            const r2 = r + dr, c2 = c + dc;
            if (onBoard(r2, c2) && at(board, r2, c2) === EMPTY) out.add(idx(r2, c2));
          }
        }
      }
    }
    return out;
  }

  // How many of `me`'s pairs the opponent can capture in one move right now
  // (the pattern OPP ME ME EMPTY). Each distinct pair counted once. This is
  // "your capture exposure" -- a port of the reference engine's
  // capturable_pairs_of.
  const _DIRS8 = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]];
  function capturablePairsOf(board, me) {
    const foe = other(me);
    const seen = new Set();
    let count = 0;
    for (let r = 0; r < SIZE; r++) {
      for (let c = 0; c < SIZE; c++) {
        if (at(board, r, c) !== me) continue;
        for (const [dr, dc] of _DIRS8) {
          const ar = r + dr, ac = c + dc;           // the second ME
          if (!onBoard(ar, ac) || at(board, ar, ac) !== me) continue;
          const ends = [[r - dr, c - dc, r + 2 * dr, c + 2 * dc],
                        [r + 2 * dr, c + 2 * dc, r - dr, c - dc]];
          for (const [br, bc, cr, cc] of ends) {
            if (onBoard(br, bc) && onBoard(cr, cc)
                && at(board, br, bc) === foe && at(board, cr, cc) === EMPTY) {
              const a = idx(r, c), b = idx(ar, ac);
              const key = Math.min(a, b) * 400 + Math.max(a, b);
              if (!seen.has(key)) { seen.add(key); count++; }
            }
          }
        }
      }
    }
    return count;
  }

  // Empty points where `who`, moving now, immediately wins.
  function winPoints(pos, who) {
    const foe = other(who);
    const pts = [];
    for (const i of emptyPoints(pos.board)) {
      const r = (i / SIZE) | 0, c = i % SIZE;
      // Captures remove only enemy stones, so they cannot change the mover's
      // five through this point. Count every capture ray, even from zero pairs.
      if (makesFive(pos.board, r, c, who)) { pts.push(i); continue; }
      let pairs = pos.caps[who];
      for (const [dr, dc] of R.DIRECTIONS) {
        if (onBoard(r + 3 * dr, c + 3 * dc)
            && at(pos.board, r + dr, c + dc) === foe
            && at(pos.board, r + 2 * dr, c + 2 * dc) === foe
            && at(pos.board, r + 3 * dr, c + 3 * dc) === who) pairs++;
      }
      if (pairs >= CAPTURE_WIN) pts.push(i);
    }
    return pts;
  }

  function emptyPoints(board) {
    const out = [];
    for (let i = 0; i < board.length; i++) if (board[i] === EMPTY) out.push(i);
    return out;
  }

  // All candidate sets are returned sorted by board index, so every place
  // that names a single representative move (the save you missed, the move
  // that would have prevented the fork) is deterministic and does not depend
  // on Set/hash iteration order. The COUNTS never depend on order.
  function forkSquares(pos, who) {
    const out = [];
    for (const i of emptyPoints(pos.board)) {
      const r = (i / SIZE) | 0, c = i % SIZE;
      const res = playSim(pos, r, c, who);
      if (res.winner === who) continue;
      if (winPoints({ board: res.board, caps: res.caps }, who).length >= 2) out.push(i);
    }
    return out.sort((a, b) => a - b);
  }

  function defensiveCandidates(pos, me, opp) {
    const cand = new Set(winPoints(pos, me));
    for (const i of winPoints(pos, opp)) cand.add(i);
    // An existing winning threat can only be stopped by winning ourselves,
    // occupying its winning point, or capturing one of the opponent's stones.
    for (const i of myCaptureMoves(pos, me, opp)) cand.add(i);
    return [...cand].sort((a, b) => a - b);
  }

  function lostInOne(pos, me, opp) {
    if (winPoints(pos, opp).length === 0) return false;
    for (const i of defensiveCandidates(pos, me, opp)) {
      const r = (i / SIZE) | 0, c = i % SIZE;
      const res = playSim(pos, r, c, me);
      if (res.winner === me) return false;
      if (winPoints({ board: res.board, caps: res.caps }, opp).length === 0) return false;
    }
    return true;
  }

  function myCaptureMoves(pos, me, opp) {
    const out = new Set();
    for (const i of nearEmpties(pos.board, opp)) {
      const r = (i / SIZE) | 0, c = i % SIZE;
      if (playSim(pos, r, c, me).taken.length > 0) out.add(i);
    }
    return out;
  }

  function threatCandidates(pos, side, opp) {
    const cand = new Set(winPoints(pos, side));
    for (const i of winPoints(pos, opp)) cand.add(i);
    for (const i of forkSquares(pos, side)) cand.add(i);
    for (const i of forkSquares(pos, opp)) cand.add(i);
    for (const i of myCaptureMoves(pos, side, opp)) cand.add(i);
    if (pos.caps[opp] >= 1) for (const i of nearEmpties(pos.board, side)) cand.add(i);
    return [...cand].sort((a, b) => a - b);
  }

  // Return a concrete refutation, or null if no reply forces the loss.
  function forcingReply(pos, me, opp, first = []) {
    for (const oi of new Set([...first, ...emptyPoints(pos.board)])) {
      if (pos.board[oi] !== EMPTY) continue;
      const after = playSim(pos, (oi / SIZE) | 0, oi % SIZE, opp);
      if (after.winner === opp || lostInOne(after, me, opp)) return oi;
    }
    return null;
  }

  // Not yet one-move-lost. Return [true, move] if some move leaves you safe
  // against every opponent reply; [false, null] if the opponent can force you
  // one-move-lost next turn. Exact to two plies.
  function forkPreventable(pos, me, opp) {
    // Tactical candidates order the search; the fallback includes EVERY legal
    // move. Quiet defenses and capture forks must never be pruned as impossible.
    const mine = new Set([...threatCandidates(pos, me, opp), ...emptyPoints(pos.board)]);
    const replies = forkSquares(pos, opp);
    for (const mi of mine) {
      const mr = (mi / SIZE) | 0, mc = mi % SIZE;
      const afterMe = playSim(pos, mr, mc, me);
      if (afterMe.winner === me) return [true, mi];
      const pm = { board: afterMe.board, caps: afterMe.caps };
      if (winPoints(pm, opp).length) continue;
      if (forcingReply(pm, me, opp, replies) === null) return [true, mi];
    }
    return [false, null];
  }

  // Not one-move-lost, but the opponent has a winning point: the move you
  // could have played to survive this turn. [move, kind] or [null, null].
  function findSave(pos, me, opp) {
    for (const i of defensiveCandidates(pos, me, opp)) {
      const r = (i / SIZE) | 0, c = i % SIZE;
      const res = playSim(pos, r, c, me);
      if (res.winner === me) return [i, 'own-win'];
      if (winPoints({ board: res.board, caps: res.caps }, opp).length === 0)
        return [i, res.taken.length > 0 ? 'capture' : 'block'];
    }
    return [null, null];
  }

  return { makesFive, playSim, nearEmpties, winPoints, forkSquares, lostInOne,
    forkPreventable, forcingReply, findSave, capturablePairsOf, emptyPoints, idx };
}

(function () {
  'use strict';
  const R = (typeof window !== 'undefined' && window.LapilliRules)
    || (typeof require === 'function' ? require('./rules.js') : null);
  const { SIZE, COLS, WHITE, BLACK, EMPTY, emptyBoard, at, other, squareName,
          parseSquare, parseGame, encodePosition } = R;
  const { makesFive, playSim, nearEmpties, winPoints, forkSquares, lostInOne,
          forkPreventable, findSave, capturablePairsOf, emptyPoints, idx } = createReviewTactics(R);
  const seatColor = (seat) => (seat === 'first' ? WHITE : BLACK);
  const nameAt = (i) => squareName(Math.floor(i / SIZE), i % SIZE);

  // ---- parsing (both export formats -> one shape) ----

  function headersOf(text) {
    const h = {};
    const re = /\[(\w[\w ]*?) "(.*?)"\]/g;
    let m; while ((m = re.exec(text))) h[m[1]] = m[2];
    return h;
  }

  function detectFormat(text) {
    if (/\[(?:Lapilli|First|Second)\b/.test(text)) return 'lapilli';
    if (/\[(?:Player 1 Name|Site "Pente)/i.test(text)) return 'pente';
    return null;
  }

  // Returns a normalized game, or { error } / null if it is not a game record.
  function parseAny(text, name) {
    const fmt = detectFormat(text);
    if (!fmt) return null;
    const h = headersOf(text);
    if (fmt === 'lapilli' && h.Capture && h.Capture.toLowerCase() !== 'standard')
      return { name, format: fmt, error: 'Unsupported capture rule: ' + h.Capture };
    const body = text.replace(/\[[^\]\n]*\]/g, '').trim();
    // The app can record a resignation before the first move. Accept only
    // this explicit off-board outcome, not arbitrary empty/failed parses.
    const emptyResignation = fmt === 'lapilli' && !body && h.By === 'resignation'
      && (h.Winner === 'First' || h.Winner === 'Second');
    for (const token of body.match(/\b[A-Z]\d+\b/gi) || []) {
      if (!parseSquare(token)) return { name, format: fmt, error: 'Invalid point: ' + token };
    }
    const parsed = parseGame(text);
    if (parsed.error && !emptyResignation) return { name, format: fmt, error: parsed.error };
    if (fmt === 'pente' && h.Game && h.Game.toLowerCase() !== 'pente')
      return { name, format: fmt, error: 'Unsupported game variant: ' + h.Game };
    const points = emptyResignation ? [] : parsed.moves;
    if (fmt === 'lapilli') {
      const w = h.Winner;
      return {
        name, format: 'lapilli', headers: h, points,
        first: h.First || 'First', second: h.Second || 'Second',
        resultWinnerSeat: w === 'First' ? 'first' : w === 'Second' ? 'second' : null,
        resultStatus: w === 'First' || w === 'Second' ? 'decisive'
          : /^draw$/i.test(w || '') ? 'draw' : w === '*' ? 'unfinished' : 'unknown',
        winReasonHeader: h.By || null,
        date: h.Date || '', timeControl: h.Source || '',
      };
    }
    const res = h.Result;
    return {
      name, format: 'pente', headers: h, points,
      first: h['Player 1 Name'] || 'Player 1', second: h['Player 2 Name'] || 'Player 2',
      resultWinnerSeat: res === '1-0' ? 'first' : res === '0-1' ? 'second' : null,
      resultStatus: res === '1-0' || res === '0-1' ? 'decisive'
        : res === '1/2-1/2' ? 'draw' : res === '*' ? 'unfinished' : 'unknown',
      winReasonHeader: null,
      date: h.Date || '', timeControl: h.TimeControl || '',
    };
  }

  // Which name is the subject? Prefer an explicit "You" (Lapilli); otherwise
  // the name that appears in the most games (your username on Pente.org).
  function playerTally(games) {
    const count = new Map();
    for (const g of games) {
      if (!g || g.error) continue;
      for (const nm of [g.first, g.second]) count.set(nm, (count.get(nm) || 0) + 1);
    }
    return count;
  }
  function pickMe(games) {
    const count = playerTally(games);
    if (count.has('You')) return 'You';
    let best = null, bestN = -1;
    for (const [nm, n] of count) {
      const isAI = /^AI(\s|\()/i.test(nm);
      if (!isAI && n > bestN) { best = nm; bestN = n; }
    }
    return best;
  }

  // ---- per-loss blame trace ----

  function traceLoss(game, meColor) {
    const opp = other(meColor);
    let pos = { board: emptyBoard(), caps: { [WHITE]: 0, [BLACK]: 0 } };
    let pnr = null, prevMy = null, curMy = null, winner = null, winReason = null;

    for (let i = 0; i < game.points.length; i++) {
      const mover = (i % 2 === 0) ? WHITE : BLACK;
      const [r, c] = game.points[i].rc;
      if (mover === meColor && winner === null) {
        prevMy = curMy;
        curMy = { ply: i + 1, board: pos.board.slice(), caps: { ...pos.caps }, move: game.points[i].square };
        if (!lostInOne(pos, meColor, opp)) pnr = null;
        else if (pnr === null) {
          pnr = { ply: i + 1, board: pos.board.slice(), caps: { ...pos.caps }, previous: prevMy,
                  oppWin: winPoints(pos, opp).map((p) => squareName((p / SIZE) | 0, p % SIZE)) };
        }
      }
      const res = playSim(pos, r, c, mover);
      pos = { board: res.board, caps: res.caps };
      if (winner === null && res.winner !== null) { winner = res.winner; winReason = res.reason; }
    }

    const out = { pnr, winner, winReason, preventable: null, preventMove: null,
                  blamePly: null, blamedMove: null, missedSave: null, missedSaveKind: null,
                  missedSavePly: null, practice: null };
    if (pnr !== null) {
      if (pnr.previous !== null) {
        const prev = pnr.previous;
        const pg = { board: prev.board, caps: prev.caps };
        const [ok, mv] = forkPreventable(pg, meColor, opp);
        out.preventable = ok; out.blamePly = prev.ply; out.blamedMove = prev.move;
        if (ok && mv !== null) {
          out.preventMove = squareName((mv / SIZE) | 0, mv % SIZE);
          out.practice = { ply: prev.ply, board: prev.board.slice(), captures: { ...prev.caps }, color: meColor };
        }
      }
    } else if (winReason === 'five' && curMy !== null) {
      const fg = { board: curMy.board, caps: curMy.caps };
      const [mv, kind] = findSave(fg, meColor, opp);
      if (mv !== null) {
        out.missedSave = squareName((mv / SIZE) | 0, mv % SIZE);
        out.missedSaveKind = kind; out.missedSavePly = curMy.ply; out.blamedMove = curMy.move;
        out.practice = { ply: curMy.ply, board: curMy.board.slice(), captures: { ...curMy.caps }, color: meColor };
      }
    }
    return out;
  }

  // Opponent winpts / fork counts along the last `tail` plies, for display.
  function timelineTail(game, meColor, tail) {
    const opp = other(meColor);
    let pos = { board: emptyBoard(), caps: { [WHITE]: 0, [BLACK]: 0 } };
    const line = [];
    for (let i = 0; i < game.points.length; i++) {
      const mover = (i % 2 === 0) ? WHITE : BLACK;
      const [r, c] = game.points[i].rc;
      const res = playSim(pos, r, c, mover);
      pos = { board: res.board, caps: res.caps };
      line.push({ ply: i + 1, who: mover === meColor ? 'you' : 'opp', move: game.points[i].square,
                  winpts: winPoints(pos, opp).length, forks: forkSquares(pos, opp).length });
    }
    return line.slice(-tail);
  }

  // ---- whole-set aggregation (deepdive.py + blame.py + record/capture) ----

  function validateGame(game) {
    if (game.error) return { error: game.error };
    const emptyResignation = game.format === 'lapilli' && game.winReasonHeader === 'resignation'
      && (game.resultWinnerSeat === 'first' || game.resultWinnerSeat === 'second');
    if (!Array.isArray(game.points) || (!game.points.length && !emptyResignation)) return { error: 'No moves found.' };
    let pos = { board: emptyBoard(), caps: { [WHITE]: 0, [BLACK]: 0 } };
    let winner = null, reason = null;
    for (let i = 0; i < game.points.length; i++) {
      const move = game.points[i], rc = parseSquare(move.square);
      const prefix = `Move ${i + 1}, ${move.square}: `;
      if (!rc || !Array.isArray(move.rc) || rc[0] !== move.rc[0] || rc[1] !== move.rc[1])
        return { error: prefix + 'invalid point.' };
      if (winner !== null) return { error: prefix + 'the game has already ended.' };
      if (at(pos.board, ...rc) !== EMPTY) return { error: prefix + 'that point is already taken.' };
      const res = playSim(pos, ...rc, i % 2 === 0 ? WHITE : BLACK);
      if (move.noted && move.noted.slice().sort().join(',') !==
          res.taken.map(([r, c]) => squareName(r, c)).sort().join(','))
        return { error: prefix + 'capture note does not match the rules.', capMismatch: i + 1 };
      pos = res;
      winner = res.winner; reason = res.reason;
    }
    const engineSeat = winner === WHITE ? 'first' : winner === BLACK ? 'second' : null;
    const status = game.resultStatus || (game.resultWinnerSeat ? 'decisive' : 'unknown');
    if (engineSeat && ((game.resultWinnerSeat && game.resultWinnerSeat !== engineSeat)
        || status === 'draw' || status === 'unfinished'))
      return { error: 'The recorded result conflicts with the on-board winner.', inconsistent: true };
    return { winner, reason, winnerSeat: engineSeat || game.resultWinnerSeat,
      status: engineSeat ? 'decisive' : status, inferred: !!engineSeat && !game.resultWinnerSeat };
  }

  function analyzeAll(allGames, meName) {
    const games = [];
    const gate = { read: 0, consistent: 0, inferred: 0, headerOnly: 0,
      inconsistent: [], capMismatch: [], rejected: [] };
    for (const g of allGames) {
      if (!g) continue;
      const meSeat = g.first === meName ? 'first' : g.second === meName ? 'second' : null;
      if (!meSeat && !g.error) continue;
      gate.read++;
      const valid = validateGame(g);
      if (valid.error) {
        gate.rejected.push({ name: g.name, error: valid.error });
        if (valid.inconsistent) gate.inconsistent.push(g.name);
        if (valid.capMismatch) gate.capMismatch.push(g.name + ' @' + valid.capMismatch);
        continue;
      }
      if (valid.inferred) gate.inferred++;
      else if (valid.winner !== null) gate.consistent++;
      else if (valid.status === 'decisive') gate.headerOnly++;
      games.push({ ...g, meSeat, resultWinnerSeat: valid.winnerSeat, resultStatus: valid.status });
    }

    const counts = () => ({ W: 0, L: 0, draw: 0, unfinished: 0, unknown: 0 });
    const seat = { first: counts(), second: counts() };
    const endWin = new Map(), endLoss = new Map();
    const lossAnatomy = new Map();
    const capFor = { win: [], loss: [] }, capAgainst = { win: [], loss: [] };
    let totalPairsLost = 0;
    const missedLost = [], missedWon = [];
    const blame = { savable: [], forcedPrevent: [], forcedDeep: [], captureOut: [] };
    const firstCapWins = [], firstCapLosses = [], exposureAvgs = [];
    const byDay = new Map();
    const perGame = [], lessons = [];

    const bump = (m, k) => m.set(k, (m.get(k) || 0) + 1);
    const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN);
    const median = (a) => {
      if (!a.length) return null;
      const s = [...a].sort((x, y) => x - y), m = s.length >> 1;
      return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
    };
    const round2 = (x) => (Number.isFinite(x) ? Math.round(x * 100) / 100 : '');

    for (const g of games) {
      const meColor = seatColor(g.meSeat);
      const opp = other(meColor);
      const won = g.resultWinnerSeat === g.meSeat;
      const lost = g.resultWinnerSeat !== null && g.resultWinnerSeat !== undefined && !won;
      const outcome = won ? 'W' : lost ? 'L' : g.resultStatus;
      const decisions = new Map();
      // One exercise per decision. An immediate win takes priority over a
      // second label for the same move. File names need not be unique.
      function lesson(kind, ply, before, answer, color = meColor) {
        if (decisions.has(ply)) return;
        const position = encodePosition({ board: before.board, captures: before.caps, color });
        decisions.set(ply, { game: perGame.length, kind, ply, position, answer,
          played: g.points[ply - 1].square, reply: g.points[ply]?.square || null });
      }

      // one replay for record / capture race / missed wins / loss anatomy /
      // capture-exposure timing / the validation gate
      let pos = { board: emptyBoard(), caps: { [WHITE]: 0, [BLACK]: 0 } };
      let engWinner = null, engReason = null;
      let thisMissed = 0, firstCap = null;
      let lastDecision, beforeFinish;
      const expSamples = [];
      for (let i = 0; i < g.points.length; i++) {
        const mover = (i % 2 === 0) ? WHITE : BLACK;
        const [r, c] = g.points[i].rc;
        if (i === g.points.length - 2) lastDecision = pos;
        if (i === g.points.length - 1) beforeFinish = pos;
        if (mover === meColor && engWinner === null) {
          const mywp = winPoints(pos, meColor);
          if (mywp.length && !mywp.includes(idx(r, c))) {
            thisMissed++;
            const rec = { gid: g.name, ply: i + 1,
                          win: squareName((mywp[0] / SIZE) | 0, mywp[0] % SIZE),
                          played: g.points[i].square, seat: g.meSeat };
            if (won || lost) (won ? missedWon : missedLost).push(rec);
            lesson('win', rec.ply, pos, rec.win);
          }
          expSamples.push(capturablePairsOf(pos.board, meColor));
        }
        const res = playSim(pos, r, c, mover);
        pos = { board: res.board, caps: res.caps };
        if (mover === opp && res.taken.length > 0 && firstCap === null) firstCap = i + 1;
        if (engWinner === null && res.winner !== null) { engWinner = res.winner; engReason = res.reason; }
      }

      seat[g.meSeat][outcome] += 1;
      const reason = engReason || (won || lost ? 'off-board result' : g.resultStatus);
      if (won || lost) bump(won ? endWin : endLoss, reason);
      const cf = pos.caps[meColor], ca = pos.caps[opp];
      if (won || lost) {
        capFor[won ? 'win' : 'loss'].push(cf); capAgainst[won ? 'win' : 'loss'].push(ca);
      }
      totalPairsLost += ca;

      const expAvg = expSamples.length ? mean(expSamples) : 0;
      exposureAvgs.push(expAvg);
      if (firstCap !== null && (won || lost)) (won ? firstCapWins : firstCapLosses).push(firstCap);
      const day = byDay.get(g.date) || counts();
      day[outcome] += 1; byDay.set(g.date, day);

      // blame trace: only decisively-coded losses confirmed lost on the board
      let thisBucket = '';
      const decisiveLoss = lost;
      if (decisiveLoss) {
        const tr = traceLoss(g, meColor);
        if (tr.winner === opp) {
          if (tr.preventMove) {
            lesson('prevent', tr.blamePly, tr.pnr.previous, tr.preventMove);
          } else if (tr.pnr) {
            // No verified escape in the search window. Switch sides and
            // teach the winning move without inventing an earlier defense.
            lesson('finish', g.points.length, beforeFinish, g.points.at(-1).square, opp);
          } else if (lastDecision) {
            if (tr.missedSave) {
              lesson(tr.missedSaveKind, tr.missedSavePly, lastDecision, tr.missedSave);
            } else {
              // A loss by captures can also be preventable. Sometimes the
              // player's last stone *created* the opponent's winning pair.
              const [save, kind] = findSave(lastDecision, meColor, opp);
              if (winPoints(lastDecision, opp).length && save !== null) {
                lesson(kind, g.points.length - 1, lastDecision, nameAt(save));
              } else {
                const target = idx(...g.points.at(-1).rc);
                for (const i of new Set([target, ...emptyPoints(lastDecision.board)])) {
                  if (lastDecision.board[i] !== EMPTY) continue;
                  const next = playSim(lastDecision, Math.floor(i / SIZE), i % SIZE, meColor);
                  if (next.winner === meColor || !winPoints(next, opp).length) {
                    lesson('exposure', g.points.length - 1, lastDecision, nameAt(i));
                    break;
                  }
                }
              }
            }
          }
          const rec = { gid: g.name, seat: g.meSeat, opp: g.meSeat === 'first' ? g.second : g.first,
                        winReason: tr.winReason, plies: g.points.length,
                        pnrPly: tr.pnr ? tr.pnr.ply : null, pnrOppWin: tr.pnr ? tr.pnr.oppWin : null,
                        pnrBoard: tr.pnr ? tr.pnr.board : null,
                        preventable: tr.preventable, preventMove: tr.preventMove,
                        blamePly: tr.blamePly, blamedMove: tr.blamedMove,
                        missedSave: tr.missedSave, missedSaveKind: tr.missedSaveKind,
                        missedSavePly: tr.missedSavePly, practice: tr.practice, meColor };
          if (tr.winReason === 'captures') {
            blame.captureOut.push(rec); thisBucket = 'capture-out';
            bump(lossAnatomy, 'captured out (lost 5 pairs)');
          }
          else if (tr.pnr) {
            bump(lossAnatomy, 'unavoidable on the final turn (earlier mistake)');
            if (tr.preventable) { blame.forcedPrevent.push(rec); thisBucket = 'forced-preventable'; }
            else { blame.forcedDeep.push(rec); thisBucket = 'forced-deep'; }
          } else {
            blame.savable.push(rec); thisBucket = 'savable';
            bump(lossAnatomy, 'missed saving move (' + tr.missedSaveKind + ')');
          }
        } else bump(lossAnatomy, 'off-board result / no on-board finish');
      }

      lessons.push(...decisions.values());
      perGame.push({
        game: g.name, format: g.format, date: g.date, seat: g.meSeat,
        opponent: g.meSeat === 'first' ? g.second : g.first,
        result: g.resultWinnerSeat || g.resultStatus, outcome: won ? 'win' : lost ? 'loss' : g.resultStatus,
        won: won ? 1 : lost ? 0 : '', plies: g.points.length,
        engine_winner: engWinner === WHITE ? 'first' : engWinner === BLACK ? 'second' : '',
        engine_reason: engReason || '',
        caps_for: cf, caps_against: ca, missed_wins: thisMissed,
        first_cap_against_ply: firstCap === null ? '' : firstCap,
        avg_exposure: round2(expAvg), loss_type: thisBucket,
      });
    }

    const n = games.length;
    const wins = seat.first.W + seat.second.W, losses = seat.first.L + seat.second.L;
    const draws = seat.first.draw + seat.second.draw;
    const unfinished = seat.first.unfinished + seat.second.unfinished;
    const unknown = seat.first.unknown + seat.second.unknown;
    const five = blame.savable.length + blame.forcedPrevent.length + blame.forcedDeep.length;
    const findable = blame.savable.length + blame.forcedPrevent.length;
    const saveKinds = new Map();
    for (const r of blame.savable) bump(saveKinds, r.missedSaveKind || 'unknown');
    const session = { single: counts(), multi: counts() };
    for (const [, c] of byDay) {
      const b = Object.values(c).reduce((a, v) => a + v, 0) === 1 ? session.single : session.multi;
      for (const key of Object.keys(c)) b[key] += c[key];
    }

    return {
      meName, n, wins, losses, draws, unfinished, unknown, seat,
      endWin: [...endWin.entries()], endLoss: [...endLoss.entries()],
      lossAnatomy: [...lossAnatomy.entries()].sort((a, b) => b[1] - a[1]),
      capture: {
        winFor: mean(capFor.win), winAgainst: mean(capAgainst.win),
        lossFor: mean(capFor.loss), lossAgainst: mean(capAgainst.loss),
        totalPairsLost,
      },
      captureTiming: {
        firstWins: median(firstCapWins), firstLosses: median(firstCapLosses),
        avgExposure: mean(exposureAvgs),
      },
      session, gate, perGame, lessons,
      missedLost, missedWon,
      blame: {
        decisive: five + blame.captureOut.length, five,
        savable: blame.savable.length, forcedPrevent: blame.forcedPrevent.length,
        forcedDeep: blame.forcedDeep.length, captureOut: blame.captureOut.length,
        findable, saveKinds: [...saveKinds.entries()],
        examples: { savable: blame.savable[0] || null, forcedPrevent: blame.forcedPrevent[0] || null },
      },
    };
  }

  // ---- ZIP reading (store + deflate; dependency-free) ----

  // Defaults approved for browser imports; callers may supply smaller/larger
  // budgets explicitly through unzip(buffer, limits) or LapilliReviewLimits.
  const ZIP_LIMITS = Object.freeze({ maxEntries: 10000, maxEntryBytes: 5 * 1024 * 1024,
    maxTotalBytes: 100 * 1024 * 1024, maxArchiveBytes: 100 * 1024 * 1024 });

  function zipLimits(overrides = {}) {
    const limits = { ...ZIP_LIMITS, ...overrides };
    for (const key of Object.keys(ZIP_LIMITS)) {
      if (!Number.isSafeInteger(limits[key]) || limits[key] < 0)
        throw new Error('Invalid import limit: ' + key);
    }
    return limits;
  }

  const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
    for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
    return n >>> 0;
  });
  function crc32(bytes) {
    let crc = 0xffffffff;
    for (const b of bytes) crc = CRC_TABLE[(crc ^ b) & 255] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
  }

  async function inflateRaw(bytes, maxBytes = ZIP_LIMITS.maxEntryBytes) {
    const ds = new DecompressionStream('deflate-raw');
    const reader = new Response(bytes).body.pipeThrough(ds).getReader();
    const chunks = [];
    let length = 0;
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        length += value.byteLength;
        if (length > maxBytes) throw new Error('Decompressed entry exceeds its size limit.');
        chunks.push(value);
      }
    } finally {
      await reader.cancel().catch(() => {});
    }
    const out = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) { out.set(chunk, offset); offset += chunk.byteLength; }
    return out;
  }

  // Returns [{ name, bytes }] for file entries, reading sizes from the central
  // directory (authoritative even when a local header used a data descriptor).
  async function unzip(arrayBuffer, overrides) {
    const limits = zipLimits(overrides);
    const dv = new DataView(arrayBuffer);
    const u8 = new Uint8Array(arrayBuffer);
    const len = u8.length;
    if (len > limits.maxArchiveBytes) throw new Error('ZIP exceeds the archive size limit.');
    const need = (offset, size, end = len) => {
      if (offset < 0 || size < 0 || offset > end - size)
        throw new Error('Truncated or invalid ZIP entry boundary.');
    };
    // find End Of Central Directory (0x06054b50), scanning back over the comment
    let eocd = -1;
    for (let i = len - 22; i >= 0 && i >= len - 22 - 65536; i--) {
      if (dv.getUint32(i, true) === 0x06054b50 && i + 22 + dv.getUint16(i + 20, true) === len) {
        eocd = i; break;
      }
    }
    if (eocd < 0) throw new Error('Not a ZIP file (no end-of-central-directory record).');
    const count = dv.getUint16(eocd + 10, true);
    if (dv.getUint16(eocd + 4, true) || dv.getUint16(eocd + 6, true)
        || dv.getUint16(eocd + 8, true) !== count) throw new Error('Multi-disk ZIPs are not supported.');
    const cdSize = dv.getUint32(eocd + 12, true);
    let p = dv.getUint32(eocd + 16, true);   // central directory offset
    if (count === 0xffff || cdSize === 0xffffffff || p === 0xffffffff)
      throw new Error('ZIP64 archives are not supported.');
    if (count > limits.maxEntries) throw new Error('ZIP exceeds the entry-count limit.');
    const cdStart = p, cdEnd = p + cdSize;
    need(p, cdSize, eocd);
    if (cdEnd !== eocd) throw new Error('Invalid ZIP central directory size.');
    const entries = [];
    let total = 0;
    const out = [];
    for (let e = 0; e < count; e++) {
      need(p, 46, cdEnd);
      if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('Invalid ZIP central directory entry.');
      const flags = dv.getUint16(p + 8, true);
      const method = dv.getUint16(p + 10, true);
      const crc = dv.getUint32(p + 16, true);
      const compSize = dv.getUint32(p + 20, true);
      const size = dv.getUint32(p + 24, true);
      const nameLen = dv.getUint16(p + 28, true);
      const extraLen = dv.getUint16(p + 30, true);
      const commentLen = dv.getUint16(p + 32, true);
      const localOff = dv.getUint32(p + 42, true);
      need(p + 46, nameLen + extraLen + commentLen, cdEnd);
      const name = new TextDecoder('utf-8').decode(u8.subarray(p + 46, p + 46 + nameLen));
      if (flags & (1 | 0x40)) throw new Error(name + ': encrypted ZIP entries are not supported.');
      if (method !== 0 && method !== 8) throw new Error(name + ': unsupported ZIP compression method ' + method + '.');
      if (size === 0xffffffff || compSize === 0xffffffff || localOff === 0xffffffff)
        throw new Error(name + ': ZIP64 entries are not supported.');
      if (dv.getUint16(p + 34, true)) throw new Error(name + ': multi-disk ZIP entry.');
      if (size > limits.maxEntryBytes) throw new Error(name + ': entry exceeds the size limit.');
      total += size;
      if (total > limits.maxTotalBytes) throw new Error('ZIP exceeds the total decompressed size limit.');
      const nameStart = p + 46;
      p += 46 + nameLen + extraLen + commentLen;
      need(localOff, 30, cdStart);
      if (dv.getUint32(localOff, true) !== 0x04034b50) throw new Error(name + ': invalid local ZIP header.');
      if (dv.getUint16(localOff + 6, true) !== flags || dv.getUint16(localOff + 8, true) !== method)
        throw new Error(name + ': ZIP headers disagree.');
      const lNameLen = dv.getUint16(localOff + 26, true);
      const lExtraLen = dv.getUint16(localOff + 28, true);
      const dataStart = localOff + 30 + lNameLen + lExtraLen;
      need(localOff + 30, lNameLen + lExtraLen, cdStart);
      if (lNameLen !== nameLen || !u8.subarray(localOff + 30, localOff + 30 + lNameLen)
        .every((b, i) => b === u8[nameStart + i])) throw new Error(name + ': ZIP filenames disagree.');
      need(dataStart, compSize, cdStart);
      let end = dataStart + compSize;
      if (flags & 8) {
        need(end, 12, cdStart);
        // Data descriptors may include a signature. The central directory
        // remains authoritative; validate the descriptor against it.
        if (dv.getUint32(end, true) === 0x08074b50) end += 4;
        need(end, 12, cdStart);
        if (dv.getUint32(end, true) !== crc || dv.getUint32(end + 4, true) !== compSize
            || dv.getUint32(end + 8, true) !== size) throw new Error(name + ': invalid ZIP data descriptor.');
        end += 12;
      } else if (dv.getUint32(localOff + 14, true) !== crc || dv.getUint32(localOff + 18, true) !== compSize
          || dv.getUint32(localOff + 22, true) !== size) throw new Error(name + ': ZIP sizes or CRCs disagree.');
      entries.push({ name, method, crc, size, compSize, dataStart, localOff, end });
    }
    if (p !== cdEnd) throw new Error('ZIP entry count does not match the directory.');
    const ranges = [...entries].sort((a, b) => a.localOff - b.localOff);
    for (let i = 1; i < ranges.length; i++) {
      if (ranges[i].localOff < ranges[i - 1].end) throw new Error('Overlapping ZIP entries.');
    }
    for (const en of entries) {
      const { name, method, size, crc, dataStart, compSize } = en;
      const comp = u8.subarray(dataStart, dataStart + compSize);
      let bytes;
      if (method === 0) bytes = comp;
      else bytes = await inflateRaw(comp, size);
      if (bytes.length !== size) throw new Error(name + ': decompressed size does not match the ZIP header.');
      if (crc32(bytes) !== crc) throw new Error(name + ': ZIP CRC mismatch (corrupt entry).');
      if (!name.endsWith('/')) out.push({ name, bytes });
    }
    return out;
  }

  const isGameEntry = (name) => {
    const base = name.split('/').pop();
    return !name.startsWith('__MACOSX/') && !base.startsWith('._') && !name.endsWith('/');
  };

  const api = {
    createReviewTactics, createRules: R.createRules,
    SIZE, COLS, WHITE, BLACK, EMPTY, makesFive, playSim, nearEmpties, winPoints,
    forkSquares, lostInOne, forkPreventable, findSave, traceLoss, timelineTail,
    headersOf, detectFormat, parseAny, pickMe, playerTally, validateGame, analyzeAll,
    unzip, inflateRaw, isGameEntry, ZIP_LIMITS, zipLimits, encodePosition,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.LapilliReview = api;

  // The lesson page and Node only need the analysis API.
  if (typeof document === 'undefined' || !document.getElementById('file')) return;

  // ============================ the page ============================
  require_ui(api);
})();

// UI is defined as a named function so the analysis half stays readable and
// the Node path above can return before any DOM work.
function require_ui(A) {
  'use strict';
  const { SIZE, COLS, WHITE, BLACK } = A;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

  let loadedGames = [];     // normalized games
  let skipped = 0;
  let lastRes = null;       // last analysis result, for the data exports
  let closeWorkbook = null, reviewScroll = 0;
  let importVersion = 0;    // only the latest selection may publish state

  const drop = $('drop'), fileInput = $('file'), status = $('loadMsg');
  const whoWrap = $('whoWrap'), whoSel = $('who'), runBtn = $('run'), report = $('report');

  function setStatus(msg) { status.textContent = msg; }

  function clearResult() {
    if (closeWorkbook) { backToReview(); closeWorkbook(); closeWorkbook = null; }
    lastRes = null;
    report.innerHTML = '';
    $('reportTools').hidden = true;
  }

  async function ingestFiles(fileList, sample = false) {
    const version = ++importVersion;
    loadedGames = []; skipped = 0;
    clearResult(); whoWrap.hidden = true; whoSel.innerHTML = ''; runBtn.disabled = true;
    const files = [...fileList];
    if (!files.length) { setStatus('No files selected.'); return; }
    setStatus('Reading…');
    const texts = [];   // { name, text }
    let limits, bytesRead = 0, entriesRead = 0;
    try {
      limits = A.zipLimits(window.LapilliReviewLimits);
      if (files.length > limits.maxEntries) throw new Error('Too many files selected.');
    } catch (e) { setStatus(e.message); return; }
    for (const f of files) {
      const lower = f.name.toLowerCase();
      try {
        if (lower.endsWith('.zip')) {
          if (f.size > limits.maxArchiveBytes) throw new Error('ZIP exceeds the archive size limit.');
          const buffer = await f.arrayBuffer();
          if (version !== importVersion) return;
          const entries = await A.unzip(buffer, { ...limits, maxEntries: limits.maxEntries - entriesRead,
            maxTotalBytes: limits.maxTotalBytes - bytesRead });
          if (version !== importVersion) return;
          entriesRead += entries.length;
          for (const en of entries) {
            bytesRead += en.bytes.byteLength;
            if (!A.isGameEntry(en.name)) continue;
            texts.push({ name: en.name.split('/').pop(), text: new TextDecoder('utf-8').decode(en.bytes) });
          }
        } else {
          if (f.size > limits.maxEntryBytes) throw new Error('File exceeds the entry size limit.');
          const text = await f.text();
          if (version !== importVersion) return;
          const size = new TextEncoder().encode(text).byteLength;
          if (size > limits.maxEntryBytes) throw new Error('File exceeds the entry size limit.');
          bytesRead += size; entriesRead++;
          texts.push({ name: f.name, text });
        }
        if (bytesRead > limits.maxTotalBytes || entriesRead > limits.maxEntries)
          throw new Error('Selection exceeds the total import limit.');
      } catch (e) {
        if (version === importVersion) setStatus('Could not read ' + f.name + ': ' + e.message);
        return;
      }
    }
    const games = [];
    let nonGames = 0;
    for (const t of texts) {
      const g = A.parseAny(t.text, t.name);
      if (g) games.push(g); else nonGames++;
    }
    if (version !== importVersion) return;
    loadedGames = games; skipped = nonGames;
    const rejected = games.filter((g) => g.error);
    const rejectionText = rejected.length ? ' Rejected: ' + rejected.map((g) => g.name + ': ' + g.error).join('; ') : '';
    const tally = A.playerTally(loadedGames);
    if (!tally.size) {
      setStatus('No game records found in what you dropped (' + texts.length + ' file(s) read). '
        + 'Expected Lapilli Stones (.lapilli) or Pente.org exports.' + rejectionText);
      return;
    }
    const names = [...tally.entries()].sort((a, b) => b[1] - a[1]);
    whoSel.innerHTML = '';
    for (const [nm, c] of names) {
      const o = document.createElement('option');
      o.value = nm; o.textContent = `${nm} (${c} game${c === 1 ? '' : 's'})`;
      whoSel.appendChild(o);
    }
    whoSel.value = A.pickMe(loadedGames) || names[0][0];
    whoWrap.hidden = false; runBtn.disabled = false;
    const count = games.length - rejected.length;
    setStatus(`Loaded ${count} game${count === 1 ? '' : 's'}`
      + (skipped ? ` (${skipped} file(s) weren't game records)` : '') + '.' + rejectionText);
    if (sample) analyze(true);
  }

  $('printBtn').addEventListener('click', () => window.print());

  function download(name, text, type) {
    const blob = new Blob([text], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function toCSV(rows) {
    if (!rows.length) return '';
    const cols = Object.keys(rows[0]);
    const cell = (v) => {
      let s = String(v);
      // CSV quoting is only syntax. Prefix untrusted text formulas for Excel,
      // Numbers and similar readers; leave numeric cells and JSON unchanged.
      if (typeof v === 'string' && (/^[\s\u0000-\u001f]*[=+\-@]/u.test(s) || /^[\t\r\n]/.test(s))) s = "'" + s;
      return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    return [cols.join(','), ...rows.map((r) => cols.map((c) => cell(r[c])).join(','))].join('\n');
  }
  function exportJSON(res) {
    return JSON.stringify({
      subject: res.meName, games: res.n, wins: res.wins, losses: res.losses,
      draws: res.draws, unfinished: res.unfinished, unknown: res.unknown,
      seat: res.seat, endedWins: res.endWin, endedLosses: res.endLoss,
      lossAnatomy: res.lossAnatomy, capture: res.capture, captureTiming: res.captureTiming,
      session: res.session, missedWinsInLosses: res.missedLost, missedWinsInWins: res.missedWon,
      blame: { decisive: res.blame.decisive, five: res.blame.five, savable: res.blame.savable,
               forcedPreventable: res.blame.forcedPrevent, forcedDeep: res.blame.forcedDeep,
               captureOut: res.blame.captureOut, findable: res.blame.findable,
               examples: res.blame.examples },
      validation: { read: res.gate.read, consistent: res.gate.consistent,
                    inferred: res.gate.inferred, rejected: res.gate.rejected,
                    endedOffBoard: res.gate.headerOnly, inconsistent: res.gate.inconsistent,
                    captureNoteMismatches: res.gate.capMismatch },
      perGame: res.perGame, lessons: res.lessons,
    }, null, 2);
  }
  $('csvBtn').addEventListener('click', () => { if (lastRes) download('lapilli-review.csv', toCSV(lastRes.perGame), 'text/csv'); });
  $('jsonBtn').addEventListener('click', () => { if (lastRes) download('lapilli-review.json', exportJSON(lastRes), 'application/json'); });

  function showWorkbook(res) {
    const count = res.lessons.length, finishes = res.lessons.filter(l => l.kind === 'finish').length;
    $('bookSummary').textContent = count
      ? count + (count === 1 ? ' exercise' : ' exercises') + ' from your games · '
        + (count - finishes) + ' decisions to revisit · ' + finishes + ' opponent finishes to spot.'
      : 'No missed wins or on-board losses to practice in this selection.';
    $('openBook').hidden = $('saveBook').hidden = $('bookHelp').hidden = !count;
  }
  function backToReview() {
    $('bookView').hidden = true;
    $('reviewContent').hidden = false;
    document.body.classList.remove('studying');
    window.scrollTo(0, reviewScroll);
    $('openBook').focus({ preventScroll: true });
  }
  function workbook(save) {
    if (!lastRes?.lessons.length) return;
    try {
      const board = $('practiceBoard').href;
      if (save) {
        const destination = $('practiceBoard').dataset?.permanent || board;
        download('lapilli-coaching-workbook.html', window.LapilliWorkbook.build(lastRes, A, destination), 'text/html');
      } else {
        if (!closeWorkbook) closeWorkbook = window.LapilliWorkbook.mount(
          $('bookView'), lastRes, A, board, backToReview, () => workbook(true));
        reviewScroll = window.scrollY;
        $('reviewContent').hidden = true;
        document.body.classList.add('studying');
        $('bookView').hidden = false;
        window.scrollTo(0, 0);
        $('bookView').shadowRoot.getElementById('back').focus({ preventScroll: true });
      }
    } catch (error) { setStatus('Could not create the workbook. ' + error.message); }
  }
  $('openBook').addEventListener('click', () => workbook(false));
  $('saveBook').addEventListener('click', () => workbook(true));

  drop.addEventListener('click', () => fileInput.click());
  drop.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); } });
  fileInput.addEventListener('change', () => ingestFiles(fileInput.files));
  ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', (e) => { if (e.dataTransfer && e.dataTransfer.files) ingestFiles(e.dataTransfer.files); });
  whoSel.addEventListener('change', () => {
    importVersion++;
    clearResult(); runBtn.disabled = !loadedGames.length;
    setStatus('Player changed. Analyze the games to generate a new report.');
  });

  runBtn.addEventListener('click', () => analyze(false));

  function analyze(sample) {
    const me = whoSel.value;
    const version = importVersion, games = loadedGames.slice();
    clearResult();
    runBtn.disabled = true; setStatus('Analyzing…');
    // let the status paint before the (synchronous) crunch
    setTimeout(() => {
      if (version !== importVersion) return;
      try {
        const res = A.analyzeAll(games, me);
        lastRes = res;
        report.innerHTML = renderReport(res);
        showWorkbook(res);
        $('reportTools').hidden = false;
        setStatus((sample ? 'Sample report · ' : '') + `Analyzed ${res.n} game${res.n === 1 ? '' : 's'} as ${me}.`
          + (res.gate.rejected.length ? ` Excluded ${res.gate.rejected.length} invalid record(s); see the report.` : ''));
        if (sample && res.lessons.length) workbook(false);
      } catch (e) {
        setStatus('Analysis error: ' + e.message);
      }
      runBtn.disabled = false;
    }, 20);
  }

  // Only load examples on a fresh page. A sample link opens separately so
  // trying a lesson cannot discard a player's report or workbook progress.
  if (window.location?.hash === '#sample' && window.lapilliSampleGames) {
    ingestFiles(window.lapilliSampleGames(), true);
  }

  // ---- board diagram (same look as the practice board, read-only) ----
  const SVG_NS = 'http://www.w3.org/2000/svg';
  function boardSVG(board, highlight) {
    const CELL = 20, MARGIN = 26, SPAN = CELL * (SIZE - 1), VIEW = SPAN + MARGIN * 2;
    const xy = (r, c) => [MARGIN + c * CELL, MARGIN + r * CELL];
    const hs = new Set((highlight || []).map((sq) => sq));
    let s = `<svg viewBox="0 0 ${VIEW} ${VIEW}" class="diagram" role="img" aria-label="board position">`;
    s += `<rect x="0" y="0" width="${VIEW}" height="${VIEW}" rx="6" fill="#d9a95f"/>`;
    s += `<g stroke="#2b1a0a" stroke-width="0.7" opacity="0.85">`;
    for (let i = 0; i < SIZE; i++) {
      const p = MARGIN + i * CELL;
      s += `<line x1="${MARGIN}" y1="${p}" x2="${MARGIN + SPAN}" y2="${p}"/>`;
      s += `<line x1="${p}" y1="${MARGIN}" x2="${p}" y2="${MARGIN + SPAN}"/>`;
    }
    s += `</g>`;
    for (let r = 0; r < SIZE; r++) {
      for (let c = 0; c < SIZE; c++) {
        const v = board[r * SIZE + c];
        if (!v) continue;
        const [x, y] = xy(r, c);
        const fill = v === BLACK ? '#141416' : '#f1ece0';
        const stroke = v === BLACK ? '#000' : '#6b6359';
        s += `<circle cx="${x}" cy="${y}" r="${CELL * 0.42}" fill="${fill}" stroke="${stroke}" stroke-width="0.8"/>`;
      }
    }
    for (const sq of hs) {
      const p = A_parseSquare(sq); if (!p) continue;
      const [x, y] = xy(p[0], p[1]);
      s += `<circle cx="${x}" cy="${y}" r="${CELL * 0.46}" fill="none" stroke="#b5342e" stroke-width="2"/>`;
    }
    s += `</svg>`;
    return s;
  }
  function A_parseSquare(text) {
    const m = /^([A-HJ-T])(\d{1,2})$/i.exec(String(text).trim());
    if (!m) return null;
    const c = COLS.indexOf(m[1].toUpperCase());
    const row = Number(m[2]);
    if (c < 0 || row < 1 || row > SIZE) return null;
    return [SIZE - row, c];
  }

  // ---- report HTML ----
  function pct(w, t) { return t ? Math.round(100 * w / t) : 0; }
  function f2(x) { return Number.isFinite(x) ? x.toFixed(2) : '—'; }

  function renderReport(res) {
    const H = [];
    const total = res.n;
    H.push(`<p class="reportmeta">Game review for <strong>${esc(res.meName)}</strong>`
      + ` · ${total} game${total === 1 ? '' : 's'} · ${new Date().toLocaleDateString()}</p>`);
    const gt = res.gate;
    H.push(`<p class="reportmeta">${gt.read} read · ${gt.consistent} consistent with the recorded result`
      + ` · ${gt.inferred} outcomes reconstructed from the board`
      + ` · ${gt.headerOnly} recorded outcomes without an on-board finish`
      + ` · ${gt.rejected.length} invalid records excluded.</p>`);
    if (gt.rejected.length) H.push('<ul class="rev small">' + gt.rejected.map((g) =>
      `<li>${esc(g.name)}: ${esc(g.error)}</li>`).join('') + '</ul>');
    H.push(`<h2>Your record</h2>`);
    H.push(`<p><strong>${res.wins}</strong> wins · <strong>${res.losses}</strong> losses`
      + ` · ${res.draws} draws · ${res.unfinished} unfinished · ${res.unknown} unknown`
      + ` across <strong>${total}</strong> game${total === 1 ? '' : 's'}`
      + ` — <strong>${pct(res.wins, res.wins + res.losses + res.draws)}%</strong> win rate in completed games.</p>`);
    H.push('<p class="muted">Unfinished and unknown outcomes are excluded from win rates; draws count as completed games.</p>');
    H.push(`<table class="rev">`
      + `<tr><th></th><th>games</th><th>won</th><th>lost</th><th>win rate</th></tr>`
      + seatRow('Playing first (you open)', res.seat.first)
      + seatRow('Playing second', res.seat.second)
      + `</table>`);

    H.push(`<h2>How your games ended</h2>`);
    H.push(`<p class="muted">Wins: ${endList(res.endWin)}<br>Losses: ${endList(res.endLoss)}</p>`);

    H.push(`<h2>The capture race</h2>`);
    H.push(`<p>In games you won, you took <strong>${f2(res.capture.winFor)}</strong> pairs and lost `
      + `<strong>${f2(res.capture.winAgainst)}</strong>. In games you lost, you took `
      + `<strong>${f2(res.capture.lossFor)}</strong> and lost <strong>${f2(res.capture.lossAgainst)}</strong>. `
      + `Total pairs you lost to capture: <strong>${res.capture.totalPairsLost}</strong>.</p>`);

    const ct = res.captureTiming;
    H.push(`<h2>Capture exposure and timing</h2>`);
    H.push(`<p>On average <strong>${f2(ct.avgExposure)}</strong> of your pairs were sitting capturable `
      + `on the board at the start of your turns. Your first pair tends to fall around move `
      + `<strong>${ct.firstWins == null ? '—' : ct.firstWins}</strong> in games you win, and move `
      + `<strong>${ct.firstLosses == null ? '—' : ct.firstLosses}</strong> in games you lose (median).</p>`);

    H.push(`<h2>Wins you had on the board and didn't take</h2>`);
    H.push(`<p>In games you went on to <strong>lose</strong>: <strong>${res.missedLost.length}</strong>. `
      + `In games you still won: <strong>${res.missedWon.length}</strong>.</p>`);
    if (res.missedLost.length) H.push(movesList(res.missedLost));

    H.push(`<h2>How your losses actually ended</h2>`);
    H.push(`<ul class="rev">` + res.lossAnatomy.map(([k, v]) => `<li><strong>${v}</strong> — ${esc(k)}</li>`).join('') + `</ul>`);

    const b = res.blame;
    H.push(`<h2>Where each loss was decided</h2>`);
    H.push(`<p class="muted">One-ply / two-ply exact, captures included; no deep search. `
      + `A loss can be lost earlier than this trace can prove.</p>`);
    H.push(`<p><strong>${b.decisive}</strong> decisive losses traced `
      + `(${b.five} to five-in-a-row, ${b.captureOut} to capture-out).</p>`);
    H.push(`<ul class="rev">`
      + `<li><strong>${b.savable}</strong> <em>savable</em>: a single move (a block or a capture) would have survived the very move you lost on, and you missed it.</li>`
      + `<li><strong>${b.forcedPrevent}</strong> <em>forced, but preventable</em>: you were already one move from loss when you moved, but a move on your previous turn would have stopped the fork forming.</li>`
      + `<li><strong>${b.forcedDeep}</strong> <em>forced earlier</em>: already lost two or more of your own moves before the end; the root error is earlier than this trace resolves.</li>`
      + `</ul>`);
    H.push(`<p>→ <strong>${b.findable}</strong> of ${b.five} five-losses (<strong>${pct(b.findable, b.five)}%</strong>) `
      + `had a concrete move you could have found at the board — this move or the one before.</p>`);
    if (b.saveKinds.length)
      H.push(`<p class="muted">On those savable losses, the simplest surviving move was a `
        + b.saveKinds.map(([k, v]) => `${esc(k)} in ${v}`).join(', and a ')
        + ` (where more than one move would have saved you, the first is named).</p>`);

    if (b.examples.savable) H.push(example('A savable loss', b.examples.savable));
    if (b.examples.forcedPrevent) H.push(example('A forced-but-preventable loss', b.examples.forcedPrevent));

    const sg = res.session;
    H.push(`<h2>One game at a time, or many?</h2>`);
    H.push(`<p class="muted">A rough proxy for focus: how you do on days you played a single game `
      + `versus days you played several.</p>`);
    H.push(`<table class="rev"><tr><th></th><th>games</th><th>won</th><th>lost</th><th>win rate</th></tr>`
      + seatRow('Days with one game', sg.single)
      + seatRow('Days with several games', sg.multi)
      + `</table>`);
    return H.join('\n');
  }

  function seatRow(label, s) {
    const completed = s.W + s.L + s.draw, t = completed + s.unfinished + s.unknown;
    return `<tr><td>${label}</td><td>${t}</td><td>${s.W}</td><td>${s.L}</td><td>${pct(s.W, completed)}%</td></tr>`;
  }
  function endList(entries) {
    if (!entries.length) return '—';
    return entries.sort((a, b) => b[1] - a[1]).map(([k, v]) => `${esc(k)} ${v}`).join(' · ');
  }
  function movesList(list) {
    return `<ul class="rev small">` + list.map((m) =>
      `<li>game ${esc(m.gid)} (${m.seat}), move ${m.ply}: a win was available at <strong>${esc(m.win)}</strong>, you played ${esc(m.played)}</li>`
    ).join('') + `</ul>`;
  }
  function example(title, rec) {
    const parts = [`<div class="example"><h3>${title}</h3>`];
    parts.push(`<p class="small">game ${esc(rec.gid)} · you played ${rec.seat} vs ${esc(rec.opp || '?')}</p>`);
    if (rec.pnrPly) {
      parts.push(`<p>You were one move from loss at move <strong>${rec.pnrPly}</strong>`
        + (rec.pnrOppWin && rec.pnrOppWin.length ? ` (opponent could win at ${rec.pnrOppWin.map(esc).join(', ')})` : '') + `.</p>`);
      if (rec.preventable && rec.preventMove)
        parts.push(`<p>On your previous turn (move ${rec.blamePly}, you played ${esc(rec.blamedMove)}), `
          + `playing <strong>${esc(rec.preventMove)}</strong> would have stopped the fork.</p>`);
      if (rec.pnrBoard && !rec.practice) parts.push(boardSVG(rec.pnrBoard, rec.pnrOppWin || []));
    } else if (rec.missedSave) {
      parts.push(`<p>At move <strong>${rec.missedSavePly}</strong> you played ${esc(rec.blamedMove)}; `
        + `<strong>${esc(rec.missedSave)}</strong> (${esc(rec.missedSaveKind)}) would have survived.</p>`);
    }
    if (rec.practice) {
      const p = rec.practice;
      parts.push(`<p class="small">Before move ${p.ply} · ${p.color === A.WHITE ? 'White' : 'Black'} to move · `
        + `captured pairs: White ${p.captures[A.WHITE]}, Black ${p.captures[A.BLACK]}.</p>`);
      parts.push(boardSVG(p.board, []));
      parts.push(`<p><a href="board.html#${esc(A.encodePosition(p))}" target="_blank" rel="noopener">Practice this position</a>`
        + ` — try your move, play the reply, then use Undo to compare. Opens in a new tab.</p>`);
    }
    parts.push(`</div>`);
    return parts.join('\n');
  }
}
