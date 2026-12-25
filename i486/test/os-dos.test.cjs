'use strict';

/*
 * Regression tests for Virtual Floppy Drive A: (DL=0x00), BIOS INT 13h floppy
 * services, CPU real-mode/HIMEM compatibility fixes (TF delay, real-mode CPL=0,
 * unreal-mode data limits), and full interactive boot of real FreeDOS
 * (i486/images/freedos722.img) to A:\> running VER, DIR, and HELLO.
 *   node i486/test/os-dos.test.cjs
 */

var fs = require('fs');
var path = require('path');
var harness = require('./harness.cjs');
var suite = harness.suite;
var test = harness.test;
var assert = harness.assert;
var eq = harness.eq;

require('../lib/bus.js');
require('../lib/cpu.js');
require('../lib/devices.js');
require('../lib/disk.js');
require('../lib/asm.js');
require('../lib/disasm.js');
require('../lib/bios.js');
require('../lib/guest.js');
require('../lib/hyn32.js');
require('../lib/hyn32-servers.js');
require('../lib/machine.js');

var I486 = global.I486;
var Machine = I486.Machine;
var Assembler = I486.Assembler;

var FREEDOS_PATH = path.join(__dirname, '..', 'images', 'freedos722.img');

var SC = {
  a: 0x1E, b: 0x30, c: 0x2E, d: 0x20, e: 0x12, f: 0x21, g: 0x22, h: 0x23,
  i: 0x17, j: 0x24, k: 0x25, l: 0x26, m: 0x32, n: 0x31, o: 0x18, p: 0x19,
  q: 0x10, r: 0x13, s: 0x1F, t: 0x14, u: 0x16, v: 0x2F, w: 0x11, x: 0x2D,
  y: 0x15, z: 0x2C, ' ': 0x39, '\r': 0x1C, '.': 0x34
};

function typeCommand(m, text) {
  for (var i = 0; i < text.length; i++) {
    var sc = SC[text[i].toLowerCase()];
    assert(sc !== undefined, 'unknown scancode for ' + JSON.stringify(text[i]));
    m.setKey(sc, true);
    m.run(80000);
    m.setKey(sc, false);
    m.run(80000);
  }
}

function screenText(m) {
  return m.getScreenText().join('\n');
}

function makeRawFloppy(sectors) {
  var img = new Uint8Array(sectors * 512);
  /* Write a distinguishable pattern into sector 0 and sector 1 */
  img[0] = 0xEB; img[1] = 0x3C; img[2] = 0x90;
  img[510] = 0x55; img[511] = 0xAA;
  for (var i = 0; i < 512; i++) img[512 + i] = (i * 7 + 0x13) & 0xFF;
  return img;
}

/* ----------------------------------------------------- Virtual Floppy A: -- */

