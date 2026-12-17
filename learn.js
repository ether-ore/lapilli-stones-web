// Replay the same anonymous game used by the sample workbook. The review
// engine decides which moves hold and supplies the practice-board position.
(async function () {
  'use strict';
  const R = window.LapilliRules, A = window.LapilliReview;
  const coach = window.LapilliWorkbook.createCoach(R, A.createReviewTactics(R));
  const games = await Promise.all(window.lapilliSampleGames().map(async f =>
    A.parseAny(await f.text(), f.name)));
  const result = A.analyzeAll(games, A.pickMe(games));
  const lesson = result.lessons.find(l => l.kind === 'capture');
  const base = coach.start(lesson);
  const get = id => document.getElementById(id);
  const board = get('position'), feedback = get('feedback'), explore = get('explore');
  const practiceURL = explore.href, prompt = feedback.textContent;
  const points = new Map();
  const coords = i => [Math.floor(i / R.SIZE), i % R.SIZE];
  const threats = A.winPoints(base, R.other(base.color)).map(i => R.squareName(...coords(i)));
  let attempted = false;

  // Frame all stones with an empty intersection on each side so the same
  // position is playable on a phone. Practice links always use the whole board.
  const occupied = base.board.flatMap((v, i) => v ? [coords(i)] : []);
  function bounds(values) {
    return [Math.max(0, Math.min(...values) - 1), Math.min(R.SIZE - 1, Math.max(...values) + 1)];
  }
  const [top, bottom] = bounds(occupied.map(([r]) => r));
  const [left, right] = bounds(occupied.map(([, c]) => c));
  board.style.setProperty('--columns', right - left + 2);
  function label(text) {
    const el = document.createElement('span');
    el.textContent = text;
    el.setAttribute('aria-hidden', 'true');
    board.appendChild(el);
  }
  function focusPoint(point) {
    for (const b of points.values()) b.tabIndex = b === point ? 0 : -1;
    point.focus({ preventScroll: true });
  }
  for (let r = top; r <= bottom; r++) {
    label(R.SIZE - r);
    for (let c = left; c <= right; c++) {
      const sq = R.squareName(r, c);
      const button = document.createElement('button');
      button.type = 'button';
      button.tabIndex = points.size ? -1 : 0;
      button.onclick = () => {
        if (attempted) return;
        focusPoint(button);
        tryMove(sq, false);
      };
      button.onkeydown = e => {
        const arrows = { ArrowLeft: [0,-1], ArrowRight: [0,1], ArrowUp: [-1,0], ArrowDown: [1,0] };
        if (!Object.hasOwn(arrows, e.key)) return;
        e.preventDefault();
        const [dr, dc] = arrows[e.key];
        const next = points.get(R.squareName(r + dr, c + dc));
        if (next) focusPoint(next);
      };
      points.set(sq, button);
      board.appendChild(button);
    }
  }
  label('');
  for (let c = left; c <= right; c++) label(R.COLS[c]);

  function draw(pos, danger = []) {
    attempted = pos !== base;
    const removed = (pos.taken || []).map(pair => R.squareName(...pair));
    for (const [sq, el] of points) {
      const value = R.at(pos.board, ...R.parseSquare(sq));
      const stone = value ? coach.color(value) : 'Empty';
      const mark = pos.last === sq ? 'last' : danger.includes(sq) ? 'danger' : removed.includes(sq) ? 'taken' : '';
      el.className = ['point', stone.toLowerCase(), mark].join(' ').trim();
      el.setAttribute('aria-label', [sq, stone, mark === 'danger' ? 'winning threat' : mark].filter(Boolean).join(', '));
      el.setAttribute('aria-disabled', String(attempted || !!value));
    }
    get('turn').textContent = coach.color(pos.color) + ' to play';
    get('pairs').textContent = coach.counts(pos);
    get('reset').hidden = !attempted && !danger.length;
    get('hint').hidden = attempted || !!danger.length;
    get('answer').hidden = pos.last === lesson.answer;
    explore.href = coach.practice(practiceURL, pos);
    explore.textContent = attempted ? 'Continue from this move →' : 'Open the full practice board →';
  }

  function tryMove(sq, revealed) {
    const check = coach.check(lesson, sq);
    if (!check.valid) {
      feedback.textContent = sq + ' is occupied. Try an empty intersection.';
      return;
    }
    const pos = coach.play(base, sq);
    const wins = A.winPoints(pos, pos.color).map(i => R.squareName(...coords(i)));
    draw(pos, wins);
    feedback.dataset.result = check.ok ? 'solved' : 'retry';
    if (check.ok) {
      const pair = pos.taken.map(rc => R.squareName(...rc)).join(' and ');
      feedback.textContent = (revealed ? '' : 'You found it. ') + pos.last + ' takes ' + pair +
        '. One stone breaks the row, the other breaks the diagonal. Black has no immediate win. What would you play next for Black?';
    } else {
      feedback.textContent = check.text + ' Try breaking the line itself.';
    }
    if (revealed) get('reset').focus({ preventScroll: true });
  }

  get('moveNumber').textContent = 'Move ' + lesson.ply + ' · A real game';
  get('hint').onclick = () => {
    draw(base, threats);
    feedback.textContent = 'Black can win on the row or the diagonal. The rings mark the winning moves (' +
      threats.join(', ') + '). Can you capture a stone from each line in one move?';
    get('answer').focus({ preventScroll: true });
  };
  get('answer').onclick = () => tryMove(lesson.answer, true);
  get('reset').onclick = () => {
    draw(base);
    feedback.textContent = prompt;
    delete feedback.dataset.result;
    focusPoint(board.querySelector('[tabindex="0"]'));
  };
  draw(base);
})().catch(() => {
  document.getElementById('feedback').textContent = 'This example could not load. You can still use the practice board below.';
  for (const id of ['hint', 'answer', 'reset']) document.getElementById(id).hidden = true;
});
