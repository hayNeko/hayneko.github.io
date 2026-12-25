# i486 IDE — UI contract (DOM + module APIs)

This document is binding for the page shell (SH) and the wiring module (WR). It extends
CONTRACT.md section 13. The page is a standalone Editorial Magazine Nocturne Dark document at
`i486/index.html` (sharing `i486/editorial-theme.css` with `i486/dos.html`), loaded as a plain
file over http or `file://`; it must not link `../styles/*.css` or `../scripts/*.js` from the
main site.

## 1. Page structure (top to bottom) — x86dbg First-Viewport Architecture (rev 5)

On desktop (`>= 1100px`), the initial viewport (`100vh`) is occupied entirely by the compact
editorial navigation bar (`.ed-nav.ed-nav--compact`, `40px`) plus the full-viewport x86dbg
workbench shell (`height: calc(100vh - var(--ed-nav-h))`, `min-height: 560px`). Below the fold,
scrolling reveals the Editorial Magazine lower deck (overview header, terminal, disk image,
HYN32 32-bit console, cheat sheet, and colophon footer).

    <div class="ed-backdrop" aria-hidden="true"></div>
    <nav class="ed-nav ed-nav--compact" aria-label="i486 navigation"> ... </nav>
    <main id="main">
      <!-- First viewport (100vh on desktop >= 1100px): x86dbg workbench shell -->
      <section class="wb wb--x86dbg" id="workbench" data-i486="root">
        <div class="wb-toolbar" role="toolbar"> ... </div>   compact single-strip machine + execution toolbar
        <div class="wb-tabs" role="tablist">                 CPU (default) | Editor (.asm) | Log
          button[data-i486=tab-disasm]  (CPU — default active)
          button[data-i486=tab-editor]  (Editor .asm)
          button[data-i486=tab-log]     (Log)
        </div>
        <div class="wb-stage">
          <div class="wb-pane" data-i486="pane-disasm">      5-pane x86dbg CPU layout (top 2 + bottom 3):
            Top-Left    (~64% × ~60%): Disassembly (ol[data-i486=disasm]) + 2-line instruction info strip
            Top-Right   (~36% × ~60%): Registers, Flags & CPU State (regs, flags, state)
            Bot-Left    (~47% × ~40%): Memory Dump (mem-follow, mem-base, ol[data-i486=mem])
            Bot-Middle  (~21% × ~40%): Stack (ol[data-i486=stack])
            Bot-Right   (~32% × ~40%): VGA Screen (canvas[data-i486=screen] + keyboard capture bar)
          </div>
          <div class="wb-pane" data-i486="pane-editor" hidden> full-height assembly IDE + project/source/assemble bar
          <div class="wb-pane" data-i486="pane-log" hidden>    bounded console log (pre[data-i486=console]) + Clear
        </div>
        <footer class="wb-statusbar">                        status pill, live context + ↓ lower-deck anchor, telemetry </footer>
      </section>

      <!-- Below the fold: Editorial Magazine lower deck -->
      <div class="wrap wb-deck" id="deck">
        <header class="page-head"> ... </header>             folio 04.2 + reg-bars + editorial title & subtitle
        <section class="section"> .term terminal (bounded 260px scroll) + command hints </section>
        <section class="section wb-files"> HYFS disk image controls + file list (bounded) </section>
        <section class="section wb-panel wb-panel--k32"> HYN32 32-bit microkernel console (after wb-panel--mem in DOM) </section>
        <section class="section"> cheat sheet grid </section>
        <footer class="site-foot"> ... </footer>
      </div>
    </main>

Required classes: page-head/folio/folio__no/folio__rule/page-head__title/page-head__sub,
section/section__head/section__title/section__sub, wb, wb-bar, wb-toolbar, wb-grid,
wb-col, wb-col--main, wb-col--side, wb-panel, wb-panel__head, wb-panel__hint,
wb-btn (+ wb-btn--accent/run/ghost), wb-select, wb-input, wb-status, wb-cur, wb-files,
term, term__bar, term__body, term__prompt-line, term__ps1, term__input, term-suggest,
cheat, cheat__item. The layout must collapse to one column under 1100px and stay usable
at 380px width (no horizontal page scroll).

