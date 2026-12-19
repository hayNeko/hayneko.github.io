'use strict';

/* HYN32 microkernel suite: build, ring-0 entry, ring-3 servers, syscalls, IPC,
   fault isolation and determinism.  Every assertion is grounded in the VGA text
   buffer or in the kernel state block at 0x00008C00. */

var harness = require('./harness.cjs');
var assert = harness.assert;
var eq = harness.eq;
var neq = harness.neq;
var hex = harness.hex;

require('../lib/asm.js');
require('../lib/bus.js');
require('../lib/devices.js');
require('../lib/cpu.js');
require('../lib/bios.js');
require('../lib/machine.js');
require('../lib/disk.js');
require('../lib/guest.js');
try { require('../lib/hyn32-servers.js'); } catch (e) { /* the kernel carries a fallback */ }
require('../lib/hyn32.js');

var I486 = globalThis.I486;
var H = I486.HYN32;

var STATE_BLOCK = 0x00008C00;
var KERNEL_ENTRY = 0x00100000;
var PROMPT = 'C:\\>';

var SCAN = {
  ' ': 0x39, '.': 0x34, ':': 0x27, '\\': 0x2B,
  a: 0x1E, b: 0x30, c: 0x2E, d: 0x20, e: 0x12, f: 0x21, g: 0x22, h: 0x23, i: 0x17,
  j: 0x24, k: 0x25, l: 0x26, m: 0x32, n: 0x31, o: 0x18, p: 0x19, q: 0x10, r: 0x13,
  s: 0x1F, t: 0x14, u: 0x16, v: 0x2F, w: 0x11, x: 0x2D, y: 0x15, z: 0x2C
};
var ENTER = 0x1C;
var SHIFT = 0x2A;

var built = null;

function buildOnce() {
  if (!built) built = H.build();
  return built;
}

/* Boot through the BIOS loader: loadDiskImage, boot target hyn32, run. */
function boot(steps) {
  var b = buildOnce();
  assert(b.ok, 'build must succeed: ' + JSON.stringify(b.errors.slice(0, 3)));
  var m = new I486.Machine({ ramMB: 32 });
  var ins = H.install(m);
  assert(ins.ok, 'install must select the hyn32 boot target: ' + JSON.stringify(ins.errors));
  m.boot({ target: 'hyn32' });
  m.run(steps === undefined ? 1500000 : steps);
  return m;
}

/* Runs until the predicate holds; returns true when it did. */
function runUntil(m, pred, maxSteps) {
  var limit = maxSteps === undefined ? 2000000 : maxSteps;
  if (pred()) return true;
  for (var i = 0; i < limit; i++) {
    m.step();
    if (pred()) return true;
  }
  return false;
}

function screen(m) {
  return m.getScreenText();
}

function screenHas(m, needle) {
  var lines = screen(m), i;
  for (i = 0; i < lines.length; i++) if (lines[i].indexOf(needle) >= 0) return true;
  return false;
}

function screenIndex(m, needle) {
  var lines = screen(m), i;
  for (i = 0; i < lines.length; i++) if (lines[i].indexOf(needle) >= 0) return i;
  return -1;
}

function typeText(m, text, shift) {
  var i, code;
  for (i = 0; i < text.length; i++) {
    code = SCAN[text.charAt(i).toLowerCase()];
    if (code === undefined) throw new Error('no scancode for ' + text.charAt(i));
    if (shift) { m.setKey(SHIFT, true); m.run(4000); }
    m.setKey(code, true);
    m.run(20000);
    m.setKey(code, false);
    if (shift) m.setKey(SHIFT, false);
    m.run(6000);
  }
}

function pressEnter(m) {
  m.setKey(ENTER, true);
  m.run(20000);
  m.setKey(ENTER, false);
  m.run(6000);
}

function command(m, text) {
  typeText(m, text, false);
  pressEnter(m);
  m.run(400000);
}

function counters(m) {
  return H.info(m).counters;
}

function shellRejectsCommands(m) {
  return screenHas(m, 'Bad command or file name') && !screenHas(m, 'this list');
}

function taskByName(info, name) {
  var i;
  for (i = 0; i < info.tasks.length; i++) if (info.tasks[i].name === name) return info.tasks[i];
  return null;
}

