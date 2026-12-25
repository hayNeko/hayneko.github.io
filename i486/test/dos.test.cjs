'use strict';

/*
 * Guards i486/dos.html and i486/lib/dos-ui.js: the data-dos hooks the kernel
 * contract fixes, the Node-safe module surface, the CP437 and scancode tables,
 * and the renderer against a synthetic 80x25 buffer plus a booted machine.
 *   node i486/test/dos.test.cjs
 */

var fs = require('fs');
var path = require('path');
var harness = require('./harness.cjs');
var suite = harness.suite;
var test = harness.test;
var assert = harness.assert;
var eq = harness.eq;
var throws = harness.throws;

var ROOT = path.join(__dirname, '..');
var HTML = fs.readFileSync(path.join(ROOT, 'dos.html'), 'utf8');
var CSS = fs.readFileSync(path.join(ROOT, 'dos.css'), 'utf8');
var dos = require('../lib/dos-ui.js');

var COLS = 80;
var ROWS = 25;

/* The start tag that carries data-dos="<name>", so the assertions below can
   say what element type each hook must be. */
function hookTag(html, name) {
  var at = html.indexOf('data-dos="' + name + '"');
  if (at < 0) return null;
  var start = html.lastIndexOf('<', at);
  var end = html.indexOf('>', at);
  if (start < 0 || end < 0) return null;
  return html.slice(start, end + 1);
}

function tagIs(name, pattern, what) {
  var tag = hookTag(HTML, name);
  assert(tag !== null, 'missing data-dos="' + name + '"');
  assert(pattern.test(tag), 'data-dos="' + name + '" must be ' + what + ', got ' + tag);
  return tag;
}

/* ------------------------------------------------------------ page hooks -- */

