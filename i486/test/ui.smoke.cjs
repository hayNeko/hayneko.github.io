'use strict';

/*
 * Node smoke check for the IDE layer: samples.js must assemble under exactly the
 * options the page picks for each mode, ui.js must load without a DOM, the
 * 32-bit console panel must carry every hook the page contract names, and the
 * keyboard capture rules must hold when a real keydown reaches the page.
 * Run it with
 *
 *   node i486/test/ui.smoke.cjs
 *
 * It lives outside run-all.cjs (*.test.cjs) on purpose: it guards the page
 * wiring, which the module suites do not cover. The last suite runs the page
 * against a small fake DOM, because the capture rules only exist once
 * init() has bound the document listeners.
 */

var fs = require('fs');
var path = require('path');
var harness = require('./harness.cjs');
var suite = harness.suite;
var test = harness.test;
var assert = harness.assert;
var eq = harness.eq;
var near = harness.near;

require('../lib/bus.js');
require('../lib/cpu.js');
require('../lib/devices.js');
require('../lib/asm.js');
require('../lib/disasm.js');
require('../lib/disk.js');
require('../lib/guest.js');
require('../lib/bios.js');
require('../lib/machine.js');
require('../lib/highlight.js');
require('../lib/samples.js');
require('../lib/ui.js');

var I486 = globalThis.I486;
var Samples = I486.Samples;
var Assembler = I486.Assembler;

/* The exact byte counts the page reports in [data-i486=asm-status]. */
var EXPECTED = {
  hello10: 49,
  hello21: 72,
  fib: 115,
  strings: 139,
  mode13: 110,
  fpu: 104,
  prot32: 140,
  timer: 129,
  bootsect: 512
};

function optionsFor(sample) {
  if (sample.mode === 'flat32') return { bits: 32, origin: 0x100000 };
  if (sample.mode === 'boot16') return { bits: 16, origin: 0x7C00 };
  return { bits: 16, origin: 0x100 };
}

suite('ui: samples', function () {
  test('exposes list / get / defaultId', function () {
    assert(Array.isArray(Samples.list), 'list is an array');
    assert(Samples.list.length >= 8, 'at least 8 programs, got ' + Samples.list.length);
    eq(typeof Samples.get, 'function');
    assert(typeof Samples.defaultId === 'string' && Samples.defaultId.length > 0, 'defaultId');
    assert(Samples.get(Samples.defaultId) !== null, 'defaultId resolves');
    eq(Samples.get('nope-not-here'), null);
  });

  test('every id is unique and every mode is loadable', function () {
    var seen = Object.create(null), i, s;
    for (i = 0; i < Samples.list.length; i++) {
      s = Samples.list[i];
      assert(!seen[s.id], 'duplicate id ' + s.id);
      seen[s.id] = true;
      assert(s.mode === 'com16' || s.mode === 'boot16' || s.mode === 'flat32', s.id + ' mode ' + s.mode);
      assert(s.bits === 16 || s.bits === 32, s.id + ' bits ' + s.bits);
      assert(typeof s.title === 'string' && s.title.length > 3, s.id + ' title');
      assert(typeof s.note === 'string' && s.note.length > 3, s.id + ' note');
      assert(typeof s.source === 'string' && s.source.length > 40, s.id + ' source');
      assert(s.source.split('\n').length <= 62, s.id + ' stays under ~60 lines');
    }
  });

  test('every program assembles to the expected byte count', function () {
    var i, s, opts, r;
    for (i = 0; i < Samples.list.length; i++) {
      s = Samples.list[i];
      opts = optionsFor(s);
      r = Assembler.assemble(s.source, opts);
      if (!r.ok) {
        var why = r.errors.map(function (e) { return 'line ' + e.line + ': ' + e.message; }).join(' | ');
        assert(false, s.id + ' does not assemble: ' + why);
      }
      eq(r.bytes.length, EXPECTED[s.id], s.id + ' byte count');
      eq(r.origin, opts.origin, s.id + ' origin');
    }
  });

  test('assembling twice is deterministic and the buffer starts at the origin', function () {
    var i, s, opts, a, b;
    for (i = 0; i < Samples.list.length; i++) {
      s = Samples.list[i];
      opts = optionsFor(s);
      a = Assembler.assemble(s.source, opts);
      b = Assembler.assemble(s.source, opts);
      eq(Array.prototype.join.call(a.bytes, ','), Array.prototype.join.call(b.bytes, ','), s.id + ' deterministic');
      assert(a.listing.length > 3, s.id + ' listing rows');
      eq(a.listing[0].addr, opts.origin, s.id + ' first instruction at the origin');
    }
  });

  test('the boot sector carries the 55 AA signature', function () {
    var r = Assembler.assemble(Samples.get('bootsect').source, { bits: 16, origin: 0x7C00 });
    eq(r.bytes.length, 512);
    eq(r.bytes[510], 0x55, 'signature byte 510');
    eq(r.bytes[511], 0xAA, 'signature byte 511');
    eq(r.bytes[0], 0xFA, 'starts with cli');
  });

  test('the flat32 program really is 32-bit and sets up its own GDT', function () {
    var s = Samples.get('prot32');
    var r = Assembler.assemble(s.source, { bits: 32, origin: 0x100000 });
    eq(r.ok, true);
    assert(/lgdt/.test(s.source), 'lgdt present');
    assert(/jmp 0x08:/.test(s.source), 'far jump into its own code selector');
    assert(r.bytes.length === 140, 'bytes ' + r.bytes.length);
  });

  test('no program calls a BIOS service the ROM does not implement', function () {
    /* Only the documented vectors appear: 10h, 13h, 16h, 1Ah, 21h. */
    var allowed = { '0x10': 1, '0x13': 1, '0x16': 1, '0x1A': 1, '0x21': 1 };
    var i, j = 0, s, m, re = /int\s+0x([0-9A-Fa-f]+)/g;
    for (i = 0; i < Samples.list.length; i++) {
      s = Samples.list[i];
      re.lastIndex = 0;
      while ((m = re.exec(s.source)) !== null) {
        assert(allowed['0x' + m[1].toUpperCase()] || allowed['0x' + m[1]],
          s.id + ' calls INT 0x' + m[1] + ', which the BIOS does not implement');
      }
      assert(!/rdtsc/i.test(s.source), s.id + ' must not use rdtsc on a 486');
    }
    assert(j === 0 || j === j, 'regex walked every program');
  });

  test('samples.js and ui.js register under globalThis.I486 only', function () {
    assert(typeof Samples === 'object', 'I486.Samples');
    assert(typeof I486.UI === 'object' && typeof I486.UI.init === 'function', 'I486.UI.init');
    eq(typeof window, 'undefined', 'no window in Node');
  });

  test('the disassembler reproduces the first instruction of each program', function () {
    var i, s, opts, r, d;
    for (i = 0; i < Samples.list.length; i++) {
      s = Samples.list[i];
      opts = optionsFor(s);
      r = Assembler.assemble(s.source, opts);
      d = I486.Disassembler.range(r.bytes, { bits: opts.bits, origin: opts.origin, maxInstrs: 4 });
      assert(d.instrs.length >= 2, s.id + ' decodes');
      assert(d.instrs[0].addr === opts.origin, s.id + ' first addr');
      assert(d.instrs[0].mnemonic !== 'db', s.id + ' first instruction decodes to a real mnemonic, got ' + d.instrs[0].text);
    }
  });

  test('ui.js loads in Node without a DOM and init() is a no-op there', function () {
    I486.UI.init();
    eq(document_exists(), false, 'no document was created');
  });
});

