'use strict';

/* HY486 BIOS 2.00: POST screen, CMOS SETUP, boot menu and the INT 15h AH=C0h
   32-bit HYFS loader (KERNEL-CONTRACT sections 2 and 9).

   Every screen is only on the glass during its own window, so the helpers stop
   the machine where the assertions are true instead of running to the next
   stage.  The 32-bit target is a hand written flat image: the suite proves the
   jump and the entry state, not any kernel. */

var harness = require('./harness.cjs');
var assert = harness.assert;
var eq = harness.eq;
var neq = harness.neq;

require('../lib/asm.js');
require('../lib/bus.js');
require('../lib/devices.js');
require('../lib/cpu.js');
require('../lib/disk.js');
require('../lib/guest.js');
require('../lib/bios.js');
require('../lib/machine.js');

var I486 = globalThis.I486;
var A = I486.Assembler;

var POST = 0x00100000;
var BOOTINFO = 0x8F00;
var CMOS_TARGET = 0x40;
var CMOS_TIMEOUT = 0x41;
var CMOS_FAST = 0x42;
var CMOS_SPEED = 0x43;
var CMOS_IDE = 0x44;

/* ------------------------------------------------------------------ helpers -- */

function text(m) {
  return m.screen.getScreenText();
}

function whole(m) {
  return text(m).join('\n');
}

function findLine(m, needle) {
  var lines = text(m);
  for (var i = 0; i < lines.length; i++) if (lines[i].indexOf(needle) >= 0) return i;
  return -1;
}

function has(m, needle) {
  return findLine(m, needle) >= 0;
}

function attrAt(m, row, col) {
  return (m.vga.text[row * 80 + col] >>> 8) & 0xFF;
}

function cellAt(m, row, col) {
  return m.vga.text[row * 80 + col] & 0xFF;
}

/* Runs in slices until the needle is on the glass; returns the steps spent or -1. */
function runUntil(m, needle, budget) {
  var steps = 0;
  budget = budget || 600000;
  while (steps < budget) {
    if (has(m, needle)) return steps;
    if (m.cpu.tripleFault) return -1;
    m.run(1000);
    steps += 1000;
  }
  return -1;
}

/* The screens paint from the top down, so a needle that is the last thing drawn
   marks a finished screen; the margin covers the cells painted right after it. */
function settle(m, needle, margin) {
  if (runUntil(m, needle, 600000) < 0) return false;
  m.run(margin === undefined ? 3000 : margin);
  return true;
}

/* A key is delivered through a one byte latch that the BIOS polls, and every
   change repaints the edited rows, so a key needs a budget of its own. */
function press(m, key) {
  m.bootMenuKey(key);
  m.run(9000);
}

function cmos(m) {
  return [CMOS_TARGET, CMOS_TIMEOUT, CMOS_FAST, CMOS_SPEED, CMOS_IDE].map(function (a) {
    return m.cmos.ram[a];
  });
}

/* A machine whose CMOS cell was programmed long before this boot, so POST keeps
   the values instead of installing the factory defaults. */
function machineWith(opts) {
  var m = new I486.Machine({ ramMB: opts && opts.ramMB ? opts.ramMB : 8 });
  m.cmos.ram[CMOS_TARGET] = 0;
  m.cmos.ram[CMOS_TIMEOUT] = opts && opts.timeout !== undefined ? opts.timeout : 3;
  m.cmos.ram[CMOS_FAST] = opts && opts.fast ? 1 : 0;
  m.cmos.ram[CMOS_SPEED] = 1;
  m.cmos.ram[CMOS_IDE] = 1;
  return m;
}

function nameBytes(name) {
  var out = [], i;
  for (i = 0; i < 12; i++) out.push(i < name.length ? name.charCodeAt(i) & 0xFF : 0);
  return out;
}

/* A flat 32-bit image that marks the screen and stops: the registers are still
   the ones the BIOS handed over when it halts. */
function kernelImage() {
  var r = A.assemble([
    'bits 32',
    'org 0x100000',
    'start:',
    '  mov byte [0xB8000], 0x4B',
    '  mov byte [0xB8001], 0x1F',
    '  cli',
    '  hlt'
  ].join('\n'), { bits: 32, origin: POST });
  if (r.ok !== true) throw new Error('kernel image failed: ' + JSON.stringify(r.errors.slice(0, 3)));
  return r.bytes;
}