## 2. Required DOM nodes (exact data-i486 values; WR binds only to these)

Toolbar / bar:
  button[data-i486=power]        power on / off (label changes)
  button[data-i486=reset]        hardware reset
  button[data-i486=boot]         boot from disk (BIOS POST)
  button[data-i486=run]          run / continue
  button[data-i486=pause]        pause
  button[data-i486=step]         step into
  button[data-i486=over]         step over
  button[data-i486=out]          step out
  input[data-i486=speed]         instructions per frame (number, 1..2000000)
  button[data-i486=clear-bp]     clear breakpoints
  span[data-i486=status]         machine status text (READY / RUNNING / HALTED / FAULT)
  span[data-i486=eip]            current CS:EIP as text
  select[data-i486=project]      saved projects
  button[data-i486=project-new] / button[data-i486=project-save] / button[data-i486=project-del]
  button[data-i486=download-asm], button[data-i486=download-bin]
  button[data-i486=import]       triggers input[data-i486=import-file]
  input[type=file][data-i486=import-file] hidden, accept .asm,.bin,.img
  select[data-i486=sample], button[data-i486=sample-load]
  button[data-i486=disk-download], button[data-i486=disk-import],
  input[type=file][data-i486=disk-file] hidden accept .img
  button[data-i486=disk-format]

Editor panel:
  textarea[data-i486=source]      the assembly source (editor.js enhances it)
  div[data-i486=editor-host]      container editor.js mounts into
  div[data-i486=gutter], pre[data-i486=highlight]  created by editor.js inside the host
  button[data-i486=assemble]      assemble (Ctrl+Enter)
  button[data-i486=run-guest]     load into guest and run
  button[data-i486=run-com]       run standalone COM-style at 0x100
  button[data-i486=run-flat32]    run standalone 32-bit protected-mode program
  span[data-i486=asm-status]      bytes / errors summary

Disassembly: ol[data-i486=disasm] rows are <li data-addr="0x..." data-bp="0|1">
  with children span.ds-addr, span.ds-bytes, span.ds-text.
Console: pre[data-i486=console]

Screen panel: canvas[data-i486=screen] (backing store 640x400, CSS width 100%),
  span[data-i486=screen-mode], span[data-i486=screen-cursor],
  button[data-i486=screen-clear], label/input[data-i486=kb-capture] checkbox,
  span[data-i486=kb-hint].

Registers: div[data-i486=regs] rows: <div class="reg" data-reg="eax" data-width="32"><span class="reg__name">eax</span><span class="reg__val" data-edit>...</span></div>
Flags: div[data-i486=flags] with <button class="flag" data-flag="cf">CF</button> each
  (click toggles the flag).
CPU state: dl[data-i486=state] key/value rows including cr0, cr2, cr3, mode, cycles, ips,
  gdt, idt, halted.
Stack: ol[data-i486=stack] rows <li data-addr><span class="st__addr">..</span><span class="st__val">..</span></li>
Memory: input[data-i486=mem-base], select[data-i486=mem-follow], ol[data-i486=mem].

Files: ul[data-i486=files] rows <li data-name="HELLO.COM"><span class="file__name">..</span><span class="file__size">..</span><button class="file__run" data-run>run</button>
  plus button[data-i486=file-add] (add current project binary to disk) and
  button[data-i486=file-del].

Terminal: div[data-i486=term] log container, input[data-i486=term-input], and a
  div[data-i486=term-suggest] block of button[data-cmd="..."] shortcuts.

## 3. Theme & Layout Invariants (`editorial-theme.css` + `i486.css`)

### 3.1 Editorial Magazine Nocturne Dark Design System (`i486/editorial-theme.css`)
Both `i486/index.html` and `i486/dos.html` load `editorial-theme.css` first, followed by their
page stylesheet (`i486.css` or `dos.css`).

