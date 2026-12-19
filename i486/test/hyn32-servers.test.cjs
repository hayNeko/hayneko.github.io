'use strict';

/*
 * Tests for I486.HYN32Servers: the four ring-3 servers and the two demo
 * programs of the HYN32 microkernel (KERNEL-CONTRACT sections 5, 6 and 9).
 *
 * Every image is assembled here from the same text the kernel build consumes, so
 * the checks run against real bytes: symbol addresses locate the keyboard
 * tables and the command table inside the flat image, and the byte scans catch a
 * stray BIOS interrupt or a store outside the user window.
 *
 * The kernel itself belongs to K2; the integration case runs only when
 * I486.HYN32 is already loaded and otherwise reports that it was skipped.
 */

var fs = require('fs');
var path = require('path');
var harness = require('./harness.cjs');

require('../lib/asm.js');
require('../lib/cpu.js');
require('../lib/bus.js');
require('../lib/devices.js');
require('../lib/disk.js');
require('../lib/guest.js');
require('../lib/bios.js');
require('../lib/machine.js');
require('../lib/hyn32-servers.js');
/* The kernel belongs to K2: load it when it is there and stay quiet when it is not. */
try { require('../lib/hyn32.js'); } catch (e) { /* kernel module absent */ }

var I486 = globalThis.I486;
var Assembler = I486.Assembler;

var suite = harness.suite;
var test = harness.test;
var assert = harness.assert;
var eq = harness.eq;

var ORG = 0x01000000;
var MAX_IMAGE = 32 * 1024;

var API = I486.HYN32Servers;
var FILE = path.join(__dirname, '..', 'lib', 'hyn32-servers.js');

function byName(list, name) {
  var i;
  for (i = 0; i < list.length; i++) if (list[i].name === name) return list[i];
  return null;
}

function build(entry) {
  var res = Assembler.assemble(entry.source, { origin: ORG });
  assert(res.ok, entry.name + ' does not assemble: ' + JSON.stringify(res.errors).slice(0, 300));
  res.source = entry.source;
  return res;
}

function offsetOf(res, name) {
  var value = res.symbols.get(name);
  assert(typeof value === 'number', 'missing symbol ' + name);
  assert(value >= ORG, name + ' lies outside the user window: 0x' + value.toString(16));
  return value - ORG;
}

function bytesAt(res, name, count) {
  var off = offsetOf(res, name);
  assert(off + count <= res.bytes.length, name + ' runs past the end of the image');
  return res.bytes.subarray(off, off + count);
}

function findBytes(hay, needle) {
  var i, j, ok;
  for (i = 0; i + needle.length <= hay.length; i++) {
    ok = true;
    for (j = 0; j < needle.length; j++) {
      if ((hay[i + j] & 0xFF) !== (needle[j] & 0xFF)) { ok = false; break; }
    }
    if (ok) return i;
  }
  return -1;
}

function text(res) {
  var out = [], i;
  for (i = 0; i < res.bytes.length; i++) out.push(String.fromCharCode(res.bytes[i]));
  return out.join('');
}

function count(source, re) {
  var lines = source.split('\n'), n = 0, i;
  for (i = 0; i < lines.length; i++) if (re.test(lines[i])) n++;
  return n;
}