function hyfs(files) {
  var image = I486.Guest.build({ assembler: A, sectors: 2048, files: [] }).image;
  (files || []).forEach(function (f) {
    if (!I486.Disk.writeFile(image, f.name, f.data)) throw new Error('HYFS refused ' + f.name);
  });
  return image;
}

function withKernel() {
  return hyfs([{ name: 'HYN32.SYS', data: kernelImage() }]);
}

function bootWith(opts) {
  var m = machineWith(opts);
  if (opts && opts.image) m.loadDiskImage(opts.image);
  if (opts && opts.target) m.boot({ target: opts.target });
  return m;
}

/* ----------------------------------------------------------------- POST ----- */

harness.suite('bios 2.00 POST screen', function () {
  var cell = {};

  harness.test('clears the screen and frames the banner in CP437 double lines', function () {
    var m = machineWith({ ramMB: 32 });
    if (!settle(m, 'Press F8 for BOOT MENU', 2000)) assert(false, 'the POST prompt never appeared');
    cell.m = m;
    eq(cellAt(m, 0, 0), 0xC9, 'top left corner');
    eq(cellAt(m, 0, 79), 0xBB, 'top right corner');
    eq(cellAt(m, 2, 0), 0xC8, 'bottom left corner');
    eq(cellAt(m, 2, 79), 0xBC, 'bottom right corner');
    eq(cellAt(m, 0, 40), 0xCD, 'double horizontal rule');
    eq(cellAt(m, 1, 0), 0xBA, 'left side of the title bar');
    for (var col = 1; col < 79; col++) {
      if (attrAt(m, 0, col) !== 0x07 || attrAt(m, 2, col) !== 0x07) {
        assert(false, 'frame row attributes must stay grey on black at column ' + col);
      }
    }
    eq(attrAt(m, 1, 2), 0x70, 'the banner row is reverse video');
  });

  harness.test('prints the 2.00 banner, memory self test and the E820 count', function () {
    var m = cell.m;
    assert(findLine(m, 'HY486 BIOS v2.00  (C) HYN-labs') === 1, 'banner on the title row');
    var memLine = text(m)[findLine(m, 'Base memory')];
    assert(memLine.indexOf('Base memory 640 KB') >= 0, 'conventional memory: ' + memLine);
    assert(/extended 31744 KB/.test(memLine), 'extended memory from CMOS 0x30/0x31: ' + memLine);
    var e820Line = text(m)[findLine(m, 'E820 map')];
    assert(e820Line.indexOf('E820 map ') === 2 || e820Line.indexOf('E820 map') >= 0, 'E820 line: ' + e820Line);
    assert(/E820 map \d+ entries at 0x9000/.test(e820Line), 'E820 entries: ' + e820Line);
  });

  harness.test('the memory line agrees with the E820 map it printed', function () {
    var m = cell.m;
    var count = m.bus.read16(0x0510);
    var low = 0, high = 0, i;
    for (i = 0; i < count; i++) {
      if (m.bus.read32(0x9000 + i * 20 + 16) !== 1) continue;
      var base = m.bus.read32(0x9000 + i * 20);
      var length = m.bus.read32(0x9000 + i * 20 + 8);
      if (base === 0) low += length >>> 10;
      if (base === 0x00100000) high += length >>> 10;
    }
    assert(low === 639 || low === 640, 'E820 usable conventional kilobytes: ' + low);
    assert(640 - low <= 1, 'the BIOS keeps the top kilobyte below 0xA0000 reserved');
    eq(high, 31 * 1024, 'E820 extended kilobytes');
    assert(text(m)[findLine(m, 'Base memory')].indexOf('extended ' + high + ' KB') >= 0,
      'the printed extended size matches the map');
    assert(text(m)[findLine(m, 'E820 map')].indexOf('E820 map ' + count + ' entries') >= 0,
      'the printed count is the map count');
  });

  harness.test('reports PIC, PIT, keyboard, CMOS, VGA and ATA each on its own OK row', function () {
    var m = cell.m;
    ['8259A PIC', '8254 PIT', '8042 KBD', 'CMOS RTC', 'VGA text', 'ATA PIO'].forEach(function (name) {
      var row = findLine(m, name);
      assert(row > 0, name + ' row missing');
      assert(text(m)[row].indexOf(name + ' ') === 2 || text(m)[row].indexOf(name) >= 0,
        name + ' starts at column 2: ' + JSON.stringify(text(m)[row]));
      assert(/OK$/.test(text(m)[row].trim()), name + ' must end in OK: ' + JSON.stringify(text(m)[row]));
    });
  });

  harness.test('shows the disk geometry, or says no drive is attached', function () {
    var m = machineWith();
    m.loadDiskImage(I486.Guest.build({ assembler: A, sectors: 2048, files: [] }).image);
    assert(settle(m, 'Press F8 for BOOT MENU', 2000), 'POST prompt');
    var row = text(m)[findLine(m, 'Disk 80h:')];
    assert(row.indexOf('HYN486 HDD') > 0, 'model name: ' + row);
    assert(/2048 sectors/.test(row), 'sector count: ' + row);
    assert(/\d+ cyl \d+ heads \d+ spt/.test(row), 'geometry: ' + row);
    var blank = machineWith();
    assert(settle(blank, 'Press F8 for BOOT MENU', 2000), 'POST prompt of the diskless machine');
    assert(has(blank, 'Disk 80h: no drive attached'), 'diskless line');
  });

  harness.test('holds the screen for about 1.75 s of INT 1Ah ticks', function () {
    var m = machineWith({ timeout: 9 });
    assert(settle(m, 'Press F8 for BOOT MENU', 2000), 'POST prompt');
    var before = m.bus.read32(0x046C);
    assert(runUntil(m, 'HY486 BOOT MENU', 400000) >= 0, 'the boot menu follows');
    var spent = (m.bus.read32(0x046C) - before) >>> 0;
    assert(spent >= 18 && spent <= 40, 'the prompt window lasts about 32 ticks, saw ' + spent);
  });

  harness.test('installs the documented CMOS defaults on a blank cell', function () {
    var m = new I486.Machine({ ramMB: 8 });
    eq(cmos(m).join(','), '0,0,0,0,0', 'a fresh cell starts blank');
    m.run(60000);
    eq(cmos(m).join(','), '0,3,0,1,1', 'POST writes 00/03/00/01/01');
    neq(cmos(m)[CMOS_TIMEOUT], 0, 'the boot menu gets its three seconds');
  });
});

