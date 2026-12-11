const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const { deflateRawSync } = require('node:zlib');
const R = require('../book/rules.js');

const blank = () => ({ board: R.emptyBoard(), caps: { 1: 0, 2: 0 } });
const square = (i) => R.squareName(Math.floor(i / R.SIZE), i % R.SIZE);
const put = (pos, name, color) => {
  const [r, c] = R.parseSquare(name); pos.board[r * R.SIZE + c] = color;
};
function record(moves, headers = '[Winner "First"]', opponent = 'Opponent') {
  return `[Lapilli "1"]\n[First "You"]\n[Second "${opponent}"]\n${headers}\n\n${moves}`;
}

// Independent replay oracle: collect captures before removing them, then scan
// whole lines. It deliberately does not call the production capture/win code.
function oracleMove(pos, point, color) {
  const board = pos.board.slice(), caps = { ...pos.caps };
  const [r, c] = point, foe = 3 - color, n = R.SIZE;
  assert.equal(board[r * n + c], 0, 'occupied intersection');
  board[r * n + c] = color;
  const inside = (a, b) => a >= 0 && a < n && b >= 0 && b < n;
  const taken = [];
  for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
    if (!dr && !dc) continue;
    if (inside(r + 3 * dr, c + 3 * dc) && board[(r + dr) * n + c + dc] === foe
        && board[(r + 2 * dr) * n + c + 2 * dc] === foe
        && board[(r + 3 * dr) * n + c + 3 * dc] === color)
      taken.push((r + dr) * n + c + dc, (r + 2 * dr) * n + c + 2 * dc);
  }
  for (const i of taken) board[i] = 0;
  caps[color] += taken.length / 2;
  let five = false;
  for (const [dr, dc] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
    let run = 0;
    for (let d = -n; d <= n; d++) {
      const a = r + d * dr, b = c + d * dc;
      if (inside(a, b) && board[a * n + b] === color) { if (++run >= 5) five = true; }
      else run = 0;
    }
  }
  return { board, caps, taken, winner: five || caps[color] >= 5 ? color : null,
    reason: five ? 'five' : caps[color] >= 5 ? 'captures' : null };
}
function oracleWins(pos, color) {
  const out = [];
  for (let i = 0; i < pos.board.length; i++) if (!pos.board[i]
      && oracleMove(pos, [Math.floor(i / R.SIZE), i % R.SIZE], color).winner === color) out.push(i);
  return out;
}
function oracleForks(pos, color) {
  const out = [];
  for (let i = 0; i < pos.board.length; i++) if (!pos.board[i]) {
    const after = oracleMove(pos, [Math.floor(i / R.SIZE), i % R.SIZE], color);
    if (!after.winner && oracleWins(after, color).length >= 2) out.push(i);
  }
  return out;
}
function oracleLost(pos, color) {
  if (!oracleWins(pos, 3 - color).length) return false;
  for (let i = 0; i < pos.board.length; i++) if (!pos.board[i]) {
    const after = oracleMove(pos, [Math.floor(i / R.SIZE), i % R.SIZE], color);
    if (after.winner === color || !oracleWins(after, 3 - color).length) return false;
  }
  return true;
}

