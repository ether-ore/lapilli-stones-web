const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const A = require('../book/review.js');
const W = require('../book/workbook.js');
const R = require('../book/rules.js');
const { record, uiHarness, square, oracleMove, oracleWins } = require('./review-helpers.cjs');
const sampleGames = require('../book/sample.js');
const fixture = require('./fixtures/review-losses.json').savable;
const coach = W.createCoach(R, A.createReviewTactics(R));
const board = 'https://example.org/book/board.html';
const missed = record('K10 A1 L10 A3 M10 A5 N10 A7 B1 A9 O10');
const saved = record(fixture.moves, '[Winner "Second"]');
const analyze = (text, who = 'You') => A.analyzeAll([A.parseAny(text, 'example')], who);

test('the public sample opens with the saving capture and includes three playable topics', async () => {
  const games = await Promise.all(sampleGames().map(async f => A.parseAny(await f.text(), f.name)));
  assert.equal(A.pickMe(games), 'You');
  const { lessons } = A.analyzeAll(games, A.pickMe(games));
  assert.deepEqual(lessons.map(l => [l.kind, l.ply]), [['capture', 39], ['win', 9], ['prevent', 6]]);
  for (const l of lessons) assert.ok(coach.check(l, l.answer).ok);
  assert.equal(lessons[0].position, analyze(saved).lessons[0].position);
});

test('the lesson has three immediate threats and exactly one move that covers all of them', async () => {
  const file = sampleGames()[0];
  const [l] = analyze(await file.text()).lessons;
  const pos = coach.start(l);
  assert.deepEqual(oracleWins(pos, R.BLACK).map(square), ['M13', 'L10', 'Q10']);
  const holds = [];
  for (const [i, stone] of pos.board.entries()) {
    if (stone) continue;
    const after = oracleMove(pos, R.parseSquare(square(i)), pos.color);
    if (after.winner || !oracleWins(after, R.BLACK).length) holds.push(square(i));
  }
  assert.deepEqual(holds, ['O9']);
  assert.equal(l.answer, holds[0]);
});

test('workbook includes every game decision once, with alternative winning moves accepted', () => {
  const results = A.analyzeAll([missed, saved, record('K10 K10')].map(s => A.parseAny(s, 'duplicate')), 'You');
  assert.equal(results.n, 2);
  assert.deepEqual(results.lessons.map(l => [l.game, l.kind, l.ply]), [[0, 'win', 9], [1, 'capture', 39]]);
  const [win, capture] = results.lessons;
  assert.ok(coach.check(win, 'J10').ok && coach.check(win, 'o10').ok);
  assert.equal(coach.check(win, 'K10').valid, false);
  assert.equal(coach.check(win, 'I20').valid, false);
  assert.equal(coach.check(win, 'B1').ok, false);
  assert.match(coach.explain(capture).join(' '), /O9 takes O10, O11/);
  assert.equal(coach.check(capture, 'N14').ok, false);
  assert.equal(coach.check(capture, 'O9').ok, true);
  const next = coach.play(coach.start(capture), 'O9');
  const url = new URL(coach.practice(board, next)), back = R.decodePosition(url.hash);
  assert.deepEqual(back, { board: next.board, color: R.BLACK, captures: { 1: 3, 2: 3 } });
  assert.equal(R.at(back.board, ...R.parseSquare('O10')), R.EMPTY);
  assert.equal(R.at(back.board, ...R.parseSquare('O11')), R.EMPTY);
});

test('fork feedback checks all replies and accepts another safe prevention', () => {
  const [lesson] = analyze(record('K10 A1 L10 A3 M10 A5 N10 A7 O10'), 'Opponent').lessons;
  assert.equal(lesson.kind, 'prevent'); assert.equal(lesson.ply, 6);
  assert.equal(coach.check(lesson, 'A5').ok, false);
  assert.ok(coach.check(lesson, 'N10').ok && coach.check(lesson, 'J10').ok);
  assert.match(coach.explain(lesson)[0], /N10/);
});

test('capture losses include gifts of a fifth pair and forced finishes have the opposite perspective', () => {
  // Five independent brackets. White's final C stone gives Black the fifth pair.
  const moves = [1, 4, 7, 10, 13].map(n => ['B', 'A', 'C', 'D'].map(c => c + n).join(' ')).join(' ');
  const [gift] = analyze(record(moves, '[Winner "Second"]')).lessons;
  assert.equal(gift.kind, 'exposure');
  assert.match(coach.check(gift, 'C13').text, /5 captured pairs/);
  assert.ok(coach.check(gift, 'D13').ok);
  const noEscape = require('./fixtures/review-losses.json').captureLosses[0];
  const [finish] = analyze(record(noEscape.moves), 'Opponent').lessons;
  assert.equal(finish.kind, 'finish'); assert.equal(coach.start(finish).color, R.WHITE);
  assert.equal(finish.answer, finish.played);
  assert.ok(coach.check(finish, finish.answer).ok);
});

test('saved workbooks run offline and keep hostile filenames inert in both HTML and print', async () => {
  const name = '</script><script>throw new Error("injected")</script>.txt';
  const ui = uiHarness();
  await ui.load([{ name, text: async () => saved }]); ui.analyze();
  ui.elements.saveBook.click();
  const html = await ui.downloads.at(-1).text();
  assert.equal(html.includes(name), false);
  assert.doesNotMatch(html, /<script[^>]+src=|<link [^>]*stylesheet/);
  const scripts = [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)];
  assert.equal(scripts.length, 2);
  const data = JSON.parse(scripts[0][1]);
  assert.equal(data.games[0].game, name);
  const printed = coach.printPages(data, data.lessons);
  assert.ok(printed.includes('&lt;/script&gt;') && !printed.includes(name));
  // Run the shipped standalone script with no network, storage or external modules.
  const elements = new Map();
  function getElementById(id) {
    if (!elements.has(id)) elements.set(id, {
      children: [], value: id === 'queue' ? 'all' : '', classList: { toggle() {} },
      add(o) { this.children.push(o); }, replaceChildren() { this.children = []; },
    });
    return elements.get(id);
  }
  getElementById('lesson-data').textContent = scripts[0][1];
  vm.runInNewContext(scripts[1][1], { document: { getElementById }, window: { addEventListener() {} },
    Option: class {}, URLSearchParams });
  assert.equal(getElementById('answer').hidden, true);
  getElementById('move').value = 'O9';
  getElementById('guess').onsubmit({ preventDefault() {} });
  assert.match(getElementById('note').textContent, /Correct/);
  assert.equal(getElementById('answer').hidden, false);
  assert.equal(getElementById('practice').href, board + '#' + data.lessons[0].position);
  assert.match(getElementById('continue').href, /turn=b&cb=3&cw=3/);
  await ui.load([{ name: 'other', text: async () => missed }]);
  ui.elements.saveBook.click(); assert.equal(ui.downloads.length, 1);
});

test('a game with no exercise does not offer an empty workbook', async () => {
  const ui = uiHarness();
  await ui.load([{ name: 'none', text: async () => record('K10 A1') }]);
  ui.analyze();
  assert.equal(ui.elements.openBook.hidden, true);
  assert.equal(ui.elements.saveBook.hidden, true);
  assert.match(ui.elements.bookSummary.textContent, /No missed wins/);
});