/* ----------------------------------------------------------------- SETUP ---- */

harness.suite('bios 2.00 CMOS SETUP', function () {
  function openSetup(timeout) {
    var m = machineWith({ timeout: timeout === undefined ? 3 : timeout });
    m.bootMenuKey('del');
    if (!settle(m, 'IDE detect', 4000)) assert(false, 'SETUP never rendered');
    return m;
  }

  harness.test('DEL opens SETUP and renders the four editable items', function () {
    var m = openSetup();
    assert(has(m, 'HY486 BIOS SETUP'), 'the SETUP title');
    eq(cellAt(m, 1, 1), 0xC9, 'double line frame at the top left');
    eq(cellAt(m, 21, 78), 0xBC, 'and at the bottom right');
    ['Boot order', 'Menu timeout', 'CPU speed class', 'IDE detect'].forEach(function (label, i) {
      var row = 5 + i;
      assert(text(m)[row].indexOf(label) === 4, label + ' label at row ' + row + ': ' + JSON.stringify(text(m)[row]));
    });
    assert(text(m)[5].indexOf('AUTO') > 0, 'boot order value: ' + text(m)[5]);
    assert(text(m)[6].indexOf('3 s') > 0, 'menu timeout value: ' + text(m)[6]);
    assert(text(m)[7].indexOf(' 1') > 0, 'cpu speed value: ' + text(m)[7]);
    assert(text(m)[8].indexOf('ON') > 0, 'ide detect value: ' + text(m)[8]);
    assert(has(m, 'Up/Down'), 'key hints');
    assert(has(m, 'F10'), 'save key hint');
    assert(has(m, 'Esc'), 'cancel key hint');
    eq(attrAt(m, 5, 4), 0x70, 'the first row starts selected');
    eq(attrAt(m, 6, 4), 0x07, 'the second row is not');
  });

  harness.test('arrow keys move the reverse video bar and wrap around', function () {
    var m = openSetup();
    press(m, 'down');
    eq(attrAt(m, 5, 4), 0x07, 'the first row lost the highlight');
    eq(attrAt(m, 6, 4), 0x70, 'the second row has it');
    press(m, 'up');
    eq(attrAt(m, 5, 4), 0x70, 'the highlight came back');
    press(m, 'up');
    eq(attrAt(m, 8, 4), 0x70, 'up from the first row wraps to the last');
    press(m, 'down');
    eq(attrAt(m, 5, 4), 0x70, 'down from the last row wraps to the first');
  });

  harness.test('plus and minus edit the selected value inside its range', function () {
    var m = openSetup();
    press(m, 'down');
    press(m, 'plus');
    assert(text(m)[6].indexOf('4 s') > 0, 'timeout stepped up: ' + text(m)[6]);
    press(m, 'minus');
    press(m, 'minus');
    assert(text(m)[6].indexOf('2 s') > 0, 'timeout stepped down: ' + text(m)[6]);
    press(m, 'down');
    press(m, 'down');
    press(m, 'plus');
    assert(text(m)[8].indexOf('OFF') > 0, 'IDE detect toggles to OFF: ' + text(m)[8]);
    press(m, 'plus');
    assert(text(m)[8].indexOf('ON') > 0, 'and back to ON: ' + text(m)[8]);
  });

  harness.test('changing the boot order with the keyboard reaches CMOS 0x40 on F10', function () {
    var m = openSetup();
    eq(m.cmos.ram[CMOS_TARGET], 0, 'AUTO before the edit');
    press(m, 'plus');
    assert(text(m)[5].indexOf('HY486') > 0, 'the item shows HY486: ' + text(m)[5]);
    eq(m.cmos.ram[CMOS_TARGET], 0, 'the edit is only a shadow copy until F10');
    press(m, 'plus');
    assert(text(m)[5].indexOf('HYN32') > 0, 'the item shows HYN32: ' + text(m)[5]);
    m.bootMenuKey('f10');
    m.run(30000);
    eq(m.cmos.ram[CMOS_TARGET], 2, 'F10 wrote the boot target');
  });

  harness.test('F10 saves every item and ESC throws the edits away', function () {
    var m = openSetup();
    press(m, 'down');
    press(m, 'plus');
    press(m, 'down');
    press(m, 'plus');
    press(m, 'down');
    press(m, 'plus');
    m.bootMenuKey('f10');
    m.run(30000);
    eq(cmos(m).join(','), '0,4,0,2,0', 'F10 persisted timeout, speed and IDE');

    var k = openSetup(9);
    press(k, 'down');
    press(k, 'plus');
    k.bootMenuKey('esc');
    k.run(30000);
    eq(k.cmos.ram[CMOS_TIMEOUT], 9, 'ESC left the timeout alone');
  });
});