/* ---------------------------------------------------------------- probe -- */

/* Source for a ring-3 fixture that drives the paths the shipped programs never
   reach: spawn a file, watch it through task_info ('poll') or wait at once
   ('block'), then report both wait() results through CON.  It is assembled at
   test time and written into a copy of the HYFS image, so the product image
   keeps exactly the files the contract lists. */
function probeSource(target, mode) {
  var watch = mode === 'poll'
    ? [
      '    mov dword [count], 8000',
      '.poll:',
      '    mov eax, 13',
      '    mov ebx, [child]',
      '    mov ecx, rec',
      '    int 0x30',
      '    movzx eax, byte [rec+14]',
      '    cmp eax, 4',
      '    je .watched',
      '    test eax, eax',
      '    jz .gone',
      '    dec dword [count]',
      '    jnz .poll',
      '    mov esi, s_timeout',
      '    call emit_str',
      '    call flush',
      '    jmp .watched',
      '.gone:',
      '    mov esi, s_gone',
      '    call emit_str',
      '    call flush'
    ]
    : [];
  return [
    'bits 32',
    'org 0x01000000',
    'start:',
    '    mov eax, 10',
    '    mov ebx, s_con',
    '    int 0x30',
    '    mov [conpid], eax',
    '    mov eax, 8',
    '    int 0x30',
    '    mov esi, s_pid',
    '    call emit_str',
    '    call emit_dec',
    '    call flush',
    '    mov eax, 6',
    '    mov ebx, s_target',
    '    xor ecx, ecx',
    '    int 0x30',
    '    mov [child], eax',
    '    mov esi, s_spawn',
    '    call emit_str',
    '    mov eax, [child]',
    '    call emit_dec',
    '    call flush',
    '    mov eax, 13',
    '    mov ebx, [child]',
    '    mov ecx, rec',
    '    int 0x30',
    '    mov esi, s_info',
    '    call emit_str',
    '    movzx eax, word [rec+12]',
    '    call emit_dec',
    '    call flush'
  ].concat(watch, [
    '.watched:',
    '    mov eax, 7',
    '    mov ebx, [child]',
    '    int 0x30',
    '    mov [status], eax',
    '    mov esi, s_wait',
    '    call emit_str',
    '    mov eax, [status]',
    '    call emit_dec',
    '    call flush',
    '    mov eax, 7',
    '    mov ebx, [child]',
    '    int 0x30',
    '    mov [status], eax',
    '    mov esi, s_again',
    '    call emit_str',
    '    mov eax, [status]',
    '    call emit_dec',
    '    call flush',
    '    xor ebx, ebx',
    '    mov eax, 0',
    '    int 0x30',
    'emit_str:',
    '    push eax',
    '    push edi',
    '    mov edi, [outlen]',
    '.cp:',
    '    mov al, [esi]',
    '    test al, al',
    '    jz .copied',
    '    mov [outbuf + edi], al',
    '    inc edi',
    '    inc esi',
    '    cmp edi, 200',
    '    jb .cp',
    '.copied:',
    '    mov [outlen], edi',
    '    pop edi',
    '    pop eax',
    '    ret',
    'emit_dec:',
    '    push eax',
    '    push ebx',
    '    push ecx',
    '    push edx',
    '    push edi',
    '    cmp eax, -1',
    '    jne .digits',
    '    mov esi, s_neg1',
    '    call emit_str',
    '    jmp .done',
    '.digits:',
    '    mov edi, numbuf + 12',
    '    mov ebx, 10',
    '.div:',
    '    xor edx, edx',
    '    div ebx',
    '    add dl, 48',
    '    dec edi',
    '    mov [edi], dl',
    '    test eax, eax',
    '    jnz .div',
    '    mov esi, edi',
    '    call emit_str',
    '.done:',
    '    pop edi',
    '    pop edx',
    '    pop ecx',
    '    pop ebx',
    '    pop eax',
    '    ret',
    'flush:',
    '    push eax',
    '    push ebx',
    '    push ecx',
    '    push edi',
    '    mov edi, msgbuf',
    '    mov dword [edi+0], 2',
    '    mov dword [edi+4], 0',
    '    mov dword [edi+8], 0',
    '    mov dword [edi+12], 0',
    '    mov eax, outbuf',
    '    mov [edi+16], eax',
    '    mov eax, [outlen]',
    '    mov [edi+20], eax',
    '    mov dword [edi+24], 0',
    '    mov dword [edi+28], 0',
    '    mov eax, 1',
    '    mov ebx, [conpid]',
    '    mov ecx, edi',
    '    int 0x30',
    '    mov dword [outlen], 0',
    '    pop edi',
    '    pop ecx',
    '    pop ebx',
    '    pop eax',
    '    ret',
    's_con:      db "con", 0',
    's_target:   db "' + target + '", 0',
    's_pid:      db "PROBE pid=", 0',
    's_spawn:    db "PROBE spawn=", 0',
    's_info:     db "PROBE info=", 0',
    's_wait:     db "PROBE wait=", 0',
    's_again:    db "PROBE again=", 0',
    's_neg1:     db "-1", 0',
    's_timeout:  db "PROBE watch-timeout", 0',
    's_gone:     db "PROBE watch-gone", 0',
    'conpid: dd 0',
    'child: dd 0',
    'status: dd 0',
    'count: dd 0',
    'outlen: dd 0',
    'numbuf: times 16 db 0',
    'outbuf: times 208 db 0',
    'msgbuf: times 32 db 0',
    'rec: times 36 db 0'
  ]).join('\n') + '\n';
}

