// Game review: read your own Lapilli Stones or Pente.org game exports and
// show, from your side of the board, what tends to go wrong -- where wins
// slipped, where losses were decided, and how much notice you had.
//
// Everything runs in this browser. Your games are read on your own machine
// and never uploaded anywhere.
//
// The rules live in rules.js (shared with the practice board). The threat
// and blame analysis below is a faithful port of the project's validated
// Python engine: one-ply exact win/fork detection by direct simulation
// (captures included, multi-pair captures included), and a one-/two-ply
// "where was this loss decided" trace. Nothing here searches deeper than
// two plies, and it never claims to.

(function () {
  'use strict';

  const R = (typeof window !== 'undefined' && window.LapilliRules)
    || (typeof require === 'function' ? require('./rules.js') : null);
  const { SIZE, COLS, emptyBoard, at, onBoard, other, squareName, parseSquare,
          placeAndCapture, parseGame } = R;
  const WHITE = R.WHITE, BLACK = R.BLACK, EMPTY = R.EMPTY;
  const CAPTURE_WIN = 5;                 // captured pairs needed to win
  const AXES = [[0, 1], [1, 0], [1, 1], [1, -1]];
  const seatColor = (seat) => (seat === 'first' ? WHITE : BLACK);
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

  // Empty points 8-adjacent to a `who` stone. A five-completing point and a
  // fork-creating point are always adjacent to an existing `who` stone, so
  // this is an exact candidate set, not a heuristic.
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
    if (pos.caps[who] === 0) {
      // No single move can win by capture from zero pairs: only five matters.
      for (const i of nearEmpties(pos.board, who)) {
        const r = (i / SIZE) | 0, c = i % SIZE;
        const b = pos.board.slice(); b[i] = who;
        if (makesFive(b, r, c, who)) pts.push(i);
      }
      return pts.sort((a, b) => a - b);
    }
    const cand = nearEmpties(pos.board, who);
    for (const i of nearEmpties(pos.board, foe)) cand.add(i);
    for (const i of cand) {
      const r = (i / SIZE) | 0, c = i % SIZE;
      if (playSim(pos, r, c, who).winner === who) pts.push(i);
    }
    return pts.sort((a, b) => a - b);
  }

  // All candidate sets are returned sorted by board index, so every place
  // that names a single representative move (the save you missed, the move
  // that would have prevented the fork) is deterministic and does not depend
  // on Set/hash iteration order. The COUNTS never depend on order.
  function forkSquares(pos, who) {
    const out = [];
    for (const i of nearEmpties(pos.board, who)) {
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
    for (const i of nearEmpties(pos.board, opp)) cand.add(i);
    if (pos.caps[opp] >= 1) for (const i of nearEmpties(pos.board, me)) cand.add(i);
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

  // Not yet one-move-lost. Return [true, move] if some move leaves you safe
  // against every opponent reply; [false, null] if the opponent can force you
  // one-move-lost next turn. Exact to two plies.
  function forkPreventable(pos, me, opp) {
    for (const mi of threatCandidates(pos, me, opp)) {
      const mr = (mi / SIZE) | 0, mc = mi % SIZE;
      const afterMe = playSim(pos, mr, mc, me);
      if (afterMe.winner === me) return [true, mi];
      const pm = { board: afterMe.board, caps: afterMe.caps };
      let safe = true;
      for (const oi of threatCandidates(pm, opp, me)) {
        const orr = (oi / SIZE) | 0, oc = oi % SIZE;
        const afterOpp = playSim(pm, orr, oc, opp);
        if (afterOpp.winner === opp || lostInOne({ board: afterOpp.board, caps: afterOpp.caps }, me, opp)) {
          safe = false; break;
        }
      }
      if (safe) return [true, mi];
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
    const parsed = parseGame(text);
    const points = parsed.error ? [] : parsed.moves;
    if (fmt === 'lapilli') {
      const w = h.Winner;
      return {
        name, format: 'lapilli', headers: h, points,
        first: h.First || 'First', second: h.Second || 'Second',
        resultWinnerSeat: w === 'First' ? 'first' : w === 'Second' ? 'second' : null,
        winReasonHeader: h.By || null,
        date: h.Date || '', timeControl: h.Source || '',
      };
    }
    const res = h.Result;
    return {
      name, format: 'pente', headers: h, points,
      first: h['Player 1 Name'] || 'Player 1', second: h['Player 2 Name'] || 'Player 2',
      resultWinnerSeat: res === '1-0' ? 'first' : res === '0-1' ? 'second' : null,
      winReasonHeader: null,
      date: h.Date || '', timeControl: h.TimeControl || '',
    };
  }

  // Which name is the subject? Prefer an explicit "You" (Lapilli); otherwise
  // the name that appears in the most games (your username on Pente.org).
  function playerTally(games) {
    const count = new Map();
    for (const g of games) for (const nm of [g.first, g.second]) count.set(nm, (count.get(nm) || 0) + 1);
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

  // ---- per-loss blame trace (faithful to blame.py) ----

  function traceLoss(game, meColor) {
    const opp = other(meColor);
    let pos = { board: emptyBoard(), caps: { [WHITE]: 0, [BLACK]: 0 } };
    let pnr = null, prevMy = null, curMy = null, winner = null, winReason = null;

    for (let i = 0; i < game.points.length; i++) {
      const mover = (i % 2 === 0) ? WHITE : BLACK;
      const [r, c] = game.points[i].rc;
      if (mover === meColor && winner === null) {
        prevMy = curMy;
        curMy = { ply: i + 1, board: pos.board.slice(), move: game.points[i].square };
        if (pnr === null && lostInOne(pos, meColor, opp)) {
          pnr = { ply: i + 1, board: pos.board.slice(),
                  oppWin: winPoints(pos, opp).map((p) => squareName((p / SIZE) | 0, p % SIZE)) };
        }
      }
      const res = playSim(pos, r, c, mover);
      pos = { board: res.board, caps: res.caps };
      if (winner === null && res.winner !== null) { winner = res.winner; winReason = res.reason; }
    }

    const out = { pnr, winner, winReason, preventable: null, preventMove: null,
                  blamePly: null, blamedMove: null, missedSave: null, missedSaveKind: null,
                  missedSavePly: null };
    if (pnr !== null) {
      if (prevMy !== null) {
        // caps are left at zero here, matching the reference engine: the
        // preventability question is about the five-line fork geometry.
        const pg = { board: prevMy.board, caps: { [WHITE]: 0, [BLACK]: 0 } };
        const [ok, mv] = forkPreventable(pg, meColor, opp);
        out.preventable = ok; out.blamePly = prevMy.ply; out.blamedMove = prevMy.move;
        if (ok && mv !== null) out.preventMove = squareName((mv / SIZE) | 0, mv % SIZE);
      }
    } else if (winReason === 'five' && curMy !== null) {
      const fg = { board: curMy.board, caps: { [WHITE]: 0, [BLACK]: 0 } };
      const [mv, kind] = findSave(fg, meColor, opp);
      if (mv !== null) {
        out.missedSave = squareName((mv / SIZE) | 0, mv % SIZE);
        out.missedSaveKind = kind; out.missedSavePly = curMy.ply; out.blamedMove = curMy.move;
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

  function analyzeAll(allGames, meName) {
    const games = [];
    for (const g of allGames) {
      const meSeat = g.first === meName ? 'first' : g.second === meName ? 'second' : null;
      if (!meSeat) continue;
      games.push({ ...g, meSeat });
    }

    const seat = { first: { W: 0, L: 0 }, second: { W: 0, L: 0 } };
    const endWin = new Map(), endLoss = new Map();
    const lossAnatomy = new Map();
    const capFor = { win: [], loss: [] }, capAgainst = { win: [], loss: [] };
    let totalPairsLost = 0;
    const missedLost = [], missedWon = [];
    const blame = { savable: [], forcedPrevent: [], forcedDeep: [], captureOut: [] };
    const firstCapWins = [], firstCapLosses = [], exposureAvgs = [];
    const byDay = new Map();
    const gate = { read: 0, consistent: 0, headerOnly: 0, inconsistent: [], capMismatch: [] };
    const perGame = [];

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

      // one replay for record / capture race / missed wins / loss anatomy /
      // capture-exposure timing / the validation gate
      let pos = { board: emptyBoard(), caps: { [WHITE]: 0, [BLACK]: 0 } };
      let engWinner = null, engReason = null;
      let s0Before = [], myLast = null;
      let thisMissed = 0, firstCap = null;
      const expSamples = [];
      for (let i = 0; i < g.points.length; i++) {
        const mover = (i % 2 === 0) ? WHITE : BLACK;
        const [r, c] = g.points[i].rc;
        if (mover === meColor && engWinner === null) {
          const mywp = winPoints(pos, meColor);
          if (mywp.length && !mywp.includes(idx(r, c))) {
            thisMissed++;
            const rec = { gid: g.name, ply: i + 1,
                          win: squareName((mywp[0] / SIZE) | 0, mywp[0] % SIZE),
                          played: g.points[i].square, seat: g.meSeat };
            (won ? missedWon : missedLost).push(rec);
          }
          s0Before = winPoints(pos, opp);
          myLast = idx(r, c);
          expSamples.push(capturablePairsOf(pos.board, meColor));
        }
        const res = playSim(pos, r, c, mover);
        if (g.points[i].noted) {           // Lapilli records captures; confirm them
          const took = res.taken.map(([a, b]) => squareName(a, b)).sort().join(',');
          if (took !== g.points[i].noted.slice().sort().join(',')) gate.capMismatch.push(g.name + ' @' + (i + 1));
        }
        pos = { board: res.board, caps: res.caps };
        if (mover === opp && res.taken.length > 0 && firstCap === null) firstCap = i + 1;
        if (engWinner === null && res.winner !== null) { engWinner = res.winner; engReason = res.reason; }
      }

      seat[g.meSeat][won ? 'W' : 'L'] += 1;
      const reason = engReason || 'abandoned';
      bump(won ? endWin : endLoss, reason);
      const cf = pos.caps[meColor], ca = pos.caps[opp];
      capFor[won ? 'win' : 'loss'].push(cf); capAgainst[won ? 'win' : 'loss'].push(ca);
      totalPairsLost += ca;

      const expAvg = expSamples.length ? mean(expSamples) : 0;
      exposureAvgs.push(expAvg);
      if (firstCap !== null) (won ? firstCapWins : firstCapLosses).push(firstCap);
      const day = byDay.get(g.date) || { W: 0, L: 0 };
      day[won ? 'W' : 'L'] += 1; byDay.set(g.date, day);
      gate.read++;
      if (engWinner !== null) {
        const hw = g.resultWinnerSeat;
        if (hw === null || engWinner === seatColor(hw)) gate.consistent++;
        else gate.inconsistent.push(g.name);
      } else gate.headerOnly++;

      if (!won) {
        if (engWinner === opp && engReason === 'five') {
          if (s0Before.length === 0) bump(lossAnatomy, 'opp made four+five faster than I could respond');
          else if (s0Before.length >= 2) bump(lossAnatomy, 'unstoppable fork / open four (earlier mistake)');
          else if (myLast === s0Before[0]) bump(lossAnatomy, 'blocked the four but opp had another line');
          else bump(lossAnatomy, 'SIMPLE MISSED BLOCK (could have blocked, didn\'t)');
        } else if (engReason === 'captures') bump(lossAnatomy, 'captured out (lost 5 pairs)');
        else bump(lossAnatomy, 'abandoned / no on-board finish');
      }

      // blame trace: only decisively-coded losses confirmed lost on the board
      let thisBucket = '';
      const decisiveLoss = g.resultWinnerSeat !== null && g.resultWinnerSeat !== g.meSeat;
      if (decisiveLoss) {
        const tr = traceLoss(g, meColor);
        if (tr.winner === opp) {
          const rec = { gid: g.name, seat: g.meSeat, opp: g.meSeat === 'first' ? g.second : g.first,
                        winReason: tr.winReason, plies: g.points.length,
                        pnrPly: tr.pnr ? tr.pnr.ply : null, pnrOppWin: tr.pnr ? tr.pnr.oppWin : null,
                        pnrBoard: tr.pnr ? tr.pnr.board : null,
                        preventable: tr.preventable, preventMove: tr.preventMove,
                        blamePly: tr.blamePly, blamedMove: tr.blamedMove,
                        missedSave: tr.missedSave, missedSaveKind: tr.missedSaveKind,
                        missedSavePly: tr.missedSavePly, meColor };
          if (tr.winReason === 'captures') { blame.captureOut.push(rec); thisBucket = 'capture-out'; }
          else if (tr.pnr) {
            if (tr.preventable) { blame.forcedPrevent.push(rec); thisBucket = 'forced-preventable'; }
            else { blame.forcedDeep.push(rec); thisBucket = 'forced-deep'; }
          } else { blame.savable.push(rec); thisBucket = 'savable'; }
        }
      }

      perGame.push({
        game: g.name, format: g.format, date: g.date, seat: g.meSeat,
        opponent: g.meSeat === 'first' ? g.second : g.first,
        result: g.resultWinnerSeat || '', won: won ? 1 : 0, plies: g.points.length,
        engine_winner: engWinner === WHITE ? 'first' : engWinner === BLACK ? 'second' : '',
        engine_reason: engReason || 'abandoned',
        caps_for: cf, caps_against: ca, missed_wins: thisMissed,
        first_cap_against_ply: firstCap === null ? '' : firstCap,
        avg_exposure: round2(expAvg), loss_type: thisBucket,
      });
    }

    const n = games.length;
    const wins = seat.first.W + seat.second.W, losses = seat.first.L + seat.second.L;
    const five = blame.savable.length + blame.forcedPrevent.length + blame.forcedDeep.length;
    const findable = blame.savable.length + blame.forcedPrevent.length;
    const saveKinds = new Map();
    for (const r of blame.savable) bump(saveKinds, r.missedSaveKind || 'unknown');
    const session = { single: { W: 0, L: 0 }, multi: { W: 0, L: 0 } };
    for (const [, c] of byDay) {
      const b = (c.W + c.L) === 1 ? session.single : session.multi;
      b.W += c.W; b.L += c.L;
    }

    return {
      meName, n, wins, losses, seat,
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
      session, gate, perGame,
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

  async function inflateRaw(bytes) {
    const ds = new DecompressionStream('deflate-raw');
    const stream = new Response(bytes).body.pipeThrough(ds);
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  // Returns [{ name, bytes }] for file entries, reading sizes from the central
  // directory (authoritative even when a local header used a data descriptor).
  async function unzip(arrayBuffer) {
    const dv = new DataView(arrayBuffer);
    const u8 = new Uint8Array(arrayBuffer);
    const len = u8.length;
    // find End Of Central Directory (0x06054b50), scanning back over the comment
    let eocd = -1;
    for (let i = len - 22; i >= 0 && i >= len - 22 - 65536; i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('Not a ZIP file (no end-of-central-directory record).');
    const count = dv.getUint16(eocd + 10, true);
    let p = dv.getUint32(eocd + 16, true);   // central directory offset
    const out = [];
    for (let e = 0; e < count; e++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      const method = dv.getUint16(p + 10, true);
      const compSize = dv.getUint32(p + 20, true);
      const nameLen = dv.getUint16(p + 28, true);
      const extraLen = dv.getUint16(p + 30, true);
      const commentLen = dv.getUint16(p + 32, true);
      const localOff = dv.getUint32(p + 42, true);
      const name = new TextDecoder('utf-8').decode(u8.subarray(p + 46, p + 46 + nameLen));
      p += 46 + nameLen + extraLen + commentLen;
      if (name.endsWith('/')) continue;
      if (dv.getUint32(localOff, true) !== 0x04034b50) continue;
      const lNameLen = dv.getUint16(localOff + 26, true);
      const lExtraLen = dv.getUint16(localOff + 28, true);
      const dataStart = localOff + 30 + lNameLen + lExtraLen;
      const comp = u8.subarray(dataStart, dataStart + compSize);
      let bytes;
      if (method === 0) bytes = comp;
      else if (method === 8) bytes = await inflateRaw(comp);
      else continue;   // unsupported compression; skip
      out.push({ name, bytes });
    }
    return out;
  }

  const isGameEntry = (name) => {
    const base = name.split('/').pop();
    return !name.startsWith('__MACOSX/') && !base.startsWith('._') && !name.endsWith('/');
  };

  const api = {
    SIZE, COLS, WHITE, BLACK, EMPTY, makesFive, playSim, nearEmpties, winPoints,
    forkSquares, lostInOne, forkPreventable, findSave, traceLoss, timelineTail,
    headersOf, detectFormat, parseAny, pickMe, playerTally, analyzeAll,
    unzip, inflateRaw, isGameEntry,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.LapilliReview = api;

  if (typeof document === 'undefined') return;   // Node: analysis API only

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

  const drop = $('drop'), fileInput = $('file'), status = $('loadMsg');
  const whoWrap = $('whoWrap'), whoSel = $('who'), runBtn = $('run'), report = $('report');

  function setStatus(msg) { status.textContent = msg; }

  async function ingestFiles(fileList) {
    loadedGames = []; skipped = 0;
    report.innerHTML = ''; whoWrap.hidden = true; runBtn.disabled = true;
    const files = [...fileList];
    if (!files.length) return;
    setStatus('Reading…');
    const texts = [];   // { name, text }
    for (const f of files) {
      const lower = f.name.toLowerCase();
      try {
        if (lower.endsWith('.zip')) {
          const entries = await A.unzip(await f.arrayBuffer());
          for (const en of entries) {
            if (!A.isGameEntry(en.name)) continue;
            texts.push({ name: en.name.split('/').pop(), text: new TextDecoder('utf-8').decode(en.bytes) });
          }
        } else {
          texts.push({ name: f.name, text: await f.text() });
        }
      } catch (e) {
        setStatus('Could not read ' + f.name + ': ' + e.message);
        return;
      }
    }
    for (const t of texts) {
      const g = A.parseAny(t.text, t.name);
      if (g) loadedGames.push(g); else skipped++;
    }
    if (!loadedGames.length) {
      setStatus('No game records found in what you dropped (' + texts.length + ' file(s) read). '
        + 'Expected Lapilli Stones (.lapilli) or Pente.org exports.');
      return;
    }
    const tally = A.playerTally(loadedGames);
    const names = [...tally.entries()].sort((a, b) => b[1] - a[1]);
    whoSel.innerHTML = '';
    for (const [nm, c] of names) {
      const o = document.createElement('option');
      o.value = nm; o.textContent = `${nm} (${c} game${c === 1 ? '' : 's'})`;
      whoSel.appendChild(o);
    }
    whoSel.value = A.pickMe(loadedGames) || names[0][0];
    whoWrap.hidden = false; runBtn.disabled = false;
    setStatus(`Loaded ${loadedGames.length} game${loadedGames.length === 1 ? '' : 's'}`
      + (skipped ? ` (${skipped} file(s) weren't game records)` : '') + '.');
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
    const cell = (v) => { const s = String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    return [cols.join(','), ...rows.map((r) => cols.map((c) => cell(r[c])).join(','))].join('\n');
  }
  function exportJSON(res) {
    return JSON.stringify({
      subject: res.meName, games: res.n, wins: res.wins, losses: res.losses,
      seat: res.seat, endedWins: res.endWin, endedLosses: res.endLoss,
      lossAnatomy: res.lossAnatomy, capture: res.capture, captureTiming: res.captureTiming,
      session: res.session, missedWinsInLosses: res.missedLost, missedWinsInWins: res.missedWon,
      blame: { decisive: res.blame.decisive, five: res.blame.five, savable: res.blame.savable,
               forcedPreventable: res.blame.forcedPrevent, forcedDeep: res.blame.forcedDeep,
               captureOut: res.blame.captureOut, findable: res.blame.findable },
      validation: { read: res.gate.read, consistent: res.gate.consistent,
                    endedOffBoard: res.gate.headerOnly, inconsistent: res.gate.inconsistent,
                    captureNoteMismatches: res.gate.capMismatch },
      perGame: res.perGame,
    }, null, 2);
  }
  $('csvBtn').addEventListener('click', () => { if (lastRes) download('lapilli-review.csv', toCSV(lastRes.perGame), 'text/csv'); });
  $('jsonBtn').addEventListener('click', () => { if (lastRes) download('lapilli-review.json', exportJSON(lastRes), 'application/json'); });

  drop.addEventListener('click', () => fileInput.click());
  drop.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); } });
  fileInput.addEventListener('change', () => ingestFiles(fileInput.files));
  ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', (e) => { if (e.dataTransfer && e.dataTransfer.files) ingestFiles(e.dataTransfer.files); });

  runBtn.addEventListener('click', () => {
    const me = whoSel.value;
    runBtn.disabled = true; setStatus('Analyzing…');
    // let the status paint before the (synchronous) crunch
    setTimeout(() => {
      try {
        const res = A.analyzeAll(loadedGames, me);
        lastRes = res;
        report.innerHTML = renderReport(res);
        $('reportTools').hidden = false;
        setStatus(`Analyzed ${res.n} game${res.n === 1 ? '' : 's'} as ${esc(me)}.`);
      } catch (e) {
        setStatus('Analysis error: ' + e.message);
      }
      runBtn.disabled = false;
    }, 20);
  });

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
    const gt = res.gate, gIssues = gt.inconsistent.length + gt.capMismatch.length;
    H.push(`<p class="reportmeta">${gt.read} read · ${gt.consistent} consistent with the recorded result`
      + ` · ${gt.headerOnly} ended without an on-board result (resignation/timeout)`
      + (gIssues ? ` · <strong>${gIssues} inconsistencies</strong>` : ` · no inconsistencies`) + `.</p>`);
    H.push(`<h2>Your record</h2>`);
    H.push(`<p><strong>${res.wins}</strong> wins · <strong>${res.losses}</strong> losses`
      + ` across <strong>${total}</strong> game${total === 1 ? '' : 's'}`
      + ` — <strong>${pct(res.wins, total)}%</strong>.</p>`);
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

    const sg = res.session, sT = sg.single.W + sg.single.L, mT = sg.multi.W + sg.multi.L;
    H.push(`<h2>One game at a time, or many?</h2>`);
    H.push(`<p class="muted">A rough proxy for focus: how you do on days you played a single game `
      + `versus days you played several.</p>`);
    H.push(`<table class="rev"><tr><th></th><th>games</th><th>won</th><th>lost</th><th>win rate</th></tr>`
      + `<tr><td>Days with one game</td><td>${sT}</td><td>${sg.single.W}</td><td>${sg.single.L}</td><td>${pct(sg.single.W, sT)}%</td></tr>`
      + `<tr><td>Days with several games</td><td>${mT}</td><td>${sg.multi.W}</td><td>${sg.multi.L}</td><td>${pct(sg.multi.W, mT)}%</td></tr>`
      + `</table>`);
    return H.join('\n');
  }

  function seatRow(label, s) {
    const t = s.W + s.L;
    return `<tr><td>${label}</td><td>${t}</td><td>${s.W}</td><td>${s.L}</td><td>${pct(s.W, t)}%</td></tr>`;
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
      if (rec.pnrBoard) parts.push(boardSVG(rec.pnrBoard, rec.pnrOppWin || []));
    } else if (rec.missedSave) {
      parts.push(`<p>At move <strong>${rec.missedSavePly}</strong> you played ${esc(rec.blamedMove)}; `
        + `<strong>${esc(rec.missedSave)}</strong> (${esc(rec.missedSaveKind)}) would have survived.</p>`);
    }
    parts.push(`</div>`);
    return parts.join('\n');
  }
}
