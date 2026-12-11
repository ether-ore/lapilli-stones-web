const test = require('node:test');
const assert = require('node:assert/strict');
const A = require('../book/review.js');
const R = require('../book/rules.js');
const H = require('./review-helpers.cjs');
const { blank, put, record, oracleMove, oracleWins, oracleForks, oracleLost, zip, arrayBuffer, uiHarness } = H;
const win = 'K10 A1 L10 A3 M10 A5 N10 A7 O10';
const file = (text, name = 'test.lapilli') => ({ name, size: Buffer.byteLength(text), text: async () => text });

test('all simultaneous capture rays count, including five or eight pairs from zero', () => {
  for (const rays of [1, 2, 5, 8]) {
    const pos = blank();
    for (const [dr, dc] of R.DIRECTIONS.slice(0, rays)) {
      pos.board[(9 + dr) * 19 + 9 + dc] = 1;
      pos.board[(9 + 2 * dr) * 19 + 9 + 2 * dc] = 1;
      pos.board[(9 + 3 * dr) * 19 + 9 + 3 * dc] = 2;
    }
    const reference = oracleMove(pos, [9, 9], 2), actual = A.playSim(pos, 9, 9, 2);
    assert.deepEqual(actual.board, reference.board);
    assert.deepEqual(actual.caps, reference.caps);
    assert.equal(actual.winner, reference.winner);
    assert.deepEqual(A.winPoints(pos, 2), oracleWins(pos, 2));
    assert.equal(A.winPoints(pos, 2).includes(180), rays >= 5);
  }
});

test('capture forks away from friendly stones match exhaustive enumeration', () => {
  const pos = blank(); pos.caps[2] = 4;
  for (const s of ['K11', 'K12', 'L10', 'M10']) put(pos, s, 1);
  for (const s of ['A1', 'C3', 'E1', 'G3', 'A5', 'C7', 'E5', 'G7']) put(pos, s, 2);
  assert.equal(A.nearEmpties(pos.board, 2).has(180), false);
  assert.deepEqual(A.forkSquares(pos, 2), oracleForks(pos, 2));
  assert.ok(A.forkSquares(pos, 2).includes(180));
  const after = A.playSim(pos, 9, 9, 2);
  assert.deepEqual(A.winPoints(after, 2).map(H.square), ['K13', 'N10']);
  assert.equal(A.lostInOne(after, 1, 2), oracleLost(after, 1));
});

test('win/fork candidates agree with exhaustive moves on deterministic reachable positions', () => {
  let seed = 12345, pos = blank();
  const next = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed; };
  for (let ply = 0; ply < 40; ply++) {
    const empty = pos.board.map((v, i) => v ? -1 : i).filter((i) => i >= 0);
    const index = empty[next() % empty.length], color = ply % 2 ? 1 : 2;
    pos = oracleMove(pos, [Math.floor(index / 19), index % 19], color);
    if (pos.winner) break;
    if ([7, 19, 39].includes(ply)) for (const who of [1, 2]) {
      assert.deepEqual(A.winPoints(pos, who), oracleWins(pos, who));
      assert.deepEqual(A.forkSquares(pos, who), oracleForks(pos, who));
    }
  }
});

test('quiet legal moves are available to the two-ply search', () => {
  const [safe, move] = A.forkPreventable(blank(), 2, 1);
  assert.equal(safe, true); assert.equal(move, 0);
});

test('capture totals survive snapshots in the three reviewed loss positions', () => {
  const fixtures = require('./fixtures/review-losses.json');
  for (const f of fixtures.captureLosses) {
    const game = A.parseAny(`[Lapilli "1"]\n[First "Opponent"]\n[Second "You"]\n[Winner "First"]\n${f.moves}`, 'capture-loss');
    const tr = A.traceLoss(game, 1);
    assert.ok(tr.pnr);
    assert.deepEqual(tr.pnr.previous.caps, { 1: 3, 2: 4 });
    assert.equal(tr.preventable, false);
    assert.equal(tr.preventMove, null);
  }
});