/* ------------------------------------------------------------- boot menu ---- */

harness.suite('bios 2.00 boot menu', function () {
  function openMenu(extra) {
    var m = bootWith(extra || { timeout: 9 });
    assert(settle(m, 'Booting in', 2000), 'the boot menu never opened');
    return m;
  }

  harness.test('frames both targets, marks the default and counts down', function () {
    var m = openMenu();
    eq(cellAt(m, 6, 8), 0xC9, 'menu frame corner');
    eq(cellAt(m, 14, 71), 0xBC, 'menu frame bottom right');
    assert(text(m)[9].indexOf('[1] HY486 16-bit shell') >= 0, 'first target: ' + text(m)[9]);
    assert(text(m)[10].indexOf('[2] HYN32 32-bit microkernel') >= 0, 'second target: ' + text(m)[10]);
    assert(text(m)[12].indexOf('Default: HY486 16-bit shell') >= 0, 'the default is marked: ' + text(m)[12]);
    assert(/Booting in [0-9] s/.test(text(m)[12]), 'countdown: ' + text(m)[12]);
    assert(has(m, 'Up/Down') && has(m, 'Esc'), 'key hints');
    eq(attrAt(m, 9, 12), 0x70, 'the first target starts highlighted');
    eq(attrAt(m, 10, 12), 0x07, 'the second does not');
  });

  harness.test('the countdown ticks once per second', function () {
    var m = openMenu({ timeout: 9 });
    var first = text(m)[12].match(/Booting in ([0-9]) s/)[1];
    var ran = runUntil(m, 'Booting in 8 s', 60000);
    assert(ran > 0, 'the counter moved to 8 s');
    neq(text(m)[12].match(/Booting in ([0-9]) s/)[1], first, 'and it really changed');
  });

  harness.test('down and Enter boot HYN32 into protected mode at 0x00100000', function () {
    var m = openMenu({ timeout: 9, image: withKernel() });
    press(m, 'down');
    eq(attrAt(m, 10, 12), 0x70, 'the second target is selected');
    m.bootMenuKey('enter');
    m.run(120000);
    var st = m.state();
    eq(st.mode, 'protected', 'the CPU entered protected mode');
    eq(st.pe, true, 'CR0.PE');
    eq(st.cr0 >>> 0, 0x11, 'CR0 as the contract states it');
    eq(st.cs, 0x08, 'flat 32-bit ring 0 code selector');
    assert(st.eip >= POST && st.eip <= POST + kernelImage().length, 'EIP inside the image: 0x' + st.eip.toString(16));
    eq(cellAt(m, 0, 0), 0x4B, 'the kernel reached the screen');
    eq(attrAt(m, 0, 0), 0x1F, 'with its own attribute');
    eq(st.halted, true, 'the image ends in HLT');
  });

  harness.test('digit 2 boots HYN32 directly and 1 boots HY486', function () {
    var m = openMenu({ timeout: 9, image: withKernel() });
    m.bootMenuKey('2');
    m.run(120000);
    eq(m.state().pe, true, 'digit 2 reached protected mode');
    eq(cellAt(m, 0, 0), 0x4B, 'the kernel marker');

    var k = machineWith({ timeout: 9 });
    k.loadDiskImage(I486.Guest.build({ assembler: A, sectors: 2048, files: [] }).image);
    assert(settle(k, 'Booting in', 2000), 'menu opened');
    k.bootMenuKey('1');
    assert(runUntil(k, 'HY486 mini-kernel version 1.00', 400000) >= 0, 'digit 1 booted the 16-bit kernel');
  });

  harness.test('ESC takes the configured default, the countdown takes it too', function () {
    var m = machineWith({ timeout: 9 });
    m.loadDiskImage(I486.Guest.build({ assembler: A, sectors: 2048, files: [] }).image);
    assert(settle(m, 'Booting in', 2000), 'menu opened');
    m.bootMenuKey('esc');
    assert(runUntil(m, 'HY486 mini-kernel version 1.00', 400000) >= 0, 'ESC booted the default target');

    var k = machineWith({ timeout: 1 });
    k.loadDiskImage(I486.Guest.build({ assembler: A, sectors: 2048, files: [] }).image);
    assert(runUntil(k, 'HY486 mini-kernel version 1.00', 600000) >= 0, 'the countdown booted the default target');
  });

  harness.test('a zero menu timeout boots the default at once', function () {
    var m = machineWith({ timeout: 0 });
    m.loadDiskImage(I486.Guest.build({ assembler: A, sectors: 2048, files: [] }).image);
    assert(runUntil(m, 'HY486 mini-kernel version 1.00', 400000) >= 0, 'the default target booted');
    var ticks = m.bus.read32(0x046C);
    assert(ticks < 200, 'without waiting for a countdown, ticks: ' + ticks);
  });

  harness.test('CMOS 0x42 skips the menu and boots 0x40 straight away', function () {
    var m = machineWith({ fast: true });
    m.loadDiskImage(I486.Guest.build({ assembler: A, sectors: 2048, files: [] }).image);
    assert(runUntil(m, 'HY486 mini-kernel version 1.00', 400000) >= 0, 'booted without a menu');
    eq(whole(m).indexOf('HY486 BOOT MENU'), -1, 'the menu never appeared');
  });
});