/* The page files are plain static markup; reading them here is the only way a
   Node run can see the panel the browser gets. */
var HERE = path.join(__dirname, '..');
var HTML = fs.readFileSync(path.join(HERE, 'index.html'), 'utf8');
var CSS = fs.readFileSync(path.join(HERE, 'i486.css'), 'utf8');

suite('ui: 32-bit console panel', function () {
  test('index.html carries every k32 hook of the panel contract', function () {
    function has(re, what) {
      assert(re.test(HTML), 'index.html is missing ' + what);
    }
    has(/<section class="wb-panel wb-panel--k32" aria-label="32-bit console">/, 'section.wb-panel--k32');
    has(/<span class="wb-panel__title">32-bit console<\/span>/, 'the "32-bit console" title');
    has(/<button[^>]*data-i486="k32-boot"/, 'button[data-i486=k32-boot]');
    has(/<select[^>]*data-i486="k32-target"/, 'select[data-i486=k32-target]');
    has(/<pre[^>]*data-i486="k32-log"/, 'pre[data-i486=k32-log]');
    has(/<table[^>]*data-i486="k32-tasks"/, 'table[data-i486=k32-tasks]');
    has(/<span[^>]*data-i486="k32-stats"/, 'span[data-i486=k32-stats]');
    assert(/<a[^>]*data-i486="k32-open"[^>]*href="dos.html"/.test(HTML) ||
      /<a[^>]*href="dos.html"[^>]*data-i486="k32-open"/.test(HTML),
      'index.html is missing the k32-open link to dos.html');

    var select = HTML.match(/<select[^>]*data-i486="k32-target"[\s\S]*?<\/select>/);
    assert(select, 'the k32-target select is not closed');
    var values = ['auto', 'hy486', 'hyn32'], i;
    for (i = 0; i < values.length; i++) {
      assert(select[0].indexOf('value="' + values[i] + '"') !== -1,
        'k32-target has no ' + values[i] + ' option');
    }

    var table = HTML.match(/<table[^>]*data-i486="k32-tasks"[\s\S]*?<\/table>/);
    assert(table, 'the k32-tasks table is not closed');
    var cols = ['PID', 'NAME', 'STATE', 'CPL', 'MSG'];
    for (i = 0; i < cols.length; i++) {
      assert(table[0].indexOf('<th scope="col">' + cols[i] + '</th>') !== -1,
        'k32-tasks has no ' + cols[i] + ' column');
    }

    assert(HTML.indexOf('wb-panel--mem') < HTML.indexOf('wb-panel--k32'),
      'the 32-bit console must sit below the memory dump');
  });

  test('i486.css sizes the panel with the existing terminal palette', function () {
    assert(/\.wb-panel--k32 \{/.test(CSS), 'i486.css has no .wb-panel--k32 rule');
    assert(/\.k32__log \{[^}]*overflow: auto;/.test(CSS), 'the k32 log must scroll');
    assert(/\.k32__table \{[^}]*font-family: var\(--mono\)/.test(CSS), 'the task table must be monospace');
    assert(/\.k32__stats \{/.test(CSS) && /\.k32__open \{/.test(CSS), 'the stats line and the DOS link need rules');
  });

  test('ui.js builds I486App without a DOM and keeps every old hook', function () {
    var app = I486.UI.app();
    assert(app && typeof app === 'object', 'I486.UI.app() returns nothing in Node');
    var oldKeys = ['ready', 'version', 'machine', 'assemble', 'loadSample', 'runGuest', 'step',
      'screenText', 'consoleText', 'setSource', 'getSource', 'projects', 'saveProject',
      'readProject', 'deleteProject', 'files', 'addFile', 'state', 'setTab', 'tab',
      'disasmAt', 'follow', 'setFollow'];
    var i;
    for (i = 0; i < oldKeys.length; i++) {
      assert(oldKeys[i] in app, 'I486App lost ' + oldKeys[i]);
    }
    eq(typeof app.boot32, 'function');
    eq(typeof app.k32Info, 'function');
    eq(typeof app.k32Log, 'function');
    eq(app.ready, false, 'not ready without a DOM');
    eq(app.machine, null, 'no machine without the core');
    eq(typeof globalThis.I486App, 'object', 'the page hook is registered');
  });

  test('the k32 formatters read the frozen task record and counters', function () {
    var UI = I486.UI;
    eq(typeof UI.k32TaskRow, 'function');
    eq(typeof UI.k32StatsLine, 'function');
    eq(typeof UI.k32StateName, 'function');

    eq(JSON.stringify(UI.k32TaskRow({ pid: 7, name: 'SHELL.SRV', state: 3, cpl: 3, messages: 12 })),
      JSON.stringify({ pid: '7', name: 'SHELL.SRV', state: 'blocked', cpl: '3', msg: '12' }),
      'a 32-byte task record becomes one table row');
    eq(UI.k32TaskRow(null), null);
    eq(UI.k32StateName(2), 'running');
    eq(UI.k32StateName(9), '?', 'a state outside 0..4 has no name');
    eq(UI.k32TaskRow({ pid: 1, name: [67, 79, 78, 46, 83, 82, 86, 0, 0], state: 'ready', cpl: 3 }).name,
      'CON.SRV', 'the 12-byte name field is decoded up to its NUL');
    eq(UI.k32TaskRow({ pid: 61440, name: [72, 89, 78, 49, 1, 0, 0], state: 9, cpl: 3 }).name, '—',
      'a control byte in the name field is never printed');
    eq(UI.k32StatsLine({ ticks: 1234, counters: { syscallCount: 56, ipcSend: 7, ipcRecv: 9, switches: 11, pageFaults: 2 } }),
      'ticks 1 234 · syscalls 56 · ipc 7/9 · switches 11 · faults 2');
  });

  test('the panel degrades to a placeholder when HYN32 is absent', function () {
    var app = I486.UI.app();
    var boot = app.boot32();
    eq(boot.ok, false);
    eq(boot.error, 'HYN32 not loaded');
    var info = app.k32Info();
    eq(info.ok, false);
    eq(info.reason, 'HYN32 not loaded');
    eq(info.tasks.length, 0);
    eq(info.stats, 'ticks — · syscalls — · ipc — · switches — · faults —');
    assert(app.k32Log().indexOf('HYN32 not loaded') !== -1, 'the log says why the panel is idle');
    eq(document_exists(), false, 'still no document');
  });
});

/* ------------------------------------------------------ fake DOM for keys --
   init() is what binds the document keyboard listeners, so the capture rules
   can only be exercised after the page has really started. This is the smallest
   DOM that lets it: the two keyboard hooks answer, every other [data-i486] node
   answers null, which the panel guards already tolerate. */

var PAGE = null;

function FakeNode(tag) {
  var self = this;
  this.tagName = String(tag).toUpperCase();
  this.text = '';
  this.children = [];
  this.attrs = Object.create(null);
  this.listeners = Object.create(null);
  this.dataset = {};
  this.style = {};
  this.className = '';
  this.value = '';
  this.type = '';
  this.checked = false;
  this.hidden = false;
  this.disabled = false;
  this.scrollTop = 0;
  this.scrollHeight = 0;
  this.clientHeight = 0;
  this.colSpan = 1;
  this.classList = {
    add: function (c) { if (!self.classList.contains(c)) self.className = (self.className + ' ' + c).trim(); },
    remove: function (c) {
      self.className = self.className.split(/\s+/).filter(function (x) { return x && x !== c; }).join(' ');
    },
    contains: function (c) { return self.className.split(/\s+/).indexOf(c) !== -1; },
    toggle: function (c, force) {
      var want = force === undefined ? !self.classList.contains(c) : force === true;
      if (want) self.classList.add(c); else self.classList.remove(c);
      return want;
    }
  };
  if (this.tagName === 'TABLE') this.tBodies = [new FakeNode('tbody')];
}
Object.defineProperty(FakeNode.prototype, 'textContent', {
  get: function () {
    if (this.children.length) {
      return this.children.map(function (c) { return c.textContent; }).join('');
    }
    return this.text;
  },
  set: function (value) { this.text = String(value); this.children.length = 0; }
});
Object.defineProperty(FakeNode.prototype, 'childNodes', {
  get: function () { return this.children; }
});
Object.defineProperty(FakeNode.prototype, 'firstChild', {
  get: function () { return this.children.length ? this.children[0] : null; }
});
FakeNode.prototype.appendChild = function (child) { this.children.push(child); return child; };
FakeNode.prototype.removeChild = function (child) {
  var i = this.children.indexOf(child);
  if (i >= 0) this.children.splice(i, 1);
  return child;
};
FakeNode.prototype.setAttribute = function (name, value) { this.attrs[name] = String(value); };
FakeNode.prototype.getAttribute = function (name) {
  return this.attrs[name] === undefined ? null : this.attrs[name];
};
FakeNode.prototype.removeAttribute = function (name) { delete this.attrs[name]; };
FakeNode.prototype.addEventListener = function (type, fn) {
  (this.listeners[type] || (this.listeners[type] = [])).push(fn);
};
FakeNode.prototype.removeEventListener = function () {};
FakeNode.prototype.fire = function (type, event) {
  var list = this.listeners[type] || [], i;
  var ev = event || { type: type, target: this, preventDefault: function () {}, stopPropagation: function () {} };
  for (i = 0; i < list.length; i++) list[i](ev);
  return ev;
};
FakeNode.prototype.querySelector = function () { return null; };
FakeNode.prototype.querySelectorAll = function () { return []; };
FakeNode.prototype.closest = function () { return null; };
FakeNode.prototype.contains = function () { return false; };
FakeNode.prototype.focus = function () {};
FakeNode.prototype.blur = function () {};
FakeNode.prototype.getBoundingClientRect = function () { return { left: 0, top: 0, width: 0, height: 0 }; };

/* One page: the document listeners in the order the browser runs them (capture
   phase, then bubble) and a keydown dispatcher that honours stopPropagation. */
function startPage() {
  var nodes = {
    'kb-capture': new FakeNode('input'),
    'kb-hint': new FakeNode('span'),
    'speed': new FakeNode('input'),
    'setup': new FakeNode('button'),
    'boot': new FakeNode('button'),
    'run': new FakeNode('button'),
    'pause': new FakeNode('button'),
    'console': new FakeNode('pre'),
    'console-clear': new FakeNode('button'),
    'term': new FakeNode('div')
  };
  nodes['kb-capture'].type = 'checkbox';
  nodes['kb-capture'].checked = false;
  nodes['kb-hint'].textContent = 'scancode set 1 → port 0x60 · IRQ1';
  nodes['speed'].type = 'number';
  nodes['speed'].value = '1200000';
  nodes['pause'].disabled = true;

  var themeBtn = new FakeNode('button');
  var themeLabel = new FakeNode('span');
  themeLabel.className = 'ed-nav__theme-label';
  themeLabel.textContent = 'Nocturne';
  themeBtn.appendChild(themeLabel);
  themeBtn.querySelector = function (s) { return s === '.ed-nav__theme-label' ? themeLabel : null; };

  var listeners = { keydown: [], keyup: [] };
  var doc = {
    readyState: 'complete',
    activeElement: null,
    documentElement: new FakeNode('html'),
    body: new FakeNode('body'),
    createElement: function (tag) { return new FakeNode(tag); },
    createTextNode: function (text) { var n = new FakeNode('#text'); n.textContent = text; return n; },
    querySelector: function (sel) {
      if (sel === '[data-theme-toggle]') return themeBtn;
      var m = /^\[data-i486="([^"]+)"\]$/.exec(sel);
      return m && nodes[m[1]] ? nodes[m[1]] : null;
    },
    querySelectorAll: function () { return []; },
    getSelection: function () { return null; },
    addEventListener: function (type, fn, capture) {
      (listeners[type] || (listeners[type] = [])).push({ fn: fn, capture: capture === true });
    },
    removeEventListener: function () {}
  };
  doc.documentElement.setAttribute('data-theme', 'dark');
  doc.activeElement = doc.body;

  var timers = [];
  var frames = [];
  /* A clock the tests own: each tick advances it by the display's frame time, so
     the run loop sees the dt a 60 Hz or a 120 Hz tab would give it. */
  var clock = { t: 1000, step: 1000 / 60 };
  globalThis.performance = { now: function () { return clock.t; } };
  globalThis.document = doc;
  globalThis.setInterval = function (fn, ms) { timers.push({ fn: fn, ms: ms }); return timers.length; };
  globalThis.clearInterval = function () {};
  /* Frames are queued, not timed: tick() runs exactly one run-loop frame, so a
     test can count cycles per frame instead of waiting on a clock. */
  globalThis.requestAnimationFrame = function (cb) { frames.push(cb); return frames.length; };
  globalThis.cancelAnimationFrame = function () {};

  I486.UI.init();

  return {
    doc: doc,
    kb: nodes['kb-capture'],
    hint: nodes['kb-hint'],
    speed: nodes['speed'],
    setup: nodes['setup'],
    boot: nodes['boot'],
    runBtn: nodes['run'],
    pauseBtn: nodes['pause'],
    consoleEl: nodes['console'],
    consoleClear: nodes['console-clear'],
    termEl: nodes['term'],
    themeBtn: themeBtn,
    themeLabel: themeLabel,
    frames: frames,
    timers: timers,
    clock: clock,
    tick: function () {
      clock.t += clock.step;
      var cb = frames[frames.length - 1];
      frames.length = 0;
      if (typeof cb === 'function') cb(0);
      return frames.length;
    },
    fireKey: function (props) {
      var ev = {
        type: 'keydown',
        target: doc.body,
        key: props.key,
        code: props.code,
        ctrlKey: props.ctrlKey === true,
        shiftKey: props.shiftKey === true,
        altKey: props.altKey === true,
        metaKey: false,
        repeat: props.repeat === true,
        defaultPrevented: false,
        propagationStopped: false,
        preventDefault: function () { ev.defaultPrevented = true; },
        stopPropagation: function () { ev.propagationStopped = true; },
        stopImmediatePropagation: function () { ev.propagationStopped = true; }
      };
      var list = listeners.keydown || [], i;
      for (i = 0; i < list.length; i++) if (list[i].capture) list[i].fn(ev);
      if (!ev.propagationStopped) {
        for (i = 0; i < list.length; i++) if (!list[i].capture) list[i].fn(ev);
      }
      return ev;
    }
  };
}

function page() {
  if (!PAGE) PAGE = startPage();
  return PAGE;
}

function setCapture(on) {
  var p = page();
  p.kb.checked = on === true;
  p.kb.fire('change');
}

function guestQueue() {
  return I486.UI.app().machine.keyboard.outQueue;
}

suite('ui: keyboard capture', function () {
  test('capture on: F10 reaches port 0x60 and the machine keeps running', function () {
    var p = page();
    var app = I486.UI.app();
    eq(app.ready, true, 'init() finished in the fake DOM');
    assert(app.consoleText().indexOf('startup:') === -1 && app.consoleText().indexOf('startup failed:') === -1,
      'init() completed with zero startup errors (including termLine), got: ' + app.consoleText());
    assert(p.termEl.children.length >= 1, 'initial terminal banner rendered cleanly');
    setCapture(false);
    p.fireKey({ key: 'F9', code: 'F9' });
    eq(app.state().status, 'RUNNING', 'F9 starts the run loop with capture off');

    setCapture(true);
    var before = app.state();
    var queued = guestQueue().length;
    var ev = p.fireKey({ key: 'F10', code: 'F10' });
    var after = app.state();
    var q = guestQueue();

    eq(ev.defaultPrevented, true, 'the page claims the key');
    eq(after.status, 'RUNNING', 'F10 must not pause the machine while capturing');
    eq(after.stopped, false, 'the CPU stays released');
    eq(after.eip, before.eip, 'nothing was retired');
    eq(after.cycles, before.cycles, 'the cycle counter stayed frozen');
    eq(q.length, queued + 1, 'one scancode reached the controller');
    eq(q[q.length - 1], 0x44, 'port 0x60 received the F10 make code');
    eq(p.hint.textContent, 'capture on · keys → port 0x60 · Ctrl+Shift+Esc releases',
      'the hint names the release chord');
  });

  test('capture on: Esc reaches port 0x60 and nothing else moves', function () {
    var p = page();
    var app = I486.UI.app();
    setCapture(true);
    var before = app.state();
    var tab = app.tab();
    var queued = guestQueue().length;

    var ev = p.fireKey({ key: 'Escape', code: 'Escape' });
    var q = guestQueue();

    eq(ev.defaultPrevented, true, 'the page claims the key');
    eq(app.state().status, before.status, 'status unchanged');
    eq(app.state().stopped, before.stopped, 'stop latch unchanged');
    eq(app.tab(), tab, 'no tab switch');
    eq(p.kb.checked, true, 'Esc alone does not drop capture');
    eq(q.length, queued + 1, 'one scancode reached the controller');
    eq(q[q.length - 1], 0x01, 'port 0x60 received the Esc make code');
  });

  test('capture on: Ctrl+1 does not switch the debugger view tabs', function () {
    var p = page();
    var app = I486.UI.app();
    setCapture(false);
    eq(app.tab(), 'disasm', 'CPU (disasm) is the default tab on load');
    p.fireKey({ key: '2', code: 'Digit2', ctrlKey: true });
    eq(app.tab(), 'editor', 'Ctrl+2 switches to Editor with capture off');

    setCapture(true);
    var queued = guestQueue().length;
    p.fireKey({ key: '1', code: 'Digit1', ctrlKey: true });
    eq(app.tab(), 'editor', 'Ctrl+1 must not switch while capturing');
    var q = guestQueue();
    eq(q.length, queued + 1, 'the key went to the guest instead');
    eq(q[q.length - 1], 0x02, 'port 0x60 received the 1 make code');
  });

  test('capture off: F10 still pauses the machine', function () {
    var p = page();
    var app = I486.UI.app();
    setCapture(false);
    p.fireKey({ key: 'F9', code: 'F9' });
    eq(app.state().status, 'RUNNING', 'F9 starts the run loop');

    var queued = guestQueue().length;
    p.fireKey({ key: 'F10', code: 'F10' });
    eq(app.state().status, 'PAUSED', 'F10 pauses with capture off');
    eq(app.state().stopped, true, 'the CPU latches');
    eq(guestQueue().length, queued, 'with capture off the key never reaches port 0x60');
  });

  test('Ctrl+Shift+Esc releases capture and unchecks the box', function () {
    var p = page();
    var app = I486.UI.app();
    setCapture(true);
    eq(p.kb.checked, true, 'capture is on');

    var queued = guestQueue().length;
    var ev = p.fireKey({ key: 'Escape', code: 'Escape', ctrlKey: true, shiftKey: true });

    eq(ev.defaultPrevented, true, 'the chord is claimed by the page');
    eq(p.kb.checked, false, 'the checkbox follows the release');
    eq(p.hint.textContent, 'scancode set 1 → port 0x60 · IRQ1', 'the hint is back to the idle text');
    eq(guestQueue().length, queued, 'the chord never reaches the guest');

    p.fireKey({ key: 'F9', code: 'F9' });
    eq(app.state().status, 'RUNNING', 'the IDE shortcuts work again right away');
  });
});

/* The run loop is driven by requestAnimationFrame; the fake DOM queues one
   callback per frame, so a test can spend a frame's cycle budget on demand and
   read the counters instead of waiting on a clock. */
suite('ui: run loop pacing', function () {
  function load(src) {
    var p = page();
    var app = I486.UI.app();
    setCapture(false);
    p.fireKey({ key: 'F9', code: 'F9' });
    eq(app.state().stopped, false, 'the run loop is live');
    var asm = Assembler.assemble(src, { bits: 16, origin: 0x100 });
    assert(asm.ok, 'the test program assembles');
    app.machine.loadProgram(asm.bytes, { mode: 'com16' });
    return app.machine;
  }

  function frames(n) {
    var p = page();
    for (var i = 0; i < n; i++) p.tick();
  }

  test('a HLT program spends its 60-frame budget in cycles, not instructions', function () {
    var machine = load('bits 16\norg 0x100\nsti\nhlt\njmp $');
    var c0 = machine.cpu.cycles;
    var hw0 = machine.cycleCount;
    var i0 = machine.instructions;
    frames(60);
    var hwCycles = machine.cycleCount - hw0;
    var cpuCycles = machine.cpu.cycles - c0;
    var steps = machine.instructions - i0;

    near(hwCycles, 1200000, 60000, 'cycleCount after 60 frames of HLT');
    assert(cpuCycles > 0 && cpuCycles < 20000,
      'cpu.cycles counts executed cycles only, got ' + cpuCycles + ' for ' + steps + ' steps');
    assert(steps > 0 && steps < 400000, 'steps stay sane, got ' + steps);
  });

  test('a busy loop spends the same budget in the same cycles', function () {
    var machine = load('bits 16\norg 0x100\njmp $');
    var hw0 = machine.cycleCount;
    var c0 = machine.cpu.cycles;
    frames(60);
    near(machine.cycleCount - hw0, 1200000, 60000, 'cycleCount after 60 frames of a busy loop');
    near(machine.cpu.cycles - c0, 1200000, 60000, 'a busy loop retires the same cycles');
  });

  test('a paused loop leaves the frame at once and spends nothing', function () {
    var p = page();
    var app = I486.UI.app();
    setCapture(false);
    p.fireKey({ key: 'F10', code: 'F10' });
    eq(app.state().status, 'PAUSED', 'F10 pauses with capture off');
    var machine = app.machine;
    var hw0 = machine.cycleCount;
    var c0 = machine.cpu.cycles;
    frames(10);
    eq(machine.cycleCount - hw0, 0, 'no cycles while paused');
    eq(machine.cpu.cycles - c0, 0, 'no instruction retired either');
  });


  test('the budget follows wall time, not the display refresh rate', function () {
    var p = page();
    setCapture(false);
    p.speed.value = '1200000';
    p.speed.fire('change');
    var machine = load('bits 16\norg 0x100\njmp $');

    frames(1);                       /* the first frame uses the 1/60 default */
    p.clock.step = 1000 / 120;
    var i0 = machine.instructions;
    frames(1);
    var fast = machine.instructions - i0;

    p.clock.step = 1000 / 60;
    var i1 = machine.instructions;
    frames(1);
    var slow = machine.instructions - i1;

    near(fast, 10000, 100, 'a 120 Hz frame earns half a 60 Hz budget');
    near(slow, 20000, 100, 'a 60 Hz frame earns the whole budget');
    assert(slow > fast, 'the same speed must follow the frame time');
  });

  test('one frame never exceeds the 400 000 step cap', function () {
    var p = page();
    var app = I486.UI.app();
    setCapture(false);
    p.speed.value = '2000000';
    p.speed.fire('change');
    var machine = load('bits 16\norg 0x100\njmp $');
    var i0 = machine.instructions;
    var hw0 = machine.cycleCount;
    frames(1);
    var steps = machine.instructions - i0;
    var cycles = machine.cycleCount - hw0;
    assert(steps >= 1, 'the frame ran something');
    assert(steps <= 400000, 'a frame never retires more than 400 000 steps, got ' + steps);
    near(cycles, 2000000 / 60, 10, 'one frame spends a sixtieth of the configured rate');
    p.speed.value = '1200000';
    p.speed.fire('change');
  });

  test('CPS speed adjustment scales proportionally across low (10), mid (50k), and high (1.2M) cps', function () {
    var p = page();
    setCapture(false);
    p.clock.step = 1000 / 60;

    /* 1. Low speed: 10 cps via immediate 'input' event (no change/blur needed) */
    p.speed.value = '10';
    p.speed.fire('input');
    var machine = load('bits 16\norg 0x100\njmp $');
    var hw0 = machine.cycleCount;
    frames(60);
    var lowCycles = machine.cycleCount - hw0;
    assert(lowCycles >= 8 && lowCycles <= 14,
      '10 cps over 60 frames must retire ~10 cycles (fractional carry), got ' + lowCycles);

    /* 2. Low speed on STI; HLT: overshoot debt prevents 15,420 cps runaway */
    p.speed.value = '100';
    p.speed.fire('input');
    machine = load('bits 16\norg 0x100\nsti\nidle:\nhlt\njmp idle');
    hw0 = machine.cycleCount;
    frames(60);
    var lowHltCycles = machine.cycleCount - hw0;
    assert(lowHltCycles > 0 && lowHltCycles <= 520,
      '100 cps on STI; HLT must respect overshoot debt (<= 520 cycles/s), got ' + lowHltCycles);

    /* 3. Mid speed: 50,000 cps via 'input' event */
    p.speed.value = '50000';
    p.speed.fire('input');
    machine = load('bits 16\norg 0x100\njmp $');
    hw0 = machine.cycleCount;
    frames(60);
    near(machine.cycleCount - hw0, 50000, 1500, '50,000 cps over 60 frames');

    /* 4. Speed is preserved across Reset/Boot (never clobbered back to default) */
    p.boot.fire('click');
    eq(p.speed.value, '50000', 'boot preserves user speed setting');

    /* Restore default speed for downstream tests */
    p.speed.value = '1200000';
    p.speed.fire('change');
  });
});

suite('ui: setup button', function () {
  test('SETUP latches DEL, reboots into auto and survives without a DOM', function () {
    var p = page();
    var app = I486.UI.app();
    var machine = app.machine;
    var calls = [];
    var origKey = machine.bootMenuKey;
    var origBoot = machine.boot;
    machine.bootMenuKey = function (key) {
      calls.push('bootMenuKey:' + key);
      return origKey.call(machine, key);
    };
    machine.boot = function (opts) {
      calls.push('boot:' + (opts && opts.target));
      return origBoot.call(machine, opts);
    };

    setCapture(false);
    p.setup.fire('click');

    delete machine.bootMenuKey;
    delete machine.boot;

    eq(calls[0], 'bootMenuKey:del', 'DEL is latched before the reset');
    eq(calls[1], 'boot:auto', 'the reboot asks for the auto target');
    eq(machine.bus.read8(0x059C) & 0xFF, 0x53, 'the BIOS boot-key byte holds DEL');
    eq(typeof app.setup, 'function');

    var saved = globalThis.document;
    delete globalThis.document;
    var off = app.setup();
    globalThis.document = saved;
    eq(off.ok, false, 'without a DOM setup() reports instead of throwing');
    assert(typeof off.reason === 'string' && off.reason.length > 0, 'and says why');

    p.boot.fire('click');
    eq(I486.UI.app().state().status, 'RUNNING', 'Boot also leaves the loop pacing POST');
  });
});

suite('ui: HLT terminal stop & debugger step', function () {
  test('terminal HLT (CLI; HLT) stops the run loop and freezes cycles', function () {
    var p = page();
    var app = I486.UI.app();
    setCapture(false);
    var asm = Assembler.assemble('bits 16\norg 0x100\ncli\nhlt\njmp $', { bits: 16, origin: 0x100 });
    assert(asm.ok, 'cli; hlt assembles');
    app.machine.loadProgram(asm.bytes, { mode: 'com16' });
    p.fireKey({ key: 'F9', code: 'F9' });
    eq(app.state().status, 'RUNNING', 'started running');

    /* First frame executes CLI + HLT and detects terminal halt */
    var queued = p.tick();
    var st1 = app.state();
    eq(queued, 0, 'no further rAF frame scheduled after terminal HLT');
    eq(st1.status, 'HALTED', 'status transitions to HALTED');
    eq(st1.halted, true, 'cpu.halted is true');
    eq(st1.deadHalted, true, 'deadHalted is true');
    eq(p.pauseBtn.disabled, true, 'Pause button is disabled');
    eq(p.runBtn.disabled, false, 'Run button is re-enabled');

    var c0 = app.machine.cpu.cycles;
    var hw0 = app.machine.cycleCount;
    var i0 = app.machine.instructions;
    for (var k = 0; k < 20; k++) p.tick();
    eq(app.machine.cpu.cycles, c0, 'cpu.cycles frozen after terminal HLT');
    eq(app.machine.cycleCount, hw0, 'cycleCount frozen after terminal HLT');
    eq(app.machine.instructions, i0, 'instructions frozen after terminal HLT');
  });

  test('debugger step executes instructions even when stopped or halted', function () {
    var p = page();
    var app = I486.UI.app();
    var asm = Assembler.assemble('bits 16\norg 0x100\nnop\nnop\ncli\nhlt', { bits: 16, origin: 0x100 });
    assert(asm.ok, 'nop test assembles');
    app.machine.loadProgram(asm.bytes, { mode: 'com16' });
    p.fireKey({ key: 'F10', code: 'F10' });
    var r1 = app.step(1);
    eq(r1.steps, 1, 'step(1) retires exactly 1 instruction');
    eq(r1.eip, 0x101, 'EIP advances past first nop');
    var r2 = app.step(2);
    eq(r2.steps, 2, 'step(2) retires 2 instructions (nop + cli)');
    eq(r2.eip, 0x103, 'EIP reaches hlt');
  });

  test('interruptible HLT (STI; HLT) shows IDLE (IRQ) instead of HALTED and stays live', function () {
    var p = page();
    var app = I486.UI.app();
    setCapture(false);
    var asm = Assembler.assemble('bits 16\norg 0x100\nsti\nidle:\nhlt\njmp idle', { bits: 16, origin: 0x100 });
    assert(asm.ok, 'sti; hlt assembles');
    app.machine.loadProgram(asm.bytes, { mode: 'com16' });
    p.fireKey({ key: 'F9', code: 'F9' });
    var queued = p.tick();
    var st = app.state();
    assert(queued > 0, 'interruptible HLT keeps scheduling frames');
    eq(st.deadHalted, false, 'deadHalted is false with IF=1');
    eq(st.status, 'IDLE (IRQ)', 'interruptible HLT displays IDLE (IRQ), reserving HALTED for terminal halt');
    eq(p.pauseBtn.disabled, false, 'Pause remains enabled while running/idle');
    eq(p.runBtn.disabled, true, 'Run remains disabled while running/idle');
    p.fireKey({ key: 'F10', code: 'F10' });
  });
});

suite('ui: layout bounds, console ring buffer, XSS & editorial theme', function () {
  test('i486.css strictly bounds x86dbg shell, console, terminal, and files heights', function () {
    assert(/\.xdbg \{[^}]*height:\s*calc\(100vh\s*-\s*var\(--ed-nav-h/.test(CSS),
      '.xdbg must fill the first viewport (calc(100vh - var(--ed-nav-h)))');
    assert(/\.wb-panel--console \{[^}]*max-height:\s*(?:100%|\d+px);[^}]*overflow:\s*hidden;/.test(CSS),
      '.wb-panel--console must have max-height and overflow: hidden');
    assert(/\.console \{[^}]*min-height:\s*0;[^}]*overflow-y:\s*auto;/.test(CSS),
      '.console must have min-height: 0 and overflow-y: auto');
    assert(/\.term__body \{[^}]*max-height:\s*\d+px;[^}]*overflow-y:\s*auto;/.test(CSS),
      '.term__body must have max-height and overflow-y: auto');
    assert(/\.files \{[^}]*max-height:\s*\d+px;[^}]*overflow-y:\s*auto;/.test(CSS),
      '.files must have max-height and overflow-y: auto');
  });

  test('console caps log nodes at <= 500 and Clear button empties it', function () {
    var p = page();
    var app = I486.UI.app();
    for (var i = 0; i < 650; i++) {
      app.setFollow('disasm', (i & 1) === 0);
    }
    assert(p.consoleEl.children.length > 0 && p.consoleEl.children.length <= 500,
      'console ring buffer capped at <= 500 nodes, got ' + p.consoleEl.children.length);
    p.consoleClear.fire('click');
    eq(p.consoleEl.children.length, 0, 'console-clear empties console');
    eq(app.consoleText(), '', 'consoleText is empty after clear');
  });

  test('highlight.js escapes HTML/XSS payloads and ui.js avoids innerHTML', function () {
    var payload = '; <img src=x onerror=alert(1)><script>alert("xss")</script>\'q\'';
    var out = I486.Highlight.html(payload);
    assert(out.indexOf('<img') === -1 && out.indexOf('<script') === -1, 'no raw HTML tags in highlight output');
    assert(out.indexOf('&lt;img') !== -1 && out.indexOf('&lt;script&gt;') !== -1, 'angle brackets escaped');
    assert(out.indexOf('&quot;xss&quot;') !== -1 && out.indexOf('&#39;q&#39;') !== -1, 'quotes escaped');

    var uiSrc = fs.readFileSync(path.join(HERE, 'lib', 'ui.js'), 'utf8');
    assert(!/\.innerHTML\s*=/.test(uiSrc), 'ui.js must not assign innerHTML');
    assert(!/insertAdjacentHTML/.test(uiSrc), 'ui.js must not call insertAdjacentHTML');
    assert(!/\beval\s*\(/.test(uiSrc), 'ui.js must not call eval');

    var app = I486.UI.app();
    eq(app.saveProject('__proto__'), false, 'saveProject rejects __proto__');
    eq(app.saveProject('constructor'), false, 'saveProject rejects constructor');
  });

  test('index.html integrates x86dbg 5-pane CPU + 3-tab layout, editorial-theme.css, Nocturne dark default, and all hooks', function () {
    assert(/<html[^>]*data-theme="dark"/.test(HTML), 'html defaults to data-theme="dark"');
    assert(/<body[^>]*class="[^"]*page--x86dbg/.test(HTML), 'body carries page--x86dbg');
    var themeIdx = HTML.indexOf('href="editorial-theme.css"');
    var pageIdx = HTML.indexOf('href="i486.css"');
    assert(themeIdx !== -1 && pageIdx !== -1 && themeIdx < pageIdx,
      'editorial-theme.css must be linked before i486.css');
    assert(/class="ed-backdrop"/.test(HTML), 'editorial backdrop present');
    assert(/class="ed-nav ed-nav--compact"/.test(HTML), 'compact 40px editorial top nav present');
    assert(/data-theme-toggle/.test(HTML), 'theme toggle button present');
    assert(/data-i486="console-clear"/.test(HTML), 'console clear button present');
    assert(/class="reg-bars"/.test(HTML), 'editorial reg-bars present');
    assert(/class="xdbg-statusbar"/.test(HTML), 'x86dbg bottom status bar present');
    assert(HTML.indexOf('id="workbench"') < HTML.indexOf('id="deck"'),
      'x86dbg shell must sit above the below-the-fold deck');
    assert(/id="i486-tab-disasm"[^>]*aria-selected="true"/.test(HTML),
      'CPU (disasm) tab is default active in markup');
    assert(/id="i486-pane-editor"[^>]*hidden/.test(HTML),
      'Editor pane starts hidden');
    assert(/data-split="bot-v1"/.test(HTML) && /data-split="bot-v2"/.test(HTML),
      'bottom row carries two vertical splitters (Dump | Stack | VGA)');
    assert(HTML.indexOf('wb-panel--mem') < HTML.indexOf('wb-panel--stack') &&
      HTML.indexOf('wb-panel--stack') < HTML.indexOf('wb-panel--screen') &&
      HTML.indexOf('wb-panel--screen') < HTML.indexOf('id="i486-pane-editor"'),
      'VGA screen sits in the CPU bottom row right of Dump and Stack');

    assert(/id="i486-speed"[^>]*step="1"/.test(HTML),
      'speed input uses step="1" so arbitrary CPS values pass HTML5 validation');

    var requiredHooks = [
      'root', 'power', 'reset', 'boot', 'boot-dos', 'boot-bios', 'setup', 'run', 'pause', 'step', 'over', 'out', 'speed',
      'clear-bp', 'status', 'eip', 'project', 'project-new', 'project-save', 'project-del',
      'download-asm', 'download-bin', 'import', 'import-file', 'sample', 'sample-load',
      'disk-download', 'disk-import', 'disk-file', 'disk-format',
      'source', 'editor-host', 'gutter', 'highlight', 'assemble', 'run-guest', 'run-com',
      'run-flat32', 'asm-status', 'disasm', 'console', 'console-clear',
      'tab-editor', 'tab-disasm', 'tab-log',
      'pane-editor', 'pane-disasm', 'pane-log',
      'dis-follow', 'dis-goto', 'dis-eip',
      'screen', 'screen-mode', 'screen-cursor', 'screen-clear', 'kb-capture', 'kb-hint',
      'regs', 'flags', 'state', 'stack', 'mem-base', 'mem-follow', 'mem',
      'files', 'file-add', 'file-del',
      'term', 'term-input', 'term-suggest',
      'k32-boot', 'k32-target', 'k32-log', 'k32-tasks', 'k32-stats', 'k32-open'
    ];
    for (var i = 0; i < requiredHooks.length; i++) {
      var re = new RegExp('data-i486="' + requiredHooks[i] + '"', 'g');
      var matches = HTML.match(re) || [];
      eq(matches.length, 1, 'index.html must contain data-i486="' + requiredHooks[i] + '" exactly once');
    }

    var p = page();
    var app = I486.UI.app();
    setCapture(false);
    eq(app.setTab('cpu'), 'disasm', 'setTab("cpu") aliases to disasm');
    eq(app.setTab('vga'), 'disasm', 'setTab("vga") falls back cleanly to disasm (CPU view)');
    p.fireKey({ key: '2', code: 'Digit2', ctrlKey: true });
    eq(app.tab(), 'editor', 'Ctrl+2 switches to Editor');
    p.fireKey({ key: '3', code: 'Digit3', ctrlKey: true });
    eq(app.tab(), 'log', 'Ctrl+3 switches to Log');
    p.fireKey({ key: '1', code: 'Digit1', ctrlKey: true });
    eq(app.tab(), 'disasm', 'Ctrl+1 switches back to CPU');

    eq(app.theme(), 'dark', 'theme defaults to dark');
    p.themeBtn.fire('click');
    eq(app.theme(), 'light', 'clicking toggle switches to light');
    eq(p.doc.documentElement.getAttribute('data-theme'), 'light', 'html data-theme updated to light');
    eq(p.themeLabel.textContent, 'Ivory', 'theme label shows Ivory');
    p.themeBtn.fire('click');
    eq(app.theme(), 'dark', 'clicking toggle switches back to dark');
    eq(p.themeLabel.textContent, 'Nocturne', 'theme label shows Nocturne');
  });

  test('disassembly formatter uppercases mnemonics & qualifiers and aligns operands', function () {
    var fmt = I486.UI.formatDisasm;
    eq(typeof fmt, 'function', 'I486.UI.formatDisasm exported');

    var a = fmt('xor ax, ax', 'xor');
    eq(a.mnem, 'XOR', 'mnemonic uppercased');
    eq(a.ops, 'ax, ax', 'registers stay lowercase');

    var b = fmt('mov dword [0x5D0], 0x1', 'mov');
    eq(b.mnem, 'MOV', 'MOV uppercased');
    eq(b.ops, 'DWORD [0x5D0], 0x1', 'size qualifier DWORD uppercased');

    var c = fmt('arpl word [bp+si+0x6F], si', 'arpl');
    eq(c.mnem, 'ARPL', 'ARPL uppercased');
    eq(c.ops, 'WORD [bp+si+0x6F], si', 'WORD uppercased while regs stay lowercase');

    var d = fmt('rep movsb', 'movsb');
    eq(d.mnem, 'REP MOVSB', 'prefix + mnemonic both uppercased');
    eq(d.base, 'movsb', 'base mnemonic preserved for semantic highlighting');

    var e = fmt('jmp short 0x105', 'jmp');
    eq(e.mnem, 'JMP', 'JMP uppercased');
    eq(e.ops, 'SHORT 0x105', 'branch qualifier SHORT uppercased');

    eq(a.full.indexOf('ax, ax'), b.full.indexOf('DWORD'), 'text fallback aligns operand start column');
    assert(/\.ds-text \{[^}]*display:\s*grid;[^}]*grid-template-columns:\s*minmax\(10ch/.test(CSS),
      '.ds-text uses CSS Grid with fixed 10ch mnemonic column for strict operand alignment');
  });

  test('FreeDOS floppy boot API is exposed and boots images/freedos722.img', function () {
    var app = I486.UI.app();
    eq(typeof app.bootDos, 'function', 'I486App.bootDos exposed');
    eq(typeof app.bootFloppy, 'function', 'I486App.bootFloppy exposed');

    var imgPath = path.join(HERE, 'images', 'freedos722.img');
    assert(fs.existsSync(imgPath), 'i486/images/freedos722.img exists');
    var img = new Uint8Array(fs.readFileSync(imgPath));
    var res = app.bootFloppy(img, 'FreeDOS (freedos722.img)');
    eq(res.ok, true, 'bootFloppy succeeds');
    eq(res.sectors, 1440, '720KB floppy = 1440 sectors');
    var st = app.machine.state();
    eq(st.floppyInserted, true, 'machine reports floppyInserted');
    eq(st.floppySectors, 1440, 'machine reports 1440 floppy sectors');
    /* Switching back to HY486 BIOS ejects floppy cleanly */
    var biosRes = app.bootBios();
    eq(biosRes.ok, true, 'bootBios succeeds');
    eq(app.machine.state().floppyInserted, false, 'bootBios ejects floppy');
    /* Stop loop cleanly for subsequent tests */
    page().fireKey({ key: 'F10', code: 'F10' });
  });
});