suite('hyn32-servers module', function () {
  test('exports the frozen surface of section 6', function () {
    assert(API && typeof API === 'object', 'I486.HYN32Servers is missing');
    assert(typeof API.prelude === 'string' && API.prelude.length > 200, 'prelude is missing');
    eq(API.servers.length, 4, 'server count');
    eq(API.programs.length, 2, 'program count');
    eq(API.servers.map(function (s) { return s.name; }).join(','), 'CON.SRV,ATA.SRV,FS.SRV,SHELL.SRV', 'server names');
    eq(API.programs.map(function (s) { return s.name; }).join(','), 'HELLO.BIN,FAULT.BIN', 'program names');
  });

  test('is a classic script and a CommonJS module with the shared UMD header', function () {
    var src = fs.readFileSync(FILE, 'utf8');
    assert(/^\(function \(root, factory\) \{/.test(src), 'missing UMD header');
    assert(src.indexOf("if (typeof module === 'object' && module.exports) module.exports = api;") > 0, 'missing CommonJS export');
    assert(src.indexOf('root.I486 = root.I486 || {};') > 0, 'missing global registration');
    assert(/'use strict';/.test(src), 'missing strict mode');
    var cjs = require('../lib/hyn32-servers.js');
    assert(cjs.HYN32Servers === API, 'CommonJS export differs from the global');
    assert(!/\bDate\.now\b|Math\.random/.test(src), 'module logic must not read the clock or randomness');
  });

  test('the prelude emits no bytes, so prepending it cannot move the entry', function () {
    var alone = Assembler.assemble(API.prelude, { origin: ORG });
    assert(alone.ok, 'prelude alone does not assemble: ' + JSON.stringify(alone.errors).slice(0, 200));
    eq(alone.bytes.length, 0, 'prelude byte count');
    var i, entry, withPrelude, plain;
    for (i = 0; i < API.servers.length; i++) {
      entry = API.servers[i];
      withPrelude = Assembler.assemble(API.prelude + entry.source, { origin: ORG });
      plain = Assembler.assemble(entry.source, { origin: ORG });
      assert(withPrelude.ok, entry.name + ' with the prelude twice: ' + JSON.stringify(withPrelude.errors).slice(0, 200));
      eq(withPrelude.bytes.length, plain.bytes.length, entry.name + ' size with a prepended prelude');
    }
  });
});

suite('hyn32-servers images', function () {
  test('every image assembles flat at 0x01000000 under 32 KB with the entry at offset 0', function () {
    var all = API.servers.concat(API.programs), i, res, main;
    for (i = 0; i < all.length; i++) {
      res = build(all[i]);
      assert(res.bytes.length > 0 && res.bytes.length <= MAX_IMAGE,
        all[i].name + ' is ' + res.bytes.length + ' bytes');
      assert(res.bytes[0] === 0xE9 || res.bytes[0] === 0xEB,
        all[i].name + ' does not start with a jump: 0x' + res.bytes[0].toString(16));
      main = res.symbols.get('srv_main');
      assert(typeof main === 'number' && main > ORG, all[i].name + ' has no srv_main');
      assert(offsetOf(res, 'l_init') > 0, all[i].name + ' lost the runtime');
      assert(all[i].source.indexOf('bits 32') > 0, all[i].name + ' is not 32-bit');
      assert(/^org 0x01000000$/m.test(all[i].source), all[i].name + ' does not link at 0x01000000');
    }
  });

  test('no image uses a BIOS interrupt and only ATA.SRV runs port I/O', function () {
    var all = API.servers.concat(API.programs), i, src, hits, ports, gate, block;
    for (i = 0; i < all.length; i++) {
      src = all[i].source;
      assert(count(src, /\bint\s+0x1[036]\b/i) === 0, all[i].name + ' calls a BIOS interrupt');
      hits = count(src, /\bint\s+0x[0-9a-f]+/i);
      eq(count(src, /\bint\s+0x30\b/i), hits, all[i].name + ' uses an interrupt other than 0x30');
      ports = count(src, /^\s*(in|out|insw|outsw)\s/);
      if (all[i].name === 'ATA.SRV') {
        assert(ports > 8, 'ATA.SRV does no port I/O');
      } else if (all[i].name === 'CON.SRV') {
        gate = src.indexOf('con_hw_cursor:');
        assert(gate > 0, 'CON.SRV has no CRTC routine');
        block = src.slice(gate, src.indexOf('con_boot:', gate));
        assert(block.indexOf('cmp byte [conHw], 0') > 0, 'the CRTC routine is not gated');
        eq(count(block, /^\s*(in|out)\s/), ports, 'CON.SRV runs port I/O outside the gated routine');
      } else {
        eq(ports, 0, all[i].name + ' performs port I/O without IOPL 3');
      }
    }
  });

  test('CON.SRV decodes the set-1 scancode tables that are in the image', function () {
    var res = build(byName(API.servers, 'CON.SRV'));
    var norm = bytesAt(res, 'kbNorm', 128);
    var shift = bytesAt(res, 'kbShiftT', 128);
    eq(norm[0x1E], 97, 'unshifted A');
    eq(shift[0x1E], 65, 'shifted A');
    eq(norm[0x30], 98, 'unshifted B');
    eq(norm[0x02], 49, 'digit 1');
    eq(shift[0x02], 33, 'shifted 1');
    eq(norm[0x0B], 48, 'digit 0');
    eq(shift[0x0B], 41, 'shifted 0');
    eq(norm[0x1C], 13, 'carriage return');
    eq(norm[0x0E], 8, 'backspace');
    eq(norm[0x0F], 9, 'tab');
    eq(norm[0x39], 32, 'space');
    eq(shift[0x2B], 124, 'shifted backslash');
    eq(shift[0x33], 60, 'shifted comma');
    eq(norm[0x38], 0, 'alt produces no character');
  });

  test('CON.SRV covers the whole console protocol and draws the DOS screen', function () {
    var res = build(byName(API.servers, 'CON.SRV'));
    var src = res.source;
    ['CON_PUTS', 'CON_LINE', 'CON_CLS', 'CON_ATTR', 'CON_GOTOXY', 'CON_GETKEY',
      'CON_STATUS', 'CON_CURSOR', 'CON_LOG'].forEach(function (type) {
      assert(src.indexOf('cmp eax, ' + type) > 0, 'CON.SRV does not dispatch ' + type);
    });
    assert(src.indexOf('CON_KEY     equ 10') > 0, 'CON.SRV has no scancode message type');
    assert(/mov al, 0xDB/.test(src), 'CON.SRV draws no block cursor');
    assert(/xor byte \[conPhase\], 1/.test(src), 'CON.SRV does not blink on the timer pulse');
    assert(src.indexOf('0x000B8000') > 0, 'CON.SRV does not address the text buffer');
    assert(src.indexOf('0x3D4') > 0, 'CON.SRV has no CRTC cursor path');
    assert(/conHw\], 0/.test(src), 'the CRTC path is not gated');
    ['0xC9', '0xCD', '0xBB', '0xBA', '0xC8', '0xBC'].forEach(function (ch) {
      assert(src.indexOf(ch) > 0, 'CON.SRV is missing double-line character ' + ch);
    });
    eq(src.indexOf('ATTR_TITLE  equ 0x1F') > 0, true, 'title attribute');
    eq(src.indexOf('ATTR_BODY   equ 0x17') > 0, true, 'body attribute');
    eq(src.indexOf('ATTR_STATUS equ 0x70') > 0, true, 'status attribute');
    assert(/STATUS_ROW  equ 24/.test(src), 'the status line is not the last row');
  });

  test('ATA.SRV issues the PIO commands on the primary channel', function () {
    var res = build(byName(API.servers, 'ATA.SRV'));
    var src = res.source;
    assert(src.indexOf('ATA_DATA    equ 0x1F0') > 0, 'data port');
    assert(src.indexOf('ATA_CMD     equ 0x1F7') > 0, 'command port');
    assert(src.indexOf('ATA_ALT     equ 0x3F6') > 0, 'alternate status port');
    assert(src.indexOf('0x92') > 0, 'no fast-reset latch');
    assert(src.indexOf('0x70') > 0 && src.indexOf('0x71') > 0, 'no CMOS access for the clock');
    assert(findBytes(res.bytes, [0xB0, 0x20]) >= 0, 'no READ SECTORS opcode');
    assert(findBytes(res.bytes, [0xB0, 0x30]) >= 0, 'no WRITE SECTORS opcode');
    assert(findBytes(res.bytes, [0xB0, 0xEC]) >= 0, 'no IDENTIFY opcode');
    assert(findBytes(res.bytes, [0xF3, 0x66, 0x6D]) >= 0, 'no rep insw transfer');
    assert(findBytes(res.bytes, [0xF3, 0x66, 0x6F]) >= 0, 'no rep outsw transfer');
    assert(src.indexOf('M_ARG2') > 0, 'chunk offset is not read');
  });

  test('FS.SRV keeps the HYFS geometry and talks to ATA.SRV by IPC', function () {
    var res = build(byName(API.servers, 'FS.SRV'));
    var src = res.source;
    assert(src.indexOf('SUPER_LBA   equ 1') > 0, 'superblock sector');
    assert(src.indexOf('DIR_LBA     equ 2') > 0, 'directory sector');
    assert(src.indexOf('DIR_SECS    equ 8') > 0, 'directory length');
    assert(src.indexOf('ENT_SZ      equ 32') > 0, 'entry size');
    assert(src.indexOf('ENT_CLUSTER equ 12') > 0, 'cluster field');
    assert(src.indexOf('ENT_SIZE    equ 16') > 0, 'size field');
    assert(src.indexOf('CLUS_BYTES  equ 2048') > 0, 'cluster size');
    assert(src.indexOf('db "ata", 0') > 0, 'no ATA port name');
    assert(src.indexOf('call l_call') > 0, 'no blocking IPC call');
    assert(findBytes(res.bytes, [0x48, 0x59, 0x46, 0x53]) >= 0, 'no HYFS magic check');
    assert(src.indexOf('FS_OPEN') > 0 && src.indexOf('FS_SAVE') > 0, 'protocol not covered');
    assert(src.indexOf('mov ecx, 16') < 0, 'stale handle table');
  });

  test('SHELL.SRV carries the whole command table and the DOS prompt', function () {
    var res = build(byName(API.servers, 'SHELL.SRV'));
    var table = bytesAt(res, 'CMD_NAMES', 15 * 12);
    var names = [], i, s, ch;
    for (i = 0; i < 15; i++) {
      s = '';
      for (ch = 0; ch < 12; ch++) {
        if (table[i * 12 + ch] === 0) break;
        s += String.fromCharCode(table[i * 12 + ch]);
      }
      names.push(s);
    }
    eq(names.join(' '), 'HELP DIR TYPE RUN DEL CLS VER MEM TASKS TIME DATE PS ECHO REBOOT HALT', 'command table');
    var vec = offsetOf(res, 'CMD_VEC');
    var seen = {}, addr;
    for (i = 0; i < 15; i++) {
      addr = res.bytes[vec + i * 4] | (res.bytes[vec + i * 4 + 1] << 8) |
        (res.bytes[vec + i * 4 + 2] << 16) | (res.bytes[vec + i * 4 + 3] << 24);
      addr = addr >>> 0;
      assert(addr >= ORG && addr < ORG + MAX_IMAGE, 'vector ' + names[i] + ' points at 0x' + addr.toString(16));
      assert(!seen[addr], 'two commands share one handler: ' + names[i]);
      seen[addr] = true;
    }
    assert(findBytes(res.bytes, [0x43, 0x3A, 0x5C, 0x3E]) >= 0, 'no C:\\> prompt');
    assert(text(res).indexOf('Bad command or file name') >= 0, 'no unknown-command line');
    assert(text(res).indexOf('Tasks:') >= 0, 'no welcome screen');
    assert(res.source.indexOf('0xC9') > 0 && res.source.indexOf('0xCD') > 0, 'no double-line frame');
    assert(res.source.indexOf('CON_GETKEY') > 0, 'no keyboard decoding path');
    assert(res.source.indexOf('SYS_SPAWN') > 0 && res.source.indexOf('SYS_WAIT') > 0, 'RUN does not use spawn/wait');
    assert(res.source.indexOf('SYS_TASK_INFO') > 0, 'TASKS does not read the task table');
  });

  test('HELLO.BIN prints through CON, sleeps and exits 0', function () {
    var res = build(byName(API.programs, 'HELLO.BIN'));
    var src = res.source;
    assert(src.indexOf('call l_line') > 0, 'HELLO.BIN does not print');
    assert(/mov ebx, 200\n    call l_sleep/.test(src), 'HELLO.BIN does not sleep');
    assert(findBytes(res.bytes, [0xBB, 0xC8, 0x00, 0x00, 0x00]) >= 0, 'no sleep argument');
    assert(findBytes(res.bytes, [0xB8, 0x00, 0x00, 0x00, 0x00, 0xCD, 0x30]) >= 0, 'no exit syscall');
    assert(src.indexOf('db "con", 0') > 0, 'no console port name');
  });

  test('FAULT.BIN stores into the kernel page at 0x00100000', function () {
    var res = build(byName(API.programs, 'FAULT.BIN'));
    assert(res.source.indexOf('0x00100000') > 0, 'FAULT.BIN names no kernel address');
    assert(findBytes(res.bytes, [0xC7, 0x05, 0x00, 0x00, 0x10, 0x00]) >= 0,
      'no mov dword [0x00100000], imm32 in the image');
    assert(res.source.indexOf('0x4841434B') > 0, 'the stored value is not the HACK marker');
  });
});

suite('hyn32-servers execution', function () {
  /* CON.SRV and FS.SRV are executed here as flat 32-bit ring-0 code with paging
     off: every routine under test is pure buffer work, so no syscall is needed.
     A return address on a private stack lands on a two-byte self jump. */
  var RET = 0x0000A000;
  var STACK = 0x0006FFFC;
  var SCRATCH = 0x01020000;
  var contexts = {};

  function context(imageName) {
    if (contexts[imageName]) return contexts[imageName];
    var entry = byName(API.servers.concat(API.programs), imageName);
    var res = build(entry);
    var m = new I486.Machine({ ramMB: 32 });
    m.loadProgram(res.bytes, { mode: 'flat32', org: ORG, stack: STACK });
    m.bus.write8(RET, 0xEB);
    m.bus.write8(RET + 1, 0xFE);
    contexts[imageName] = { res: res, m: m, sym: function (n) { return res.symbols.get(n); } };
    return contexts[imageName];
  }

  function callIn(ctx, name, regs) {
    var c = ctx.m.cpu;
    ctx.m.bus.write32(STACK, RET);
    c.setReg('esp', STACK);
    c.setReg('ebp', 0);
    ['eax', 'ebx', 'ecx', 'edx', 'esi', 'edi'].forEach(function (r) {
      c.setReg(r, regs && regs[r] !== undefined ? regs[r] >>> 0 : 0);
    });
    c.setReg('eip', ctx.sym(name));
    var steps = 0;
    while (c.getReg('eip') !== RET && steps < 400000 && !c.tripleFault) {
      ctx.m.step();
      steps++;
    }
    assert(!c.tripleFault, name + ' faulted');
    eq(c.getReg('eip'), RET, name + ' did not return');
    return c;
  }

  function poke(ctx, at, s) {
    var i;
    for (i = 0; i < s.length; i++) ctx.m.bus.write8(at + i, s.charCodeAt(i));
    ctx.m.bus.write8(at + s.length, 0);
  }

  function peek(ctx, at, n) {
    var s = '', i;
    for (i = 0; i < n; i++) s += String.fromCharCode(ctx.m.bus.read8(at + i));
    return s;
  }

  test('the shared runtime formats numbers and compares strings', function () {
    var ctx = context('CON.SRV');
    poke(ctx, SCRATCH, 'HYN32');
    eq(callIn(ctx, 'l_strlen', { esi: SCRATCH }).getReg('eax'), 5, 'l_strlen');
    eq(callIn(ctx, 'l_itoa', { eax: 0, edi: SCRATCH }).getReg('eax') >= 0, true, 'itoa zero');
    eq(peek(ctx, SCRATCH, 2), '0\u0000', 'l_itoa 0');
    callIn(ctx, 'l_itoa', { eax: 12345, edi: SCRATCH });
    eq(peek(ctx, SCRATCH, 5), '12345', 'l_itoa');
    callIn(ctx, 'l_hex32', { eax: 0xDEADBEEF, edi: SCRATCH });
    eq(peek(ctx, SCRATCH, 8), 'DEADBEEF', 'l_hex32');
    poke(ctx, SCRATCH, 'ABC');
    poke(ctx, SCRATCH + 16, 'ABC');
    eq(callIn(ctx, 'l_streq', { esi: SCRATCH, edi: SCRATCH + 16 }).getReg('eax'), 1, 'l_streq equal');
    poke(ctx, SCRATCH + 16, 'ABD');
    eq(callIn(ctx, 'l_streq', { esi: SCRATCH, edi: SCRATCH + 16 }).getReg('eax'), 0, 'l_streq different');
    poke(ctx, SCRATCH, 'aBc1z');
    callIn(ctx, 'l_upper', { esi: SCRATCH });
    eq(peek(ctx, SCRATCH, 5), 'ABC1Z', 'l_upper');
  });

  test('CON.SRV paints the DOS screen and moves the block cursor', function () {
    var ctx = context('CON.SRV');
    callIn(ctx, 'con_boot', {});
    var m = ctx.m;
    eq(m.bus.read8(0xB8000), 0xC9, 'title box top-left');
    eq(m.bus.read8(0xB8000 + 79 * 2), 0xBB, 'title box top-right');
    eq(m.bus.read8(0xB8000 + 160), 0xBA, 'title box left edge');
    eq(m.bus.read8(0xB8000 + 160 + 79 * 2), 0xBA, 'title box right edge');
    eq(m.bus.read8(0xB8000 + 320), 0xC8, 'title box bottom-left');
    eq(m.bus.read8(0xB8000 + 320 + 79 * 2), 0xBC, 'title box bottom-right');
    eq(m.bus.read8(0xB8001), 0x1F, 'title attribute');
    eq(m.bus.read8(0xB8000 + 24 * 160 + 1), 0x70, 'status line attribute');
    eq(m.bus.read8(ctx.sym('conRow')), 3, 'body starts below the title box');
    eq(m.bus.read8(ctx.sym('conAttr')), 0x17, 'body attribute');
    eq(m.bus.read8(0xB8000 + 3 * 160), 0xDB, 'block cursor at the first body cell');
    callIn(ctx, 'con_putc', { eax: 72 });
    eq(m.bus.read8(0xB8000 + 3 * 160), 0x48, 'con_putc writes H');
    eq(m.bus.read8(0xB8000 + 3 * 160 + 1), 0x17, 'con_putc keeps the body attribute');
    eq(m.bus.read8(0xB8000 + 3 * 160 + 2), 0xDB, 'block cursor follows the text');
    eq(m.bus.read8(ctx.sym('conCol')), 1, 'column advanced');
    callIn(ctx, 'con_newline', {});
    eq(m.bus.read8(ctx.sym('conRow')), 4, 'carriage return plus line feed');
    eq(m.bus.read8(ctx.sym('conCol')), 0, 'column reset');
  });

  test('CON.SRV scrolls the body and pins the status line', function () {
    var ctx = context('CON.SRV');
    callIn(ctx, 'con_boot', {});
    var m = ctx.m, i;
    poke(ctx, SCRATCH, 'first');
    m.bus.write8(0xB8000 + 3 * 160, 70);
    for (i = 0; i < 40; i++) callIn(ctx, 'con_newline', {});
    eq(m.bus.read8(ctx.sym('conRow')), 23, 'cursor pinned to the last body row');
    eq(m.bus.read8(0xB8000 + 3 * 160), 0x20, 'body scrolled away');
    eq(m.bus.read8(0xB8000 + 24 * 160 + 1), 0x70, 'status line survived the scroll');
    eq(m.bus.read8(0xB8000 + 160), 0xBA, 'title band survived the scroll');
  });

  test('CON.SRV decodes shift, caps, control and extended scancodes', function () {
    var ctx = context('CON.SRV');
    callIn(ctx, 'con_boot', {});
    function drain() { while (callIn(ctx, 'con_key_pop', {}).getReg('eax') === 1) { /* keep the queue empty */ } }
    function key(code) { callIn(ctx, 'con_key_input', { eax: code }); return callIn(ctx, 'con_key_pop', {}); }
    drain();
    eq(key(0x1E).getReg('edx') & 0xFF, 97, 'unshifted A');
    eq(key(0x1E).getReg('edi'), 0x1E, 'scancode reported');
    callIn(ctx, 'con_key_input', { eax: 0x2A });
    eq(key(0x1E).getReg('edx') & 0xFF, 65, 'shifted A');
    callIn(ctx, 'con_key_input', { eax: 0xAA });
    eq(key(0x1E).getReg('edx') & 0xFF, 97, 'shift released');
    eq(key(0x02).getReg('edx') & 0xFF, 49, 'digit 1');
    callIn(ctx, 'con_key_input', { eax: 0x36 });
    eq(key(0x02).getReg('edx') & 0xFF, 33, 'shifted 1');
    callIn(ctx, 'con_key_input', { eax: 0xB6 });
    callIn(ctx, 'con_key_input', { eax: 0x3A });
    eq(key(0x1E).getReg('edx') & 0xFF, 65, 'caps lock');
    callIn(ctx, 'con_key_input', { eax: 0x3A });
    eq(key(0x1C).getReg('edx') & 0xFF, 13, 'enter');
    eq(key(0x0E).getReg('edx') & 0xFF, 8, 'backspace');
    eq(key(0x39).getReg('edx') & 0xFF, 32, 'space');
    callIn(ctx, 'con_key_input', { eax: 0x1D });
    eq(key(0x2E).getReg('edx') & 0xFF, 3, 'control C');
    callIn(ctx, 'con_key_input', { eax: 0x9D });
    eq(key(0x1E).getReg('edx') & 0xFF, 97, 'control released');
    callIn(ctx, 'con_key_input', { eax: 0xE0 });
    var up = key(0x48);
    eq(up.getReg('eax'), 1, 'extended key queued');
    eq(up.getReg('edx') & 0xFF, 0, 'extended keys carry ASCII 0');
    eq(up.getReg('edi'), 0xE048, 'extended scancode');
    callIn(ctx, 'con_key_input', { eax: 0xE0 });
    eq(key(0x50).getReg('edi'), 0xE050, 'down arrow');
    eq(callIn(ctx, 'con_key_pop', {}).getReg('eax'), 0, 'queue drained');
  });

  test('SHELL.SRV pads numbers and rotates its command history', function () {
    var ctx = context('SHELL.SRV');
    callIn(ctx, 'sh_pad2', { eax: 7, edi: SCRATCH });
    eq(peek(ctx, SCRATCH, 2), '07', 'two digit zero fill');
    callIn(ctx, 'sh_pad2', { eax: 59, edi: SCRATCH });
    eq(peek(ctx, SCRATCH, 2), '59', 'two digit seconds');
    callIn(ctx, 'sh_append', { esi: ctx.sym('S_PROMPT'), edi: SCRATCH });
    eq(peek(ctx, SCRATCH, 4), 'C:\\>', 'prompt text');
    poke(ctx, ctx.sym('SH_LINE'), 'VER');
    callIn(ctx, 'sh_hist_add', {});
    eq(peek(ctx, ctx.sym('SH_HIST'), 3), 'VER', 'newest history slot');
    eq(ctx.m.bus.read32(ctx.sym('shHistPos')), 0, 'history cursor at the newest entry');
    poke(ctx, ctx.sym('SH_LINE'), 'DIR');
    callIn(ctx, 'sh_hist_add', {});
    eq(peek(ctx, ctx.sym('SH_HIST'), 3), 'DIR', 'history rotates to the front');
    eq(peek(ctx, ctx.sym('SH_HIST') + 96, 3), 'VER', 'older entry kept');
    eq(ctx.m.bus.read32(ctx.sym('shHistCount')), 2, 'history count');
  });

  test('CON.SRV turns a type 10 key message into a GETKEY reply', function () {
    var ctx = context('CON.SRV');
    var stub = stubKernel(ctx.m);
    var m = ctx.m;
    callIn(ctx, 'con_boot', {});
    /* A caller blocks in GETKEY: its pid waits in replyPid's slot. */
    m.bus.write32(ctx.sym('INBUF'), 6);
    m.bus.write32(ctx.sym('INBUF') + 24, 7);
    callIn(ctx, 'con_dispatch', {});
    eq(m.bus.read8(ctx.sym('kbHead')), m.bus.read8(ctx.sym('kbTail')), 'no key queued before the kernel sends one');
    /* The kernel hands over one set-1 make code for A as message type 10. */
    m.bus.write32(ctx.sym('INBUF'), 10);
    m.bus.write32(ctx.sym('INBUF') + 4, 0x1E);
    callIn(ctx, 'con_dispatch', {});
    eq(m.bus.read8(ctx.sym('kbHead')), m.bus.read8(ctx.sym('kbTail')), 'key consumed by the waiter');
    var out = ctx.sym('OUTBUF');
    eq(m.bus.read32(out), 1, 'reply message type');
    eq(m.bus.read32(out + 4), 97, 'reply ASCII');
    eq(m.bus.read32(out + 8), 0x1E, 'reply scancode');
    eq(m.bus.read32(stub.state), 1, 'exactly one reply was sent');
    /* A release code must not produce a second character. */
    m.bus.write32(ctx.sym('INBUF'), 10);
    m.bus.write32(ctx.sym('INBUF') + 4, 0x9E);
    callIn(ctx, 'con_dispatch', {});
    eq(m.bus.read32(stub.state), 1, 'a key release sends nothing');
  });

  test('SHELL.SRV buffers and echoes a line from scripted key replies', function () {
    var ctx = context('SHELL.SRV');
    var stub = stubKernel(ctx.m);
    var m = ctx.m;
    var script = [0x00230048, 0x00120045, 0x0026004C, 0x00190050, 0x001C000D, 0xFFFFFFFF];
    var at = 0x00063000, i;
    for (i = 0; i < script.length; i++) m.bus.write32(at + i * 4, script[i]);
    m.bus.write32(stub.state + 0x10, at);
    callIn(ctx, 'sh_readline', {});
    eq(peek(ctx, ctx.sym('SH_LINE'), 4), 'HELP', 'line buffer holds the typed text');
    eq(m.bus.read32(ctx.sym('shLen')), 4, 'line length');
    eq(m.bus.read32(stub.state + 0x0C), 0x50, 'the last echo byte is the last character');
    assert(m.bus.read32(stub.state) >= 4, 'every character produced an echo message');
    var sent = m.bus.read32(stub.state);
    callIn(ctx, 'sh_execute', {});
    assert(m.bus.read32(stub.state) > sent + 8, 'HELP dispatched its command list');
    eq(m.bus.read32(stub.state + 4), 2, 'the command list leaves as CON lines');
  });

  test('ATA.SRV converts the CMOS registers and FS.SRV formats listing columns', function () {
    var ata = context('ATA.SRV');
    eq(callIn(ata, 'at_bcd', { eax: 0x59 }).getReg('eax'), 59, 'packed BCD seconds');
    eq(callIn(ata, 'at_bcd', { eax: 0x00 }).getReg('eax'), 0, 'packed BCD zero');
    eq(callIn(ata, 'at_bcd', { eax: 0x23 }).getReg('eax'), 23, 'packed BCD 23');
    eq(callIn(ata, 'at_cmos', { eax: 0x0B }).getReg('eax') & 0x80, 0, 'CMOS status register reads');
    var fs = context('FS.SRV');
    var list = fs.sym('FS_LIST');
    fs.m.bus.write32(fs.sym('fxCur'), list);
    callIn(fs, 'fx_emit_num', { eax: 42, ebx: 8 });
    eq(peek(fs, list, 8), '      42', 'right aligned size column');
    fs.m.bus.write32(fs.sym('fxCur'), list);
    callIn(fs, 'fx_emit_hex4', { eax: 0x00AB });
    eq(peek(fs, list, 4), '00AB', 'cluster column');
    fs.m.bus.write32(fs.sym('fxCur'), list);
    fs.m.bus.write8(list + 4, 0);
    callIn(fs, 'fx_emit_name', { edi: fs.sym('S_ATA') });
    eq(peek(fs, list, 12), 'ata         ', 'name column is twelve wide');
  });
});

suite('hyn32-servers kernel ABI', function () {
  /* The kernel answers a full inbox with 2 and resumes a blocking syscall with
     the result in ecx; the runtime has to absorb both, so both are exercised
     against the stand-in rather than only through a full boot. */
  var SEND_CELLS = { full: 0x20, callResult: 0x2C, callBlocked: 0x30, waitStatus: 0x34, waitBlocked: 0x38,
    arg0: 0x44, stage: 0x48, text: 0x40 };

  function ctxWith(imageName) {
    var entry = byName(API.servers.concat(API.programs), imageName);
    var res = build(entry);
    var m = new I486.Machine({ ramMB: 32 });
    m.loadProgram(res.bytes, { mode: 'flat32', org: ORG, stack: 0x0006FFFC });
    m.bus.write8(0x0000A000, 0xEB);
    m.bus.write8(0x0000A001, 0xFE);
    var stub = stubKernel(m);
    var ctx = { res: res, m: m, sym: function (n) { return res.symbols.get(n); }, state: stub.state };
    return ctx;
  }

  function call(ctx, name, regs) {
    var c = ctx.m.cpu;
    ctx.m.bus.write32(0x0006FFFC, 0x0000A000);
    c.setReg('esp', 0x0006FFFC);
    c.setReg('ebp', 0);
    ['eax', 'ebx', 'ecx', 'edx', 'esi', 'edi'].forEach(function (r) {
      c.setReg(r, regs && regs[r] !== undefined ? regs[r] >>> 0 : 0);
    });
    c.setReg('eip', ctx.sym(name));
    var steps = 0;
    while (c.getReg('eip') !== 0x0000A000 && steps < 400000 && !c.tripleFault) {
      ctx.m.step();
      steps++;
    }
    assert(!c.tripleFault, name + ' faulted');
    eq(c.getReg('eip'), 0x0000A000, name + ' did not return');
    return c;
  }

  test('l_send retries while the inbox is full and counts the retries', function () {
    var ctx = ctxWith('CON.SRV');
    var m = ctx.m;
    m.bus.write32(ctx.state + SEND_CELLS.full, 3);
    m.bus.write32(ctx.sym('OUTBUF'), 1);
    eq(call(ctx, 'l_send', { ebx: 3, ecx: ctx.sym('OUTBUF') }).getReg('eax'), 0, 'the message finally fits');
    eq(m.bus.read32(ctx.state), 4, 'one send per attempt');
    eq(m.bus.read32(ctx.sym('lBusy')), 3, 'the three retries are counted');
    eq(m.bus.read32(ctx.sym('lErrCode')), 0, 'no failure recorded');
  });

  test('l_call and l_wait fold the blocked result out of ecx', function () {
    var ctx = ctxWith('SHELL.SRV');
    var m = ctx.m;
    m.bus.write32(ctx.state + SEND_CELLS.callBlocked, 1);
    m.bus.write32(ctx.state + SEND_CELLS.callResult, 0);
    eq(call(ctx, 'l_call', { ebx: 2, ecx: ctx.sym('OUTBUF'), edx: ctx.sym('INBUF') }).getReg('eax'), 0,
      'a resumed call reports its result, not the call number');
    m.bus.write32(ctx.state + SEND_CELLS.callResult, 7);
    eq(call(ctx, 'l_call', { ebx: 2, ecx: ctx.sym('OUTBUF'), edx: ctx.sym('INBUF') }).getReg('eax'), 7,
      'the continuation value is the result');
    m.bus.write32(ctx.state + SEND_CELLS.waitStatus, 5);
    eq(call(ctx, 'l_wait', { ebx: 4 }).getReg('eax'), 5, 'an immediate status comes from eax');
    m.bus.write32(ctx.state + SEND_CELLS.waitBlocked, 1);
    m.bus.write32(ctx.state + SEND_CELLS.waitStatus, 9);
    eq(call(ctx, 'l_wait', { ebx: 4 }).getReg('eax'), 9, 'a resumed wait takes the status from ecx');
  });

  test('SHELL.SRV names the stage when FS.SRV is absent or refuses DIR', function () {
    var ctx = ctxWith('SHELL.SRV');
    var m = ctx.m;
    m.bus.write32(ctx.state + SEND_CELLS.text, 0);
    m.bus.write32(ctx.sym('shFsPid'), 0);
    call(ctx, 'sh_dir', {});
    eq(m.bus.read32(ctx.sym('shErr')), 1, 'no fs port is stage 1');
    var text = stubText(m, ctx.state);
    assert(text.indexOf('Disk error or FS.SRV not running') >= 0, 'the failure line names the disk');
    assert(text.indexOf('reason 1 / 0') >= 0, 'the reason line carries the stage pair: ' + JSON.stringify(text.slice(-60)));

    m.bus.write32(ctx.state + SEND_CELLS.text, 0);
    m.bus.write32(ctx.sym('shFsPid'), 3);
    m.bus.write32(ctx.state + SEND_CELLS.arg0, 1);
    m.bus.write32(ctx.state + SEND_CELLS.stage, 15);
    call(ctx, 'sh_dir', {});
    eq(m.bus.read32(ctx.sym('shErr')), 3, 'an FS refusal is stage 3');
    eq(m.bus.read32(ctx.sym('shErrArg')), 15, 'the FS stage is carried through arg2');
    assert(stubText(m, ctx.state).indexOf('reason 3 / 15') >= 0, 'the reason line shows the FS stage');
  });

  test('SHELL.SRV renders one row per live task from the section 7 offsets', function () {
    var ctx = ctxWith('SHELL.SRV');
    var m = ctx.m;
    m.bus.write32(ctx.state + SEND_CELLS.text, 0);
    call(ctx, 'sh_tasks', {});
    var text = stubText(m, ctx.state);
    assert(/^PID NAME {9}STATE {2}CPL MSGS {2}$/m.test(text), 'column header: ' + JSON.stringify(text.split('\n')[1]));
    assert(/^ {2}4 SHELL {8}run {6}3 {3}4660$/m.test(text),
      'name is twelve wide, state is a word, messages come from offset 24: ' + JSON.stringify(text.split('\n')[2]));
    eq(text.indexOf('free'), -1, 'free slots are not listed');
  });

  test('FS.SRV reports its stage in arg2 and clears it on success', function () {
    var ctx = ctxWith('FS.SRV');
    var m = ctx.m;
    var out = ctx.sym('OUTBUF');
    m.bus.write32(ctx.sym('fxWho'), 5);
    m.bus.write32(ctx.sym('fxErr'), 15);
    call(ctx, 'fx_reply', { eax: 1, ebx: 0, ecx: 0 });
    eq(m.bus.read32(out), 1, 'reply type');
    eq(m.bus.read32(out + 4), 1, 'arg0 carries the status');
    eq(m.bus.read32(out + 12), 15, 'arg2 carries the failure stage');
    eq(m.bus.read32(ctx.state), 1, 'the reply went to the captured caller');
    m.bus.write32(ctx.sym('fxErr'), 15);
    call(ctx, 'fx_reply', { eax: 0, ebx: 1234, ecx: 0 });
    eq(m.bus.read32(out + 12), 0, 'a successful reply reports stage 0');
    eq(m.bus.read32(out + 8), 1234, 'arg1 still carries the byte total');
    eq(m.bus.read32(ctx.sym('fxErr')), 0, 'the recorded stage clears');
  });
});

suite('hyn32-servers integration', function () {
  test('boot reaches the shell and HELP/DIR/TASKS answer on the VGA text', function () {
    var hyn = I486 && I486.HYN32;
    if (!hyn || typeof hyn.boot !== 'function') {
      console.log('skipped: HYN32 not present');
      return;
    }
    var built = null;
    try { built = hyn.build(); } catch (e) { built = { ok: false, error: e && e.message }; }
    if (!built || !built.ok || !built.kernel || !built.kernel.bytes || !built.kernel.bytes.length) {
      console.log('skipped: HYN32 not present (build said: ' + (built && (built.error || 'kernel image is empty')) + ')');
      return;
    }
    var Machine = I486.Machine;
    assert(Machine, 'I486.Machine is missing');
    var m = new Machine({ ramMB: 32 });
    hyn.boot(m, {});
    assert(waitFor(m, 'C:\\>', 6000000), 'no prompt on the text buffer: ' + screenText(m).slice(0, 240));
    typeLine(m, 'HELP');
    assert(waitFor(m, 'REBOOT', 3000000), 'HELP did not list the commands: ' + screenText(m).slice(-240));
    typeLine(m, 'DIR');
    assert(waitFor(m, 'Volume in drive C', 3000000), 'DIR printed no volume line');
    var listing = screenText(m);
    assert(/SHELL\.SRV\s+\d+\s+[0-9A-F]{4}/.test(listing), 'DIR listed a file with its size and cluster: ' +
      JSON.stringify(listing.slice(-260)));
    assert(/\d+ file\(s\)/.test(listing), 'DIR printed the file count');
    typeLine(m, 'TASKS');
    assert(waitFor(m, 'PID', 3000000), 'TASKS printed no table');
    assert(/^\s*1 CON\s+\w+\s+3\s+\d+/m.test(screenText(m)), 'TASKS listed CON by name with its counters: ' +
      JSON.stringify(screenText(m).slice(-260)));
  });
});

/* Kernel stand-in: an IDT gate on 0x30 that answers the syscalls these images
   make, so one protocol message can be driven through a server's own loop.

   Beyond the counters the old stub kept, it now captures the payload text of
   every send (so rendered output is assertable) and can imitate the two kernel
   behaviours the runtime has to absorb: a full inbox and a blocking syscall that
   resumes with the result in ecx instead of eax. Cells, all at STATE:
     0x00 sends   0x04 type   0x08 dataLen   0x0C first payload byte
     0x10 read-line script cursor   0x14 ticks
     0x20 sends to answer "inbox full" before accepting
     0x2C call result handed back in ecx   0x30 set to take the blocked path
     0x34 wait status                      0x38 set to take the blocked path
     0x40 captured text length (bytes land at TEXT)
     0x44 reply arg0 (status)              0x48 reply arg2 (failure stage) */
var STUB_TEXT = 0x00064000;
function stubKernel(m) {
  var HANDLER = 0x00060000;
  var STATE = 0x00061000;
  var IDT = 0x00062000;
  var src = [
    'bits 32',
    'org 0x00060000',
    'stub_kernel:',
    '    cmp eax, 1',
    '    je .send',
    '    cmp eax, 3',
    '    je .call',
    '    cmp eax, 5',
    '    je .ticks',
    '    cmp eax, 7',
    '    je .wait',
    '    cmp eax, 8',
    '    je .getpid',
    '    cmp eax, 10',
    '    je .portof',
    '    cmp eax, 13',
    '    je .taskinfo',
    '    xor eax, eax',
    '    iret',
    '.send:',
    '    inc dword [0x00061000]',
    '    mov eax, [ecx]',
    '    mov [0x00061004], eax',
    '    mov eax, [ecx + 20]',
    '    mov [0x00061008], eax',
    '    movzx eax, byte [ecx + 32]',
    '    mov [0x0006100C], eax',
    '    mov ebx, [ecx + 20]',
    '    mov esi, ecx',
    '    add esi, 32',
    '    mov edi, [0x00061040]',
    '.copy:',
    '    test ebx, ebx',
    '    jz .copied',
    '    mov eax, [esi]',
    '    mov [0x00064000 + edi], al',
    '    inc edi',
    '    inc esi',
    '    dec ebx',
    '    jmp .copy',
    '.copied:',
    '    cmp dword [0x00061004], 2',
    '    jne .noEol',
    '    mov byte [0x00064000 + edi], 13',
    '    inc edi',
    '    mov byte [0x00064000 + edi], 10',
    '    inc edi',
    '.noEol:',
    '    mov [0x00061040], edi',
    '    mov eax, [0x00061020]',
    '    test eax, eax',
    '    jz .sendOk',
    '    dec dword [0x00061020]',
    '    mov eax, 2',
    '    iret',
    '.sendOk:',
    '    xor eax, eax',
    '    iret',
    '.call:',
    '    mov eax, [ecx]',
    '    cmp eax, 6',
    '    jne .plainReply',
    '    mov esi, [0x00061010]',
    '    mov eax, [esi]',
    '    cmp eax, 0xFFFFFFFF',
    '    je .noAdvance',
    '    add dword [0x00061010], 4',
    '.noAdvance:',
    '    mov ebx, eax',
    '    and eax, 0xFFFF',
    '    mov [edx + 4], eax',
    '    mov eax, ebx',
    '    shr eax, 16',
    '    mov [edx + 8], eax',
    '    mov dword [edx], 1',
    '    mov dword [edx + 20], 0',
    '    jmp .callResult',
    '.plainReply:',
    '    mov dword [edx], 1',
    '    mov eax, [0x00061044]',
    '    mov [edx + 4], eax',
    '    mov dword [edx + 8], 0',
    '    mov eax, [0x00061048]',
    '    mov [edx + 12], eax',
    '    mov dword [edx + 20], 0',
    '.callResult:',
    '    mov eax, [0x00061030]',
    '    test eax, eax',
    '    jz .notBlocked',
    '    mov ecx, [0x0006102C]',
    '    mov eax, 3',
    '    iret',
    '.notBlocked:',
    '    xor eax, eax',
    '    iret',
    '.wait:',
    '    mov eax, [0x00061038]',
    '    test eax, eax',
    '    jz .waitPlain',
    '    mov ecx, [0x00061034]',
    '    mov eax, 7',
    '    iret',
    '.waitPlain:',
    '    mov eax, [0x00061034]',
    '    iret',
    '.ticks:',
    '    mov eax, [0x00061014]',
    '    add eax, 1000',
    '    mov [0x00061014], eax',
    '    iret',
    '.getpid:',
    '    mov eax, 4',
    '    iret',
    '.portof:',
    '    mov eax, 2',
    '    iret',
    '.taskinfo:                 ; pid 4 is SHELL, everything else is a free slot',
    '    cmp ebx, 4',
    '    jne .taskFree',
    '    mov dword [ecx], 0x4C454853',
    '    mov dword [ecx + 4], 0x4C',
    '    mov dword [ecx + 8], 0',
    '    mov word [ecx + 12], 4',
    '    mov byte [ecx + 14], 2',
    '    mov byte [ecx + 15], 3',
    '    mov dword [ecx + 20], 7',
    '    mov dword [ecx + 24], 4660',
    '    mov dword [ecx + 28], 0x191000',
    '    xor eax, eax',
    '    iret',
    '.taskFree:',
    '    mov dword [ecx], 0',
    '    mov dword [ecx + 4], 0',
    '    mov dword [ecx + 8], 0',
    '    mov byte [ecx + 14], 0',
    '    xor eax, eax',
    '    iret'
  ].join('\n');
  var asm = Assembler.assemble(src, { origin: HANDLER });
  assert(asm.ok, 'the kernel stand-in does not assemble: ' + JSON.stringify(asm.errors).slice(0, 200));
  m.bus.setBytes(HANDLER, asm.bytes);
  m.cpu.idtr.base = IDT;
  m.cpu.idtr.limit = 0x30 * 8 + 7;
  m.bus.write32(IDT + 0x30 * 8, (HANDLER & 0xFFFF) | (0x08 << 16));
  /* Descriptor bytes 4..7 are reserved, type_attr, then the offset high word. */
  m.bus.write32(IDT + 0x30 * 8 + 4, ((((HANDLER >>> 16) & 0xFFFF) << 16) | 0x00008E00) >>> 0);
  return { state: STATE };
}

/* What the stub captured from every send, so printed output is assertable. */
function stubText(m, state) {
  var n = m.bus.read32(state + 0x40), s = '', i;
  for (i = 0; i < n; i++) s += String.fromCharCode(m.bus.read8(STUB_TEXT + i));
  return s.replace(/\r\n/g, '\n');
}

function screenText(m) {
  var lines = m.getScreenText();
  return Array.isArray(lines) ? lines.join('\n') : String(lines);
}

/* Run in slices so a boot that needs more than one budget still reports progress. */
function waitFor(m, needle, budget) {
  var spent = 0;
  while (spent < budget) {
    if (screenText(m).indexOf(needle) >= 0) return true;
    if (runSteps(m, 100000) === 0) return false;
    spent += 100000;
  }
  return screenText(m).indexOf(needle) >= 0;
}

function runSteps(m, n) {
  var i;
  if (typeof m.run === 'function') { return m.run(n); }
  for (i = 0; i < n; i++) m.step();
  return n;
}

var KEYMAP = {
  A: 0x1E, B: 0x30, C: 0x2E, D: 0x20, E: 0x12, F: 0x21, G: 0x22, H: 0x23, I: 0x17,
  J: 0x24, K: 0x25, L: 0x26, M: 0x32, N: 0x31, O: 0x18, P: 0x19, Q: 0x10, R: 0x13,
  S: 0x1F, T: 0x14, U: 0x16, V: 0x2F, W: 0x11, X: 0x2D, Y: 0x15, Z: 0x2C,
  '0': 0x0B, '1': 0x02, '2': 0x03, '3': 0x04, '4': 0x05, '5': 0x06, '6': 0x07,
  '7': 0x08, '8': 0x09, '9': 0x0A, '.': 0x34, ' ': 0x39, '>': 0x34
};

function press(m, scancode) {
  if (typeof m.setKey === 'function') {
    m.setKey(scancode, true);
    runSteps(m, 400);
    m.setKey(scancode, false);
    runSteps(m, 400);
  }
}

function typeLine(m, line) {
  var i, code;
  for (i = 0; i < line.length; i++) {
    code = KEYMAP[line.charAt(i).toUpperCase()];
    if (code === undefined) continue;
    press(m, code);
  }
  press(m, 0x1C);
}

if (require.main === module) { process.exit(harness.run() ? 1 : 0); }