* **Default Theme — Nocturne Carbon Ink (`:root, [data-theme="dark"]`, `color-scheme: dark`)**:
  - Surfaces: `--paper-0: #13161d`, `--paper-1: #171a22`, `--paper-2: #1e222c`, `--paper-3: #282e3b`,
    `--paper-glass: rgba(19, 22, 29, 0.88)`, hardware/CRT bezel `--plate: #0d0f14`, code surface `--code-bg: #0d0f14`.
  - Inks: `--ink-0: #f4f1ea`, `--ink-1: #e0dcd3`, `--ink-2: #a8a39a`, `--ink-3: #77746d`, `--ink-4: #4d4c49`.
  - Hairlines: `--line-faint: rgba(244,241,234,0.06)`, `--line: rgba(244,241,234,0.16)`,
    `--line-strong: rgba(244,241,234,0.40)`, `--line-heavy: rgba(244,241,234,0.82)`.
  - Four Editorial Inks: Bordeaux `--bordeaux: #d95b72`, Miku `--miku: #2cc7c2` / `--miku-vivid: #4ce3de`,
    Prussian `--prussian: #62a3db`, Ochre `--ochre: #d8af5f`.
  - Semantic telemetry: `--red: #dc7e8c`, `--green: #58c7b8`, `--blue: #7ab3e3`, `--yellow: #d9ba7c`
    (with matching `*-rgb` and `*-soft` tokens) and syntax tokens `--syn-*`.
  - Compatibility aliases (`--bg`, `--bg-deep`, `--panel`, `--panel-2`, `--fg`, `--fg-dim`,
    `--fg-faint`, `--fg-ghost`, `--amber`, `--cyan`, `--green-deep`, `--mono`, `--radius: 0px`)
    map cleanly onto the editorial tokens.
* **Optional Light Theme — Ivory Paper (`[data-theme="light"]`, `color-scheme: light`)**:
  - Surfaces `--paper-0: #faf8f3`, `--paper-1: #f4f0e8`, `--paper-2: #eae4d8`, `--paper-3: #ddd5c5`,
    inks `--ink-0: #12100e`..`--ink-4: #a39a8b`, Bordeaux `#800020`, Miku `#137a77`/`#0abab5`,
    Prussian `#003153`, Ochre `#966b1b`. Hardware CRT bezels remain dark `--plate: #14120f`.
  - HTML sets `data-theme="dark"` on `<html>` by default. Theme toggling uses `[data-theme-toggle]`
    and persists `'dark' | 'light'` under `localStorage['i486.theme.v1']` (defaulting to `'dark'`,
    failing silently if `localStorage` is unavailable).
* **Dual Typography**:
  - Editorial Serif (`--font-serif`: `Libre Bodoni` + `Noto Serif SC/TC/JP/KR` + system serif fallbacks)
    for `.page-head__title`, `.page-head__sub`, `.section__title`, `.ed-nav__brand-name`, `.site-foot__brand`.
  - Tabular Monospace (`--font-mono`: `Cascadia Mono` + `JetBrains Mono` + system mono fallbacks,
    `font-variant-numeric: tabular-nums`) for all technical UI chrome, registers, disassembly,
    editor, stack, memory, console, terminal, and status readouts.
* **Editorial Chrome & Geometry**:
  - Strictly square corners (`border-radius: 0`), `1px` hairline borders, Zero Layout Shift (0 CLS:
    never transition padding/width/border-width on hover).
  - Subtle fixed `.ed-backdrop` (fine architectural grid + low-opacity diagonal ink ribbons,
    `pointer-events: none`) behind `.wrap`.
  - Sticky `.ed-nav` strip with 4-color overprint accent rule, back link to main Labs view,
    Debugger / DOS Console switcher, issue mark, and dark/light theme toggle.
  - High-contrast `:focus-visible` (`2px solid var(--focus-ring)`, `outline-offset: 2px`), custom
    thin scrollbars, and `@media (prefers-reduced-motion: reduce)` support.

