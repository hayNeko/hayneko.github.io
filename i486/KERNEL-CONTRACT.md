# HYN32 build contract — 32-bit microkernel addendum

Binding for the "HYN32" work stream. **CONTRACT.md still applies in full** (module
format, ES2018, strict mode, determinism, no external assets / ROMs / disk images, no
build step, no network at runtime, everything assembled by I486.Assembler at load or
test time). Where this file names anything, this file wins for that surface.

The product decision set (confirmed by the project owner): the new 32-bit system boots
**alongside** the existing 16-bit HY486 guest behind a BIOS boot menu; the existing BIOS
is extended (not rewritten); the kernel is a **real microkernel** with ring-3 servers;
the page is delivered twice (a new full-screen DOS-style page plus a panel on the
existing i486 page); every kernel/server/program image lives in **HYFS files**; the IDE
can assemble a 32-bit program, write it to the disk, and run it as a ring-3 task;
acceptance is node suites + the existing 1123 tests + browser smoke + screenshots; the
console is **CP437 English** with double-line frames and a block cursor.

---

## 1. Who owns what (never edit a file you do not own)

| owner | files |
|---|---|
| dispatcher | i486/CONTRACT.md, i486/KERNEL-CONTRACT.md, i486/README.md, i486/test/run-all.cjs, i486/package.json, views/labs.html |
| K1 bios | i486/lib/bios.js, i486/lib/machine.js, i486/test/machine.test.cjs, i486/test/bios32.test.cjs (new) |
| K2 kernel | i486/lib/hyn32.js (new), i486/test/hyn32.test.cjs (new) |
| K3 servers | i486/lib/hyn32-servers.js (new), i486/test/hyn32-servers.test.cjs (new) |
| K4 dos page | i486/dos.html (new), i486/dos.css (new), i486/lib/dos-ui.js (new), i486/test/dos.test.cjs (new) |
| K5 i486 panel | i486/index.html, i486/i486.css, i486/lib/ui.js, i486/test/ui.smoke.cjs |

Sections 3-9 are frozen interfaces. Implement to them exactly. If a frozen interface
cannot work, stop and report it to the dispatcher with the evidence; do not "fix" it by
changing the interface on your side only.

---

## 2. Boot paths

    POWER/RESET
      -> POST (BIOS): banner, memory count, device table, "Press DEL for SETUP, F8 for MENU"
      -> boot menu (3 s countdown, arrow keys, Enter; ESC = configured default)
           [1] HY486 16-bit shell        -> INT 19h -> boot sector -> HY486.SYS   (unchanged)
           [2] HYN32 32-bit microkernel  -> BIOS HYFS loader -> 0x00100000        (new)
      -> DEL: CMOS SETUP screen (4 items, arrow keys, plus/minus, F10 save, ESC exit)

The existing HY486 path must behave exactly as it does today when the menu chooses it or
when the machine boots without a menu (INT 19h, boot sector, 0x7C00, 55 AA check).

### 2.1 CMOS bytes (owned by K1, read by K1 only)

    0x40  boot target      0 = auto (menu), 1 = HY486, 2 = HYN32      default 0
    0x41  menu timeout     0..9 seconds                              default 3
    0x42  fast boot        1 = skip the menu and boot byte 0x40       default 0
    0x43  cpu speed class  0..3 (informational)                      default 1
    0x44  ide detect       1 = run IDENTIFY at POST                  default 1

machine.boot(opts) keeps its current meaning (warm reboot through POST) and gains
opts.target: 'auto' | 'hy486' | 'hyn32'. It writes CMOS 0x40 (and 0x42 = 1 when a target
is named) before rebooting. machine.setBootTarget(t) writes the byte without rebooting
and returns the machine.

### 2.2 BIOS 32-bit loader and the INT 15h trampoline

    INT 15h, AH=C0h   load a HYFS file and enter protected mode
      in : DS:SI -> 12-byte file name, space/NUL padded ("HYN32.SYS")
           EBX    -> destination linear address (>= 0x00100000)
           EBP    -> initial ESP (0 = default 0x0009F000)
      out: does not return on success; on failure AL = 1 (no HYFS), 2 (no such file),
           3 (transfer error), CF = 1, and the machine is still in real mode.