suite('dos: page', function () {
  test('carries every control hook the contract names', function () {
    tagIs('power', /^<button\b/, 'a button');
    tagIs('reset', /^<button\b/, 'a button');
    tagIs('boot', /^<button\b/, 'a button');
    tagIs('setup', /^<button\b/, 'a button');
    assert(/SETUP: press DEL during POST/.test(HTML), 'the SETUP route is documented on the page');
    tagIs('screen', /^<div\b/, 'a div');
    tagIs('log', /^<pre\b/, 'a pre');
    tagIs('ide-link', /^<a\b/, 'an anchor');
  });

  test('the status strip exposes mode, eip, tasks and status as spans', function () {
    tagIs('mode', /^<span\b/, 'a span');
    tagIs('eip', /^<span\b/, 'a span');
    tagIs('tasks', /^<span\b/, 'a span');
    tagIs('status', /^<span\b/, 'a span');
  });

  test('the boot target select defaults to freedos and offers auto, hy486 and hyn32', function () {
    var tag = tagIs('boot-target', /^<select\b/, 'a select');
    assert(/value="freedos"[^>]*selected/.test(HTML), 'freedos is the default selected option');
    assert(/value="auto"/.test(HTML), 'auto option');
    assert(/value="hy486"/.test(HTML), 'hy486 option');
    assert(/value="hyn32"/.test(HTML), 'hyn32 option');
    assert(/id="dos-target"/.test(tag), 'the label points at the select: ' + tag);
  });

  test('the speed field is a bounded cycle-rate input with a cycles/s read-out', function () {
    var tag = tagIs('speed', /^<input\b/, 'an input');
    assert(/type="number"/.test(tag), 'numeric speed: ' + tag);
    assert(/min="1"/.test(tag), 'min 1');
    assert(/max="2000000"/.test(tag), 'max 2000000');
    assert(/step="1"/.test(tag), 'step 1 so any integer 1..2000000 is valid');
    assert(/value="1200000"/.test(tag), 'defaults to a 486DX-33 cycle rate: ' + tag);
    assert(/cycles per second/.test(tag), 'the accessible name names cycles: ' + tag);
    tagIs('ips', /^<span\b/, 'a span');
    assert(/data-dos="ips"[^>]*>\s*0 cycles\/s</.test(HTML), 'the read-out is cycles per second');
    assert(/inputmode="numeric"/.test(tag), 'the field asks for a numeric keyboard');
    assert(/\.dos-input[^}]*width:\s*calc\([^)]*ch[^)]*px[^)]*\)/.test(CSS),
      'the field reserves room for its padding and spinner, or 7 digits get clipped');
    assert(/\.dos-field__u[^}]*white-space:\s*nowrap/.test(CSS), 'the cycle read-out never wraps');
    assert(!/instructions per second/i.test(HTML), 'no instruction-rate copy is left on the page');
  });

  test('keyboard capture is a checkbox', function () {
    var tag = tagIs('kb', /^<input\b/, 'an input');
    assert(/type="checkbox"/.test(tag), 'checkbox: ' + tag);
  });

  test('the link back to the workbench points at index.html', function () {
    var tag = tagIs('ide-link', /^<a\b/, 'an anchor');
    assert(/href="index\.html"/.test(tag), 'href index.html: ' + tag);
  });

  test('every local asset the page references exists and the module loads last', function () {
    var re = /(?:src|href)="([^"]+)"/g, m, seen = 0;
    while ((m = re.exec(HTML)) !== null) {
      var url = m[1];
      if (/^(data:|#|https?:)/.test(url)) continue;
      seen++;
      var file = path.join(ROOT, url.split('?')[0]);
      assert(fs.existsSync(file), 'dos.html references a missing file: ' + url);
    }
    assert(seen >= 10, 'the page pulls in its stylesheet and the emulator modules, got ' + seen);
    assert(HTML.indexOf('lib/dos-ui.js') > HTML.indexOf('lib/machine.js'),
      'dos-ui.js loads after the machine it drives');
    assert(HTML.indexOf('dos.css') > 0, 'dos.css is linked');
    assert(!/https?:\/\//.test(HTML), 'no external URL on the page');
    assert(!/https?:\/\//.test(CSS), 'no external URL in dos.css');
  });

  test('the stylesheet ships the CGA classes and no external assets', function () {
    var n;
    for (n = 0; n < 16; n++) {
      assert(CSS.indexOf('.fg' + n + ' {') >= 0, 'foreground class .fg' + n);
      assert(CSS.indexOf('.bg' + n + ' {') >= 0, 'background class .bg' + n);
    }
    assert(CSS.indexOf('ui-monospace') >= 0, 'ui-monospace first in the stack');
    assert(CSS.indexOf('"Courier New"') >= 0, 'Courier New stays in the stack');
    assert(/:root\s*\{[^}]*--mono:/.test(CSS), 'the mono stack is a token');
    assert(CSS.indexOf('clamp(') >= 0, 'the cell size scales with the viewport');
    assert(CSS.indexOf('url(') < 0, 'no external image or font');
    assert(CSS.indexOf('@import') < 0, 'no @import');
    assert(CSS.indexOf('--cpr:') >= 0, 'the CPR blue ground is a token');
    var lower = CSS.toLowerCase();
    for (n = 0; n < dos.CGA.length; n++) {
      assert(/^#[0-9A-Fa-f]{6}$/.test(dos.CGA[n]), 'palette entry ' + n + ' is ' + dos.CGA[n]);
      assert(lower.indexOf(dos.CGA[n].toLowerCase()) >= 0,
        'colour ' + n + ' (' + dos.CGA[n] + ') is the one dos.css paints');
    }
  });

  test('the page keeps the site page-head and folio vocabulary', function () {
    assert(/class="page-head"/.test(HTML), 'page-head');
    assert(/class="folio"/.test(HTML), 'folio');
    assert(/class="folio__no"/.test(HTML), 'folio number');
    assert(/class="wrap"/.test(HTML), 'wrap');
    assert(/class="site-foot"/.test(HTML), 'site-foot');
    assert(/HOW TO USE/.test(HTML), 'the collapsed how-to block');
  });
});

/* -------------------------------------------------------------- the module */

suite('dos: module', function () {
  test('loads in Node and exposes the documented surface', function () {
    eq(typeof document, 'undefined', 'no document in Node');
    eq(typeof dos.renderScreen, 'function');
    eq(typeof dos.attach, 'function');
    eq(typeof dos.readScreen, 'function');
    eq(typeof dos.version, 'string');
    assert(Array.isArray(dos.CP437), 'CP437 table');
    assert(Object.prototype.toString.call(dos.SCANCODE) === '[object Object]', 'SCANCODE table');
    assert(Array.isArray(dos.CGA) && dos.CGA.length === 16, 'CGA palette has 16 entries');
    eq(dos.attach(), null, 'attach() refuses to run without a DOM');
    var noPage = dos.setup();
    eq(noPage.ok, false, 'setup() without a page reports instead of throwing');
    assert(typeof noPage.reason === 'string' && noPage.reason.length > 0,
      'a reason comes back: ' + JSON.stringify(noPage));
    assert(globalThis.I486 && globalThis.I486.DosUI === dos, 'registered as I486.DosUI');
  });

  test('requiring it never reads document', function () {
    var touched = 0;
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      get: function () { touched++; return undefined; }
    });
    try {
      delete require.cache[require.resolve('../lib/dos-ui.js')];
      var again = require('../lib/dos-ui.js');
      assert(again && typeof again.renderScreen === 'function', 'module loads again');
      eq(touched, 0, 'no document access at load time');
    } finally {
      delete globalThis.document;
    }
  });

  test('contains no wall-clock or random source', function () {
    var src = fs.readFileSync(path.join(ROOT, 'lib', 'dos-ui.js'), 'utf8');
    assert(!/Date\.now|new Date\(|Math\.random/.test(src), 'the UI module stays deterministic');
  });
});

/* ---------------------------------------------------------------- CP437 --- */

suite('dos: cp437', function () {
  test('holds 256 single-unit glyphs', function () {
    eq(dos.CP437.length, 256, 'table length');
    var i;
    for (i = 0; i < dos.CP437.length; i++) {
      assert(typeof dos.CP437[i] === 'string' && dos.CP437[i].length === 1,
        'entry ' + i + ' is one glyph, got ' + JSON.stringify(dos.CP437[i]));
    }
  });

  test('maps the box-drawing and block range to real Unicode', function () {
    var expected = [
      [0xB0, 0x2591], [0xB1, 0x2592], [0xB2, 0x2593], [0xB3, 0x2502],
      [0xB9, 0x2563], [0xBA, 0x2551], [0xBB, 0x2557], [0xBC, 0x255D],
      [0xC4, 0x2500], [0xC8, 0x255A], [0xC9, 0x2554], [0xCC, 0x2560], [0xCD, 0x2550],
      [0xDB, 0x2588], [0xDF, 0x2580], [0xFE, 0x25A0]
    ];
    for (var i = 0; i < expected.length; i++) {
      eq(dos.CP437[expected[i][0]].charCodeAt(0), expected[i][1],
        'CP437 0x' + expected[i][0].toString(16).toUpperCase());
    }
  });

  test('keeps the DOS graphics for the control codes', function () {
    eq(dos.CP437[0x00].charCodeAt(0), 0x0020, '0x00 draws as a blank cell');
    eq(dos.CP437[0x01].charCodeAt(0), 0x263A, '0x01 is the smiley');
    eq(dos.CP437[0x03].charCodeAt(0), 0x2665, '0x03 is a heart');
    eq(dos.CP437[0x7F].charCodeAt(0), 0x2302, '0x7F is the house');
    eq(dos.CP437[0x41], 'A', 'ASCII passes through');
    eq(dos.CP437[0xFF].charCodeAt(0), 0x00A0, '0xFF is the hard space');
  });
});