// ZIP fixtures are generated with standard deflate, independently calculated
// CRCs, and controllable metadata. No external archive library is needed.
function checksum(bytes) {
  let value = 0xffffffff;
  for (const b of bytes) {
    value ^= b;
    for (let i = 0; i < 8; i++) value = value & 1 ? (value >>> 1) ^ 0xedb88320 : value >>> 1;
  }
  return (value ^ 0xffffffff) >>> 0;
}
function zip(files, options = {}) {
  const locals = [], centrals = [];
  let offset = 0;
  for (const { name, text } of files) {
    const filename = Buffer.from(name), bytes = Buffer.from(text);
    const method = options.method ?? 8, flags = options.descriptor ? 8 : 0;
    const compressed = method === 0 ? bytes : deflateRawSync(bytes);
    const crc = checksum(bytes), local = Buffer.alloc(30), central = Buffer.alloc(46);
    local.writeUInt32LE(0x04034b50); local.writeUInt16LE(20, 4);
    local.writeUInt16LE(flags, 6); local.writeUInt16LE(method, 8);
    if (!options.descriptor) {
      local.writeUInt32LE(crc, 14); local.writeUInt32LE(compressed.length, 18); local.writeUInt32LE(bytes.length, 22);
    }
    local.writeUInt16LE(filename.length, 26);
    let descriptor = Buffer.alloc(0);
    if (options.descriptor) {
      descriptor = Buffer.alloc(options.signature === false ? 12 : 16);
      const at = descriptor.length - 12;
      if (at) descriptor.writeUInt32LE(0x08074b50);
      descriptor.writeUInt32LE(crc, at); descriptor.writeUInt32LE(compressed.length, at + 4);
      descriptor.writeUInt32LE(bytes.length, at + 8);
    }
    central.writeUInt32LE(0x02014b50); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6);
    central.writeUInt16LE(flags, 8); central.writeUInt16LE(method, 10);
    central.writeUInt32LE(crc, 16); central.writeUInt32LE(compressed.length, 20); central.writeUInt32LE(bytes.length, 24);
    central.writeUInt16LE(filename.length, 28); central.writeUInt32LE(offset, 42);
    locals.push(local, filename, compressed, descriptor); centrals.push(central, filename);
    offset += local.length + filename.length + compressed.length + descriptor.length;
  }
  const directory = Buffer.concat(centrals), end = Buffer.alloc(22), comment = Buffer.from(options.comment || '');
  end.writeUInt32LE(0x06054b50); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16); end.writeUInt16LE(comment.length, 20);
  return Buffer.concat([...locals, directory, end, comment]);
}
const arrayBuffer = (buffer) => buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);

function uiHarness() {
  class Element {
    constructor(id) {
      this.id = id; this.listeners = {}; this.children = []; this.value = ''; this._html = ''; this.textContent = '';
      this.hidden = ['whoWrap', 'reportTools'].includes(id); this.disabled = id === 'run';
      this.classList = { add() {}, remove() {} };
    }
    addEventListener(name, callback) { this.listeners[name] = callback; }
    appendChild(el) { this.children.push(el); }
    set innerHTML(value) { this._html = value; if (!value) this.children = []; }
    get innerHTML() { return this._html; }
    click() { return this.listeners.click?.(); }
    remove() {}
  }
  const elements = {};
  for (const id of ['drop', 'file', 'loadMsg', 'whoWrap', 'who', 'run', 'report', 'printBtn', 'csvBtn', 'jsonBtn', 'reportTools',
                    'openBook', 'saveBook', 'bookSummary', 'bookHelp', 'practiceBoard'])
    elements[id] = new Element(id);
  elements.practiceBoard.href = 'https://example.org/book/board.html';
  const timers = [], downloads = [];
  const context = { require, module: { exports: {} }, console,
    document: { getElementById: (id) => elements[id], createElement: (tag) => new Element(tag), body: new Element('body') },
    window: { LapilliRules: R, LapilliWorkbook: require('../book/workbook.js'), print() {} },
    Blob, Response, TextDecoder, TextEncoder, DecompressionStream,
    URL: { createObjectURL: (blob) => { downloads.push(blob); return 'blob:test'; }, revokeObjectURL() {} },
    setTimeout: (callback) => timers.push(callback) };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../book/review.js'), 'utf8'), context);
  return { elements, timers, downloads, window: context.window,
    load(files) { elements.file.files = files; return elements.file.listeners.change(); },
    analyze() { elements.run.click(); timers.shift()(); } };
}

module.exports = { blank, square, put, record, oracleMove, oracleWins, oracleForks, oracleLost,
  zip, arrayBuffer, uiHarness };