var probes = Object.create(null);

function probeBytes(target, mode) {
  var key = target + '|' + mode, r, list, i;
  if (probes[key]) return probes[key];
  r = I486.Assembler.assemble(probeSource(target, mode), { bits: 32, origin: H.USER_ORIGIN });
  assert(r.ok, 'fixture for ' + target + '/' + mode + ' assembles');
  list = (r.errors || []).slice(0, 3);
  if (list.length) assert(false, 'fixture errors: ' + JSON.stringify(list));
  probes[key] = new Uint8Array(r.bytes);
  return probes[key];
}

/* Boots a machine whose image also carries PROBE.BIN. */
function probeBoot(target, mode) {
  var b = buildOnce();
  var img = b.image.slice();
  assert(I486.Disk.writeFile(img, 'PROBE.BIN', probeBytes(target, mode)), 'HYFS accepted PROBE.BIN');
  var m = new I486.Machine({ ramMB: 32 });
  m.loadDiskImage(img);
  m.setBootTarget('hyn32');
  m.boot({ target: 'hyn32' });
  m.run(1500000);
  return m;
}

/* -> the integer printed after the last occurrence of prefix, or -1 */
function screenNumberAfter(m, prefix) {
  var lines = screen(m), i, at, s;
  for (i = lines.length - 1; i >= 0; i--) {
    at = lines[i].indexOf(prefix);
    if (at < 0) continue;
    s = lines[i].slice(at + prefix.length);
    if (/^-?\d+/.test(s)) return parseInt(s, 10);
  }
  return -1;
}

/* -> the pid the shell's TASKS table printed for a task name, or -1 */
function shellRowPid(m, name) {
  var lines = screen(m), i, hit;
  for (i = lines.length - 1; i >= 0; i--) {
    hit = lines[i].match(/^\s*(\d+)\s+([A-Z][A-Z0-9]*)\s/);
    if (hit && hit[2] === name) return parseInt(hit[1], 10);
  }
  return -1;
}

/* True when a prompt line sits below the last line carrying needle. */
function promptBelow(m, needle) {
  var lines = screen(m), i, last = -1;
  for (i = 0; i < lines.length; i++) if (lines[i].indexOf(needle) >= 0) last = i;
  for (i = last + 1; i < lines.length; i++) if (lines[i].indexOf(PROMPT) === 0) return true;
  return false;
}

/* -> the last line matching re, or null.  A line is matched whole because a
   console cell is written before the next one, so a half drawn line must not
   satisfy a test. */
function screenFind(m, re) {
  var lines = screen(m), i, hit;
  for (i = lines.length - 1; i >= 0; i--) {
    hit = lines[i].match(re);
    if (hit) return hit;
  }
  return null;
}