/* ------------------------------------------------------------- renderer --- */

function cells(fillAttr) {
  var words = new Uint16Array(COLS * ROWS), i;
  for (i = 0; i < words.length; i++) words[i] = (((fillAttr === undefined ? 7 : fillAttr) & 0xFF) << 8) | 0x20;
  return words;
}

function put(words, x, y, ch, attr) {
  words[y * COLS + x] = (((attr === undefined ? 7 : attr) & 0xFF) << 8) | (ch & 0xFF);
}

function putText(words, x, y, text, attr) {
  for (var i = 0; i < text.length; i++) put(words, x + i, y, text.charCodeAt(i), attr);
}

suite('dos: render', function () {
  test('turns a synthetic 80x25 buffer into 25 lines of 80 cells', function () {
    var words = cells(7);
    putText(words, 0, 0, 'HY486 mini-kernel version 1.00', 7);
    putText(words, 0, 1, 'hy486> ', 0x1F);
    var model = dos.renderScreen(words);
    eq(model.cols, COLS, 'columns');
    eq(model.rows, ROWS, 'rows');
    eq(model.lines.length, ROWS, 'lines');
    eq(model.text.length, ROWS, 'text rows');
    var y;
    for (y = 0; y < ROWS; y++) {
      eq(model.lines[y].text.length, COLS, 'row ' + y + ' is 80 cells');
      eq(model.text[y].length, COLS, 'row ' + y + ' text is 80 cells');
      var joined = '';
      for (var r = 0; r < model.lines[y].runs.length; r++) {
        assert(model.lines[y].runs[r].text.length > 0, 'row ' + y + ' run ' + r + ' is not empty');
        joined += model.lines[y].runs[r].text;
      }
      eq(joined, model.lines[y].text, 'row ' + y + ' runs add up to the row text');
    }
    eq(model.text[0].indexOf('HY486 mini-kernel version 1.00'), 0, 'row 0 text');
    eq(model.text[1].slice(0, 7), 'hy486> ', 'row 1 text');
  });

  test('splits a row into attribute runs and colours them', function () {
    var words = cells(7);
    putText(words, 0, 4, 'grey', 0x07);
    putText(words, 10, 4, 'inverse', 0x1F);
    var model = dos.renderScreen(words);
    var runs = model.lines[4].runs;
    assert(runs.length >= 2, 'a two-attribute row splits into runs, got ' + runs.length);
    assert(runs[0].attr === 0x07, 'first run keeps its attribute');
    assert(/class="fg7 bg0"/.test(model.lines[4].html), 'grey on black span: ' + model.lines[4].html.slice(0, 160));
    assert(/class="fg15 bg1"/.test(model.lines[4].html), 'white on blue span: ' + model.lines[4].html.slice(0, 160));
    eq(model.lines[4].html.indexOf('fg15'), model.lines[4].html.lastIndexOf('fg15'), 'one span per run');
    var colours = dos.attrColors(0x1F);
    eq(colours.fg, 15, 'fg of 0x1F');
    eq(colours.bg, 1, 'bg of 0x1F');
  });

  test('renders the CP437 glyphs DOS art needs', function () {
    var words = cells(7);
    put(words, 0, 0, 0xC9, 0x07);
    put(words, 1, 0, 0xCD, 0x07);
    put(words, 2, 0, 0xBB, 0x07);
    put(words, 3, 0, 0xDB, 0x07);
    put(words, 4, 0, 0x01, 0x07);
    var text = dos.renderScreen(words).text[0];
    eq(text.charCodeAt(0), 0x2554, 'top-left corner');
    eq(text.charCodeAt(1), 0x2550, 'double horizontal');
    eq(text.charCodeAt(2), 0x2557, 'top-right corner');
    eq(text.charCodeAt(3), 0x2588, 'full block');
    eq(text.charCodeAt(4), 0x263A, 'smiley');
  });

  test('escapes markup characters instead of emitting them', function () {
    var words = cells(7);
    putText(words, 0, 2, 'a<b>c', 7);
    var html = dos.renderScreen(words).lines[2].html;
    assert(html.indexOf('a&lt;b&gt;c') >= 0, 'escaped run: ' + html);
    assert(html.indexOf('<b>') < 0, 'no raw tag survives');
  });

  test('accepts { chars, attrs }, 25 lines and nothing at all', function () {
    var chars = new Uint8Array(COLS * ROWS), attrs = new Uint8Array(COLS * ROWS), i;
    for (i = 0; i < chars.length; i++) { chars[i] = 0x41; attrs[i] = 0x0F; }
    var pair = dos.renderScreen({ chars: chars, attrs: attrs });
    eq(pair.text[0].slice(0, 3), 'AAA', 'chars array');
    assert(/class="fg15 bg0"/.test(pair.lines[0].html), 'attributes from the pair: ' + pair.lines[0].html.slice(0, 80));

    var lines = dos.renderScreen(['HY486 mini-kernel', 'hy486> dir']);
    eq(lines.text[0].indexOf('HY486 mini-kernel'), 0, 'line array row 0');
    eq(lines.text[1].indexOf('hy486> dir'), 0, 'line array row 1');
    eq(lines.text[2], new Array(COLS + 1).join(' '), 'rows below stay blank');

    var blank = dos.renderScreen(null);
    eq(blank.lines.length, ROWS, 'blank screen has 25 rows');
    eq(blank.text[24], new Array(COLS + 1).join(' '), 'blank screen is spaces');
    assert(/class="fg7 bg0"/.test(blank.lines[0].html), 'blank cells keep the BIOS attribute');

    throws(function () { dos.renderScreen({ nope: 1 }); }, 'unknown sources are rejected');
  });

  test('reads the text card through the bus when the device is not exposed', function () {
    var words = new Uint16Array(COLS * ROWS);
    words[0] = (0x1F << 8) | 0x48;
    var fake = {
      bus: {
        read8: function (pa) {
          var off = pa - 0xB8000;
          var cell = words[(off >>> 1) % (COLS * ROWS)];
          return (off & 1) !== 0 ? (cell >>> 8) & 0xFF : cell & 0xFF;
        }
      }
    };
    var pair = dos.readScreen(fake);
    eq(pair.source, 'bus', 'bus fallback');
    eq(pair.chars[0], 0x48, 'character byte');
    eq(pair.attrs[0], 0x1F, 'attribute byte');
  });
});