suite('floppy: drive geometry and machine API', function () {
  test('auto-detects standard 360KB, 720KB, 1.2MB and 1.44MB geometries', function () {
    var m = new Machine({ ramMB: 4 });
    var cases = [
      { sectors: 720,  cyl: 40, heads: 2, spt: 9,  type: 1, cmos10: 0x10 },
      { sectors: 1440, cyl: 80, heads: 2, spt: 9,  type: 3, cmos10: 0x30 },
      { sectors: 2400, cyl: 80, heads: 2, spt: 15, type: 2, cmos10: 0x20 },
      { sectors: 2880, cyl: 80, heads: 2, spt: 18, type: 4, cmos10: 0x40 }
    ];
    cases.forEach(function (c) {
      var img = makeRawFloppy(c.sectors);
      m.insertFloppy(img);
      eq(m.dev.floppy.inserted, true, 'inserted ' + c.sectors);
      eq(m.dev.floppy.geometry.cyl, c.cyl, 'cyl ' + c.sectors);
      eq(m.dev.floppy.geometry.heads, c.heads, 'heads ' + c.sectors);
      eq(m.dev.floppy.geometry.spt, c.spt, 'spt ' + c.sectors);
      eq(m.dev.floppy.geometry.mediaType, c.type, 'mediaType ' + c.sectors);
      eq(m.dev.cmos.getRegister(0x10), c.cmos10, 'CMOS 0x10 ' + c.sectors);
      eq(m.dev.cmos.getRegister(0x14) & 0x01, 0x01, 'CMOS 0x14 floppy bit set');
      eq(m.state().floppyInserted, true, 'state.floppyInserted');
      eq(m.state().floppySectors, c.sectors, 'state.floppySectors');
    });
    m.ejectFloppy();
    eq(m.dev.floppy.inserted, false, 'ejected');
    eq(m.dev.cmos.getRegister(0x10), 0x00, 'CMOS 0x10 cleared');
    eq(m.dev.cmos.getRegister(0x14) & 0x01, 0x00, 'CMOS 0x14 floppy bit cleared');
    eq(m.state().floppyInserted, false, 'state.floppyInserted false');
    eq(m.state().floppySectors, 0, 'state.floppySectors 0');
  });

  test('inserted floppy persists across reboot and boot({target}) clears bootFloppy flag', function () {
    var m = new Machine({ ramMB: 4 });
    var img = makeRawFloppy(1440);
    m.bootFloppy(img);
    eq(m.dev.floppy.inserted, true, 'inserted on bootFloppy');
    eq(m.dev.floppy.bootRequested, true, 'bootRequested on bootFloppy');
    m.reboot();
    eq(m.dev.floppy.inserted, true, 'persists across reboot');
    eq(m.dev.floppy.sectors, 1440, 'sector count preserved');
    m.boot({ target: 'hy486' });
    eq(m.dev.floppy.bootRequested, false, 'boot({target}) clears bootRequested');
    eq(m.dev.floppy.inserted, true, 'floppy stays inserted after target boot');
  });
});

/* ------------------------------------------- BIOS INT 13h DL=0x00 & BDA -- */