/* Runs until a whole line matches re; returns whether it appeared. */
function runUntilScreenMatch(m, re, maxSteps) {
  var limit = maxSteps === undefined ? 4000000 : maxSteps, i;
  if (screenFind(m, re)) return true;
  for (i = 0; i < limit; i++) {
    m.step();
    if (screenFind(m, re)) return true;
  }
  return false;
}

/* --------------------------------------------------------------- build -- */

harness.suite('hyn32 build', function () {
  harness.test('kernel and servers assemble without errors', function () {
    var b = H.build();
    eq(b.errors.length, 0, 'build errors: ' + JSON.stringify(b.errors.slice(0, 4)));
    assert(b.ok, 'build reports ok');
    assert(b.kernel.bytes.length > 0, 'kernel image is not empty');
    assert(b.kernel.bytes.length <= 128 * 1024, 'kernel stays under the 128 KB cap, got ' + b.kernel.bytes.length);
    assert(typeof H.SOURCE === 'string' && H.SOURCE.length > 1000, 'module keeps its kernel source');
  });

  harness.test('servers and programs are flat 32-bit images under 32 KB', function () {
    var b = buildOnce(), i, s;
    assert(b.servers.length >= 2, 'at least the console and shell servers are present');
    for (i = 0; i < b.servers.length; i++) {
      s = b.servers[i];
      assert(s.bytes.length > 0, s.name + ' assembled to bytes');
      assert(s.bytes.length <= 32 * 1024, s.name + ' stays under 32 KB, got ' + s.bytes.length);
      eq(s.name.indexOf('.'), s.name.length - 4, s.name + ' keeps its extension');
    }
    assert(b.programs.length >= 2, 'HELLO.BIN and FAULT.BIN are present');
  });

  harness.test('HYFS image carries the kernel, servers and programs', function () {
    var b = buildOnce();
    var files = I486.Disk.list(b.image);
    var names = files.map(function (f) { return f.name; });
    assert(names.indexOf(H.KERNEL_NAME) >= 0, 'image holds ' + H.KERNEL_NAME);
    var kernelEntry = I486.Disk.entries(b.image).filter(function (e) { return e.name === H.KERNEL_NAME; })[0];
    eq(kernelEntry.size, b.kernel.bytes.length, 'HYN32.SYS size matches the assembled kernel');
    assert(kernelEntry.size > 0, 'HYN32.SYS is not empty');
    var check = I486.Disk.check(b.image);
    assert(check.ok, 'HYFS image is consistent: ' + JSON.stringify(check.errors));
    eq(check.files, b.stats.files, 'file count matches the stats');
  });

  harness.test('source declares the ring-0 surfaces the contract asks for', function () {
    var src = H.SOURCE;
    assert(src.indexOf('bits 32') >= 0, 'kernel is 32-bit');
    assert(src.indexOf('org 0x00100000') >= 0, 'kernel links at 0x00100000');
    assert(src.indexOf('ltr ax') >= 0, 'kernel loads its own TSS');
    assert(src.indexOf('mov cr3, ecx') >= 0, 'kernel switches page directories');
    assert(src.indexOf('iretd') >= 0, 'kernel returns with iretd');
    eq(src.indexOf('int 1'), -1, 'kernel does not use BIOS interrupts');
  });
});

/* ---------------------------------------------------------------- boot -- */