The loader reads the HYFS superblock (LBA 1) and directory (LBA 2..9) with the existing
INT 13h extended-read path, stages the file at 0x00010000 (kernel images are capped at
192 KB), then: builds the bootinfo block (below), loads a flat GDT at 0x00009800 (same
table machine._writeFlatGdt uses: null, 0x08 = 32-bit code, 0x10 = 32-bit data, both flat
4 GB), CLI, A20 on, CR0.PE = 1, far-jumps to selector 0x08 with a 32-bit offset, copies
the staged image to EBX with rep movsd, sets EFLAGS 0x00000002, and jumps to the
destination. The 16-bit to 32-bit far jump may need a hand-written encoding
(db 0x66, 0xEA, dd target, dw 0x08) if the assembler rejects jmp dword 0x08:target;
byte-exact is what matters.

### 2.3 Bootinfo block (BIOS writes at 0x00008F00, kernel reads)

    0x00 u32 magic 'HYN1'      0x04 u32 version (1)     0x08 u32 entryLinear
    0x0C u32 stackTop          0x10 u32 bootDrive       0x14 u32 conventionalKB
    0x18 u32 e820Count         0x1C u32 e820Addr        0x20 u32 bootTarget
    0x24 u32 videoMode         0x28 u32 biosVersion     0x2C u32 imageBytes

E820 entries stay where the BIOS already puts them (0x00009000, 20 bytes each:
u64 base, u64 length, u32 type). Interrupts are disabled on entry.

### 2.4 Kernel entry state (contract between K1 and K2)

    CS = flat 32-bit ring-0 code (selector 0x08), DS/ES/FS/GS/SS = flat 32-bit data (0x10)
    EIP = image base (0x00100000), ESP = bootinfo.stackTop (0x0009F000)
    EAX = 0, EBX = 0x00008F00 (bootinfo), ECX = boot drive (0x80), EDX/ESI/EDI/EBP = 0
    EFLAGS = 0x00000002 (IF=0), CR0 = 0x00000011 (PE=1, PG=0), IDT limit 0
    GDT = the flat 24-byte table at 0x00009800

The kernel must establish its own GDT, IDT and TSS before it enables interrupts.

---

## 3. Physical and linear memory map (kernel-owned after entry)

    0x00000000-0x0009FFFF  640 KB conventional RAM (IVT, BDA, BIOS data, EBDA 0x9F00)
    0x00008C00             kernel state block published for the UI (section 7, ends 0x8D48)
    0x00008F00             bootinfo (BIOS -> kernel, read once)
    0x00009000             E820 buffer (20-byte entries)
    0x00009800             BIOS flat GDT (scratch, the kernel may reuse the area)
    0x000A0000-0x000BFFFF  VGA, text buffer at 0x000B8000 (4000 bytes visible)
    0x000F0000-0x000FFFFF  64 KB BIOS ROM
    0x00100000-0x0017FFFF  kernel image, data, bss, heap (512 KB reserved)
    0x00180000-0x001FFFFF  kernel stacks, page tables, TSS (kernel pool)
    0x00200000-0x00FFFFFF  physical page frames handed to user tasks (14 MB allocator)
    0x01000000-0x010FFFFF  user window (linear, per task, U/S = 1, 1 MB pre-mapped)

Paging rules:

* Every page directory maps 0..16 MB identity with U/S = 0 (kernel + VGA + ROM). A ring-3
  task therefore cannot touch kernel memory even though the mapping is shared.
* The user window is 0x01000000-0x010FFFFF (PDE 4, 1 MB) and is pre-mapped whole for
  every task with U/S = 1: 256 frames, so the image, its buffer area from 0x01010000, the
  argument page at 0x010EF000 and the stack page at 0x010F0000 are always resident and no
  demand paging is needed. Six tasks cost 1536 of the 3584 frames. Every user image is
  assembled with org 0x01000000 and mapped into the calling task's own page directory, so
  four servers can all link at the same address and still be isolated.
