/* i486/lib/dos-ui.js — the standalone DOS page: whole-machine wiring, the VGA
   text renderer and the PS/2 set-1 scancode table. Loads as a classic script or
   through require(); nothing here needs a DOM until attach() is handed one. */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.I486 = root.I486 || {};
  root.I486.DosUI = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var VERSION = '1.1.0';
  var COLS = 80;
  var ROWS = 25;
  var CELLS = COLS * ROWS;
  var TEXT_BASE = 0xB8000;
  var DEFAULT_ATTR = 0x07;
  var SPEED_MIN = 1;
  var SPEED_MAX = 2000000;
  var SPEED_DEFAULT = 1200000;   /* CPU cycles per second: a 486DX-33 sees 1.19 MHz of PIT edges */
  var MAX_STEPS_FRAME = 400000;  /* interrupts-off loops must never freeze the tab */
  var FRAME_CYCLES_MAX = 400000; /* one frame never earns more than a quarter second of guest time */
  var FRAME_MAX_MS = 250;        /* a backgrounded tab must not earn a burst */
  var LOG_MAX = 200;
  var DISK_SECTORS = 0xFFFF;
  var STATUS_MS = 250;
  var BEAT_MS = 2000;
  var RATE_MS = 350;
  var SCRIPT_WAIT_MS = 1500;
  var THEME_KEY = 'i486.theme.v1';
  var FLOPPY_MIN_BYTES = 512;
  var FLOPPY_MAX_BYTES = 2949120; /* up to 2.88 MB standard floppy */
  var FLOPPY_IMAGES = {
    freedos: {
      label: 'FreeDOS 720 KB (A:)',
      path: 'images/freedos722.img'
    }
  };
  var OPTIONAL_MODULES = ['lib/hyn32-servers.js', 'lib/hyn32.js'];

  function globals() {
    return typeof globalThis !== 'undefined' ? globalThis : {};
  }

  function ns() {
    var g = globals();
    return g.I486 || null;
  }

  function clamp(n, lo, hi) {
    n = Number(n);
    if (!isFinite(n)) n = lo;
    return n < lo ? lo : (n > hi ? hi : n);
  }

  function hex(n, width) {
    var s = ((n >>> 0)).toString(16).toUpperCase();
    while (width && s.length < width) s = '0' + s;
    return s;
  }

  /* Guest clock in the unit a person reads at a glance. */
  function formatRate(cps) {
    var n = Number(cps);
    if (!isFinite(n) || n < 0) n = 0;
    if (n >= 1e6) return (n / 1e6).toFixed(2) + ' M cycles/s';
    if (n >= 1e3) return Math.round(n / 1e3) + ' k cycles/s';
    return Math.round(n) + ' cycles/s';
  }

  function errText(err) {
    if (!err) return 'unknown error';
    if (typeof err === 'string') return err;
    if (err.message) return String(err.message);
    return String(err);
  }

  /* performance.now() is host-side pacing only and never reaches the guest; a
     page without it falls back to a synthetic 60 Hz clock. */
  var perf = (typeof performance !== 'undefined' && performance && typeof performance.now === 'function') ? performance : null;
  var tickCount = 0;

  function nowMs() {
    if (perf) return perf.now();
    tickCount += 1;
    return tickCount * 16.6667;
  }

  /* --------------------------------------------------------------- CP437 -- */

  /* 0x00-0x1F: the glyphs the original card printed for control codes. */
  var CP437_LOW = [
    0x0020, 0x263A, 0x263B, 0x2665, 0x2666, 0x2663, 0x2660, 0x2022,
    0x25D8, 0x25CB, 0x25D9, 0x2642, 0x2640, 0x266A, 0x266B, 0x263C,
    0x25BA, 0x25C4, 0x2195, 0x203C, 0x00B6, 0x00A7, 0x25AC, 0x21A8,
    0x2191, 0x2193, 0x2192, 0x2190, 0x221F, 0x2194, 0x25B2, 0x25BC
  ];

  /* 0x80-0xFF: latin-1 letters, box drawing, blocks, greek, math. */
  var CP437_HIGH = [
    0x00C7, 0x00FC, 0x00E9, 0x00E2, 0x00E4, 0x00E0, 0x00E5, 0x00E7,
    0x00EA, 0x00EB, 0x00E8, 0x00EF, 0x00EE, 0x00EC, 0x00C4, 0x00C5,
    0x00C9, 0x00E6, 0x00C6, 0x00F4, 0x00F6, 0x00F2, 0x00FB, 0x00F9,
    0x00FF, 0x00D6, 0x00DC, 0x00A2, 0x00A3, 0x00A5, 0x20A7, 0x0192,
    0x00E1, 0x00ED, 0x00F3, 0x00FA, 0x00F1, 0x00D1, 0x00AA, 0x00BA,
    0x00BF, 0x2310, 0x00AC, 0x00BD, 0x00BC, 0x00A1, 0x00AB, 0x00BB,
    0x2591, 0x2592, 0x2593, 0x2502, 0x2524, 0x2561, 0x2562, 0x2556,
    0x2555, 0x2563, 0x2551, 0x2557, 0x255D, 0x255C, 0x255B, 0x2510,
    0x2514, 0x2534, 0x252C, 0x251C, 0x2500, 0x253C, 0x255E, 0x255F,
    0x255A, 0x2554, 0x2569, 0x2566, 0x2560, 0x2550, 0x256C, 0x2567,
    0x2568, 0x2564, 0x2565, 0x2559, 0x2558, 0x2552, 0x2553, 0x256B,
    0x256A, 0x2518, 0x250C, 0x2588, 0x2584, 0x258C, 0x2590, 0x2580,
    0x03B1, 0x00DF, 0x0393, 0x03C0, 0x03A3, 0x03C3, 0x00B5, 0x03C4,
    0x03A6, 0x0398, 0x03A9, 0x03B4, 0x221E, 0x03C6, 0x03B5, 0x2229,
    0x2261, 0x00B1, 0x2265, 0x2264, 0x2320, 0x2321, 0x00F7, 0x2248,
    0x00B0, 0x2219, 0x00B7, 0x221A, 0x207F, 0x00B2, 0x25A0, 0x00A0
  ];

  var CP437 = (function () {
    var out = [], i;
    for (i = 0; i < CP437_LOW.length; i++) out.push(String.fromCharCode(CP437_LOW[i]));
    for (i = 0x20; i < 0x7F; i++) out.push(String.fromCharCode(i));
    out.push(String.fromCharCode(0x2302));
    for (i = 0; i < CP437_HIGH.length; i++) out.push(String.fromCharCode(CP437_HIGH[i]));
    return out;
  })();

  /* Text handed to the renderer as Unicode is mapped back to a CP437 cell. */
  var CP437_INDEX = (function () {
    var map = {}, i;
    for (i = 1; i < CP437.length; i++) {
      if (!Object.prototype.hasOwnProperty.call(map, CP437[i])) map[CP437[i]] = i;
    }
    return map;
  })();

  function cp437Index(ch) {
    if (ch === ' ') return 0x20;
    if (Object.prototype.hasOwnProperty.call(CP437_INDEX, ch)) return CP437_INDEX[ch];
    return 0x3F;
  }

  /* ------------------------------------------------------- CGA palette ----- */

  var CGA = [
    '#000000', '#0000AA', '#00AA00', '#00AAAA', '#AA0000', '#AA00AA', '#AA5500', '#AAAAAA',
    '#555555', '#5555FF', '#55FF55', '#55FFFF', '#FF5555', '#FF55FF', '#FFFF55', '#FFFFFF'
  ];

  /* --------------------------------------------------------- scancodes ----- */

  /* Set-1 make codes keyed by KeyboardEvent.code. Extended keys keep the E0
     prefix so press() can tell them from their numpad twins; machine.setKey
     masks to the base code the 8042 would have queued behind the prefix. */
  var SCANCODE = {
    Escape: 0x01, Digit1: 0x02, Digit2: 0x03, Digit3: 0x04, Digit4: 0x05,
    Digit5: 0x06, Digit6: 0x07, Digit7: 0x08, Digit8: 0x09, Digit9: 0x0A,
    Digit0: 0x0B, Minus: 0x0C, Equal: 0x0D, Backspace: 0x0E, Tab: 0x0F,
    KeyQ: 0x10, KeyW: 0x11, KeyE: 0x12, KeyR: 0x13, KeyT: 0x14,
    KeyY: 0x15, KeyU: 0x16, KeyI: 0x17, KeyO: 0x18, KeyP: 0x19,
    BracketLeft: 0x1A, BracketRight: 0x1B, Enter: 0x1C, ControlLeft: 0x1D,
    KeyA: 0x1E, KeyS: 0x1F, KeyD: 0x20, KeyF: 0x21, KeyG: 0x22,
    KeyH: 0x23, KeyJ: 0x24, KeyK: 0x25, KeyL: 0x26,
    Semicolon: 0x27, Quote: 0x28, Backquote: 0x29, ShiftLeft: 0x2A, Backslash: 0x2B,
    KeyZ: 0x2C, KeyX: 0x2D, KeyC: 0x2E, KeyV: 0x2F, KeyB: 0x30,
    KeyN: 0x31, KeyM: 0x32,
    Comma: 0x33, Period: 0x34, Slash: 0x35, ShiftRight: 0x36,
    NumpadMultiply: 0x37, AltLeft: 0x38, Space: 0x39, CapsLock: 0x3A,
    F1: 0x3B, F2: 0x3C, F3: 0x3D, F4: 0x3E, F5: 0x3F,
    F6: 0x40, F7: 0x41, F8: 0x42, F9: 0x43, F10: 0x44,
    NumLock: 0x45, ScrollLock: 0x46,
    Numpad7: 0x47, Numpad8: 0x48, Numpad9: 0x49, NumpadSubtract: 0x4A,
    Numpad4: 0x4B, Numpad5: 0x4C, Numpad6: 0x4D, NumpadAdd: 0x4E,
    Numpad1: 0x4F, Numpad2: 0x50, Numpad3: 0x51, Numpad0: 0x52, NumpadDecimal: 0x53,
    F11: 0x57, F12: 0x58,
    NumpadEnter: 0xE01C, ControlRight: 0xE01D, NumpadDivide: 0xE035,
    PrintScreen: 0xE037, AltRight: 0xE038,
    Home: 0xE047, ArrowUp: 0xE048, PageUp: 0xE049, ArrowLeft: 0xE04B,
    ArrowRight: 0xE04D, End: 0xE04F, ArrowDown: 0xE050, PageDown: 0xE051,
    Insert: 0xE052, Delete: 0xE053,
    MetaLeft: 0xE05B, MetaRight: 0xE05C, ContextMenu: 0xE05D
  };

  /* Human names accepted by press() so automation need not know key codes. */
  var KEY_NAMES = {
    ESC: 'Escape', ENTER: 'Enter', RETURN: 'Enter', TAB: 'Tab', SPACE: 'Space',
    BACKSPACE: 'Backspace', DEL: 'Delete', DELETE: 'Delete', INS: 'Insert', INSERT: 'Insert',
    UP: 'ArrowUp', DOWN: 'ArrowDown', LEFT: 'ArrowLeft', RIGHT: 'ArrowRight',
    HOME: 'Home', END: 'End', PGUP: 'PageUp', PGDN: 'PageDown',
    F1: 'F1', F2: 'F2', F3: 'F3', F4: 'F4', F5: 'F5', F6: 'F6',
    F7: 'F7', F8: 'F8', F9: 'F9', F10: 'F10', F11: 'F11', F12: 'F12'
  };

  function scancode(name) {
    if (typeof name === 'number') return name | 0;
    var key = String(name);
    if (Object.prototype.hasOwnProperty.call(SCANCODE, key)) return SCANCODE[key];
    var alias = KEY_NAMES[key.toUpperCase()];
    if (alias && Object.prototype.hasOwnProperty.call(SCANCODE, alias)) return SCANCODE[alias];
    return null;
  }

  /* ---------------------------------------------------------- rendering ---- */

  function attrColors(attr) {
    attr = attr & 0xFF;
    /* The blink bit is drawn as a bright background: a VGA card with blink
       disabled gives 16 background colours, which is what DOS art assumes. */
    return { fg: attr & 0x0F, bg: (attr >>> 4) & 0x0F };
  }

  function attrClass(attr) {
    var c = attrColors(attr);
    return 'fg' + c.fg + ' bg' + c.bg;
  }

  function escapeHtml(text) {
    return String(text).replace(/[&<>]/g, function (ch) {
      return ch === '&' ? '&amp;' : (ch === '<' ? '&lt;' : '&gt;');
    });
  }

  function blankScreen(attr) {
    var chars = new Uint8Array(CELLS), attrs = new Uint8Array(CELLS);
    var a = attr === undefined ? DEFAULT_ATTR : attr & 0xFF;
    chars.fill(0x20);
    attrs.fill(a);
    return { chars: chars, attrs: attrs };
  }

  function isMachine(value) {
    return !!value && typeof value === 'object' &&
      (!!value.vga || typeof value.getScreenText === 'function');
  }

  function isCellWords(value) {
    return !!value && typeof value.length === 'number' && value.length >= CELLS &&
      typeof value[0] === 'number';
  }

  function isLines(value) {
    if (typeof value === 'string') return true;
    if (!value || typeof value.length !== 'number') return false;
    return typeof value[0] === 'string';
  }

  function encodeLines(lines, attr) {
    var out = blankScreen(attr), y, x, line, code;
    for (y = 0; y < ROWS; y++) {
      line = lines[y] === undefined || lines[y] === null ? '' : String(lines[y]);
      for (x = 0; x < COLS; x++) {
        code = x < line.length ? cp437Index(line.charAt(x)) : 0x20;
        out.chars[y * COLS + x] = code;
      }
    }
    return out;
  }

  function decodeCells(words) {
    var out = { chars: new Uint8Array(CELLS), attrs: new Uint8Array(CELLS) };
    var i, word;
    for (i = 0; i < CELLS; i++) {
      word = words[i] || 0;
      out.chars[i] = word & 0xFF;
      out.attrs[i] = (word >>> 8) & 0xFF;
    }
    return out;
  }

  /* Accepts { chars, attrs }, a 2000-entry VGA cell array, 25 text lines, or a
     machine. Anything else is rejected instead of silently drawing garbage. */
  function toCells(source, attr) {
    if (source && source.chars && source.attrs) {
      return { chars: source.chars, attrs: source.attrs };
    }
    if (isMachine(source)) return readScreen(source);
    if (isLines(source)) return encodeLines(typeof source === 'string' ? source.split('\n') : source, attr);
    if (isCellWords(source)) return decodeCells(source);
    if (source && source.text && typeof source.text.length === 'number') return encodeLines(source.text, attr);
    if (!source) return blankScreen(attr);
    throw new Error('renderScreen: unsupported screen source');
  }

  /* One 80-cell row per line, split into runs of equal attribute; the DOM only
     ever sees these spans, so the page never has to know about VGA words. */
  function renderScreen(source, opts) {
    var opt = opts || {};
    var pair = toCells(source, opt.attr);
    var lines = [], text = [], html = [], y, x;
    for (y = 0; y < ROWS; y++) {
      var runs = [], runAttr = -1, runText = '', rowText = '', attr = 0, glyph = '';
      for (x = 0; x < COLS; x++) {
        var i = y * COLS + x;
        attr = (pair.attrs[i] === undefined ? DEFAULT_ATTR : pair.attrs[i]) & 0xFF;
        glyph = CP437[(pair.chars[i] || 0) & 0xFF];
        if (!glyph) glyph = ' ';
        rowText += glyph;
        if (attr !== runAttr) {
          if (runText) runs.push({ attr: runAttr, text: runText });
          runAttr = attr;
          runText = glyph;
        } else {
          runText += glyph;
        }
      }
      if (runText) runs.push({ attr: runAttr, text: runText });
      var parts = [], r;
      for (r = 0; r < runs.length; r++) {
        parts.push('<span class="' + attrClass(runs[r].attr) + '">' + escapeHtml(runs[r].text) + '</span>');
      }
      var rowHtml = parts.join('');
      lines.push({ index: y, text: rowText, runs: runs, html: rowHtml });
      text.push(rowText);
      html.push('<div class="dos-row">' + rowHtml + '</div>');
    }
    return { cols: COLS, rows: ROWS, cells: CELLS, lines: lines, text: text, html: html.join('') };
  }

  /* The text card keeps 80x25 words at 0xB8000 and honours a start address, so
     read the live buffer when the device exposes it, the bus when only memory
     is reachable, and fall back to the trimmed-text shortcut. */
  function readScreen(machine) {
    var chars = new Uint8Array(CELLS), attrs = new Uint8Array(CELLS);
    var vga = machine && machine.vga, bus = machine && machine.bus;
    var i, cell, start;
    if (vga && vga.text && vga.text.length >= CELLS) {
      start = vga.startAddress | 0;
      for (i = 0; i < CELLS; i++) {
        cell = vga.text[(start + i) % CELLS] || 0;
        chars[i] = cell & 0xFF;
        attrs[i] = (cell >>> 8) & 0xFF;
      }
      return { chars: chars, attrs: attrs, source: 'vga' };
    }
    if (bus && typeof bus.read8 === 'function') {
      for (i = 0; i < CELLS; i++) {
        chars[i] = bus.read8(TEXT_BASE + i * 2) & 0xFF;
        attrs[i] = bus.read8(TEXT_BASE + i * 2 + 1) & 0xFF;
      }
      return { chars: chars, attrs: attrs, source: 'bus' };
    }
    if (machine && typeof machine.getScreenText === 'function') {
      var lines = machine.getScreenText() || [];
      return encodeLines(lines, DEFAULT_ATTR);
    }
    return { chars: chars, attrs: attrs, source: 'blank' };
  }

  /* ------------------------------------------------------------ media ------ */

  function textBytes(text) {
    var s = String(text), out = new Uint8Array(s.length), i;
    for (i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 0xFF;
    return out;
  }

  function pushProgram(files, assembler, samples, id, name) {
    var sample = null, built;
    try { sample = samples.get(id); } catch (err) { sample = null; }
    if (!sample || sample.mode !== 'com16') return;
    built = assembler.assemble(sample.source, { bits: 16, origin: 0x100 });
    if (built && built.ok) files.push({ name: name, data: built.bytes });
  }

  function bootFiles(api) {
    var files = [{
      name: 'README.TXT',
      data: textBytes('HY486 / HYFS disk\r\n' +
        'Assembled in the browser at boot time: no image file is shipped.\r\n' +
        'Try: help, dir, type README.TXT, run HELLO.COM\r\n')
    }];
    if (api && api.Assembler && api.Samples) {
      pushProgram(files, api.Assembler, api.Samples, 'hello21', 'HELLO.COM');
      pushProgram(files, api.Assembler, api.Samples, 'fib', 'FIB.COM');
    }
    return files;
  }

  function buildHyDisk(api) {
    if (!api || !api.Guest || typeof api.Guest.build !== 'function') return null;
    try {
      var built = api.Guest.build({ assembler: api.Assembler, files: bootFiles(api), sectors: DISK_SECTORS });
      return { image: built.image, kernelSize: built.kernelSize, sectors: built.sectors, files: built.files.length };
    } catch (err) {
      return { error: errText(err) };
    }
  }

  /* Terminal HLT: CPU executed HLT with IF=0 so no maskable IRQ can wake it.
     Interruptible idle HLT (IF=1, used by BIOS POST/menu/INT 16h and OS idle
     loops) is NOT dead-halted and keeps pacing normally. */
  function isDeadHalted(machine) {
    if (!machine) return false;
    if (typeof machine.isDeadHalted === 'function') return machine.isDeadHalted() === true;
    var cpu = machine.cpu;
    return !!(cpu && cpu.halted === true && (cpu.eflags & 0x200) === 0);
  }

  /* Retire guest work until `budget` machine cycles are spent. The pacing unit
     is machine.cycleCount, not cpu.cycles and not the instruction count: a HLT
     step with IF=1 is one instruction but 257 cycles of machine time, so any
     cheaper unit stretches every waiting loop in the BIOS by 256x. A terminal
     HLT (IF=0), triple fault, or host latch stops immediately without spinning. */
  function stepCycles(machine, budget, maxSteps) {
    var out = { cycles: 0, steps: 0, stopped: false, faulted: false, halted: false };
    var cpu = machine ? machine.cpu : null;
    var limit = maxSteps === undefined ? MAX_STEPS_FRAME : (maxSteps | 0);
    var before, after, delta, spent;
    if (!cpu) return out;
    while (out.cycles < budget && out.steps < limit) {
      if (machine._stopped === true) { out.stopped = true; break; }
      if (cpu.tripleFault === true) { out.faulted = true; break; }
      if (isDeadHalted(machine)) { out.halted = true; break; }
      before = typeof machine.cycleCount === 'number' ? machine.cycleCount : 0;
      try {
        spent = machine.step();
      } catch (err) {
        out.faulted = cpu.tripleFault === true;
        break;
      }
      after = typeof machine.cycleCount === 'number' ? machine.cycleCount : 0;
      delta = after - before;
      if (spent === 0 && delta === 0) {
        if (machine._stopped === true) out.stopped = true;
        else if (cpu.tripleFault === true) out.faulted = true;
        else if (isDeadHalted(machine)) out.halted = true;
        break;
      }
      if (!(delta > 0)) delta = spent > 0 ? spent : 1;
      out.cycles += delta;
      out.steps++;
      if (isDeadHalted(machine)) { out.halted = true; break; }
    }
    if (cpu.tripleFault === true) out.faulted = true;
    return out;
  }

  /* ------------------------------------------------------------ attach ----- */

  function attach(opts) {
    var opt = opts || {};
    var g = globals();
    var win = opt.window || (g && g.window) || null;
    var doc = opt.document || (win && win.document) || null;
    if (!doc || typeof doc.querySelector !== 'function') return null;

    function q(name) {
      try { return doc.querySelector('[data-dos="' + name + '"]'); } catch (err) { return null; }
    }

    var D = {
      root: q('root'), frame: q('frame'), screen: q('screen'), off: q('off'),
      power: q('power'), reset: q('reset'), boot: q('boot'),
      target: q('boot-target'), speed: q('speed'), ips: q('ips'), kb: q('kb'),
      setup: q('setup'), floppyOpen: q('floppy-open'), floppyFile: q('floppy-file'),
      mode: q('mode'), eip: q('eip'), tasks: q('tasks'), status: q('status'),
      log: q('log'), logCount: q('log-count'), logClear: q('log-clear'),
      themeToggle: null
    };
    try {
      D.themeToggle = doc.querySelector('[data-theme-toggle]') || q('theme-toggle');
    } catch (err) {
      D.themeToggle = q('theme-toggle');
    }
    if (!D.screen) return null;

    var S = {
      machine: null, target: 'freedos', latch: '', speed: SPEED_DEFAULT, capture: false,
      powered: false, running: false, raf: 0, rafTimer: false, acc: 0, clock: 0,
      rows: [], rowHtml: [], log: [], logText: '', painted: false,
      t0: 0, cps: 0, rateMark: null, statusAt: 0, beat: 0, screenKey: '', screenAt: 0,
      statusText: '', bootGen: 0, userActed: false, heldKeys: {}, floppyCache: {},
      mods: { ctrl: false, shift: false, alt: false }, app: null
    };

    function defer(fn) {
      if (win && typeof win.setTimeout === 'function') { win.setTimeout(fn, 0); return; }
      fn();
    }

    /* ----------------------------------------------------------- theme ---- */

    function readSavedTheme() {
      try {
        if (win && win.localStorage) {
          var v = win.localStorage.getItem(THEME_KEY);
          if (v === 'light' || v === 'dark') return v;
        }
      } catch (err) {}
      return 'dark';
    }

    function saveTheme(theme) {
      try {
        if (win && win.localStorage) win.localStorage.setItem(THEME_KEY, theme);
      } catch (err) {}
    }

    function applyTheme(theme) {
      var mode = theme === 'light' ? 'light' : 'dark';
      if (doc.documentElement && typeof doc.documentElement.setAttribute === 'function') {
        doc.documentElement.setAttribute('data-theme', mode);
      }
      try {
        var meta = doc.querySelector('meta[name="theme-color"]');
        if (meta && typeof meta.setAttribute === 'function') {
          meta.setAttribute('content', mode === 'light' ? '#faf8f3' : '#13161d');
        }
      } catch (err) {}
      if (D.themeToggle) {
        D.themeToggle.setAttribute('aria-pressed', mode === 'light' ? 'true' : 'false');
        var label = null;
        try {
          if (typeof D.themeToggle.querySelector === 'function') {
            label = D.themeToggle.querySelector('.ed-nav__theme-label');
          }
        } catch (err) { label = null; }
        if (label) label.textContent = mode === 'light' ? 'Ivory' : 'Nocturne';
      }
      return mode;
    }

    function initTheme() {
      var initial = readSavedTheme();
      applyTheme(initial);
      if (D.themeToggle && typeof D.themeToggle.addEventListener === 'function') {
        D.themeToggle.addEventListener('click', function () {
          var cur = 'dark';
          try {
            if (doc.documentElement && typeof doc.documentElement.getAttribute === 'function') {
              cur = doc.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
            }
          } catch (err) { cur = 'dark'; }
          var next = cur === 'light' ? 'dark' : 'light';
          applyTheme(next);
          saveTheme(next);
        });
      }
    }

    /* --------------------------------------------------------- logging ---- */

    function syncLogCount() {
      setText(D.logCount, S.log.length + ' / ' + LOG_MAX);
    }

    function logLine(text) {
      var line = String(text);
      S.log.push(line);
      if (S.log.length > LOG_MAX) S.log.splice(0, S.log.length - LOG_MAX);
      var body = S.log.join('\n');
      if (D.log && body !== S.logText) {
        var ch = typeof D.log.clientHeight === 'number' ? D.log.clientHeight : 0;
        var nearBottom = !ch || (D.log.scrollHeight - D.log.scrollTop - ch) < 32;
        S.logText = body;
        D.log.textContent = body;
        if (nearBottom) D.log.scrollTop = D.log.scrollHeight;
      }
      syncLogCount();
    }

    function clearLog() {
      S.log = [];
      S.logText = '';
      if (D.log) {
        D.log.textContent = '';
        D.log.scrollTop = 0;
      }
      syncLogCount();
    }

    /* Only touch the DOM when a value really changed: the status strip is
       polled several times a second and lives inside a live region. */
    function setText(el, text) {
      if (el && el.textContent !== text) el.textContent = text;
    }

    function setStatus(text, kind) {
      S.statusText = text;
      if (!D.status) return;
      setText(D.status, text);
      D.status.setAttribute('data-kind', kind || 'idle');
    }

    function syncPowerState(kind) {
      if (D.root && typeof D.root.setAttribute === 'function') {
        D.root.setAttribute('data-power', kind || 'off');
      }
      if (D.power && typeof D.power.setAttribute === 'function') {
        D.power.setAttribute('aria-pressed', S.powered ? 'true' : 'false');
      }
    }

    function syncOff(isOff) {
      if (D.off) D.off.hidden = !isOff;
      if (D.screen && D.screen.classList) {
        if (isOff) D.screen.classList.add('is-off');
        else D.screen.classList.remove('is-off');
      }
    }

    /* ------------------------------------------------------ machine ------ */

    function ensureMachine() {
      var api = ns();
      if (S.machine) return S.machine;
      if (!api || typeof api.Machine !== 'function') {
        logLine('core: I486.Machine is missing — open the page with its lib/ folder');
        setStatus('NO CORE', 'bad');
        syncPowerState('fault');
        return null;
      }
      try {
        S.machine = new api.Machine({ ramMB: 32 });
      } catch (err) {
        logLine('machine: ' + errText(err));
        setStatus('NO CORE', 'bad');
        syncPowerState('fault');
        return null;
      }
      S.machine.onFault = function (fault) {
        if (!fault) return;
        logLine('fault: ' + (fault.tripleFault ? 'triple' : 'vector ' + hex(fault.vector, 2)) +
          ' eip=' + hex(fault.eip, 8) + ' err=' + hex(fault.errorCode || 0, 4));
      };
      var rom = S.machine.rom && S.machine.rom.bytes ? S.machine.rom.bytes.length : 0;
      logLine('machine: i486DX · 32 MB RAM · BIOS ROM ' + rom + ' B');
      return S.machine;
    }

    function bootTargetFor(media, want) {
      if (media === 'hy486') return 'hy486';
      return want === 'auto' ? 'auto' : 'hyn32';
    }

    function installMedia(mach, want) {
      var api = ns();
      if (want !== 'hy486' && api && api.HYN32) {
        var built = null;
        try {
          if (typeof api.HYN32.install === 'function') {
            built = api.HYN32.install(mach, {});
          } else if (typeof api.HYN32.build === 'function') {
            built = api.HYN32.build({ assembler: api.Assembler });
            if (built && built.ok && built.image) mach.loadDiskImage(built.image);
          }
        } catch (err) {
          logLine('hyn32: ' + errText(err));
          built = null;
        }
        if (built && built.ok && built.image) {
          logLine('media: HYN32 image ' + built.image.length + ' B, kernel ' +
            (built.stats && built.stats.kernelBytes ? built.stats.kernelBytes : '?') + ' B');
          return 'hyn32';
        }
        logLine('hyn32: unavailable' + (built && built.errors ? ' — ' + errText(built.errors[0]) : '') + ', booting HY486');
      }
      var disk = buildHyDisk(api);
      if (!disk) { logLine('media: no HYFS image builder (I486.Guest missing)'); return null; }
      if (disk.error) { logLine('media: guest build failed — ' + disk.error); return null; }
      try { mach.loadDiskImage(disk.image); } catch (err) { logLine('media: ' + errText(err)); return null; }
      logLine('media: HYFS ' + disk.sectors + ' sectors, kernel ' + disk.kernelSize + ' B, ' + disk.files + ' files');
      return 'hy486';
    }

    function floppySpec(target) {
      return target && Object.prototype.hasOwnProperty.call(FLOPPY_IMAGES, target)
        ? FLOPPY_IMAGES[target] : null;
    }

    function startFloppyBoot(mach, bytes, label, gen) {
      if (gen !== S.bootGen || !S.powered) return false;
      if (typeof mach.bootFloppy !== 'function') {
        logLine('floppy: machine.bootFloppy() is unavailable');
        setStatus('NO FLOPPY', 'bad');
        syncPowerState('fault');
        return false;
      }
      if (!bytes || bytes.length < FLOPPY_MIN_BYTES || bytes.length > FLOPPY_MAX_BYTES) {
        logLine('floppy: invalid image size (' + (bytes ? bytes.length : 0) + ' B)');
        setStatus('NO MEDIA', 'bad');
        syncPowerState('fault');
        return false;
      }
      S.latch = '';
      logLine('floppy: ' + (label || 'A: image') + ' (' + bytes.length + ' B) -> Drive A: (DL=0x00)');
      try {
        mach.bootFloppy(bytes);
      } catch (err) {
        logLine('floppy: ' + errText(err));
        setStatus('NO MEDIA', 'bad');
        syncPowerState('fault');
        return false;
      }
      S.painted = false;
      S.acc = 0;
      S.clock = 0;
      S.cps = 0;
      S.rateMark = null;
      S.screenKey = '';
      S.screenAt = 0;
      setStatus('RUNNING', 'ok');
      syncPowerState('on');
      refreshStatus();
      startLoop();
      return true;
    }

    function bootFloppy(bytes, label) {
      var mach = ensureMachine();
      if (!mach) return false;
      var u8 = bytes instanceof Uint8Array ? bytes : (bytes && bytes.buffer instanceof ArrayBuffer
        ? new Uint8Array(bytes.buffer, bytes.byteOffset || 0, bytes.byteLength || bytes.length)
        : (Array.isArray(bytes) ? Uint8Array.from(bytes) : null));
      if (!u8) {
        logLine('floppy: expected a byte array');
        return false;
      }
      S.userActed = true;
      var gen = ++S.bootGen;
      stopLoop();
      S.powered = true;
      syncOff(false);
      syncPowerState('busy');
      return startFloppyBoot(mach, u8, label || 'Drive A: image', gen);
    }

    function bootDisk(mach, want, gen) {
      setStatus('BUILD ' + want.toUpperCase(), 'busy');
      logLine('boot: target=' + want);
      defer(function () {
        if (gen !== S.bootGen || !S.powered) return;
        if (typeof mach.ejectFloppy === 'function') mach.ejectFloppy();
        var media = installMedia(mach, want);
        if (!media) {
          setStatus('NO MEDIA', 'bad');
          syncPowerState('fault');
          return;
        }
        var code = bootTargetFor(media, want);
        if (typeof mach.setBootTarget === 'function') {
          try { mach.setBootTarget(code); } catch (err) { logLine('setBootTarget: ' + errText(err)); }
        }
        if (S.latch && typeof mach.bootMenuKey === 'function') {
          /* The BIOS reads its key latch from RAM during POST and a warm reboot
             keeps RAM, so latching here is what opens SETUP without a race. */
          try {
            mach.bootMenuKey(S.latch);
            logLine('boot: BIOS key latch ' + S.latch);
          } catch (err) {
            logLine('boot: bootMenuKey failed — ' + errText(err));
          }
        }
        S.latch = '';
        logLine('boot: reset vector 0xFFF0, CMOS target ' + code);
        mach.boot({ target: code });
        S.painted = false;
        S.acc = 0;
        S.clock = 0;
        S.cps = 0;
        S.rateMark = null;
        S.screenKey = '';
        S.screenAt = 0;
        setStatus('RUNNING', 'ok');
        syncPowerState('on');
        refreshStatus();
        startLoop();
      });
      return true;
    }

    function boot(target) {
      var mach = ensureMachine();
      if (!mach) return false;
      if (target !== undefined && target !== null) S.target = String(target);
      var want = S.target;
      var gen = ++S.bootGen;
      stopLoop();
      S.powered = true;
      syncOff(false);
      syncPowerState('busy');
      var fspec = floppySpec(want);
      if (fspec) {
        setStatus('LOAD ' + want.toUpperCase(), 'busy');
        logLine('boot: target=' + want + ' (' + fspec.path + ')');
        if (S.floppyCache[want]) {
          defer(function () { startFloppyBoot(mach, S.floppyCache[want], fspec.label, gen); });
          return true;
        }
        if (!win || typeof win.fetch !== 'function') {
          logLine('floppy: fetch() unavailable for ' + fspec.path + ' — falling back to built-in BIOS/HY486');
          return bootDisk(mach, 'auto', gen);
        }
        win.fetch(fspec.path).then(function (res) {
          if (!res || !res.ok) throw new Error('HTTP ' + (res ? res.status : 'error'));
          return res.arrayBuffer();
        }).then(function (buf) {
          if (gen !== S.bootGen || !S.powered) return;
          var u8 = new Uint8Array(buf);
          if (u8.length < FLOPPY_MIN_BYTES || u8.length > FLOPPY_MAX_BYTES) {
            throw new Error('unexpected image size: ' + u8.length + ' B');
          }
          S.floppyCache[want] = u8;
          startFloppyBoot(mach, u8, fspec.label, gen);
        }).catch(function (err) {
          if (gen !== S.bootGen || !S.powered) return;
          logLine('floppy: failed to load ' + fspec.path + ' (' + errText(err) + ') — falling back to built-in BIOS/HY486');
          bootDisk(mach, 'auto', gen);
        });
        return true;
      }
      return bootDisk(mach, want, gen);
    }

    function powerOff() {
      S.bootGen++;
      S.userActed = true;
      stopLoop();
      releaseAllKeys();
      S.powered = false;
      S.acc = 0;
      S.clock = 0;
      S.cps = 0;
      S.rateMark = null;
      if (S.machine) S.machine.halt();
      S.painted = false;
      paint();
      setStatus('POWER OFF', 'off');
      syncPowerState('off');
      syncOff(true);
      refreshStatus();
      logLine('power: off — the machine is latched, cycles stop');
    }

    function power() {
      var mach = ensureMachine();
      if (!mach) return false;
      if (!S.powered) {
        S.powered = true;
        S.t0 = nowMs();
        S.beat = 0;
        logLine('power: on — running POST from 0xF000:0xFFF0');
      }
      syncOff(false);
      boot(S.target);
      return true;
    }

    /* Latch DEL and boot the menu path: POST's own window is 1.7 s at the
       default rate, which is not enough when the speed is cranked up. */
    function setup() {
      var mach = S.machine || ensureMachine();
      if (!mach) return { ok: false, reason: 'no machine' };
      if (typeof mach.bootMenuKey !== 'function') {
        return { ok: false, reason: 'this machine has no bootMenuKey()' };
      }
      S.userActed = true;
      if (!S.powered) {
        S.powered = true;
        S.t0 = nowMs();
        S.beat = 0;
      }
      S.latch = 'del';
      S.target = 'auto';
      if (D.target) D.target.value = 'auto';
      logLine('setup: DEL latched, rebooting into CMOS SETUP');
      syncOff(false);
      boot('auto');
      return { ok: true };
    }

    function reset() {
      var mach = S.machine || ensureMachine();
      if (!mach) return false;
      S.userActed = true;
      if (!S.powered) return power();
      S.bootGen++;
      releaseAllKeys();
      logLine('reset: hardware reset pin, RAM kept');
      mach.reboot();
      S.painted = false;
      S.acc = 0;
      S.clock = 0;
      S.cps = 0;
      S.rateMark = null;
      setStatus('POST', 'busy');
      syncPowerState('busy');
      syncOff(false);
      refreshStatus();
      startLoop();
      return true;
    }

    /* --------------------------------------------------------- loop ------ */

    function startLoop() {
      S.running = true;
      schedule();
    }

    function stopLoop() {
      S.running = false;
      if (!S.raf) return;
      if (S.rafTimer) { if (win && win.clearTimeout) win.clearTimeout(S.raf); }
      else if (win && typeof win.cancelAnimationFrame === 'function') win.cancelAnimationFrame(S.raf);
      S.raf = 0;
      S.rafTimer = false;
    }

    function schedule() {
      if (S.raf || !S.running || !win) return;
      if (typeof win.requestAnimationFrame === 'function') {
        S.rafTimer = false;
        S.raf = win.requestAnimationFrame(frame);
      } else {
        S.rafTimer = true;
        S.raf = win.setTimeout(frame, 16);
      }
    }

    function frame() {
      S.raf = 0;
      if (!S.running || !S.powered) {
        S.running = false;
        return;
      }
      var now = nowMs();
      var dt = S.clock ? clamp(now - S.clock, 0, FRAME_MAX_MS) : 16.6667;
      S.clock = now;
      var mach = S.machine;
      if (mach) {
        /* speed is machine cycles per second, so a frame owes speed * dt
           cycles — exactly speed / 60 on a 60 Hz display. Fractional carry and
           overshoot debt (e.g. a 257-cycle HLT step at low CPS) are preserved
           in S.acc so low, medium and high speeds all pace proportionally. */
        S.acc += (S.speed * dt) / 1000;
        if (S.acc > FRAME_CYCLES_MAX) S.acc = FRAME_CYCLES_MAX;
        var budget = S.acc >= 1 ? Math.floor(S.acc) : 0;
        if (budget > FRAME_CYCLES_MAX) budget = FRAME_CYCLES_MAX;
        if (budget > 0) {
          var ran = stepCycles(mach, budget, MAX_STEPS_FRAME);
          S.acc -= ran.cycles;
          if (S.acc < -FRAME_CYCLES_MAX) S.acc = -FRAME_CYCLES_MAX;
          if (ran.faulted) {
            paint();
            S.cps = 0;
            S.rateMark = null;
            S.acc = 0;
            S.clock = 0;
            setStatus('TRIPLE FAULT', 'bad');
            syncPowerState('fault');
            refreshStatus();
            stopLoop();
            logLine('cpu: triple fault — execution stopped');
            return;
          }
          if (ran.halted) {
            /* Terminal HLT (IF=0): no maskable IRQ can wake the CPU, so stop the
               host loop cleanly and freeze cycles until RESET / BOOT / POWER. */
            paint();
            S.cps = 0;
            S.rateMark = null;
            S.acc = 0;
            S.clock = 0;
            setStatus('HALTED', 'busy');
            syncPowerState('halted');
            refreshStatus();
            stopLoop();
            logLine('cpu: HLT with IF=0 — machine halted, cycles stopped');
            return;
          }
          if (ran.stopped) {
            /* The machine was latched mid-frame: stop painting and stop asking
               for frames until POWER or BOOT starts it again. */
            paint();
            S.cps = 0;
            S.rateMark = null;
            S.acc = 0;
            S.clock = 0;
            refreshStatus();
            stopLoop();
            return;
          }
          if (S.statusText === 'POST' && mach.cpu && (mach.cpu.cs.sel & 0xFFFF) !== 0xF000) {
            setStatus('RUNNING', 'ok');
            syncPowerState('on');
          }
        }
        if (mach.vga && mach.vga.dirty) {
          mach.vga.dirty = false;
          paint();
        } else if (!S.painted) {
          paint();
        }
      } else if (!S.painted) {
        paint();
      }
      tickRate(now);
      if (!S.statusAt || now - S.statusAt >= STATUS_MS) {
        S.statusAt = now;
        refreshStatus();
        heartbeat(now);
      }
      schedule();
    }

    /* The read-out is cycles over real seconds: it stays honest whatever the
       guest is doing, busy or idle. */
    function tickRate(now) {
      var cycles = S.machine && typeof S.machine.cycleCount === 'number' ? S.machine.cycleCount : 0;
      if (!S.rateMark) { S.rateMark = { t: now, c: cycles }; return; }
      var dt = now - S.rateMark.t;
      if (dt < RATE_MS) return;
      var delta = cycles - S.rateMark.c;
      S.cps = delta > 0 ? (delta * 1000 / dt) : 0;
      S.rateMark = { t: now, c: cycles };
    }

    /* -------------------------------------------------------- painting --- */

    function buildRows() {
      while (D.screen.firstChild) D.screen.removeChild(D.screen.firstChild);
      S.rows = [];
      S.rowHtml = [];
      for (var y = 0; y < ROWS; y++) {
        var row = doc.createElement('div');
        row.className = 'dos-row';
        D.screen.appendChild(row);
        S.rows.push(row);
        S.rowHtml.push('');
      }
      S.painted = false;
    }

    function paint() {
      var model = renderScreen(S.machine && S.powered ? readScreen(S.machine) : blankScreen(DEFAULT_ATTR));
      for (var y = 0; y < ROWS; y++) {
        if (model.lines[y].html !== S.rowHtml[y]) {
          S.rowHtml[y] = model.lines[y].html;
          if (S.rows[y]) S.rows[y].innerHTML = model.lines[y].html;
        }
      }
      S.painted = true;
      if (S.powered) watchScreen(model);
    }

    /* The log doubles as a boot trace: every time the headline of the display
       changes (POST banner, menu, kernel banner, prompt) it lands in the log. */
    function watchScreen(model) {
      var head = '';
      for (var y = 0; y < ROWS; y++) {
        head = model.text[y].replace(/\s+$/, '');
        if (head) break;
      }
      if (head === S.screenKey) return;
      var now = nowMs();
      /* A boot flips several screens fast; hold the line back rather than drop it. */
      if (S.screenAt && now - S.screenAt < 250) return;
      S.screenKey = head;
      S.screenAt = now;
      if (head) logLine('screen: ' + head.slice(0, 68));
    }

    function refreshStatus() {
      var st = S.machine && S.powered ? S.machine.state() : null;
      setText(D.mode, st ? String(st.mode).toUpperCase() : 'OFF');
      setText(D.eip, st ? hex(st.cs, 4) + ':' + hex(st.eip, 4) : '----:----');
      setText(D.tasks, st ? taskText() : 'n/a');
      setText(D.ips, formatRate(S.powered ? S.cps : 0));
    }

    function k32Info() {
      var api = ns();
      if (!S.machine || !api || !api.HYN32 || typeof api.HYN32.info !== 'function') return null;
      try { return api.HYN32.info(S.machine); } catch (err) { return null; }
    }

    function taskText() {
      var info = k32Info();
      if (!info || !info.ok || !info.tasks) return 'n/a';
      var live = 0;
      for (var i = 0; i < info.tasks.length; i++) {
        var task = info.tasks[i];
        if (task && (task.pid || task.name)) live++;
      }
      return live + '/' + info.tasks.length;
    }

    function heartbeat(now) {
      if (!S.running || !S.powered) return;
      if (now - S.beat < BEAT_MS) return;
      S.beat = now;
      var st = S.machine ? S.machine.state() : null;
      var secs = ((now - S.t0) / 1000).toFixed(1);
      var cycles = S.machine && typeof S.machine.cycleCount === 'number' ? S.machine.cycleCount : 0;
      logLine('[t=' + secs + 's] ' + (st
        ? st.mode + ' ' + hex(st.cs, 4) + ':' + hex(st.eip, 4) + ' · ' + cycles + ' cycles · ' + formatRate(S.cps)
        : 'no machine'));
      var info = k32Info();
      if (info && info.ok) {
        var names = (info.tasks || []).map(function (t) { return t.name; }).filter(Boolean).join(' ');
        var magic = String(info.magic == null ? '' : info.magic).toUpperCase() === 'HYNS' ? 'HYNS' : String(info.magic);
        logLine('kernel: ' + magic + ' · ticks ' + info.ticks + ' · ' + (info.tasks ? info.tasks.length : 0) +
          ' task(s)' + (names ? ' (' + names + ')' : '') + ' · ' + (info.counters && info.counters.syscallCount !== undefined
            ? 'syscalls ' + info.counters.syscallCount : ''));
      }
    }

    /* ------------------------------------------------------- keyboard ---- */

    function trackMods(event) {
      S.mods.ctrl = event.ctrlKey === true;
      S.mods.shift = event.shiftKey === true;
      S.mods.alt = event.altKey === true;
    }

    /* Only a field that takes typed text owns the keyboard. A checkbox or a
       button keeps focus after a click, and swallowing every key there is what
       makes "tick capture, then type" appear dead. */
    function typing(el) {
      if (!el || !el.tagName) return false;
      if (el.isContentEditable === true) return true;
      var tag = String(el.tagName).toUpperCase();
      if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
      if (tag !== 'INPUT') return false;
      var type = String(el.type || 'text').toLowerCase();
      return type !== 'checkbox' && type !== 'radio' && type !== 'button' && type !== 'submit' && type !== 'reset';
    }

    function press(code, down) {
      var mach = S.machine || ensureMachine();
      if (!mach) return false;
      var scanned = scancode(code);
      if (scanned === null) return false;
      mach.setKey(scanned, down !== false);
      return true;
    }

    function releaseAllKeys() {
      var key;
      for (key in S.heldKeys) {
        if (!Object.prototype.hasOwnProperty.call(S.heldKeys, key)) continue;
        delete S.heldKeys[key];
        if (S.machine) press(Number(key), false);
      }
      S.mods.ctrl = false;
      S.mods.shift = false;
      S.mods.alt = false;
    }

    function syncCaptureUi() {
      if (D.frame && D.frame.classList) D.frame.classList.toggle('is-captured', S.capture);
      if (D.kb && D.kb.parentNode && D.kb.parentNode.classList) {
        D.kb.parentNode.classList.toggle('is-active', S.capture);
      }
    }

    function onKeyDown(event) {
      trackMods(event);
      if (event.isComposing === true) return;
      if (!S.capture || !S.powered || typing(event.target)) return;
      if (event.ctrlKey || event.metaKey) return;
      /* Shift+Esc releases keyboard capture without stealing bare Escape from
         BIOS CMOS Setup or the boot menu. */
      if (event.code === 'Escape' && event.shiftKey && !event.altKey) {
        if (typeof event.preventDefault === 'function') event.preventDefault();
        setCapture(false);
        return;
      }
      /* Space on the capture checkbox still belongs to the checkbox. */
      if (event.code === 'Space' && event.target === D.kb) return;
      var code = scancode(event.code);
      if (code === null) return;
      if (typeof event.preventDefault === 'function') event.preventDefault();
      S.heldKeys[code] = true;
      press(code, true);
    }

    function onKeyUp(event) {
      trackMods(event);
      var code = scancode(event.code);
      if (code === null) return;
      if (Object.prototype.hasOwnProperty.call(S.heldKeys, code)) {
        delete S.heldKeys[code];
        if (typeof event.preventDefault === 'function' && !event.ctrlKey && !event.metaKey) event.preventDefault();
        if (S.powered) press(code, false);
        return;
      }
      if (!S.capture || !S.powered || typing(event.target)) return;
      if (typeof event.preventDefault === 'function' && !event.ctrlKey && !event.metaKey) event.preventDefault();
      press(code, false);
    }

    function setCapture(on) {
      var next = on === true;
      if (!next) releaseAllKeys();
      S.capture = next;
      if (D.kb && D.kb.checked !== S.capture) D.kb.checked = S.capture;
      syncCaptureUi();
      logLine('keyboard capture ' + (S.capture ? 'on — keys go to port 0x60 (Shift+Esc releases)' : 'off — the page keeps its keys'));
    }

    /* -------------------------------------------------------- setSpeed --- */

    function setSpeed(value, quiet, preserveInput) {
      var raw = value === null || value === undefined ? '' : String(value).trim();
      if (preserveInput && raw === '') return S.speed;
      var n = Math.round(Number(raw));
      if (!isFinite(n) || raw === '') n = S.speed;
      var next = clamp(n, SPEED_MIN, SPEED_MAX);
      var changed = next !== S.speed;
      S.speed = next;
      if (changed) {
        S.acc = 0;
        S.rateMark = null;
      }
      if (!preserveInput && D.speed && String(D.speed.value) !== String(S.speed)) {
        D.speed.value = String(S.speed);
      }
      if (!quiet) logLine('speed: ' + S.speed + ' cycles/s (' + Math.round(S.speed / 60) + ' cycles per frame at 60 Hz)');
      return S.speed;
    }

    /* ------------------------------------------------------------ api ---- */

    function screenLines() {
      return renderScreen(S.machine ? readScreen(S.machine) : blankScreen(DEFAULT_ATTR)).text.slice();
    }

    function text() {
      return screenLines().join('\n');
    }

    function state() {
      var out = {}, st = S.machine ? S.machine.state() : null, k;
      if (st) {
        for (k in st) { if (Object.prototype.hasOwnProperty.call(st, k)) out[k] = st[k]; }
      }
      /* cycles is the pacing unit (machine time, interruptible HLT included);
         cpuCycles is the CPU's own retire counter. */
      out.cycles = S.machine && typeof S.machine.cycleCount === 'number' ? S.machine.cycleCount : 0;
      out.cpuCycles = S.machine && S.machine.cpu ? S.machine.cpu.cycles : 0;
      out.deadHalted = isDeadHalted(S.machine);
      out.powered = S.powered;
      out.running = S.running;
      out.target = S.target;
      out.speed = S.speed;          /* CPU cycles per second */
      out.capture = S.capture;
      out.cps = Math.round(S.cps);
      out.keyboardQueued = S.machine && S.machine.keyboard && typeof S.machine.keyboard.pending === 'function'
        ? S.machine.keyboard.pending() : 0;
      out.modifiers = { ctrl: S.mods.ctrl, shift: S.mods.shift, alt: S.mods.alt };
      out.logLines = S.log.length;
      return out;
    }

    var app = {
      power: power,
      powerOff: powerOff,
      reset: reset,
      setup: setup,
      boot: boot,
      bootFloppy: bootFloppy,
      setSpeed: setSpeed,
      press: press,
      text: text,
      state: state,
      screenLines: screenLines,
      clearLog: clearLog
    };
    S.app = app;

    /* ------------------------------------------------------ wiring ------ */

    initTheme();

    if (D.power) D.power.addEventListener('click', function () {
      S.userActed = true;
      if (S.powered) powerOff(); else power();
    });
    if (D.setup) D.setup.addEventListener('click', function () { setup(); });
    if (D.reset) D.reset.addEventListener('click', function () { reset(); });
    if (D.boot) D.boot.addEventListener('click', function () {
      S.userActed = true;
      if (S.powered) boot(S.target); else power();
    });
    if (D.logClear) D.logClear.addEventListener('click', function () { clearLog(); });
    if (D.target) {
      S.target = D.target.value || 'freedos';
      D.target.addEventListener('change', function () {
        S.target = D.target.value || 'freedos';
        if (floppySpec(S.target)) {
          logLine('boot target: ' + S.target + ' (press BOOT to load Drive A:)');
          return;
        }
        logLine('boot target: ' + S.target);
        if (S.machine && typeof S.machine.setBootTarget === 'function') {
          try { S.machine.setBootTarget(S.target); } catch (err) { logLine('setBootTarget: ' + errText(err)); }
        }
      });
    }
    if (D.floppyOpen && D.floppyFile) {
      D.floppyOpen.addEventListener('click', function () {
        if (typeof D.floppyFile.click === 'function') D.floppyFile.click();
      });
      D.floppyFile.addEventListener('change', function () {
        var file = D.floppyFile.files && D.floppyFile.files[0];
        D.floppyFile.value = '';
        if (!file) return;
        if (file.size < FLOPPY_MIN_BYTES || file.size > FLOPPY_MAX_BYTES) {
          logLine('floppy: rejected ' + file.name + ' (' + file.size + ' B; expected 512 B .. 2.88 MB)');
          return;
        }
        if (typeof file.arrayBuffer === 'function') {
          file.arrayBuffer().then(function (buf) {
            bootFloppy(new Uint8Array(buf), file.name);
          }).catch(function (err) {
            logLine('floppy: read failed — ' + errText(err));
          });
        }
      });
    }
    if (D.speed) {
      S.speed = clamp(parseInt(D.speed.value, 10) || SPEED_DEFAULT, SPEED_MIN, SPEED_MAX);
      D.speed.value = String(S.speed);
      D.speed.addEventListener('input', function () { setSpeed(D.speed.value, true, true); });
      D.speed.addEventListener('change', function () { setSpeed(D.speed.value, false, false); });
      D.speed.addEventListener('keydown', function (ev) {
        if (ev && ev.key === 'Enter') setSpeed(D.speed.value, false, false);
      });
    }
    if (D.kb) {
      S.capture = D.kb.checked === true;
      syncCaptureUi();
      D.kb.addEventListener('change', function () { setCapture(D.kb.checked === true); });
    }
    doc.addEventListener('keydown', onKeyDown);
    doc.addEventListener('keyup', onKeyUp);
    if (win && typeof win.addEventListener === 'function') {
      win.addEventListener('blur', function () { releaseAllKeys(); });
    }
    if (typeof doc.addEventListener === 'function') {
      doc.addEventListener('visibilitychange', function () {
        if (doc.hidden) releaseAllKeys();
      });
    }

    /* ------------------------------------------------- bootstrap -------- */

    buildRows();
    S.t0 = nowMs();
    paint();
    syncOff(true);
    syncPowerState('off');
    setStatus('POWER ON', 'idle');
    refreshStatus();
    logLine('i486 DOS console ' + VERSION + ' · 80x25 text mode 3 · press POWER to run POST');
    logLine('keys: DEL opens SETUP, F8 the boot menu (tick capture first)');

    function loadOptional(list, index, done) {
      if (!win || !doc || index >= list.length) { done(); return; }
      var src = list[index];
      var el = doc.createElement('script');
      var settled = false;
      function settle(ok) {
        if (settled) return;
        settled = true;
        logLine('module: ' + src + (ok ? ' loaded' : ' absent — booting HY486'));
        loadOptional(list, index + 1, done);
      }
      el.async = false;
      el.onload = function () { settle(true); };
      el.onerror = function () { settle(false); };
      el.src = src;
      (doc.head || doc.body).appendChild(el);
      /* A missing file fires onerror, but a stalled request would hold the
         machine off forever: give the probe a ceiling. */
      if (win.setTimeout) win.setTimeout(function () { settle(false); }, SCRIPT_WAIT_MS);
    }

    if (win && win.DOSApp === undefined) win.DOSApp = app;
    if (doc.documentElement && doc.documentElement.dataset) doc.documentElement.dataset.dosReady = '1';

    loadOptional(OPTIONAL_MODULES, 0, function () {
      if (!S.userActed && !S.powered) power();
    });
    return app;
  }

  /* Automation entry point: latch DEL and reboot into SETUP through whatever
     console is attached. Without a document there is nothing to drive, so it
     reports instead of throwing. */
  function setup(opts) {
    var opt = opts || {};
    var g = globals();
    var win = opt.window || (g && g.window) || null;
    var doc = opt.document || (win && win.document) || null;
    if (!doc || typeof doc.querySelector !== 'function') {
      return { ok: false, reason: 'no document: nothing to reboot' };
    }
    var app = opt.app || (win && win.DOSApp) || attach({ window: win, document: doc });
    if (!app || typeof app.setup !== 'function') {
      return { ok: false, reason: 'the console is not attached' };
    }
    return app.setup();
  }

  /* A page that loads this file with a defer attribute is parsed but not yet
     fired DOMContentLoaded, so attach right away; attach() itself refuses to
     run without a document. */
  function autoAttach() {
    var g = globals();
    var win = g && g.window;
    if (!win || !win.document) return null;
    return attach({ window: win, document: win.document });
  }

  (function bootstrap() {
    var g = globals();
    if (!g || !g.window || !g.document) return;
    if (g.document.readyState === 'loading' && typeof g.document.addEventListener === 'function') {
      g.document.addEventListener('DOMContentLoaded', function () { autoAttach(); });
      return;
    }
    autoAttach();
  })();

  return {
    version: VERSION,
    CP437: CP437,
    CGA: CGA,
    SCANCODE: SCANCODE,
    KEY_NAMES: KEY_NAMES,
    scancode: scancode,
    isDeadHalted: isDeadHalted,
    stepCycles: stepCycles,
    setup: setup,
    attrColors: attrColors,
    readScreen: readScreen,
    renderScreen: renderScreen,
    attach: attach
  };
});