### 3.2 Fixed-Height Scrollable Pane & Layout Invariants (Binding)
* **Bounded Console / Output / Log / Terminal**:
  - `.wb-panel--console` MUST have a definite bounded height (`flex: 0 0 auto; height: var(--ed-console-h, 176px); max-height: var(--ed-console-max-h, 220px); overflow: hidden;`) — NEVER `flex: 1 1 auto` without a `max-height` — and its inner `pre[data-i486=console]` MUST use `flex: 1 1 0; min-height: 0; overflow: auto; overscroll-behavior: contain;`.
  - `.term__body` (`div[data-i486=term]`) and `.dos-log` (`pre[data-dos=log]`) MUST likewise enforce definite `max-height` (`<= 300px` for `.term__body`, `<= 200px` for `.dos-log`), `overflow-y: auto`, and `overscroll-behavior: contain`.
  - JS log/console/terminal append paths MUST cap retained lines (ring buffer) so thousands of messages neither bloat the DOM nor alter the Y position of downstream sections (`.wb-files`, `.term`, `.cheat`, `.dos-help`).
* **All Scrollable Technical Panes**:
  - `.ed`, `.ds-view`, `.stack-view`, `.mem-view`, `.k32__log`, `.k32__tasks`, `.console`, `.term__body`, `.dos-log` MUST carry `min-height: 0; overflow: auto; overscroll-behavior: contain;` (shared utility classes `.ed-scroll-pane`, `.ed-scroll-y`, `.ed-bounded-console`, `.ed-bounded-log`, `.ed-bounded-term`).
* **Zero Horizontal Document Overflow**:
  - `body` uses `overflow-x: clip` (preserving `position: sticky` on `.ed-nav` and `.wb-toolbar`).
  - Both pages collapse cleanly to a single column under `1100px` and stay usable at `380px` with `document.documentElement.scrollWidth <= window.innerWidth`.

## 4. editor.js API (SH)

    I486.Editor.create(host, { textarea, highlight, gutter, onChange, onCursor, onAssemble })
      -> { getValue(), setValue(s), insert(s), focus(), setErrors(list),
           clearErrors(), setActiveLine(n), setBreakpoints(arrayOfLines),
           toggleBreakpoint(line), getBreakpointLines(), getCursor(), setCursor(line,col),
           on(evt, fn) }

Implementation: transparent textarea over a highlighted <pre> (scroll synced), gutter with
line numbers and breakpoint dots, tab inserts two spaces, Enter keeps indentation,
Ctrl+Enter fires onAssemble, error lines get a red gutter marker and title.
Must handle 2000-line files without lag (highlight the viewport only or debounce under 30 ms),
and must not break IME/composition input.

## 5. highlight.js API (SH)

    I486.Highlight.html(source) -> string      // escaped HTML, token spans class t-*
    I486.Highlight.LINE_CLASS = 'code-line'
Token classes: t-com, t-str, t-num, t-reg, t-mnem, t-dir, t-lab, t-pfx, t-punct.
Pure and fast (regex-based, no eval), escapes HTML.

## 6. What the shell must NOT do

* No inline `<script>` logic beyond a minimal theme-init snippet (reading `localStorage['i486.theme.v1']` before paint to avoid flash) or static boot notice; no runtime network requests (`fetch`/`XHR`).
* No dependency on `ui.js` at parse time: the page must look complete and readable with
  `ui.js` missing (placeholders are static text).
* No main-site assets: no `../styles/tokens.css`, no `../scripts/router.js`, no i18n.
* Both pages stay self-contained inside `i486/`. `i486/editorial-theme.css` may `@import` Google Fonts matching `styles/tokens.css` with complete local serif/mono fallback stacks so offline and `file://` rendering degrade gracefully with zero layout breakage; `index.html`, `dos.html`, `i486.css`, and `dos.css` themselves must not embed external URLs or CDN `<link>` tags.

