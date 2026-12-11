// Usage: node scripts/check-review-archives.cjs --output receipt.json [--baseline old-review.js] archive.zip ...
// Reads local exports only. No game data is sent to the network.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const A = require('../book/review.js');
const R = require('../book/rules.js');
const H = require('../tests/review-helpers.cjs');
const args = process.argv.slice(2), archives = [];
let output, baseline;
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--output') output = args[++i];
  else if (args[i] === '--baseline') baseline = require(path.resolve(args[++i]));
  else archives.push(args[i]);
}
if (!output || !archives.length) throw new Error('Supply --output receipt.json and one or more ZIP paths.');
const sum = (results, key) => results.reduce((n, r) => n + r[key], 0);
const bucketKeys = ['savable', 'forcedPrevent', 'forcedDeep', 'captureOut'];
const buckets = (results) => Object.fromEntries(bucketKeys.map((key) => [key, results.reduce((n, r) => n + r.blame[key], 0)]));
const receipt = { node: process.version, checkedAt: new Date().toISOString(), archives: [],
  sourceSha256: crypto.createHash('sha256').update(fs.readFileSync(path.join(__dirname, '../book/review.js'))).digest('hex'),
  assertions: ['archive integrity and import', 'independent move tokenization', 'independent capture and winner replay',
    'capture notes', 'no occupied/post-terminal moves', 'outcome reconciliation', 'every reported save',
    'every reported prevention against all legal replies', 'loss classification consistency',
    'practice position board, turn and capture totals round trip'] };

(async () => {
  for (const archive of archives) {
    const bytes = fs.readFileSync(archive), entries = await A.unzip(H.arrayBuffer(bytes));
    const records = entries.filter((e) => A.isGameEntry(e.name)).map((e) => ({ name: e.name,
      text: new TextDecoder().decode(e.bytes) })).filter((e) => A.detectFormat(e.text));
    const games = records.map((e) => A.parseAny(e.text, e.name)), subject = A.pickMe(games);
    const results = [], oldResults = [], changes = [];
    let plies = 0, onBoard = 0, saves = 0, preventions = 0, analysisMs = 0;
    for (let gi = 0; gi < games.length; gi++) {
      const game = games[gi], valid = A.validateGame(game);
      assert.ok(!valid.error, game.name + ': ' + valid.error);
      // The export formats put capture annotations in parentheses. A separate
      // tokenizer checks the move sequence rather than trusting parseGame alone.
      const moves = (records[gi].text.replace(/\[[^\]\n]*\]/g, '').replace(/\([^)]*\)/g, '')
        .match(/\b[A-HJ-T](?:1[0-9]|[1-9])\b/gi) || []).map((s) => s.toUpperCase());
      assert.deepEqual(game.points.map((m) => m.square), moves);
      let pos = H.blank(); const states = [];
      for (let i = 0; i < game.points.length; i++) {
        assert.equal(pos.winner || null, null, game.name + ': move after terminal position');
        states.push(pos);
        const color = i % 2 ? 1 : 2, ref = H.oracleMove(pos, game.points[i].rc, color);
        const actual = A.playSim(pos, ...game.points[i].rc, color);
        assert.deepEqual(actual.board, ref.board); assert.deepEqual(actual.caps, ref.caps);
        assert.equal(actual.winner, ref.winner); assert.equal(actual.reason, ref.reason);
        if (game.points[i].noted) assert.deepEqual(game.points[i].noted.slice().sort(), ref.taken.map(H.square).sort());
        pos = ref; plies++;
      }
      if (pos.winner) onBoard++;
      const start = performance.now(), result = A.analyzeAll([game], subject);
      analysisMs += performance.now() - start;
      assert.equal(result.gate.rejected.length, 0);
      results.push(result);
      const myColor = game.first === subject ? 2 : 1, opponent = 3 - myColor;
      for (const rec of Object.values(result.blame.examples)) {
        if (!rec) continue;
        const practicePly = rec.missedSavePly || rec.blamePly;
        assert.equal(rec.practice.ply, practicePly);
        assert.deepEqual(R.decodePosition(A.encodePosition(rec.practice)), {
          board: states[practicePly - 1].board, captures: states[practicePly - 1].caps, color: myColor,
        }, game.name + ': wrong practice position');
        if (rec.missedSave) {
          const after = H.oracleMove(states[rec.missedSavePly - 1], R.parseSquare(rec.missedSave), myColor);
          assert.ok(after.winner === myColor || H.oracleWins(after, opponent).length === 0,
            game.name + ': suggested save still loses');
          saves++;
        }
        if (rec.preventMove) {
          const after = H.oracleMove(states[rec.blamePly - 1], R.parseSquare(rec.preventMove), myColor);
          if (after.winner !== myColor) for (let j = 0; j < after.board.length; j++) if (!after.board[j]) {
            const reply = H.oracleMove(after, [Math.floor(j / 19), j % 19], opponent);
            assert.notEqual(reply.winner, opponent, game.name + ': prevention allows immediate win');
            assert.equal(H.oracleLost(reply, myColor), false, game.name + ': prevention allows forced loss');
          }
          preventions++;
        }
      }
      if (result.losses && pos.winner === opponent && pos.reason === 'five') {
        const lastMyPly = game.points.length - 2;
        const forced = H.oracleLost(states[lastMyPly], myColor);
        assert.equal(result.blame.savable === 1, !forced, game.name + ': wrong final-turn classification');
        assert.equal(result.lossAnatomy[0][0].startsWith('missed saving move'), !forced);
      }
      if (baseline) {
        const old = baseline.analyzeAll([baseline.parseAny(records[gi].text, game.name)], subject);
        oldResults.push(old);
        if (JSON.stringify(buckets([old])) !== JSON.stringify(buckets([result])))
          changes.push({ game: path.basename(game.name), before: buckets([old]), after: buckets([result]) });
      }
    }
    const aggregate = A.analyzeAll(games, subject);
    assert.equal(aggregate.n, games.length);
    assert.equal(aggregate.wins, sum(results, 'wins')); assert.equal(aggregate.losses, sum(results, 'losses'));
    assert.deepEqual(buckets([aggregate]), buckets(results));
    const headerWins = games.filter((g) => g.resultWinnerSeat === (g.first === subject ? 'first' : 'second')).length;
    assert.equal(aggregate.wins, headerWins); assert.equal(aggregate.losses, games.length - headerWins);
    if (baseline) {
      assert.equal(aggregate.wins, sum(oldResults, 'wins')); assert.equal(aggregate.losses, sum(oldResults, 'losses'));
    }
    const row = { archive: path.basename(archive), sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
      entries: entries.length, games: games.length, plies, wins: aggregate.wins, losses: aggregate.losses,
      draws: aggregate.draws, unfinished: aggregate.unfinished, unknown: aggregate.unknown,
      onBoard, headerOnly: aggregate.gate.headerOnly, rejected: aggregate.gate.rejected.length,
      verifiedSavingMoves: saves, verifiedPreventionMoves: preventions, analysisMs: Math.round(analysisMs),
      before: baseline ? buckets(oldResults) : undefined, after: buckets(results), changedClassifications: changes };
    receipt.archives.push(row);
    console.log(JSON.stringify({ ...row, changedClassifications: changes.length }));
  }
  receipt.games = receipt.archives.reduce((n, a) => n + a.games, 0);
  receipt.plies = receipt.archives.reduce((n, a) => n + a.plies, 0);
  receipt.passed = true;
  fs.writeFileSync(output, JSON.stringify(receipt, null, 2) + '\n');
})().catch((error) => { console.error(error); process.exitCode = 1; });