suite('bios: INT 13h floppy services and DOS-safe memory', function () {
  test('INT 13h DL=0x00 supports AH=08h, 15h, 02h, 03h, 04h without clobbering 0060:0000 or 0x0504', function () {
    var m = new Machine({ ramMB: 4 });
    var img = makeRawFloppy(1440);
    m.insertFloppy(img);
    m.powerOn();
    /* Run through BIOS POST init (well past ivt_init + floppy_init) */
    m.run(20000);

    /* Plant sentinel bytes in 0000:0504 and 0060:0000..0070:00FF to prove runtime
       INT 13h DL=0x80 probe does not clobber DOS kernel low memory */
    m.bus.write8(0x0504, 0xA5);
    m.bus.write32(0x0600, 0x11223344);
    m.bus.write32(0x0700, 0x55667788);

    var src = [
      'bits 16',
      'org 0x100',
      /* 1. Probe missing HDD DL=0x80 AH=08h (must not clobber 0x0504 / 0x0600..0x07FF) */
      'mov ah, 0x08',
      'mov dl, 0x80',
      'int 0x13',
      /* 2. Query floppy drive parameters DL=0x00 AH=08h */
      'mov ah, 0x08',
      'xor dl, dl',
      'int 0x13',
      'mov [0x2000], bx',
      'mov [0x2002], cx',
      'mov [0x2004], dx',
      /* 3. Query floppy drive type AH=15h */
      'mov ah, 0x15',
      'xor dl, dl',
      'int 0x13',
      'mov [0x2006], ax',
      /* 4. Read sector 2 (CHS 0/0/2 = LBA 1) into 0x3000 */
      'mov ax, cs',
      'mov es, ax',
      'mov bx, 0x3000',
      'mov ax, 0x0201',
      'mov cx, 0x0002',
      'xor dx, dx',
      'int 0x13',
      'mov [0x2008], ax',
      /* 5. Modify buffer and write to sector 3 (CHS 0/0/3 = LBA 2), then verify and read back to 0x3400 */
      'mov word [0x3000], 0xCAFE',
      'mov word [0x3002], 0xBEEF',
      'mov ax, 0x0301',
      'mov cx, 0x0003',
      'xor dx, dx',
      'int 0x13',
      'mov [0x200A], ax',
      'mov ax, 0x0401',
      'mov cx, 0x0003',
      'xor dx, dx',
      'int 0x13',
      'mov [0x200C], ax',
      'mov bx, 0x3400',
      'mov ax, 0x0201',
      'mov cx, 0x0003',
      'xor dx, dx',
      'int 0x13',
      'mov [0x200E], ax',
      'cli',
      'hlt'
    ].join('\n');

    var r = Assembler.assemble(src, { bits: 16, origin: 0x100 });
    assert(r.ok, 'assembler ok: ' + (r.errors && r.errors.join('; ')));
    m.loadProgram(r.bytes, { mode: 'com16' });
    m.run(100000);
    assert(m.isDeadHalted(), 'program completed and dead-halted');

    var segBase = m.cpu.segs[3].base >>> 0;
    /* Check AH=08h results for 720KB floppy: BL=3, CH=79, CL=9, DH=1, DL=1 */
    eq(m.bus.read16(segBase + 0x2000) & 0xFF, 0x03, 'AH=08h BL=3 (720KB)');
    eq(m.bus.read16(segBase + 0x2002), (79 << 8) | 9, 'AH=08h CX=(79<<8)|9');
    eq(m.bus.read16(segBase + 0x2004), (1 << 8) | 1, 'AH=08h DX=(1<<8)|1');
    /* Check AH=15h result: AH=1 (diskette without change-line) */
    eq((m.bus.read16(segBase + 0x2006) >> 8) & 0xFF, 0x01, 'AH=15h returns AH=1');
    /* Check read/write/verify return AX=0x0001 (AH=0 status, AL=1 sector) */
    eq(m.bus.read16(segBase + 0x2008), 0x0001, 'AH=02h read LBA 1 status');
    eq(m.bus.read16(segBase + 0x200A), 0x0001, 'AH=03h write LBA 2 status');
    eq(m.bus.read16(segBase + 0x200C), 0x0001, 'AH=04h verify LBA 2 status');
    eq(m.bus.read16(segBase + 0x200E), 0x0001, 'AH=02h readback LBA 2 status');
    /* Verify sector data round-trip */
    eq(m.bus.read16(segBase + 0x3400), 0xCAFE, 'written sector word 0 read back');
    eq(m.bus.read16(segBase + 0x3402), 0xBEEF, 'written sector word 1 read back');
    eq(m.bus.read8(segBase + 0x3410), (0x10 * 7 + 0x13) & 0xFF, 'rest of sector 1 pattern preserved');
    /* Verify DOS kernel low memory was NOT clobbered */
    eq(m.bus.read8(0x0504), 0xA5, '0x0504 untouched by INT 13h DL=0x80');
    eq(m.bus.read32(0x0600) >>> 0, 0x11223344, '0x0600 untouched by INT 13h DL=0x80');
    eq(m.bus.read32(0x0700) >>> 0, 0x55667788, '0x0700 untouched by INT 13h DL=0x80');
  });
});

/* -------------------------------- CPU real-mode / HIMEM compatibility -- */

