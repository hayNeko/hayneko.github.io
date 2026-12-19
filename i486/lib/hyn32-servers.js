(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.I486 = root.I486 || {};
  for (var k in api) { if (Object.prototype.hasOwnProperty.call(api, k)) root.I486[k] = api[k]; }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  /*
   * HYN32 ring-3 servers and demo programs (KERNEL-CONTRACT sections 5 and 6).
   *
   * Every entry below is a complete program for I486.Assembler: it starts with
   * bits 32 and org 0x01000000, its first instruction sits at image offset 0 and
   * jumps over the shared runtime to the server entry.  Each source already
   * carries PRELUDE, which emits no bytes (constants and comments only), so
   * assemble(PRELUDE + source, { origin: 0x01000000 }) and assemble(source,
   * { origin: 0x01000000 }) produce the same image.
   *
   * Guest memory the runtime owns, inside the 4 MB user window (section 3):
   *   0x01000000  image, at most 32 KB
   *   0x01010000  INBUF   incoming message: 32-byte header, payload at +32
   *   0x01010200  OUTBUF  outgoing message, same layout
   *   0x01010400  SYSBUF  per-server scratch, 512 bytes
   *   0x01011000  bulk buffers (sector, directory, listing, line editor)
   *   0x010EF000  argument string placed by the kernel
   *   0x010F0000  initial ESP placed by the kernel
   *
   * A ring-3 image has no BIOS and no IOPL, so it never calls int 10h/13h/16h and
   * never touches a port unless the kernel granted IOPL 3 to the ATA server.
   * Console output is an IPC message to "con"; disk I/O is an IPC call to "ata".
   *
   * Payload cap: the kernel copies at most 256 payload bytes per message
   * (section 4.2), so every bulk transfer is chunked.  A sender always sets
   * dataPtr to its own payload area and writes the bytes there, which is right
   * whether the kernel copies dataPtr or the bytes that follow the header;
   * receivers read payload byte 0 at buf+32.
   *
   * What these images expect from the kernel (none of it is in section 5, so it
   * is listed here for K2):
   *   - recv and the call reply copy the 32-byte header and the payload into one
   *     buffer, payload first byte at buf+32; a server answers a call with a
   *     plain send to the caller, which is blocked until its inbox gets a message.
   *   - keyboard events reach the console as message type 10 with the raw set-1
   *     scancode in arg0 (bit 7 set on a release); the E0 prefix arrives as its
   *     own event.  Any other unrecognized type is a timer pulse that blinks the
   *     cursor, so the kernel only has to send one periodically.
   *   - task_info writes the 36-byte record of section 7 (the "32-byte" wording
   *     of 4.1 would drop esp0); the shell reads name, pid, state, cpl and the
   *     message counter at the section 7 offsets.
   *   - MEM cannot read the E820 table: 0x00009000 is mapped U/S = 0 and the
   *     syscall list has no memory query, so the shell prints the section 3 map.
   *   - ATA.SRV runs with IOPL 3, so it also brokers the two port-only devices
   *     the shell needs: the CMOS clock (type 4) and the 0x92 reset (type 5).
   *     These, the arg2 chunk offsets and the arg1 byte counts of FS.SRV are
   *     additions on top of the fields section 5 leaves open, not changes to it.
   */

  var PRELUDE = String.raw`; ---------------------------------------------------------------------------
; HYN32 shared constants.  This block emits no bytes, so it can be prepended to
; any server source without moving the entry point or the link address.
;
; Kernel ABI (int 0x30): eax = function, ebx/ecx/edx/esi = arguments, eax = result
;   0 exit  1 send  2 recv  3 call  4 yield  5 ticks  6 spawn  7 wait  8 getpid
;   9 shutdown  10 port_of  11 klog  12 sleep  13 task_info
; Message header: type, arg0, arg1, arg2, dataPtr, dataLen, replyPid, seq (32 B)
; Payload: at most 256 bytes, copied into the receiver's buffer after the header.
; ---------------------------------------------------------------------------
bits 32

%define H32_SYS_EXIT 0
%define H32_SYS_SEND 1
%define H32_SYS_RECV 2
%define H32_SYS_CALL 3
%define H32_SYS_SPAWN 6
%define H32_SYS_WAIT 7
%define H32_SYS_TICKS 5
%define H32_SYS_PORT_OF 10
%define H32_SYS_TASK_INFO 13

; CON.SRV message types (section 5)
%define H32_CON_PUTS 1
%define H32_CON_LINE 2
%define H32_CON_CLS 3
%define H32_CON_ATTR 4
%define H32_CON_GOTOXY 5
%define H32_CON_GETKEY 6
%define H32_CON_STATUS 7
%define H32_CON_CURSOR 8
%define H32_CON_LOG 9

; ATA.SRV message types (section 5, arg2 carries the chunk offset)
%define H32_ATA_READ 1
%define H32_ATA_WRITE 2
%define H32_ATA_IDENTIFY 3

; FS.SRV message types
%define H32_FS_DIR 1
%define H32_FS_OPEN 2
%define H32_FS_READ 3
%define H32_FS_WRITE 4
%define H32_FS_CLOSE 5
%define H32_FS_DELETE 6
%define H32_FS_SAVE 7

; HYFS on-disk geometry (I486.Disk)
%define H32_HYFS_SUPER 1
%define H32_HYFS_DIR 2
%define H32_HYFS_DIRS 8
%define H32_HYFS_DATA 12
%define H32_HYFS_CLUSTER 4
`;

  /*
   * Shared runtime text.  It is copied into every image because a ring-3 program
   * has no linker: the assembler sees one flat source per task.  The first
   * instruction is the entry jump, so offset 0 of the image is the entry.
   */
  var LIBRARY = String.raw`; ---------------------------------------------------------------------------
; HYN32 ring-3 runtime shared by all servers and programs.
;   l_init              resolve own pid and the console port
;   l_send/recv/call    thin int 0x30 wrappers, arguments in ebx/ecx/edx
;   l_out/l_outn/l_line/l_puts/l_putc   chunked output to CON.SRV
;   l_strlen/l_streq/l_upper/l_memcpy/l_memset/l_itoa/l_hex32
; Register contracts sit next to each routine; everything else is clobbered.
; No routine runs in ring 0 and none touches a port.
; ---------------------------------------------------------------------------
    jmp srv_main

SYS_EXIT        equ 0
SYS_SEND        equ 1
SYS_RECV        equ 2
SYS_CALL        equ 3
SYS_YIELD       equ 4
SYS_TICKS       equ 5
SYS_SPAWN       equ 6
SYS_WAIT        equ 7
SYS_GETPID      equ 8
SYS_SHUTDOWN    equ 9
SYS_PORT_OF     equ 10
SYS_KLOG        equ 11
SYS_SLEEP       equ 12
SYS_TASK_INFO   equ 13

M_TYPE          equ 0
M_ARG0          equ 4
M_ARG1          equ 8
M_ARG2          equ 12
M_DATAPTR       equ 16
M_DATALEN       equ 20
M_REPLY         equ 24
M_SEQ           equ 28
M_PAYLOAD       equ 32
MSG_MAX         equ 256

INBUF           equ 0x01010000
OUTBUF          equ 0x01010200
SYSBUF          equ 0x01010400

CON_PUTS        equ 1
CON_LINE        equ 2
CON_CLS         equ 3
CON_ATTR        equ 4
CON_GOTOXY      equ 5
CON_GETKEY      equ 6
CON_STATUS      equ 7
CON_CURSOR      equ 8
CON_LOG         equ 9

ATA_READ        equ 1
ATA_WRITE       equ 2
ATA_IDENTIFY    equ 3
ATA_CLOCK       equ 4
ATA_RESET       equ 5

FS_DIR          equ 1
FS_OPEN         equ 2
FS_READ         equ 3
FS_WRITE        equ 4
FS_CLOSE        equ 5
FS_DELETE       equ 6
FS_SAVE         equ 7

l_exit:                     ; ebx = status, never returns
    mov eax, SYS_EXIT
    int 0x30
l_hang:
    jmp l_hang

l_shutdown:                 ; never returns
    mov eax, SYS_SHUTDOWN
    int 0x30
    jmp l_hang

l_send:                     ; ebx = dst port, ecx = message -> eax = 0 ok
    mov dword [lRetry], IPC_RETRY
.loop:
    mov eax, SYS_SEND
    int 0x30
    test eax, eax
    jz .out
    cmp eax, 2              ; inbox full: the receiver has to run before this fits
    jne .bad
    dec dword [lRetry]
    jz .bad
    inc dword [lBusy]
    call l_yield
    jmp .loop
.bad:
    mov [lErrCode], eax
    mov [lErrArg], ebx
.out:
    ret

l_recv:                     ; ebx = port, ecx = message -> eax = 0 ok
    mov eax, SYS_RECV
    int 0x30
    cmp eax, SYS_RECV       ; still the call number: we blocked and resumed
    jne .have
    mov eax, ecx
.have:
    test eax, eax
    jz .out
    mov [lErrCode], eax
    mov [lErrArg], ebx
.out:
    ret

l_call:                     ; ebx = dst, ecx = request, edx = reply -> eax
    mov dword [lRetry], IPC_RETRY
.loop:
    mov eax, SYS_CALL
    int 0x30
    cmp eax, SYS_CALL
    je .blocked
    test eax, eax
    jz .out
    cmp eax, 2
    jne .bad
    dec dword [lRetry]
    jz .bad
    inc dword [lBusy]
    call l_yield
    jmp .loop
.blocked:
    mov eax, ecx
    jmp .out
.bad:
    mov [lErrCode], eax
    mov [lErrArg], ebx
.out:
    ret

l_yield:
    mov eax, SYS_YIELD
    int 0x30
    cmp eax, SYS_YIELD
    jne .out
    xor eax, eax
.out:
    ret

l_ticks:                    ; -> eax = milliseconds since boot
    mov eax, SYS_TICKS
    int 0x30
    ret

l_sleep:                    ; ebx = milliseconds
    mov eax, SYS_SLEEP
    int 0x30
    cmp eax, SYS_SLEEP
    jne .out
    xor eax, eax
.out:
    ret

l_spawn:                    ; ebx = file name, ecx = argument text -> eax = pid
    mov eax, SYS_SPAWN
    int 0x30
    ret

l_wait:                     ; ebx = pid -> eax = exit status or -1
    mov ecx, IPC_MARK       ; overwritten only when the wait actually blocked
    mov eax, SYS_WAIT
    int 0x30
    cmp ecx, IPC_MARK
    je .out
    mov eax, ecx
.out:
    ret

l_getpid:
    mov eax, SYS_GETPID
    int 0x30
    ret

l_port_of:                  ; ebx = service name -> eax = pid or 0
    mov eax, SYS_PORT_OF
    int 0x30
    ret

l_klog:                     ; ebx = text -> one kernel log line
    mov eax, SYS_KLOG
    int 0x30
    ret

l_task_info:                ; ebx = pid, ecx = record buffer -> eax
    mov eax, SYS_TASK_INFO
    int 0x30
    ret

l_init:                     ; own pid -> myPid, "con" pid -> conPid
    mov eax, SYS_GETPID
    int 0x30
    mov [myPid], eax
    mov ebx, SZ_CON
    mov eax, SYS_PORT_OF
    int 0x30
    mov [conPid], eax
    ret

l_msg_init:                 ; edi = message buffer: header cleared, payload pointer set
    push eax
    mov dword [edi + M_TYPE], 0
    mov dword [edi + M_ARG0], 0
    mov dword [edi + M_ARG1], 0
    mov dword [edi + M_ARG2], 0
    lea eax, [edi + M_PAYLOAD]
    mov [edi + M_DATAPTR], eax
    mov dword [edi + M_DATALEN], 0
    mov dword [edi + M_REPLY], 0
    mov dword [edi + M_SEQ], 0
    pop eax
    ret

l_strlen:                   ; esi = NUL-terminated string -> eax = length
    xor eax, eax
.loop:
    cmp byte [esi + eax], 0
    je .done
    inc eax
    jmp .loop
.done:
    ret

l_streq:                    ; esi, edi = strings -> eax = 1 when identical
    push esi
    push edi
.loop:
    mov al, [esi]
    mov dl, [edi]
    cmp al, dl
    jne .no
    test al, al
    jz .yes
    inc esi
    inc edi
    jmp .loop
.no:
    xor eax, eax
    jmp .out
.yes:
    mov eax, 1
.out:
    pop edi
    pop esi
    ret

l_upper:                    ; esi = string, folded to upper case in place
    push eax
    push esi
.loop:
    mov al, [esi]
    test al, al
    jz .done
    cmp al, 97
    jb .next
    cmp al, 122
    ja .next
    sub al, 32
    mov [esi], al
.next:
    inc esi
    jmp .loop
.done:
    pop esi
    pop eax
    ret

l_memcpy:                   ; edi = dst, esi = src, ecx = count
    cld
    rep movsb
    ret

l_memset:                   ; edi = dst, al = fill, ecx = count, edi preserved
    push edi
    cld
    rep stosb
    pop edi
    ret

l_itoa:                     ; eax = unsigned value, edi = dst -> edi past the digits
    push ebx
    push ecx
    push edx
    push esi
    mov esi, edi
    mov ebx, 10
    xor ecx, ecx
    test eax, eax
    jnz .digits
    mov byte [edi], 48
    inc edi
    jmp .done
.digits:
    xor edx, edx
    div ebx
    add dl, 48
    push edx
    inc ecx
    test eax, eax
    jnz .digits
.emit:
    pop eax
    mov [edi], al
    inc edi
    loop .emit
.done:
    mov byte [edi], 0
    pop esi
    pop edx
    pop ecx
    pop ebx
    ret

l_hex32:                    ; eax = value, edi = dst, eight upper-case digits
    push eax
    push ebx
    push ecx
    push edx
    mov esi, eax
    mov ecx, 8
.next:
    rol esi, 4
    mov eax, esi
    and eax, 0x0F
    mov dl, [HEXDIG + eax]
    mov [edi], dl
    inc edi
    dec ecx
    jnz .next
    pop edx
    pop ecx
    pop ebx
    pop eax
    ret

l_outn:                     ; esi = bytes, ecx = length, edx = CON type
    pushad
    mov ebp, ecx
.next:
    test ebp, ebp
    jz .done
    mov eax, ebp
    cmp eax, MSG_MAX
    jbe .chunk
    mov eax, MSG_MAX
.chunk:
    mov edi, OUTBUF
    mov [edi + M_TYPE], edx
    mov dword [edi + M_ARG0], 0
    mov dword [edi + M_ARG1], 0
    mov dword [edi + M_ARG2], 0
    lea ecx, [edi + M_PAYLOAD]
    mov [edi + M_DATAPTR], ecx
    mov [edi + M_DATALEN], eax
    mov dword [edi + M_REPLY], 0
    mov dword [edi + M_SEQ], 0
    push eax
    push esi
    mov ecx, eax
    mov edi, OUTBUF + M_PAYLOAD
    rep movsb
    pop esi
    pop eax
    add esi, eax
    sub ebp, eax
    mov ecx, OUTBUF
    mov ebx, [conPid]
    call l_send
    jmp .next
.done:
    popad
    ret

l_out:                      ; esi = NUL-terminated string, edx = CON type
    push edx
    push esi
    call l_strlen
    mov ecx, eax
    pop esi
    pop edx
    call l_outn
    ret

l_line:                     ; esi = string, printed, then CRLF
    mov edx, CON_LINE
    jmp l_out

l_puts:                     ; esi = string, printed at the cursor
    mov edx, CON_PUTS
    jmp l_out

l_putc:                     ; al = character
    push eax
    push ecx
    push edx
    push esi
    mov byte [CHARBUF], al
    mov esi, CHARBUF
    mov ecx, 1
    mov edx, CON_PUTS
    call l_outn
    pop esi
    pop edx
    pop ecx
    pop eax
    ret

IPC_RETRY   equ 4096
IPC_MARK    equ 0x484E3332

; A blocking syscall resumes through the kernel's continuation path, which leaves
; the syscall number in eax and writes the real result into the saved ecx slot.
; The wrappers above fold that back into eax so callers see one convention.

myPid:      resd 1
conPid:     resd 1
lRetry:     resd 1
lBusy:      resd 1
lErrCode:   resd 1
lErrArg:    resd 1
CHARBUF:    resb 4
SZ_CON:     db "con", 0
HEXDIG:     db "0123456789ABCDEF", 0
`;

  /* Compose one image: shared constants, the shared runtime, the server body. */
  function image(name, body) {
    return PRELUDE + '\n; ===== ' + name + ' =====\n' +
      'bits 32\norg 0x01000000\n' + LIBRARY + '\n' + body + '\n';
  }

  var CON_SRV = String.raw`; ---------------------------------------------------------------------------
; CON.SRV: the console server owns the VGA text screen (KERNEL-CONTRACT 5).
; The kernel maps 0x000B8000 with U/S = 1 into this task alone, so the text
; buffer is written directly.  The CRTC cursor ports 0x3D4/0x3D5 stay closed to
; ring 3 (IOPL 0), so the block cursor is drawn in the text buffer; the hardware
; path is assembled but gated on conHw, which stays 0.
;
; Screen: row 0 title bar 0x1F, rows 1..23 scrolling body 0x17, row 24 status
; line 0x70.  A key message from the kernel carries a raw set-1 scancode in arg0
; with bit 7 marking a release; any other message type is a timer pulse.
; ---------------------------------------------------------------------------

VGA_BASE    equ 0x000B8000
VGA_COLS    equ 80
VGA_ROWS    equ 25
STATUS_ROW  equ 24
BODY_TOP    equ 3
BODY_BOT    equ 23
ATTR_TITLE  equ 0x1F
ATTR_BODY   equ 0x17
ATTR_STATUS equ 0x70
ATTR_LOG    equ 0x08
CON_KEY     equ 10

srv_main:
    call l_init
    call con_boot
con_loop:
    mov ecx, INBUF
    mov ebx, [myPid]
    call l_recv
    call con_dispatch
    jmp con_loop

; con_dispatch handles the message in INBUF and returns.  It is a routine, not
; part of the loop, so one protocol message can be driven at a time.
con_dispatch:
    mov eax, [INBUF + M_TYPE]
    cmp eax, CON_PUTS
    je .puts
    cmp eax, CON_LINE
    je .line
    cmp eax, CON_CLS
    je .cls
    cmp eax, CON_ATTR
    je .attr
    cmp eax, CON_GOTOXY
    je .gotoxy
    cmp eax, CON_GETKEY
    je .getkey
    cmp eax, CON_STATUS
    je .status
    cmp eax, CON_CURSOR
    je .cursor
    cmp eax, CON_LOG
    je .log
    cmp eax, CON_KEY
    je .key
    call con_blink
    ret

.puts:
    mov esi, INBUF + M_PAYLOAD
    mov ecx, [INBUF + M_DATALEN]
    call con_clamp
    call con_write
    ret

.line:
    mov esi, INBUF + M_PAYLOAD
    mov ecx, [INBUF + M_DATALEN]
    call con_clamp
    call con_write
    call con_newline
    ret

.cls:
    call con_clear
    ret

.attr:
    mov eax, [INBUF + M_ARG0]
    mov [conAttr], al
    ret

.gotoxy:
    mov esi, [INBUF + M_ARG0]
    call con_hide
    mov eax, esi
    shr eax, 8
    cmp eax, VGA_ROWS - 1
    jbe .rowOk
    mov eax, VGA_ROWS - 1
.rowOk:
    mov [conRow], al
    mov eax, esi
    and eax, 0xFF
    cmp eax, VGA_COLS - 1
    jbe .colOk
    mov eax, VGA_COLS - 1
.colOk:
    mov [conCol], al
    call con_show
    ret

.getkey:
    mov ebx, [INBUF + M_REPLY]
    call con_pend_push
    call con_pump
    ret

.status:
    call con_hide
    mov esi, INBUF + M_PAYLOAD
    mov ecx, [INBUF + M_DATALEN]
    call con_clamp
    cmp ecx, VGA_COLS - 1
    jbe .lenOk
    mov ecx, VGA_COLS - 1
.lenOk:
    mov edi, statusBuf
    mov [statusLen], ecx
    call l_memcpy
    mov byte [edi], 0
    call con_bar
    call con_show
    ret

.cursor:
    call con_hide
    mov eax, [INBUF + M_ARG0]
    test eax, eax
    jz .cursorOff
    mov byte [conVis], 1
    call con_show
    call con_hw_cursor
    ret
.cursorOff:
    mov byte [conVis], 0
    ret

.log:
    mov eax, [conAttr]
    mov [logAttr], al
    call con_hide
    mov byte [conAttr], ATTR_LOG
    mov esi, LOGPREFIX
    call con_write_z
    mov esi, INBUF + M_PAYLOAD
    mov ecx, [INBUF + M_DATALEN]
    call con_clamp
    call con_write
    call con_newline
    mov eax, [logAttr]
    mov [conAttr], al
    call con_show
    ret

.key:
    mov eax, [INBUF + M_ARG0]
    call con_key_input
    call con_pump
    ret

; ---------------------------------------------------------------------------
; Text buffer primitives.
; ---------------------------------------------------------------------------

; con_cell: current cursor -> edi = cell address
con_cell:
    push eax
    push ecx
    movzx eax, byte [conRow]
    imul eax, eax, VGA_COLS
    movzx ecx, byte [conCol]
    add eax, ecx
    shl eax, 1
    add eax, VGA_BASE
    mov edi, eax
    pop ecx
    pop eax
    ret

; con_addr: al = row, dl = col -> edi
con_addr:
    push eax
    push ecx
    push edx
    movzx eax, al
    imul eax, eax, VGA_COLS
    movzx ecx, dl
    add eax, ecx
    shl eax, 1
    add eax, VGA_BASE
    mov edi, eax
    pop edx
    pop ecx
    pop eax
    ret

; con_at: al = character, edi = cell -> writes the character with conAttr
con_at:
    push eax
    mov [edi], al
    mov ah, [conAttr]
    mov [edi + 1], ah
    pop eax
    ret

; con_str_at: esi = NUL-terminated text, edi = cell
con_str_at:
    push eax
    push esi
.loop:
    mov al, [esi]
    test al, al
    jz .done
    call con_at
    add edi, 2
    inc esi
    jmp .loop
.done:
    pop esi
    pop eax
    ret

con_hide:                   ; restore whatever the block cursor covered
    cmp byte [conOn], 0
    je .out
    call con_cell
    mov al, [conSavedC]
    mov [edi], al
    mov al, [conSavedA]
    mov [edi + 1], al
    mov byte [conOn], 0
.out:
    ret

con_show:                   ; draw the block cursor over the current cell
    cmp byte [conVis], 0
    je .out
    cmp byte [conPhase], 0
    je .out
    call con_cell
    mov al, [edi]
    mov [conSavedC], al
    mov al, [edi + 1]
    mov [conSavedA], al
    mov al, 0xDB
    mov [edi], al
    mov al, [conSavedA]
    rol al, 4
    mov [edi + 1], al
    mov byte [conOn], 1
.out:
    ret

con_blink:                  ; one timer pulse: toggle the cursor phase
    xor byte [conPhase], 1
    cmp byte [conPhase], 0
    je .off
    call con_show
    ret
.off:
    call con_hide
    ret

con_title:                  ; rows 0..2: double-line band with the system name
    push eax
    push ecx
    push edi
    push esi
    mov al, [conAttr]
    mov [logAttr + 1], al
    mov byte [conAttr], ATTR_TITLE
    mov edi, VGA_BASE
    mov al, 0xC9
    call con_at
    mov edi, VGA_BASE + 2
    mov ecx, VGA_COLS - 2
    mov al, 0xCD
.top:
    call con_at
    add edi, 2
    dec ecx
    jnz .top
    mov edi, VGA_BASE + (VGA_COLS - 1) * 2
    mov al, 0xBB
    call con_at
    mov edi, VGA_BASE + 160
    mov al, 0xBA
    call con_at
    mov edi, VGA_BASE + 162
    mov ecx, VGA_COLS - 2
    mov al, 32
.mid:
    call con_at
    add edi, 2
    dec ecx
    jnz .mid
    mov edi, VGA_BASE + 160 + (VGA_COLS - 1) * 2
    mov al, 0xBA
    call con_at
    mov edi, VGA_BASE + 166
    mov esi, TITLE
    call con_str_at
    mov edi, VGA_BASE + 320
    mov al, 0xC8
    call con_at
    mov edi, VGA_BASE + 322
    mov ecx, VGA_COLS - 2
    mov al, 0xCD
.bot:
    call con_at
    add edi, 2
    dec ecx
    jnz .bot
    mov edi, VGA_BASE + 320 + (VGA_COLS - 1) * 2
    mov al, 0xBC
    call con_at
    mov al, [logAttr + 1]
    mov [conAttr], al
    pop esi
    pop edi
    pop ecx
    pop eax
    ret

con_bar:                 ; row 24: status line, restored after drawing
    push eax
    push ecx
    push edi
    push esi
    mov al, [conAttr]
    mov [logAttr + 1], al
    mov byte [conAttr], ATTR_STATUS
    mov edi, VGA_BASE + STATUS_ROW * 160
    mov ecx, VGA_COLS
.fill:
    mov al, 32
    call con_at
    add edi, 2
    dec ecx
    jnz .fill
    mov edi, VGA_BASE + STATUS_ROW * 160 + 2
    mov esi, statusBuf
    call con_str_at
    mov al, [logAttr + 1]
    mov [conAttr], al
    pop esi
    pop edi
    pop ecx
    pop eax
    ret

con_scroll:                 ; body rows BODY_TOP..BODY_BOT move up one line
    push eax
    push ecx
    push esi
    push edi
    mov esi, VGA_BASE + (BODY_TOP + 1) * 160
    mov edi, VGA_BASE + BODY_TOP * 160
    mov ecx, (BODY_BOT - BODY_TOP) * 160
    cld
    rep movsb
    mov edi, VGA_BASE + BODY_BOT * 160
    mov ecx, VGA_COLS
    mov ah, [conAttr]
    mov al, 32
.blank:
    mov [edi], al
    mov [edi + 1], ah
    add edi, 2
    dec ecx
    jnz .blank
    pop edi
    pop esi
    pop ecx
    pop eax
    ret

con_advance_row:            ; wrap the current row inside the body region
    cmp byte [conRow], BODY_BOT
    jbe .out
    mov byte [conRow], BODY_BOT
    call con_scroll
.out:
    ret

con_clear:
    call con_hide
    push eax
    push ecx
    push edi
    mov edi, VGA_BASE
    mov ecx, VGA_COLS * VGA_ROWS
    mov al, 32
    mov ah, [conAttr]
.fill:
    mov [edi], al
    mov [edi + 1], ah
    add edi, 2
    dec ecx
    jnz .fill
    pop edi
    pop ecx
    pop eax
    mov byte [conRow], 0
    mov byte [conCol], 0
    call con_title
    call con_bar
    mov byte [conRow], BODY_TOP
    mov byte [conCol], 0
    call con_show
    ret

con_newline:
    mov al, 13
    call con_putc
    mov al, 10
    call con_putc
    ret

con_putc:                   ; al = character
    push eax
    push ecx
    push edx
    mov [conChr], al
    cmp al, 13
    je .cr
    cmp al, 10
    je .lf
    cmp al, 8
    je .bs
    cmp al, 9
    je .tab
    call con_hide
    mov al, [conChr]
    call con_cell
    mov [edi], al
    mov ah, [conAttr]
    mov [edi + 1], ah
    inc byte [conCol]
    cmp byte [conCol], VGA_COLS
    jb .draw
    mov byte [conCol], 0
    inc byte [conRow]
    call con_advance_row
.draw:
    call con_show
    jmp .out
.cr:
    call con_hide
    mov byte [conCol], 0
    call con_show
    jmp .out
.lf:
    call con_hide
    inc byte [conRow]
    call con_advance_row
    call con_show
    jmp .out
.bs:
    call con_hide
    cmp byte [conCol], 0
    je .bsWrap
    dec byte [conCol]
    jmp .bsErase
.bsWrap:
    cmp byte [conRow], BODY_TOP
    jbe .out
    dec byte [conRow]
    mov byte [conCol], VGA_COLS - 1
.bsErase:
    call con_cell
    mov al, 32
    mov [edi], al
    mov ah, [conAttr]
    mov [edi + 1], ah
    call con_show
    jmp .out
.tab:
    call con_putc_space
    mov al, [conCol]
    test al, 7
    jnz .tab
    jmp .out
.out:
    pop edx
    pop ecx
    pop eax
    ret

con_putc_space:
    push eax
    call con_hide
    call con_cell
    mov al, 32
    mov [edi], al
    mov ah, [conAttr]
    mov [edi + 1], ah
    inc byte [conCol]
    cmp byte [conCol], VGA_COLS
    jb .draw
    mov byte [conCol], 0
    inc byte [conRow]
    call con_advance_row
.draw:
    call con_show
    pop eax
    ret

con_write:                   ; esi = bytes, ecx = length
    push eax
    push ecx
    push esi
.loop:
    test ecx, ecx
    jz .done
    mov al, [esi]
    inc esi
    call con_putc
    dec ecx
    jmp .loop
.done:
    pop esi
    pop ecx
    pop eax
    ret

con_write_z:                 ; esi = NUL-terminated text
    push ecx
    call l_strlen
    mov ecx, eax
    call con_write
    pop ecx
    ret

con_clamp:                  ; ecx = min(ecx, MSG_MAX)
    cmp ecx, MSG_MAX
    jbe .out
    mov ecx, MSG_MAX
.out:
    ret

; ---------------------------------------------------------------------------
; Keyboard: set-1 make codes, bit 7 set on a release.
; ---------------------------------------------------------------------------

con_key_input:              ; al = scancode
    push eax
    push ecx
    push edx
    push edi
    movzx eax, al
    cmp al, 0xE0
    jne .notPrefix
    mov byte [kbExt], 1
    jmp .out
.notPrefix:
    test al, 0x80
    jz .make
    and al, 0x7F
    cmp al, 0x2A
    je .shiftOff
    cmp al, 0x36
    je .shiftOff
    cmp al, 0x1D
    je .ctrlOff
    jmp .out
.shiftOff:
    mov byte [kbShift], 0
    jmp .out
.ctrlOff:
    mov byte [kbCtrl], 0
    jmp .out

.make:
    cmp al, 0x2A
    je .shiftOn
    cmp al, 0x36
    je .shiftOn
    cmp al, 0x1D
    je .ctrlOn
    cmp al, 0x3A
    je .caps
    cmp byte [kbExt], 0
    jne .extended
    cmp al, 0x1C
    je .enter
    cmp al, 0x0E
    je .back
    cmp al, 0x0F
    je .tabKey
    cmp al, 0x01
    je .esc
    movzx ecx, al
    cmp byte [kbShift], 0
    je .normTable
    mov dl, [kbShiftT + ecx]
    jmp .tableDone
.normTable:
    mov dl, [kbNorm + ecx]
.tableDone:
    test dl, dl
    jz .out
    cmp byte [kbCaps], 0
    je .noCaps
    cmp dl, 97
    jb .capsUpper
    cmp dl, 122
    ja .capsUpper
    sub dl, 32
    jmp .noCaps
.capsUpper:
    cmp dl, 65
    jb .noCaps
    cmp dl, 90
    ja .noCaps
    add dl, 32
.noCaps:
    cmp byte [kbCtrl], 0
    je .have
    cmp dl, 32
    jb .have
    and dl, 0x1F
.have:
    movzx edi, al
    call con_key_push
    jmp .out

.shiftOn:
    mov byte [kbShift], 1
    jmp .out
.ctrlOn:
    mov byte [kbCtrl], 1
    jmp .out
.caps:
    xor byte [kbCaps], 1
    jmp .out
.enter:
    mov dl, 13
    movzx edi, al
    call con_key_push
    jmp .out
.back:
    mov dl, 8
    movzx edi, al
    call con_key_push
    jmp .out
.tabKey:
    mov dl, 9
    movzx edi, al
    call con_key_push
    jmp .out
.esc:
    mov dl, 27
    movzx edi, al
    call con_key_push
    jmp .out

.extended:                  ; E0-prefixed: ASCII 0, scancode E0xx
    mov byte [kbExt], 0
    movzx edi, al
    or edi, 0xE000
    xor dl, dl
    cmp al, 0x1C
    je .extEnter
    cmp al, 0x48
    je .extended2
    cmp al, 0x50
    je .extended2
    cmp al, 0x4B
    je .extended2
    cmp al, 0x4D
    je .extended2
    cmp al, 0x47
    je .extended2
    cmp al, 0x4F
    je .extended2
    cmp al, 0x53
    je .extended2
    cmp al, 0x49
    je .extended2
    cmp al, 0x51
    je .extended2
    jmp .out
.extEnter:
    mov dl, 13
.extended2:
    call con_key_push
    jmp .out
.out:
    pop edi
    pop edx
    pop ecx
    pop eax
    ret

con_key_push:               ; dl = ASCII, edi = scancode
    push eax
    push ebx
    push ecx
    movzx eax, byte [kbTail]
    movzx ebx, byte [kbHead]
    lea ecx, [eax + 1]
    and ecx, 15
    cmp ecx, ebx
    je .full
    mov [kbAscii + eax], dl
    mov [kbScan + eax * 4], edi
    mov [kbTail], cl
.full:
    pop ecx
    pop ebx
    pop eax
    ret

con_key_pop:                ; -> eax = 1 and dl/edi set, or 0 when empty
    push ebx
    push ecx
    movzx eax, byte [kbHead]
    movzx ebx, byte [kbTail]
    cmp eax, ebx
    je .empty
    mov dl, [kbAscii + eax]
    mov edi, [kbScan + eax * 4]
    lea ecx, [eax + 1]
    and ecx, 15
    mov [kbHead], cl
    mov eax, 1
    jmp .out
.empty:
    xor eax, eax
.out:
    pop ecx
    pop ebx
    ret

con_pend_push:              ; ebx = pid waiting in GETKEY
    push eax
    push ecx
    push edx
    movzx edx, byte [pendTail]
    movzx ecx, byte [pendHead]
    lea eax, [edx + 1]
    and eax, 7
    cmp eax, ecx
    je .out
    mov [pendPid + edx * 4], ebx
    mov [pendTail], al
.out:
    pop edx
    pop ecx
    pop eax
    ret

con_pend_pop:               ; -> eax = pid, 0 when nobody waits
    push ecx
    push edx
    movzx edx, byte [pendHead]
    movzx ecx, byte [pendTail]
    cmp edx, ecx
    je .empty
    mov eax, [pendPid + edx * 4]
    lea ecx, [edx + 1]
    and ecx, 7
    mov [pendHead], cl
    jmp .out
.empty:
    xor eax, eax
.out:
    pop edx
    pop ecx
    ret

con_pump:                   ; hand queued keys to waiting GETKEY callers
.loop:
    mov al, [kbHead]
    cmp al, [kbTail]
    je .done
    call con_pend_pop
    test eax, eax
    jz .done
    mov ebx, eax
    call con_key_pop
    call con_key_send
    jmp .loop
.done:
    ret

con_key_send:               ; ebx = dst, dl = ASCII, edi = scancode
    push eax
    push ecx
    mov ecx, OUTBUF
    mov dword [ecx + M_TYPE], 1
    movzx eax, dl
    mov [ecx + M_ARG0], eax
    mov [ecx + M_ARG1], edi
    mov dword [ecx + M_ARG2], 0
    lea eax, [ecx + M_PAYLOAD]
    mov [ecx + M_DATAPTR], eax
    mov dword [ecx + M_DATALEN], 0
    mov eax, [myPid]
    mov [ecx + M_REPLY], eax
    mov dword [ecx + M_SEQ], 0
    call l_send
    pop ecx
    pop eax
    ret

con_hw_cursor:              ; CRTC 0x3D4/0x3D5, disabled while conHw is 0
    cmp byte [conHw], 0
    je .out
    push eax
    push ecx
    push edx
    movzx eax, byte [conRow]
    imul eax, eax, VGA_COLS
    movzx ecx, byte [conCol]
    add eax, ecx
    mov ecx, eax
    mov dx, 0x3D4
    mov al, 0x0A
    out dx, al
    inc dx
    mov al, 0x0D
    out dx, al
    dec dx
    mov al, 0x0B
    out dx, al
    inc dx
    mov al, 0x0E
    out dx, al
    dec dx
    mov al, 0x0E
    out dx, al
    inc dx
    mov eax, ecx
    shr eax, 8
    out dx, al
    dec dx
    mov al, 0x0F
    out dx, al
    inc dx
    mov eax, ecx
    out dx, al
    pop edx
    pop ecx
    pop eax
.out:
    ret

con_boot:
    mov byte [conAttr], ATTR_BODY
    mov byte [conRow], BODY_TOP
    mov byte [conCol], 0
    mov byte [conVis], 1
    mov byte [conPhase], 1
    mov byte [conOn], 0
    mov byte [conHw], 0
    mov byte [kbExt], 0
    mov byte [kbShift], 0
    mov byte [kbCaps], 0
    mov byte [kbCtrl], 0
    mov byte [kbHead], 0
    mov byte [kbTail], 0
    mov byte [pendHead], 0
    mov byte [pendTail], 0
    mov edi, statusBuf
    mov esi, DEFSTATUS
    call con_write_copy
    call con_clear
    ret

con_write_copy:              ; esi -> edi, NUL-terminated
    push eax
.loop:
    mov al, [esi]
    mov [edi], al
    inc esi
    inc edi
    test al, al
    jnz .loop
    pop eax
    ret

conRow:     resb 1
conCol:     resb 1
conAttr:    resb 1
conVis:     resb 1
conPhase:   resb 1
conOn:      resb 1
conHw:      resb 1
logAttr:    resb 2
conChr:     resb 1
conSavedC:  resb 1
conSavedA:  resb 1
kbShift:    resb 1
kbCaps:     resb 1
kbCtrl:     resb 1
kbExt:      resb 1
kbHead:     resb 1
kbTail:     resb 1
pendHead:   resb 1
pendTail:   resb 1
statusLen:  resd 1
kbAscii:    resb 16
kbScan:     resd 16
pendPid:    resd 8
statusBuf:  resb 80

TITLE:      db " HYN32 32-bit microkernel  -  80x25 CP437 console ", 0
DEFSTATUS:  db "HYN32 ready", 0
LOGPREFIX:  db "kern: ", 0

; set-1 make code to ASCII, unshifted and shifted; 0 means no character.
kbNorm:
    db 0, 27, 49, 50, 51, 52, 53, 54, 55, 56, 57, 48, 45, 61, 8, 9
    db 113, 119, 101, 114, 116, 121, 117, 105, 111, 112, 91, 93, 13, 0, 97, 115
    db 100, 102, 103, 104, 106, 107, 108, 59, 39, 96, 0, 92, 122, 120, 99, 118
    db 98, 110, 109, 44, 46, 47, 0, 42, 0, 32, 0, 0, 0, 0, 0, 0
    db 0, 0, 0, 0, 0, 0, 0, 55, 56, 57, 45, 52, 53, 54, 43, 49
    db 50, 51, 48, 46, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0
    db 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0
    db 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0

kbShiftT:
    db 0, 27, 33, 64, 35, 36, 37, 94, 38, 42, 40, 41, 95, 43, 8, 9
    db 81, 87, 69, 82, 84, 89, 85, 73, 79, 80, 123, 125, 13, 0, 65, 83
    db 68, 70, 71, 72, 74, 75, 76, 58, 34, 126, 0, 124, 90, 88, 67, 86
    db 66, 78, 77, 60, 62, 63, 0, 42, 0, 32, 0, 0, 0, 0, 0, 0
    db 0, 0, 0, 0, 0, 0, 0, 55, 56, 57, 45, 52, 53, 54, 43, 49
    db 50, 51, 48, 46, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0
    db 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0
    db 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0
`;

  var ATA_SRV = String.raw`; ---------------------------------------------------------------------------
; ATA.SRV: LBA28 PIO on the primary channel, 0x1F0-0x1F7 and 0x3F6.
;
; The kernel starts this task with IOPL 3 (KERNEL-CONTRACT 3), which is the only
; reason the in/out instructions below are legal; every other task traps.  The
; same capability makes this server the ring-3 port broker for the two devices
; the shell needs and cannot reach itself: the CMOS clock (0x70/0x71) and the
; 0x92 fast-reset latch.
;
; Protocol (reply type 1, arg0 = 0 ok / 1 error, arg1 = payload bytes):
;   1 READ      arg0 = LBA, arg1 = sector count, arg2 = byte offset into the
;               request, payload byte 0 = the chunk starting at that offset
;   2 WRITE     arg0 = LBA, arg1 = sector count, arg2 = byte offset, payload
;   3 IDENTIFY  arg2 = chunk offset (0 or 256) of the 512-byte block
;   4 CLOCK     arg0 = hour/min/sec, arg1 = year/month/day  (extension)
;   5 RESET     pulse port 0x92 bit 0                       (extension)
;
; A sector is 512 bytes and an IPC payload holds 256, so a caller pages through
; a sector with arg2 = 0 then 256.  The sector cache keeps the second half from
; touching the drive twice.
; ---------------------------------------------------------------------------

ATA_DATA    equ 0x1F0
ATA_ERR     equ 0x1F1
ATA_NSEC    equ 0x1F2
ATA_LBA0    equ 0x1F3
ATA_LBA1    equ 0x1F4
ATA_LBA2    equ 0x1F5
ATA_DEV     equ 0x1F6
ATA_CMD     equ 0x1F7
ATA_ALT     equ 0x3F6
ATA_IDB     equ 0x01012000

srv_main:
    call l_init
.main:
    mov ecx, INBUF
    mov ebx, [myPid]
    call l_recv
    mov eax, [INBUF + M_TYPE]
    cmp eax, ATA_READ
    je .read
    cmp eax, ATA_WRITE
    je .write
    cmp eax, ATA_IDENTIFY
    je .identify
    cmp eax, ATA_CLOCK
    je .clock
    cmp eax, ATA_RESET
    je .reset
    jmp .main

; A request names a byte window inside the sector range it transfers; the
; window start selects both the sector and the offset inside it.
.read:
    mov eax, [INBUF + M_ARG2]
    mov edx, eax
    shr eax, 9
    and edx, 511
    add eax, [INBUF + M_ARG0]
    mov ebx, eax
    call at_load
    test eax, eax
    jnz .rFail
    mov esi, ATA_SEC
    add esi, edx
    mov ecx, 512
    sub ecx, edx
    cmp ecx, MSG_MAX
    jbe .rLenOk
    mov ecx, MSG_MAX
.rLenOk:
    push ecx
    mov edi, OUTBUF + M_PAYLOAD
    call l_memcpy
    pop ecx
    mov edi, OUTBUF
    mov dword [edi + M_TYPE], 1
    mov dword [edi + M_ARG0], 0
    mov [edi + M_ARG1], ecx
    call at_send_reply
    jmp .main
.rFail:
    mov edi, OUTBUF
    mov dword [edi + M_TYPE], 1
    mov dword [edi + M_ARG0], 1
    mov dword [edi + M_ARG1], 0
    xor ecx, ecx
    call at_send_reply
    jmp .main

.write:
    mov eax, [INBUF + M_ARG2]
    mov edx, eax
    shr eax, 9
    and edx, 511
    add eax, [INBUF + M_ARG0]
    mov ebx, eax
    call at_load
    test eax, eax
    jnz .wFail
    mov ecx, [INBUF + M_DATALEN]
    cmp ecx, MSG_MAX
    jbe .wLenOk
    mov ecx, MSG_MAX
.wLenOk:
    mov eax, 512
    sub eax, edx
    cmp ecx, eax
    jbe .capOk
    mov ecx, eax
.capOk:
    test ecx, ecx
    jz .noData
    mov esi, INBUF + M_PAYLOAD
    mov edi, ATA_SEC
    add edi, edx
    call l_memcpy
.noData:
    mov ebx, [ataLba]
    call at_store
    test eax, eax
    jnz .wFail
    mov edi, OUTBUF
    mov dword [edi + M_TYPE], 1
    mov dword [edi + M_ARG0], 0
    mov dword [edi + M_ARG1], 0
    xor ecx, ecx
    call at_send_reply
    jmp .main
.wFail:
    mov edi, OUTBUF
    mov dword [edi + M_TYPE], 1
    mov dword [edi + M_ARG0], 1
    mov dword [edi + M_ARG1], 0
    xor ecx, ecx
    call at_send_reply
    jmp .main

.identify:
    call at_identify
    test eax, eax
    jnz .wFail
    mov edx, [INBUF + M_ARG2]
    and edx, 511
    mov esi, ATA_IDB
    add esi, edx
    mov ecx, 512
    sub ecx, edx
    cmp ecx, MSG_MAX
    jbe .iLenOk
    mov ecx, MSG_MAX
.iLenOk:
    push ecx
    mov edi, OUTBUF + M_PAYLOAD
    call l_memcpy
    pop ecx
    mov edi, OUTBUF
    mov dword [edi + M_TYPE], 1
    mov dword [edi + M_ARG0], 0
    mov [edi + M_ARG1], ecx
    call at_send_reply
    jmp .main

.clock:
    call at_clock
    jmp .main

.reset:
    mov edi, OUTBUF
    mov dword [edi + M_TYPE], 1
    mov dword [edi + M_ARG0], 0
    mov dword [edi + M_ARG1], 0
    xor ecx, ecx
    call at_send_reply
    in al, 0x92
    or al, 0x03
    out 0x92, al
    jmp .main

; ---------------------------------------------------------------------------
; Controller primitives.
; ---------------------------------------------------------------------------

at_delay:                   ; 400 ns bus settle: four reads of the alt status
    push eax
    push edx
    mov edx, ATA_ALT
    in al, dx
    in al, dx
    in al, dx
    in al, dx
    pop edx
    pop eax
    ret

at_wait:                    ; -> eax = 0 when DRQ is up and ERR/DF are clear
    push ecx
    push edx
    mov ecx, 0x00080000
.loop:
    mov edx, ATA_CMD
    in al, dx
    test al, 0x80
    jnz .again
    test al, 0x20
    jnz .err
    test al, 0x01
    jnz .err
    test al, 0x08
    jnz .ok
.again:
    dec ecx
    jnz .loop
    jmp .err
.ok:
    xor eax, eax
    jmp .out
.err:
    mov eax, 1
.out:
    pop edx
    pop ecx
    ret

at_setup:                   ; ebx = LBA -> address registers loaded, drive selected
    push eax
    push edx
    mov eax, ebx
    shr eax, 24
    and eax, 0x0F
    or eax, 0xE0
    mov edx, ATA_DEV
    out dx, al
    call at_delay
    mov eax, 1
    mov edx, ATA_NSEC
    out dx, al
    mov eax, ebx
    mov edx, ATA_LBA0
    out dx, al
    mov eax, ebx
    shr eax, 8
    mov edx, ATA_LBA1
    out dx, al
    mov eax, ebx
    shr eax, 16
    mov edx, ATA_LBA2
    out dx, al
    call at_delay
    pop edx
    pop eax
    ret

at_load:                    ; ebx = LBA -> eax = 0/1, sector in ATA_SEC
    push ebx
    push ecx
    push edx
    push edi
    cmp dword [ataValid], 0
    je .miss
    cmp [ataLba], ebx
    jne .miss
    xor eax, eax
    jmp .out
.miss:
    mov dword [ataValid], 0
    call at_setup
    mov al, 0x20
    mov edx, ATA_CMD
    out dx, al
    call at_wait
    test eax, eax
    jnz .err
    cld
    mov edi, ATA_SEC
    mov dx, ATA_DATA
    mov ecx, 256
    rep insw
    mov [ataLba], ebx
    mov dword [ataValid], 1
    xor eax, eax
    jmp .out
.err:
    mov eax, 1
.out:
    pop edi
    pop edx
    pop ecx
    pop ebx
    ret

at_store:                   ; ebx = LBA, data in ATA_SEC -> eax = 0/1
    push ebx
    push ecx
    push edx
    push esi
    call at_setup
    mov al, 0x30
    mov edx, ATA_CMD
    out dx, al
    call at_wait
    test eax, eax
    jnz .err
    cld
    mov esi, ATA_SEC
    mov dx, ATA_DATA
    mov ecx, 256
    rep outsw
    mov [ataLba], ebx
    mov dword [ataValid], 1
    xor eax, eax
    jmp .out
.err:
    mov eax, 1
.out:
    pop esi
    pop edx
    pop ecx
    pop ebx
    ret

at_identify:                ; -> eax = 0/1, 512 bytes of IDENTIFY data in ATA_IDB
    push ecx
    push edx
    push edi
    mov eax, 0xA0
    mov edx, ATA_DEV
    out dx, al
    call at_delay
    mov al, 0xEC
    mov edx, ATA_CMD
    out dx, al
    call at_wait
    test eax, eax
    jnz .out
    cld
    mov edi, ATA_IDB
    mov dx, ATA_DATA
    mov ecx, 256
    rep insw
    xor eax, eax
.out:
    pop edi
    pop edx
    pop ecx
    ret

at_cmos:                    ; al = CMOS register -> al = value
    push ecx
    push edx
    movzx ecx, al
    mov al, cl
    out 0x70, al
    in al, 0x71
    pop edx
    pop ecx
    ret

at_bcd:                     ; al = packed BCD -> eax = binary
    movzx eax, al
    movzx ecx, al
    shr eax, 4
    imul eax, eax, 10
    and ecx, 0x0F
    add eax, ecx
    ret

at_clock:                   ; read the RTC and reply hour/min/sec and year/month/day
    push eax
    push ecx
    mov ecx, 0x00010000
.wait:
    mov al, 0x0A
    call at_cmos
    test al, 0x80
    jz .ready
    dec ecx
    jnz .wait
.ready:
    mov al, 0x00
    call at_cmos
    mov [clkSec], al
    mov al, 0x02
    call at_cmos
    mov [clkMin], al
    mov al, 0x04
    call at_cmos
    mov [clkHour], al
    mov al, 0x07
    call at_cmos
    mov [clkDay], al
    mov al, 0x08
    call at_cmos
    mov [clkMon], al
    mov al, 0x09
    call at_cmos
    mov [clkYear], al
    mov al, 0x06
    call at_cmos
    mov [clkDow], al
    mov al, 0x0B
    call at_cmos
    test al, 0x04
    jnz .binary
    mov al, [clkSec]
    call at_bcd
    mov [clkSec], al
    mov al, [clkMin]
    call at_bcd
    mov [clkMin], al
    mov al, [clkHour]
    and al, 0x7F
    call at_bcd
    mov [clkHour], al
    mov al, [clkDay]
    call at_bcd
    mov [clkDay], al
    mov al, [clkMon]
    call at_bcd
    mov [clkMon], al
    mov al, [clkYear]
    call at_bcd
    mov [clkYear], al
.binary:
    movzx eax, byte [clkSec]
    movzx ecx, byte [clkMin]
    shl ecx, 8
    or eax, ecx
    movzx ecx, byte [clkHour]
    shl ecx, 16
    or eax, ecx
    mov edi, OUTBUF
    mov [edi + M_ARG0], eax
    movzx eax, byte [clkDay]
    movzx ecx, byte [clkMon]
    shl ecx, 8
    or eax, ecx
    movzx ecx, byte [clkYear]
    add ecx, 2000
    shl ecx, 16
    or eax, ecx
    mov [edi + M_ARG1], eax
    movzx eax, byte [clkDow]
    mov [edi + M_ARG2], eax
    mov dword [edi + M_TYPE], 1
    xor ecx, ecx
    call at_send_reply
    pop ecx
    pop eax
    ret

at_send_reply:              ; ecx = payload length already in OUTBUF+32
    push eax
    push ecx
    push edi
    mov edi, OUTBUF
    lea eax, [edi + M_PAYLOAD]
    mov [edi + M_DATAPTR], eax
    mov [edi + M_DATALEN], ecx
    mov eax, [myPid]
    mov [edi + M_REPLY], eax
    mov dword [edi + M_SEQ], 0
    mov ebx, [INBUF + M_REPLY]
    test ebx, ebx
    jz .out
    mov ecx, OUTBUF
    call l_send
.out:
    pop edi
    pop ecx
    pop eax
    ret

ATA_SEC     equ 0x01011000
ataLba:     resd 1
ataValid:   resd 1
clkSec:     resb 1
clkMin:     resb 1
clkHour:    resb 1
clkDay:     resb 1
clkMon:     resb 1
clkYear:    resb 1
clkDow:     resb 1
`;

  var FS_SRV = String.raw`; ---------------------------------------------------------------------------
; FS.SRV: HYFS on top of ATA.SRV (KERNEL-CONTRACT 5).
;
; Layout (I486.Disk): sector 0 boot, sector 1 superblock, sectors 2..9 the
; directory of 256 entries of 32 bytes, data from sector 12 in 4-sector
; clusters.  An entry is name[12], cluster u32 at 12, size u32 at 16, attr at
; 20.  Files are contiguous from their first cluster, so an offset maps to
; cluster + offset/2048 and then to a sector inside it.
;
; Every block read and write is an IPC call to "ata" and every reply carries at
; most 256 bytes, so files move in sector-bounded chunks; a READ or WRITE stops
; at the end of the current sector and reports how much it moved.
;
; Protocol (reply type 1, arg0 = status / handle / bytes, arg1 = size or total):
;   1 DIR     arg2 = chunk offset -> arg1 = listing length, payload = text
;   2 OPEN    payload = name       -> arg0 = handle, arg1 = size
;   3 READ    arg0 = handle, arg1 = offset -> arg0 = bytes, payload = data
;   4 WRITE   arg0 = handle, arg1 = offset, payload = data -> arg0 = bytes
;   5 CLOSE   arg0 = handle
;   6 DELETE  payload = name       -> arg0 = 0 ok / 1 error
;   7 SAVE    arg2 = 1 begins a file (payload = name, arg1 = size), then
;             arg2 = 0 appends its payload; arg1 = bytes stored so far
; ---------------------------------------------------------------------------

SUPER_LBA   equ 1
DIR_LBA     equ 2
DIR_SECS    equ 8
ENT_SZ      equ 32
ENT_MAX     equ 128                 ; DIR_SECS * SECT_BYTES / ENT_SZ: the cached window

ENT_CLUSTER equ 12
ENT_SIZE    equ 16
ENT_ATTR    equ 20
CLUS_BYTES  equ 2048
SECT_BYTES  equ 512

; Failure stages recorded in fxErr so a test (or the shell) can tell what broke.
FERR_DENIED     equ 10      ; a handler refused the request
FERR_ATA_CALL   equ 11      ; the IPC call to ATA.SRV failed
FERR_ATA_REPLY  equ 12      ; ATA.SRV answered with a nonzero status
FERR_MOUNT      equ 13      ; a superblock or directory sector did not read
FERR_MAGIC      equ 14      ; the superblock magic is not HYFS
FERR_NOT_READY  equ 15      ; the request arrived while the volume was not mounted
FERR_TYPE       equ 16      ; unknown message type

FS_DIRBUF   equ 0x01013000
FS_SEC      equ 0x01014000
FS_LIST     equ 0x01015000
FS_PEND     equ 0x01017000

srv_main:
    call l_init
    call fx_mount
fx_loop:
    cmp dword [fsStashed], 0
    je .fresh
    mov dword [fsStashed], 0
    mov esi, FS_PEND
    mov edi, INBUF
    mov ecx, M_PAYLOAD + MSG_MAX
    call l_memcpy
    jmp fx_dispatch
.fresh:
    mov ecx, INBUF
    mov ebx, [myPid]
    call l_recv
fx_dispatch:
    inc dword [fxCalls]
    mov eax, [INBUF + M_REPLY]  ; the ATA reply overwrites INBUF, so remember it
    mov [fxWho], eax
    mov eax, [INBUF + M_TYPE]
    cmp eax, FS_DIR
    je fx_h_dir
    cmp eax, FS_OPEN
    je fx_h_open
    cmp eax, FS_READ
    je fx_h_read
    cmp eax, FS_WRITE
    je fx_h_write
    cmp eax, FS_CLOSE
    je fx_h_close
    cmp eax, FS_DELETE
    je fx_h_delete
    cmp eax, FS_SAVE
    je fx_h_save
    mov dword [fxErr], FERR_TYPE
    mov [fxErrArg], eax
    jmp fx_loop

; ---------------------------------------------------------------------------
; Mount: superblock sanity plus the whole directory cached in FS_DIRBUF.
; ---------------------------------------------------------------------------
fx_mount:
    mov ebx, S_ATA
    mov eax, SYS_PORT_OF
    int 0x30
    mov [ataPid], eax
    mov ebx, SUPER_LBA
    mov edi, FS_SEC
    call fx_read_sector
    test eax, eax
    jnz .failSuper
    cmp dword [FS_SEC], 0x53465948
    jne .failMagic
    mov eax, [FS_SEC + 0x0C]
    mov [fsSectors], eax
    mov dword [fsDirSec], 0
.more:
    cmp dword [fsDirSec], DIR_SECS
    jae .ok
    mov eax, [fsDirSec]
    shl eax, 9
    mov edi, FS_DIRBUF
    add edi, eax
    mov ebx, DIR_LBA
    add ebx, [fsDirSec]
    call fx_read_sector
    test eax, eax
    jnz .fail
    inc dword [fsDirSec]
    jmp .more
.ok:
    mov dword [fsReady], 1
    ret
.failSuper:
    mov dword [fxErr], FERR_MOUNT
    mov dword [fxErrArg], SUPER_LBA
    jmp .fail
.failMagic:
    mov dword [fxErr], FERR_MAGIC
    mov dword [fxErrArg], 0
.fail:
    mov dword [fsReady], 0
    ret

; ---------------------------------------------------------------------------
; ATA client side.
; ---------------------------------------------------------------------------
fx_ata:                     ; OUTBUF prepared -> eax = 0 ok / 1 error
    push ecx
    push edx
    push edi
    inc dword [fxAtaCalls]
    mov edi, OUTBUF
    lea eax, [edi + M_PAYLOAD]
    mov [edi + M_DATAPTR], eax
    mov dword [edi + M_REPLY], 0
    mov dword [edi + M_SEQ], 0
    mov ecx, OUTBUF
    mov edx, INBUF
    mov ebx, [ataPid]
    call l_call
    test eax, eax
    jnz .callBad
.wait:
    ; A client request that lands while this task waits in call() is delivered
    ; as if it were the reply; park it and wait for the real one.
    mov eax, [INBUF + M_REPLY]
    cmp eax, [ataPid]
    je .got
    call fx_stash
    mov ecx, INBUF
    mov ebx, [myPid]
    call l_recv
    jmp .wait
.got:
    mov eax, [INBUF + M_ARG0]
    test eax, eax
    jz .out
    mov dword [fxErr], FERR_ATA_REPLY
    mov [fxErrArg], eax
    mov eax, 1
    jmp .out
.callBad:
    mov dword [fxErr], FERR_ATA_CALL
    mov [fxErrArg], eax
    mov eax, 1
.out:
    pop edi
    pop edx
    pop ecx
    ret

fx_stash:                   ; park one stray message so it is served after the mount
    cmp dword [fsStashed], 0
    jne .done
    push eax
    push ecx
    push esi
    push edi
    mov esi, INBUF
    mov edi, FS_PEND
    mov ecx, M_PAYLOAD + MSG_MAX
    call l_memcpy
    mov dword [fsStashed], 1
    pop edi
    pop esi
    pop ecx
    pop eax
.done:
    ret

fx_read_sector:             ; ebx = LBA, edi = 512-byte buffer -> eax = 0/1
    push ebx
    push ecx
    push edx
    push esi
    push edi
    mov [fxLba], ebx
    mov [fxBuf], edi
    mov dword [fxChunk], 0
.next:
    mov ecx, OUTBUF
    mov dword [ecx + M_TYPE], ATA_READ
    mov eax, [fxLba]
    mov [ecx + M_ARG0], eax
    mov dword [ecx + M_ARG1], 1
    mov eax, [fxChunk]
    mov [ecx + M_ARG2], eax
    mov dword [ecx + M_DATALEN], 0
    call fx_ata
    test eax, eax
    jnz .fail
    mov esi, INBUF + M_PAYLOAD
    mov edi, [fxBuf]
    add edi, [fxChunk]
    mov ecx, 256
    call l_memcpy
    add dword [fxChunk], 256
    cmp dword [fxChunk], 512
    jb .next
    xor eax, eax
    jmp .out
.fail:
    mov eax, 1
.out:
    pop edi
    pop esi
    pop edx
    pop ecx
    pop ebx
    ret

fx_write_sector:            ; ebx = LBA, edi = 512-byte buffer -> eax = 0/1
    push ebx
    push ecx
    push edx
    push esi
    push edi
    mov [fxLba], ebx
    mov [fxBuf], edi
    mov dword [fxChunk], 0
.next:
    mov ecx, OUTBUF
    mov dword [ecx + M_TYPE], ATA_WRITE
    mov eax, [fxLba]
    mov [ecx + M_ARG0], eax
    mov dword [ecx + M_ARG1], 1
    mov eax, [fxChunk]
    mov [ecx + M_ARG2], eax
    mov dword [ecx + M_DATALEN], 256
    mov esi, [fxBuf]
    add esi, [fxChunk]
    mov edi, OUTBUF + M_PAYLOAD
    mov ecx, 256
    call l_memcpy
    call fx_ata
    test eax, eax
    jnz .fail
    add dword [fxChunk], 256
    cmp dword [fxChunk], 512
    jb .next
    xor eax, eax
    jmp .out
.fail:
    mov eax, 1
.out:
    pop edi
    pop esi
    pop edx
    pop ecx
    pop ebx
    ret

; ---------------------------------------------------------------------------
; Directory helpers.
; ---------------------------------------------------------------------------

fx_find:                    ; esi = 12-byte name -> eax = entry index or -1
    push ecx
    push edx
    push esi
    push edi
    xor ecx, ecx
.loop:
    cmp ecx, ENT_MAX
    jae .none
    mov eax, ecx
    shl eax, 5
    add eax, FS_DIRBUF
    cmp byte [eax], 0
    je .next
    mov edi, eax
    call fx_name_eq
    test eax, eax
    jnz .hit
.next:
    inc ecx
    jmp .loop
.hit:
    mov eax, ecx
    jmp .out
.none:
    mov eax, -1
.out:
    pop edi
    pop esi
    pop edx
    pop ecx
    ret

fx_name_eq:                 ; esi = search name, edi = entry name -> eax = 1/0
    push ecx
    push edx
    xor ecx, ecx
.loop:
    cmp ecx, 12
    jae .yes
    mov al, [esi + ecx]
    mov dl, [edi + ecx]
    cmp al, dl
    jne .diff
    test al, al
    jz .yes
    inc ecx
    jmp .loop
.diff:
    test al, al
    jnz .no
    test dl, dl
    jz .yes
.no:
    xor eax, eax
    jmp .out
.yes:
    mov eax, 1
.out:
    pop edx
    pop ecx
    ret

fx_free_slot:               ; -> eax = index of a free entry, or -1
    push ecx
    xor ecx, ecx
.loop:
    cmp ecx, ENT_MAX
    jae .none
    mov eax, ecx
    shl eax, 5
    add eax, FS_DIRBUF
    cmp byte [eax], 0
    je .hit
    inc ecx
    jmp .loop
.hit:
    mov eax, ecx
    jmp .out
.none:
    mov eax, -1
.out:
    pop ecx
    ret

fx_entry_of:                ; eax = entry index -> edi = entry pointer
    shl eax, 5
    add eax, FS_DIRBUF
    mov edi, eax
    ret

fx_flush_entry:             ; edi = entry pointer -> eax = 0 ok / 1 error
    push ebx
    push ecx
    push edx
    push esi
    push edi
    mov eax, edi
    sub eax, FS_DIRBUF
    shr eax, 5
    shr eax, 4                  ; directory sector index
    mov [fxDirSec], eax
    shl eax, 9
    mov esi, FS_DIRBUF
    add esi, eax
    mov edi, FS_SEC
    mov ecx, 512
    call l_memcpy
    mov ebx, DIR_LBA
    add ebx, [fxDirSec]
    mov edi, FS_SEC
    call fx_write_sector
    pop edi
    pop esi
    pop edx
    pop ecx
    pop ebx
    ret

; ---------------------------------------------------------------------------
; Handles: a slot holds entry index + 1; the handle handed out is slot + 1.
; ---------------------------------------------------------------------------
fx_handle_alloc:            ; edi = entry index -> eax = handle or 0
    push ecx
    xor ecx, ecx
.loop:
    cmp ecx, 8
    jae .full
    cmp dword [fxSlots + ecx * 4], 0
    je .hit
    inc ecx
    jmp .loop
.hit:
    lea eax, [edi + 1]
    mov [fxSlots + ecx * 4], eax
    lea eax, [ecx + 1]
    jmp .out
.full:
    xor eax, eax
.out:
    pop ecx
    ret

fx_handle_entry:            ; eax = handle -> edi = entry pointer, eax = 0/1
    push ecx
    test eax, eax
    jz .bad
    cmp eax, 8
    ja .bad
    dec eax
    mov ecx, [fxSlots + eax * 4]
    test ecx, ecx
    jz .bad
    dec ecx
    mov edi, ecx
    shl edi, 5
    add edi, FS_DIRBUF
    xor eax, eax
    jmp .out
.bad:
    mov eax, 1
.out:
    pop ecx
    ret

fx_reply:                   ; eax = arg0, ebx = arg1, ecx = payload length
    push edi
    mov edi, OUTBUF
    mov dword [edi + M_TYPE], 1
    mov [edi + M_ARG0], eax
    mov [edi + M_ARG1], ebx
    mov eax, [edi + M_ARG0]
    test eax, eax
    jnz .stage
    mov dword [fxErr], 0     ; a success clears the record before it is reported
    mov dword [fxErrArg], 0
.stage:
    mov eax, [fxErr]         ; stage of this request, 0 when it worked
    mov [edi + M_ARG2], eax
    lea eax, [edi + M_PAYLOAD]
    mov [edi + M_DATAPTR], eax
    mov [edi + M_DATALEN], ecx
    mov eax, [myPid]
    mov [edi + M_REPLY], eax
    mov dword [edi + M_SEQ], 0
    mov ebx, [fxWho]
    test ebx, ebx
    jz .out
    mov ecx, OUTBUF
    call l_send
.out:
    pop edi
    ret

fx_fail:
    cmp dword [fxErr], 0
    jne .go
    mov dword [fxErr], FERR_DENIED
.go:
    mov eax, 1
    mov ebx, 0
    xor ecx, ecx
    call fx_reply
    jmp fx_loop

; ---------------------------------------------------------------------------
; Listing formatter.
; ---------------------------------------------------------------------------
fx_emit_str:                ; esi = NUL-terminated text
    push eax
    push edi
.loop:
    mov al, [esi]
    test al, al
    jz .done
    mov edi, [fxCur]
    mov [edi], al
    inc edi
    mov [fxCur], edi
    inc esi
    jmp .loop
.done:
    pop edi
    pop eax
    ret

fx_emit_strn:               ; esi = bytes, ecx = count
    push eax
    push edi
    mov edi, [fxCur]
    call l_memcpy
    mov [fxCur], edi
    pop edi
    pop eax
    ret

fx_emit_pad:                ; al = fill byte, ecx = count
    push eax
    push ecx
    push edi
    mov edi, [fxCur]
    push ecx
    call l_memset
    pop ecx
    add [fxCur], ecx
    pop edi
    pop ecx
    pop eax
    ret

fx_emit_num:                ; eax = value, ebx = minimum width
    push eax
    push ebx
    push ecx
    push edx
    push edi
    mov edi, SYSBUF + 128
    call l_itoa
    mov ecx, edi
    sub ecx, SYSBUF + 128
    mov [fxDigits], ecx
    mov eax, ebx
    sub eax, ecx
    jbe .noPad
    mov ecx, eax
    mov al, 32
    call fx_emit_pad
.noPad:
    mov esi, SYSBUF + 128
    mov ecx, [fxDigits]
    call fx_emit_strn
    pop edi
    pop edx
    pop ecx
    pop ebx
    pop eax
    ret

fx_emit_hex4:               ; eax = value -> four upper-case hex digits
    push eax
    push ecx
    push edx
    push edi
    mov edx, eax
    mov ecx, 4
.loop:
    mov eax, edx
    shr eax, 12
    and eax, 0x0F
    mov al, [HEXDIG + eax]
    mov edi, [fxCur]
    mov [edi], al
    inc edi
    mov [fxCur], edi
    shl edx, 4
    dec ecx
    jnz .loop
    pop edi
    pop edx
    pop ecx
    pop eax
    ret

fx_emit_name:               ; edi = entry -> name padded to 12 columns
    push eax
    push ecx
    push edi
    xor ecx, ecx
.loop:
    cmp ecx, 12
    jae .pad
    mov al, [edi + ecx]
    test al, al
    jz .pad
    mov edx, [fxCur]
    mov [edx], al
    inc edx
    mov [fxCur], edx
    inc ecx
    jmp .loop
.pad:
    mov eax, 12
    sub eax, ecx
    jbe .done
    mov ecx, eax
    mov al, 32
    call fx_emit_pad
.done:
    pop edi
    pop ecx
    pop eax
    ret

; ---------------------------------------------------------------------------
; DIR: format the listing, then answer the chunk at arg2.
; ---------------------------------------------------------------------------
fx_h_dir:
    cmp dword [fsReady], 0
    jne .ready
    mov dword [fxErr], FERR_NOT_READY
    jmp fx_fail
.ready:
    mov dword [fxCur], FS_LIST
    mov esi, S_DIRHEAD
    call fx_emit_str
    mov esi, S_DIRVOL
    call fx_emit_str
    mov dword [fxCount], 0
    mov dword [fxByteTotal], 0
    mov dword [fxEp], FS_DIRBUF
    mov dword [fxN], ENT_MAX
.scan:
    mov edi, [fxEp]
    cmp byte [edi], 0
    je .skip
    call fx_emit_name
    mov edi, [fxEp]
    mov eax, [edi + ENT_SIZE]
    mov ebx, 8
    push eax
    call fx_emit_num
    pop eax
    add [fxByteTotal], eax
    inc dword [fxCount]
    mov al, 32
    mov ecx, 2
    call fx_emit_pad
    mov edi, [fxEp]
    mov eax, [edi + ENT_CLUSTER]
    call fx_emit_hex4
    mov esi, S_EOL
    call fx_emit_str
.skip:
    add dword [fxEp], ENT_SZ
    dec dword [fxN]
    jnz .scan
    mov eax, [fxCount]
    mov ebx, 10
    call fx_emit_num
    mov esi, S_TAILA
    call fx_emit_str
    mov eax, [fxByteTotal]
    mov ebx, 10
    call fx_emit_num
    mov esi, S_TAILB
    call fx_emit_str
    mov eax, [fxCur]
    sub eax, FS_LIST
    mov [fxTotal], eax
    mov edx, [INBUF + M_ARG2]
    cmp edx, eax
    jae .empty
    mov ecx, eax
    sub ecx, edx
    cmp ecx, MSG_MAX
    jbe .lenOk
    mov ecx, MSG_MAX
.lenOk:
    push ecx
    mov esi, FS_LIST
    add esi, edx
    mov edi, OUTBUF + M_PAYLOAD
    call l_memcpy
    pop ecx
    mov ebx, [fxTotal]
    xor eax, eax
    call fx_reply
    jmp fx_loop
.empty:
    mov ebx, [fxTotal]
    xor eax, eax
    xor ecx, ecx
    call fx_reply
    jmp fx_loop

; ---------------------------------------------------------------------------
; OPEN
; ---------------------------------------------------------------------------
fx_h_open:
    cmp dword [fsReady], 0
    jne .ready
    mov dword [fxErr], FERR_NOT_READY
    jmp fx_open_bad
.ready:
    mov esi, INBUF + M_PAYLOAD
    call fx_find
    cmp eax, -1
    je fx_open_bad
    mov edi, eax
    call fx_handle_alloc
    test eax, eax
    jz fx_open_bad
    mov [fxHandle], eax
    mov eax, edi                ; the allocator keeps the entry index in edi
    call fx_entry_of
    mov ebx, [edi + ENT_SIZE]
    mov eax, [fxHandle]
    xor ecx, ecx
    call fx_reply
    jmp fx_loop
fx_open_bad:
    xor eax, eax
    xor ebx, ebx
    xor ecx, ecx
    call fx_reply
    jmp fx_loop

; ---------------------------------------------------------------------------
; READ: sector-bounded, the byte count comes back in arg0.
; ---------------------------------------------------------------------------
fx_h_read:
    mov eax, [INBUF + M_ARG0]
    call fx_handle_entry
    test eax, eax
    jnz fx_fail
    mov [fxEp], edi
    mov ebx, [INBUF + M_ARG1]
    mov esi, [edi + ENT_SIZE]
    cmp ebx, esi
    jae .zero
    sub esi, ebx
    mov edx, ebx
    shr edx, 9
    mov ecx, ebx
    and ecx, 511
    mov [fxOff], ecx
    mov eax, 512
    sub eax, ecx
    cmp eax, esi
    jbe .cap1
    mov eax, esi
.cap1:
    cmp eax, MSG_MAX
    jbe .cap2
    mov eax, MSG_MAX
.cap2:
    mov [fxLen], eax
    mov edi, [fxEp]
    mov ebx, [edi + ENT_CLUSTER]
    test ebx, ebx
    jz fx_fail
    shl ebx, 2
    add ebx, edx
    mov edi, FS_SEC
    call fx_read_sector
    test eax, eax
    jnz fx_fail
    mov esi, FS_SEC
    add esi, [fxOff]
    mov edi, OUTBUF + M_PAYLOAD
    mov ecx, [fxLen]
    call l_memcpy
    xor ebx, ebx
    mov eax, [fxLen]
    mov ecx, [fxLen]
    call fx_reply
    jmp fx_loop
.zero:
    xor eax, eax
    xor ebx, ebx
    xor ecx, ecx
    call fx_reply
    jmp fx_loop

; ---------------------------------------------------------------------------
; WRITE: sector-bounded; growth is limited to the clusters the file already
; owns because HYFS keeps no free-cluster map.
; ---------------------------------------------------------------------------
fx_h_write:
    mov eax, [INBUF + M_ARG0]
    call fx_handle_entry
    test eax, eax
    jnz fx_fail
    mov [fxEp], edi
    mov ebx, [INBUF + M_ARG1]
    mov ecx, [INBUF + M_DATALEN]
    cmp ecx, MSG_MAX
    jbe .cap1
    mov ecx, MSG_MAX
.cap1:
    mov eax, ebx
    and eax, 511
    mov [fxOff], eax
    mov edx, 512
    sub edx, eax
    cmp ecx, edx
    jbe .cap2
    mov ecx, edx
.cap2:
    test ecx, ecx
    jz fx_fail
    mov [fxLen], ecx
    mov edx, ebx
    shr edx, 9
    mov edi, [fxEp]
    mov ebx, [edi + ENT_CLUSTER]
    test ebx, ebx
    jz fx_fail
    shl ebx, 2
    add ebx, edx
    mov [fxLba], ebx
    mov edi, FS_SEC
    call fx_read_sector
    test eax, eax
    jnz fx_fail
    mov edi, FS_SEC
    add edi, [fxOff]
    mov esi, INBUF + M_PAYLOAD
    mov ecx, [fxLen]
    call l_memcpy
    mov ebx, [fxLba]
    mov edi, FS_SEC
    call fx_write_sector
    test eax, eax
    jnz fx_fail
    mov eax, [INBUF + M_ARG1]
    add eax, [fxLen]
    mov edi, [fxEp]
    cmp eax, [edi + ENT_SIZE]
    jbe .noGrow
    mov ecx, [edi + ENT_SIZE]
    add ecx, CLUS_BYTES - 1
    shr ecx, 11
    shl ecx, 11
    cmp eax, ecx
    ja fx_fail
    mov [edi + ENT_SIZE], eax
    call fx_flush_entry
    test eax, eax
    jnz fx_fail
.noGrow:
    xor ebx, ebx
    mov eax, [fxLen]
    xor ecx, ecx
    call fx_reply
    jmp fx_loop

; ---------------------------------------------------------------------------
; CLOSE
; ---------------------------------------------------------------------------
fx_h_close:
    mov eax, [INBUF + M_ARG0]
    test eax, eax
    jz fx_fail
    cmp eax, 8
    ja fx_fail
    dec eax
    mov dword [fxSlots + eax * 4], 0
    xor eax, eax
    xor ebx, ebx
    xor ecx, ecx
    call fx_reply
    jmp fx_loop

; ---------------------------------------------------------------------------
; DELETE
; ---------------------------------------------------------------------------
fx_h_delete:
    cmp dword [fsReady], 0
    je fx_fail
    mov esi, INBUF + M_PAYLOAD
    call fx_find
    cmp eax, -1
    je fx_fail
    call fx_entry_of
    push edi
    mov ecx, ENT_SZ
    xor eax, eax
    call l_memset
    pop edi
    call fx_flush_entry
    test eax, eax
    jnz fx_fail
    xor eax, eax
    xor ebx, ebx
    xor ecx, ecx
    call fx_reply
    jmp fx_loop

; ---------------------------------------------------------------------------
; SAVE: arg2 = 1 begins the file named in the payload (arg1 = total size);
; arg2 = 0 appends the payload at the cursor and answers with the new cursor.
; ---------------------------------------------------------------------------
fx_h_save:
    cmp dword [fsReady], 0
    je fx_fail
    cmp dword [INBUF + M_ARG2], 1
    jne fx_save_chunk
    mov esi, INBUF + M_PAYLOAD
    call fx_find
    cmp eax, -1
    jne fx_save_have
    call fx_free_slot
    cmp eax, -1
    je fx_fail
    mov [fxSaveIdx], eax
    call fx_entry_of
    mov esi, INBUF + M_PAYLOAD
    mov ecx, 12
    call l_memcpy
    mov edi, [fxSaveIdx]
    call fx_alloc
    test eax, eax
    jnz fx_fail
    mov eax, [fxSaveIdx]
fx_save_have:
    mov [fxSaveIdx], eax
    mov dword [fxSaveCur], 0
    mov eax, [INBUF + M_ARG1]
    mov [fxSaveSize], eax
    mov eax, [fxSaveIdx]
    call fx_entry_of
    mov dword [edi + ENT_SIZE], 0
    mov dword [edi + ENT_ATTR], 0
    call fx_flush_entry
    test eax, eax
    jnz fx_fail
    xor eax, eax
    xor ebx, ebx
    xor ecx, ecx
    call fx_reply
    jmp fx_loop

fx_save_chunk:
    cmp dword [fxSaveSize], 0
    je fx_fail
    mov eax, [fxSaveIdx]
    call fx_entry_of
    mov [fxEp], edi
    mov ebx, [fxSaveCur]
    mov ecx, [INBUF + M_DATALEN]
    cmp ecx, MSG_MAX
    jbe .cap1
    mov ecx, MSG_MAX
.cap1:
    mov eax, ebx
    and eax, 511
    mov [fxOff], eax
    mov edx, 512
    sub edx, eax
    cmp ecx, edx
    jbe .cap2
    mov ecx, edx
.cap2:
    mov eax, [fxSaveSize]
    sub eax, ebx
    jbe .done
    cmp ecx, eax
    jbe .cap3
    mov ecx, eax
.cap3:
    test ecx, ecx
    jz .done
    mov [fxLen], ecx
    mov edx, ebx
    shr edx, 9
    mov edi, [fxEp]
    mov ebx, [edi + ENT_CLUSTER]
    test ebx, ebx
    jz fx_fail
    shl ebx, 2
    add ebx, edx
    mov [fxLba], ebx
    mov edi, FS_SEC
    call fx_read_sector
    test eax, eax
    jnz fx_fail
    mov edi, FS_SEC
    add edi, [fxOff]
    mov esi, INBUF + M_PAYLOAD
    mov ecx, [fxLen]
    call l_memcpy
    mov ebx, [fxLba]
    mov edi, FS_SEC
    call fx_write_sector
    test eax, eax
    jnz fx_fail
    mov eax, [fxLen]
    add [fxSaveCur], eax
    mov edi, [fxEp]
    mov eax, [fxSaveCur]
    mov [edi + ENT_SIZE], eax
    call fx_flush_entry
    test eax, eax
    jnz fx_fail
.done:
    xor eax, eax
    mov ebx, [fxSaveCur]
    xor ecx, ecx
    call fx_reply
    jmp fx_loop

fx_alloc:                   ; edi = entry index -> eax = 0 ok; cluster appended
    ; the new file takes the clusters after the highest one in use
    push ecx
    push edx
    push esi
    push edi
    mov [fxSaveIdx], edi
    mov dword [fxEndCluster], 3
    mov esi, FS_DIRBUF
    mov ecx, ENT_MAX
.scan:
    cmp byte [esi], 0
    je .next
    mov eax, [esi + ENT_CLUSTER]
    test eax, eax
    jz .next
    mov edx, [esi + ENT_SIZE]
    test edx, edx
    jz .oneSector
    add edx, CLUS_BYTES - 1
    shr edx, 11
    jmp .span
.oneSector:
    mov edx, 1
.span:
    add eax, edx
    cmp eax, [fxEndCluster]
    jbe .next
    mov [fxEndCluster], eax
.next:
    add esi, ENT_SZ
    dec ecx
    jnz .scan
    mov edi, [fxSaveIdx]
    mov eax, edi
    call fx_entry_of
    mov eax, [fxEndCluster]
    mov [edi + ENT_CLUSTER], eax
    mov dword [edi + ENT_SIZE], 0
    mov byte [edi + ENT_ATTR], 0
    xor eax, eax
    pop edi
    pop esi
    pop edx
    pop ecx
    ret

; ---------------------------------------------------------------------------
fsReady:    resd 1
fsStashed:  resd 1
fxErr:      resd 1
fxErrArg:   resd 1
fxWho:      resd 1
fxCalls:    resd 1
fxAtaCalls: resd 1
fsSectors:  resd 1
fsDirSec:   resd 1
fxDirSec:   resd 1
fxLba:      resd 1
fxBuf:      resd 1
fxChunk:    resd 1
fxCur:      resd 1
fxEp:       resd 1
fxN:        resd 1
fxLen:      resd 1
fxOff:      resd 1
fxTotal:    resd 1
fxCount:    resd 1
fxByteTotal: resd 1
fxDigits:   resd 1
fxHandle:   resd 1
fxSaveIdx:  resd 1
fxSaveSize: resd 1
fxSaveCur:  resd 1
fxEndCluster: resd 1
ataPid:     resd 1
fxSlots:    resd 8

S_ATA:      db "ata", 0
S_DIRHEAD:  db 13, 10, " Volume in drive C is HYN32", 13, 10, 0
S_DIRVOL:   db " Directory of C:", 92, 13, 10, 13, 10, 0
S_EOL:      db 13, 10, 0
S_TAILA:    db " file(s) ", 0
S_TAILB:    db " bytes total", 13, 10, 0
`;

  var SHELL_SRV = String.raw`; ---------------------------------------------------------------------------
; SHELL.SRV: the DOS-style command interpreter (KERNEL-CONTRACT 5).
;
; Everything the user sees goes through CON.SRV by IPC; every file operation is
; an IPC call to FS.SRV; the clock and the reset latch are reached through
; ATA.SRV because ring 3 has no IOPL.  The prompt is C:\> and the bottom line
; of the screen carries the path and the uptime.
;
; Line editing: printable keys, backspace, Enter, Up/Down through the history
; and Ctrl+C to drop the line.  RUN loads a program with syscall 6 and waits
; for it with syscall 7, so a faulting program is killed while the shell lives.
; ---------------------------------------------------------------------------

SH_LINE     equ 0x01016000
SH_HIST     equ 0x01016100
SH_ARG      equ 0x01016400
SH_NAME     equ 0x01016500
SH_ROW      equ 0x01016600
SH_STAT     equ 0x01016700
SH_TASK     equ 0x01016800
SHB_NUM      equ 0x01016900
SH_CHR      equ 0x01016980
HIST_SLOTS  equ 4
HIST_WIDTH  equ 96
CMD_COUNT   equ 15
CMD_STRIDE  equ 12
TASK_REC    equ 36

; Failure stages recorded in shErr; shErrArg carries the code from that stage.
SERR_NO_FS      equ 1       ; port_of("fs") found no service
SERR_CALL       equ 2       ; the IPC call to FS.SRV failed
SERR_STATUS     equ 3       ; FS.SRV refused the request; its stage is in shErrArg
SERR_EMPTY      equ 4       ; FS.SRV replied without the payload it owes
SERR_OPEN       equ 5       ; FS.SRV open returned no handle
SERR_READ       equ 6       ; FS.SRV read returned no bytes
SERR_NO_ATA     equ 7       ; port_of("ata") found no service
SERR_CLOCK      equ 8       ; the ATA clock call failed
SERR_SPAWN      equ 9       ; spawn returned no task

srv_main:
    call l_init
    call sh_init
    call sh_welcome

sh_prompt:
    call sh_status
    mov esi, S_PROMPT
    call l_puts
    call sh_readline
    call sh_newline
    cmp dword [shAbort], 0
    jne sh_prompt            ; Ctrl+C dropped the line
    call sh_execute
    jmp sh_prompt

; ---------------------------------------------------------------------------
; Startup
; ---------------------------------------------------------------------------
sh_init:
    mov ebx, S_FSNAME
    mov eax, SYS_PORT_OF
    int 0x30
    mov [shFsPid], eax
    mov ebx, S_ATANAME
    mov eax, SYS_PORT_OF
    int 0x30
    mov [shAtaPid], eax
    mov dword [shLen], 0
    mov dword [shHistCount], 0
    mov dword [shHistPos], 0
    mov dword [shAbort], 0
    mov byte [SH_LINE], 0
    ; light grey on blue, then clear
    mov edi, OUTBUF
    call l_msg_init
    mov dword [edi + M_TYPE], CON_ATTR
    mov dword [edi + M_ARG0], 0x17
    mov ecx, OUTBUF
    mov ebx, [conPid]
    call l_send
    mov edi, OUTBUF
    call l_msg_init
    mov dword [edi + M_TYPE], CON_CLS
    mov ecx, OUTBUF
    mov ebx, [conPid]
    call l_send
    ret

sh_welcome:
    mov al, 0xC9
    mov dl, 0xCD
    mov bl, 0xBB
    call sh_frame
    mov esi, S_WEL1
    call sh_boxline
    mov al, 0xCC
    mov dl, 0xCD
    mov bl, 0xB9
    call sh_frame
    mov esi, S_WEL2
    call sh_boxline
    mov esi, S_WEL3
    call sh_boxline
    mov esi, S_WEL4
    call sh_boxline
    mov esi, S_WEL5
    call sh_boxline
    mov esi, S_WEL6
    call sh_boxline
    mov esi, S_WEL7
    call sh_boxline
    mov al, 0xC8
    mov dl, 0xCD
    mov bl, 0xBC
    call sh_frame
    ret

; ---------------------------------------------------------------------------
; Screen primitives
; ---------------------------------------------------------------------------
sh_frame:                   ; al = left, dl = fill, bl = right
    push eax
    push ecx
    push edx
    push edi
    mov edi, SH_ROW
    mov [edi], al
    inc edi
    mov ecx, 78
    mov al, dl
.fill:
    mov [edi], al
    inc edi
    dec ecx
    jnz .fill
    mov [edi], bl
    mov esi, SH_ROW
    mov ecx, 80
    mov edx, CON_PUTS
    call l_outn
    pop edi
    pop edx
    pop ecx
    pop eax
    ret

sh_boxline:                 ; esi = text drawn inside the double frame
    push eax
    push ecx
    push edi
    push esi
    mov edi, SH_ROW
    mov al, 0xBA
    mov [edi], al
    inc edi
    mov ecx, 78
.copy:
    mov al, [esi]
    test al, al
    jz .pad
    mov [edi], al
    inc edi
    inc esi
    dec ecx
    jnz .copy
.pad:
    test ecx, ecx
    jz .done
    mov al, 32
.padloop:
    mov [edi], al
    inc edi
    dec ecx
    jnz .padloop
.done:
    mov al, 0xBA
    mov [edi], al
    mov esi, SH_ROW
    mov ecx, 80
    mov edx, CON_PUTS
    call l_outn
    pop esi
    pop edi
    pop ecx
    pop eax
    ret

sh_putc:                    ; al = character; esi/edi/ecx/edx survive
    push eax
    push ecx
    push edx
    push esi
    mov [SH_CHR], al
    mov esi, SH_CHR
    mov ecx, 1
    mov edx, CON_PUTS
    call l_outn
    pop esi
    pop edx
    pop ecx
    pop eax
    ret

sh_newline:
    mov esi, S_CRLF
    mov ecx, 2
    mov edx, CON_PUTS
    call l_outn
    ret

sh_puts_pad:                ; esi = text, ebx = column width
    push eax
    push ebx
    push ecx
    push esi
    call l_strlen
    mov [shCols], eax
    mov ecx, eax
    mov edx, CON_PUTS
    call l_outn
    mov eax, ebx
    sub eax, [shCols]
    jbe .done
    mov ecx, eax
.pad:
    push ecx
    mov al, 32
    call sh_putc
    pop ecx
    dec ecx
    jnz .pad
.done:
    pop esi
    pop ecx
    pop ebx
    pop eax
    ret

sh_num:                     ; eax = value, ebx = width
    push eax
    push ebx
    push ecx
    push edx
    push edi
    mov edi, SHB_NUM
    call l_itoa
    mov ecx, edi
    sub ecx, SHB_NUM
    mov edx, ebx
    sub edx, ecx
    jbe .noPad
.pad:
    push edx
    mov al, 32
    call sh_putc
    pop edx
    dec edx
    jnz .pad
.noPad:
    mov esi, SHB_NUM
    mov edx, CON_PUTS
    call l_out
    pop edi
    pop edx
    pop ecx
    pop ebx
    pop eax
    ret

sh_pad2:                    ; eax = 0..99, edi = destination, two digits
    push eax
    push ebx
    push ecx
    push edx
    mov ebx, 10
    xor edx, edx
    div ebx
    add al, 48
    mov [edi], al
    inc edi
    mov eax, edx
    add al, 48
    mov [edi], al
    inc edi
    pop edx
    pop ecx
    pop ebx
    pop eax
    ret

sh_append:                  ; esi = text, edi = destination -> edi advanced
    push eax
.loop:
    mov al, [esi]
    test al, al
    jz .done
    mov [edi], al
    inc edi
    inc esi
    jmp .loop
.done:
    pop eax
    ret

sh_skipsp:                  ; esi = text -> esi past blanks
.loop:
    cmp byte [esi], 32
    jne .done
    inc esi
    jmp .loop
.done:
    ret

; ---------------------------------------------------------------------------
; Keyboard
; ---------------------------------------------------------------------------
sh_getkey:                  ; -> eax = ASCII, edx = scancode
    mov edi, OUTBUF
    call l_msg_init
    mov dword [edi + M_TYPE], CON_GETKEY
    mov ecx, OUTBUF
    mov edx, INBUF
    mov ebx, [conPid]
    call l_call
    mov eax, [INBUF + M_ARG0]
    mov edx, [INBUF + M_ARG1]
    ret

sh_readline:                ; echo into SH_LINE; Enter ends it
    mov dword [shLen], 0
    mov dword [shAbort], 0
    mov byte [SH_LINE], 0
.loop:
    call sh_getkey
    test eax, eax
    jz .extended
    cmp al, 13
    je .enter
    cmp al, 8
    je .back
    cmp al, 3
    je .abort
    cmp al, 27
    je .abort
    cmp al, 32
    jb .loop
    cmp al, 126
    ja .loop
    mov ecx, [shLen]
    cmp ecx, 112
    jae .loop
    mov [SH_LINE + ecx], al
    inc ecx
    mov [shLen], ecx
    mov byte [SH_LINE + ecx], 0
    call sh_putc
    jmp .loop
.back:
    mov ecx, [shLen]
    test ecx, ecx
    jz .loop
    dec ecx
    mov [shLen], ecx
    mov byte [SH_LINE + ecx], 0
    mov al, 8
    call sh_putc
    jmp .loop
.enter:
    ret
.abort:
    mov dword [shAbort], 1
    mov dword [shLen], 0
    mov byte [SH_LINE], 0
    mov esi, S_CTRLC
    call l_line
    ret
.extended:
    cmp edx, 0xE048
    je .historyUp
    cmp edx, 0xE050
    je .historyDown
    jmp .loop
.historyUp:
    mov eax, [shHistCount]
    test eax, eax
    jz .loop
    mov ecx, [shHistPos]
    cmp ecx, eax
    jae .recall
    inc ecx
    mov [shHistPos], ecx
.recall:
    call sh_erase_line
    call sh_hist_load
    jmp .loop
.historyDown:
    mov ecx, [shHistPos]
    test ecx, ecx
    jz .loop
    dec ecx
    mov [shHistPos], ecx
    call sh_erase_line
    test ecx, ecx
    jz .loop
    call sh_hist_load
    jmp .loop

sh_erase_line:              ; blank the echo of the current input
    push ecx
    push eax
    mov ecx, [shLen]
.erase:
    test ecx, ecx
    jz .done
    mov al, 8
    call sh_putc
    dec ecx
    jmp .erase
.done:
    pop eax
    pop ecx
    ret

sh_hist_load:               ; copy history entry shHistPos-1 into SH_LINE
    mov eax, [shHistPos]
    dec eax
    mov ecx, HIST_WIDTH
    imul eax, eax, HIST_WIDTH
    mov esi, SH_HIST
    add esi, eax
    mov edi, SH_LINE
    xor edx, edx
.copy:
    mov al, [esi]
    test al, al
    jz .done
    mov [edi], al
    inc edi
    inc esi
    inc edx
    jmp .copy
.done:
    mov byte [edi], 0
    mov [shLen], edx
    mov esi, SH_LINE
    mov ecx, edx
    mov edx, CON_PUTS
    call l_outn
    ret

sh_hist_add:                ; SH_LINE -> the newest history slot; esi/edi survive
    push eax
    push esi
    push edi
    cmp byte [SH_LINE], 0
    je .done
    ; shift the older entries down one slot
    mov dword [shHistStep], HIST_SLOTS - 1
.shift:
    cmp dword [shHistStep], 0
    je .place
    mov eax, [shHistStep]
    dec eax
    imul eax, eax, HIST_WIDTH
    mov esi, SH_HIST
    add esi, eax
    mov edi, esi
    add edi, HIST_WIDTH
    mov ecx, HIST_WIDTH
    call l_memcpy
    dec dword [shHistStep]
    jmp .shift
.place:
    mov esi, SH_LINE
    mov edi, SH_HIST
    mov ecx, HIST_WIDTH - 1
.copy:
    mov al, [esi]
    test al, al
    jz .pad
    mov [edi], al
    inc edi
    inc esi
    dec ecx
    jnz .copy
.pad:
    mov byte [edi], 0
    inc dword [shHistCount]
    cmp dword [shHistCount], HIST_SLOTS
    jbe .reset
    mov dword [shHistCount], HIST_SLOTS
.reset:
    mov dword [shHistPos], 0
.done:
    pop edi
    pop esi
    pop eax
    ret

; ---------------------------------------------------------------------------
; Command dispatch
; ---------------------------------------------------------------------------
sh_execute:
    mov esi, SH_LINE
    call sh_skipsp
    cmp byte [esi], 0
    je .done
    call sh_hist_add
    mov edi, SH_ARG
    mov ecx, 16
.copy:
    mov al, [esi]
    test al, al
    jz .copied
    cmp al, 32
    je .copied
    mov [edi], al
    inc edi
    inc esi
    dec ecx
    jnz .copy
.copied:
    mov byte [edi], 0
    mov [shArgPtr], esi
    mov esi, SH_ARG
    call l_upper
    mov edi, CMD_NAMES
    mov dword [shIdx], 0
.next:
    push edi
    mov esi, SH_ARG
    call l_streq
    pop edi
    test eax, eax
    jnz .found
    add edi, CMD_STRIDE
    inc dword [shIdx]
    cmp dword [shIdx], CMD_COUNT
    jb .next
    mov esi, S_BAD
    call l_line
    jmp .done
.found:
    mov eax, [shIdx]
    mov eax, [CMD_VEC + eax * 4]
    call eax
.done:
    ret

; Print the disk failure line plus the recorded stage pair, so a screen dump on
; a real machine names the reason that shErr and fxErr also hold.
sh_disk_fail:
    mov esi, S_NODISK
    call l_line
    mov esi, S_REASON
    call l_puts
    mov eax, [shErr]
    mov ebx, 1
    call sh_num
    mov esi, S_REASON2
    call l_puts
    mov eax, [shErrArg]
    mov ebx, 1
    call sh_num
    call sh_newline
    ret

; ---------------------------------------------------------------------------
; Commands
; ---------------------------------------------------------------------------
sh_help:
    mov esi, S_HELP
    call l_line
    mov esi, S_H1
    call l_line
    mov esi, S_H2
    call l_line
    mov esi, S_H3
    call l_line
    mov esi, S_H4
    call l_line
    mov esi, S_H5
    call l_line
    mov esi, S_H6
    call l_line
    mov esi, S_H7
    call l_line
    mov esi, S_H8
    call l_line
    mov esi, S_H9
    call l_line
    mov esi, S_H10
    call l_line
    mov esi, S_H11
    call l_line
    mov esi, S_H12
    call l_line
    mov esi, S_H13
    call l_line
    mov esi, S_H14
    call l_line
    mov esi, S_H15
    call l_line
    ret

sh_dir:
    cmp dword [shFsPid], 0
    jne .have
    mov dword [shErr], SERR_NO_FS
    jmp .nodisk
.have:
    mov dword [shOff], 0
.loop:
    mov edi, OUTBUF
    call l_msg_init
    mov dword [edi + M_TYPE], FS_DIR
    mov eax, [shOff]
    mov [edi + M_ARG2], eax
    mov ecx, OUTBUF
    mov edx, INBUF
    mov ebx, [shFsPid]
    call l_call
    test eax, eax
    jz .replied
    mov [shErrArg], eax
    mov dword [shErr], SERR_CALL
    jmp .nodisk
.replied:
    mov eax, [INBUF + M_ARG0]
    test eax, eax
    jz .ok
    mov eax, [INBUF + M_ARG2]   ; failure stage reported by FS.SRV
    mov [shErrArg], eax
    mov dword [shErr], SERR_STATUS
    jmp .nodisk
.ok:
    mov dword [shErr], 0
    mov dword [shErrArg], 0
    mov eax, [INBUF + M_ARG1]
    mov [shTotal], eax
    mov ecx, [INBUF + M_DATALEN]
    cmp ecx, MSG_MAX
    jbe .lenOk
    mov ecx, MSG_MAX
.lenOk:
    test ecx, ecx
    jnz .chunk
    mov eax, [shOff]
    cmp eax, [shTotal]
    jb .short
    ret
.short:
    mov dword [shErr], SERR_EMPTY
    jmp .nodisk
.chunk:
    mov esi, INBUF + M_PAYLOAD
    mov edx, CON_PUTS
    call l_outn
    mov eax, [shOff]
    add eax, ecx
    mov [shOff], eax
    cmp eax, [shTotal]
    jb .loop
    ret
.nodisk:
    call sh_disk_fail
    ret

sh_type:
    call sh_get_name
    test eax, eax
    jz .usage
    cmp dword [shFsPid], 0
    jne .haveFs
    mov dword [shErr], SERR_NO_FS
    jmp .nodisk
.haveFs:
    ; open
    mov edi, OUTBUF
    call l_msg_init
    mov dword [edi + M_TYPE], FS_OPEN
    lea edi, [edi + M_PAYLOAD]
    mov esi, SH_NAME
    mov ecx, 12
    call l_memcpy
    mov dword [OUTBUF + M_DATALEN], 12
    mov ecx, OUTBUF
    mov edx, INBUF
    mov ebx, [shFsPid]
    call l_call
    test eax, eax
    jz .replied
    mov [shErrArg], eax
    mov dword [shErr], SERR_CALL
    jmp .nodisk
.replied:
    mov eax, [INBUF + M_ARG0]
    test eax, eax
    jnz .opened
    mov eax, [INBUF + M_ARG2]
    mov [shErrArg], eax
    mov dword [shErr], SERR_OPEN
    jmp .notfound
.opened:
    mov dword [shErr], 0
    mov dword [shErrArg], 0
    mov [shHandle], eax
    mov eax, [INBUF + M_ARG1]
    mov [shTotal], eax
    mov dword [shOff], 0
.loop:
    mov eax, [shOff]
    cmp eax, [shTotal]
    jae .close
    mov edi, OUTBUF
    call l_msg_init
    mov dword [edi + M_TYPE], FS_READ
    mov eax, [shHandle]
    mov [edi + M_ARG0], eax
    mov eax, [shOff]
    mov [edi + M_ARG1], eax
    mov ecx, OUTBUF
    mov edx, INBUF
    mov ebx, [shFsPid]
    call l_call
    test eax, eax
    jz .read
    mov [shErrArg], eax
    mov dword [shErr], SERR_CALL
    jmp .close
.read:
    mov ecx, [INBUF + M_ARG0]
    test ecx, ecx
    jnz .got
    mov dword [shErr], SERR_READ
    jmp .close
.got:
    mov esi, INBUF + M_PAYLOAD
    mov edx, CON_PUTS
    call l_outn
    mov eax, [shOff]
    add eax, ecx
    mov [shOff], eax
    jmp .loop
.close:
    mov edi, OUTBUF
    call l_msg_init
    mov dword [edi + M_TYPE], FS_CLOSE
    mov eax, [shHandle]
    mov [edi + M_ARG0], eax
    mov ecx, OUTBUF
    mov ebx, [shFsPid]
    call l_send
    ret
.notfound:
    mov esi, S_NOTFOUND
    call l_line
    ret
.nodisk:
    call sh_disk_fail
    ret
.usage:
    mov esi, S_USE_TYPE
    call l_line
    ret

sh_run:
    call sh_get_name
    test eax, eax
    jz .usage
    mov esi, S_RUNNING
    call l_puts
    mov esi, SH_NAME
    call l_line
    mov ebx, SH_NAME
    xor ecx, ecx
    call l_spawn
    test eax, eax
    jz .nospawn
    call sh_child_pid       ; spawn may report a pid or a slot: trust the name
    test eax, eax
    jz .nospawn
    mov [shPid], eax
.poll:                      ; watch the child through task_info, then reap it
    mov ebx, [shPid]
    mov ecx, SH_TASK
    call l_task_info
    movzx eax, byte [SH_TASK + 14]
    cmp eax, 4              ; zombie: it finished, the reap below is immediate
    je .reap
    test eax, eax
    jz .killed              ; the slot went away without leaving a status
    mov ebx, 10
    call l_sleep
    jmp .poll
.reap:
    mov esi, S_DONE
    call l_line
    ret
.killed:
    mov esi, S_KILLED
    call l_line
    ret
.nospawn:
    mov dword [shErr], SERR_SPAWN
    mov dword [shErrArg], 0
    mov esi, S_NOTFOUND
    call l_line
    ret
.usage:
    mov esi, S_USE_RUN
    call l_line
    ret

; spawn reports the slot it took in this build where the ABI promises a 1-based
; pid, so check the value it returned and the next one and keep whichever task
; carries the name the shell just asked for. -> eax = pid or 0.
sh_child_pid:
    mov [shCand], eax
    mov ebx, eax
    call sh_task_match
    test eax, eax
    jnz .found
    mov eax, [shCand]
    inc eax
    mov [shCand], eax
    mov ebx, eax
    call sh_task_match
    test eax, eax
    jz .none
.found:
    mov eax, [shCand]
    ret
.none:
    xor eax, eax
    ret

; ebx = pid -> eax = 1 when that task carries SH_NAME up to the dot
sh_task_match:
    push ebx
    push ecx
    push edi
    mov edi, SH_TASK
    mov ecx, TASK_REC
    xor eax, eax
    call l_memset
    mov ecx, SH_TASK
    call l_task_info
    movzx eax, byte [SH_TASK + 14]
    test eax, eax
    jz .no
    cmp eax, 4              ; a zombie is an earlier run that was never reaped
    je .no
    mov edi, SH_TASK
    call sh_stem_eq
    jmp .out
.no:
    xor eax, eax
.out:
    pop edi
    pop ecx
    pop ebx
    ret

; edi = 12-byte task name -> eax = 1 when it is SH_NAME up to the dot
sh_stem_eq:
    push edi
    push esi
    push ecx
    push edx
    mov esi, SH_NAME
    xor ecx, ecx
.loop:
    cmp ecx, 12
    jae .no
    mov al, [esi]
    cmp al, '.'
    je .dot
    test al, al
    jz .dot
    mov dl, [edi]
    cmp al, dl
    jne .no
    inc esi
    inc edi
    inc ecx
    jmp .loop
.dot:
    cmp byte [edi], 0
    jne .no
    mov eax, 1
    jmp .out
.no:
    xor eax, eax
.out:
    pop edx
    pop ecx
    pop esi
    pop edi
    ret

sh_del:
    call sh_get_name
    test eax, eax
    jz .usage
    cmp dword [shFsPid], 0
    jne .haveFs
    mov dword [shErr], SERR_NO_FS
    jmp .nodisk
.haveFs:
    mov edi, OUTBUF
    call l_msg_init
    mov dword [edi + M_TYPE], FS_DELETE
    lea edi, [edi + M_PAYLOAD]
    mov esi, SH_NAME
    mov ecx, 12
    call l_memcpy
    mov dword [OUTBUF + M_DATALEN], 12
    mov ecx, OUTBUF
    mov edx, INBUF
    mov ebx, [shFsPid]
    call l_call
    test eax, eax
    jz .replied
    mov [shErrArg], eax
    mov dword [shErr], SERR_CALL
    jmp .nodisk
.replied:
    mov eax, [INBUF + M_ARG0]
    test eax, eax
    jz .gone
    mov eax, [INBUF + M_ARG2]
    mov [shErrArg], eax
    mov dword [shErr], SERR_STATUS
    jmp .notfound
.gone:
    mov esi, S_DELETED
    call l_line
    ret
.notfound:
    mov esi, S_NOTFOUND
    call l_line
    ret
.nodisk:
    call sh_disk_fail
    ret
.usage:
    mov esi, S_USE_DEL
    call l_line
    ret

sh_cls:
    mov edi, OUTBUF
    call l_msg_init
    mov dword [edi + M_TYPE], CON_CLS
    mov ecx, OUTBUF
    mov ebx, [conPid]
    call l_send
    ret

sh_ver:
    mov esi, S_VER1
    call l_line
    mov esi, S_VER2
    call l_line
    mov esi, S_VER3
    call l_line
    ret

sh_mem:
    mov esi, S_MEMH
    call l_line
    mov esi, S_M1
    call l_line
    mov esi, S_M2
    call l_line
    mov esi, S_M3
    call l_line
    mov esi, S_M4
    call l_line
    mov esi, S_M5
    call l_line
    mov esi, S_M6
    call l_line
    mov esi, S_M7
    call l_line
    ret

sh_tasks:
    mov esi, S_TASKH
    call l_line
    mov esi, S_TASKCOL
    call l_line
    mov dword [shPid], 1
.loop:
    cmp dword [shPid], 9
    jae .done
    mov edi, SH_TASK
    mov ecx, TASK_REC
    xor eax, eax
    call l_memset
    mov ebx, [shPid]
    mov ecx, SH_TASK
    call l_task_info
    cmp byte [SH_TASK + 14], 0
    je .next
    mov eax, [shPid]
    mov ebx, 3
    call sh_num
    mov al, 32
    call sh_putc
    call sh_task_name
    mov al, 32
    call sh_putc
    movzx eax, byte [SH_TASK + 14]
    cmp eax, 5
    jb .stateOk
    mov eax, 4
.stateOk:
    shl eax, 3
    mov esi, STATE_TAB
    add esi, eax
    mov ebx, 6
    call sh_puts_pad
    mov al, 32
    call sh_putc
    movzx eax, byte [SH_TASK + 15]
    mov ebx, 3
    call sh_num
    mov al, 32
    call sh_putc
    mov eax, [SH_TASK + 24]     ; message counter, not the page directory
    mov ebx, 6
    call sh_num
    call sh_newline
.next:
    inc dword [shPid]
    jmp .loop
.done:
    ret

sh_task_name:               ; name[12] from the task record, padded to 12
    push eax
    push ebx
    push ecx
    push esi
    mov esi, SH_TASK
    xor ebx, ebx
    mov ecx, 12
.char:
    mov al, [esi]
    test al, al
    jz .pad
    call sh_putc
    inc esi
    inc ebx
    dec ecx
    jnz .char
.pad:
    mov eax, 12
    sub eax, ebx
    jbe .done
    mov ecx, eax
.pl:
    push ecx
    mov al, 32
    call sh_putc
    pop ecx
    dec ecx
    jnz .pl
.done:
    pop esi
    pop ecx
    pop ebx
    pop eax
    ret

sh_time:
    call sh_clock
    test eax, eax
    jnz .err
    mov esi, S_TIMEIS
    call l_puts
    mov eax, [shClock]
    shr eax, 16
    mov ebx, 2
    call sh_num
    mov al, 58
    call sh_putc
    mov eax, [shClock]
    shr eax, 8
    and eax, 0xFF
    mov ebx, 2
    call sh_num
    mov al, 58
    call sh_putc
    mov eax, [shClock]
    and eax, 0xFF
    mov ebx, 2
    call sh_num
    call sh_newline
    ret
.err:
    mov esi, S_NOCLOCK
    call l_line
    ret

sh_date:
    call sh_clock
    test eax, eax
    jnz .err
    mov esi, S_DATEIS
    call l_puts
    mov eax, [shDate]
    shr eax, 16
    mov ebx, 4
    call sh_num
    mov al, 45
    call sh_putc
    mov eax, [shDate]
    shr eax, 8
    and eax, 0xFF
    mov ebx, 2
    call sh_num
    mov al, 45
    call sh_putc
    mov eax, [shDate]
    and eax, 0xFF
    mov ebx, 2
    call sh_num
    call sh_newline
    ret
.err:
    mov esi, S_NOCLOCK
    call l_line
    ret

sh_clock:                   ; asks ATA.SRV for the RTC -> eax = 0 ok
    cmp dword [shAtaPid], 0
    jne .have
    mov dword [shErr], SERR_NO_ATA
    jmp .bad
.have:
    mov edi, OUTBUF
    call l_msg_init
    mov dword [edi + M_TYPE], ATA_CLOCK
    mov ecx, OUTBUF
    mov edx, INBUF
    mov ebx, [shAtaPid]
    call l_call
    test eax, eax
    jz .haveAnswer
    mov [shErrArg], eax
    mov dword [shErr], SERR_CLOCK
    jmp .bad
.haveAnswer:
    mov eax, [INBUF + M_ARG0]
    mov [shClock], eax
    mov eax, [INBUF + M_ARG1]
    mov [shDate], eax
    xor eax, eax
    ret
.bad:
    mov eax, 1
    ret

sh_ps:
    jmp sh_tasks

sh_echo:                    ; print the rest of the line
    mov esi, [shArgPtr]
    call sh_skipsp
    call l_line
    ret

sh_reboot:
    mov esi, S_REBOOT
    call l_line
    cmp dword [shAtaPid], 0
    je .done
    mov edi, OUTBUF
    call l_msg_init
    mov dword [edi + M_TYPE], ATA_RESET
    mov ecx, OUTBUF
    mov ebx, [shAtaPid]
    call l_send
.done:
    ret

sh_halt:
    mov esi, S_HALT
    call l_line
    mov ebx, 60             ; let CON.SRV paint the line before the halt
    call l_sleep
    call l_shutdown
    ret

; ---------------------------------------------------------------------------
; Argument handling
; ---------------------------------------------------------------------------
sh_get_name:                ; [shArgPtr] -> SH_NAME (12 bytes, upper case)
    push esi
    push edi
    push ecx
    push edx
    mov esi, [shArgPtr]
    call sh_skipsp
    mov edi, SH_NAME
    mov ecx, 12
    xor edx, edx
.copy:
    mov al, [esi]
    test al, al
    jz .done
    cmp al, 32
    je .done
    test ecx, ecx
    jz .done
    mov [edi], al
    inc edi
    inc esi
    inc edx
    dec ecx
    jmp .copy
.done:
    test ecx, ecx
    jz .out
    mov byte [edi], 0
    inc edi
    dec ecx
    jmp .done
.out:
    mov esi, SH_NAME
    call l_upper
    mov eax, edx
    pop edx
    pop ecx
    pop edi
    pop esi
    ret

; ---------------------------------------------------------------------------
; Status line: path plus uptime, pushed to CON.SRV after every prompt
; ---------------------------------------------------------------------------
sh_status:
    mov edi, SH_STAT
    mov esi, S_PROMPT
    call sh_append
    mov esi, S_STATUSUP
    call sh_append
    call l_ticks
    mov ecx, 1000
    xor edx, edx
    div ecx
    mov ecx, 3600
    xor edx, edx
    div ecx
    call sh_pad2
    mov al, 58
    mov [edi], al
    inc edi
    mov eax, edx
    mov ecx, 60
    xor edx, edx
    div ecx
    call sh_pad2
    mov al, 58
    mov [edi], al
    inc edi
    mov eax, edx
    call sh_pad2
    mov byte [edi], 0
    mov edi, OUTBUF
    call l_msg_init
    mov dword [edi + M_TYPE], CON_STATUS
    lea edi, [edi + M_PAYLOAD]
    mov esi, SH_STAT
    call sh_append
    sub edi, OUTBUF + M_PAYLOAD
    mov [OUTBUF + M_DATALEN], edi
    mov ecx, OUTBUF
    mov ebx, [conPid]
    call l_send
    ret

; ---------------------------------------------------------------------------
shLen:      resd 1
shCols:     resd 1
shAbort:    resd 1
shTotal:    resd 1
shOff:      resd 1
shHandle:   resd 1
shPid:      resd 1
shExit:     resd 1
shClock:    resd 1
shDate:     resd 1
shIdx:      resd 1
shHistCount: resd 1
shHistPos:  resd 1
shHistStep: resd 1
shArgPtr:   resd 1
shFsPid:    resd 1
shAtaPid:   resd 1
shErr:      resd 1
shErrArg:   resd 1
shCand:     resd 1

S_FSNAME:   db "fs", 0
S_ATANAME:  db "ata", 0
S_CRLF:     db 13, 10
S_CTRLC:    db "^C", 0
S_PROMPT:   db "C:", 92, ">", 0
S_STATUSUP: db "  up ", 0
S_BAD:      db "Bad command or file name", 0
S_REASON:   db "  reason ", 0
S_REASON2:  db " / ", 0
S_NOTFOUND: db "File not found", 0
S_NODISK:   db "Disk error or FS.SRV not running", 0
S_NOCLOCK:  db "RTC unavailable: ATA.SRV is not running", 0
S_DELETED:  db "Deleted", 0
S_RUNNING:  db "Loading ", 0
S_EXITCODE: db "Program exited, status ", 0
S_KILLED:   db "Program was killed before it exited", 0
S_DONE:     db "Program finished.", 0
S_TIMEIS:   db "Current time is ", 0
S_DATEIS:   db "Current date is ", 0
S_REBOOT:   db "Restarting through the 0x92 reset latch", 0
S_HALT:     db "Halting. Power cycle the machine to start again.", 0
S_USE_TYPE: db "Usage: TYPE name", 0
S_USE_RUN:  db "Usage: RUN name.BIN", 0
S_USE_DEL:  db "Usage: DEL name", 0

S_WEL1:     db "  H Y N 3 2   -   3 2 - b i t   m i c r o k e r n e l   s h e l l", 0
S_WEL2:     db "  Version 1.00  (i486DX, ring 3 servers, 32 messages)", 0
S_WEL3:     db "  Memory: 640 KB conventional, 32 MB extended, 4 MB user window", 0
S_WEL4:     db "  Disk:   HYFS on IDE 0, 16384 sectors of 512 bytes", 0
S_WEL5:     db "  Tasks:  CON.SRV  ATA.SRV  FS.SRV  SHELL.SRV  and programs on demand", 0
S_WEL6:     db "  Type HELP for a list of commands.", 0
S_WEL7:     db 0

S_HELP:     db "Commands:", 0
S_H1:       db "  HELP    this list", 0
S_H2:       db "  DIR     directory of drive C", 0
S_H3:       db "  TYPE    print a text file", 0
S_H4:       db "  RUN     start a program and wait for it", 0
S_H5:       db "  DEL     erase a file", 0
S_H6:       db "  CLS     clear the screen", 0
S_H7:       db "  VER     version of the system", 0
S_H8:       db "  MEM     memory map", 0
S_H9:       db "  TASKS   task table (PS is the same)", 0
S_H10:      db "  PS      task table", 0
S_H11:      db "  TIME    clock from the RTC", 0
S_H12:      db "  DATE    calendar date from the RTC", 0
S_H13:      db "  ECHO    print the rest of the line", 0
S_H14:      db "  REBOOT  reset the machine", 0
S_H15:      db "  HALT    stop the system", 0

S_VER1:     db "HYN32 version 1.00", 0
S_VER2:     db "32-bit microkernel, ring 3 servers over the int 0x30 message ABI", 0
S_VER3:     db "CON.SRV  ATA.SRV  FS.SRV  SHELL.SRV", 0

S_MEMH:     db "Memory map published by the kernel loader:", 0
S_M1:       db "  00000000-0009FFFF   640 KB conventional RAM", 0
S_M2:       db "  000A0000-000BFFFF   VGA text buffer at 000B8000", 0
S_M3:       db "  000F0000-000FFFFF   BIOS ROM", 0
S_M4:       db "  00100000-0017FFFF   kernel image, data and heap", 0
S_M5:       db "  00180000-001FFFFF   kernel stacks, page tables, TSS", 0
S_M6:       db "  00200000-00FFFFFF   14 MB of 4 KB frames for user tasks", 0
S_M7:       db "  01000000-013FFFFF   4 MB user window, one per task", 0

S_TASKH:    db "Task table (syscall 13, record layout of section 7):", 0
S_TASKCOL:  db "PID NAME         STATE  CPL MSGS  ", 0

; Eight bytes per state so the state byte indexes the table with a shift of 3.
STATE_TAB:
    db "free", 0, 0, 0, 0
    db "ready", 0, 0, 0
    db "run", 0, 0, 0, 0, 0
    db "wait", 0, 0, 0, 0
    db "zombie", 0, 0

CMD_NAMES:
    db "HELP", 0
    times 7 db 0
    db "DIR", 0
    times 8 db 0
    db "TYPE", 0
    times 7 db 0
    db "RUN", 0
    times 8 db 0
    db "DEL", 0
    times 8 db 0
    db "CLS", 0
    times 8 db 0
    db "VER", 0
    times 8 db 0
    db "MEM", 0
    times 8 db 0
    db "TASKS", 0
    times 6 db 0
    db "TIME", 0
    times 7 db 0
    db "DATE", 0
    times 7 db 0
    db "PS", 0
    times 9 db 0
    db "ECHO", 0
    times 7 db 0
    db "REBOOT", 0
    times 5 db 0
    db "HALT", 0
    times 7 db 0

CMD_VEC:
    dd sh_help, sh_dir, sh_type, sh_run, sh_del, sh_cls, sh_ver, sh_mem
    dd sh_tasks, sh_time, sh_date, sh_ps, sh_echo, sh_reboot, sh_halt
`;

  var HELLO_BIN = String.raw`srv_main:
    call l_init
    mov esi, msgA
    call l_line
    mov esi, msgB
    call l_line
    mov ebx, 200
    call l_sleep
    xor ebx, ebx
    call l_exit
msgA: db "Hello from ring 3. CON.SRV owns the screen and I reached it by IPC.", 0
msgB: db "HELLO.BIN slept 200 ms and now exits with status 0.", 0
`;

  var FAULT_BIN = String.raw`srv_main:
    call l_init
    mov esi, msgA
    call l_line
    mov esi, msgB
    call l_line
    mov dword [0x00100000], 0x4841434B
    mov esi, msgC
    call l_line
    xor ebx, ebx
    call l_exit
msgA: db "FAULT.BIN is about to store into the kernel image at 0x00100000.", 0
msgB: db "That page is mapped with U/S = 0, so the store must raise #PF.", 0
msgC: db "The store returned, so the page protection did not fire.", 0
`;

  var servers = [
    { name: 'CON.SRV', source: image('CON.SRV', CON_SRV) },
    { name: 'ATA.SRV', source: image('ATA.SRV', ATA_SRV) },
    { name: 'FS.SRV', source: image('FS.SRV', FS_SRV) },
    { name: 'SHELL.SRV', source: image('SHELL.SRV', SHELL_SRV) }
  ];

  var programs = [
    { name: 'HELLO.BIN', source: image('HELLO.BIN', HELLO_BIN) },
    { name: 'FAULT.BIN', source: image('FAULT.BIN', FAULT_BIN) }
  ];

  return { HYN32Servers: { prelude: PRELUDE, servers: servers, programs: programs } };
});