/* ------------------------------------------------------------- scancodes -- */

suite('dos: scancode', function () {
  test('covers the keys a DOS user needs', function () {
    var S = dos.SCANCODE;
    eq(S.KeyA, 0x1E, 'A');
    eq(S.KeyZ, 0x2C, 'Z');
    eq(S.Digit0, 0x0B, '0');
    eq(S.Digit9, 0x0A, '9');
    eq(S.Enter, 0x1C, 'Enter');
    eq(S.Escape, 0x01, 'Escape');
    eq(S.Backspace, 0x0E, 'Backspace');
    eq(S.Tab, 0x0F, 'Tab');
    eq(S.Space, 0x39, 'Space');
    eq(S.Delete, 0xE053, 'Delete keeps the E0 prefix');
    eq(S.ArrowUp, 0xE048, 'up');
    eq(S.ArrowDown, 0xE050, 'down');
    eq(S.ArrowLeft, 0xE04B, 'left');
    eq(S.ArrowRight, 0xE04D, 'right');
  });

  test('numbers F1 to F12', function () {
    var expected = [0x3B, 0x3C, 0x3D, 0x3E, 0x3F, 0x40, 0x41, 0x42, 0x43, 0x44, 0x57, 0x58];
    for (var i = 0; i < 12; i++) eq(dos.SCANCODE['F' + (i + 1)], expected[i], 'F' + (i + 1));
  });

  test('masks down to a make code the 8042 can queue', function () {
    var name, code, base;
    for (name in dos.SCANCODE) {
      if (!Object.prototype.hasOwnProperty.call(dos.SCANCODE, name)) continue;
      code = dos.SCANCODE[name];
      base = code & 0x7F;
      assert(base > 0, name + ' has a make code');
      assert(code <= 0x58 || (code & 0xFF00) === 0xE000, name + ' is a plain or E0 code, got 0x' + code.toString(16));
    }
    assert(Object.keys(dos.SCANCODE).length > 80, 'a full keyboard, got ' + Object.keys(dos.SCANCODE).length + ' keys');
  });

  test('press() accepts names as well as codes', function () {
    eq(dos.scancode('Enter'), 0x1C);
    eq(dos.scancode('ENTER'), 0x1C);
    eq(dos.scancode('esc'), 0x01);
    eq(dos.scancode('del'), 0xE053);
    eq(dos.scancode('f8'), 0x42);
    eq(dos.scancode('up'), 0xE048);
    eq(dos.scancode(0x1C), 0x1C);
    eq(dos.scancode('no-such-key'), null);
  });
});

/* --------------------------------------------------------- live machine ---- */

suite('dos: machine', function () {
  test('renders the booted machine straight from the text card', function () {
    ['bus', 'cpu', 'devices', 'asm', 'disk', 'guest', 'bios', 'machine'].forEach(function (f) {
      require('../lib/' + f + '.js');
    });
    var I486 = globalThis.I486;
    var built = I486.Guest.build({ assembler: I486.Assembler, files: [], sectors: 0xFFFF });
    var machine = new I486.Machine({ ramMB: 32 });
    machine.loadDiskImage(built.image);
    machine.boot();
    var steps = 0;
    while (steps < 2000000) {
      machine.run(5000);
      steps += 5000;
      if (machine.getScreenText().join('\n').indexOf('hy486>') >= 0) break;
    }

    var pair = dos.readScreen(machine);
    eq(pair.source, 'vga', 'the live text card is read, not the trimmed text');
    var model = dos.renderScreen(machine);
    eq(model.lines.length, ROWS, 'rows');
    var y;
    for (y = 0; y < ROWS; y++) eq(model.text[y].length, COLS, 'row ' + y + ' is a full 80 cells');
    eq(model.text[0].indexOf('HY486 mini-kernel version 1.00'), 0, 'banner on row 0: ' + JSON.stringify(model.text[0].slice(0, 40)));
    assert(model.text.join('\n').indexOf('hy486>') >= 0, 'the shell prompt reached the display');
    assert(/class="fg7 bg0"/.test(model.lines[1].html), 'BIOS writes grey on black: ' + model.lines[1].html.slice(0, 90));
    console.log('       booted in ' + steps + ' instructions; row 0: ' + JSON.stringify(model.text[0].slice(0, 40)));
  });
});