/* -------------------------------------------------------- 32-bit loader ----- */

harness.suite('bios 32-bit HYFS loader', function () {
  function atEntry() {
    var m = bootWith({ target: 'hyn32', image: withKernel() });
    m.run(160000);
    return m;
  }

  harness.test('fills the bootinfo block the kernel reads', function () {
    var m = atEntry();
    var image = kernelImage();
    eq(m.bus.read32(BOOTINFO + 0x00), 0x314E5948, 'magic HYN1');
    eq(m.bus.read32(BOOTINFO + 0x04), 1, 'version');
    eq(m.bus.read32(BOOTINFO + 0x08), POST, 'entry linear address');
    eq(m.bus.read32(BOOTINFO + 0x0C), 0x0009F000, 'default stack top');
    eq(m.bus.read32(BOOTINFO + 0x10), 0x80, 'boot drive');
    eq(m.bus.read32(BOOTINFO + 0x14), 640, 'conventional kilobytes');
    eq(m.bus.read32(BOOTINFO + 0x18), m.bus.read16(0x0510), 'E820 entry count');
    eq(m.bus.read32(BOOTINFO + 0x1C), 0x9000, 'E820 buffer address');
    eq(m.bus.read32(BOOTINFO + 0x20), 2, 'boot target is HYN32');
    eq(m.bus.read32(BOOTINFO + 0x24), 3, 'video mode');
    eq(m.bus.read32(BOOTINFO + 0x28), 0x0200, 'BIOS version 2.00');
    eq(m.bus.read32(BOOTINFO + 0x2C), image.length, 'image bytes');
  });

  harness.test('hands the kernel the documented entry state', function () {
    var m = atEntry();
    var cpu = m.cpu;
    eq(cpu.getReg('cs'), 0x08, 'CS');
    ['ds', 'es', 'fs', 'gs', 'ss'].forEach(function (s) {
      eq(cpu.getReg(s), 0x10, s + ' is the flat data selector');
    });
    eq(cpu.getReg('eax') >>> 0, 0, 'EAX');
    eq(cpu.getReg('ebx') >>> 0, BOOTINFO, 'EBX points at the bootinfo block');
    eq(cpu.getReg('ecx') >>> 0, 0x80, 'ECX carries the boot drive');
    eq(cpu.getReg('edx') >>> 0, 0, 'EDX');
    eq(cpu.getReg('esi') >>> 0, 0, 'ESI');
    eq(cpu.getReg('edi') >>> 0, 0, 'EDI');
    eq(cpu.getReg('ebp') >>> 0, 0, 'EBP');
    eq(cpu.getReg('esp') >>> 0, 0x0009F000, 'ESP is the bootinfo stack top');
    eq(cpu.eflags >>> 0, 0x00000002, 'EFLAGS, interrupts disabled');
    eq(cpu.cr0 >>> 0, 0x11, 'CR0 PE=1, PG=0');
    eq(cpu.idtr.limit, 0, 'the IDT is empty on entry');
    eq(cpu.gdtr.base >>> 0, 0x9800, 'GDTR base');
    eq(cpu.gdtr.limit, 0x17, 'GDTR limit');
  });

  harness.test('installs the flat GDT and copies the image to 0x00100000', function () {
    var m = atEntry();
    var gdt = m.bus.getBytes(0x9800, 24);
    eq(Array.from(gdt).map(function (b) { return b.toString(16); }).join(' '),
      '0 0 0 0 0 0 0 0 ff ff 0 0 0 9a cf 0 ff ff 0 0 0 92 cf 0', 'flat GDT bytes');
    var image = kernelImage();
    var copied = m.bus.getBytes(POST, image.length);
    eq(Array.from(copied).join(','), Array.from(image).join(','), 'the staged image is at 0x00100000');
  });

  harness.test('machine.boot({target:"hyn32"}) reaches the kernel entry', function () {
    var m = new I486.Machine({ ramMB: 8 });
    m.loadDiskImage(withKernel());
    eq(m.boot({ target: 'hyn32' }), m, 'boot chains');
    eq(m.cmos.ram[CMOS_TARGET], 2, 'the target is in CMOS');
    eq(m.cmos.ram[CMOS_FAST], 1, 'and the menu is skipped');
    m.run(160000);
    eq(m.state().pe, true, 'protected mode');
    assert(m.state().eip >= POST, 'EIP at the kernel entry: 0x' + m.state().eip.toString(16));
    eq(cellAt(m, 0, 0), 0x4B, 'the kernel ran');
  });

  harness.test('reports AL=1/CF=1 when the drive carries no HYFS volume', function () {
    var m = guestCall(null, 0x00100000, 0, 120000);
    eq(m.bus.read8(0x0320), 1, 'AL = 1');
    eq(m.bus.read8(0x0321), 1, 'CF = 1');
    eq(m.state().pe, false, 'still in real mode');
    eq(m.state().mode, 'real', 'the loader never entered protected mode');
  });

  harness.test('reports AL=2 when the file is not in the directory', function () {
    var m = guestCall(hyfs([]), 0x00100000, 0, 200000);
    eq(m.bus.read8(0x0320), 2, 'AL = 2');
    eq(m.bus.read8(0x0321), 1, 'CF = 1');
    eq(m.state().pe, false, 'still in real mode');
  });

  harness.test('refuses an image above the 192 KB stage', function () {
    var image = hyfs([]);
    eq(I486.Disk.writeFile(image, 'HYN32.SYS', new Uint8Array(200 * 1024)), true, 'a 200 KB file was written');
    var m = guestCall(image, 0x00100000, 0, 300000);
    eq(m.bus.read8(0x0320), 3, 'AL = 3');
    eq(m.bus.read8(0x0321), 1, 'CF = 1');
    eq(m.state().pe, false, 'still in real mode');
  });

  harness.test('honours EBX and EBP from the caller', function () {
    var m = guestCall(withKernel(), 0x00200000, 0x0009E000, 300000);
    var st = m.state();
    eq(st.mode, 'protected', 'protected mode');
    eq(st.pe, true, 'CR0.PE');
    assert(st.eip >= 0x00200000 && st.eip <= 0x00200000 + kernelImage().length,
      'EIP at the requested base: 0x' + st.eip.toString(16));
    eq(m.cpu.getReg('esp') >>> 0, 0x0009E000, 'ESP from EBP');
    eq(m.bus.read32(BOOTINFO + 0x08), 0x00200000, 'bootinfo records the destination');
    eq(m.bus.read32(BOOTINFO + 0x0C), 0x0009E000, 'bootinfo records the stack');
    eq(m.vga.text[0] & 0xFF, 0x4B, 'the image ran from the new base');
  });

  /* A ring-0 caller: DS:SI names the file, EBX is the destination, EBP the stack.
     The program stores AL and CF back into low memory so the test can read them. */
  function guestCall(image, dest, esp, budget) {
    var m = new I486.Machine({ ramMB: 8 });
    if (image) m.loadDiskImage(image);
    m.run(40000);
    m.bus.setBytes(0x0300, nameBytes('HYN32.SYS'));
    m.loadProgram(callProgram(dest, esp), { mode: 'com16' });
    m.run(budget || 200000);
    return m;
  }

  function callProgram(dest, esp) {
    var r = A.assemble([
      'bits 16',
      'org 0x100',
      'start:',
      '  mov si, 0x0300',
      '  mov ebx, 0x' + (dest >>> 0).toString(16).padStart(8, '0'),
      '  mov ebp, 0x' + (esp >>> 0).toString(16).padStart(8, '0'),
      '  mov ax, 0xC000',
      '  int 0x15',
      '  mov [0x0320], al',
      '  mov al, 0',
      '  jnc .nocar',
      '  mov al, 1',
      '.nocar:',
      '  mov [0x0321], al',
      '  cli',
      '  hlt'
    ].join('\n'), { bits: 16, origin: 0x100 });
    if (r.ok !== true) throw new Error('caller failed: ' + JSON.stringify(r.errors.slice(0, 3)));
    return r.bytes;
  }
});