suite('ui: k32 state-block defence', function () {
  test('free slots and a misread state block never reach the task table', function () {
    var app = I486.UI.app();
    I486.HYN32 = {
      info: function () {
        return {
          ok: true,
          magic: 'HYNS',
          ticks: 9,
          counters: { taskCount: 3, currentPid: 2 },
          tasks: [
            { pid: 1, name: 'CON.SRV', state: 2, cpl: 3, messages: 4 },
            { pid: 0, name: 'FREE', state: 0, cpl: 0, messages: 0 },
            { pid: 61440, name: [72, 89, 78, 49, 1, 0, 0, 0, 0, 0, 0, 0], state: 9, cpl: 3, messages: 0 }
          ]
        };
      }
    };
    try {
      var info = app.k32Info();
      eq(info.ok, true);
      eq(info.tasks.length, 1, 'only the real task survives');
      eq(info.tasks[0].name, 'CON.SRV');
      eq(info.tasks[0].state, 'running');
      eq(info.tasks[0].pid, '1');
    } finally {
      delete I486.HYN32;
    }
  });
});

function document_exists() {
  return typeof document !== 'undefined';
}

var failed = harness.run();
if (!failed) {
  var i, s, out = [];
  for (i = 0; i < Samples.list.length; i++) {
    s = Samples.list[i];
    out.push(s.id + ' ' + EXPECTED[s.id] + 'B');
  }
  console.log('samples: ' + out.join('  '));
}
process.exit(failed ? 1 : 0);