test('a capture saving an open four has one consistent classification', () => {
  const fixture = require('./fixtures/review-losses.json').savable;
  const game = A.parseAny(record(fixture.moves, '[Winner "Second"]'), 'capture-defense');
  const result = A.analyzeAll([game], 'You');
  assert.equal(result.blame.savable, 1);
  assert.deepEqual(result.lossAnatomy, [['missed saving move (capture)', 1]]);
  const example = result.blame.examples.savable;
  let pos = blank();
  for (let i = 0; i < example.missedSavePly - 1; i++) pos = oracleMove(pos, game.points[i].rc, i % 2 ? 1 : 2);
  const after = oracleMove(pos, R.parseSquare(example.missedSave), 2);
  assert.equal(oracleWins(after, 1).length, 0);
});

test('missing, drawn and unfinished results never become losses', () => {
  const inferred = A.analyzeAll([A.parseAny(record(win, ''), 'inferred')], 'You');
  assert.equal(inferred.wins, 1); assert.equal(inferred.losses, 0); assert.equal(inferred.gate.inferred, 1);
  const games = ['1/2-1/2', '*', ''].map((result) => A.parseAny(
    `[Site "Pente.org"]\n[Player 1 Name "You"]\n[Player 2 Name "Opponent"]\n[Result "${result}"]\nK10 L10`, result || 'unknown'));
  const res = A.analyzeAll(games, 'You');
  assert.equal(res.n, 3); assert.equal(res.wins, 0); assert.equal(res.losses, 0);
  assert.equal(res.draws, 1); assert.equal(res.unfinished, 1); assert.equal(res.unknown, 1);
  assert.deepEqual(res.perGame.map((g) => g.outcome), ['draw', 'unfinished', 'unknown']);
  assert.equal(res.capture.lossFor !== res.capture.lossFor, true); // no losses: NaN average
});

test('review practice links and JSON preserve the decision position, turn and captures', async () => {
  const fixtures = require('./fixtures/review-losses.json');
  for (const [moves, winner, subject, bucket] of [
    [fixtures.savable.moves, 'Second', 'You', 'savable'],
    [win, 'First', 'Opponent', 'forcedPrevent'],
  ]) {
    const text = record(moves, `[Winner "${winner}"]`), game = A.parseAny(text, 'practice');
    const rec = A.analyzeAll([game], subject).blame.examples[bucket];
    const ply = rec.missedSavePly || rec.blamePly;
    let pos = blank();
    for (let i = 0; i < ply - 1; i++) pos = oracleMove(pos, game.points[i].rc, i % 2 ? 1 : 2);
    const expected = { board: pos.board, captures: pos.caps, color: rec.meColor };
    assert.deepEqual(rec.practice, { ply, ...expected });
    if (rec.pnrPly) assert.notDeepEqual(rec.practice.board, rec.pnrBoard);
    const ui = uiHarness(); await ui.load([file(text, 'practice')]);
    ui.elements.who.value = subject; ui.analyze();
    const html = ui.elements.report.innerHTML;
    const fragment = html.match(/href="board\.html#([^"]+)"/)[1].replace(/&amp;/g, '&');
    assert.deepEqual(R.decodePosition(fragment), expected);
    assert.ok(html.includes(`Before move ${ply}`));
    assert.ok(html.includes(`captured pairs: White ${pos.caps[2]}, Black ${pos.caps[1]}`));
    ui.elements.jsonBtn.click();
    const exported = JSON.parse(await ui.downloads.at(-1).text());
    assert.deepEqual(exported.blame.examples[bucket].practice, rec.practice);
  }
});

test('parse failures, illegal moves, capture mismatches and conflicting outcomes are excluded', () => {
  const raw = [record('K10 L10', '[Capture "keryo"]\n[Winner "Second"]'),
    record(''), record('K10 K10'), record(win + ' A9'), record('K10 (×A1) L10'),
    record(win, '[Winner "Second"]')];
  const res = A.analyzeAll(raw.map((s, i) => A.parseAny(s, 'invalid-' + i)), 'You');
  assert.equal(res.n, 0); assert.equal(res.gate.rejected.length, raw.length);
  assert.equal(res.losses, 0); assert.equal(res.wins, 0);
  assert.equal(res.gate.capMismatch.length, 1); assert.equal(res.gate.inconsistent.length, 1);
  const pente = A.parseAny('[Site "Pente.org"]\n[Game "Keryo-Pente"]\nK10 L10', 'variant');
  assert.match(pente.error, /Unsupported/);
});