/* ------------------------------------------------------------- pacing ----- */

suite('dos: pacing', function () {
  function machineWith(source) {
    ['bus', 'cpu', 'devices', 'asm', 'disk', 'guest', 'bios', 'machine'].forEach(function (f) {
      require('../lib/' + f + '.js');
    });
    var machine = new globalThis.I486.Machine({ ramMB: 4 });
    var built = globalThis.I486.Assembler.assemble(source, { bits: 16, origin: 0x100 });
    assert(built.ok, 'assembled: ' + (built.errors && built.errors[0] ? built.errors[0].message : ''));
    machine.loadProgram(built.bytes, { mode: 'com16', org: 0x100 });
    return machine;
  }

  function frames(machine, count, budget) {
    var total = { cycles: 0, steps: 0 };
    for (var i = 0; i < count; i++) {
      var ran = dos.stepCycles(machine, budget, 400000);
      total.cycles += ran.cycles;
      total.steps += ran.steps;
    }
    return total;
  }

  var HLT = 'bits 16\norg 0x100\n  sti\nhang:\n  hlt\n  jmp hang';
  var DEAD_HLT = 'bits 16\norg 0x100\n  cli\nhang:\n  hlt\n  jmp hang';
  var SPIN = 'bits 16\norg 0x100\n  cli\nspin:\n  jmp spin';
  var idleCycles = 0;

  test('an interruptible STI+HLT guest spends its whole cycle budget', function () {
    var machine = machineWith(HLT);
    var beforeMachine = machine.cycleCount, beforeCpu = machine.cpu.cycles;
    var ran = frames(machine, 60, 20000);
    idleCycles = machine.cycleCount - beforeMachine;
    var cpuDelta = machine.cpu.cycles - beforeCpu;
    assert(Math.abs(idleCycles - 1200000) <= 60000,
      '60 frames of 20000 machine cycles must be 1.2M +/-5%, got cycleCount ' + idleCycles);
    assert(cpuDelta > 0 && cpuDelta < 60000,
      'a HLT step is one cycle of cpu.cycles, so that counter barely moves: ' + cpuDelta);
    assert(Math.abs(ran.cycles - idleCycles) <= idleCycles * 0.02,
      'the budget is spent in machine cycles: ' + ran.cycles + ' vs ' + idleCycles);
    console.log('       idle guest: steps ' + ran.steps + ' / cycleCount ' + idleCycles + ' / cpu.cycles ' + cpuDelta);
  });

  test('a terminal CLI+HLT guest stops cleanly with zero runaway cycles', function () {
    var machine = machineWith(DEAD_HLT);
    var r1 = dos.stepCycles(machine, 20000, 400000);
    eq(machine.isDeadHalted(), true, 'CLI+HLT reaches deadHalted state');
    eq(r1.halted, true, 'stepCycles reports halted on terminal CLI+HLT');
    var beforeMachine = machine.cycleCount, beforeCpu = machine.cpu.cycles;
    var r2 = dos.stepCycles(machine, 20000, 400000);
    eq(r2.halted, true, 'subsequent stepCycles stays halted');
    eq(r2.steps, 0, 'subsequent stepCycles takes 0 steps');
    eq(machine.cycleCount - beforeMachine, 0, 'cycleCount stays frozen after CLI+HLT');
    eq(machine.cpu.cycles - beforeCpu, 0, 'cpu.cycles stays frozen after CLI+HLT');
  });

  test('a busy guest spends the same cycle budget', function () {
    var machine = machineWith(SPIN);
    var beforeMachine = machine.cycleCount, beforeCpu = machine.cpu.cycles;
    var ran = frames(machine, 60, 20000);
    var busyCycles = machine.cycleCount - beforeMachine;
    var cpuDelta = machine.cpu.cycles - beforeCpu;
    assert(Math.abs(busyCycles - 1200000) <= 60000,
      '60 frames of 20000 machine cycles must be 1.2M +/-5%, got cycleCount ' + busyCycles);
    assert(Math.abs(cpuDelta - busyCycles) <= busyCycles * 0.05,
      'busy work charges both counters alike: ' + cpuDelta + ' vs ' + busyCycles);
    assert(idleCycles > 0 && Math.abs(busyCycles - idleCycles) <= idleCycles * 0.05,
      'idle and busy guests pace the same: ' + idleCycles + ' vs ' + busyCycles);
    console.log('       busy guest: steps ' + ran.steps + ' / cycleCount ' + busyCycles + ' / cpu.cycles ' + cpuDelta);
  });

  test('a latched machine stops the loop on the spot', function () {
    var machine = machineWith(SPIN);
    machine.halt();
    var beforeMachine = machine.cycleCount, beforeCpu = machine.cpu.cycles;
    var ran = dos.stepCycles(machine, 20000, 400000);
    eq(ran.stopped, true, 'the latch is reported');
    eq(ran.steps, 0, 'not one step is taken');
    eq(machine.cycleCount - beforeMachine, 0, 'cycleCount freezes with the machine');
    eq(machine.cpu.cycles - beforeCpu, 0, 'cpu.cycles freezes too');
  });

  test('one frame never retires more than 400000 steps', function () {
    var machine = machineWith(SPIN);
    var ran = dos.stepCycles(machine, 1e9, 400000);
    eq(ran.steps, 400000, 'the step ceiling holds');
    assert(ran.cycles < 1e9, 'the frame ends long before the budget: ' + ran.cycles);
  });
});