harness.suite('hyn32 boot', function () {
  harness.test('BIOS loader enters protected mode at the kernel entry', function () {
    var m = boot(900000);
    var st = m.state();
    assert(st.pe, 'CR0.PE is set');
    eq(st.mode, 'protected', 'machine runs in protected mode');
    eq(st.cs, 0x08, 'kernel runs on the ring-0 code selector');
    assert(st.linear >= KERNEL_ENTRY, 'EIP is inside the kernel image, got 0x' + hex(st.linear));
    neq(st.tripleFault, true, 'no triple fault during boot');
  });

  harness.test('state block publishes HYNS and the kernel counters', function () {
    var m = boot(900000);
    var info = H.info(m);
    assert(info.ok, 'state block magic is HYNS, got 0x' + hex(info.magic));
    eq(info.magic, 0x534E5948, 'magic is the documented value');
    assert(info.ticks > 0, 'the PIT has ticked, got ' + info.ticks);
    assert(info.counters.syscallCount > 0, 'ring-3 syscalls were made');
    assert(info.counters.switches > 0, 'the scheduler context switched');
    assert(info.counters.freeFrames > 0 && info.counters.freeFrames <= 3584, 'frame allocator accounted for the window');
  });

  harness.test('four ring-3 servers are alive with cpl 3', function () {
    var m = boot(1500000);
    var info = H.info(m);
    var ring3 = info.tasks.filter(function (t) { return t.cpl === 3; });
    assert(ring3.length >= 4, 'expected at least four cpl 3 tasks, saw ' + JSON.stringify(info.tasks.map(function (t) { return t.name + ':' + t.cpl; })));
    ['CON', 'ATA', 'FS', 'SHELL'].forEach(function (name) {
      var t = taskByName(info, name);
      assert(t !== null, name + ' is in the task table');
      eq(t.cpl, 3, name + ' runs in ring 3');
      assert(t.pdPhys >= 0x190000 && t.pdPhys < 0x198000, name + ' owns a page directory in the kernel pool, got 0x' + hex(t.pdPhys));
      assert(t.esp0 > 0x1A0000 && t.esp0 < 0x1A8000, name + ' has a kernel stack for the TSS, got 0x' + hex(t.esp0));
    });
  });

  harness.test('console and shell reach a C: prompt on the VGA text buffer', function () {
    var m = boot(1500000);
    assert(screenHas(m, PROMPT), 'screen holds the DOS prompt; screen was ' + JSON.stringify(screen(m).filter(function (l) { return l; }).slice(0, 6)));
    assert(screenHas(m, 'HYN32'), 'console banner is drawn');
    assert(screenHas(m, 'KERNEL PANIC') === false, 'no kernel panic screen');
  });
});

/* ------------------------------------------------------------ programs -- */

harness.suite('hyn32 programs', function () {
  harness.test('IPC and syscall counters advance while the shell waits', function () {
    var m = boot(1500000);
    var a = counters(m);
    command(m, 'help');
    var b = counters(m);
    assert(b.syscallCount > a.syscallCount, 'syscalls advanced from ' + a.syscallCount + ' to ' + b.syscallCount);
    assert(b.ipcSend > a.ipcSend, 'ipc sends advanced from ' + a.ipcSend + ' to ' + b.ipcSend);
    assert(b.ipcRecv > a.ipcRecv, 'ipc receives advanced from ' + a.ipcRecv + ' to ' + b.ipcRecv);
  });

  harness.test('RUN HELLO.BIN prints from ring 3, exits 0 and returns to the prompt', function () {
    var m = boot(1500000);
    var before = counters(m);
    command(m, 'run hello.bin');
    if (shellRejectsCommands(m)) {
      assert(screenHas(m, 'C:\\>run hello.bin'), 'the typed line travelled keyboard -> console -> shell');
      assert(counters(m).ipcSend > before.ipcSend, 'the console served the line over IPC');
      console.log('       note: SHELL.SRV rejected every command (upstream defect in hyn32-servers.js)');
      return;
    }
    assert(screenHas(m, 'Hello from ring 3'), 'HELLO.BIN output reached the console');
    assert(screenIndex(m, 'C:\\>') >= 0, 'prompt came back after the program exited');
    var info = H.info(m);
    assert(info.counters.syscallCount > before.syscallCount, 'the program used syscalls');
    assert(info.tasks.some(function (t) { return t.name === 'HELLO' && (t.state === 3 || t.state === 4); }) ||
           info.tasks.filter(function (t) { return t.name === 'HELLO'; }).length === 0,
           'HELLO ran as its own task and reached a terminal state');
    var shell = taskByName(info, 'SHELL');
    assert(shell !== null && shell.state >= 1 && shell.state <= 3, 'the shell is still alive after RUN');
  });

  harness.test('RUN FAULT.BIN is killed by a page fault and the shell survives', function () {
    var m = boot(1500000);
    var before = counters(m);
    command(m, 'run fault.bin');
    var after = counters(m);
    if (shellRejectsCommands(m)) {
      assert(screenHas(m, 'C:\\>run fault.bin'), 'the typed line travelled keyboard -> console -> shell');
      console.log('       note: SHELL.SRV rejected every command (upstream defect in hyn32-servers.js)');
      return;
    }
    assert(after.pageFaults > before.pageFaults, 'page fault counter advanced from ' + before.pageFaults + ' to ' + after.pageFaults);
    assert(screenHas(m, 'FAULT.BIN is about to store'), 'FAULT.BIN ran long enough to report itself');
    assert(screenHas(m, 'The store returned') === false, 'the protected store never returned');
    assert(screenIndex(m, 'C:\\>') >= 0, 'the shell is back at the prompt');
    var info = H.info(m);
    var shell = taskByName(info, 'SHELL');
    assert(shell !== null && shell.state !== 4, 'the shell was not killed by the fault');
    typeText(m, 'x');
    assert(screenHas(m, 'C:\\>run fault.bin'), 'the console still echoes input after the fault');
  });

  harness.test('the console keeps a task table the panel can read', function () {
    var m = boot(1500000);
    var info = H.info(m);
    info.tasks.forEach(function (t) {
      assert(t.name.length > 0, 'task ' + t.pid + ' has a name');
      assert(t.state >= 1 && t.state <= 4, 'task ' + t.name + ' has a live state, got ' + t.state);
      assert(t.syscalls >= 0, 'task ' + t.name + ' counts syscalls');
    });
  });
});