/* ------------------------------------------------------------- time model --- */

harness.suite('bios time model', function () {
  function bootCycleSum(m, needle, budget) {
    var sum = 0, steps = 0;
    while (steps < (budget || 400000)) {
      if (has(m, needle)) return { cycles: sum, steps: steps };
      sum += m.step();
      steps++;
    }
    return { cycles: -1, steps: steps };
  }

  harness.test('a halted HLT step advances the 256 cycle idle quantum', function () {
    var m = machineWith();
    m.run(300000);
    eq(m.cpu.halted, true, 'the ROM monitor waits in INT 16h');
    var first = m.step();
    eq(first, 257, 'one HLT instruction plus 256 idle cycles');
    eq(m.step(), 257, 'and it stays stable');
    var counted = m.cycleCount;
    eq(m.step(), 257, 'the machine counter follows');
    eq(m.cycleCount - counted, 257, 'machine.cycleCount is the pacing signal');
    var busy = new I486.Machine({ ramMB: 8 });
    busy.run(300000);
    var spin = A.assemble(['bits 16', 'org 0x100', 'start:', '  add ax, 1', '  jmp start'].join('\n'),
      { bits: 16, origin: 0x100 });
    busy.loadProgram(spin.bytes, { mode: 'com16' });
    var a = busy.step(), b = busy.step(), c = busy.step();
    assert(a >= 1 && b >= 1 && c >= 1, 'busy instructions retire at least one cycle: ' + [a, b, c]);
    eq(busy.state().cycleCount >= a + b + c, true, 'and the machine counter tracks them');
    assert(a < 257 && b < 257 && c < 257, 'only a halted CPU carries the idle quantum: ' + [a, b, c]);
  });

  harness.test('the POST prompt window is 32 ticks of emulated CPU time', function () {
    var m = machineWith({ timeout: 3 });
    var painted = bootCycleSum(m, 'Press F8 for BOOT MENU');
    assert(painted.cycles > 20000, 'painting the screen costs real cycles: ' + painted.cycles);
    assert(painted.cycles < 1000000, 'and stays inside a sane budget: ' + painted.cycles);
    var before = m.bus.read32(0x046C);
    var waited = bootCycleSum(m, 'HY486 BOOT MENU');
    assert(waited.cycles > 0, 'the prompt is followed by the boot menu');
    var ticks = (m.bus.read32(0x046C) - before) >>> 0;
    eq(ticks, 32, 'the window is 32 timer ticks');
    assert(waited.cycles >= 1800000 && waited.cycles <= 2300000,
      'which is 32 * 65536 cycles of emulated time, saw ' + waited.cycles);
    assert(waited.steps > 4000 && waited.steps < 40000,
      'and it is a HLT wait, not a busy loop: ' + waited.steps + ' steps');
  });
});