suite('cpu: real-mode TF, CPL=0, and unreal mode', function () {
  test('IRET setting TF=1 executes the target instruction before trapping #DB', function () {
    var bus = new I486.Bus({ ramMB: 1 });
    var cpu = new I486.CPU(bus);
    cpu.reset();
    cpu.setSeg('cs', 0); cpu.setSeg('ds', 0); cpu.setSeg('ss', 0);
    cpu.setReg('esp', 0x4000);

    /* IVT vector 1 (#DB) -> 0000:0600: inc word [0x500]; iret */
    bus.write16(4, 0x0600);
    bus.write16(6, 0x0000);
    var h = Assembler.assemble('bits 16\norg 0x600\ninc word [0x500]\niret', { bits: 16, origin: 0x600 });
    assert(h.ok, 'handler assembles');
    bus.setBytes(0x0600, h.bytes);

    /* Target at 0000:0700: inc ax; pushf; pop bx; and bh, 0xFE; push bx; popf; cli; hlt */
    var t = Assembler.assemble([
      'bits 16',
      'org 0x700',
      'inc ax',
      'pushf',
      'pop bx',
      'and bh, 0xFE',
      'push bx',
      'popf',
      'cli',
      'hlt'
    ].join('\n'), { bits: 16, origin: 0x700 });
    assert(t.ok, 'target assembles');
    bus.setBytes(0x0700, t.bytes);

    /* Start at 0000:0800 with IRET frame pointing to 0000:0700 with TF=1 (0x0102) */
    bus.write8(0x0800, 0xCF); /* iret */
    bus.write16(0x3FFA, 0x0700);
    bus.write16(0x3FFC, 0x0000);
    bus.write16(0x3FFE, 0x0102);
    cpu.setReg('esp', 0x3FFA);
    cpu.setReg('eax', 0);
    cpu.setReg('eip', 0x0800);

    /* Step 1: IRET transfers to 0000:0700 with TF=1 and MUST NOT trap on itself */
    cpu.step();
    eq(cpu.eip, 0x0700, 'IRET lands on target without trapping itself');
    eq(bus.read16(0x0500), 0, '#DB has not fired yet');

    /* Step 2: inc ax executes, then #DB fires at 0000:0600 */
    cpu.step();
    eq(cpu.getReg('ax'), 1, 'target instruction executed');
    eq(cpu.eip, 0x0600, '#DB vectored after target instruction');

    /* Run to completion without infinite loop */
    for (var i = 0; i < 40 && !cpu.halted; i++) cpu.step();
    eq(cpu.halted, true, 'program exited TF cleanly and halted');
    assert(bus.read16(0x0500) >= 1 && bus.read16(0x0500) <= 10, 'finite #DB trap count: ' + bus.read16(0x0500));
  });

  test('real-mode CS with low bits set keeps CPL=0 for protected-mode entry (HIMEM pattern)', function () {
    var bus = new I486.Bus({ ramMB: 2 });
    var cpu = new I486.CPU(bus);
    cpu.reset();

    /* Load code at segment 0x027F (low 2 bits == 3, linear base 0x27F0) */
    cpu.setSeg('cs', 0x027F);
    cpu.setSeg('ds', 0x027F);
    cpu.setSeg('ss', 0x027F);
    cpu.setReg('esp', 0x1000);
    eq(cpu.cpl, 0, 'real-mode CPL is 0 even when CS=0x027F');

    /* Build GDT at 0x27F0 + 0x90 = 0x2880 (well past code bytes):
       0x08: 16-bit code seg base 0x27F0 limit 0xFFFF DPL=0
       0x10: 32-bit flat data seg base 0x00000000 limit 4GB DPL=0 */
    var gdtPhys = 0x2880;
    bus.setBytes(gdtPhys + 0x08, [0xFF, 0xFF, 0xF0, 0x27, 0x00, 0x9A, 0x00, 0x00]);
    bus.setBytes(gdtPhys + 0x10, [0xFF, 0xFF, 0x00, 0x00, 0x00, 0x92, 0xCF, 0x00]);
    /* GDTR descriptor at 0x27F0 + 0x80 */
    bus.write16(0x2870, 0x0017);
    bus.write32(0x2872, gdtPhys);

    /* Enter PM, load 4GB ES, return to real mode, reload ES=0, verify unreal-mode 4GB limit */
    var prog = Assembler.assemble([
      'bits 16',
      'org 0x0000',
      'cli',
      'lgdt [cs:0x80]',
      'mov eax, cr0',
      'or al, 1',
      'mov cr0, eax',
      'jmp 0x0008:pm_entry',
      'pm_entry:',
      'mov ax, 0x0010',
      'mov es, ax',
      'mov eax, cr0',
      'and al, 0xFE',
      'mov cr0, eax',
      'jmp 0x027F:rm_back',
      'rm_back:',
      'xor ax, ax',
      'mov es, ax',
      'mov ebx, 0x00100000',
      'mov dword [es:ebx], 0x12345678',
      'hlt'
    ].join('\n'), { bits: 16, origin: 0 });
    assert(prog.ok, 'HIMEM unreal-mode test assembles: ' + (prog.errors && prog.errors.join('; ')));
    bus.setBytes(0x27F0, prog.bytes);
    cpu.setReg('eip', 0);

    for (var i = 0; i < 64 && !cpu.halted; i++) cpu.step();
    eq(cpu.tripleFault, false, 'no triple fault entering PM from CS=0x027F');
    eq(cpu.halted, true, 'completed PM -> unreal mode round-trip');
    eq(cpu.segs[0].limit >>> 0, 0xFFFFFFFF, 'ES retains 4GB unreal-mode limit after real-mode reload');
    eq(bus.read32(0x100000) >>> 0, 0x12345678, 'wrote above 1MB in unreal mode');
  });
});