/* ------------------------------------------------------- page wiring ----- */

/* A small stand-in for a browser: just enough DOM for attach() to bind the real
   dos.html hooks, plus a fake clock so a boot takes the same number of frames
   every run. */
function parseAttrs(raw) {
  var out = {}, re = /([a-zA-Z0-9:_-]+)(?:="([^"]*)")?/g, m;
  while ((m = re.exec(raw)) !== null) {
    if (m[1] === '/' || m[1] === '') continue;
    out[m[1]] = m[2] === undefined ? true : m[2];
  }
  return out;
}

function makeElement(tag, attrs) {
  var el = {
    tagName: String(tag).toUpperCase(),
    attrs: attrs || {},
    listeners: {},
    children: [],
    textContent: '',
    innerHTML: '',
    value: (attrs && attrs.value) || '',
    type: (attrs && attrs.type) || '',
    checked: false,
    hidden: !!(attrs && attrs.hidden),
    className: (attrs && attrs.class) || '',
    scrollTop: 0,
    scrollHeight: 0,
    dataset: {},
    addEventListener: function (type, fn) {
      (this.listeners[type] = this.listeners[type] || []).push(fn);
    },
    appendChild: function (child) { this.children.push(child); return child; },
    removeChild: function (child) {
      var i = this.children.indexOf(child);
      if (i >= 0) this.children.splice(i, 1);
      return child;
    },
    setAttribute: function (k, v) { this.attrs[k] = v; },
    focus: function () {}
  };
  el.classList = {
    add: function (name) { if (el.className.split(/\s+/).indexOf(name) < 0) el.className += ' ' + name; },
    remove: function (name) {
      el.className = el.className.split(/\s+/).filter(function (c) { return c && c !== name; }).join(' ');
    },
    contains: function (name) { return el.className.split(/\s+/).indexOf(name) >= 0; },
    toggle: function (name, on) {
      if (on === undefined ? !el.classList.contains(name) : on) el.classList.add(name);
      else el.classList.remove(name);
    }
  };
  Object.defineProperty(el, 'firstChild', {
    get: function () { return this.children.length ? this.children[0] : null; }
  });
  return el;
}

function makeDocument(html) {
  var elements = {}, re = /<([a-zA-Z0-9]+)((?:[^>"]|"[^"]*")*)>/g, m, found;
  while ((m = re.exec(html)) !== null) {
    found = /data-dos="([^"]+)"/.exec(m[2]);
    if (found) elements[found[1]] = makeElement(m[1], parseAttrs(m[2]));
  }
  return {
    elements: elements,
    documentElement: makeElement('html', {}),
    listeners: {},
    readyState: 'complete',
    head: makeElement('head', {}),
    body: makeElement('body', {}),
    querySelector: function (sel) {
      var key = /data-dos="([^"]+)"/.exec(String(sel));
      return key ? (elements[key[1]] || null) : null;
    },
    createElement: function (tag) { return makeElement(tag, {}); },
    addEventListener: function (type, fn) {
      (this.listeners[type] = this.listeners[type] || []).push(fn);
    }
  };
}

function makeWindow(clock, doc) {
  var timers = [], seq = 0, pending = null;
  return {
    document: doc,
    setTimeout: function (fn, ms) {
      var id = ++seq;
      timers.push({ id: id, at: clock.t + (ms || 0), fn: fn });
      return id;
    },
    clearTimeout: function (id) {
      for (var i = 0; i < timers.length; i++) {
        if (timers[i].id === id) { timers.splice(i, 1); return; }
      }
    },
    requestAnimationFrame: function (fn) { pending = fn; return ++seq; },
    cancelAnimationFrame: function () { pending = null; },
    nextFrame: function () { var fn = pending; pending = null; return fn; },
    runTimers: function () {
      var guard = 0;
      while (timers.length && guard++ < 500) {
        var best = 0, i;
        for (i = 1; i < timers.length; i++) { if (timers[i].at < timers[best].at) best = i; }
        var timer = timers.splice(best, 1)[0];
        if (timer.at > clock.t) clock.t = timer.at;
        timer.fn();
      }
      return guard < 500;
    }
  };
}