test('off-board recorded outcomes are retained without inventing an on-board finish', () => {
  const res = A.analyzeAll([A.parseAny(record('K10 L10', '[Winner "Second"]'), 'resigned')], 'You');
  assert.equal(res.losses, 1); assert.equal(res.gate.headerOnly, 1); assert.equal(res.blame.decisive, 0);
});

test('an explicit resignation before the first move is valid; other empty records are not', () => {
  const g = A.parseAny(record('', '[Winner "Second"]\n[By "resignation"]'), 'empty-resignation');
  const res = A.analyzeAll([g], 'You');
  assert.equal(res.n, 1); assert.equal(res.losses, 1); assert.equal(res.gate.headerOnly, 1);
  assert.equal(res.gate.rejected.length, 0); assert.equal(res.perGame[0].plies, 0);
  assert.ok(A.parseAny(record('', '[Winner "First"]'), 'empty').error);
  assert.ok(A.parseAny(record('', '[Winner "First"]\n[By "resignation"]\n[Capture "keryo"]'), 'unsupported').error);
});

test('invalid coordinate tokens are rejected instead of silently shifting move order', () => {
  for (const point of ['I10', 'K20', 'A0']) assert.match(A.parseAny(record('K10 ' + point + ' L10'), 'bad-point').error, /Invalid point/);
});

test('new imports clear exports and obsolete analysis callbacks cannot publish', async () => {
  const ui = uiHarness();
  await ui.load([file(record(win), 'first.lapilli')]); ui.analyze();
  assert.equal(ui.elements.reportTools.hidden, false);
  await ui.load([file(record(win), 'second.lapilli')]);
  assert.equal(ui.elements.reportTools.hidden, true); assert.equal(ui.elements.report.innerHTML, '');
  ui.elements.csvBtn.click(); ui.elements.jsonBtn.click(); assert.equal(ui.downloads.length, 0);
  ui.elements.run.click();
  await ui.load([file(record(win), 'third.lapilli')]);
  ui.timers.shift()();
  assert.equal(ui.elements.report.innerHTML, ''); assert.equal(ui.elements.reportTools.hidden, true);
  ui.analyze(); ui.elements.jsonBtn.click();
  assert.equal(JSON.parse(await ui.downloads.at(-1).text()).perGame[0].game, 'third.lapilli');
});

test('overlapping imports and delayed failures cannot replace the latest selection', async () => {
  const ui = uiHarness(); let finish;
  const slow = ui.load([{ name: 'slow.lapilli', text: () => new Promise((resolve) => { finish = resolve; }) }]);
  await ui.load([file(record(win), 'fast.lapilli')]); finish(record(win)); await slow;
  assert.equal(ui.elements.loadMsg.textContent, 'Loaded 1 game.');
  ui.analyze(); ui.elements.jsonBtn.click();
  assert.equal(JSON.parse(await ui.downloads.at(-1).text()).perGame[0].game, 'fast.lapilli');
  let fail;
  const failed = ui.load([{ name: 'old.lapilli', text: () => new Promise((_, reject) => { fail = reject; }) }]);
  await ui.load([file(record(win))]); fail(new Error('old failure')); await failed;
  assert.equal(ui.elements.loadMsg.textContent, 'Loaded 1 game.');
});

test('validation failures are visible and do not poison a valid imported game', async () => {
  const ui = uiHarness();
  await ui.load([file(record('K10 K10'), 'illegal'), file(record(win), 'valid')]); ui.analyze();
  assert.match(ui.elements.report.innerHTML, /point is already taken/);
  ui.elements.jsonBtn.click(); const res = JSON.parse(await ui.downloads.at(-1).text());
  assert.equal(res.games, 1); assert.equal(res.validation.rejected.length, 1);
  ui.elements.who.listeners.change();
  assert.equal(ui.elements.reportTools.hidden, true);
});

