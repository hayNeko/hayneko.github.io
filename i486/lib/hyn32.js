(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.I486 = root.I486 || {};
  for (var k in api) { if (Object.prototype.hasOwnProperty.call(api, k)) root.I486[k] = api[k]; }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  /*
   * HYN32: a 32-bit microkernel with ring-3 servers, assembled at load time and
   * booted on the i486DX machine.
   *
   * Ring 0 owns only paging, the physical frame map, the task table, the
   * software context switch, IPC mailboxes, the trap table, interrupt
   * forwarding and the syscall gate; everything a machine user sees runs as a
   * ring-3 task loaded out of HYFS.
   *
   * The kernel is entered at 0x00100000 by the BIOS loader with the bootinfo
   * block at 0x00008F00 (KERNEL-CONTRACT.md 2.4) and establishes its own GDT,
   * IDT and TSS before it ever sets EFLAGS.IF.
   *
   * Reserved memory (KERNEL-CONTRACT.md 3):
   *   0x00008E00  state block for the UI, section 7 of the contract
   *   0x00008F00  bootinfo, read once at entry then overlapped by the block
   *   0x000B8000  VGA text, user visible only through the console page table
   *   0x00100000  this image
   *   0x00180000  page tables, GDT, TSS, kernel stacks
   *   0x00200000  frames handed to tasks: 14 MB, 3584 frames
   *   0x01000000  per-task user window, 0x013FF000 is the kernel info page
   *
   * A 486 has no hardware task switch, so a context is the uniform stack frame
   *   edi esi ebp esp ebx edx ecx eax | vector error | eip cs eflags [esp ss]
   * left on that task's kernel stack, and a switch stores ESP, loads CR3 and
   * TSS.esp0, loads the next ESP and iretds through the frame.
   */

  var KERNEL_ORG = 0x00100000;
  var USER_ORG = 0x01000000;
  var KERNEL_LIMIT = 128 * 1024;
  var SERVER_LIMIT = 32 * 1024;
  var STATE_BLOCK = 0x00008C00;
  var STATE_MAGIC = 0x534E5948;
  var SLOT_SIZE = 36;
  var SLOT_COUNT = 8;
  var INFO_PAGE = 0x010FF000;
  var INFO_MAGIC = 0x494E5948;
  var KERNEL_NAME = 'HYN32.SYS';
  var DEFAULT_SECTORS = 16384;

  var KERNEL_SOURCE = String.raw`
; ==== HYN32 kernel part A: entry, early console, descriptors, paging ====
bits 32
org 0x00100000

PAGE          equ 0x1000
ST_BLOCK      equ 0x00008C00
ST_MAGIC      equ 0x534E5948
BOOTINFO      equ 0x00008F00
VGA_TEXT      equ 0x000B8000

WIN_BASE      equ 0x01000000
WIN_END       equ 0x01100000
WIN_ARG       equ 0x010EF000
WIN_STACKTOP  equ 0x010F0000
WIN_INFO      equ 0x010FF000
ARG_PAGE      equ 0x000000EF
STACK_PAGE    equ 0x000000F0
INFO_PAGE_IDX equ 0x000000FF

FRAME_MAX     equ 3584
WINDOW_PAGES  equ 256
FRAME_BASE    equ 0x00200000

KB_PD         equ 0x00180000
KB_IDPT0      equ 0x00181000
KB_GDT        equ 0x00185000
KB_TSS        equ 0x00186000
KB_CONPT      equ 0x00187000
KB_IDT        equ 0x00188000
KB_TASKPD     equ 0x00190000
KB_TASKWPT    equ 0x00198000
KB_TASKSTK    equ 0x001A0000
KB_INFOPAGE   equ 0x001B0000

SEL_KCODE     equ 0x08
SEL_KDATA     equ 0x10
SEL_UCODE     equ 0x1B
SEL_UDATA     equ 0x23
SEL_TSS       equ 0x28

QUANTUM       equ 4
MSG_HDR       equ 32
SLOT_SIZE     equ 288
ST_SLOT       equ 36
SLOT_COUNT    equ 16
INBOX_SIZE    equ 4608
INFO_MAGIC    equ 0x494E5948

TS_FREE       equ 0
TS_READY      equ 1
TS_RUN        equ 2
TS_BLOCK      equ 3
TS_ZOMBIE     equ 4

CN_NONE       equ 0
CN_RECV       equ 1
CN_CALL       equ 2
CN_WAIT       equ 3
CN_SLEEP      equ 4

KT_KEY        equ 10
KT_LOG        equ 9
KBD_RING      equ 256

; --------------------------------------------------------------- entry -----
kernel_entry:
  cli
  cld
  mov esp, 0x0009F000
  mov ax, SEL_KDATA
  mov ds, ax
  mov es, ax
  mov fs, ax
  mov gs, ax
  mov ss, ax
  cmp byte [BOOTINFO], 'H'
  jne .defaults
  cmp byte [BOOTINFO+1], 'Y'
  jne .defaults
  mov eax, [BOOTINFO+0x0C]
  test eax, eax
  jz .defaults
  mov esp, eax
  mov eax, [BOOTINFO+0x10]
  mov [k_boot_drive], eax
  mov eax, [BOOTINFO+0x18]
  mov [k_e820_count], eax
  mov eax, [BOOTINFO+0x1C]
  mov [k_e820_addr], eax
.defaults:
  mov [k_boot_stack], esp
  call ec_clear
  mov esi, s_banner
  call ec_puts
  call ec_eol
  mov esi, s_e820
  call ec_puts
  mov eax, [k_e820_count]
  call ec_dec
  mov esi, s_e820_tail
  call ec_puts
  call ec_eol
  call gdt_init
  call idt_init
  mov esi, s_desc
  call ec_puts
  call ec_eol
  call pic_init
  call pit_init
  mov esi, s_pic
  call ec_puts
  mov eax, [k_pic_mask]
  call ec_hex
  call ec_eol
  call pg_init
  mov esi, s_page
  call ec_puts
  call ec_eol
  call pg_bitmap_init
  call ec_map_dump
  call st_reset
  mov dword [ST_BLOCK], ST_MAGIC
  call info_page_init
  mov esi, s_start
  call ec_puts
  call ec_eol
  mov esi, s_con_file
  call spawn_name
  mov esi, s_ata_file
  call spawn_name
  mov esi, s_fs_file
  call spawn_name
  mov esi, s_shell_file
  call spawn_name
  mov dword [k_quantum], QUANTUM
  jmp idle_loop

; --------------------------------------------------------------- console ---
ec_clear:
  pushad
  mov edi, VGA_TEXT
  mov eax, 0x07200720
  mov ecx, 1000
  rep stosd
  mov dword [k_ec_row], 0
  mov dword [k_ec_col], 0
  mov dword [k_ec_attr], 0x07
  popad
  ret

ec_putc:
  movzx eax, al
  cmp al, 10
  je ec_nl
  cmp al, 13
  je ec_cr
  mov ebx, [k_ec_row]
  imul ebx, 80
  add ebx, [k_ec_col]
  shl ebx, 1
  mov [VGA_TEXT + ebx], al
  mov dl, byte [k_ec_attr]
  mov [VGA_TEXT + ebx + 1], dl
  inc dword [k_ec_col]
  cmp dword [k_ec_col], 80
  jae ec_nl
  ret

ec_cr:
  mov dword [k_ec_col], 0
  ret

ec_nl:
  mov dword [k_ec_col], 0
  inc dword [k_ec_row]
  cmp dword [k_ec_row], 25
  jb .done
  call ec_scroll
  mov dword [k_ec_row], 24
.done:
  ret

ec_scroll:
  pushad
  mov esi, VGA_TEXT + 160
  mov edi, VGA_TEXT
  mov ecx, 1920
  rep movsd
  mov edi, VGA_TEXT + 3840
  mov eax, 0x07200720
  mov ecx, 40
  rep stosd
  popad
  ret

ec_eol:
  push eax
  mov al, 13
  call ec_putc
  mov al, 10
  call ec_putc
  pop eax
  ret

ec_puts:
  push eax
  push esi
  push ebx
  push edx
.loop:
  mov al, [esi]
  test al, al
  jz .done
  call ec_putc
  inc esi
  jmp .loop
.done:
  pop edx
  pop ebx
  pop esi
  pop eax
  ret

ec_hex:
  pushad
  mov ebx, eax
  mov al, '0'
  call ec_putc
  mov al, 'x'
  call ec_putc
  mov ecx, 8
.dig:
  rol ebx, 4
  mov eax, ebx
  and eax, 15
  cmp eax, 10
  jb .num
  add eax, 7
.num:
  add eax, 0x30
  call ec_putc
  dec ecx
  jnz .dig
  popad
  ret

ec_dec:
  pushad
  test eax, eax
  jnz .loop
  mov al, '0'
  call ec_putc
  popad
  ret
.loop:
  mov ebx, 10
  xor ecx, ecx
.dig:
  xor edx, edx
  div ebx
  push edx
  inc ecx
  test eax, eax
  jnz .dig
.out:
  pop eax
  add eax, 0x30
  call ec_putc
  dec ecx
  jnz .out
  popad
  ret

ec_map_dump:
  mov esi, s_map
  call ec_puts
  mov eax, [k_pg_free]
  call ec_dec
  mov esi, s_map_tail
  call ec_puts
  call ec_eol
  ret

; ---------------------------------------------------- gdt / idt / tss ------
gdt_init:
  mov edi, KB_GDT
  mov dword [edi+0], 0
  mov dword [edi+4], 0
  mov dword [edi+8], 0x0000FFFF
  mov dword [edi+12], 0x00CF9A00
  mov dword [edi+16], 0x0000FFFF
  mov dword [edi+20], 0x00CF9200
  mov dword [edi+24], 0x0000FFFF
  mov dword [edi+28], 0x00CFFA00
  mov dword [edi+32], 0x0000FFFF
  mov dword [edi+36], 0x00CFF200
  mov dword [edi+40], 0x60000067
  mov dword [edi+44], 0x00008918
  mov word [k_gdtr], 0x2F
  mov dword [k_gdtr+2], KB_GDT
  lgdt [k_gdtr]
  jmp SEL_KCODE:gdt_here
gdt_here:
  mov ax, SEL_KDATA
  mov ds, ax
  mov es, ax
  mov fs, ax
  mov gs, ax
  mov ss, ax
  mov edi, KB_TSS
  xor eax, eax
  mov ecx, 26
  rep stosd
  mov word [KB_TSS+0x66], 0x1000
  mov eax, [k_boot_stack]
  mov [KB_TSS+4], eax
  mov word [KB_TSS+8], SEL_KDATA
  mov ax, SEL_TSS
  ltr ax
  ret

idt_init:
  mov edi, KB_IDT
  xor eax, eax
  mov ecx, 512
  rep stosd
  mov eax, 0
  mov ebx, isr_default
  mov ecx, 0x0000008E
.fill:
  push eax
  push ebx
  push ecx
  call idt_set
  pop ecx
  pop ebx
  pop eax
  inc eax
  cmp eax, 256
  jb .fill
  mov eax, 0
  mov ebx, exc_de
  call idt_set
  mov eax, 6
  mov ebx, exc_ud
  call idt_set
  mov eax, 8
  mov ebx, exc_df
  call idt_set
  mov eax, 13
  mov ebx, exc_gp
  call idt_set
  mov eax, 14
  mov ebx, exc_pf
  call idt_set
  mov eax, 0x20
  mov ebx, irq0
  call idt_set
  mov eax, 0x21
  mov ebx, irq1
  call idt_set
  mov eax, 0x30
  mov ebx, int30
  mov ecx, 0x000000EE
  call idt_set
  mov word [k_idtr], 0x7FF
  mov dword [k_idtr+2], KB_IDT
  lidt [k_idtr]
  ret

idt_set:
  push edi
  push edx
  push eax
  shl eax, 3
  add eax, KB_IDT
  mov edi, eax
  mov [edi], bx
  mov edx, ebx
  shr edx, 16
  mov [edi+6], dx
  mov word [edi+2], SEL_KCODE
  mov byte [edi+4], 0
  mov [edi+5], cl
  pop eax
  pop edx
  pop edi
  ret

; ------------------------------------------------------------- pic / pit ---
pic_init:
  mov al, 0x11
  out 0x20, al
  out 0xA0, al
  mov al, 0x20
  out 0x21, al
  mov al, 0x28
  out 0xA1, al
  mov al, 0x04
  out 0x21, al
  mov al, 0x02
  out 0xA1, al
  mov al, 0x01
  out 0x21, al
  out 0xA1, al
  mov al, 0xFC
  out 0x21, al
  mov al, 0xFF
  out 0xA1, al
  in al, 0x21
  movzx eax, al
  mov [k_pic_mask], eax
  ret

pit_init:
  mov al, 0x36
  out 0x43, al
  mov al, 0x9B
  out 0x40, al
  mov al, 0x2E
  out 0x40, al
  ret

; ---------------------------------------------------------------- paging ---
pg_init:
  mov edi, KB_PD
  xor eax, eax
  mov ecx, 1024
  rep stosd
  xor ebx, ebx
.table:
  mov eax, ebx
  shl eax, 12
  add eax, KB_IDPT0
  mov edi, eax
  mov eax, ebx
  shl eax, 22
  mov ecx, 1024
.entry:
  mov edx, eax
  or edx, 3
  mov [edi], edx
  add eax, PAGE
  add edi, 4
  dec ecx
  jnz .entry
  inc ebx
  cmp ebx, 4
  jb .table
  mov eax, KB_IDPT0
  or eax, 3
  mov [KB_PD], eax
  add eax, PAGE
  mov [KB_PD+4], eax
  add eax, PAGE
  mov [KB_PD+8], eax
  add eax, PAGE
  mov [KB_PD+12], eax
  mov esi, KB_IDPT0
  mov edi, KB_CONPT
  mov ecx, 1024
  rep movsd
  mov dword [KB_CONPT + 736], VGA_TEXT + 7
  mov edi, KB_INFOPAGE
  xor eax, eax
  mov ecx, 1024
  rep stosd
  mov eax, KB_PD
  mov cr3, eax
  mov eax, cr0
  or eax, 0x80000000
  mov cr0, eax
  mov dword [k_curpd], KB_PD
  ret

pg_bitmap_init:
  mov edi, k_frames
  xor eax, eax
  mov ecx, 112
  rep stosd
  mov dword [k_pg_hint], 0
  mov dword [k_pg_free], FRAME_MAX
  ret

pg_is_free:
  push ecx
  push edx
  mov ecx, eax
  shr eax, 3
  and ecx, 7
  movzx edx, byte [k_frames + eax]
  shr edx, cl
  test edx, 1
  pop edx
  pop ecx
  ret

pg_mark_used:
  push eax
  push ecx
  push edx
  mov ecx, eax
  shr eax, 3
  and ecx, 7
  mov edx, 1
  shl edx, cl
  or byte [k_frames + eax], dl
  pop edx
  pop ecx
  pop eax
  ret

pg_mark_free:
  push eax
  push ecx
  push edx
  mov ecx, eax
  shr eax, 3
  and ecx, 7
  mov edx, 1
  shl edx, cl
  not edx
  and byte [k_frames + eax], dl
  pop edx
  pop ecx
  pop eax
  ret

; eax = frame count -> eax = first frame of the run, or -1
pg_alloc_run:
  push ebx
  push ecx
  push edx
  push esi
  push edi
  mov [k_want], eax
  test eax, eax
  jz .fail
  mov ebx, [k_pg_hint]
  cmp ebx, FRAME_MAX
  jb .scan
  xor ebx, ebx
.scan:
  mov eax, ebx
  add eax, [k_want]
  cmp eax, FRAME_MAX
  ja .fail
  xor edi, edi
.probe:
  mov eax, ebx
  add eax, edi
  call pg_is_free
  jnz .next
  inc edi
  cmp edi, [k_want]
  jb .probe
  mov [k_run], ebx
  xor edi, edi
.take:
  mov eax, ebx
  add eax, edi
  call pg_mark_used
  inc edi
  cmp edi, [k_want]
  jb .take
  mov eax, [k_pg_free]
  sub eax, [k_want]
  mov [k_pg_free], eax
  mov eax, [k_want]
  add ebx, eax
  mov [k_pg_hint], ebx
  mov eax, [k_run]
  jmp .out
.next:
  inc ebx
  jmp .scan
.fail:
  mov eax, -1
.out:
  pop edi
  pop esi
  pop edx
  pop ecx
  pop ebx
  ret

; eax = first frame, edx = count
pg_free_run:
  push edi
  push edx
  mov edi, eax
  mov ecx, edx
.loop:
  mov eax, edi
  call pg_mark_free
  inc edi
  dec ecx
  jnz .loop
  pop edx
  mov eax, [k_pg_free]
  add eax, edx
  mov [k_pg_free], eax
  mov eax, [k_pg_hint]
  cmp eax, edi
  jbe .out
  mov eax, edi
  sub eax, edx
  mov [k_pg_hint], eax
.out:
  pop edi
  ret

; ------------------------------------------------------------ info page ---
info_page_init:
  mov edi, KB_INFOPAGE
  xor eax, eax
  mov ecx, 1024
  rep stosd
  mov dword [KB_INFOPAGE], INFO_MAGIC
  mov dword [KB_INFOPAGE+8], FRAME_MAX
  mov eax, [k_e820_count]
  mov [KB_INFOPAGE+12], eax
  mov eax, [k_e820_addr]
  mov [KB_INFOPAGE+16], eax
  mov esi, rtc_regs
  mov edi, KB_INFOPAGE + 28
  mov ecx, 6
.rtc:
  movzx eax, byte [esi]
  call rtc_read
  call bcd_to_bin
  mov [edi], eax
  add edi, 4
  inc esi
  dec ecx
  jnz .rtc
  ret

; al = CMOS register -> eax = raw byte
rtc_read:
  push edx
  push ebx
  mov ebx, eax
  mov dx, 0x70
  mov al, bl
  out dx, al
  mov dx, 0x71
  in al, dx
  movzx eax, al
  pop ebx
  pop edx
  ret

bcd_to_bin:
  push ebx
  mov ebx, eax
  and eax, 15
  shr ebx, 4
  and ebx, 15
  imul ebx, 10
  add eax, ebx
  pop ebx
  ret
; ==== HYN32 kernel part B: task table, scheduler, IPC, syscalls ====

; --------------------------------------------------------------- state -----
st_reset:
  pushad
  mov edi, ST_BLOCK
  xor eax, eax
  mov ecx, 96
  rep stosd
  mov dword [k_cur], -1
  mov dword [k_task_count], 0
  mov dword [k_kbd_head], 0
  mov dword [k_kbd_tail], 0
  mov dword [k_kbd_drop], 0
  xor ecx, ecx
.clr:
  mov dword [k_task_parent + ecx*4], -1
  mov dword [k_task_state + ecx*4], 0
  mov dword [k_task_pd + ecx*4], 0
  mov dword [k_task_esp0 + ecx*4], 0
  mov dword [k_task_kstack + ecx*4], 0
  mov dword [k_task_sysc + ecx*4], 0
  mov dword [k_task_msgs + ecx*4], 0
  mov dword [k_task_exit + ecx*4], 0
  mov dword [k_task_cont + ecx*4], 0
  mov dword [k_task_contarg + ecx*4], 0
  mov dword [k_task_wake + ecx*4], 0
  mov dword [k_task_inhead + ecx*4], 0
  mov dword [k_task_incount + ecx*4], 0
  mov dword [k_task_frame + ecx*4], 0
  mov dword [k_task_nframes + ecx*4], 0
  mov byte [k_task_flags + ecx], 0
  mov dword [k_task_name + ecx*4], 0
  mov dword [k_task_name + 32 + ecx*4], 0
  mov dword [k_task_name + 64 + ecx*4], 0
  inc ecx
  cmp ecx, 8
  jb .clr
  popad
  ret

; eax = task index, edi = destination: writes the 32-byte info record.
; Preserves eax and ecx; clobbers ebx, edx, esi.
task_record:
  mov [k_dst], edi
  push eax
  push ecx
  mov esi, eax
  imul esi, 12
  add esi, k_task_name
  mov ecx, 3
.name:
  mov edx, [esi]
  mov [edi], edx
  add esi, 4
  add edi, 4
  dec ecx
  jnz .name
  pop ecx
  pop eax
  mov edi, [k_dst]
  mov edx, eax
  inc edx
  mov [edi+12], dx
  mov ebx, [k_task_state + eax*4]
  mov [edi+14], bl
  mov byte [edi+15], 3
  movzx ebx, byte [k_task_flags + eax]
  mov [edi+16], ebx
  mov ebx, [k_task_sysc + eax*4]
  mov [edi+20], ebx
  mov ebx, [k_task_msgs + eax*4]
  mov [edi+24], ebx
  mov ebx, [k_task_pd + eax*4]
  mov [edi+28], ebx
  mov ebx, [k_task_esp0 + eax*4]
  mov [edi+32], ebx
  ret

st_publish_slots:
  pushad
  xor ecx, ecx
  mov dword [k_task_count], 0
.loop:
  mov ebx, ecx
  imul ebx, ST_SLOT
  add ebx, ST_BLOCK + 0x28
  mov edi, ebx
  mov eax, ecx
  call task_record
  mov ebx, [k_task_state + ecx*4]
  test ebx, ebx
  jz .skip
  inc dword [k_task_count]
.skip:
  mov ebx, ecx
  imul ebx, ST_SLOT
  add ebx, ST_BLOCK + 0x28
  mov eax, [k_task_esp0 + ecx*4]
  mov [ebx+32], eax
  inc ecx
  cmp ecx, 8
  jb .loop
  mov eax, [k_task_count]
  mov [ST_BLOCK+8], eax
  mov eax, [k_cur]
  inc eax
  mov [ST_BLOCK+32], eax
  mov eax, [k_pg_free]
  mov [ST_BLOCK+36], eax
  mov [KB_INFOPAGE+4], eax
  mov eax, [k_kbd_drop]
  mov [ST_BLOCK+0x148], eax
  mov eax, [k_kbd_head]
  sub eax, [k_kbd_tail]
  mov [ST_BLOCK+0x14C], eax
  mov eax, [k_ticks]
  mov [KB_INFOPAGE+20], eax
  popad
  ret

; -> eax = index or -1
task_alloc:
  xor eax, eax
.loop:
  cmp dword [k_task_state + eax*4], TS_FREE
  je .found
  inc eax
  cmp eax, 8
  jb .loop
  mov eax, -1
  ret
.found:
  pushad
  mov dword [k_task_parent + eax*4], -1
  mov dword [k_task_cont + eax*4], 0
  mov dword [k_task_contarg + eax*4], 0
  mov dword [k_task_exit + eax*4], 0
  mov dword [k_task_sysc + eax*4], 0
  mov dword [k_task_msgs + eax*4], 0
  mov dword [k_task_wake + eax*4], 0
  mov dword [k_task_inhead + eax*4], 0
  mov dword [k_task_incount + eax*4], 0
  mov dword [k_task_frame + eax*4], 0
  mov dword [k_task_nframes + eax*4], 0
  mov byte [k_task_flags + eax], 0
  mov edi, eax
  imul edi, 12
  add edi, k_task_name
  xor ebx, ebx
  mov [edi], ebx
  mov [edi+4], ebx
  mov [edi+8], ebx
  popad
  ret

; eax = index. Frees frames, clears the slot, returns the index in eax.
; Only ever called for a slot other than the running one: the zombie's kernel
; stack, page directory and window table live in the static kernel pool and are
; reused by the next spawn, so nothing the caller stands on is unmapped here.
task_release:
  push ebx
  push edx
  push esi
  push edi
  mov [k_rel_slot], eax
  mov ebx, eax
  mov ecx, eax
  shl ecx, 12
  add ecx, KB_TASKWPT
  mov [k_rel_wpt], ecx
  xor edx, edx
  xor esi, esi
.pgloop:
  cmp edx, INFO_PAGE_IDX
  jae .pgdone
  mov eax, [k_rel_wpt]
  mov eax, [eax + edx*4]
  test eax, 1
  jz .pgnext
  and eax, 0xFFFFF000
  sub eax, FRAME_BASE
  jb .pgnext
  shr eax, 12
  call pg_mark_free
  inc esi
.pgnext:
  inc edx
  jmp .pgloop
.pgdone:
  add [k_pg_free], esi
  mov edi, [k_rel_wpt]
  xor eax, eax
  mov ecx, 1024
  rep stosd
  xor ecx, ecx
.orphan:
  cmp dword [k_task_parent + ecx*4], ebx
  jne .orphnext
  mov dword [k_task_parent + ecx*4], -1
.orphnext:
  inc ecx
  cmp ecx, 8
  jb .orphan
  mov dword [k_task_state + ebx*4], TS_FREE
  mov dword [k_task_frame + ebx*4], 0
  mov dword [k_task_nframes + ebx*4], 0
  mov dword [k_task_pd + ebx*4], 0
  mov dword [k_task_esp0 + ebx*4], 0
  mov dword [k_task_kstack + ebx*4], 0
  mov dword [k_task_exit + ebx*4], 0
  mov dword [k_task_cont + ebx*4], 0
  mov dword [k_task_contarg + ebx*4], 0
  mov dword [k_task_wake + ebx*4], 0
  mov dword [k_task_incount + ebx*4], 0
  mov dword [k_task_inhead + ebx*4], 0
  mov dword [k_task_parent + ebx*4], -1
  mov edi, ebx
  imul edi, 12
  add edi, k_task_name
  xor eax, eax
  mov [edi], eax
  mov [edi+4], eax
  mov [edi+8], eax
  mov eax, [k_rel_slot]
  pop edi
  pop esi
  pop edx
  pop ebx
  ret

; eax = waiter index, ebx = child index -> eax = exit status or -1
task_reap:
  cmp ebx, 0
  jl .none
  cmp ebx, 7
  jg .none
  cmp dword [k_task_state + ebx*4], TS_ZOMBIE
  jne .none
  mov eax, [k_task_exit + ebx*4]
  mov [k_reap_code], eax
  mov eax, ebx
  call task_release
  mov eax, [k_reap_code]
  ret
.none:
  mov eax, -1
  ret

; Reclaims the zombies no wait() can reach any more: the creator has moved on to
; a syscall that is not wait/task_info, or the creator itself is gone. A zombie a
; task is blocked on is left where it is, so its status still reaches that task.
zombie_reap:
  pushad
  mov dword [k_zom], 0
  mov dword [k_zrel], 0
.loop:
  mov ecx, [k_zom]
  cmp ecx, 8
  jae .out
  cmp dword [k_task_state + ecx*4], TS_ZOMBIE
  jne .next
  mov eax, [k_task_parent + ecx*4]
  cmp eax, [k_cur]
  je .claim
  cmp eax, -1
  jne .next
.claim:
  xor edx, edx
.claimloop:
  cmp dword [k_task_cont + edx*4], CN_WAIT
  jne .claimnext
  cmp dword [k_task_contarg + edx*4], ecx
  je .next
.claimnext:
  inc edx
  cmp edx, 8
  jb .claimloop
  mov eax, ecx
  call task_release
  inc dword [k_zrel]
.next:
  inc dword [k_zom]
  jmp .loop
.out:
  cmp dword [k_zrel], 0
  je .done
  call st_publish_slots
.done:
  popad
  ret

; pid (1-based) in eax -> ecx = index or -1
task_by_pid:
  dec eax
  js .bad
  cmp eax, 8
  jae .bad
  mov ecx, eax
  ret
.bad:
  mov ecx, -1
  ret

; the current task died: wake whoever waits for it
task_notify_exit:
  pushad
  mov edx, [k_cur]
  xor ecx, ecx
.loop:
  cmp dword [k_task_state + ecx*4], TS_BLOCK
  jne .next
  cmp dword [k_task_cont + ecx*4], CN_WAIT
  jne .next
  cmp dword [k_task_contarg + ecx*4], edx
  jne .next
  mov dword [k_task_state + ecx*4], TS_READY
.next:
  inc ecx
  cmp ecx, 8
  jb .loop
  popad
  ret

; ---------------------------------------------------------- user copies ---
; eax = user pointer -> eax = physical address, CF set when unmapped.
; Preserves ebx, edx, esi, edi. The window is PDE 4 of the current task.
u_phys:
  push ecx
  mov ecx, eax
  shr ecx, 22
  cmp ecx, 4
  jne .bad
  push ebx
  push ecx
  call .lookup
  test ebx, 1
  jz .grow
  jmp .have
.grow:
  push eax
  push edi
  push ecx
  call demand_page
  pop ecx
  pop edi
  pop eax
  test eax, eax
  jnz .badp
  call .lookup
  test ebx, 1
  jz .badp
.have:
  mov ecx, ebx
  and ecx, 5
  cmp ecx, 5
  jne .badp
  and ebx, 0xFFFFF000
  and eax, 0xFFF
  add eax, ebx
  pop ecx
  pop ebx
  pop ecx
  clc
  ret
.lookup:
  mov ebx, [k_curpd]
  mov ebx, [ebx + 16]
  mov ecx, ebx
  and ecx, 5
  cmp ecx, 5
  jne .badp
  and ebx, 0xFFFFF000
  mov ecx, eax
  shr ecx, 12
  and ecx, 0x3FF
  mov ebx, [ebx + ecx*4]
  ret
.badp:
  pop ecx
  pop ebx
.bad:
  pop ecx
  stc
  ret

; eax = user source, edi = kernel destination, ecx = length -> eax = 0 ok / 1 fault
kcopy_from_user:
  push ebx
  push ecx
  push edx
  push esi
  push edi
  mov ebx, eax
.chunk:
  test ecx, ecx
  jz .ok
  mov eax, ebx
  call u_phys
  jc .bad
  mov esi, eax
  mov edx, 0x1000
  mov eax, ebx
  and eax, 0xFFF
  sub edx, eax
  cmp edx, ecx
  jbe .take
  mov edx, ecx
.take:
  sub ecx, edx
  add ebx, edx
.byte:
  mov al, [esi]
  mov [edi], al
  inc esi
  inc edi
  dec edx
  jnz .byte
  jmp .chunk
.ok:
  xor eax, eax
  jmp .out
.bad:
  mov eax, 1
.out:
  pop edi
  pop esi
  pop edx
  pop ecx
  pop ebx
  ret

; eax = user destination, esi = kernel source, ecx = length -> eax = 0 ok / 1 fault
kcopy_to_user:
  push ebx
  push ecx
  push edx
  push esi
  push edi
  mov ebx, eax
.chunk:
  test ecx, ecx
  jz .ok
  mov eax, ebx
  call u_phys
  jc .bad
  mov edi, eax
  mov edx, 0x1000
  mov eax, ebx
  and eax, 0xFFF
  sub edx, eax
  cmp edx, ecx
  jbe .take
  mov edx, ecx
.take:
  sub ecx, edx
  add ebx, edx
.byte:
  mov al, [esi]
  mov [edi], al
  inc esi
  inc edi
  dec edx
  jnz .byte
  jmp .chunk
.ok:
  xor eax, eax
  jmp .out
.bad:
  mov eax, 1
.out:
  pop edi
  pop esi
  pop edx
  pop ecx
  pop ebx
  ret

; eax = user string, edi = kernel buffer, ecx = room (NUL terminated on exit)
kcopy_str_user:
  push ebx
  push ecx
  push edx
  mov ebx, ecx
  mov ecx, 0
.loop:
  cmp ecx, ebx
  jae .done
  push eax
  call u_phys
  jc .bad
  mov dl, [eax]
  pop eax
  test dl, dl
  jz .done
  mov [edi], dl
  inc edi
  inc ecx
  inc eax
  jmp .loop
.done:
  mov byte [edi], 0
  xor eax, eax
  jmp .out
.bad:
  pop eax
  mov byte [edi], 0
  mov eax, 1
.out:
  pop edx
  pop ecx
  pop ebx
  ret

; ------------------------------------------------------------------- ipc ---
; eax = destination index, esi = header (8 dwords), edi = payload,
; ecx = payload length, k_ipc_user = 1 when edi is a user pointer.
; -> eax = 0 ok, 2 inbox full / bad buffer
ipc_enqueue:
  push ebx
  push edx
  mov [k_ipc_dst], eax
  mov [k_ipc_hdr], esi
  mov [k_ipc_ptr], edi
  mov [k_ipc_len], ecx
  mov ebx, eax
  mov edx, [k_task_incount + ebx*4]
  cmp edx, SLOT_COUNT
  jae .full
  mov eax, [k_task_inhead + ebx*4]
  add eax, edx
  and eax, SLOT_COUNT-1
  imul eax, SLOT_SIZE
  mov edx, ebx
  imul edx, INBOX_SIZE
  add eax, edx
  add eax, k_inbox
  mov [k_ipc_slot], eax
  mov esi, [k_ipc_hdr]
  mov edi, eax
  mov ecx, 8
  rep movsd
  mov ecx, [k_ipc_len]
  test ecx, ecx
  jz .nopay
  mov edi, [k_ipc_slot]
  add edi, MSG_HDR
  cmp dword [k_ipc_user], 0
  je .kern
  mov eax, [k_ipc_ptr]
  call kcopy_from_user
  test eax, eax
  jnz .full
  jmp .nopay
.kern:
  mov esi, [k_ipc_ptr]
  rep movsb
.nopay:
  mov ebx, [k_ipc_dst]
  inc dword [k_task_incount + ebx*4]
  inc dword [k_task_msgs + ebx*4]
  inc dword [ST_BLOCK+16]
  cmp dword [k_task_state + ebx*4], TS_BLOCK
  jne .ok
  mov eax, [k_task_cont + ebx*4]
  cmp eax, CN_RECV
  je .wake
  cmp eax, CN_CALL
  je .wake
  jmp .ok
.wake:
  mov dword [k_task_state + ebx*4], TS_READY
.ok:
  xor eax, eax
  jmp .out
.full:
  mov eax, 2
.out:
  pop edx
  pop ebx
  ret

; eax = task index, ebx = user message buffer: dequeues one message into it
ipc_take:
  pushad
  mov [k_ipc_dst], eax
  mov [k_uptr], ebx
  mov edx, [k_task_inhead + eax*4]
  imul edx, SLOT_SIZE
  mov ecx, eax
  imul ecx, INBOX_SIZE
  add edx, ecx
  add edx, k_inbox
  mov [k_ipc_slot], edx
  mov eax, [k_uptr]
  mov esi, edx
  mov ecx, MSG_HDR
  call kcopy_to_user
  mov eax, [k_uptr]
  add eax, MSG_HDR
  mov [k_ipc_dptr], eax
  mov eax, [k_uptr]
  add eax, 0x10
  lea esi, [k_ipc_dptr]
  mov ecx, 4
  call kcopy_to_user
  mov edx, [k_ipc_slot]
  mov ecx, [edx+0x14]
  cmp ecx, 256
  jbe .len
  mov ecx, 256
.len:
  test ecx, ecx
  jz .advance
  mov eax, [k_uptr]
  add eax, MSG_HDR
  mov esi, [k_ipc_slot]
  add esi, MSG_HDR
  call kcopy_to_user
.advance:
  mov eax, [k_ipc_dst]
  mov edx, [k_task_inhead + eax*4]
  inc edx
  and edx, SLOT_COUNT-1
  mov [k_task_inhead + eax*4], edx
  dec dword [k_task_incount + eax*4]
  inc dword [ST_BLOCK+20]
  call kbd_drain
  popad
  ret

; ------------------------------------------------------------- scheduler ---
; -> eax = next ready index or -1
sched_pick:
  push ecx
  mov ecx, 8
  mov eax, [k_cur]
.loop:
  inc eax
  and eax, 7
  cmp dword [k_task_state + eax*4], TS_READY
  je .found
  dec ecx
  jnz .loop
  mov eax, -1
.found:
  pop ecx
  ret

; Blocking and death both land here with the frame pointer already in k_frame.
sched_away:
  call sched_pick
  cmp eax, -1
  je idle_loop
  jmp switch_to

idle_loop:
  mov dword [k_inidle], 1
  mov dword [k_cur], -1
.loop:
  sti
  hlt
  cli
  call sched_pick
  cmp eax, -1
  je .loop
  mov dword [k_inidle], 0
  jmp switch_to

; eax = task index, the outgoing ESP is already stored
switch_to:
  mov [k_target], eax
  mov ecx, [k_cur]
  cmp ecx, -1
  je .nostate
  cmp dword [k_task_state + ecx*4], TS_RUN
  jne .nostate
  mov dword [k_task_state + ecx*4], TS_READY
.nostate:
  mov eax, [k_target]
  mov [k_cur], eax
  mov dword [k_task_state + eax*4], TS_RUN
  mov ecx, [k_task_esp0 + eax*4]
  mov [KB_TSS+4], ecx
  mov ecx, [k_task_pd + eax*4]
  mov [k_curpd], ecx
  mov cr3, ecx
  mov esp, [k_task_kstack + eax*4]
  inc dword [ST_BLOCK+24]
  call finish_continuation
  popad
  add esp, 8
  iretd

; Completes a syscall that blocked before it produced its result.
finish_continuation:
  mov edx, esp
  add edx, 4
  mov eax, [k_cur]
  mov ecx, [k_task_cont + eax*4]
  test ecx, ecx
  jz .done
  mov dword [k_task_cont + eax*4], 0
  cmp ecx, CN_RECV
  je .msg
  cmp ecx, CN_CALL
  je .msg
  cmp ecx, CN_WAIT
  je .wait
  mov dword [edx+28], 0
  jmp .done
.msg:
  push edx
  mov eax, [k_cur]
  mov ebx, [k_task_contarg + eax*4]
  call ipc_take
  pop edx
  mov dword [edx+28], 0
  jmp .done
.wait:
  push edx
  mov eax, [k_cur]
  mov ebx, [k_task_contarg + eax*4]
  call task_reap
  pop edx
  mov [edx+28], eax
.done:
  ret

; Blocks the current task on its continuation fields, then switches away.
; The caller has already filled task_cont and task_contarg.
task_block_switch:
  mov eax, [k_cur]
  mov dword [k_task_state + eax*4], TS_BLOCK
  mov esp, [k_frame]
  mov [k_task_kstack + eax*4], esp
  call st_publish_slots
  jmp sched_away

sleep_wake:
  pushad
  xor ecx, ecx
.loop:
  cmp dword [k_task_state + ecx*4], TS_BLOCK
  jne .next
  cmp dword [k_task_cont + ecx*4], CN_SLEEP
  jne .next
  mov eax, [k_task_wake + ecx*4]
  cmp eax, [k_ticks]
  ja .next
  mov dword [k_task_state + ecx*4], TS_READY
  mov dword [k_task_cont + ecx*4], CN_NONE
.next:
  inc ecx
  cmp ecx, 8
  jb .loop
  popad
  ret

; ------------------------------------------------------------- interrupts --
irq0:
  push dword 0
  push dword 0x20
  pushad
  mov [k_frame], esp
  mov ebp, esp
  mov ebp, esp
  inc dword [k_ticks]
  inc dword [ST_BLOCK+4]
  call kbd_drain
  call sleep_wake
  call st_publish_slots
  mov eax, [ebp+44]
  and eax, 3
  jz .plain
  dec dword [k_quantum]
  jnz .plain
  mov dword [k_quantum], QUANTUM
  mov al, 0x20
  out 0x20, al
  mov eax, [k_cur]
  mov [k_task_kstack + eax*4], esp
  call sched_pick
  cmp eax, -1
  je .restore
  jmp switch_to
.restore:
  mov eax, [k_cur]
  mov esp, [k_task_kstack + eax*4]
.plain:
  mov al, 0x20
  out 0x20, al
  popad
  add esp, 8
  iretd

irq1:
  push dword 0
  push dword 0x21
  pushad
  mov [k_frame], esp
  mov ebp, esp
  in al, 0x60
  movzx ebx, al
  call kbd_push
  call kbd_drain
  mov al, 0x20
  out 0x20, al
  popad
  add esp, 8
  iretd

; ebx = scancode: the ring decouples typing speed from the console's mailbox
; and decode loop, so a key is never dropped just because CON was still drawing.
kbd_push:
  push eax
  push ecx
  push edx
  mov ecx, [k_kbd_head]
  mov edx, ecx
  sub edx, [k_kbd_tail]
  cmp edx, KBD_RING
  jb .room
  inc dword [k_kbd_drop]
  jmp .out
.room:
  and ecx, KBD_RING-1
  mov [k_kbd_buf + ecx], bl
  inc dword [k_kbd_head]
.out:
  pop edx
  pop ecx
  pop eax
  ret

; Moves queued scancodes into CON.SRV's mailbox until it is full; whatever does
; not fit stays in the ring for the next tick or the next dequeue.
kbd_drain:
  pushad
.loop:
  mov eax, [k_kbd_head]
  sub eax, [k_kbd_tail]
  jz .out
  mov eax, [k_con_pid]
  test eax, eax
  jz .out
  call task_by_pid
  cmp ecx, -1
  je .out
  mov [k_kbd_idx], ecx
  mov ecx, [k_kbd_tail]
  and ecx, KBD_RING-1
  movzx ebx, byte [k_kbd_buf + ecx]
  mov dword [k_hdr+0], KT_KEY
  mov [k_hdr+4], ebx
  mov dword [k_hdr+8], 0
  mov dword [k_hdr+0x0C], 0
  mov dword [k_hdr+0x10], 0
  mov dword [k_hdr+0x14], 0
  mov dword [k_hdr+0x18], 0
  mov dword [k_hdr+0x1C], 0
  mov esi, k_hdr
  mov eax, [k_kbd_idx]
  xor edi, edi
  xor ecx, ecx
  call ipc_enqueue
  test eax, eax
  jnz .out
  inc dword [k_kbd_tail]
  jmp .loop
.out:
  popad
  ret

; ----------------------------------------------------------------- faults --
isr_default:
  cli
  mov dword [k_ec_attr], 0x4F
  mov esi, s_unexpected
  call ec_puts
  mov eax, [k_ticks]
  call ec_dec
  hlt
  jmp $

exc_de:
  push dword 0
  push dword 0
  jmp exc_enter

exc_ud:
  push dword 0
  push dword 6
  jmp exc_enter

exc_df:
  push dword 8
  jmp exc_enter

exc_gp:
  push dword 13
  jmp exc_enter

exc_pf:
  push dword 14
  jmp exc_enter

exc_enter:
  pushad
  mov [k_frame], esp
  mov ebp, esp
  mov eax, [esp+44]
  and eax, 3
  jz panic_enter
  jmp fault_kill

fault_kill:
  cmp dword [ebp+32], 14
  jne .counted
  mov eax, [ebp+36]
  test eax, 1
  jnz .counted
  mov eax, cr2
  cmp eax, WIN_BASE
  jb .counted
  cmp eax, WIN_END
  jae .counted
  call demand_page
  test eax, eax
  jnz .counted
  mov eax, cr3
  mov cr3, eax
  mov esp, [k_frame]
  popad
  add esp, 8
  iretd
.counted:
  inc dword [ST_BLOCK+28]
  mov eax, [KB_INFOPAGE+24]
  inc eax
  mov [KB_INFOPAGE+24], eax
  call kb_reset
  mov esi, s_task_pre
  call kb_str
  mov eax, [k_cur]
  inc eax
  call kb_dec
  call kb_space
  mov eax, [k_cur]
  imul eax, 12
  add eax, k_task_name
  mov esi, eax
  call kb_str
  mov esi, s_task_mid
  call kb_str
  mov eax, [ebp+32]
  call fault_name
  mov esi, eax
  call kb_str
  mov esi, s_fault_at
  call kb_str
  mov eax, [ebp+40]
  call kb_hex
  mov esi, s_fault_addr
  call kb_str
  mov eax, cr2
  call kb_hex
  mov esi, s_fault_end
  call kb_str
  call kb_flush
  mov eax, [k_cur]
  mov dword [k_task_exit + eax*4], -1
  mov dword [k_task_state + eax*4], TS_ZOMBIE
  mov dword [k_task_cont + eax*4], CN_NONE
  call task_notify_exit
  call st_publish_slots
  mov esp, [k_frame]
  jmp sched_away

panic_enter:
  cli
  mov dword [k_ec_attr], 0x1F
  push esi
  push edi
  push ecx
  push eax
  mov edi, VGA_TEXT
  mov eax, 0x1F201F20
  mov ecx, 1000
  rep stosd
  pop eax
  pop ecx
  pop edi
  pop esi
  mov dword [k_ec_row], 1
  mov dword [k_ec_col], 0
  mov al, 0xC9
  call ec_putc
  mov ecx, 78
.rail:
  mov al, 0xCD
  call ec_putc
  dec ecx
  jnz .rail
  mov al, 0xBB
  call ec_putc
  mov ecx, 2
.sides:
  mov [k_ec_row], ecx
  mov dword [k_ec_col], 0
  mov al, 0xBA
  call ec_putc
  mov dword [k_ec_col], 79
  mov al, 0xBA
  call ec_putc
  inc ecx
  cmp ecx, 21
  jb .sides
  mov dword [k_ec_row], 21
  mov dword [k_ec_col], 0
  mov al, 0xC8
  call ec_putc
  mov ecx, 78
.rail2:
  mov al, 0xCD
  call ec_putc
  dec ecx
  jnz .rail2
  mov al, 0xBC
  call ec_putc
  mov dword [k_ec_row], 3
  mov dword [k_ec_col], 3
  mov esi, s_panic
  call ec_puts
  call pnl
  mov esi, s_panic_fault
  call ec_puts
  mov eax, [ebp+32]
  call fault_name
  mov esi, eax
  call ec_puts
  mov esi, s_fault_at
  call ec_puts
  mov eax, [ebp+40]
  call ec_hex
  mov esi, s_fault_addr
  call ec_puts
  mov eax, cr2
  call ec_hex
  call pnl
  mov esi, s_panic_cs
  call ec_puts
  mov eax, [ebp+44]
  call ec_hex
  mov esi, s_panic_err
  call ec_puts
  mov eax, [ebp+36]
  call ec_hex
  call pnl
  mov esi, s_panic_regs
  call ec_puts
  call pnl
  xor ecx, ecx
.regs:
  mov esi, s_reg_names
  add esi, ecx
  push ecx
  mov edi, 3
.nam:
  mov al, [esi]
  call ec_putc
  inc esi
  dec edi
  jnz .nam
  pop ecx
  mov al, '='
  call ec_putc
  mov eax, [ebp+ecx*4]
  call ec_hex
  mov al, ' '
  call ec_putc
  add ecx, 4
  cmp ecx, 32
  jb .regs
  call pnl
  mov esi, s_panic_halt
  call ec_puts
  cli
  hlt
  jmp $

pnl:
  mov dword [k_ec_col], 3
  mov eax, [k_ec_row]
  inc eax
  mov [k_ec_row], eax
  ret

fault_name:
  cmp eax, 14
  je .pf
  cmp eax, 13
  je .gp
  cmp eax, 6
  je .ud
  cmp eax, 8
  je .df
  cmp eax, 0
  je .de
  mov eax, s_f_other
  ret
.pf:
  mov eax, s_f_pf
  ret
.gp:
  mov eax, s_f_gp
  ret
.ud:
  mov eax, s_f_ud
  ret
.df:
  mov eax, s_f_df
  ret
.de:
  mov eax, s_f_de
  ret
; ==== HYN32 kernel part C: syscalls, kernel text, spawn over HYFS/ATA ====

; ---------------------------------------------------- kernel text lines ----
kb_reset:
  mov dword [k_pos], 0
  mov byte [k_line], 0
  ret

; al = character
kb_ch:
  mov edi, [k_pos]
  cmp edi, 120
  jae .out
  add edi, k_line
  mov [edi], al
  inc dword [k_pos]
  mov edi, [k_pos]
  add edi, k_line
  mov byte [edi], 0
.out:
  ret

kb_space:
  push eax
  mov al, ' '
  call kb_ch
  pop eax
  ret

; esi = NUL terminated source
kb_str:
  push eax
  push esi
.loop:
  mov al, [esi]
  test al, al
  jz .done
  call kb_ch
  inc esi
  jmp .loop
.done:
  pop esi
  pop eax
  ret

kb_hex:
  pushad
  mov ebx, eax
  mov al, '0'
  call kb_ch
  mov al, 'x'
  call kb_ch
  mov ecx, 8
.dig:
  rol ebx, 4
  mov eax, ebx
  and eax, 15
  cmp eax, 10
  jb .num
  add eax, 7
.num:
  add eax, 0x30
  call kb_ch
  dec ecx
  jnz .dig
  popad
  ret

kb_dec:
  pushad
  test eax, eax
  jnz .loop
  mov al, '0'
  call kb_ch
  popad
  ret
.loop:
  mov ebx, 10
  xor ecx, ecx
.dig:
  xor edx, edx
  div ebx
  push edx
  inc ecx
  test eax, eax
  jnz .dig
.out:
  pop eax
  add eax, 0x30
  call kb_ch
  dec ecx
  jnz .out
  popad
  ret

; Kernel log line: to CON.SRV as a LOG message once it exists, otherwise to the
; early console.
kb_flush:
  pushad
  mov eax, [k_con_pid]
  test eax, eax
  jz .early
  call task_by_pid
  cmp ecx, -1
  je .early
  mov esi, k_hdr
  mov dword [k_hdr+0], KT_LOG
  mov dword [k_hdr+4], 0
  mov dword [k_hdr+8], 0
  mov dword [k_hdr+0x0C], 0
  mov dword [k_hdr+0x10], 0
  mov eax, [k_pos]
  mov [k_hdr+0x14], eax
  mov dword [k_hdr+0x18], 0
  mov dword [k_hdr+0x1C], 0
  mov eax, ecx
  mov dword [k_ipc_user], 0
  mov edi, k_line
  mov ecx, [k_pos]
  call ipc_enqueue
  popad
  ret
.early:
  mov esi, k_line
  call ec_puts
  call ec_eol
  popad
  ret

klog_line:
  call kb_reset
  call kb_str
  call kb_flush
  ret

; ---------------------------------------------------------- syscall gate ---
int30:
  push dword 0
  push dword 0x30
  pushad
  mov [k_frame], esp
  mov ebp, esp
  mov ebp, esp
  inc dword [ST_BLOCK+12]
  mov eax, [k_cur]
  inc dword [k_task_sysc + eax*4]
  mov eax, [esp+28]
  cmp eax, 13
  ja .bad
  cmp eax, 7
  je .nozap
  cmp eax, 13
  je .nozap
  call zombie_reap
.nozap:
  mov eax, [esp+28]
  call sc_dispatch
  jmp .ret
.bad:
  mov eax, -1
.ret:
  mov [esp+28], eax
  popad
  add esp, 8
  iretd

sc_dispatch:
  cmp eax, 2
  je sc_recv
  cmp eax, 1
  je sc_send
  cmp eax, 3
  je sc_call
  cmp eax, 0
  je sc_exit
  cmp eax, 4
  je sc_yield
  cmp eax, 5
  je sc_ticks
  cmp eax, 6
  je sc_spawn
  cmp eax, 7
  je sc_wait
  cmp eax, 8
  je sc_getpid
  cmp eax, 9
  je sc_shutdown
  cmp eax, 10
  je sc_port_of
  cmp eax, 11
  je sc_klog
  cmp eax, 12
  je sc_sleep
  cmp eax, 13
  je sc_task_info
  mov eax, -1
  ret

sc_getpid:
  mov eax, [k_cur]
  inc eax
  ret

sc_ticks:
  mov eax, [k_ticks]
  imul eax, 10
  ret

sc_yield:
  call sched_pick
  cmp eax, -1
  je .none
  mov ecx, [k_cur]
  mov esp, [k_frame]
  mov [k_task_kstack + ecx*4], esp
  jmp switch_to
.none:
  xor eax, eax
  ret

sc_exit:
  mov eax, [k_cur]
  mov ecx, [ebp+16]
  mov [k_task_exit + eax*4], ecx
  mov dword [k_task_state + eax*4], TS_ZOMBIE
  mov dword [k_task_cont + eax*4], CN_NONE
  call task_notify_exit
  call st_publish_slots
  mov esp, [k_frame]
  jmp sched_away

sc_shutdown:
  call kb_reset
  mov esi, s_shutdown
  call kb_str
  call kb_flush
  cli
  hlt
  jmp $
  xor eax, eax
  ret

sc_sleep:
  mov ebx, [ebp+16]
  test ebx, ebx
  jz .zero
  mov eax, ebx
  xor edx, edx
  mov ebx, 10
  div ebx
  test eax, eax
  jnz .have
  inc eax
.have:
  add eax, [k_ticks]
  mov ecx, [k_cur]
  mov [k_task_wake + ecx*4], eax
  mov dword [k_task_cont + ecx*4], CN_SLEEP
  call task_block_switch
.zero:
  xor eax, eax
  ret

sc_klog:
  mov eax, [ebp+16]
  mov edi, k_line
  mov ecx, 100
  call kcopy_str_user
  test eax, eax
  jnz .bad
  mov eax, [k_line]
  ; kcopy_str_user copied bytes into k_line, keep the length
  mov esi, k_line
  mov edi, 0
  call kstr_len
  mov [k_pos], eax
  call kb_flush
  xor eax, eax
  ret
.bad:
  mov eax, -1
  ret

; esi = string -> eax = length
kstr_len:
  push esi
  xor eax, eax
.loop:
  cmp byte [esi], 0
  je .done
  inc esi
  inc eax
  jmp .loop
.done:
  pop esi
  ret

sc_send:
  mov eax, [ebp+16]
  call task_by_pid
  cmp ecx, -1
  je .bad
  mov [k_dst_idx], ecx
  mov eax, [ebp+24]
  mov edi, k_hdr
  mov ecx, MSG_HDR
  call kcopy_from_user
  test eax, eax
  jnz .bad
  mov ecx, [k_hdr+0x14]
  cmp ecx, 256
  ja .full
  mov edi, [k_hdr+0x10]
  test edi, edi
  jz .nopay
  test ecx, ecx
  jnz .go
.nopay:
  xor edi, edi
  xor ecx, ecx
.go:
  mov dword [k_ipc_user], 1
  mov eax, [k_dst_idx]
  lea esi, [k_hdr]
  call ipc_enqueue
  ret
.bad:
  mov eax, 1
  ret
.full:
  mov eax, 2
  ret

sc_call:
  mov eax, [ebp+16]
  call task_by_pid
  cmp ecx, -1
  je .bad
  mov [k_dst_idx], ecx
  mov eax, [ebp+24]
  mov edi, k_hdr
  mov ecx, MSG_HDR
  call kcopy_from_user
  test eax, eax
  jnz .bad
  mov ecx, [k_hdr+0x14]
  cmp ecx, 256
  ja .full
  mov edi, [k_hdr+0x10]
  test edi, edi
  jz .nopay
  test ecx, ecx
  jnz .go
.nopay:
  xor edi, edi
  xor ecx, ecx
.go:
  mov eax, [k_cur]
  inc eax
  mov [k_hdr+0x18], eax
  mov dword [k_ipc_user], 1
  mov eax, [k_dst_idx]
  lea esi, [k_hdr]
  call ipc_enqueue
  test eax, eax
  jnz .out
  mov eax, [k_cur]
  mov ecx, [ebp+20]
  mov dword [k_task_cont + eax*4], CN_CALL
  mov [k_task_contarg + eax*4], ecx
  call task_block_switch
.out:
  ret
.bad:
  mov eax, 1
  ret
.full:
  mov eax, 2
  ret

sc_recv:
  mov ebx, [ebp+16]
  test ebx, ebx
  jz .own
  mov eax, [k_cur]
  inc eax
  cmp ebx, eax
  jne .bad
.own:
  mov ecx, [ebp+24]
  mov eax, ecx
  call u_phys
  jc .bad
  mov ecx, [ebp+24]
  mov eax, [k_cur]
  cmp dword [k_task_incount + eax*4], 0
  je .block
  mov ebx, ecx
  call ipc_take
  xor eax, eax
  ret
.block:
  mov eax, [k_cur]
  mov dword [k_task_cont + eax*4], CN_RECV
  mov [k_task_contarg + eax*4], ecx
  call task_block_switch
.bad:
  mov eax, 1
  ret

sc_wait:
  mov eax, [ebp+16]
  call task_by_pid
  cmp ecx, -1
  je .bad
  mov ebx, ecx
  cmp ebx, [k_cur]
  je .bad
  cmp dword [k_task_state + ebx*4], TS_FREE
  je .bad
  cmp dword [k_task_state + ebx*4], TS_ZOMBIE
  jne .block
  mov eax, [k_task_exit + ebx*4]
  mov [k_reap_code], eax
  mov eax, ebx
  call task_release
  mov eax, [k_reap_code]
  call st_publish_slots
  ret
.block:
  mov eax, [k_cur]
  mov dword [k_task_cont + eax*4], CN_WAIT
  mov [k_task_contarg + eax*4], ebx
  call task_block_switch
.bad:
  mov eax, -1
  ret

sc_task_info:
  mov eax, [ebp+16]
  call task_by_pid
  cmp ecx, -1
  je .bad
  mov eax, ecx
  lea edi, [k_rec]
  call task_record
  mov eax, [ebp+24]
  lea esi, [k_rec]
  mov ecx, 36
  call kcopy_to_user
  test eax, eax
  jnz .bad
  xor eax, eax
  ret
.bad:
  mov eax, -1
  ret

sc_port_of:
  mov eax, [ebp+16]
  mov edi, k_scratch
  mov ecx, 12
  call kcopy_str_user
  test eax, eax
  jnz .bad
  mov esi, k_scratch
  call str_upper_name
  xor ecx, ecx
.loop:
  cmp dword [k_task_state + ecx*4], TS_FREE
  je .next
  mov edi, ecx
  imul edi, 12
  add edi, k_task_name
  mov eax, [k_stem]
  cmp eax, [edi]
  jne .next
  mov eax, [k_stem+4]
  cmp eax, [edi+4]
  jne .next
  mov eax, [k_stem+8]
  cmp eax, [edi+8]
  jne .next
  mov eax, ecx
  inc eax
  ret
.next:
  inc ecx
  cmp ecx, 8
  jb .loop
.bad:
  xor eax, eax
  ret

sc_spawn:
  mov eax, [ebp+16]
  mov edi, k_scratch
  mov ecx, 12
  call kcopy_str_user
  test eax, eax
  jnz .bad
  mov eax, [ebp+24]
  test eax, eax
  jz .noarg
  mov edi, k_arg
  mov ecx, 48
  call kcopy_str_user
  jmp .go
.noarg:
  mov byte [k_arg], 0
.go:
  mov esi, k_scratch
  call str_upper_name
  mov esi, k_name
  mov edi, k_arg
  call spawn_file
  ret
.bad:
  xor eax, eax
  ret

; ------------------------------------------------------------ name bytes ---
; esi = source: writes k_name (12 bytes, upper case, zero padded) and k_stem
; (the file name up to the dot, which is the service name).
str_upper_name:
  pushad
  mov edi, k_name
  mov ecx, 3
  xor eax, eax
.clr1:
  mov [edi], eax
  add edi, 4
  dec ecx
  jnz .clr1
  mov edi, k_stem
  mov ecx, 3
.clr2:
  mov [edi], eax
  add edi, 4
  dec ecx
  jnz .clr2
  mov edi, k_name
  mov ecx, 12
.cp:
  mov al, [esi]
  test al, al
  jz .stem
  dec ecx
  js .stem
  call up_byte
  mov [edi], al
  inc edi
  inc esi
  jmp .cp
.stem:
  mov esi, k_name
  mov edi, k_stem
  mov ecx, 12
.sloop:
  mov al, [esi]
  test al, al
  jz .done
  cmp al, '.'
  je .done
  mov [edi], al
  inc edi
  inc esi
  dec ecx
  jnz .sloop
.done:
  popad
  ret

; al = byte -> al upper cased
up_byte:
  cmp al, 'a'
  jb .out
  cmp al, 'z'
  ja .out
  sub al, 32
.out:
  ret

; --------------------------------------------------------------- spawn -----
; esi = 12-byte file name, edi = argument string; -> eax = pid or 0
spawn_name:
  mov edi, k_scratch
.cp:
  mov al, [esi]
  mov [edi], al
  inc esi
  inc edi
  test al, al
  jnz .cp
  mov esi, k_scratch
  call str_upper_name
  mov byte [k_arg], 0
  mov esi, k_name
  mov edi, k_arg
  jmp spawn_file

spawn_file:
  mov [k_sp_name], esi
  mov [k_sp_arg], edi
  mov [k_sp_esp], esp
  call hyfs_init
  mov esi, [k_sp_name]
  call hyfs_find
  jc .fail
  mov [k_sp_cluster], eax
  mov [k_sp_size], edx
  test edx, edx
  jz .fail
  mov eax, edx
  add eax, PAGE-1
  shr eax, 12
  mov [k_sp_pages], eax
  mov eax, WINDOW_PAGES-1
  mov [k_sp_need], eax
  mov [k_want], eax
  call pg_alloc_run
  cmp eax, -1
  je .fail
  mov [k_sp_fbase], eax
  call task_alloc
  cmp eax, -1
  je .nofree
  mov [k_sp_pid], eax
  call spawn_setup
  call st_publish_slots
  mov eax, [k_sp_esp]
  mov esp, eax
  mov eax, [k_sp_pid]
  add eax, 1
  ret
.nofree:
  mov eax, [k_sp_fbase]
  mov edx, [k_sp_need]
  call pg_free_run
.fail:
  mov eax, [k_sp_esp]
  mov esp, eax
  xor eax, eax
  ret

; eax = task index. Builds the page directory, loads the image, synthesises
; the first interrupt frame on the task's kernel stack.
spawn_setup:
  mov [k_sp_pid], eax
  mov [k_setup_esp], esp
  mov ebx, eax
  mov eax, ebx
  shl eax, 12
  add eax, KB_TASKPD
  mov [k_sp_pd], eax
  mov edi, eax
  xor eax, eax
  mov ecx, 1024
  rep stosd
  mov edi, [k_sp_pd]
  mov eax, KB_IDPT0
  or eax, 3
  mov [edi], eax
  add eax, PAGE
  mov [edi+4], eax
  add eax, PAGE
  mov [edi+8], eax
  add eax, PAGE
  mov [edi+12], eax
  mov esi, k_stem
  cmp byte [esi], 'C'
  jne .nocon
  cmp byte [esi+1], 'O'
  jne .nocon
  cmp byte [esi+2], 'N'
  jne .nocon
  cmp byte [esi+3], 0
  jne .nocon
  mov eax, KB_CONPT
  or eax, 7
  mov [edi], eax
.nocon:
  mov eax, [k_sp_pid]
  shl eax, 12
  add eax, KB_TASKWPT
  mov [k_sp_wpt], eax
  mov edi, eax
  xor eax, eax
  mov ecx, 1024
  rep stosd
  mov ecx, WINDOW_PAGES-1
  mov ebx, 0
  mov edx, [k_sp_fbase]
.map:
  mov eax, edx
  shl eax, 12
  add eax, FRAME_BASE
  or eax, 7
  mov edi, [k_sp_wpt]
  mov [edi + ebx*4], eax
  inc edx
  inc ebx
  dec ecx
  jnz .map
  mov eax, KB_INFOPAGE
  or eax, 5
  mov edi, [k_sp_wpt]
  mov [edi + INFO_PAGE_IDX*4], eax
  mov eax, [k_sp_wpt]
  or eax, 7
  mov edi, [k_sp_pd]
  mov [edi+16], eax
  ; zero the frames, then read the image into them
  mov eax, [k_sp_fbase]
  shl eax, 12
  add eax, FRAME_BASE
  mov edi, eax
  mov ecx, [k_sp_pages]
  shl ecx, 10
  xor eax, eax
  rep stosd
  mov eax, [k_sp_size]
  add eax, 511
  shr eax, 9
  mov ebx, eax
  mov eax, [k_sp_cluster]
  shl eax, 2
  mov edi, [k_sp_fbase]
  shl edi, 12
  add edi, FRAME_BASE
  call ata_read
  ; argument string at 0x010EF000
  mov esi, [k_sp_arg]
  mov edi, [k_sp_fbase]
  add edi, ARG_PAGE
  shl edi, 12
  add edi, FRAME_BASE
  mov ecx, 60
.cpa:
  mov al, [esi]
  mov [edi], al
  inc esi
  inc edi
  test al, al
  jz .cpad
  dec ecx
  jnz .cpa
  mov byte [edi], 0
.cpad:
  ; user stack page
  mov edi, [k_sp_fbase]
  add edi, STACK_PAGE
  shl edi, 12
  add edi, FRAME_BASE
  xor eax, eax
  mov ecx, 1024
  rep stosd
  ; task table
  mov eax, [k_sp_pid]
  mov ebx, eax
  imul ebx, 12
  add ebx, k_task_name
  mov esi, k_stem
  mov eax, [esi]
  mov [ebx], eax
  mov eax, [esi+4]
  mov [ebx+4], eax
  mov eax, [esi+8]
  mov [ebx+8], eax
  mov eax, [k_sp_pid]
  mov ebx, [k_sp_pd]
  mov [k_task_pd + eax*4], ebx
  mov ebx, [k_cur]
  mov [k_task_parent + eax*4], ebx
  mov ebx, eax
  shl ebx, 12
  add ebx, KB_TASKSTK
  add ebx, PAGE
  mov [k_task_esp0 + eax*4], ebx
  mov ebx, [k_sp_fbase]
  mov [k_task_frame + eax*4], ebx
  mov ebx, [k_sp_need]
  mov [k_task_nframes + eax*4], ebx
  mov byte [k_task_flags + eax], 0
  mov esi, k_stem
  cmp byte [esi], 'A'
  jne .noiopl
  cmp byte [esi+1], 'T'
  jne .noiopl
  cmp byte [esi+2], 'A'
  jne .noiopl
  mov byte [k_task_flags + eax], 1
.noiopl:
  mov dword [k_task_state + eax*4], TS_READY
  mov esi, k_stem
  cmp byte [esi], 'C'
  jne .setcon
  cmp byte [esi+1], 'O'
  jne .setcon
  cmp byte [esi+2], 'N'
  jne .setcon
  cmp byte [esi+3], 0
  jne .setcon
  mov ebx, eax
  inc ebx
  mov [k_con_pid], ebx
.setcon:
  ; first frame: push the iret image, then the register block
  mov esp, [k_task_esp0 + eax*4]
  push dword SEL_UDATA
  push dword WIN_STACKTOP
  mov ecx, 0x202
  cmp byte [k_task_flags + eax], 0
  je .efl
  mov ecx, 0x3202
.efl:
  push ecx
  push dword SEL_UCODE
  push dword WIN_BASE
  push dword 0
  push dword 0
  push dword 0
  push dword 0
  push dword 0
  push dword 0
  push dword 0
  push dword 0
  push dword WIN_ARG
  push dword 0
  mov [k_task_kstack + eax*4], esp
  mov [k_sp_pid], eax
  mov esp, [k_setup_esp]
  ret

; ------------------------------------------------------------- ATA / HYFS --
; eax = LBA, ebx = sector count, edi = destination (identity mapped)
ata_read:
  mov [k_ata_lba], eax
  mov [k_ata_cnt], ebx
  mov [k_ata_dest], edi
  mov dx, 0x1F2
  mov eax, [k_ata_cnt]
  out dx, al
  mov dx, 0x1F3
  mov eax, [k_ata_lba]
  out dx, al
  mov dx, 0x1F4
  mov eax, [k_ata_lba]
  shr eax, 8
  out dx, al
  mov dx, 0x1F5
  mov eax, [k_ata_lba]
  shr eax, 16
  out dx, al
  mov dx, 0x1F6
  mov eax, [k_ata_lba]
  shr eax, 24
  and eax, 0x0F
  or eax, 0xE0
  out dx, al
  call ata_wait
  mov dx, 0x1F7
  mov al, 0x20
  out dx, al
  mov edi, [k_ata_dest]
.sector:
  call ata_wait_drq
  mov dx, 0x1F0
  mov ecx, 256
  rep insw
  dec dword [k_ata_cnt]
  jnz .sector
  ret

ata_wait:
  push ecx
  mov ecx, 0x10000
.loop:
  mov dx, 0x1F7
  in al, dx
  test al, 0x80
  jz .done
  dec ecx
  jnz .loop
.done:
  pop ecx
  ret

ata_wait_drq:
  push ecx
  mov ecx, 0x10000
.loop:
  mov dx, 0x1F7
  in al, dx
  test al, 0x80
  jnz .next
  test al, 8
  jnz .done
  test al, 1
  jnz .done
.next:
  dec ecx
  jnz .loop
.done:
  pop ecx
  ret

hyfs_init:
  cmp dword [k_hyfs_ready], 0
  jne .done
  mov edi, k_hyfs_sb
  mov ecx, 128
  xor eax, eax
  rep stosd
  mov eax, 1
  mov ebx, 1
  mov edi, k_hyfs_sb
  call ata_read
  cmp byte [k_hyfs_sb], 'H'
  jne .done
  cmp byte [k_hyfs_sb+1], 'Y'
  jne .done
  mov eax, 2
  mov ebx, 8
  mov edi, k_hyfs_dir
  call ata_read
  mov dword [k_hyfs_ready], 1
.done:
  ret

; esi = 12-byte upper case name -> eax = first cluster, edx = size; CF when absent
hyfs_find:
  mov [k_find_name], esi
  xor ebx, ebx
.entry:
  mov eax, ebx
  imul eax, 32
  add eax, k_hyfs_dir
  cmp byte [eax], 0
  je .next
  mov esi, [k_find_name]
  mov ecx, [esi]
  cmp ecx, [eax]
  jne .next
  mov ecx, [esi+4]
  cmp ecx, [eax+4]
  jne .next
  mov ecx, [esi+8]
  cmp ecx, [eax+8]
  jne .next
  mov edx, [eax+0x10]
  mov eax, [eax+0x0C]
  clc
  ret
.next:
  inc ebx
  cmp ebx, 128
  jb .entry
  stc
  ret

; eax = faulting address -> eax = 0 when a zero frame was mapped
demand_page:
  mov [k_dem_addr], eax
  mov eax, [k_cur]
  cmp eax, -1
  je .fail
  mov eax, 1
  call pg_alloc_run
  cmp eax, -1
  je .fail
  mov [k_dem_frame], eax
  shl eax, 12
  add eax, FRAME_BASE
  mov edi, eax
  xor eax, eax
  mov ecx, 1024
  rep stosd
  mov eax, [k_dem_addr]
  shr eax, 12
  and eax, 0x3FF
  cmp eax, INFO_PAGE_IDX
  je .fail
  mov ecx, [k_cur]
  shl ecx, 12
  add ecx, KB_TASKWPT
  mov edx, [k_dem_frame]
  shl edx, 12
  add edx, FRAME_BASE
  or edx, 7
  mov [ecx + eax*4], edx
  xor eax, eax
  ret
.fail:
  mov eax, 1
  ret

; --------------------------------------------------------------- vectors ---
irq_unused:
  mov al, 0x20
  out 0x20, al
  iretd

; ------------------------------------------------------------------ text ---
s_banner:      db 'HYN32 microkernel 1.0 - ring0: paging frames tasks ipc traps', 0
s_e820:        db 'E820: ', 0
s_e820_tail:   db ' entries at 0x00009000', 0
s_desc:        db 'gdt 5+2 descriptors, idt 256 gates, 32-bit tss loaded', 0
s_pic:         db 'pic remapped to 0x20/0x28, pit 100 Hz, imr ', 0
s_page:        db 'paging on: identity 0-16 MB U/S=0, window 0x01000000-0x013FFFFF', 0
s_map:         db 'frame allocator 0x00200000-0x00FFFFFF, free frames ', 0
s_map_tail:    db ' of 3584', 0
s_start:       db 'starting ring-3 servers: con ata fs shell', 0
s_con_file:    db 'CON.SRV', 0
s_ata_file:    db 'ATA.SRV', 0
s_fs_file:     db 'FS.SRV', 0
s_shell_file:  db 'SHELL.SRV', 0
s_task_pre:    db 'TASK ', 0
s_task_mid:    db ': ', 0
s_fault_at:    db ' at ', 0
s_fault_addr:  db ' addr ', 0
s_fault_end:   db ', killed', 0
s_unexpected:  db 'unexpected interrupt, ticks ', 0
s_shutdown:    db 'shutdown requested', 0
s_panic:       db 'HYN32 KERNEL PANIC', 0
s_panic_fault: db 'fault ', 0
s_panic_cs:    db 'cs ', 0
s_panic_err:   db ' err ', 0
s_panic_regs:  db 'registers (edi esi ebp esp ebx edx ecx eax)', 0
s_panic_halt:  db 'system halted - reset the machine to restart', 0
s_reg_names:   db 'EDI ESI EBP ESP EBX EDX ECX EAX '
s_f_pf:        db '#PF', 0
s_f_gp:        db '#GP', 0
s_f_ud:        db '#UD', 0
s_f_df:        db '#DF', 0
s_f_de:        db '#DE', 0
s_f_other:     db '#EX', 0
rtc_regs:      db 0x00, 0x02, 0x04, 0x07, 0x08, 0x09

; ------------------------------------------------------------------- bss ---
k_boot_stack:  dd 0
k_boot_drive:  dd 0x80
k_e820_count:  dd 0
k_e820_addr:   dd 0x00009000
k_pic_mask:    dd 0
k_ec_row:      dd 0
k_ec_col:      dd 0
k_ec_attr:     dd 0x07
k_gdtr:        dd 0, 0
k_idtr:        dd 0, 0
k_cur:         dd -1
k_curpd:       dd 0
k_target:      dd -1
k_quantum:     dd QUANTUM
k_inidle:      dd 0
k_frame:       dd 0
k_ticks:       dd 0
k_task_count:  dd 0
k_pg_hint:     dd 0
k_pg_free:     dd FRAME_MAX
k_want:        dd 0
k_run:         dd 0
k_frames:      times 112 dd 0
k_dst:         dd 0
k_slot:        dd 0
k_pos:         dd 0
k_line:        times 128 db 0
k_hdr:         times 8 dd 0
k_rec:         times 32 db 0
k_dst_idx:     dd 0
k_ipc_dst:     dd 0
k_ipc_hdr:     dd 0
k_ipc_ptr:     dd 0
k_ipc_len:     dd 0
k_ipc_slot:    dd 0
k_ipc_user:    dd 0
k_ipc_dptr:    dd 0
k_uptr:        dd 0
k_reap_code:   dd 0
k_rel_slot:    dd 0
k_zom:         dd 0
k_zrel:        dd 0
k_kbd_idx:     dd 0
k_kbd_buf:     times KBD_RING db 0
k_kbd_head:    dd 0
k_kbd_tail:    dd 0
k_kbd_drop:    dd 0
k_dem_addr:   dd 0
k_dem_frame:  dd 0
k_rel_wpt:    dd 0
k_reg_scan:    dd 0
k_con_pid:     dd 0
k_name:        times 12 db 0
k_scratch:     times 16 db 0
k_stem:        times 12 db 0
k_arg:         times 64 db 0
k_find_name:   dd 0
k_sp_name:     dd 0
k_sp_arg:      dd 0
k_sp_esp:      dd 0
k_sp_pid:      dd 0
k_setup_esp:   dd 0
k_sp_cluster:  dd 0
k_sp_size:     dd 0
k_sp_pages:    dd 0
k_sp_need:     dd 0
k_sp_fbase:    dd 0
k_sp_pd:       dd 0
k_sp_wpt:      dd 0
k_ata_lba:     dd 0
k_ata_cnt:     dd 0
k_ata_dest:    dd 0
k_hyfs_ready:  dd 0
k_hyfs_sb:     times 512 db 0
k_hyfs_dir:    times 4096 db 0
k_task_state:  times 8 dd 0
k_task_parent: times 8 dd 0
k_task_pd:     times 8 dd 0
k_task_esp0:   times 8 dd 0
k_task_kstack: times 8 dd 0
k_task_sysc:   times 8 dd 0
k_task_msgs:   times 8 dd 0
k_task_exit:   times 8 dd 0
k_task_cont:   times 8 dd 0
k_task_contarg: times 8 dd 0
k_task_wake:   times 8 dd 0
k_task_inhead: times 8 dd 0
k_task_incount: times 8 dd 0
k_task_frame:  times 8 dd 0
k_task_nframes: times 8 dd 0
k_task_flags:  times 8 db 0
k_task_name:   times 96 db 0
k_inbox:       times INBOX_SIZE*8 db 0
`;

  var SERVER_PRELUDE = String.raw`
; ==== shared ring-3 prelude: message builder and syscall wrappers ====
bits 32
org 0x01000000
  jmp srv_start

MSG_T     equ 0
MSG_A0    equ 4
MSG_A1    equ 8
MSG_A2    equ 12
MSG_DPTR  equ 16
MSG_LEN   equ 20
MSG_REPLY equ 24
MSG_SEQ   equ 28
PAY       equ 32
INFO      equ 0x010FF000
WIN_ARG   equ 0x010EF000

msg:      times 288 db 0
rbuf:     times 288 db 0
sub:      times 288 db 0
subr:     times 288 db 0
scratch:  times 128 db 0

m_reset:
  mov dword [msg+MSG_LEN], 0
  mov dword [msg+MSG_DPTR], msg+PAY
  ret

p_ch:
  push ebx
  push edi
  mov edi, [msg+MSG_LEN]
  cmp edi, 256
  jae .out
  lea ebx, [msg+PAY]
  add ebx, edi
  mov [ebx], al
  inc edi
  mov [msg+MSG_LEN], edi
.out:
  pop edi
  pop ebx
  ret

p_str:
  push eax
  push esi
.loop:
  mov al, [esi]
  test al, al
  jz .done
  call p_ch
  inc esi
  jmp .loop
.done:
  pop esi
  pop eax
  ret

p_sp:
  push eax
  mov al, ' '
  call p_ch
  pop eax
  ret

p_crlf:
  push eax
  mov al, 13
  call p_ch
  mov al, 10
  call p_ch
  pop eax
  ret

p_dec:
  push eax
  push ebx
  push ecx
  push edx
  mov ebx, 10
  xor ecx, ecx
  test eax, eax
  jnz .loop
  mov al, '0'
  call p_ch
  jmp .done
.loop:
  xor edx, edx
  div ebx
  push edx
  inc ecx
  test eax, eax
  jnz .loop
.out:
  pop eax
  add eax, 0x30
  call p_ch
  dec ecx
  jnz .out
.done:
  pop edx
  pop ecx
  pop ebx
  pop eax
  ret

p_hex:
  push eax
  push ebx
  push ecx
  mov ebx, eax
  mov al, '0'
  call p_ch
  mov al, 'x'
  call p_ch
  mov ecx, 8
.dig:
  rol ebx, 4
  mov eax, ebx
  and eax, 15
  cmp eax, 10
  jb .num
  add eax, 7
.num:
  add eax, 0x30
  call p_ch
  dec ecx
  jnz .dig
  pop ecx
  pop ebx
  pop eax
  ret

s_len:
  push esi
  xor eax, eax
.loop:
  cmp byte [esi], 0
  je .done
  inc esi
  inc eax
  jmp .loop
.done:
  pop esi
  ret

s_up:
  cmp al, 'a'
  jb .out
  cmp al, 'z'
  ja .out
  sub al, 32
.out:
  ret

s_up12:
  push eax
  push ecx
  mov ecx, 12
.loop:
  mov al, [esi]
  call s_up
  mov [edi], al
  inc esi
  inc edi
  dec ecx
  jnz .loop
  pop ecx
  pop eax
  ret

x_send:
  mov ecx, msg
  mov eax, 1
  int 0x30
  ret

x_call:
  mov ecx, msg
  mov edx, subr
  mov eax, 3
  int 0x30
  ret

x_call_sub:
  mov ecx, sub
  mov edx, subr
  mov eax, 3
  int 0x30
  ret

x_recv:
  xor ebx, ebx
  mov ecx, rbuf
  mov eax, 2
  int 0x30
  ret

x_port:
  mov ebx, eax
  mov eax, 10
  int 0x30
  ret

srv_start:
`;

  var CON_SOURCE = String.raw`
; ==== CON.SRV: owns the VGA text screen, decodes set-1 scancodes ====
  jmp con_start

CVGA      equ 0x000B8000

con_attr:  dd 0x07
con_row:   dd 1
con_col:   dd 0
cur_x:     dd 0
cur_y:     dd 1
key_ascii: dd -1
key_scan:  dd 0
key_waiter: dd 0
cur_on:    dd 0
con_tmp:   dd 0

con_start:
  call con_screen
  mov dword [con_row], 1
  mov dword [con_col], 0
  mov dword [cur_x], 0
  mov dword [cur_y], 1
  mov dword [key_ascii], -1
.loop:
  call x_recv
  mov eax, [rbuf+MSG_T]
  cmp eax, 1
  je con_puts
  cmp eax, 2
  je con_line
  cmp eax, 3
  je con_cls
  cmp eax, 4
  je con_setattr
  cmp eax, 5
  je con_gotoxy
  cmp eax, 6
  je con_getkey
  cmp eax, 7
  je con_status
  cmp eax, 8
  je con_cursor
  cmp eax, 9
  je con_log
  cmp eax, 10
  je con_key
  jmp .loop

v_putc:
  push eax
  push ebx
  push edx
  movzx eax, al
  mov ebx, [con_row]
  cmp ebx, 23
  jb .okrow
  call v_scroll
  mov ebx, 22
.okrow:
  imul ebx, 80
  add ebx, [con_col]
  shl ebx, 1
  mov [CVGA + ebx], al
  mov dl, byte [con_attr]
  mov [CVGA + ebx + 1], dl
  inc dword [con_col]
  cmp dword [con_col], 80
  jb .done
  mov dword [con_col], 0
  inc dword [con_row]
  cmp dword [con_row], 23
  jb .done
  call v_scroll
  mov dword [con_row], 22
.done:
  pop edx
  pop ebx
  pop eax
  ret

v_scroll:
  pushad
  mov esi, CVGA + 320
  mov edi, CVGA + 160
  mov ecx, 21*40
  rep movsd
  mov ebx, [con_attr]
  and ebx, 0xFF
  shl ebx, 8
  or ebx, 0x20
  mov eax, ebx
  shl ebx, 16
  or eax, ebx
  mov edi, CVGA + 160*22
  mov ecx, 40
  rep stosd
  popad
  ret

v_write:
  push eax
  push ecx
  push esi
.loop:
  test ecx, ecx
  jz .done
  mov al, [esi]
  call v_putc
  inc esi
  dec ecx
  jmp .loop
.done:
  pop esi
  pop ecx
  pop eax
  ret

v_puts:
  push eax
  push esi
.loop:
  mov al, [esi]
  test al, al
  jz .done
  call v_putc
  inc esi
  jmp .loop
.done:
  pop esi
  pop eax
  ret

v_at:
  mov [con_row], eax
  mov [con_col], ebx
  ret

con_screen:
  pushad
  mov edi, CVGA
  mov eax, 0x07200720
  mov ecx, 1000
  rep stosd
  mov dword [con_attr], 0x1F
  xor eax, eax
  xor ebx, ebx
  call v_at
  mov esi, s_title
  call v_puts
  xor eax, eax
  mov ebx, 33
  call v_at
  mov esi, s_title2
  call v_puts
  mov eax, 23
  xor ebx, ebx
  call v_at
  mov esi, s_rail
  call v_puts
  mov eax, 24
  xor ebx, ebx
  call v_at
  mov esi, s_status
  call v_puts
  mov dword [con_attr], 0x07
  popad
  ret

v_payload:
  mov ecx, [rbuf+MSG_LEN]
  cmp ecx, 256
  jbe .len
  mov ecx, 256
.len:
  lea esi, [rbuf+PAY]
  call v_write
  ret

con_puts:
  call v_payload
  call cursor_draw
  jmp con_start.loop

con_line:
  call v_payload
  mov al, 13
  call v_putc
  mov al, 10
  call v_putc
  call cursor_draw
  jmp con_start.loop

con_cls:
  call con_screen
  mov dword [con_row], 1
  mov dword [con_col], 0
  mov dword [cur_x], 0
  mov dword [cur_y], 1
  call cursor_draw
  jmp con_start.loop

con_setattr:
  mov eax, [rbuf+MSG_A0]
  and eax, 0xFF
  mov [con_attr], eax
  jmp con_start.loop

con_gotoxy:
  mov eax, [rbuf+MSG_A0]
  mov ebx, eax
  shr eax, 8
  and eax, 0xFF
  and ebx, 0xFF
  cmp eax, 23
  jb .row
  mov eax, 22
.row:
  call v_at
  mov [cur_x], ebx
  mov [cur_y], eax
  call cursor_draw
  jmp con_start.loop

con_cursor:
  mov eax, [rbuf+MSG_A0]
  mov [cur_on], eax
  call cursor_draw
  jmp con_start.loop

con_status:
  pushad
  mov edi, CVGA + 160*24
  mov eax, 0x1F201F20
  mov ecx, 40
  rep stosd
  mov dword [con_attr], 0x1F
  mov eax, 24
  xor ebx, ebx
  call v_at
  call v_payload
  mov dword [con_attr], 0x07
  mov eax, [cur_y]
  mov ebx, [cur_x]
  call v_at
  popad
  jmp con_start.loop

con_log:
  mov dword [con_attr], 0x08
  call v_payload
  mov al, 13
  call v_putc
  mov al, 10
  call v_putc
  mov dword [con_attr], 0x07
  call cursor_draw
  jmp con_start.loop

con_getkey:
  mov eax, [rbuf+MSG_REPLY]
  cmp dword [key_ascii], -1
  jne .pending
  mov [key_waiter], eax
  jmp con_start.loop
.pending:
  mov [key_waiter], eax
  call key_reply
  jmp con_start.loop

con_key:
  mov eax, [rbuf+MSG_A0]
  test al, 0x80
  jnz con_start.loop
  movzx eax, al
  movzx eax, byte [scan_map + eax]
  test eax, eax
  jz con_start.loop
  mov [key_ascii], eax
  mov ecx, [rbuf+MSG_A0]
  mov [key_scan], ecx
  cmp dword [key_waiter], 0
  je con_start.loop
  call key_reply
  jmp con_start.loop

key_reply:
  pushad
  call m_reset
  mov dword [msg+MSG_T], 1
  mov eax, [key_ascii]
  cmp eax, -1
  jne .have
  xor eax, eax
.have:
  mov [msg+MSG_A0], eax
  mov eax, [key_scan]
  mov [msg+MSG_A1], eax
  mov dword [key_ascii], -1
  mov ebx, [key_waiter]
  mov dword [key_waiter], 0
  test ebx, ebx
  jz .out
  call x_send
.out:
  popad
  ret

cursor_draw:
  pushad
  mov eax, [cur_y]
  mov ebx, [cur_x]
  imul eax, 80
  add eax, ebx
  shl eax, 1
  add eax, CVGA
  mov edi, eax
  mov byte [edi], 0x20
  mov eax, 0x07
  cmp dword [cur_on], 0
  je .plain
  mov eax, 0x70
.plain:
  mov [edi+1], al
  popad
  ret

s_title:  db ' HYN32 32-bit microkernel console                                      ', 0
s_title2: db 'ring0: paging frames tasks ipc traps   ring3: con ata fs shell        ', 0
s_rail:   db 196,196,196,196,196,196,196,196,196,196,196,196,196,196,196,196,196,196,196,196,196,196,196,196,196,196,196,196,196,196,196,196,196,196,196,196,196,196,196,196,196,196,196,196,196,196,196,196,196,196,196,196,196,196,196,196,196,196,196,196,196,196,196,196,196,196,196,196,196,196,196,196,196,196,196,196,196,196,196,196, 0
s_status: db 'CON ATA FS SHELL  ring 3  PIT 100 Hz                                      ', 0

scan_map: db 0,0,'1','2','3','4','5','6','7','8','9','0','-','=',8,9
         db 'q','w','e','r','t','y','u','i','o','p','[',']',13,0
         db 'a','s','d','f','g','h','j','k','l',';',39,96,0,92
         db 'z','x','c','v','b','n','m',',','.','/',0,0,0,' ',0,0
         db 0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0
         db 0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0
         db 0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0
         db 0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0
`;

  var ATA_SOURCE = String.raw`
; ==== ATA.SRV: LBA28 PIO on 0x1F0-0x1F7 (kernel grants IOPL 3) ====
  jmp ata_start

ata_buf:   times 512 db 0
ata_lba:   dd 0
ata_half:  dd 0

ata_start:
.loop:
  call x_recv
  mov eax, [rbuf+MSG_T]
  cmp eax, 1
  je ata_cmd_read
  cmp eax, 2
  je ata_cmd_write
  cmp eax, 3
  je ata_cmd_identify
  jmp .loop

; eax = lba, reads one sector into ata_buf
ata_sector_read:
  mov [ata_lba], eax
  mov dx, 0x1F2
  mov al, 1
  out dx, al
  mov dx, 0x1F3
  mov eax, [ata_lba]
  out dx, al
  mov dx, 0x1F4
  mov eax, [ata_lba]
  shr eax, 8
  out dx, al
  mov dx, 0x1F5
  mov eax, [ata_lba]
  shr eax, 16
  out dx, al
  mov dx, 0x1F6
  mov eax, [ata_lba]
  shr eax, 24
  and eax, 0x0F
  or eax, 0xE0
  out dx, al
  call ata_wait
  mov dx, 0x1F7
  mov al, 0x20
  out dx, al
  call ata_wait_drq
  mov dx, 0x1F0
  mov edi, ata_buf
  mov ecx, 256
  rep insw
  ret

; eax = lba, writes ata_buf into one sector
ata_sector_write:
  mov [ata_lba], eax
  mov dx, 0x1F2
  mov al, 1
  out dx, al
  mov dx, 0x1F3
  mov eax, [ata_lba]
  out dx, al
  mov dx, 0x1F4
  mov eax, [ata_lba]
  shr eax, 8
  out dx, al
  mov dx, 0x1F5
  mov eax, [ata_lba]
  shr eax, 16
  out dx, al
  mov dx, 0x1F6
  mov eax, [ata_lba]
  shr eax, 24
  and eax, 0x0F
  or eax, 0xE0
  out dx, al
  call ata_wait
  mov dx, 0x1F7
  mov al, 0x30
  out dx, al
  call ata_wait_drq
  mov dx, 0x1F0
  mov esi, ata_buf
  mov ecx, 256
  rep outsw
  call ata_wait
  ret

ata_wait:
  push ecx
  mov ecx, 0x100000
.loop:
  mov dx, 0x1F7
  in al, dx
  test al, 0x80
  jz .done
  dec ecx
  jnz .loop
.done:
  pop ecx
  ret

ata_wait_drq:
  push ecx
  mov ecx, 0x100000
.loop:
  mov dx, 0x1F7
  in al, dx
  test al, 0x80
  jnz .next
  test al, 8
  jnz .done
  test al, 1
  jnz .done
.next:
  dec ecx
  jnz .loop
.done:
  pop ecx
  ret

ata_cmd_read:
  mov eax, [rbuf+MSG_A0]
  call ata_sector_read
  call m_reset
  mov dword [msg+MSG_T], 1
  mov dword [msg+MSG_A0], 0
  mov eax, [rbuf+MSG_A1]
  shl eax, 8
  mov esi, ata_buf
  add esi, eax
  mov ecx, 256
.copy:
  mov al, [esi]
  call p_ch
  inc esi
  dec ecx
  jnz .copy
  mov ebx, [rbuf+MSG_REPLY]
  call x_send
  jmp ata_start.loop

ata_cmd_write:
  mov eax, [rbuf+MSG_A0]
  call ata_sector_read
  mov eax, [rbuf+MSG_A1]
  shl eax, 8
  mov edi, ata_buf
  add edi, eax
  lea esi, [rbuf+PAY]
  mov ecx, 256
.copy:
  mov al, [esi]
  mov [edi], al
  inc esi
  inc edi
  dec ecx
  jnz .copy
  mov eax, [rbuf+MSG_A0]
  call ata_sector_write
  call m_reset
  mov dword [msg+MSG_T], 1
  mov dword [msg+MSG_A0], 0
  mov ebx, [rbuf+MSG_REPLY]
  call x_send
  jmp ata_start.loop

ata_cmd_identify:
  mov dx, 0x1F6
  mov al, 0xE0
  out dx, al
  mov dx, 0x1F2
  xor al, al
  out dx, al
  call ata_wait
  mov dx, 0x1F7
  mov al, 0xEC
  out dx, al
  call ata_wait_drq
  mov dx, 0x1F0
  mov edi, ata_buf
  mov ecx, 256
  rep insw
  call m_reset
  mov dword [msg+MSG_T], 1
  mov dword [msg+MSG_A0], 0
  mov esi, ata_buf
  mov ecx, 256
.copy:
  mov al, [esi]
  call p_ch
  inc esi
  dec ecx
  jnz .copy
  mov ebx, [rbuf+MSG_REPLY]
  call x_send
  jmp ata_start.loop
`;

  var FS_SOURCE = String.raw`
; ==== FS.SRV: HYFS on top of ATA.SRV messages ====
  jmp fs_start

fs_sb:     times 512 db 0
fs_dir:    times 4096 db 0
fs_sec:    times 512 db 0
fs_ata:    dd 0
fs_lba:    dd 0
fs_dest:   dd 0
fs_idx:    dd 0

fs_start:
  lea eax, [s_ata_name]
  call x_port
  mov [fs_ata], eax
  ; superblock: LBA 1
  mov eax, 1
  xor ebx, ebx
  lea edi, [fs_sb]
  call fs_half
  mov eax, 1
  mov ebx, 1
  lea edi, [fs_sb+256]
  call fs_half
  ; directory: LBA 2..9, two halves each
  mov dword [fs_idx], 0
.dirloop:
  mov eax, [fs_idx]
  mov ebx, eax
  shr eax, 1
  add eax, 2
  and ebx, 1
  lea edi, [fs_dir]
  mov ecx, [fs_idx]
  shl ecx, 8
  add edi, ecx
  call fs_half
  inc dword [fs_idx]
  cmp dword [fs_idx], 16
  jb .dirloop
.loop:
  call x_recv
  mov eax, [rbuf+MSG_T]
  cmp eax, 1
  je fs_dir_cmd
  cmp eax, 2
  je fs_open
  cmp eax, 3
  je fs_read
  cmp eax, 5
  je fs_close
  cmp eax, 6
  je fs_delete
  call fs_err
  jmp .loop

; eax = lba, ebx = half, edi = destination (256 bytes)
fs_half:
  mov [fs_lba], eax
  mov [fs_dest], edi
  mov dword [sub+MSG_T], 1
  mov eax, [fs_lba]
  mov [sub+MSG_A0], eax
  mov [sub+MSG_A1], ebx
  mov dword [sub+MSG_LEN], 0
  mov dword [sub+MSG_DPTR], sub+PAY
  mov ebx, [fs_ata]
  call x_call_sub
  mov edi, [fs_dest]
  lea esi, [subr+PAY]
  mov ecx, 256
.cp:
  mov al, [esi]
  mov [edi], al
  inc esi
  inc edi
  dec ecx
  jnz .cp
  ret

fs_err:
  call m_reset
  mov dword [msg+MSG_T], 1
  mov dword [msg+MSG_A0], -1
  mov ebx, [rbuf+MSG_REPLY]
  call x_send
  ret

; finds the 12-byte name at esi -> eax = entry address or 0
fs_find:
  xor ecx, ecx
.next:
  mov eax, ecx
  imul eax, 32
  add eax, fs_dir
  cmp byte [eax], 0
  je .skip
  push ecx
  mov edx, [esi]
  cmp edx, [eax]
  jne .no
  mov edx, [esi+4]
  cmp edx, [eax+4]
  jne .no
  mov edx, [esi+8]
  cmp edx, [eax+8]
  jne .no
  pop ecx
  ret
.no:
  pop ecx
.skip:
  inc ecx
  cmp ecx, 128
  jb .next
  xor eax, eax
  ret

fs_dir_cmd:
  call m_reset
  mov dword [msg+MSG_T], 1
  xor ecx, ecx
.entry:
  mov eax, ecx
  imul eax, 32
  add eax, fs_dir
  cmp byte [eax], 0
  je .next
  push eax
  push ecx
  mov esi, eax
  mov ecx, 12
.name:
  mov al, [esi]
  test al, al
  jz .pad
  call p_ch
  inc esi
  dec ecx
  jnz .name
.pad:
  pop ecx
  pop eax
  push eax
  push ecx
  ; pad the name field to 13 columns
  mov esi, eax
  xor ecx, ecx
.cnt:
  cmp ecx, 12
  jae .sp
  cmp byte [esi+ecx], 0
  je .sp
  inc ecx
  jmp .cnt
.sp:
  mov al, 13
  sub eax, ecx
  mov ecx, eax
.sp2:
  test ecx, ecx
  jle .size
  push ecx
  mov al, ' '
  call p_ch
  pop ecx
  dec ecx
  jmp .sp2
.size:
  pop ecx
  pop eax
  push eax
  push ecx
  mov eax, [eax+0x10]
  call p_dec
  call p_crlf
  pop ecx
  pop eax
.next:
  inc ecx
  cmp ecx, 128
  jb .entry
  mov ebx, [rbuf+MSG_REPLY]
  call x_send
  jmp fs_start.loop

fs_open:
  lea esi, [rbuf+PAY]
  call fs_find
  test eax, eax
  jz .bad
  mov edx, eax
  ; handle = entry index + 1
  mov eax, edx
  sub eax, fs_dir
  xor edx, edx
  mov ecx, 32
  div ecx
  inc eax
  push eax
  call m_reset
  pop eax
  mov dword [msg+MSG_T], 1
  mov [msg+MSG_A0], eax
  mov ecx, [rbuf+PAY]
  ; size from the entry
  mov ebx, eax
  dec ebx
  imul ebx, 32
  add ebx, fs_dir
  mov ecx, [ebx+0x10]
  mov [msg+MSG_A1], ecx
  mov ebx, [rbuf+MSG_REPLY]
  call x_send
  jmp fs_start.loop
.bad:
  call m_reset
  mov dword [msg+MSG_T], 1
  mov dword [msg+MSG_A0], 0
  mov ebx, [rbuf+MSG_REPLY]
  call x_send
  jmp fs_start.loop

fs_read:
  mov eax, [rbuf+MSG_A0]
  dec eax
  imul eax, 32
  add eax, fs_dir
  mov [fs_idx], eax
  mov ecx, [rbuf+MSG_A1]
  mov edx, [eax+0x10]
  cmp ecx, edx
  jae .empty
  ; bytes = min(len, 256, size - offset)
  mov ebx, [rbuf+MSG_A2]
  test ebx, ebx
  jnz .have
  mov ebx, 256
.have:
  cmp ebx, 256
  jbe .len
  mov ebx, 256
.len:
  mov eax, edx
  sub eax, ecx
  cmp ebx, eax
  jbe .clamp
  mov ebx, eax
.clamp:
  ; lba = cluster*4 + (offset >> 9); half = (offset>>8)&1
  mov [fs_lba], ecx
  mov eax, [fs_idx]
  mov eax, [eax+0x0C]
  shl eax, 2
  mov edx, ecx
  shr edx, 9
  add eax, edx
  mov edx, ecx
  shr edx, 8
  and edx, 1
  mov [fs_idx], ebx
  lea edi, [fs_sec]
  mov ebx, edx
  call fs_half
  ; copy from fs_sec + (offset & 255)
  mov ecx, [fs_lba]
  and ecx, 255
  lea esi, [fs_sec]
  add esi, ecx
  mov ecx, [fs_idx]
  ; clamp to the rest of the half
  mov eax, [fs_lba]
  and eax, 255
  mov edx, 256
  sub edx, eax
  cmp ecx, edx
  jbe .go
  mov ecx, edx
.go:
  mov [fs_idx], ecx
  call m_reset
  mov dword [msg+MSG_T], 1
  mov eax, [fs_idx]
  mov [msg+MSG_A0], eax
  push ecx
.cp:
  mov al, [esi]
  call p_ch
  inc esi
  dec ecx
  jnz .cp
  pop ecx
  mov ebx, [rbuf+MSG_REPLY]
  call x_send
  jmp fs_start.loop
.empty:
  call m_reset
  mov dword [msg+MSG_T], 1
  mov dword [msg+MSG_A0], 0
  mov ebx, [rbuf+MSG_REPLY]
  call x_send
  jmp fs_start.loop

fs_close:
  call m_reset
  mov dword [msg+MSG_T], 1
  mov dword [msg+MSG_A0], 0
  mov ebx, [rbuf+MSG_REPLY]
  call x_send
  jmp fs_start.loop

fs_delete:
  lea esi, [rbuf+PAY]
  call fs_find
  test eax, eax
  jz .bad
  mov byte [eax], 0
  ; rewrite both halves of the directory sector that holds the entry
  mov ebx, eax
  sub ebx, fs_dir
  and ebx, 0xFFFFFE00
  mov [fs_idx], ebx
  mov eax, ebx
  shr eax, 9
  add eax, 2
  mov [fs_lba], eax
  ; half 0
  mov dword [sub+MSG_T], 2
  mov eax, [fs_lba]
  mov [sub+MSG_A0], eax
  mov dword [sub+MSG_A1], 0
  mov dword [sub+MSG_LEN], 256
  mov dword [sub+MSG_DPTR], sub+PAY
  lea esi, [fs_dir]
  add esi, [fs_idx]
  lea edi, [sub+PAY]
  mov ecx, 256
.c0:
  mov al, [esi]
  mov [edi], al
  inc esi
  inc edi
  dec ecx
  jnz .c0
  mov ebx, [fs_ata]
  call x_call_sub
  ; half 1
  mov dword [sub+MSG_T], 2
  mov eax, [fs_lba]
  mov [sub+MSG_A0], eax
  mov dword [sub+MSG_A1], 1
  mov dword [sub+MSG_LEN], 256
  mov dword [sub+MSG_DPTR], sub+PAY
  lea esi, [fs_dir]
  add esi, [fs_idx]
  add esi, 256
  lea edi, [sub+PAY]
  mov ecx, 256
.c1:
  mov al, [esi]
  mov [edi], al
  inc esi
  inc edi
  dec ecx
  jnz .c1
  mov ebx, [fs_ata]
  call x_call_sub
  call m_reset
  mov dword [msg+MSG_T], 1
  mov dword [msg+MSG_A0], 0
  mov ebx, [rbuf+MSG_REPLY]
  call x_send
  jmp fs_start.loop
.bad:
  call m_reset
  mov dword [msg+MSG_T], 1
  mov dword [msg+MSG_A0], 1
  mov ebx, [rbuf+MSG_REPLY]
  call x_send
  jmp fs_start.loop

s_ata_name: db 'ata', 0
`;

  var SHELL_SOURCE = String.raw`
; ==== SHELL.SRV: DOS style command interpreter ====
  jmp sh_start

sh_pid_con: dd 0
sh_pid_fs:  dd 0
sh_len:     dd 0
sh_cmd:     times 8 db 0
sh_args:    times 64 db 0
sh_name:    times 16 db 0
sh_nbuf:    times 24 db 0
sh_line:    times 80 db 0
sh_tbuf:    times 48 db 0
sh_handle:  dd 0
sh_size:    dd 0
sh_off:     dd 0
sh_pid:     dd 0
sh_cnt:     dd 0

CMD_HELP equ 0x504C4548
CMD_DIR  equ 0x20524944
CMD_TYPE equ 0x45505954
CMD_RUN  equ 0x204E5552
CMD_DEL  equ 0x204C4544
CMD_CLS  equ 0x20534C43
CMD_VER  equ 0x20524556
CMD_MEM  equ 0x204D454D
CMD_TASK equ 0x4B534154
CMD_TIME equ 0x454D4954
CMD_DATE equ 0x45544144
CMD_PS   equ 0x20205350
CMD_ECHO equ 0x4F484345
CMD_REBO equ 0x4F424552
CMD_HALT equ 0x544C4148

sh_start:
  lea eax, [s_con]
  call x_port
  mov [sh_pid_con], eax
  lea eax, [s_fs]
  call x_port
  mov [sh_pid_fs], eax
  mov esi, s_boot
  call sh_emit
.main:
  mov esi, s_prompt
  call sh_puts
  call sh_readline
  call sh_parse
  call sh_dispatch
  jmp .main

; ---- output ----
; esi = bytes, ecx = length
sh_put:
  push eax
  push ebx
  push ecx
  push esi
  call m_reset
  mov dword [msg+MSG_T], 1
.cp:
  test ecx, ecx
  jz .send
  mov al, [esi]
  call p_ch
  inc esi
  dec ecx
  jmp .cp
.send:
  mov ebx, [sh_pid_con]
  call x_send
  pop esi
  pop ecx
  pop ebx
  pop eax
  ret

; esi = zero terminated
sh_puts:
  push ecx
  push esi
  call s_len
  mov ecx, eax
  call sh_put
  pop esi
  pop ecx
  ret

; esi = zero terminated, then CRLF
sh_emit:
  push esi
  call sh_puts
  mov esi, s_crlf
  call sh_puts
  pop esi
  ret

; ---- input ----
sh_readline:
  mov dword [sh_len], 0
  mov byte [sh_line], 0
.loop:
  call m_reset
  mov dword [msg+MSG_T], 6
  mov ebx, [sh_pid_con]
  call x_call
  mov eax, [subr+MSG_A0]
  cmp eax, 13
  je .enter
  cmp eax, 8
  je .back
  cmp eax, 32
  jb .loop
  cmp eax, 126
  ja .loop
  mov ecx, [sh_len]
  cmp ecx, 70
  jae .loop
  lea edi, [sh_line]
  add edi, ecx
  mov [edi], al
  inc ecx
  mov [sh_len], ecx
  mov byte [edi+1], 0
  call m_reset
  mov dword [msg+MSG_T], 1
  call p_ch
  mov ebx, [sh_pid_con]
  call x_send
  jmp .loop
.back:
  mov ecx, [sh_len]
  test ecx, ecx
  jz .loop
  dec ecx
  mov [sh_len], ecx
  lea edi, [sh_line]
  add edi, ecx
  mov byte [edi], 0
  call m_reset
  mov dword [msg+MSG_T], 1
  mov al, 8
  call p_ch
  mov al, ' '
  call p_ch
  mov al, 8
  call p_ch
  mov ebx, [sh_pid_con]
  call x_send
  jmp .loop
.enter:
  lea edi, [sh_line]
  mov ecx, [sh_len]
  add edi, ecx
  mov byte [edi], 0
  call m_reset
  mov dword [msg+MSG_T], 2
  mov dword [msg+MSG_LEN], 0
  mov ebx, [sh_pid_con]
  call x_send
  ret

; splits sh_line into sh_cmd (4 upper case, space padded) and sh_args
sh_parse:
  lea esi, [sh_line]
.skip:
  mov al, [esi]
  cmp al, ' '
  jne .tok
  inc esi
  jmp .skip
.tok:
  mov dword [sh_cmd], 0x20202020
  xor ecx, ecx
.cp:
  mov al, [esi]
  test al, al
  jz .args
  cmp al, ' '
  je .args
  cmp ecx, 4
  jae .adv
  call s_up
  lea edi, [sh_cmd]
  add edi, ecx
  mov [edi], al
.adv:
  inc esi
  inc ecx
  jmp .cp
.args:
  lea edi, [sh_args]
  mov byte [sh_args], 0
.sp:
  mov al, [esi]
  cmp al, ' '
  jne .cp2
  inc esi
  jmp .sp
.cp2:
  mov ecx, 48
.acc:
  mov al, [esi]
  mov [edi], al
  test al, al
  jz .done
  inc esi
  inc edi
  dec ecx
  jnz .acc
  mov byte [edi], 0
.done:
  ret

sh_dispatch:
  mov eax, [sh_cmd]
  cmp eax, 0x20202020
  je .done
  cmp eax, CMD_HELP
  je sh_help
  cmp eax, CMD_DIR
  je sh_dir
  cmp eax, CMD_TYPE
  je sh_type
  cmp eax, CMD_RUN
  je sh_run
  cmp eax, CMD_DEL
  je sh_del
  cmp eax, CMD_CLS
  je sh_cls
  cmp eax, CMD_VER
  je sh_ver
  cmp eax, CMD_MEM
  je sh_mem
  cmp eax, CMD_TASK
  je sh_tasks
  cmp eax, CMD_PS
  je sh_tasks
  cmp eax, CMD_TIME
  je sh_time
  cmp eax, CMD_DATE
  je sh_date
  cmp eax, CMD_ECHO
  je sh_echo
  cmp eax, CMD_REBO
  je sh_reboot
  cmp eax, CMD_HALT
  je sh_reboot
  mov esi, s_badcmd
  call sh_emit
.done:
  ret

; ---- helpers ----
; eax -> decimal string in sh_nbuf
n_dec:
  pushad
  lea edi, [sh_nbuf]
  cmp eax, -1
  jne .go
  mov byte [edi], '-'
  mov byte [edi+1], '1'
  mov byte [edi+2], 0
  popad
  ret
.go:
  mov ebx, 10
  xor ecx, ecx
  test eax, eax
  jnz .loop
  mov byte [edi], '0'
  mov byte [edi+1], 0
  popad
  ret
.loop:
  xor edx, edx
  div ebx
  push edx
  inc ecx
  test eax, eax
  jnz .loop
.out:
  pop eax
  add eax, 0x30
  mov [edi], al
  inc edi
  dec ecx
  jnz .out
  mov byte [edi], 0
  popad
  ret

; copies sh_args into sh_name as a 12-byte upper case name
sh_name_of_args:
  pushad
  lea esi, [sh_args]
  lea edi, [sh_name]
  mov ecx, 16
.clr:
  mov byte [edi], 0
  inc edi
  dec ecx
  jnz .clr
  lea esi, [sh_args]
  lea edi, [sh_name]
  mov ecx, 12
.cp:
  mov al, [esi]
  test al, al
  jz .done
  call s_up
  mov [edi], al
  inc esi
  inc edi
  dec ecx
  jnz .cp
.done:
  popad
  ret

; ---- commands ----
sh_help:
  mov esi, s_help
  call sh_puts
  ret

sh_ver:
  mov esi, s_ver
  call sh_emit
  ret

sh_echo:
  mov esi, sh_args
  call sh_emit
  ret

sh_cls:
  pushad
  call m_reset
  mov dword [msg+MSG_T], 3
  mov ebx, [sh_pid_con]
  call x_send
  popad
  ret

sh_reboot:
  mov esi, s_reboot
  call sh_emit
  mov eax, 9
  int 0x30
  ret

sh_mem:
  mov eax, [sh_pid_con]
  mov esi, s_mem
  call sh_emit
  call m_reset
  mov dword [msg+MSG_T], 1
  mov esi, s_frames
  call p_str
  mov eax, [INFO+4]
  call p_dec
  mov esi, s_slash
  call p_str
  mov eax, [INFO+8]
  call p_dec
  mov esi, s_e820
  call p_str
  mov eax, [INFO+12]
  call p_dec
  call p_crlf
  mov ebx, [sh_pid_con]
  call x_send
  ret

sh_time:
  call m_reset
  mov dword [msg+MSG_T], 1
  mov esi, s_time
  call p_str
  mov eax, [INFO+28]
  call p_two
  mov al, ':'
  call p_ch
  mov eax, [INFO+32]
  call p_two
  mov al, ':'
  call p_ch
  mov eax, [INFO+36]
  call p_two
  mov esi, s_uptime
  call p_str
  mov eax, 5
  int 0x30
  call p_dec
  mov esi, s_ms
  call p_str
  call p_crlf
  mov ebx, [sh_pid_con]
  call x_send
  ret

sh_date:
  call m_reset
  mov dword [msg+MSG_T], 1
  mov esi, s_date
  call p_str
  mov eax, [INFO+40]
  call p_two
  mov al, '/'
  call p_ch
  mov eax, [INFO+44]
  call p_two
  mov al, '/'
  call p_ch
  mov eax, [INFO+48]
  call p_two
  call p_crlf
  mov ebx, [sh_pid_con]
  call x_send
  ret

; eax = value 0..99, two digits
p_two:
  push eax
  push ebx
  mov ebx, eax
  mov eax, ebx
  xor edx, edx
  mov ecx, 10
  div ecx
  add eax, 0x30
  call p_ch
  mov eax, edx
  add eax, 0x30
  call p_ch
  pop ebx
  pop eax
  ret

sh_tasks:
  mov dword [sh_pid], 1
.loop:
  cmp dword [sh_pid], 8
  ja .done
  mov eax, 13
  mov ebx, [sh_pid]
  lea ecx, [sh_tbuf]
  int 0x30
  cmp eax, 0
  jne .next
  cmp byte [sh_tbuf], 0
  je .next
  call m_reset
  mov dword [msg+MSG_T], 1
  mov eax, [sh_pid]
  call p_dec
  call p_sp
  lea esi, [sh_tbuf]
  mov ecx, 12
  xor ebx, ebx
.nm:
  mov al, [esi]
  test al, al
  jz .pad
  call p_ch
  inc ebx
  inc esi
  dec ecx
  jnz .nm
.pad:
  mov ecx, 12
  sub ecx, ebx
  jle .state
.p2:
  call p_sp
  dec ecx
  jnz .p2
.state:
  mov al, ' '
  call p_ch
  movzx eax, byte [sh_tbuf+14]
  add eax, 0x30
  call p_ch
  mov al, ' '
  call p_ch
  movzx eax, byte [sh_tbuf+15]
  add eax, 0x30
  call p_ch
  mov al, ' '
  call p_ch
  mov eax, [sh_tbuf+24]
  call p_dec
  call p_crlf
  mov ebx, [sh_pid_con]
  call x_send
.next:
  inc dword [sh_pid]
  jmp .loop
.done:
  ret

; ---- fs backed commands ----
; request type in msg+MSG_T with the current payload; reply in subr
sh_fs_call:
  mov ebx, [sh_pid_fs]
  call x_call
  ret

sh_dir:
  call m_reset
  mov dword [msg+MSG_T], 1
  mov dword [msg+MSG_A0], 0
  call sh_fs_call
  mov ecx, [subr+MSG_A0]
  test ecx, ecx
  jle .none
  cmp ecx, 256
  jbe .len
  mov ecx, 256
.len:
  call m_reset
  mov dword [msg+MSG_T], 2
  lea esi, [subr+PAY]
  push ecx
.cp:
  mov al, [esi]
  call p_ch
  inc esi
  dec ecx
  jnz .cp
  pop ecx
  mov ebx, [sh_pid_con]
  call x_send
  ret
.none:
  mov esi, s_nofiles
  call sh_emit
  ret

sh_type:
  call sh_name_of_args
  cmp byte [sh_name], 0
  je .usage
  call m_reset
  mov dword [msg+MSG_T], 2
  lea esi, [sh_name]
  mov ecx, 12
.cp:
  mov al, [esi]
  call p_ch
  inc esi
  dec ecx
  jnz .cp
  call sh_fs_call
  mov eax, [subr+MSG_A0]
  test eax, eax
  jz .missing
  mov [sh_handle], eax
  mov eax, [subr+MSG_A1]
  mov [sh_size], eax
  mov dword [sh_off], 0
.loop:
  mov eax, [sh_off]
  cmp eax, [sh_size]
  jae .close
  call m_reset
  mov dword [msg+MSG_T], 3
  mov eax, [sh_handle]
  mov [msg+MSG_A0], eax
  mov eax, [sh_off]
  mov [msg+MSG_A1], eax
  mov dword [msg+MSG_A2], 200
  call sh_fs_call
  mov ecx, [subr+MSG_A0]
  test ecx, ecx
  jle .close
  mov eax, [sh_off]
  add eax, ecx
  mov [sh_off], eax
  call m_reset
  mov dword [msg+MSG_T], 1
  lea esi, [subr+PAY]
.cp2:
  mov al, [esi]
  call p_ch
  inc esi
  dec ecx
  jnz .cp2
  mov ebx, [sh_pid_con]
  call x_send
  jmp .loop
.close:
  call m_reset
  mov dword [msg+MSG_T], 5
  mov eax, [sh_handle]
  mov [msg+MSG_A0], eax
  call sh_fs_call
  mov esi, s_crlf
  call sh_puts
  ret
.missing:
  mov esi, s_nofile
  call sh_emit
  ret
.usage:
  mov esi, s_usage_type
  call sh_emit
  ret

sh_del:
  call sh_name_of_args
  cmp byte [sh_name], 0
  je .usage
  call m_reset
  mov dword [msg+MSG_T], 6
  lea esi, [sh_name]
  mov ecx, 12
.cp:
  mov al, [esi]
  call p_ch
  inc esi
  dec ecx
  jnz .cp
  call sh_fs_call
  mov eax, [subr+MSG_A0]
  test eax, eax
  jnz .missing
  mov esi, s_deleted
  call sh_emit
  ret
.missing:
  mov esi, s_nofile
  call sh_emit
  ret
.usage:
  mov esi, s_usage_del
  call sh_emit
  ret

sh_run:
  call sh_name_of_args
  cmp byte [sh_name], 0
  je .usage
  mov eax, 6
  lea ebx, [sh_name]
  xor ecx, ecx
  int 0x30
  test eax, eax
  jz .missing
  mov ebx, eax
  mov eax, 7
  int 0x30
  mov [sh_cnt], eax
  mov esi, s_crlf
  call sh_puts
  mov esi, s_exit
  call sh_puts
  mov eax, [sh_cnt]
  call n_dec
  mov esi, sh_nbuf
  call sh_puts
  mov esi, s_close
  call sh_emit
  ret
.missing:
  mov esi, s_nofile
  call sh_emit
  ret
.usage:
  mov esi, s_usage_run
  call sh_emit
  ret

s_con:      db 'con', 0
s_fs:       db 'fs', 0
s_crlf:     db 13, 10, 0
s_prompt:   db 'C:', 92, '>', 0
s_boot:     db 'HYN32 shell 1.0 - type HELP for the command list', 13, 10, 0
s_badcmd:   db 'Bad command or file name', 0
s_nofile:   db 'File not found', 0
s_nofiles:  db 'No files on the volume', 0
s_deleted:  db 'Deleted', 0
s_usage_type: db 'TYPE needs a file name', 0
s_usage_run:  db 'RUN needs a .BIN file name', 0
s_usage_del:  db 'DEL needs a file name', 0
s_exit:     db 'exit ', 0
s_close:    db ']', 13, 10, 0
s_mem:      db 'Memory map published by the kernel:', 0
s_frames:   db 'frames free ', 0
s_slash:    db ' of ', 0
s_e820:     db ', E820 entries ', 0
s_time:     db 'time ', 0
s_uptime:   db '  uptime ', 0
s_ms:       db ' ms', 0
s_date:     db 'date ', 0
s_ver:      db 'HYN32 microkernel 1.0 - 32-bit ring-3 servers on a 486DX', 0
s_reboot:   db 'Shutdown requested through syscall 9', 0
s_help:     db 'HELP   this list', 13, 10
           db 'DIR    list the HYFS directory', 13, 10
           db 'TYPE   show a file', 13, 10
           db 'RUN    start a ring-3 program', 13, 10
           db 'DEL    delete a file', 13, 10
           db 'CLS    clear the screen', 13, 10
           db 'VER    kernel and shell version', 13, 10
           db 'MEM    frame pool and E820', 13, 10
           db 'TASKS  task table', 13, 10
           db 'PS     same as TASKS', 13, 10
           db 'TIME   RTC time and uptime', 13, 10
           db 'DATE   RTC date', 13, 10
           db 'ECHO   repeat the arguments', 13, 10
           db 'REBOOT HALT  stop the machine', 13, 10, 0
`;

  var HELLO_SOURCE = String.raw`
; HELLO.BIN: prints through CON.SRV, sleeps, exits 0
  jmp hello_start

hello_buf: times 288 db 0
hello_con: dd 0
hello_txt: times 40 db 0

hello_start:
  lea eax, [s_hello_con]
  mov ebx, eax
  mov eax, 10
  int 0x30
  mov [hello_con], eax
  lea esi, [s_hello_text]
  lea edi, [hello_buf+PAY]
  mov ecx, 0
.cp:
  mov al, [esi]
  mov [edi], al
  inc esi
  inc edi
  inc ecx
  test al, al
  jnz .cp
  dec ecx
  mov dword [hello_buf+0], 2
  mov dword [hello_buf+4], 0
  mov dword [hello_buf+8], 0
  mov dword [hello_buf+12], 0
  lea eax, [hello_buf+PAY]
  mov [hello_buf+16], eax
  mov [hello_buf+20], ecx
  mov dword [hello_buf+24], 0
  mov dword [hello_buf+28], 0
  mov eax, 1
  mov ebx, [hello_con]
  lea ecx, [hello_buf]
  int 0x30
  mov eax, 12
  mov ebx, 120
  int 0x30
  xor eax, eax
  xor ebx, ebx
  int 0x30
  jmp $

s_hello_con: db 'con', 0
s_hello_text: db 'Hello from HELLO.BIN, a ring-3 task.', 0
`;

  var FAULT_SOURCE = String.raw`
; FAULT.BIN: writes kernel memory on purpose; the kernel must kill it
  jmp fault_start
fault_start:
  mov edi, 0x00100000
  mov dword [edi], 0x12345678
  jmp $
`;

  function withPrelude(list) {
    var out = [], i;
    for (i = 0; i < list.length; i++) out.push({ name: list[i].name, source: SERVER_PRELUDE + '\n' + list[i].source });
    return out;
  }

  var FALLBACK_SERVERS = withPrelude([
    { name: 'CON.SRV', source: CON_SOURCE },
    { name: 'ATA.SRV', source: ATA_SOURCE },
    { name: 'FS.SRV', source: FS_SOURCE },
    { name: 'SHELL.SRV', source: SHELL_SOURCE }
  ]);

  var FALLBACK_PROGRAMS = withPrelude([
    { name: 'HELLO.BIN', source: HELLO_SOURCE },
    { name: 'FAULT.BIN', source: FAULT_SOURCE }
  ]);

  /* ------------------------------------------------------------- helpers -- */

  function i486() {
    return (typeof globalThis !== 'undefined' ? globalThis : {}).I486 || {};
  }

  function need(name, what) {
    var api = i486();
    if (!api[name]) throw new Error('I486.HYN32.' + what + ' needs I486.' + name + ' loaded first');
    return api[name];
  }

  function assemblerOf(opts) {
    if (opts && opts.assembler && typeof opts.assembler.assemble === 'function') return opts.assembler;
    return need('Assembler', 'build');
  }

  /* Assembles one flat image and records every diagnostic instead of throwing:
     the contract requires build() to report, never to swallow. */
  function assemble(asm, source, origin, what, errors, limit) {
    var r = asm.assemble(source, { bits: 32, origin: origin });
    var bytes = new Uint8Array(r && r.bytes ? r.bytes : []);
    var list = r && r.errors ? r.errors : [];
    var i;
    if (!r || r.ok !== true) {
      if (!list.length) list = [{ line: 0, message: 'assembly failed' }];
      for (i = 0; i < list.length; i++) {
        errors.push({
          what: what,
          line: list[i].line,
          message: list[i].message + ' (' + what + ':' + list[i].line + ')'
        });
      }
    }
    if (bytes.length > limit) {
      errors.push({ what: what, line: 0, message: what + ' is ' + bytes.length + ' bytes, the limit is ' + limit });
    }
    return { name: what, bytes: bytes, symbols: (r && r.symbols) || Object.create(null) };
  }

  /* Server sources come from K3 when it is loaded, otherwise from the built-in
     minimal set; a declared-but-broken source lands in errors. */
  function serverSpecs() {
    var mod = i486().HYN32Servers;
    var list, i, prelude;
    if (!mod || !mod.servers || !mod.servers.length) {
      return { origin: 'built-in', servers: FALLBACK_SERVERS.slice(), programs: FALLBACK_PROGRAMS.slice() };
    }
    prelude = typeof mod.prelude === 'string' ? mod.prelude : '';
    list = { origin: 'HYN32Servers', servers: [], programs: [] };
    for (i = 0; i < mod.servers.length; i++) {
      list.servers.push({
        name: String(mod.servers[i].name).toUpperCase(),
        source: (typeof mod.servers[i].prelude === 'string' ? mod.servers[i].prelude : prelude) + '\n' + mod.servers[i].source
      });
    }
    for (i = 0; i < (mod.programs || []).length; i++) {
      list.programs.push({
        name: String(mod.programs[i].name).toUpperCase(),
        source: (typeof mod.programs[i].prelude === 'string' ? mod.programs[i].prelude : prelude) + '\n' + mod.programs[i].source
      });
    }
    return list;
  }

  var cache = null;

  function build(opts) {
    opts = opts || {};
    if (cache && !opts.force) return cache;
    var asm = assemblerOf(opts);
    var Disk = need('Disk', 'build');
    var Guest = need('Guest', 'build');
    var errors = [];
    var kernel = assemble(asm, KERNEL_SOURCE, KERNEL_ORG, KERNEL_NAME, errors, KERNEL_LIMIT);
    var spec = serverSpecs();
    var servers = [], programs = [], image = null, i, r;
    var stats = { origin: spec.origin, kernelBytes: kernel.bytes.length, serverBytes: 0, programBytes: 0, files: 0 };

    for (i = 0; i < spec.servers.length; i++) servers.push(assemble(asm, spec.servers[i].source, USER_ORG, spec.servers[i].name, errors, SERVER_LIMIT));
    for (i = 0; i < spec.programs.length; i++) programs.push(assemble(asm, spec.programs[i].source, USER_ORG, spec.programs[i].name, errors, SERVER_LIMIT));
    for (i = 0; i < servers.length; i++) stats.serverBytes += servers[i].bytes.length;
    for (i = 0; i < programs.length; i++) stats.programBytes += programs[i].bytes.length;

    if (!errors.length) {
      try {
        image = Guest.build({ assembler: asm, sectors: opts.sectors || DEFAULT_SECTORS }).image;
        var files = [[KERNEL_NAME, kernel.bytes]];
        for (i = 0; i < servers.length; i++) files.push([servers[i].name, servers[i].bytes]);
        for (i = 0; i < programs.length; i++) files.push([programs[i].name, programs[i].bytes]);
        for (i = 0; i < files.length; i++) {
          if (!Disk.writeFile(image, files[i][0], files[i][1])) {
            errors.push({ what: files[i][0], line: 0, message: 'HYFS refused to write ' + files[i][0] });
          }
        }
        var check = Disk.check(image);
        stats.sectors = Disk.superblock(image).totalSectors;
        stats.files = Disk.list(image).length;
        stats.freeClusters = check.freeClusters;
        if (!check.ok) {
          for (i = 0; i < check.errors.length; i++) errors.push({ what: 'HYFS', line: 0, message: check.errors[i] });
        }
      } catch (e) {
        errors.push({ what: 'image', line: 0, message: e && e.message ? e.message : String(e) });
        image = null;
      }
    }

    cache = { ok: errors.length === 0, errors: errors, kernel: kernel, servers: servers, programs: programs, image: image, stats: stats };
    return cache;
  }

  /* ------------------------------------------------------------- machine -- */

  function install(machine, opts) {
    var r = build(opts);
    var out = { ok: false, errors: r.errors.slice(), image: r.image, stats: r.stats };
    if (!machine || typeof machine.loadDiskImage !== 'function') {
      out.errors.push({ what: 'machine', line: 0, message: 'install needs a machine with loadDiskImage()' });
      return out;
    }
    if (r.image) machine.loadDiskImage(r.image);
    if (!r.ok) return out;
    if (typeof machine.setBootTarget !== 'function') {
      out.errors.push({
        what: 'machine',
        line: 0,
        message: 'machine.setBootTarget() is missing, so the BIOS boot menu (K1) cannot select HYN32; ' +
                 'the image is loaded and the kernel can be entered directly'
      });
      return out;
    }
    machine.setBootTarget('hyn32');
    out.ok = true;
    return out;
  }

  function boot(machine, opts) {
    var r = install(machine, opts);
    var text, i;
    if (!r.ok) {
      for (text = [], i = 0; i < r.errors.length; i++) text.push(r.errors[i].message);
      throw new Error('I486.HYN32.boot failed: ' + text.join('; '));
    }
    machine.boot({ target: 'hyn32' });
    return machine;
  }

  /* ------------------------------------------------------------ state read -- */

  function stateSlot(bus, index) {
    var base = STATE_BLOCK + 0x28 + index * SLOT_SIZE;
    var name = '', i, c;
    for (i = 0; i < 12; i++) {
      c = bus.read8(base + i);
      if (!c) break;
      name += String.fromCharCode(c);
    }
    return {
      index: index,
      name: name,
      pid: bus.read16(base + 12),
      state: bus.read8(base + 14),
      cpl: bus.read8(base + 15),
      flags: [bus.read8(base + 16), bus.read8(base + 17), bus.read8(base + 18), bus.read8(base + 19)],
      syscalls: bus.read32(base + 20) >>> 0,
      messages: bus.read32(base + 24) >>> 0,
      pdPhys: bus.read32(base + 28) >>> 0,
      esp0: bus.read32(base + 32) >>> 0
    };
  }

  function readInfoPage(bus) {
    if ((bus.read32(INFO_PAGE) >>> 0) !== INFO_MAGIC) return { ok: false };
    return {
      ok: true,
      freeFrames: bus.read32(INFO_PAGE + 4) >>> 0,
      totalFrames: bus.read32(INFO_PAGE + 8) >>> 0,
      e820Count: bus.read32(INFO_PAGE + 12) >>> 0,
      e820Addr: bus.read32(INFO_PAGE + 16) >>> 0,
      ticks: bus.read32(INFO_PAGE + 20) >>> 0,
      pageFaults: bus.read32(INFO_PAGE + 24) >>> 0,
      hour: bus.read32(INFO_PAGE + 28) >>> 0,
      minute: bus.read32(INFO_PAGE + 32) >>> 0,
      second: bus.read32(INFO_PAGE + 36) >>> 0,
      day: bus.read32(INFO_PAGE + 40) >>> 0,
      month: bus.read32(INFO_PAGE + 44) >>> 0,
      year: bus.read32(INFO_PAGE + 48) >>> 0
    };
  }

  function info(machine) {
    var bus = machine && machine.bus;
    var tasks = [], i, slot;
    if (!bus || typeof bus.read32 !== 'function') {
      return { ok: false, magic: 0, ticks: 0, tasks: [], counters: {} };
    }
    var magic = bus.read32(STATE_BLOCK) >>> 0;
    for (i = 0; i < SLOT_COUNT; i++) {
      slot = stateSlot(bus, i);
      if (slot.state !== 0) tasks.push(slot);
    }
    return {
      ok: magic === STATE_MAGIC,
      magic: magic,
      ticks: bus.read32(STATE_BLOCK + 4) >>> 0,
      tasks: tasks,
      taskCount: bus.read32(STATE_BLOCK + 8) >>> 0,
      counters: {
        taskCount: bus.read32(STATE_BLOCK + 8) >>> 0,
        syscallCount: bus.read32(STATE_BLOCK + 12) >>> 0,
        ipcSend: bus.read32(STATE_BLOCK + 16) >>> 0,
        ipcRecv: bus.read32(STATE_BLOCK + 20) >>> 0,
        switches: bus.read32(STATE_BLOCK + 24) >>> 0,
        pageFaults: bus.read32(STATE_BLOCK + 28) >>> 0,
        currentPid: bus.read32(STATE_BLOCK + 32) >>> 0,
        freeFrames: bus.read32(STATE_BLOCK + 36) >>> 0,
        kbdDrop: bus.read32(STATE_BLOCK + 0x148) >>> 0,
        kbdPending: bus.read32(STATE_BLOCK + 0x14C) >>> 0
      },
      infoPage: readInfoPage(bus)
    };
  }

  return {
    HYN32: {
      SOURCE: KERNEL_SOURCE,
      ORIGIN: KERNEL_ORG,
      USER_ORIGIN: USER_ORG,
      STATE_BLOCK: STATE_BLOCK,
      INFO_PAGE: INFO_PAGE,
      KERNEL_NAME: KERNEL_NAME,
      build: build,
      install: install,
      boot: boot,
      info: info
    }
  };
});