## 7. Script tags order (SH writes them; WR's file is last)

    lib/bus.js, lib/cpu.js, lib/devices.js, lib/asm.js, lib/disasm.js, lib/disk.js,
    lib/guest.js, lib/bios.js, lib/machine.js, lib/highlight.js, lib/editor.js,
    lib/samples.js, lib/ui.js   (all with defer)

## 8. Acceptance for the shell

* Opens standalone at http://127.0.0.1:8123/i486/index.html with zero console errors.
* Defaults to the Editorial Nocturne Carbon Ink dark theme (`data-theme="dark"` on `<html>`),
  with a working dark/light toggle persisted to `localStorage['i486.theme.v1']`.
* Layout stays aligned at 1440x900, 1100x800 and 380x844; no clipped controls, no
  horizontal scrolling of the document (`scrollWidth <= innerWidth`).
* Console (`pre[data-i486=console]`), terminal (`div[data-i486=term]`), and DOS log (`pre[data-dos=log]`)
  stay strictly bounded under 1,000+ appended lines with zero vertical expansion of downstream sections.
* All `data-i486` nodes exist exactly once; the editor shows a placeholder program and
  highlights it; breakpoint clicking works on a static sample in demo mode.
* `editorial-theme.css` and `i486.css` are self-contained, readable, with clear section maps at the top.
## 9. Automation hook (binding for WR / ui.js)

Headless acceptance is driven by Chrome DevTools Protocol, so the page must expose a small
plain-data hook once initialization finishes. Nothing else may be added to window
(everything else stays inside the modules).

    window.I486App = {
      ready: true,                       // set only after the machine is constructed
      version: '1.0',
      machine: <the I486.Machine instance>,
      assemble: function () { /* -> { ok, bytes: number[], errors: [{line,message}] } */ },
      loadSample: function (name) { /* returns the source string that was loaded */ },
      runGuest: function (steps) { /* assemble + load into guest + run; -> { ok, steps } */ },
      step: function (n) { /* -> { eip, cs, steps } */ },
      screenText: function () { /* -> array of 25 strings from the VGA text buffer */ },
      consoleText: function () { /* -> string of the console panel */ },
      setSource: function (text) { /* -> void, updates the editor */ },
      getSource: function () { return '<current editor text>'; },
      projects: function () { /* -> array of saved project names */ },
      saveProject: function (name) { /* -> true/false */ },
      readProject: function (name) { /* -> source string or null */ },
      deleteProject: function (name) { /* -> true/false */ },
      files: function () { /* -> [{ name, size }] of the attached disk image */ },
      addFile: function (name, bytes) { /* -> true/false, writes into the HYFS image */ },
      state: function () { /* -> { mode, eip, halted, cycles, status } */ }
    };
    document.documentElement.dataset.i486Ready = '1';

Rules:
* These calls must work synchronously from a CDP Runtime.evaluate and must never throw;
  return plain JSON-serialisable values.
* runGuest/step must run the CPU synchronously for the requested budget (no rAF waiting),
  so a headless check does not depend on animation frames.
* The page must also work when opened from file:// (no fetch/XHR at runtime; every asset is
  a classic script or a same-directory file). Do not use ES modules or import().
* Local storage keys stay under the i486.* namespace; if localStorage is unavailable (file://
  with strict settings), fall back to an in-memory store instead of throwing.
## 10. Shared panel, live disassembly, follow/unpin scrolling (revision 2)

This section supersedes the panel layout in section 1/2 where they conflict. The editor and the
disassembly now share one panel and switch with tabs; disassembly, memory and stack become
windowed, live views over the whole address space.

### 10.1 Tabs
* Markup inside the left column's first panel:
  - tab bar with two buttons: `[data-i486=tab-editor]` and `[data-i486=tab-disasm]`,
    `role="tab"`, `aria-selected`, `aria-controls` pointing at the panes.
  - panes: `[data-i486=pane-editor]` (editor host, assemble/run buttons, asm-status) and
    `[data-i486=pane-disasm]` (disassembly toolbar + list). Exactly one pane is visible;
    the other carries the `hidden` attribute.