suite('dos: page wiring', function () {
  test('attach() binds the real markup, boots and paints the display', function () {
    ['bus', 'cpu', 'devices', 'asm', 'disk', 'guest', 'bios', 'machine'].forEach(function (f) {
      require('../lib/' + f + '.js');
    });
    var clock = { t: 0 };
    var real = Object.getOwnPropertyDescriptor(globalThis, 'performance');
    Object.defineProperty(globalThis, 'performance', {
      value: { now: function () { return clock.t; } },
      configurable: true,
      writable: true
    });
    try {
      delete require.cache[require.resolve('../lib/dos-ui.js')];
      var fresh = require('../lib/dos-ui.js');
      var RealMachine = globalThis.I486.Machine;
      var created = [];
      globalThis.I486.Machine = function (opts) {
        var built = new RealMachine(opts);
        created.push(built);
        return built;
      };
      var doc = makeDocument(HTML);
      var win = makeWindow(clock, doc);
      var app = fresh.attach({ window: win, document: doc });
      assert(app !== null, 'attach() returned an app');
      eq(doc.documentElement.dataset.dosReady, '1', 'dosReady flag');
      eq(doc.elements.screen.children.length, ROWS, '25 rows built into the screen');
      eq(doc.elements.off.hidden, false, 'the POWER ON overlay starts visible');

      assert(win.runTimers(), 'the optional module probes settle');
      eq(app.state().powered, true, 'the page brought the machine up');
      eq(doc.elements.off.hidden, true, 'the overlay hides once the machine runs');
      assert(/power: on/.test(doc.elements.log.textContent), 'power in the log');
      assert(/media: (HYFS \d+ sectors|HYN32 image)/.test(doc.elements.log.textContent),
        'boot media in the log: ' + doc.elements.log.textContent.slice(0, 240));

      app.setSpeed(2000000);
      var frames = 0, cb;
      /* POST's prompt window and the boot menu countdown now cost real machine
         cycles (257 per HLT step), so the boot needs seconds of guest time. */
      while (frames < 700) {
        cb = win.nextFrame();
        if (!cb) break;
        clock.t += 16.6667;
        cb();
        frames++;
        if (/HY486 mini-kernel|HYN32/.test(app.text())) break;
      }
      assert(frames > 0, 'the frame loop scheduled itself');
      var shown = app.text();
      var lines = app.screenLines();
      eq(lines.length, ROWS, '25 lines');
      assert(/HY486 mini-kernel|HYN32/.test(shown), 'a kernel banner reached the display: ' +
        JSON.stringify(shown.split('\n')[0].slice(0, 40)));
      if (/HY486 mini-kernel/.test(shown)) {
        eq(lines[0].indexOf('HY486 mini-kernel version 1.00'), 0, 'row 0 banner');
        assert(shown.indexOf('hy486>') >= 0, 'the HY486 prompt');
      }
      var booted = app.state().cycles;
      assert(/class="fg7 bg0"/.test(doc.elements.screen.children[0].innerHTML), 'row 0 carries attribute spans');
      assert(doc.elements.screen.children[6].innerHTML.length > 0, 'row 6 painted');

      assert(/^(REAL|PROTECTED)$/.test(doc.elements.mode.textContent), 'mode read-out: ' + doc.elements.mode.textContent);
      assert(/^[0-9A-F]{4}:[0-9A-F]{4}$/.test(doc.elements.eip.textContent),
        'eip read-out is cs:ip, got ' + JSON.stringify(doc.elements.eip.textContent));
      assert(/^(\d+\/\d+|n\/a)$/.test(doc.elements.tasks.textContent), 'tasks read-out: ' + doc.elements.tasks.textContent);
      eq(doc.elements.status.textContent, 'RUNNING', 'status read-out');
      assert(app.state().cpuCycles > 0, 'cycles spent: ' + app.state().cpuCycles);
      assert(/^\d+(\.\d+)? [Mk]? ?cycles\/s$/.test(doc.elements.ips.textContent),
        'the read-out is a cycle rate, got ' + JSON.stringify(doc.elements.ips.textContent));

      var logLines = doc.elements.log.textContent.split('\n');
      assert(logLines.length <= 200, 'the log is capped at 200 lines, got ' + logLines.length);
      assert(/\[t=/.test(doc.elements.log.textContent), 'the heartbeat reached the log');

      eq(app.press('Enter', true), true, 'press() maps a named key');
      eq(app.press(0x1C, false), true, 'press() takes a raw scancode');
      eq(app.press('no-such-key', true), false, 'unknown keys are refused');

      doc.elements.kb.checked = true;
      doc.elements.kb.listeners.change[0]();
      eq(app.state().capture, true, 'capture follows the checkbox');

      function fire(type, code, target) {
        var list = doc.listeners[type] || [];
        var event = {
          code: code, target: target || doc.body, ctrlKey: false, shiftKey: false,
          altKey: false, metaKey: false, preventDefault: function () {}
        };
        for (var i = 0; i < list.length; i++) list[i](event);
      }
      var queued = app.state().keyboardQueued;
      fire('keydown', 'KeyA', doc.elements.kb);
      assert(app.state().keyboardQueued > queued,
        'a focused checkbox no longer swallows the keyboard: ' + queued + ' -> ' + app.state().keyboardQueued);
      queued = app.state().keyboardQueued;
      fire('keydown', 'KeyA', doc.elements.speed);
      eq(app.state().keyboardQueued, queued, 'a text field keeps its own keys');
      fire('keydown', 'KeyB');
      assert(app.state().keyboardQueued > queued, 'the page body forwards keys once capture is on');
      queued = app.state().keyboardQueued;
      fire('keydown', 'Space', doc.elements.kb);
      eq(app.state().keyboardQueued, queued, 'Space on the capture checkbox stays with the checkbox');
      fire('keyup', 'KeyB');
      assert(/keyboard capture/.test(doc.elements.log.textContent), 'capture changes are logged');

      doc.elements['boot-target'].value = 'hy486';
      doc.elements['boot-target'].listeners.change[0]();
      eq(app.state().target, 'hy486', 'the select writes the target');
      assert(/boot target: hy486/.test(doc.elements.log.textContent), 'target change logged');

      /* The SETUP button latches DEL and reboots, so the CMOS screen is
         reachable at any speed. */
      var mach = created[0];
      assert(mach !== undefined, 'the console built a machine');
      var setupResult = app.setup();
      eq(setupResult.ok, true, 'setup() reports success');
      assert(win.runTimers(), 'setup() built its media');
      assert(/setup: DEL latched, rebooting into CMOS SETUP/.test(doc.elements.log.textContent), 'setup is logged');
      eq(mach.bus.read8(0x059C), 0x53, 'DEL is latched in the BIOS key byte');
      eq(mach.instructions, 0, 'the CPU sits at the reset vector');
      eq(mach.state().cs, 0xF000, 'CS is the reset segment');
      eq(mach.state().eip, 0xFFF0, 'EIP is the reset offset');
      eq(doc.elements['boot-target'].value, 'auto', 'setup asks for the menu target');

      doc.elements.reset.listeners.click[0]();
      eq(app.state().powered, true, 'RESET keeps the machine on');

      doc.elements.power.listeners.click[0]();
      eq(app.state().powered, false, 'POWER toggles the machine off');
      eq(doc.elements.off.hidden, false, 'the POWER ON overlay returns');
      eq(app.state().stopped, true, 'the latched CPU is halted');

      eq(win.DOSApp, app, 'window.DOSApp is the app');
      var keys = ['power', 'reset', 'setup', 'boot', 'setSpeed', 'press', 'text', 'state', 'screenLines'];
      for (var i = 0; i < keys.length; i++) eq(typeof app[keys[i]], 'function', 'DOSApp.' + keys[i] + '()');
      console.log('       page wiring: ' + frames + ' frames, ' + booted +
        ' cycles, log ' + logLines.length + ' lines');
    } finally {
      globalThis.I486.Machine = RealMachine;
      Object.defineProperty(globalThis, 'performance', real);
    }
  });

  test('one guest second costs the same at 60 Hz and at 120 Hz', function () {
    ['bus', 'cpu', 'devices', 'asm', 'disk', 'guest', 'bios', 'machine'].forEach(function (f) {
      require('../lib/' + f + '.js');
    });
    var clock = { t: 0 };
    var real = Object.getOwnPropertyDescriptor(globalThis, 'performance');
    Object.defineProperty(globalThis, 'performance', {
      value: { now: function () { return clock.t; } },
      configurable: true,
      writable: true
    });
    try {
      delete require.cache[require.resolve('../lib/dos-ui.js')];
      var fresh = require('../lib/dos-ui.js');
      var doc = makeDocument(HTML);
      var win = makeWindow(clock, doc);
      var app = fresh.attach({ window: win, document: doc });
      assert(app !== null, 'attach() returned an app');
      assert(win.runTimers(), 'the boot media settled');
      app.setSpeed(2000000);
      var warm = 0, cb;
      while (warm < 400 && !/HY486 mini-kernel|HYN32/.test(app.text())) {
        cb = win.nextFrame();
        if (!cb) break;
        clock.t += 16.6667;
        cb();
        warm++;
      }
      app.setSpeed(1200000);

      function measure(interval, count) {
        var before = app.state().cycles;
        for (var i = 0; i < count; i++) {
          var frame = win.nextFrame();
          if (!frame) break;
          clock.t += interval;
          frame();
        }
        return app.state().cycles - before;
      }
      var at60 = measure(16.6667, 60);
      var at120 = measure(8.33335, 120);
      assert(Math.abs(at60 - 1200000) <= 60000,
        '1 s at 60 Hz is 1.2M machine cycles, got ' + at60);
      assert(Math.abs(at120 - 1200000) <= 60000,
        '1 s at 120 Hz is 1.2M machine cycles, got ' + at120);
      assert(Math.abs(at60 - at120) <= 60000,
        'both frame rates pace the guest alike: ' + at60 + ' vs ' + at120);
      console.log('       dt pacing: 60 Hz ' + at60 + ' cycles, 120 Hz ' + at120 + ' cycles per guest second');

      /* Verify proportional CPS scaling across low, mid, and high speeds */
      var atLow = (app.setSpeed(10), measure(16.6667, 60));
      var atMid = (app.setSpeed(50000), measure(16.6667, 60));
      var atMax = (app.setSpeed(2000000), measure(16.6667, 60));
      assert(atLow <= 300, '10 cps does not runaway at 60+ steps/frame, got ' + atLow);
      assert(Math.abs(atMid - 50000) <= 5000, '50k cps paces accurately, got ' + atMid);
      assert(Math.abs(atMax - 2000000) <= 100000, '2M cps is not prematurely capped, got ' + atMax);
      assert(atLow < atMid && atMid < at60 && at60 < atMax,
        'CPS scales strictly monotonically: ' + atLow + ' < ' + atMid + ' < ' + at60 + ' < ' + atMax);
    } finally {
      Object.defineProperty(globalThis, 'performance', real);
    }
  });
});

if (require.main === module) { process.exit(harness.run() ? 1 : 0); }