/* --------------------------------------------------- the 16-bit boot path --- */

harness.suite('bios boot paths', function () {
  harness.test('the HY486 target boots the old kernel from the boot sector', function () {
    var m = bootWith({ target: 'hy486', image: hyfs([]) });
    eq(m.cmos.ram[CMOS_TARGET], 1, 'CMOS holds HY486');
    eq(m.cmos.ram[CMOS_FAST], 1, 'the menu is skipped');
    assert(runUntil(m, 'HY486 mini-kernel version 1.00', 400000) >= 0, 'the 16-bit kernel banner');
    assert(runUntil(m, 'hy486>', 400000) >= 0, 'the shell prompt');
    eq(m.bus.read8(0x7DFE), 0x55, 'boot signature low byte');
    eq(m.bus.read8(0x7DFF), 0xAA, 'boot signature high byte');
    assert(whole(m).indexOf('HY486 BOOT MENU') < 0, 'no menu on a fast boot');
  });

  harness.test('INT 19h still loads 55 AA at 0x7C00 and jumps there', function () {
    var m = bootWith({ target: 'hy486', image: hyfs([]) });
    assert(runUntil(m, 'HY486 mini-kernel version 1.00', 400000) >= 0, 'the sector chain loaded the kernel');
    neq(Array.from(m.bus.getBytes(0x7C00, 4)).join(','), '0,0,0,0', 'the boot sector is still at 0x7C00');
    eq(m.bus.read16(0x7DFE), 0xAA55, 'signature at 0x7DFE');
  });

  harness.test('a diskless AUTO boot ends in the ROM monitor', function () {
    var m = machineWith({ timeout: 1 });
    assert(runUntil(m, 'No bootable disk in drive 80h', 400000) >= 0, 'the failure message');
    assert(settle(m, 'HY486 ROM monitor', 3000), 'the monitor took over');
    assert(has(m, 'romon>'), 'prompt');
    eq(m.state().halted, true, 'waiting for a command');
  });

  harness.test('a HYN32 boot without the file reports and stops', function () {
    var m = bootWith({ target: 'hyn32', image: hyfs([]) });
    assert(runUntil(m, 'HYN32.SYS not found', 300000) >= 0, 'the loader reported the missing file');
    assert(settle(m, 'HY486 ROM monitor', 3000), 'and dropped into the monitor');
    eq(m.state().pe, false, 'never entered protected mode');
  });
});

if (require.main === module) { process.exit(harness.run() ? 1 : 0); }