* Switching: click / Enter / Space on a tab, `Ctrl+1` = editor, `Ctrl+2` = disassembly.
  The choice persists in `localStorage['i486.tab']`. An assembly error or a breakpoint hit may
  add a dot badge on the other tab, but must not steal focus or switch tabs by itself.

### 10.2 Live disassembly of the whole address space
* The list is virtualised: at most ~150 rows in the DOM at any time. It decodes on demand from
  the bus (`machine.bus.getBytes(linear, 16)` + `I486.Disassembler.disassemble(..., {bits, origin})`)
  for ANY linear address in 0x00000000-0xFFFFFFFF; `bits` follows the current CS.D
  (16-bit real mode / 32-bit protected mode), refreshed when the machine state changes.
* Default state is FOLLOW: the row containing CS:EIP is highlighted and kept in view while the
  CPU runs, steps or pauses. Following must not re-render the whole list on every frame; only
  update the highlight and scroll into view when EIP leaves the visible window.
* Scrolling (wheel, drag, scrollbar, PageUp/Down) immediately unpins: follow turns off, the
  current anchor stays put, and the list keeps growing in BOTH directions without limit.
  Backwards decoding is implemented by trying start offsets -1..-15 bytes before the first visible
  instruction and choosing the longest chain that decodes exactly into the known anchor.
* Restore follow with the toolbar toggle, a double click on the EIP chip, or `Ctrl+Home`.
* Toolbar: `[data-i486=dis-follow]` (toggle, shows FOLLOW / UNPINNED), `[data-i486=dis-goto]`
  (hex address + Enter or `Ctrl+G`), `[data-i486=dis-eip]` (jump to CS:EIP). Rows keep
  `data-addr` and clicking one still toggles a breakpoint. The current instruction row also
  shows the bytes and the effective address.
* A `db 0xNN` run may be collapsed into one row (`db 0x00 x12`) as long as expanding on click
  is possible and reassembly stability is not lost.

### 10.3 Memory panel
* Default FOLLOW = `esp`; the select `[data-i486=mem-follow]` gains `esp` as its first option and
  that is what a fresh page uses (persisted in `localStorage['i486.mem.follow']`).
* While following, the base is the followed register rounded down to 16 and the dump refreshes
  when it changes. Scrolling the list unpins (select flips to `none`), the base freezes at its
  current value, and further scrolling loads rows above/below on demand, without limit.
* `[data-i486=mem-base]` still accepts a hex address; `Ctrl+Home` returns to the followed base.

### 10.4 Stack panel
* Default follows ESP. Scrolling unpins and lets the user walk the stack in both directions
  (virtual rows, addresses shown), double-click a row to send the memory panel there, and
  `Ctrl+Home` to follow ESP again. Show a small pin/unpin indicator.

### 10.5 Performance and accessibility
* Decode at most ~2k instructions per animation frame; throttle scroll handlers with
  requestAnimationFrame; never allocate per row beyond the visible window.
* Panes are focusable (`tabindex=0`) and support PageUp/PageDown/Home/End/Ctrl+Home.
* Keep all existing `data-i486` nodes working; this revision only adds `tab-editor`,
  `tab-disasm`, `pane-editor`, `pane-disasm`, `dis-follow`, `dis-goto`, `dis-eip`, and the
  `esp` option in `mem-follow`.

### 10.6 Automation additions (I486App)
    I486App.setTab('editor' | 'disasm')        // -> the active tab name
    I486App.tab()                              // -> 'editor' | 'disasm'
    I486App.disasmAt(addr, rows)               // -> [{ addr, text }] live decode, rows <= 200
    I486App.follow()                           // -> { disasm, memory, stack } booleans
    I486App.setFollow(panel, on)               // panel = 'disasm' | 'memory' | 'stack'

### 10.7 Acceptance for revision 2
* `I486App.setTab('disasm')` shows only the disassembly pane; the editor is hidden and typing
  does not reach it; switching back restores the same source and caret.