* The page allocator never returns a frame below 0x00200000 or above 0x00FFFFFF, so the
  kernel can always reach a user frame through the identity map when it copies buffers.
* CON.SRV alone gets a private page table for 0..4 MB whose 0x000B8000 PTE has U/S = 1
  (direct text-mode access is the console server's whole job); every other task keeps the
  shared kernel table for that range.
* ATA.SRV alone runs with IOPL = 3 in its saved EFLAGS (port I/O for 0x1F0-0x1F7 and
  0x3F6; a 486 has no IOMMU, the capability is granted by the kernel at spawn time and is
  documented in the source header. No other task may have IOPL 3.

---

## 4. Kernel ABI (K2 defines, K3/K4/K5 consume)

### 4.1 System call — int 0x30, 32-bit interrupt gate, DPL = 3

    eax = function, arguments in ebx/ecx/edx/esi, result in eax
    0  exit(code = ebx)                         does not return
    1  send(dst = ebx, msg = ecx)               0 ok, 1 bad port, 2 inbox full
    2  recv(port = ebx, msg = ecx)              0 ok, blocks while empty
    3  call(dst = ebx, msg = ecx, reply = edx)  0 ok, blocks for the reply
    4  yield()                                  0
    5  ticks()                                  milliseconds since boot (PIT based)
    6  spawn(name = ebx, arg = ecx)             pid (>0) or 0 on failure
    7  wait(pid = ebx)                          exit status or -1
    8  getpid()                                 own pid
    9  shutdown()                               prints, halts; does not return
    10 port_of(name = ebx)                      pid of a named service, 0 if absent
    11 klog(text = ebx)                         one kernel-log line (development aid)
    12 sleep(ms = ebx)                          0
    13 task_info(pid = ebx, out = ecx)          one 36-byte record (section 7 format)

Names passed to port_of/spawn are NUL-terminated ASCII in the caller's user window and are
validated by the kernel (must lie inside 0x01000000-0x010FFFFF). Services answer to the
lower-cased stem of the file they were spawned from: "con", "ata", "fs", "shell".

### 4.2 Message (32 bytes, in user memory)

    0x00 u32 type        0x04 u32 arg0       0x08 u32 arg1       0x0C u32 arg2
    0x10 u32 dataPtr     0x14 u32 dataLen    0x18 u32 replyPid   0x1C u32 seq

The kernel copies the header **and up to 256 payload bytes** into the receiver's inbox, so
a sender may reuse its buffer immediately. dataLen > 256 is rejected (eax = 2).

### 4.3 Task creation

spawn takes a file name, reads it through the kernel's own bootstrap HYFS/ATA path (the
kernel carries a minimal ring-0 block reader so it can load servers before any server
exists), creates a page directory, maps the image at 0x01000000, places the argument
string at 0x010EF000, sets ESP = 0x010F0000, ESI = argument pointer, and enters ring 3 at
0x01000000. The whole 1 MB window is mapped before the image is copied in (section 3).
File name to service name mapping is by stem, lower-cased, as above.

### 4.4 Scheduling

Round-robin over ready tasks with a 4-tick (40 ms) quantum driven by the PIT (IRQ 0). No
hardware task switch exists on this CPU: the kernel saves and restores with pushad/popad
on the per-task kernel stack and switches CR3 plus TSS esp0/ss0. A blocking recv or call
moves the task to the blocked list; delivery to its inbox makes it ready again.

### 4.5 Faults

#PF, #GP, #UD and #DE raised with CPL = 3 kill the task: the kernel prints
"TASK <pid> <name>: <fault> at <eip> addr <cr2>, killed" through the console (or its own
early console), releases the page directory, and schedules the next task. The same fault
at CPL = 0 is a kernel panic: blue CP437 screen, double-line frame, register dump, HLT.
#DF and triple faults also land on the panic screen.

---

## 5. Ring-3 servers (K3 owns the sources, K2 loads them)

| file | name | job |
|---|---|---|
| CON.SRV | con | owns the VGA text screen: clear, putc, write, attributes, cursor, scroll, status bar, keyboard decoding (raw set-1 scancodes arrive from the kernel as messages) |
| ATA.SRV | ata | LBA28 PIO sector read/write on 0x1F0-0x1F7 and 0x3F6 (IOPL 3), IDENTIFY |
| FS.SRV | fs | HYFS on top of ATA.SRV messages: dir, open/read/write/close, delete |
| SHELL.SRV | shell | the DOS-style command interpreter, C:\> prompt, the command set below |

CON protocol (type field, sent to the "con" pid):

    1 PUTS       dataPtr/dataLen -> write bytes at the cursor
    2 LINE       same, then CRLF
    3 CLS        clear, cursor home, current attributes
    4 ATTR       arg0 = attribute byte (0x07 light grey on black, 0x1F white on blue, ...)
    5 GOTOXY     arg0 = (row << 8) | col
    6 GETKEY     reply: type 1, arg0 = ASCII (0 for an extended key), arg1 = scancode
    7 STATUS     arg0 = pointer to a short status string for the bottom line
    8 CURSOR     arg0 = 1 visible / 0 hidden (block cursor)
    9 LOG        kernel log line: dim attribute, prefixed "kern: "

FS protocol (to "fs"):

    1 DIR        dataPtr = buffer, dataLen = room; reply type 1, arg0 = bytes written
    2 OPEN       dataPtr = 12-byte name; reply arg0 = handle (0 = error), arg1 = size
    3 READ       arg0 = handle, arg1 = offset, dataPtr/dataLen; reply type 1, arg0 = bytes
    4 WRITE      same as READ, writes into the file
    5 CLOSE      arg0 = handle
    6 DELETE     dataPtr = name; reply arg0 = 0 ok / 1 error
    7 SAVE       dataPtr = name, arg1 = size, arg2 = 1 for a whole rewrite (used by the IDE)

ATA protocol (to "ata"):

    1 READ       arg0 = LBA, arg1 = sector count, dataPtr; reply arg0 = 0 ok / 1 error
    2 WRITE      same
    3 IDENTIFY   dataPtr = 512-byte buffer

SHELL command set (all must work): HELP DIR TYPE RUN DEL CLS VER MEM TASKS TIME DATE PS
ECHO REBOOT HALT. RUN NAME.BIN goes through syscall 6; TASKS and PS render the kernel task
table through syscall 13; MEM reports the E820 map the kernel publishes; REBOOT and HALT
use the documented syscalls plus port 0x92 for the reset.

Two demo user programs ship in HYFS and are assembled from the same dialect:

* HELLO.BIN — prints through CON, sleeps, exits 0.
* FAULT.BIN — writes to 0x00100000 (kernel memory, U/S = 0) on purpose; the kernel must
  kill it with a page fault and the shell must stay alive.

The shell prints the exit status of a finished task and a C:\> prompt afterwards.

---

## 6. Module surfaces (frozen)

    I486.HYN32 = {
      SOURCE,                                  // kernel assembly, one string
      build(opts)  -> { ok, errors, kernel: { bytes, symbols },
                        servers: [ { name, bytes } ], programs: [ { name, bytes } ],
                        image: Uint8Array, stats },
      install(machine, opts) -> { ok, image, stats },   // build, loadDiskImage, set target
      boot(machine, opts)    -> machine,                // install + machine.boot({target:'hyn32'})
      info(machine)          -> { ok, magic, ticks, tasks: [...], counters: {...} }
    }

    I486.HYN32Servers = {
      prelude,                                 // shared constants text prepended to each source
      servers: [ { name: 'CON.SRV', source }, ... ],
      programs: [ { name: 'HELLO.BIN', source }, ... ]
    }

HYN32.build must start from I486.Guest.build() (the HYFS image with the boot sector and
HY486.SYS) and add HYN32.SYS plus the server and program files with I486.Disk. It must not
require the server module to exist: when I486.HYN32Servers is absent it falls back to a
built-in minimal console/shell pair so the kernel can always boot. Servers declared but
not yet assembled must be reported in errors, not swallowed.

HYN32.info reads the kernel state block (0x00008C00) through machine.bus and is what both
pages render.

---

## 7. Kernel state block (K2 writes, K4/K5 read through HYN32.info)

    0x00008C00  'HYNS'          u32 magic
    0x08C04     ticks           u32
    0x08C08     taskCount       u32
    0x08C0C     syscallCount    u32
    0x08C10     ipcSend         u32
    0x08C14     ipcRecv         u32
    0x08C18     switches        u32
    0x08C1C     pageFaults      u32
    0x08C20     currentPid      u32
    0x08C24     freeFrames      u32
    0x08C28     8 task slots of 36 bytes (0x08C28 + 8*36 = 0x08D48):
                  u8 name[12]   u16 pid   u8 state   u8 cpl   u8 flags[4]
                  u32 syscalls  u32 messages  u32 pdPhys  u32 esp0
    0x08D48     kbdDrop        u32   keystrokes lost because the console inbox was full
    0x08D4C     kbdPending     u32   bytes waiting in the kernel keyboard ring

state: 0 free, 1 ready, 2 running, 3 blocked, 4 zombie.

The block sits at 0x00008C00 and ends at 0x08D50, so it no longer collides with the
bootinfo at 0x8F00 or the E820 map at 0x9000. A slot whose state byte is 0 is free and must
not be shown: readers iterate all eight slots and skip those. task_info (4.1 call 13)
returns the same 36-byte record.

---

## 8. Page surfaces

### 8.1 New page i486/dos.html (K4)

Standalone document, same page-head vocabulary as the existing pages, dark bezel around a
640x400 (80x25 cells, 8x16 each) text screen rendered from the VGA buffer, plus one
control strip and one collapsed "how to use" block. Required hooks (K4 binds only these):

    button[data-dos=power]  button[data-dos=reset]  button[data-dos=boot]
    select[data-dos=boot-target]   options: auto | hy486 | hyn32
    input[data-dos=speed] (number 1..2000000)   span[data-dos=ips]
    input[type=checkbox][data-dos=kb]           (capture keyboard)
    div[data-dos=screen]                       (80x25 cells, CP437 -> Unicode)
    span[data-dos=mode] span[data-dos=eip] span[data-dos=tasks] span[data-dos=status]
    pre[data-dos=log]                          (host-side boot/heartbeat log)
    a[data-dos=ide-link]  -> index.html

    window.DOSApp = { power(), reset(), boot(target), setSpeed(n), press(code, down),
                      text(), state(), screenLines() }
    document.documentElement.dataset.dosReady = '1' once the machine is live.

CP437 to Unicode: the VGA text buffer stores code points, so dos-ui.js maps the 0x00-0xFF
range through a table that covers the box-drawing block (0xB3, 0xBA, 0xC4, 0xCD, 0xC9,
0xBB, 0xC8, 0xBC, 0xCC, 0xB9, 0xB0, 0xB1, 0xB2, 0xDB, 0xDF, 0xFE, ...). Typing uses
machine.setKey with set-1 scancodes; dos-ui.js owns its own small scancode table (the
existing page's table is not exported).

### 8.2 Existing page panel (K5)

A new side-column panel on i486/index.html, below the memory panel:

    section.wb-panel.wb-panel--k32
      header "32-bit console" + hint
      button[data-i486=k32-boot]        -> HYN32.boot(machine)
      select[data-i486=k32-target]      auto | hy486 | hyn32
      pre[data-i486=k32-log]            kernel banner / last events
      table[data-i486=k32-tasks]        pid, name, state, cpl, messages
      span[data-i486=k32-stats]         ticks, syscalls, ipc, switches, page faults
      a[data-i486=k32-open] href="dos.html"

I486App gains boot32() and k32Info(); existing automation hooks must not change shape.
test/ui.smoke.cjs keeps its byte-count assertions and gains checks that the panel hooks
exist and that ui.js still loads without a DOM.

---

## 9. Tests and acceptance

Each new suite uses test/harness.cjs and the *.test.cjs naming so run-all.cjs picks it up.
Minimum coverage:

* bios32.test.cjs (K1): POST banner and the "Press DEL" prompt on the VGA text buffer;
  DEL opens SETUP and the four items render; changing the boot order with the keyboard
  writes CMOS 0x40; the boot menu selects HYN32 and reaches protected mode at 0x00100000
  (assert CR0.PE, EIP, and that the bootinfo block was filled); the HY486 path still boots
  the old kernel; machine.boot({target:'hyn32'}) reaches the kernel entry.
* hyn32.test.cjs (K2): build() assembles the kernel and every server without errors;
  boot reaches the shell prompt on the VGA buffer; a task table with at least four ring-3
  tasks (cpl 3); run HELLO.BIN exits 0 and the prompt returns; run FAULT.BIN is killed by
  a page fault while the shell survives; syscall and IPC counters advance; HYN32.info
  matches the screen; two boots in a row are deterministic.
* hyn32-servers.test.cjs (K3): each server source assembles to a flat image at 0x01000000
  under 32 KB; CON's command table covers the protocol; shell command parsing is
  exercised through the kernel integration (help, dir, type, run, del, tasks, ver);
  FAULT.BIN contains the deliberate kernel write.
* dos.test.cjs (K4): dos.html contains every data-dos hook; dos-ui.js loads in Node
  without touching document, exports the CP437 table and the scancode table, and its
  screen renderer turns a synthetic 80x25 buffer into 25 lines of 80 cells.
* ui.smoke.cjs (K5): the panel hooks exist in index.html, ui.js loads without a DOM, the
  old assertions still pass.

Acceptance for the whole stream (dispatcher): node i486/test/run-all.cjs green, existing
62 suites included; node i486/test/ui.smoke.cjs green; the DOS page boots through POST,
SETUP, the menu, the kernel banner, the shell, and a ring-3 program, captured as
screenshots.

---

## 10. Non-negotiables

* Both modules are classic scripts **and** CommonJS, registering into globalThis.I486 with
  the same UMD header the other modules use.
* No Date.now() or randomness in kernel, server or module logic (the RTC is the one
  exception; the PIT is the clock).
* No comments that restate code. Document hardware facts the reader cannot infer.
* Everything must run from file://: no fetch, no modules, no worker, no build.
* Language in the guest is CP437 English. Document-facing prose stays in the repo's style.
* When you are blocked by an interface problem, report it with the failing command output
  instead of editing another owner's file.


---

## 11. Amendments (integration rulings, binding)

K3 built the ring-3 side first and K2 consumes it; these four points resolve what
sections 4 and 5 left open. They are additive: no frozen field or call number changes.

1. **Keyboard events** arrive at CON as message **type 10**, arg0 = raw set-1 scancode,
   bit 7 = release, the 0xE0 prefix delivered as its own event. Any other unrecognised
   type reaching CON is a timer pulse used only to blink the block cursor. The kernel
   forwards IRQ1 bytes verbatim; it never translates them.
2. **Payloads are contiguous**: a recv or a call reply lands as header + up to 256
   payload bytes in the caller's buffer, payload byte 0 at buf+32. A callee answers a
   call with a plain send to the blocked replyPid.
3. **ATA.SRV is also the port broker** for the two devices the shell needs: message
   type 4 = CMOS/RTC read (arg0 = register), type 5 = the 0x92 reset latch. Because one
   payload is 256 bytes, ATA and FS page larger transfers with arg2 as the chunk offset
   and report the byte count in arg1.
4. **task_info returns 36 bytes** (section 7), and MEM prints the section 3 map from the
   kernel's own copy: 0x9000 is U/S = 0 and there is no memory syscall, so the shell
   cannot read E820 directly.