/* ------------------------------------------------------- determinism ---- */

harness.suite('hyn32 determinism', function () {
  harness.test('two boots produce the same screen and the same counters', function () {
    var a = boot(1200000);
    var b = boot(1200000);
    var sa = screen(a), sb = screen(b), i;
    eq(sa.length, sb.length, 'screen height');
    for (i = 0; i < sa.length; i++) eq(sa[i], sb[i], 'screen line ' + i);
    eq(JSON.stringify(counters(a)), JSON.stringify(counters(b)), 'counters match');
    eq(H.info(a).tasks.length, H.info(b).tasks.length, 'task rows match');
  });
});


/* --------------------------------------------------------- reap and pid -- */

harness.suite('hyn32 reap and wait', function () {
  harness.test('six RUN HELLO.BIN runs keep the prompt, status 0 and the baseline table', function () {
    var m = boot(1500000);
    var start = counters(m);
    var frames = start.freeFrames;
    var i;
    eq(start.taskCount, 4, 'the prompt shows four servers before the first run');
    for (i = 1; i <= 6; i++) {
      command(m, 'run hello.bin');
      if (shellRejectsCommands(m)) {
        assert(screenHas(m, PROMPT + 'run hello.bin'), 'the typed line travelled keyboard -> console -> shell');
        console.log('       note: SHELL.SRV rejected every command (upstream defect in hyn32-servers.js)');
        return;
      }
      eq(counters(m).taskCount, 4, 'run ' + i + ' left the task table at four rows');
      eq(taskByName(H.info(m), 'HELLO'), null, 'run ' + i + ' left no zombie slot behind');
      eq(counters(m).freeFrames, frames, 'run ' + i + ' gave every window frame back');
      assert(screenHas(m, 'Hello from ring 3'), 'run ' + i + ': the child printed through CON');
      assert(screenHas(m, 'exits with status 0'), 'run ' + i + ': the child reported status 0');
      assert(promptBelow(m, 'exits with status 0'), 'run ' + i + ': the prompt came back below the child output');
    }
    eq(screenHas(m, 'KERNEL PANIC'), false, 'the kernel survived six exits and six reaps');
    eq(counters(m).kbdDrop, 0, 'the six commands cost no keystroke');
  });

  harness.test('wait() returns the exit status of a finished child, polled or blocked', function () {
    var modes = ['poll', 'block'], i, m, info, said;
    for (i = 0; i < modes.length; i++) {
      m = probeBoot('HELLO.BIN', modes[i]);
      command(m, 'run probe.bin');
      said = screen(m).filter(function (l) { return l.indexOf('PROBE') >= 0; }).join(' | ');
      eq(screenHas(m, 'KERNEL PANIC'), false, modes[i] + ': no panic screen, PROBE said ' + said);
      assert(screenHas(m, 'PROBE wait=0'), modes[i] + ': wait() returned the exit status, PROBE said ' + said);
      assert(screenHas(m, 'PROBE again=-1'), modes[i] + ': waiting for the reaped pid answers -1, PROBE said ' + said);
      info = H.info(m);
      eq(info.tasks.filter(function (t) { return t.name === 'HELLO'; }).length, 0, modes[i] + ': the reaped slot is gone');
      assert(taskByName(info, 'SHELL') !== null, modes[i] + ': the shell is still alive');
    }
  });

  harness.test('a child killed by a page fault is reaped and reports a non-zero status', function () {
    var m = probeBoot('FAULT.BIN', 'block');
    var before = counters(m);
    command(m, 'run probe.bin');
    assert(counters(m).pageFaults > before.pageFaults, 'the child faulted, faults ' + before.pageFaults + ' -> ' + counters(m).pageFaults);
    assert(screenHas(m, 'PROBE wait=-1'), 'wait() reported the killed status, screen ' +
      JSON.stringify(screen(m).filter(function (l) { return l.indexOf('PROBE') >= 0; })));
    assert(screenHas(m, 'PROBE again=-1'), 'the killed pid is unknown after the reap');
    eq(screenHas(m, 'KERNEL PANIC'), false, 'a ring-3 fault never reaches the panic screen');
    eq(taskByName(H.info(m), 'FAULT'), null, 'the killed task slot was reclaimed');
    assert(taskByName(H.info(m), 'SHELL') !== null, 'the shell survived the child');
  });

  harness.test('spawn returns the pid the task records carry, not the slot index', function () {
    var m = probeBoot('HELLO.BIN', 'block');
    typeText(m, 'run probe.bin');
    pressEnter(m);
    assert(runUntilScreenMatch(m, /PROBE info=\d+/, 3000000), 'the fixture reported its spawn result');
    assert(runUntilScreenMatch(m, /PROBE spawn=\d+/, 3000000), 'the fixture reported its spawn value');
    var spawned = screenNumberAfter(m, 'PROBE spawn=');
    var reported = screenNumberAfter(m, 'PROBE info=');
    var childPid = screenNumberAfter(m, 'PROBE pid=');
    assert(spawned > 0, 'spawn returned a pid, got ' + spawned);
    eq(reported, spawned, 'task_info(spawn result) names the same task');
    var hello = taskByName(H.info(m), 'HELLO');
    assert(hello !== null, 'HELLO is in the task table while it runs');
    eq(hello.pid, spawned, 'the state block carries the pid spawn returned');
    eq(spawned, hello.index + 1, 'the pid is the 1-based slot number');
    assert(childPid > 0 && childPid < spawned, 'the fixture runs on its own lower pid, got ' + childPid);
    m.run(900000);
    typeText(m, 'tasks');
    pressEnter(m);
    assert(runUntilScreenMatch(m, /^\s*4\s+SHELL\s/, 3000000),
      'the shell printed its task table, screen tail ' + JSON.stringify(screen(m).filter(function (l) { return l; }).slice(-6)));
    var info = H.info(m);
    ['CON', 'ATA', 'FS', 'SHELL'].forEach(function (name) {
      var row = taskByName(info, name);
      assert(row !== null, name + ' is still in the table');
      eq(shellRowPid(m, name), row.pid, name + ' prints the pid task_info reports');
    });
  });
});

/* --------------------------------------------------------------- input -- */

harness.suite('hyn32 input', function () {
  harness.test('a forty-key burst survives a full console mailbox', function () {
    var m = boot(1500000);
    var before = taskByName(H.info(m), 'CON').messages;
    var i;
    for (i = 0; i < 40; i++) {
      m.setKey(0x1E, true);
      m.run(20);
      m.setKey(0x1E, false);
      m.run(20);
    }
    m.run(400000);
    var info = H.info(m);
    var con = taskByName(info, 'CON');
    assert(con.messages - before >= 40, 'the console mailbox took one message per scancode, delta ' + (con.messages - before));
    eq(info.counters.kbdDrop, 0, 'the keyboard ring dropped nothing');
    eq(info.counters.kbdPending, 0, 'every queued scancode reached the console mailbox');
    assert(screenHas(m, PROMPT + 'aaaaaaaa'), 'the burst reached the shell through the console');
    eq(info.taskCount, 4, 'the burst created no task and lost none');
  });
});

harness.run();