* `I486App.disasmAt(0xF0000, 5)` returns the ROM monitor's real instructions; `disasmAt(0, 5)`
  returns `db` rows for the IVT; both must succeed for any address in 0..0xFFFFFFFF.
* While following, stepping the CPU moves the highlight; a wheel event unpins, and scrolling
  up 200 rows and back down returns to the same addresses (round trip, no duplicates or gaps
  beyond variable-length instruction boundaries).
* Memory follows ESP by default (select value `esp`), and one wheel event flips it to `none`
  with the base frozen; the stack panel behaves the same way.
* No console errors at any point; the page stays responsive while the disassembly list grows
  to thousands of rows.
## 11. Revision 4: true halt, editable system registers, follow any register

### 11.1 HALT must stop execution completely
* PAUSE (button) and the terminal `halt` command must both bring the machine to a full stop:
  no animation frames, no HALT_TICK, no instruction retired, `cycles` and `EIP` frozen.
* While the CPU is stopped by the user the status is `PAUSED` (reason logged); the guest HLT
  tick (512 instructions/frame) is only legitimate while the user asked to RUN and the CPU
  is waiting inside HLT with interrupts enabled.
* RUN after a halt resumes execution: the UI must clear the machine's stopped state through a
  public API (`machine.resume()`), never by poking `_stopped`.
* `Machine.step()` must respect the stopped state (return 0, retire nothing) so an IDE that
  single-steps while stopped cannot advance the CPU.

### 11.2 Editable segment and control registers
* The state panel rows for `CS DS ES FS GS SS` are click-to-edit like the general registers:
  inline input accepting `0x1234`, `1234h` or decimal, Enter commits through
  `cpu.setSeg(name, selector)`, Esc/blur cancels. Invalid selectors (descriptor missing,
  privilege violation, bad limit) must be reported in the console and leave the CPU unchanged.
* `CR0`, `CR2`, `CR3` are click-to-edit through `cpu.setCR(index, value)` (same input rules,
  full 32-bit hex display). A rejected write is logged, never thrown.
* Editing must refresh the whole panel immediately (base/limit/mode/PE fields included).

### 11.3 Memory follow may name any register
* `[data-i486=mem-follow]` offers: `none`, `eip` (means CS:EIP), `eax ecx edx ebx esp ebp esi
  edi`, and the six segment registers `cs ds es fs gs ss` (following a segment means its base).
  The chosen register is read on every refresh; the base is `value & ~15`.
* The choice is persisted (`localStorage['i486.mem.follow']`) and the `esp` default is kept.
* The console/terminal summary should name what is being followed (e.g. `follow: eax`).

### 11.4 Acceptance
* Boot to `hy486>`, press PAUSE, wait 1.5 s: `state().cycles` and `state().eip` unchanged;
  press RUN: cycles increase again. Repeat with the terminal `halt` command.
* Set `ds` selector to `0x0000` and `0x0100` via the UI: `cpu.getSeg('ds').sel` and `.base`
  follow; set `cr3` to `0x00002000`: `state().cr0/cr3` reflect it; an invalid `cs` write logs an
  error and leaves `cs.sel` unchanged.
* Select `eax` in the memory follow list: the base equals `(eax & ~15)` and tracks a change of
  EAX; select `ds`: the base equals the DS base; all 16 options exist.

## 12. Revision 5: x86dbg Full-Viewport Shell & Below-the-Fold Lower Deck

This section supersedes Section 10.1 and the panel placement in Section 1 where they differ,
while keeping every existing `data-i486` hook (exact count = 1) and `I486App` method intact.

### 12.1 First-Viewport `100vh` x86dbg Shell (Desktop `>= 1100px`)
* The compact editorial nav (`nav.ed-nav.ed-nav--compact`, `40px`, with `body.page--x86dbg` setting
  `--ed-nav-h: 40px`) sits at the top, immediately followed by the x86dbg workbench shell sized to
  `height: calc(100vh - var(--ed-nav-h))` (`min-height: 560px`), filling the entire initial viewport
  with no hero header above it.