test('CSV formulas are neutralized while JSON and numeric values stay intact', async () => {
  for (const name of ['=1+1', '+1+1', '-1+1', '@SUM(A1)', ' \t=1+1', '\tname']) {
    const ui = uiHarness(); await ui.load([file(record(win, '[Winner "First"]', name))]); ui.analyze();
    ui.elements.csvBtn.click(); const csv = await ui.downloads.at(-1).text();
    assert.ok(csv.includes(",'" + name + ',')); assert.ok(csv.includes(',1,9,'));
    ui.elements.jsonBtn.click(); assert.equal(JSON.parse(await ui.downloads.at(-1).text()).perGame[0].opponent, name);
  }
});

test('valid stored, deflated and data-descriptor ZIPs round trip', async () => {
  for (const opts of [{ method: 0 }, {}, { descriptor: true }, { descriptor: true, signature: false }, { comment: 'PK\x05\x06 trailing comment' }]) {
    const files = [{ name: 'nested/game', text: record(win) }, { name: '__MACOSX/._game', text: 'metadata' }];
    const entries = await A.unzip(arrayBuffer(zip(files, opts)));
    assert.deepEqual(entries.map((e) => ({ name: e.name, text: new TextDecoder().decode(e.bytes) })), files);
  }
});

test('ZIP rejects corrupt content, headers, boundaries, encryption and unsupported methods', async () => {
  const base = () => zip([{ name: 'game', text: record(win) }], { method: 0 });
  const cases = [
    (b) => { b[34] ^= 1; }, // payload corruption with original CRC
    (b) => { b.writeUInt32LE(0, 0); },
    (b) => { b.writeUInt32LE(0xffffffff, b.length - 6); },
    (b) => { const cd = b.readUInt32LE(b.length - 6); b.writeUInt16LE(1, cd + 8); },
    (b) => { const cd = b.readUInt32LE(b.length - 6); b.writeUInt16LE(99, cd + 10); },
    (b) => { const cd = b.readUInt32LE(b.length - 6); b.writeUInt32LE(cd, cd + 42); },
    (b) => { b.writeUInt16LE(2, b.length - 12); },
  ];
  for (const corrupt of cases) { const b = base(); corrupt(b); await assert.rejects(A.unzip(arrayBuffer(b))); }
  await assert.rejects(A.unzip(arrayBuffer(base().subarray(0, 20))), /Not a ZIP/);
});

test('ZIP metadata and streaming output obey configurable budgets', async () => {
  const files = [{ name: 'one', text: 'x'.repeat(1000) }, { name: 'two', text: 'y'.repeat(1000) }];
  const b = zip(files);
  for (const budget of [{ maxEntries: 1 }, { maxEntryBytes: 999 }, { maxTotalBytes: 1999 }, { maxArchiveBytes: b.length - 1 }])
    await assert.rejects(A.unzip(arrayBuffer(b), budget), /limit/);
  const forged = zip([{ name: 'forged', text: 'x'.repeat(1000) }]);
  const cd = forged.readUInt32LE(forged.length - 6);
  forged.writeUInt32LE(1, 22); forged.writeUInt32LE(1, cd + 24);
  await assert.rejects(A.unzip(arrayBuffer(forged)), /size limit/);
  await assert.rejects(A.unzip(arrayBuffer(b), { maxTotalBytes: NaN }), /Invalid import limit/);
});

test('browser import budgets apply before reading files and across selections', async () => {
  const ui = uiHarness(); ui.window.LapilliReviewLimits = { maxEntryBytes: 1 };
  let read = false;
  await ui.load([{ name: 'large.lapilli', size: 2, text: async () => { read = true; return 'xx'; } }]);
  assert.equal(read, false); assert.match(ui.elements.loadMsg.textContent, /size limit/);
  ui.window.LapilliReviewLimits = { maxTotalBytes: Buffer.byteLength(record(win)) };
  await ui.load([file(record(win)), file(record(win))]);
  assert.match(ui.elements.loadMsg.textContent, /total import limit/); assert.equal(ui.elements.run.disabled, true);
});