/* ------------------------------------------- Real FreeDOS Boot End-to-End -- */

suite('os: real FreeDOS 720KB floppy boot and interactive commands', function () {
  test('boots freedos722.img to A:\\> and runs VER, DIR, and HELLO', function () {
    assert(fs.existsSync(FREEDOS_PATH), 'freedos722.img exists at ' + FREEDOS_PATH);
    var img = new Uint8Array(fs.readFileSync(FREEDOS_PATH));
    eq(img.length, 737280, '720KB floppy image size');

    var m = new Machine({ ramMB: 8 });
    m.bootFloppy(img);

    /* Boot to interactive A:\> prompt (typically ~6M cycles) */
    var reachedPrompt = false;
    for (var k = 0; k < 20; k++) {
      m.run(1000000);
      if (screenText(m).indexOf('A:\\>') >= 0) {
        reachedPrompt = true;
        break;
      }
    }
    var bootScreen = screenText(m);
    assert(reachedPrompt, 'FreeDOS reached A:\\> prompt; screen:\n' + bootScreen);
    assert(/FreeDOS kernel/.test(bootScreen), 'FreeDOS kernel banner shown');
    assert(/HIMEM/.test(bootScreen) && /XMS 2\.00/.test(bootScreen), 'HIMEM XMS 2.00 initialized');
    assert(/FreeCom version/.test(bootScreen), 'FreeCom command interpreter loaded');
    eq(m.isDeadHalted(), false, 'machine is live at interactive prompt');

    /* Run VER */
    typeCommand(m, 'ver\r');
    m.run(1500000);
    var verScreen = screenText(m);
    assert(/FreeCom version 0\.82/i.test(verScreen), 'VER printed FreeCom version:\n' + verScreen);

    /* Run DIR */
    typeCommand(m, 'dir\r');
    m.run(4000000);
    var dirScreen = screenText(m);
    assert(/COMMAND\s+COM/.test(dirScreen), 'DIR lists COMMAND.COM');
    assert(/HELLO\s+COM/.test(dirScreen), 'DIR lists HELLO.COM');
    assert(/bytes free/i.test(dirScreen), 'DIR printed summary footer');

    /* Run HELLO.COM */
    typeCommand(m, 'hello\r');
    m.run(1500000);
    var helloScreen = screenText(m);
    assert(/Hello, World!/i.test(helloScreen), 'HELLO.COM executed and printed greeting:\n' + helloScreen);
    assert(/A:\\>\s*$/.test(helloScreen.trimEnd()), 'returned to A:\\> prompt');
  });
});

process.exit(harness.run());