* All five panes inside the CPU view (`pane-disasm`: top 2 + bottom 3 with draggable splitters
  between Top/Bottom, Disassembly/Registers, Dump/Stack, and Stack/VGA) and sibling view panes
  (`pane-editor`, `pane-log`) MUST enforce `min-height: 0; min-width: 0; overflow: hidden;` on
  their containers and internal scrolling (`overflow: auto; overscroll-behavior: contain;`) on
  their scrollable bodies so no pane can ever expand outside the `100vh` shell or push the lower deck.

### 12.2 Top View Tabs & Shortcuts
* Three top-level view tabs inside the x86dbg shell:
  - `CPU` (`[data-i486=tab-disasm]` -> `[data-i486=pane-disasm]`): **default active on fresh load**;
    houses the 5-pane x86dbg CPU layout:
    * Top row (~60% height): **Disassembly** (~64% width, + 2-line instruction info strip) | **Registers, Flags & State** (~36% width).
    * Bottom row (~40% height, split into 3 panes with two vertical draggable splitters):
      - **Dump** (~47% width, `wb-panel--mem`, `ol[data-i486=mem]` + quick-follow presets + unclipped 10-char `input[data-i486=mem-base]`).
      - **Stack** (~21% width, `wb-panel--stack`, `ol[data-i486=stack]`).
      - **VGA Screen** (~32% width, `wb-panel--screen`, live 640×400 `canvas[data-i486=screen]` centered in `--plate` bezel with `aspect-ratio: 640 / 400; object-fit: contain;` + compact mode/cursor/clear header + keyboard capture bar).
  - `Editor (.asm)` (`[data-i486=tab-editor]` -> `[data-i486=pane-editor]`): full-height assembly IDE
    with project/source/assemble/run controls; switching to `Editor` calls `editor.refresh()`.
  - `Log` (`[data-i486=tab-log]` -> `[data-i486=pane-log]`): full-height bounded console log
    (`pre[data-i486=console]`, ≤ 500-line ring buffer) + Clear button (`[data-i486=console-clear]`) +
    unread/error badge dot on the tab when errors arrive while another tab is active.
* Keyboard shortcuts (when capture is off): `Ctrl+1` = CPU (`disasm`), `Ctrl+2` = Editor (`editor`),
  `Ctrl+3` = Log (`log`).
* `I486App.setTab(name)` accepts `'disasm'`, `'cpu'` (alias for `'disasm'`), `'editor'`, `'log'`,
  and gracefully falls back to `'disasm'` if `'vga'` is passed programmatically; returns the
  normalized active tab name (`'disasm' | 'editor' | 'log'`).
* Disassembly semantic highlight tokens from `editorial-theme.css`: `--dbg-call` (Miku),
  `--dbg-jump` (Ochre), `--dbg-term` (Bordeaux), `--dbg-eip-bg`/`--dbg-eip-border`, `--dbg-bp-bg`,
  `--dbg-changed`, `--dbg-splitter`/`--dbg-splitter-hover`.

### 12.3 Bottom Status Bar & Below-the-Fold Lower Deck
* A pinned x86dbg bottom status bar terminates the `100vh` workbench: `span[data-i486=status]`
  (`READY` / `RUNNING` / `IDLE (IRQ)` / `PAUSED` / `HALTED` / `FAULT` / `OFF`), live context +
  scroll link (`↓ Disk · Terminal · Docs`) to the lower deck, and mode/cycles/cps telemetry.
* Below the `100vh` fold: Editorial `.page-head`, bounded `.term` terminal (`260px` max height),
  bounded `.wb-files` HYFS disk panel, `.wb-panel--k32` 32-bit console (kept after `.wb-panel--mem`
  in DOM order), `.cheat` grid, and `.site-foot`.
* On `< 1100px` and `380px` mobile viewports, all 5 CPU panes (including the 3 bottom panes
  Dump / Stack / VGA) and lower-deck sections stack cleanly in a single column with bounded heights
  and `document.documentElement.scrollWidth <= window.innerWidth`.
