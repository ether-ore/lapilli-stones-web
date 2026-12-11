// The interactive download contains its data, diagrams, checker and print
// layout. Only the explicit practice-board links leave the workbook.
(function () {
  'use strict';

  // Also runs in the exported document. Keep this factory independent of the
  // page and of the outer scope, so answers use the same engine offline.
  function createCoach(R, A) {
    const { SIZE, WHITE, BLACK, other, parseSquare, squareName, at, onBoard } = R;
    const esc = value => String(value).replace(/[&<>"']/g, c => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    })[c]);
    const color = side => side === WHITE ? 'White' : 'Black';
    const nameAt = i => squareName(Math.floor(i / SIZE), i % SIZE);
    const topics = {
      capture: ['Capture defenses', 'Look for a pair you can take out of a threatening line. Check both ends again after the capture.'],
      block: ['Direct blocks', 'Trace each line of four to its open ends. Check for a second winning square before you block.'],
      win: ['Missed wins', 'Before defending, count your captured pairs and scan for a fifth stone in every direction.'],
      prevent: ['Preventing forks', 'Imagine the strongest reply to your move. Could it leave you with two threats and no saving capture?'],
      exposure: ['Exposed pairs', 'Before placing next to a friendly stone, check whether your opponent can close the bracket and win by capture.'],
      finish: ['Read their finish', 'Switch sides and find the opponent’s winning move. These are recognition drills, excluded from your mistake counts.'],
    };
    const isWin = l => l.kind === 'win' || l.kind === 'finish';
    function question(l) {
      if (l.kind === 'finish') return 'How did your opponent win?';
      if (l.kind === 'win') return 'Can you win this turn?';
      if (l.kind === 'prevent') return 'Can you prevent a forced loss?';
      return 'Can you survive the next move?';
    }
    function prompt(l) {
      if (l.kind === 'finish') return 'Play the other side. Find any move that wins immediately.';
      if (l.kind === 'win') return 'Find a move that ends the game now. Check lines and captured pairs.';
      if (l.kind === 'prevent') return 'Choose a move that wins now or leaves a defense against every reply.';
      return 'Choose a move that wins now or leaves no immediate winning reply.';
    }
    function start(l) {
      const { board, captures, color } = R.decodePosition(l.position);
      return { board, caps: captures, color };
    }
    function play(pos, sq) {
      const point = parseSquare(sq);
      if (!point || at(pos.board, ...point)) return null;
      return { ...A.playSim(pos, ...point, pos.color), color: other(pos.color), last: squareName(...point) };
    }
    function captured(pos) {
      return pos.taken.map(rc => squareName(...rc)).join(', ');
    }
    function winningLine(pos) {
      const [r, c] = parseSquare(pos.last);
      for (const [dr, dc] of R.DIRECTIONS) {
        const line = [pos.last];
        for (const d of [-1, 1]) {
          let a = r + d * dr, b = c + d * dc;
          while (onBoard(a, b) && at(pos.board, a, b) === pos.winner) {
            if (d < 0) line.unshift(squareName(a, b));
            else line.push(squareName(a, b));
            a += d * dr; b += d * dc;
          }
        }
        if (line.length >= 5) return line;
      }
      return [];
    }
    function winText(pos) {
      if (pos.reason === 'captures') return 'takes ' + captured(pos) + ' and wins with ' + pos.caps[pos.winner] + ' captured pairs';
      return 'completes the line ' + winningLine(pos).join(' – ');
    }
    function check(l, input) {
      const before = start(l), me = before.color, opp = other(me);
      const after = play(before, input);
      if (!after) return { valid: false, text: 'Choose an empty intersection from A1 to T19, skipping I.' };
      const sq = after.last;
      if (after.winner) return { valid: true, ok: true, text: sq + ' ' + winText(after) + '.' };
      if (isWin(l)) return { valid: true, ok: false, text: sq + ' leaves the game open. Look for a win on this turn.' };
      const wins = A.winPoints(after, opp);
      if (wins.length) {
        const reply = play(after, nameAt(wins[0]));
        return { valid: true, ok: false, text: 'After ' + sq + ', ' + color(opp) + ' plays ' + reply.last + ' and ' + winText(reply) + '.' };
      }
      if (l.kind === 'prevent') {
        const i = A.forcingReply(after, me, opp);
        if (i !== null) {
          const reply = play(after, nameAt(i));
          return { valid: true, ok: false, text: 'After ' + sq + ', ' + reply.last + ' forces a loss. No defense covers '
            + A.winPoints(reply, opp).map(nameAt).join(', ') + '.' };
        }
        return { valid: true, ok: true, text: sq + ' holds against every reply within the search.' };
      }
      return { valid: true, ok: true, text: sq + (after.taken.length ? ' takes ' + captured(after) + ' and' : '')
        + ' leaves no immediate winning reply.' };
    }
    function explain(l) {
      const before = start(l), played = play(before, l.played), answer = play(before, l.answer);
      const opp = color(played.color);
      if (isWin(l)) {
        const wins = A.winPoints(before, before.color).map(nameAt);
        const rest = wins.filter(sq => sq !== l.answer);
        return [
          l.kind === 'finish' ? 'Your opponent finished at ' + l.played + '. The search found no saving move in the turns it checked.'
            : 'You played ' + l.played + ' and gave ' + opp + ' another turn.',
          l.answer + ' ' + winText(answer) + '.' + (rest.length ? ' Other winning moves include ' + rest.join(', ') + '.' : ''),
        ];
      }
      const reply = play(played, l.reply);
      const threats = A.winPoints(played, played.color).map(nameAt);
      const take = answer.taken.length ? ' takes ' + captured(answer) + ' and' : '';
      if (l.kind === 'prevent') {
        const follow = play(answer, l.reply);
        let why;
        if (!follow) why = 'occupies the square your opponent needed.';
        else {
          const [save] = A.findSave(follow, before.color, played.color);
          why = A.winPoints(follow, played.color).length && save !== null
            ? 'lets you meet ' + l.reply + ' with ' + nameAt(save) + '.'
            : 'leaves no immediate winning threat after ' + l.reply + '.';
        }
        return ['You played ' + l.played + '. After ' + opp + ' replied at ' + l.reply
          + ', no defense covered ' + A.winPoints(reply, played.color).map(nameAt).join(', ') + '.',
          l.answer + take + ' ' + why + ' Every legal reply was checked. None wins immediately or forces a win on the following turn.'];
      }
      const otherThreats = threats.filter(sq => sq !== l.reply);
      const danger = otherThreats.length ? ' ' + opp + ' could also win at ' + otherThreats.join(', ') + '.' : '';
      return ['After your ' + l.played + ', ' + opp + ' plays ' + l.reply + ' and ' + winText(reply) + '.' + danger,
        l.answer + (take || (l.kind === 'exposure' ? ' avoids giving up the winning pair and' : ' blocks the winning square and'))
          + ' leaves no immediate win for ' + opp + '. The game continues.'];
    }
    function describe(l, game) {
      return [game.game, game.date, 'vs ' + game.opponent, game.outcome].filter(Boolean).join(' · ');
    }
    function counts(pos) {
      return 'Captured pairs · White ' + pos.caps[WHITE] + '  /  Black ' + pos.caps[BLACK];
    }
    function setup(pos, who) {
      return pos.board.flatMap((v, i) => v === who ? [nameAt(i)] : []).join(', ') || 'none';
    }
    function practice(base, pos) {
      return base + '#' + R.encodePosition({ board: pos.board, color: pos.color, captures: pos.caps });
    }
    function plan(lessons, games) {
      const groups = Object.keys(topics).map(kind => {
        const matches = lessons.filter(l => l.kind === kind);
        const first = matches.filter(l => games[l.game].seat === 'first').length;
        return { kind, n: matches.length, first, second: matches.length - first };
      }).filter(g => g.n);
      return groups.sort((a, b) => Number(a.kind === 'finish') - Number(b.kind === 'finish') || b.n - a.n);
    }
    // Geometry and notation follow the Reader's Shelf practice board.
    const cell = 40, margin = 56, edge = margin + (SIZE - 1) * cell, view = edge + margin;
    const xy = n => margin + n * cell;
    function diagram(pos, mark = pos.last) {
      const label = pos.winner ? color(pos.winner) + ' wins' : color(pos.color) + ' to play';
      const elements = [`<svg role="img" aria-label="${label}. Board position." viewBox="0 0 ${view} ${view}" xmlns="http://www.w3.org/2000/svg">
        <rect width="${view}" height="${view}" rx="12" fill="#e6bc79"/>
        <rect x="7" y="7" width="${view-14}" height="${view-14}" rx="8" fill="none" stroke="#a37943" stroke-width="2"/>
        <g fill="#48331c" text-anchor="middle" font-family="Georgia,serif" font-weight="bold" font-size="23">`];
      for (let i = 0; i < SIZE; i++) {
        const k = xy(i);
        elements.push(`<path stroke="#654a29" stroke-width="1.35" d="M${k} ${margin}V${edge}M${margin} ${k}H${edge}"/>
          <text x="${k}" y="${edge + cell}">${R.COLS[i]}</text><text x="26" y="${k+8}">${SIZE-i}</text>`);
      }
      elements.push('</g>');
      for (const sq of ['D16','K16','Q16','D10','K10','Q10','D4','K4','Q4']) {
        const [r, c] = parseSquare(sq);
        elements.push(`<circle cx="${xy(c)}" cy="${xy(r)}" r="4.5" fill="#412c18"/>`);
      }
      pos.board.forEach((v, i) => {
        if (!v) return;
        const x = xy(i % SIZE), y = xy(Math.floor(i / SIZE));
        elements.push(`<circle cx="${x}" cy="${y}" r="18" fill="${v === BLACK ? '#1d2424' : '#fffdf6'}"
          stroke="${v === BLACK ? '#101414' : '#65583e'}" stroke-width="1.5"/>`);
      });
      if (mark) {
        const [r, c] = parseSquare(mark);
        elements.push(`<circle cx="${xy(c)}" cy="${xy(r)}" r="14" stroke="#b1371c" stroke-width="6" fill="none"/>`);
      }
      return elements.join('') + '</svg>';
    }
    function squareAt(svg, event) {
      const point = svg.createSVGPoint();
      point.x = event.clientX; point.y = event.clientY;
      const tap = point.matrixTransform(svg.getScreenCTM().inverse());
      const r = Math.round((tap.y - margin) / cell), c = Math.round((tap.x - margin) / cell);
      return onBoard(r, c) ? squareName(r, c) : null;
    }
    function printPages(data, list) {
      const sheets = list.map((l, i) => {
        const pos = start(l), game = data.games[l.game], lines = explain(l);
        return `<article class="sheet"><div class="running">Lapilli Stones &nbsp; / &nbsp; Coaching workbook
          <span>${i + 1} / ${list.length}</span></div>
          <h2>${question(l)}</h2><p class="source">${esc(describe(l, game))}</p>
          <p>Move ${l.ply} · <b>${color(pos.color)} to play</b> · ${counts(pos)}</p>
          ${diagram(pos)}
          <p>${prompt(l)} <a href="${esc(practice(data.board, pos))}">Open practice board</a></p>
          <div class="write">My move &nbsp; __________ &nbsp; &nbsp; Expected reply &nbsp; __________</div>
          <div class="key"><div class="eyebrow">Answer &nbsp; / &nbsp; ${topics[l.kind][0]}</div>
          <p>${esc(lines[0])} <b>${esc(lines[1])}</b></p>
          <p>${topics[l.kind][1]}</p></div></article>`;
      });
      if (list.length > 1) {
        const groups = plan(list, data.games);
        sheets.unshift(`<article class="sheet cover"><div class="running">Lapilli Stones &nbsp; / &nbsp; Reader’s Shelf</div>
          <h1>Coaching workbook</h1><p>${esc(data.subject)} · ${list.length} exercises from ${new Set(list.map(l => l.game)).size} games in this selection</p>
          <h2>Your practice plan</h2>${groups.map(g => `<h3>${topics[g.kind][0]} · ${g.n}</h3><p>${topics[g.kind][1]}</p>`).join('')}
          <p class="key">Cover the answer. Write down your move and the reply you expect. Replay both lines on the practice board. Moves count individual stones, with White first. A defense is checked only against the immediate threat or the next forced win.</p></article>`);
      }
      return sheets.join('');
    }
    return { topics, color, start, play, check, explain, describe, counts, setup,
      practice, diagram, squareAt, question, prompt, plan, printPages, esc };
  }

  function runWorkbook(data, R, tactics, makeCoach, root = document) {
    const C = makeCoach(R, tactics(R)), $ = id => root.getElementById(id);
    const all = data.lessons, groups = C.plan(all, data.games);
    const solved = new Set(), retry = new Set();
    let list = all, index = 0, current, base, revealed = false;
    const chosen = $('move'), note = $('note');
    $('summary').textContent = data.subject + ' · ' + data.games.length + ' games · ' + all.length + ' exercises';
    const mistakes = all.filter(l => l.kind !== 'finish').length;
    $('focus').textContent = mistakes
      ? 'Start with ' + C.topics[groups[0].kind][0].toLowerCase() + ' · ' + groups[0].n + ' of ' + mistakes + ' decisions'
      : 'Practice recognizing how your opponent finished.';
    $('plan').innerHTML = groups.map(g => `<button type="button" data-kind="${g.kind}">
      <b>${C.topics[g.kind][0]} &nbsp;·&nbsp; ${g.n}</b>
      <small>You played first in ${g.first} and second in ${g.second}.</small>
      <span>${C.topics[g.kind][1]}</span></button>`).join('');
    for (const g of groups) $('topic').add(new Option(C.topics[g.kind][0] + ' (' + g.n + ')', g.kind));
    for (const item of $('plan').children) item.onclick = () => {
      $('topic').value = item.dataset.kind;
      $('search').value = '';
      $('queue').value = 'all';
      $('strategy').open = false;
      filter();
    };
    function progress() {
      $('progress').textContent = solved.size + ' solved · ' + retry.size + ' to retry';
      $('meter').max = all.length; $('meter').value = solved.size;
    }
    function filter() {
      const term = $('search').value.trim().toLowerCase(), kind = $('topic').value, queue = $('queue').value;
      list = all.filter(l => (!kind || l.kind === kind)
        && (queue === 'all' || (queue === 'retry' ? retry.has(l) : !solved.has(l)))
        && (C.describe(l, data.games[l.game]) + ' move ' + l.ply).toLowerCase().includes(term));
      $('empty').hidden = !!list.length;
      $('exercise').hidden = !list.length;
      $('printSet').disabled = !list.length;
      $('printSet').textContent = 'Print selection (' + list.length + ')';
      $('jump').replaceChildren();
      list.forEach((l, i) => $('jump').add(new Option((i + 1) + ' / ' + list.length + ' · ' + data.games[l.game].game + ' · Move ' + l.ply, i)));
      if (list.length) show(0);
    }
    function draw(pos, mark, mode) {
      $('grid').innerHTML = C.diagram(pos, mark);
      $('grid').classList.toggle('active', !revealed);
      $('turn').textContent = pos.winner ? C.color(pos.winner) + ' wins' : C.color(pos.color) + ' to play';
      $('turn').classList.toggle('black', (pos.winner || pos.color) === R.BLACK);
      $('pairs').textContent = C.counts(pos);
      $('stones').textContent = 'White · ' + C.setup(pos, R.WHITE) + '\nBlack · ' + C.setup(pos, R.BLACK);
      $('practice').href = C.practice(data.board, base);
      $('continue').hidden = pos === base || !!pos.winner;
      $('continue').href = C.practice(data.board, pos);
      for (const b of $('stages').children) b.setAttribute('aria-pressed', String(b.id === mode));
    }
    function show(i) {
      index = i; current = list[i]; base = C.start(current); revealed = false;
      const game = data.games[current.game];
      $('jump').value = String(i);
      $('prev').disabled = i === 0; $('next').disabled = i === list.length - 1;
      $('which').textContent = 'Exercise ' + (i + 1) + ' of ' + list.length + '  /  Move ' + current.ply;
      $('question').textContent = C.question(current);
      $('prompt').textContent = C.prompt(current);
      $('source').textContent = C.describe(current, game);
      $('perspective').textContent = current.kind === 'finish' ? 'You play the opponent’s stones.' : 'You play your own stones.';
      $('answer').hidden = $('stages').hidden = true;
      $('attempt').hidden = false;
      $('coords').open = false;
      chosen.value = ''; note.textContent = '';
      draw(base); progress();
    }
    function reveal(tried) {
      revealed = true;
      if (!solved.has(current)) retry.add(current);
      const lines = C.explain(current);
      $('history').textContent = lines[0]; $('solution').textContent = lines[1];
      $('lesson').textContent = C.topics[current.kind][1];
      $('answerTitle').textContent = C.topics[current.kind][0] + ' · ' + current.answer;
      $('answer').hidden = $('stages').hidden = false;
      $('attempt').hidden = true;
      $('played').hidden = current.kind === 'finish';
      $('played').textContent = 'Played ' + current.played;
      const different = tried && tried !== current.answer;
      $('mine').hidden = !different;
      $('alternative').textContent = (different ? 'Example ' : 'Solution ') + current.answer;
      if (different) {
        $('mine').textContent = 'Yours ' + tried;
        $('mine').onclick = () => draw(C.play(base, tried), tried, 'mine');
        $('mine').onclick();
      } else draw(C.play(base, current.answer), current.answer, 'alternative');
      progress();
    }
    function pick() {
      const sq = R.parseSquare(chosen.value);
      const valid = sq && !R.at(base.board, ...sq);
      draw(base, valid ? R.squareName(...sq) : null);
      note.textContent = sq && !valid ? 'That intersection is occupied.' : '';
      note.className = '';
    }
    $('grid').onclick = event => {
      if (revealed) return;
      const sq = C.squareAt($('grid').querySelector('svg'), event);
      if (sq) { chosen.value = sq; pick(); }
    };
    chosen.oninput = pick;
    $('guess').onsubmit = event => {
      event.preventDefault();
      const result = C.check(current, chosen.value);
      note.textContent = (result.ok ? 'Correct. ' : '') + result.text;
      note.className = result.ok ? 'yes' : 'no';
      if (!result.valid) return;
      if (result.ok) {
        solved.add(current); retry.delete(current);
        reveal(R.squareName(...R.parseSquare(chosen.value)));
      } else if (!solved.has(current)) retry.add(current);
      progress();
    };
    $('reveal').onclick = () => { note.textContent = ''; reveal(); };
    $('try').onclick = () => { show(index); chosen.focus(); };
    $('before').onclick = () => draw(base, null, 'before');
    $('played').onclick = () => draw(C.play(base, current.played), current.played, 'played');
    $('alternative').onclick = () => draw(C.play(base, current.answer), current.answer, 'alternative');
    $('prev').onclick = () => show(index - 1);
    $('next').onclick = () => show(index + 1);
    $('jump').onchange = () => show(Number($('jump').value));
    $('topic').onchange = $('queue').onchange = filter;
    $('search').oninput = filter;
    $('reset').onclick = () => {
      $('topic').value = $('search').value = '';
      $('queue').value = 'all';
      filter();
    };
    let single = false;
    function preparePrint() {
      if (root.host?.hidden) return;
      if (!$('paper').childElementCount) $('paper').innerHTML = C.printPages(data, single && current ? [current] : list);
    }
    function finishPrint() { $('paper').replaceChildren(); single = false; }
    window.addEventListener('beforeprint', preparePrint);
    window.addEventListener('afterprint', finishPrint);
    function print(which) {
      single = which === 'one';
      $('paper').replaceChildren();
      preparePrint();
      window.print();
    }
    $('printOne').onclick = () => print('one');
    $('printSet').onclick = () => print('set');
    filter();
    return () => {
      window.removeEventListener('beforeprint', preparePrint);
      window.removeEventListener('afterprint', finishPrint);
    };
  }

  const shell = `<main>
    <header><div class="brand"><svg width="35" height="35" viewBox="0 0 36 36" aria-hidden="true">
      <path d="M6 30L30 6M6 6L30 30" stroke="#b48a4e"/><circle cx="6" cy="30" r="5" fill="#b95c38"/>
      <circle cx="18" cy="18" r="6" fill="#233f38"/><circle cx="30" cy="6" r="5" fill="#fffdf5" stroke="#233f38" stroke-width="2"/>
      </svg>Lapilli Stones</div>
      <div class="actions"><button id="back" hidden>← Back to review</button><button id="save" hidden>Download HTML</button>
        <button id="printSet">Print selection</button></div>
    </header>
    <div class="title"><div><h1>Coaching workbook</h1><p id="summary"></p></div>
      <div class="score"><span id="progress" role="status"></span><progress id="meter" aria-label="Exercises solved"></progress></div></div>
    <details id="strategy"><summary><strong>Your practice plan</strong><span id="focus"></span></summary>
      <p>Choose a topic to practice it. Topics are ranked by the number of positions, with recognition drills last. One decision can belong to only one topic. A missed win has priority.</p>
      <div id="plan"></div>
    </details>
    <nav aria-label="Exercise filters">
      <select id="topic" aria-label="Topic"><option value="">All topics</option></select>
      <select id="queue" aria-label="Practice list"><option value="all">All exercises</option><option value="retry">Retry list</option><option value="unsolved">Unsolved</option></select>
      <input type="search" id="search" placeholder="Find a game, player or date" aria-label="Search games, players, results or dates">
      <button id="reset">Reset filters</button>
    </nav>
    <p id="empty" hidden>No matches in this selection. Reveal an answer or miss a move to add it to your retry list. Reset the filters to see all exercises.</p>
    <section id="exercise">
      <div class="pager"><button id="prev">← Previous</button><select id="jump" aria-label="Go to exercise"></select><button id="next">Next →</button></div>
      <div class="spread">
        <div class="position">
          <div class="boardmeta"><b id="turn"></b><span id="pairs"></span></div>
          <div id="grid"></div>
          <div id="stages" hidden><button id="before">Before</button><button id="played"></button><button id="alternative"></button><button id="mine" hidden></button></div>
          <details id="coords"><summary>Stone coordinates for manual setup</summary><p id="stones"></p></details>
        </div>
        <div class="task">
          <div id="which" class="eyebrow"></div>
          <h2 id="question" aria-live="polite"></h2>
          <p id="source" class="source"></p>
          <div id="attempt">
            <p><b id="perspective"></b> <span id="prompt"></span></p>
            <form id="guess"><label for="move">Tap the board or enter a coordinate</label>
              <div class="entry"><input id="move" placeholder="e.g. K10" autocomplete="off" autocapitalize="characters" spellcheck="false">
              <button class="primary">Check move</button></div></form>
            <button id="reveal" class="text">Reveal answer</button>
          </div>
          <p id="note" role="status"></p>
          <div id="answer" hidden aria-live="polite">
            <h3 id="answerTitle"></h3><p id="history"></p><p id="solution"></p>
            <p id="lesson"></p><button class="text" id="try">Try again</button>
          </div>
          <div class="boardlinks"><a id="practice" target="_blank" rel="noopener noreferrer">Open in practice board ↗</a>
            <a id="continue" target="_blank" rel="noopener noreferrer" hidden>Continue from this move ↗</a>
            <small>Opens the starting position in a new tab. Play both sides and use Undo to compare replies.</small></div>
          <button class="text" id="printOne">Print this exercise / Save as PDF</button>
        </div>
      </div>
    </section>
    <footer>Move numbers count individual stones. The analysis checks immediate wins and short forced lines. A successful defense does not guarantee a later win. Progress lasts for this session. Printing includes answers.</footer>
  </main><div id="paper"></div>`;

  const css = `
    :root,:host{--ink:#183a33;--text:#283b34;--rust:#974526;--line:#d7d4c4;--paper:#faf8f0;--quiet:#59665c;--sans:system-ui,-apple-system,sans-serif}
    *{box-sizing:border-box}
    [hidden],#paper{display:none!important}
    body,:host{display:block;margin:0;background:var(--paper);color:var(--text);font:17px/1.5 Georgia,serif}
    main{max-width:1120px;margin:auto;padding:0 clamp(16px,4vw,52px) 36px}
    header,.title,.boardmeta,.pager,nav,.actions,.entry,#stages,.running,.brand{display:flex;align-items:center;justify-content:space-between;gap:12px}
    header{padding:20px 0;border-bottom:1px solid var(--line)}
    .brand,.eyebrow,.running{font:700 12px/1.4 var(--sans);letter-spacing:.15em;text-transform:uppercase;color:var(--rust)}
    .brand{color:var(--ink)}
    h1,h2,h3{font-weight:normal;line-height:1.1;color:var(--ink);margin:0;text-wrap:balance}
    h1{font-size:clamp(35px,5.5vw,56px);letter-spacing:-.04em}
    h2{font-size:clamp(28px,3.3vw,39px);letter-spacing:-.025em;margin:12px 0}
    h3{font-size:24px}
    p{margin:0 0 16px;overflow-wrap:anywhere}
    a,button,select,input,label,small,footer,.source,.boardmeta,.title p,.score,#coords,nav{font:500 14px/1.5 var(--sans)}
    a,button,select,summary{cursor:pointer}
    a,button.text{color:var(--ink);text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:4px}
    button,select,input{color:var(--ink);border-radius:7px;padding:9px 13px;border:1px solid #b9c1b3;background:#fffcf6;max-width:100%;min-width:0}
    button.text{border:none;background:none;padding:6px 0}
    button:hover:not(:disabled),select:hover{background:#e5ebde}
    button.primary,#stages button[aria-pressed=true]{background:var(--ink);color:white;border-color:var(--ink)}
    button.primary:hover{background:#33584d}
    button:disabled{opacity:.48;cursor:default}
    :focus-visible{outline:3px solid #ae551c;outline-offset:3px}
    .title{padding:24px 0;flex-wrap:wrap}
    .title p{margin:7px 0 0;color:var(--quiet)}
    .score{min-width:160px;text-align:right}
    progress{display:block;width:100%;accent-color:var(--ink);height:10px;margin-top:5px}
    #strategy{border:1px solid #d2d6c7;background:#edf0e5;border-radius:10px}
    #strategy summary{padding:14px 18px}
    #strategy summary strong{font-size:18px;font-weight:normal;color:var(--ink)}
    #focus{font:500 14px/1.5 var(--sans);padding-left:20px}
    #strategy p{font:14px/1.55 var(--sans);padding:0 18px}
    #plan{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(250px,100%),1fr));gap:10px;padding:0 15px 15px}
    #plan button{text-align:left;display:flex;flex-direction:column;gap:4px;padding:14px}
    #plan small,.source,footer,#coords,small{font-size:13px;color:var(--quiet)}
    nav{padding:18px 0;flex-wrap:wrap;gap:8px}
    nav input{flex:1;min-width:min(212px,100%)}
    #exercise{background:#fffdf7;border:1px solid var(--line);border-radius:14px;overflow:hidden}
    .pager{padding:12px 20px;border-bottom:1px solid var(--line)}
    #jump{text-align:center;background:transparent;border-color:transparent;text-overflow:ellipsis}
    .spread{display:grid;grid-template-columns:minmax(0,1.16fr) minmax(0,1fr);gap:clamp(24px,4vw,48px);padding:clamp(16px,3vw,32px)}
    .task{padding-top:4px}
    .boardmeta{font-size:13px;flex-wrap:wrap;gap:4px;padding-bottom:12px}
    #turn:before{content:'';display:inline-block;width:12px;height:12px;background:white;vertical-align:-2px;border-radius:50%;border:1px solid #5a5b51;margin-right:7px}
    #turn.black:before{background:#1d2424}
    #grid svg{width:100%;display:block;border-radius:8px;box-shadow:0 4px 10px #40260e18}
    #grid.active{cursor:crosshair;touch-action:manipulation}
    #coords{margin-top:14px}
    #stones{margin:8px 0;white-space:pre-line}
    #stages{gap:5px;margin-top:12px;flex-wrap:wrap}
    #stages button{font-size:13px;flex:1;padding:8px 3px}
    .entry{justify-content:flex-start;gap:8px;margin:6px 0}
    #move{width:7em;text-transform:uppercase;font-size:16px}
    .entry button{font-weight:600}
    .boardlinks{display:grid;gap:8px;margin:18px 0 12px;border-top:1px solid var(--line);padding-top:18px}
    .boardlinks a{font-weight:650}
    #note:empty{display:none}
    #note,#lesson{font:500 14px/1.55 var(--sans);background:#f3eee0;border-left:3px solid var(--rust);padding:10px 12px;margin:12px 0}
    #note.yes,#lesson{background:#e6efe4;border-color:#43775c}
    #answer h3{margin:15px 0 10px}
    footer{padding-top:18px}
    @media(max-width:740px){
      .spread{grid-template-columns:1fr;gap:18px}
      .task{display:contents}
      .task>*,.position{grid-column:1}
      .eyebrow,#question,#source{order:-1;margin:0}
      .position{max-width:480px;width:100%;justify-self:center}
      .score{width:100%;text-align:left}
      #focus{display:block;padding:4px 0 0}
      .pager{padding:10px;gap:5px}
      .pager button,.pager select,header button{font-size:13px;padding:8px;white-space:nowrap}
      header,.actions{flex-wrap:wrap}
      #attempt p,.boardlinks{margin:0 0 10px}
      .task .text{text-align:left}
      nav>*{flex-grow:1}
      #search{order:1;flex-basis:100%}
    }
    @page{size:auto;margin:14mm}
    @media print{
      main{display:none} #paper{display:block!important}
      body,:host{background:white;color:#171c18;font:11pt/1.35 Georgia,serif}
      .sheet{break-before:page;break-inside:avoid}
      .sheet:first-child{break-before:auto}
      .running{border-bottom:1pt solid #827661;padding-bottom:7pt;margin-bottom:12pt;font-size:9pt}
      .sheet h2{font-size:22pt;margin:8pt 0}
      .sheet h3{font-size:15pt;margin:12pt 0 3pt}
      .sheet h1{font-size:34pt;margin:20pt 0 10pt}
      .sheet p{margin:5pt 0;font-size:10.5pt}
      .sheet .source{font-size:9pt}
      .sheet svg{display:block;width:112mm;height:112mm;margin:9pt auto}
      .sheet a{font-size:10pt}
      .write{margin:14pt 0}
      .key{border-top:1pt dashed #827661;padding-top:10pt;margin-top:14pt}
      .key p{font-size:10pt}
      .cover h2{margin-top:22pt}
      .cover .key{margin-top:22pt}
    }
  `;

  function model(res, board) {
    const games = res.perGame.map(({ game, date, opponent, outcome, seat }) => ({ game, date, opponent, outcome, seat }));
    // Work on the player's decisions first, then recognition drills.
    const lessons = res.lessons.filter(l => l.kind !== 'finish').concat(res.lessons.filter(l => l.kind === 'finish'));
    return { subject: res.meName, games, board, lessons };
  }

  function build(res, engine, board) {
    const data = model(res, board);
    if (!data.lessons.length) throw new Error('There are no exercises for this selection.');
    // Never splice game metadata into executable code or HTML. A literal
    // closing script tag in a filename must remain inert in the saved file.
    const json = JSON.stringify(data).replace(/</g, '\\u003c');
    return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>Coaching workbook · Lapilli Stones</title>
<style>${css}</style></head><body>${shell}
<script id="lesson-data" type="application/json">${json}<\/script>
<script>
(${runWorkbook})(JSON.parse(document.getElementById('lesson-data').textContent),
  (${engine.createRules})(), ${engine.createReviewTactics}, ${createCoach});
<\/script></body></html>`;
  }

  // Render the same workbook inside the review page without a popup or a
  // network request. Keep progress until a new analysis replaces the report.
  function mount(host, res, engine, board, back, save) {
    const root = host.shadowRoot || host.attachShadow({ mode: 'open' });
    root.innerHTML = '<style>' + css + '</style>' + shell;
    for (const [id, action] of [['back', back], ['save', save]]) {
      const button = root.getElementById(id);
      button.hidden = false;
      button.onclick = action;
    }
    const dispose = runWorkbook(model(res, board), engine.createRules(), engine.createReviewTactics, createCoach, root);
    return () => { dispose(); root.replaceChildren(); };
  }

  const api = { build, mount, createCoach, model, css };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.LapilliWorkbook = api;
})();
