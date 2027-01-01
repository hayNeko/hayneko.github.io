(function (root, factory) {
  var Schema = (typeof window !== 'undefined' && window.ISAStudio && window.ISAStudio.Schema)
    ? window.ISAStudio.Schema
    : (typeof require === 'function' ? require('./schema.js') : null);
  var mod = factory(Schema);
  if (typeof window !== 'undefined') {
    window.ISAStudio = window.ISAStudio || {};
    window.ISAStudio.Presets = mod;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = mod;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Schema) {
  'use strict';

  function buildRV32Mini() {
    var abiNames = [
      ['zero', 'Hardwired Zero', 'Always reads as 0; writes are ignored.'],
      ['ra', 'Return Address', 'Return address for subroutine calls.'],
      ['sp', 'Stack Pointer', 'Stack pointer (callee-saved).'],
      ['gp', 'Global Pointer', 'Global data pointer.'],
      ['tp', 'Thread Pointer', 'Thread-local storage pointer.'],
      ['t0', 'Temporary 0', 'Caller-saved temporary / alternate link register.'],
      ['t1', 'Temporary 1', 'Caller-saved temporary.'],
      ['t2', 'Temporary 2', 'Caller-saved temporary.'],
      ['s0', 'Saved / Frame Ptr', 'Callee-saved register 0 / frame pointer (fp).'],
      ['s1', 'Saved 1', 'Callee-saved register 1.'],
      ['a0', 'Arg 0 / Return 0', 'Function argument 0 / return value 0.'],
      ['a1', 'Arg 1 / Return 1', 'Function argument 1 / return value 1.'],
      ['a2', 'Arg 2', 'Function argument 2.'],
      ['a3', 'Arg 3', 'Function argument 3.'],
      ['a4', 'Arg 4', 'Function argument 4.'],
      ['a5', 'Arg 5', 'Function argument 5.'],
      ['a6', 'Arg 6', 'Function argument 6.'],
      ['a7', 'Arg 7', 'Function argument 7 / syscall number.'],
      ['s2', 'Saved 2', 'Callee-saved register 2.'],
      ['s3', 'Saved 3', 'Callee-saved register 3.'],
      ['s4', 'Saved 4', 'Callee-saved register 4.'],
      ['s5', 'Saved 5', 'Callee-saved register 5.'],
      ['s6', 'Saved 6', 'Callee-saved register 6.'],
      ['s7', 'Saved 7', 'Callee-saved register 7.'],
      ['s8', 'Saved 8', 'Callee-saved register 8.'],
      ['s9', 'Saved 9', 'Callee-saved register 9.'],
      ['s10', 'Saved 10', 'Callee-saved register 10.'],
      ['s11', 'Saved 11', 'Callee-saved register 11.'],
      ['t3', 'Temporary 3', 'Caller-saved temporary.'],
      ['t4', 'Temporary 4', 'Caller-saved temporary.'],
      ['t5', 'Temporary 5', 'Caller-saved temporary.'],
      ['t6', 'Temporary 6', 'Caller-saved temporary.']
    ];

    var gprs = abiNames.map(function (info, idx) {
      var aliases = [info[0]];
      if (idx === 8) aliases.push('fp');
      return {
        index: idx,
        name: 'x' + idx,
        aliases: aliases,
        hardwiredZero: idx === 0,
        role: info[1],
        description: info[2]
      };
    });

    return {
      schemaVersion: '1.0',
      meta: {
        name: 'RV32-Mini',
        version: '1.0',
        author: 'ISA Studio Reference',
        license: 'MIT',
        description: 'Fixed 32-bit RISC integer ISA modeled on RV32I with R/I/S/B/U/J formats, 32 GPRs (x0 hardwired zero), 5-stage pipeline, and standard MMIO peripherals.',
        architectureType: 'von_neumann',
        encodingMode: 'fixed',
        endianness: 'little'
      },
      hardware: {
        dataWidth: 32,
        addressWidth: 32,
        instructionWidth: 32,
        instructionAlignBytes: 4,
        maxInstructionBytes: 4,
        opcodeBits: 7
      },
      memoryMap: [
        { id: 'rv_rom', name: 'Boot ROM', start: 0x00000000, size: 0x00010000, type: 'ROM', access: 'RX', description: '64 KiB reset bootloader and trap vectors.' },
        { id: 'rv_ram', name: 'Main SRAM', start: 0x10000000, size: 0x00100000, type: 'RAM', access: 'RWX', description: '1 MiB program code and heap memory.' },
        { id: 'rv_stack', name: 'Runtime Stack', start: 0x10100000, size: 0x00010000, type: 'STACK', access: 'RW', description: '64 KiB descending call stack.' },
        { id: 'rv_mmio', name: 'Peripheral MMIO', start: 0x20000000, size: 0x00010000, type: 'MMIO', access: 'RW', description: 'UART, Timer, and GPIO memory-mapped registers.' }
      ],
      ioPorts: [
        { id: 'rv_uart_tx', address: 0x00, width: 8, direction: 'OUT', name: 'UART0_TX', protocol: 'UART', description: 'Transmit byte FIFO.' },
        { id: 'rv_uart_rx', address: 0x01, width: 8, direction: 'IN', name: 'UART0_RX', protocol: 'UART', description: 'Receive byte FIFO.' },
        { id: 'rv_timer', address: 0x04, width: 32, direction: 'RW', name: 'MTIMER_CMP', protocol: 'APB', description: 'Machine timer compare register.' },
        { id: 'rv_gpio', address: 0x08, width: 32, direction: 'RW', name: 'GPIO_DATA', protocol: 'GPIO', description: '32-bit general purpose I/O pins.' }
      ],
      registerBanks: [
        {
          id: 'gpr',
          name: 'Integer GPRs (x0-x31)',
          kind: 'GPR',
          bitWidth: 32,
          minPrivilege: 'U',
          registers: gprs
        },
        {
          id: 'csr',
          name: 'Control & Status Registers',
          kind: 'CR',
          bitWidth: 32,
          minPrivilege: 'M',
          registers: [
            { index: 0, name: 'mstatus', aliases: [], hardwiredZero: false, role: 'Machine Status', description: 'Global interrupt enables and privilege stack.' },
            { index: 1, name: 'mie', aliases: [], hardwiredZero: false, role: 'Interrupt Enable', description: 'Per-source machine interrupt enable mask.' },
            { index: 2, name: 'mtvec', aliases: [], hardwiredZero: false, role: 'Trap Vector Base', description: 'Base address of machine trap handler.' },
            { index: 3, name: 'mepc', aliases: [], hardwiredZero: false, role: 'Exception PC', description: 'PC saved when entering trap handler.' },
            { index: 4, name: 'mcause', aliases: [], hardwiredZero: false, role: 'Trap Cause', description: 'Code identifying exception or interrupt cause.' }
          ]
        }
      ],
      flags: [
        { id: 'rv_f_mie', bit: 3, name: 'MIE', register: 'STATUS', resetValue: 0, access: 'RW', description: 'Machine-mode global interrupt enable.' },
        { id: 'rv_f_mpie', bit: 7, name: 'MPIE', register: 'STATUS', resetValue: 0, access: 'RW', description: 'Prior MIE value saved across trap entry.' },
        { id: 'rv_f_sum', bit: 18, name: 'SUM', register: 'STATUS', resetValue: 0, access: 'RW', description: 'Permit Supervisor User Memory access.' },
        { id: 'rv_f_mxr', bit: 19, name: 'MXR', register: 'STATUS', resetValue: 0, access: 'RW', description: 'Make eXecutable Readable.' }
      ],
      privilegeModes: [
        { id: 'rv_u', level: 0, name: 'U', description: 'User / application mode.' },
        { id: 'rv_s', level: 1, name: 'S', description: 'Supervisor / OS kernel mode.' },
        { id: 'rv_m', level: 3, name: 'M', description: 'Machine / firmware mode (highest privilege).' }
      ],
      interrupts: [
        { vector: 0, name: 'INST_ADDR_MISALIGNED', kind: 'exception', returnAddr: 'fault', description: 'Instruction fetch address not 4-byte aligned.' },
        { vector: 2, name: 'ILLEGAL_INSTRUCTION', kind: 'exception', returnAddr: 'fault', description: 'Undefined or invalid instruction encoding.' },
        { vector: 3, name: 'BREAKPOINT', kind: 'trap', returnAddr: 'next', description: 'EBREAK debugger trap.' },
        { vector: 7, name: 'MACHINE_TIMER_IRQ', kind: 'irq', returnAddr: 'next', description: 'Machine timer compare match interrupt.' },
        { vector: 8, name: 'ECALL_U', kind: 'syscall', returnAddr: 'next', description: 'Environment call from U-mode.' },
        { vector: 11, name: 'MACHINE_EXT_IRQ', kind: 'irq', returnAddr: 'next', description: 'External platform interrupt controller IRQ.' }
      ],
      microarch: {
        pipelineStages: [
          { name: 'Instruction Fetch', abbr: 'IF', description: 'Fetch aligned 32-bit instruction word from I-Cache.' },
          { name: 'Instruction Decode', abbr: 'ID', description: 'Decode opcode/funct fields and read rs1/rs2 from GPRs.' },
          { name: 'Execute', abbr: 'EX', description: 'Perform ALU computation or branch comparison.' },
          { name: 'Memory Access', abbr: 'MEM', description: 'Execute load/store transactions on D-Cache.' },
          { name: 'Write Back', abbr: 'WB', description: 'Write ALU or load result to rd (if rd != x0).' }
        ],
        outOfOrder: false,
        coprocessors: [],
        cache: { l1iKB: 16, l1dKB: 16, l2KB: 256, lineBytes: 64, associativity: '4-way set associative', notes: 'Write-back L1D with Harvard split L1.' },
        virtualMemory: { supported: true, pageSizeBytes: 4096, levels: 2, translation: 'Sv32 2-level paging', notes: '4 KiB pages and 4 MiB superpages.' },
        abi: {
          intReturn: 'a0',
          intArgs: ['a0', 'a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7'],
          fpReturn: [],
          fpArgs: [],
          syscallArgs: ['a7', 'a0', 'a1', 'a2', 'a3'],
          calleeSaved: ['s0', 's1', 's2', 's3', 's4', 's5', 's6', 's7', 's8', 's9', 's10', 's11'],
          stackPointer: 'sp',
          framePointer: 'fp',
          linkRegister: 'ra',
          notes: 'ILP32 calling convention; 16-byte stack alignment.'
        }
      },
      prefixes: [],
      fields: [
        { id: 'rv_opc', code: 'OPC', name: 'Opcode', bits: 7, kind: 'opcode', bankId: null, defaultValue: 0, description: 'Primary 7-bit RISC-V opcode [6:0].' },
        { id: 'rv_rd', code: 'RD', name: 'Dest Register', bits: 5, kind: 'reg', bankId: 'gpr', defaultValue: 0, description: 'Destination GPR x0-x31 [11:7].' },
        { id: 'rv_rs1', code: 'RS1', name: 'Source Reg 1', bits: 5, kind: 'reg', bankId: 'gpr', defaultValue: 0, description: 'First source GPR x0-x31 [19:15].' },
        { id: 'rv_rs2', code: 'RS2', name: 'Source Reg 2', bits: 5, kind: 'reg', bankId: 'gpr', defaultValue: 0, description: 'Second source GPR x0-x31 [24:20].' },
        { id: 'rv_f3', code: 'FUNCT3', name: 'Funct3', bits: 3, kind: 'sub_opcode', bankId: null, defaultValue: 0, description: '3-bit sub-opcode [14:12].' },
        { id: 'rv_f7', code: 'FUNCT7', name: 'Funct7', bits: 7, kind: 'const', bankId: null, defaultValue: 0, description: '7-bit function modifier [31:25].' },
        { id: 'rv_i12', code: 'IMM12', name: 'Signed Imm12', bits: 12, kind: 'imm_s', bankId: null, defaultValue: 0, description: '12-bit signed immediate (contiguous or split).' },
        { id: 'rv_o12', code: 'OFF12', name: 'Branch Offset 12', bits: 12, kind: 'offset_s', bankId: null, defaultValue: 0, description: '12-bit signed PC-relative branch offset.' },
        { id: 'rv_i20', code: 'IMM20', name: 'Upper Imm20', bits: 20, kind: 'imm_u', bankId: null, defaultValue: 0, description: '20-bit upper immediate [31:12].' },
        { id: 'rv_o20', code: 'OFF20', name: 'Jump Offset 20', bits: 20, kind: 'offset_s', bankId: null, defaultValue: 0, description: '20-bit signed PC-relative jump offset.' }
      ],
      formats: [
        {
          id: 'fmt_r',
          name: 'R-Type',
          description: 'Register-to-register ALU operations.',
          slots: [
            { fieldCode: 'FUNCT7', msb: 31, lsb: 25, fixedValue: null, label: 'funct7' },
            { fieldCode: 'RS2', msb: 24, lsb: 20, fixedValue: null, label: 'rs2' },
            { fieldCode: 'RS1', msb: 19, lsb: 15, fixedValue: null, label: 'rs1' },
            { fieldCode: 'FUNCT3', msb: 14, lsb: 12, fixedValue: null, label: 'funct3' },
            { fieldCode: 'RD', msb: 11, lsb: 7, fixedValue: null, label: 'rd' },
            { fieldCode: 'OPC', msb: 6, lsb: 0, fixedValue: null, label: 'opcode' }
          ]
        },
        {
          id: 'fmt_i',
          name: 'I-Type',
          description: 'Immediate ALU, load, and JALR instructions.',
          slots: [
            { fieldCode: 'IMM12', msb: 31, lsb: 20, fixedValue: null, label: 'imm' },
            { fieldCode: 'RS1', msb: 19, lsb: 15, fixedValue: null, label: 'rs1' },
            { fieldCode: 'FUNCT3', msb: 14, lsb: 12, fixedValue: null, label: 'funct3' },
            { fieldCode: 'RD', msb: 11, lsb: 7, fixedValue: null, label: 'rd' },
            { fieldCode: 'OPC', msb: 6, lsb: 0, fixedValue: null, label: 'opcode' }
          ]
        },
        {
          id: 'fmt_s',
          name: 'S-Type',
          description: 'Store instructions with split 12-bit offset.',
          slots: [
            { fieldCode: 'IMM12', msb: 31, lsb: 25, fixedValue: null, label: 'imm' },
            { fieldCode: 'RS2', msb: 24, lsb: 20, fixedValue: null, label: 'rs2' },
            { fieldCode: 'RS1', msb: 19, lsb: 15, fixedValue: null, label: 'rs1' },
            { fieldCode: 'FUNCT3', msb: 14, lsb: 12, fixedValue: null, label: 'funct3' },
            { fieldCode: 'IMM12', msb: 11, lsb: 7, fixedValue: null, label: 'imm' },
            { fieldCode: 'OPC', msb: 6, lsb: 0, fixedValue: null, label: 'opcode' }
          ]
        },
        {
          id: 'fmt_b',
          name: 'B-Type',
          description: 'Conditional branch instructions with split 12-bit offset.',
          slots: [
            { fieldCode: 'OFF12', msb: 31, lsb: 25, fixedValue: null, label: 'offset' },
            { fieldCode: 'RS2', msb: 24, lsb: 20, fixedValue: null, label: 'rs2' },
            { fieldCode: 'RS1', msb: 19, lsb: 15, fixedValue: null, label: 'rs1' },
            { fieldCode: 'FUNCT3', msb: 14, lsb: 12, fixedValue: null, label: 'funct3' },
            { fieldCode: 'OFF12', msb: 11, lsb: 7, fixedValue: null, label: 'offset' },
            { fieldCode: 'OPC', msb: 6, lsb: 0, fixedValue: null, label: 'opcode' }
          ]
        },
        {
          id: 'fmt_u',
          name: 'U-Type',
          description: '20-bit upper immediate instructions (LUI, AUIPC).',
          slots: [
            { fieldCode: 'IMM20', msb: 31, lsb: 12, fixedValue: null, label: 'imm' },
            { fieldCode: 'RD', msb: 11, lsb: 7, fixedValue: null, label: 'rd' },
            { fieldCode: 'OPC', msb: 6, lsb: 0, fixedValue: null, label: 'opcode' }
          ]
        },
        {
          id: 'fmt_j',
          name: 'J-Type',
          description: 'Unconditional jump-and-link with 20-bit offset.',
          slots: [
            { fieldCode: 'OFF20', msb: 31, lsb: 12, fixedValue: null, label: 'offset' },
            { fieldCode: 'RD', msb: 11, lsb: 7, fixedValue: null, label: 'rd' },
            { fieldCode: 'OPC', msb: 6, lsb: 0, fixedValue: null, label: 'opcode' }
          ]
        }
      ],
      instructions: [
        { id: 'rv_add', mnemonic: 'ADD', category: 'arithmetic', formatId: 'fmt_r', customSlots: null, opcode: 0x33, subOpcode: 0x0, fixedBits: { FUNCT7: 0x00 }, allowedPrefixes: [], modifyFlags: [], minPrivilege: 'U', coprocessor: null, cycles: 1, rtl: 'GPR[rd] = GPR[rs1] + GPR[rs2]', asmTemplate: 'ADD {rd}, {rs1}, {rs2}', description: 'Add two registers (wrapping 32-bit).' },
        { id: 'rv_sub', mnemonic: 'SUB', category: 'arithmetic', formatId: 'fmt_r', customSlots: null, opcode: 0x33, subOpcode: 0x0, fixedBits: { FUNCT7: 0x20 }, allowedPrefixes: [], modifyFlags: [], minPrivilege: 'U', coprocessor: null, cycles: 1, rtl: 'GPR[rd] = GPR[rs1] - GPR[rs2]', asmTemplate: 'SUB {rd}, {rs1}, {rs2}', description: 'Subtract rs2 from rs1.' },
        { id: 'rv_and', mnemonic: 'AND', category: 'logic', formatId: 'fmt_r', customSlots: null, opcode: 0x33, subOpcode: 0x7, fixedBits: { FUNCT7: 0x00 }, allowedPrefixes: [], modifyFlags: [], minPrivilege: 'U', coprocessor: null, cycles: 1, rtl: 'GPR[rd] = GPR[rs1] & GPR[rs2]', asmTemplate: 'AND {rd}, {rs1}, {rs2}', description: 'Bitwise AND of rs1 and rs2.' },
        { id: 'rv_or', mnemonic: 'OR', category: 'logic', formatId: 'fmt_r', customSlots: null, opcode: 0x33, subOpcode: 0x6, fixedBits: { FUNCT7: 0x00 }, allowedPrefixes: [], modifyFlags: [], minPrivilege: 'U', coprocessor: null, cycles: 1, rtl: 'GPR[rd] = GPR[rs1] | GPR[rs2]', asmTemplate: 'OR {rd}, {rs1}, {rs2}', description: 'Bitwise OR of rs1 and rs2.' },
        { id: 'rv_xor', mnemonic: 'XOR', category: 'logic', formatId: 'fmt_r', customSlots: null, opcode: 0x33, subOpcode: 0x4, fixedBits: { FUNCT7: 0x00 }, allowedPrefixes: [], modifyFlags: [], minPrivilege: 'U', coprocessor: null, cycles: 1, rtl: 'GPR[rd] = GPR[rs1] ^ GPR[rs2]', asmTemplate: 'XOR {rd}, {rs1}, {rs2}', description: 'Bitwise XOR of rs1 and rs2.' },
        { id: 'rv_sll', mnemonic: 'SLL', category: 'logic', formatId: 'fmt_r', customSlots: null, opcode: 0x33, subOpcode: 0x1, fixedBits: { FUNCT7: 0x00 }, allowedPrefixes: [], modifyFlags: [], minPrivilege: 'U', coprocessor: null, cycles: 1, rtl: 'GPR[rd] = GPR[rs1] << (GPR[rs2] & 0x1F)', asmTemplate: 'SLL {rd}, {rs1}, {rs2}', description: 'Logical left shift by lower 5 bits of rs2.' },
        { id: 'rv_srl', mnemonic: 'SRL', category: 'logic', formatId: 'fmt_r', customSlots: null, opcode: 0x33, subOpcode: 0x5, fixedBits: { FUNCT7: 0x00 }, allowedPrefixes: [], modifyFlags: [], minPrivilege: 'U', coprocessor: null, cycles: 1, rtl: 'GPR[rd] = (uint32)GPR[rs1] >> (GPR[rs2] & 0x1F)', asmTemplate: 'SRL {rd}, {rs1}, {rs2}', description: 'Logical right shift by lower 5 bits of rs2.' },
        { id: 'rv_sra', mnemonic: 'SRA', category: 'logic', formatId: 'fmt_r', customSlots: null, opcode: 0x33, subOpcode: 0x5, fixedBits: { FUNCT7: 0x20 }, allowedPrefixes: [], modifyFlags: [], minPrivilege: 'U', coprocessor: null, cycles: 1, rtl: 'GPR[rd] = (int32)GPR[rs1] >> (GPR[rs2] & 0x1F)', asmTemplate: 'SRA {rd}, {rs1}, {rs2}', description: 'Arithmetic right shift preserving sign bit.' },
        { id: 'rv_slt', mnemonic: 'SLT', category: 'arithmetic', formatId: 'fmt_r', customSlots: null, opcode: 0x33, subOpcode: 0x2, fixedBits: { FUNCT7: 0x00 }, allowedPrefixes: [], modifyFlags: [], minPrivilege: 'U', coprocessor: null, cycles: 1, rtl: 'GPR[rd] = ((int32)GPR[rs1] < (int32)GPR[rs2]) ? 1 : 0', asmTemplate: 'SLT {rd}, {rs1}, {rs2}', description: 'Set less than (signed).' },

        { id: 'rv_addi', mnemonic: 'ADDI', category: 'arithmetic', formatId: 'fmt_i', customSlots: null, opcode: 0x13, subOpcode: 0x0, fixedBits: {}, allowedPrefixes: [], modifyFlags: [], minPrivilege: 'U', coprocessor: null, cycles: 1, rtl: 'GPR[rd] = GPR[rs1] + sext(imm)', asmTemplate: 'ADDI {rd}, {rs1}, {imm}', description: 'Add sign-extended 12-bit immediate to rs1.' },
        { id: 'rv_andi', mnemonic: 'ANDI', category: 'logic', formatId: 'fmt_i', customSlots: null, opcode: 0x13, subOpcode: 0x7, fixedBits: {}, allowedPrefixes: [], modifyFlags: [], minPrivilege: 'U', coprocessor: null, cycles: 1, rtl: 'GPR[rd] = GPR[rs1] & sext(imm)', asmTemplate: 'ANDI {rd}, {rs1}, {imm}', description: 'Bitwise AND with sign-extended 12-bit immediate.' },
        { id: 'rv_ori', mnemonic: 'ORI', category: 'logic', formatId: 'fmt_i', customSlots: null, opcode: 0x13, subOpcode: 0x6, fixedBits: {}, allowedPrefixes: [], modifyFlags: [], minPrivilege: 'U', coprocessor: null, cycles: 1, rtl: 'GPR[rd] = GPR[rs1] | sext(imm)', asmTemplate: 'ORI {rd}, {rs1}, {imm}', description: 'Bitwise OR with sign-extended 12-bit immediate.' },
        { id: 'rv_xori', mnemonic: 'XORI', category: 'logic', formatId: 'fmt_i', customSlots: null, opcode: 0x13, subOpcode: 0x4, fixedBits: {}, allowedPrefixes: [], modifyFlags: [], minPrivilege: 'U', coprocessor: null, cycles: 1, rtl: 'GPR[rd] = GPR[rs1] ^ sext(imm)', asmTemplate: 'XORI {rd}, {rs1}, {imm}', description: 'Bitwise XOR with sign-extended 12-bit immediate.' },

        { id: 'rv_lw', mnemonic: 'LW', category: 'load_store', formatId: 'fmt_i', customSlots: null, opcode: 0x03, subOpcode: 0x2, fixedBits: {}, allowedPrefixes: [], modifyFlags: [], minPrivilege: 'U', coprocessor: null, cycles: 2, rtl: 'GPR[rd] = mem32[GPR[rs1] + sext(imm)]', asmTemplate: 'LW {rd}, {rs1}, {imm}', description: 'Load 32-bit word from memory.' },
        { id: 'rv_lbu', mnemonic: 'LBU', category: 'load_store', formatId: 'fmt_i', customSlots: null, opcode: 0x03, subOpcode: 0x4, fixedBits: {}, allowedPrefixes: [], modifyFlags: [], minPrivilege: 'U', coprocessor: null, cycles: 2, rtl: 'GPR[rd] = zext(mem8[GPR[rs1] + sext(imm)])', asmTemplate: 'LBU {rd}, {rs1}, {imm}', description: 'Load unsigned byte from memory.' },
        { id: 'rv_sw', mnemonic: 'SW', category: 'load_store', formatId: 'fmt_s', customSlots: null, opcode: 0x23, subOpcode: 0x2, fixedBits: {}, allowedPrefixes: [], modifyFlags: [], minPrivilege: 'U', coprocessor: null, cycles: 2, rtl: 'mem32[GPR[rs1] + sext(imm)] = GPR[rs2]', asmTemplate: 'SW {rs2}, {rs1}, {imm}', description: 'Store 32-bit word to memory.' },
        { id: 'rv_sb', mnemonic: 'SB', category: 'load_store', formatId: 'fmt_s', customSlots: null, opcode: 0x23, subOpcode: 0x0, fixedBits: {}, allowedPrefixes: [], modifyFlags: [], minPrivilege: 'U', coprocessor: null, cycles: 2, rtl: 'mem8[GPR[rs1] + sext(imm)] = GPR[rs2][7:0]', asmTemplate: 'SB {rs2}, {rs1}, {imm}', description: 'Store lowest byte of rs2 to memory.' },

        { id: 'rv_beq', mnemonic: 'BEQ', category: 'branch', formatId: 'fmt_b', customSlots: null, opcode: 0x63, subOpcode: 0x0, fixedBits: {}, allowedPrefixes: [], modifyFlags: [], minPrivilege: 'U', coprocessor: null, cycles: 2, rtl: 'if (GPR[rs1] == GPR[rs2]) PC = PC + sext(offset)', asmTemplate: 'BEQ {rs1}, {rs2}, {offset}', description: 'Branch if rs1 equals rs2.' },
        { id: 'rv_bne', mnemonic: 'BNE', category: 'branch', formatId: 'fmt_b', customSlots: null, opcode: 0x63, subOpcode: 0x1, fixedBits: {}, allowedPrefixes: [], modifyFlags: [], minPrivilege: 'U', coprocessor: null, cycles: 2, rtl: 'if (GPR[rs1] != GPR[rs2]) PC = PC + sext(offset)', asmTemplate: 'BNE {rs1}, {rs2}, {offset}', description: 'Branch if rs1 does not equal rs2.' },
        { id: 'rv_blt', mnemonic: 'BLT', category: 'branch', formatId: 'fmt_b', customSlots: null, opcode: 0x63, subOpcode: 0x4, fixedBits: {}, allowedPrefixes: [], modifyFlags: [], minPrivilege: 'U', coprocessor: null, cycles: 2, rtl: 'if ((int32)GPR[rs1] < (int32)GPR[rs2]) PC = PC + sext(offset)', asmTemplate: 'BLT {rs1}, {rs2}, {offset}', description: 'Branch if signed rs1 < rs2.' },

        { id: 'rv_lui', mnemonic: 'LUI', category: 'data_transfer', formatId: 'fmt_u', customSlots: null, opcode: 0x37, subOpcode: null, fixedBits: {}, allowedPrefixes: [], modifyFlags: [], minPrivilege: 'U', coprocessor: null, cycles: 1, rtl: 'GPR[rd] = imm << 12', asmTemplate: 'LUI {rd}, {imm}', description: 'Load upper 20-bit immediate into rd.' },
        { id: 'rv_auipc', mnemonic: 'AUIPC', category: 'control', formatId: 'fmt_u', customSlots: null, opcode: 0x17, subOpcode: null, fixedBits: {}, allowedPrefixes: [], modifyFlags: [], minPrivilege: 'U', coprocessor: null, cycles: 1, rtl: 'GPR[rd] = PC + (imm << 12)', asmTemplate: 'AUIPC {rd}, {imm}', description: 'Add upper immediate to PC.' },
        { id: 'rv_jal', mnemonic: 'JAL', category: 'control', formatId: 'fmt_j', customSlots: null, opcode: 0x6F, subOpcode: null, fixedBits: {}, allowedPrefixes: [], modifyFlags: [], minPrivilege: 'U', coprocessor: null, cycles: 2, rtl: 'GPR[rd] = PC + 4; PC = PC + sext(offset)', asmTemplate: 'JAL {rd}, {offset}', description: 'Jump and link to PC-relative offset.' },
        { id: 'rv_jalr', mnemonic: 'JALR', category: 'control', formatId: 'fmt_i', customSlots: null, opcode: 0x67, subOpcode: 0x0, fixedBits: {}, allowedPrefixes: [], modifyFlags: [], minPrivilege: 'U', coprocessor: null, cycles: 2, rtl: 't = PC + 4; PC = (GPR[rs1] + sext(imm)) & ~1; GPR[rd] = t', asmTemplate: 'JALR {rd}, {rs1}, {imm}', description: 'Indirect jump and link via rs1 + imm.' },

        { id: 'rv_ecall', mnemonic: 'ECALL', category: 'system', formatId: 'fmt_i', customSlots: null, opcode: 0x73, subOpcode: 0x0, fixedBits: { IMM12: 0x000, RS1: 0, RD: 0 }, allowedPrefixes: [], modifyFlags: [], minPrivilege: 'U', coprocessor: null, cycles: 4, rtl: 'trap(ECALL_U)', asmTemplate: 'ECALL', description: 'Invoke environment / system call trap.' },
        { id: 'rv_ebreak', mnemonic: 'EBREAK', category: 'system', formatId: 'fmt_i', customSlots: null, opcode: 0x73, subOpcode: 0x0, fixedBits: { IMM12: 0x001, RS1: 0, RD: 0 }, allowedPrefixes: [], modifyFlags: [], minPrivilege: 'U', coprocessor: null, cycles: 4, rtl: 'trap(BREAKPOINT)', asmTemplate: 'EBREAK', description: 'Transfer control to debugger via breakpoint trap.' }
      ]
    };
  }

  function buildToy16() {
    var regs = [
      { index: 0, name: 'r0', aliases: ['zero'], hardwiredZero: true, role: 'Zero', description: 'Hardwired zero register.' },
      { index: 1, name: 'r1', aliases: ['a0'], hardwiredZero: false, role: 'Accumulator / Arg 0', description: 'Primary accumulator and return value.' },
      { index: 2, name: 'r2', aliases: ['a1'], hardwiredZero: false, role: 'Arg 1', description: 'General purpose register 2.' },
      { index: 3, name: 'r3', aliases: ['a2'], hardwiredZero: false, role: 'Arg 2', description: 'General purpose register 3.' },
      { index: 4, name: 'r4', aliases: ['t0'], hardwiredZero: false, role: 'Temporary 0', description: 'General purpose register 4.' },
      { index: 5, name: 'r5', aliases: ['t1'], hardwiredZero: false, role: 'Temporary 1', description: 'General purpose register 5.' },
      { index: 6, name: 'r6', aliases: ['fp'], hardwiredZero: false, role: 'Frame Pointer', description: 'Frame pointer register.' },
      { index: 7, name: 'r7', aliases: ['sp'], hardwiredZero: false, role: 'Stack Pointer', description: 'Stack pointer register.' }
    ];

    return {
      schemaVersion: '1.0',
      meta: {
        name: 'Toy-16 Softcore',
        version: '1.0',
        author: 'ISA Studio Reference',
        license: 'MIT',
        description: 'Minimal 16-bit fixed-width educational softcore for FPGA labs: 8 GPRs, 4-bit primary opcode, 4 orthogonal formats, and UART/LED I/O.',
        architectureType: 'harvard',
        encodingMode: 'fixed',
        endianness: 'little'
      },
      hardware: {
        dataWidth: 16,
        addressWidth: 16,
        instructionWidth: 16,
        instructionAlignBytes: 2,
        maxInstructionBytes: 2,
        opcodeBits: 4
      },
      memoryMap: [
        { id: 't16_rom', name: 'Program ROM', start: 0x0000, size: 0x4000, type: 'ROM', access: 'RX', description: '16 KiB instruction flash.' },
        { id: 't16_ram', name: 'Data SRAM', start: 0x4000, size: 0x8000, type: 'RAM', access: 'RW', description: '32 KiB data RAM.' },
        { id: 't16_stack', name: 'Stack SRAM', start: 0xC000, size: 0x2000, type: 'STACK', access: 'RW', description: '8 KiB hardware stack.' },
        { id: 't16_mmio', name: 'FPGA MMIO', start: 0xE000, size: 0x2000, type: 'MMIO', access: 'RW', description: '8 KiB memory-mapped peripherals.' }
      ],
      ioPorts: [
        { id: 't16_tx', address: 0x00, width: 8, direction: 'OUT', name: 'UART_TX', protocol: 'UART', description: 'Serial console TX byte.' },
        { id: 't16_rx', address: 0x01, width: 8, direction: 'IN', name: 'UART_RX', protocol: 'UART', description: 'Serial console RX byte.' },
        { id: 't16_led', address: 0x02, width: 16, direction: 'OUT', name: 'LED_BANK', protocol: 'GPIO', description: '16 onboard status LEDs.' },
        { id: 't16_sw', address: 0x03, width: 16, direction: 'IN', name: 'SWITCH_IN', protocol: 'GPIO', description: '16 onboard DIP switches.' }
      ],
      registerBanks: [
        {
          id: 'gpr',
          name: 'General Purpose Registers (r0-r7)',
          kind: 'GPR',
          bitWidth: 16,
          minPrivilege: 'KERNEL',
          registers: regs
        }
      ],
      flags: [
        { id: 't16_z', bit: 0, name: 'Z', register: 'FLAGS', resetValue: 0, access: 'RW', description: 'Zero flag.' },
        { id: 't16_c', bit: 1, name: 'C', register: 'FLAGS', resetValue: 0, access: 'RW', description: 'Carry flag.' },
        { id: 't16_n', bit: 2, name: 'N', register: 'FLAGS', resetValue: 0, access: 'RW', description: 'Negative (sign) flag.' },
        { id: 't16_v', bit: 3, name: 'V', register: 'FLAGS', resetValue: 0, access: 'RW', description: 'Signed overflow flag.' },
        { id: 't16_ie', bit: 4, name: 'IE', register: 'STATUS', resetValue: 0, access: 'RW', description: 'Global interrupt enable.' }
      ],
      privilegeModes: [
        { id: 't16_kern', level: 0, name: 'KERNEL', description: 'Single flat supervisor execution mode.' }
      ],
      interrupts: [
        { vector: 0, name: 'RESET', kind: 'exception', returnAddr: 'fault', description: 'Hardware reset entry.' },
        { vector: 1, name: 'ILLEGAL_OP', kind: 'exception', returnAddr: 'fault', description: 'Unrecognized opcode trap.' },
        { vector: 2, name: 'TIMER_IRQ', kind: 'irq', returnAddr: 'next', description: 'Periodic millisecond timer.' },
        { vector: 3, name: 'UART_RX_IRQ', kind: 'irq', returnAddr: 'next', description: 'UART byte received.' }
      ],
      microarch: {
        pipelineStages: [
          { name: 'Fetch', abbr: 'IF', description: 'Read 16-bit word from Program ROM.' },
          { name: 'Decode', abbr: 'ID', description: 'Decode 4-bit opcode and read register file.' },
          { name: 'Execute & Writeback', abbr: 'EX', description: 'ALU / Memory / I/O operation and register writeback.' }
        ],
        outOfOrder: false,
        coprocessors: [],
        cache: { l1iKB: 0, l1dKB: 0, l2KB: 0, lineBytes: 0, associativity: 'None (direct BRAM)', notes: 'Single-cycle FPGA block RAM.' },
        virtualMemory: { supported: false, pageSizeBytes: 0, levels: 0, translation: 'None (physical 16-bit)', notes: '' },
        abi: {
          intReturn: 'r1',
          intArgs: ['r1', 'r2', 'r3'],
          fpReturn: [],
          fpArgs: [],
          syscallArgs: ['r1'],
          calleeSaved: ['r6', 'r7'],
          stackPointer: 'sp',
          framePointer: 'fp',
          linkRegister: '',
          notes: 'Simple educational calling convention.'
        }
      },
      prefixes: [],
      fields: [
        { id: 't16_opc', code: 'OPC', name: 'Opcode', bits: 4, kind: 'opcode', bankId: null, defaultValue: 0, description: '4-bit primary opcode [15:12].' },
        { id: 't16_rd', code: 'RD', name: 'Dest Reg', bits: 3, kind: 'reg', bankId: 'gpr', defaultValue: 0, description: 'Destination register r0-r7 [11:9].' },
        { id: 't16_rs1', code: 'RS1', name: 'Source Reg 1', bits: 3, kind: 'reg', bankId: 'gpr', defaultValue: 0, description: 'First source register r0-r7 [8:6].' },
        { id: 't16_rs2', code: 'RS2', name: 'Source Reg 2', bits: 3, kind: 'reg', bankId: 'gpr', defaultValue: 0, description: 'Second source register r0-r7 [5:3].' },
        { id: 't16_fn', code: 'FUNCT', name: 'ALU Funct', bits: 3, kind: 'sub_opcode', bankId: null, defaultValue: 0, description: '3-bit ALU sub-opcode [2:0].' },
        { id: 't16_i6', code: 'IMM6', name: 'Signed Imm6', bits: 6, kind: 'imm_s', bankId: null, defaultValue: 0, description: '6-bit signed immediate/offset [5:0].' },
        { id: 't16_i9', code: 'IMM9', name: 'Signed Imm9', bits: 9, kind: 'imm_s', bankId: null, defaultValue: 0, description: '9-bit immediate or port selector [8:0].' },
        { id: 't16_a12', code: 'ADDR12', name: 'Address 12', bits: 12, kind: 'addr', bankId: null, defaultValue: 0, description: '12-bit jump target word address [11:0].' }
      ],
      formats: [
        {
          id: 'fmt_rrr',
          name: 'RRR (ALU)',
          description: '3-register ALU operation with 3-bit function code.',
          slots: [
            { fieldCode: 'OPC', msb: 15, lsb: 12, fixedValue: null, label: 'opcode' },
            { fieldCode: 'RD', msb: 11, lsb: 9, fixedValue: null, label: 'rd' },
            { fieldCode: 'RS1', msb: 8, lsb: 6, fixedValue: null, label: 'rs1' },
            { fieldCode: 'RS2', msb: 5, lsb: 3, fixedValue: null, label: 'rs2' },
            { fieldCode: 'FUNCT', msb: 2, lsb: 0, fixedValue: null, label: 'funct' }
          ]
        },
        {
          id: 'fmt_rri',
          name: 'RRI (Imm6)',
          description: 'Two registers + 6-bit signed immediate/offset.',
          slots: [
            { fieldCode: 'OPC', msb: 15, lsb: 12, fixedValue: null, label: 'opcode' },
            { fieldCode: 'RD', msb: 11, lsb: 9, fixedValue: null, label: 'rd' },
            { fieldCode: 'RS1', msb: 8, lsb: 6, fixedValue: null, label: 'rs1' },
            { fieldCode: 'IMM6', msb: 5, lsb: 0, fixedValue: null, label: 'imm6' }
          ]
        },
        {
          id: 'fmt_ri',
          name: 'RI (Imm9)',
          description: 'Single register + 9-bit immediate or I/O port.',
          slots: [
            { fieldCode: 'OPC', msb: 15, lsb: 12, fixedValue: null, label: 'opcode' },
            { fieldCode: 'RD', msb: 11, lsb: 9, fixedValue: null, label: 'rd' },
            { fieldCode: 'IMM9', msb: 8, lsb: 0, fixedValue: null, label: 'imm9' }
          ]
        },
        {
          id: 'fmt_j',
          name: 'J (Addr12)',
          description: 'Control-flow or zero-operand instruction.',
          slots: [
            { fieldCode: 'OPC', msb: 15, lsb: 12, fixedValue: null, label: 'opcode' },
            { fieldCode: 'ADDR12', msb: 11, lsb: 0, fixedValue: null, label: 'addr12' }
          ]
        }
      ],
      instructions: [
        { id: 't16_nop', mnemonic: 'NOP', category: 'control', formatId: 'fmt_j', customSlots: null, opcode: 0x0, subOpcode: null, fixedBits: { ADDR12: 0 }, allowedPrefixes: [], modifyFlags: [], minPrivilege: 'KERNEL', coprocessor: null, cycles: 1, rtl: 'PC = PC + 2', asmTemplate: 'NOP', description: 'No operation.' },
        { id: 't16_add', mnemonic: 'ADD', category: 'arithmetic', formatId: 'fmt_rrr', customSlots: null, opcode: 0x1, subOpcode: 0x0, fixedBits: {}, allowedPrefixes: [], modifyFlags: ['Z', 'C', 'N', 'V'], minPrivilege: 'KERNEL', coprocessor: null, cycles: 1, rtl: 'GPR[rd] = GPR[rs1] + GPR[rs2]', asmTemplate: 'ADD {rd}, {rs1}, {rs2}', description: '16-bit addition.' },
        { id: 't16_sub', mnemonic: 'SUB', category: 'arithmetic', formatId: 'fmt_rrr', customSlots: null, opcode: 0x1, subOpcode: 0x1, fixedBits: {}, allowedPrefixes: [], modifyFlags: ['Z', 'C', 'N', 'V'], minPrivilege: 'KERNEL', coprocessor: null, cycles: 1, rtl: 'GPR[rd] = GPR[rs1] - GPR[rs2]', asmTemplate: 'SUB {rd}, {rs1}, {rs2}', description: '16-bit subtraction.' },
        { id: 't16_and', mnemonic: 'AND', category: 'logic', formatId: 'fmt_rrr', customSlots: null, opcode: 0x1, subOpcode: 0x2, fixedBits: {}, allowedPrefixes: [], modifyFlags: ['Z', 'N'], minPrivilege: 'KERNEL', coprocessor: null, cycles: 1, rtl: 'GPR[rd] = GPR[rs1] & GPR[rs2]', asmTemplate: 'AND {rd}, {rs1}, {rs2}', description: 'Bitwise AND.' },
        { id: 't16_or', mnemonic: 'OR', category: 'logic', formatId: 'fmt_rrr', customSlots: null, opcode: 0x1, subOpcode: 0x3, fixedBits: {}, allowedPrefixes: [], modifyFlags: ['Z', 'N'], minPrivilege: 'KERNEL', coprocessor: null, cycles: 1, rtl: 'GPR[rd] = GPR[rs1] | GPR[rs2]', asmTemplate: 'OR {rd}, {rs1}, {rs2}', description: 'Bitwise OR.' },
        { id: 't16_xor', mnemonic: 'XOR', category: 'logic', formatId: 'fmt_rrr', customSlots: null, opcode: 0x1, subOpcode: 0x4, fixedBits: {}, allowedPrefixes: [], modifyFlags: ['Z', 'N'], minPrivilege: 'KERNEL', coprocessor: null, cycles: 1, rtl: 'GPR[rd] = GPR[rs1] ^ GPR[rs2]', asmTemplate: 'XOR {rd}, {rs1}, {rs2}', description: 'Bitwise XOR.' },
        { id: 't16_shl', mnemonic: 'SHL', category: 'logic', formatId: 'fmt_rrr', customSlots: null, opcode: 0x1, subOpcode: 0x5, fixedBits: {}, allowedPrefixes: [], modifyFlags: ['Z', 'C', 'N'], minPrivilege: 'KERNEL', coprocessor: null, cycles: 1, rtl: 'GPR[rd] = GPR[rs1] << (GPR[rs2] & 0xF)', asmTemplate: 'SHL {rd}, {rs1}, {rs2}', description: 'Logical left shift.' },
        { id: 't16_addi', mnemonic: 'ADDI', category: 'arithmetic', formatId: 'fmt_rri', customSlots: null, opcode: 0x2, subOpcode: null, fixedBits: {}, allowedPrefixes: [], modifyFlags: ['Z', 'C', 'N', 'V'], minPrivilege: 'KERNEL', coprocessor: null, cycles: 1, rtl: 'GPR[rd] = GPR[rs1] + sext(imm6)', asmTemplate: 'ADDI {rd}, {rs1}, {imm6}', description: 'Add signed 6-bit immediate.' },
        { id: 't16_ldi', mnemonic: 'LDI', category: 'data_transfer', formatId: 'fmt_ri', customSlots: null, opcode: 0x3, subOpcode: null, fixedBits: {}, allowedPrefixes: [], modifyFlags: [], minPrivilege: 'KERNEL', coprocessor: null, cycles: 1, rtl: 'GPR[rd] = sext(imm9)', asmTemplate: 'LDI {rd}, {imm9}', description: 'Load 9-bit signed immediate into rd.' },
        { id: 't16_ld', mnemonic: 'LD', category: 'load_store', formatId: 'fmt_rri', customSlots: null, opcode: 0x4, subOpcode: null, fixedBits: {}, allowedPrefixes: [], modifyFlags: [], minPrivilege: 'KERNEL', coprocessor: null, cycles: 2, rtl: 'GPR[rd] = mem16[GPR[rs1] + sext(imm6)]', asmTemplate: 'LD {rd}, {rs1}, {imm6}', description: 'Load 16-bit word from data RAM.' },
        { id: 't16_st', mnemonic: 'ST', category: 'load_store', formatId: 'fmt_rri', customSlots: null, opcode: 0x5, subOpcode: null, fixedBits: {}, allowedPrefixes: [], modifyFlags: [], minPrivilege: 'KERNEL', coprocessor: null, cycles: 2, rtl: 'mem16[GPR[rs1] + sext(imm6)] = GPR[rd]', asmTemplate: 'ST {rd}, {rs1}, {imm6}', description: 'Store 16-bit word to data RAM.' },
        { id: 't16_beq', mnemonic: 'BEQ', category: 'branch', formatId: 'fmt_rri', customSlots: null, opcode: 0x6, subOpcode: null, fixedBits: {}, allowedPrefixes: [], modifyFlags: [], minPrivilege: 'KERNEL', coprocessor: null, cycles: 2, rtl: 'if (GPR[rd] == GPR[rs1]) PC = PC + sext(imm6)', asmTemplate: 'BEQ {rd}, {rs1}, {imm6}', description: 'Branch if rd equals rs1.' },
        { id: 't16_bne', mnemonic: 'BNE', category: 'branch', formatId: 'fmt_rri', customSlots: null, opcode: 0x7, subOpcode: null, fixedBits: {}, allowedPrefixes: [], modifyFlags: [], minPrivilege: 'KERNEL', coprocessor: null, cycles: 2, rtl: 'if (GPR[rd] != GPR[rs1]) PC = PC + sext(imm6)', asmTemplate: 'BNE {rd}, {rs1}, {imm6}', description: 'Branch if rd differs from rs1.' },
        { id: 't16_jmp', mnemonic: 'JMP', category: 'control', formatId: 'fmt_j', customSlots: null, opcode: 0x8, subOpcode: null, fixedBits: {}, allowedPrefixes: [], modifyFlags: [], minPrivilege: 'KERNEL', coprocessor: null, cycles: 2, rtl: 'PC = addr12 << 1', asmTemplate: 'JMP {addr12}', description: 'Unconditional jump to word address.' },
        { id: 't16_in', mnemonic: 'IN', category: 'io', formatId: 'fmt_ri', customSlots: null, opcode: 0x9, subOpcode: null, fixedBits: {}, allowedPrefixes: [], modifyFlags: [], minPrivilege: 'KERNEL', coprocessor: null, cycles: 2, rtl: 'GPR[rd] = io_read(imm9)', asmTemplate: 'IN {rd}, {imm9}', description: 'Read peripheral I/O port into rd.' },
        { id: 't16_out', mnemonic: 'OUT', category: 'io', formatId: 'fmt_ri', customSlots: null, opcode: 0xA, subOpcode: null, fixedBits: {}, allowedPrefixes: [], modifyFlags: [], minPrivilege: 'KERNEL', coprocessor: null, cycles: 2, rtl: 'io_write(imm9, GPR[rd])', asmTemplate: 'OUT {rd}, {imm9}', description: 'Write rd to peripheral I/O port.' },
        { id: 't16_halt', mnemonic: 'HALT', category: 'system', formatId: 'fmt_j', customSlots: null, opcode: 0xF, subOpcode: null, fixedBits: { ADDR12: 0 }, allowedPrefixes: [], modifyFlags: [], minPrivilege: 'KERNEL', coprocessor: null, cycles: 1, rtl: 'HALTED = 1', asmTemplate: 'HALT', description: 'Halt CPU execution.' }
      ]
    };
  }

  function buildHaynekoArch32S() {
    var gprDefs = [
      [0, 'x0', ['zero'], true, 'Zero', 'Zero register, always holds the value 0.'],
      [1, 'ra', ['x1', 'r1'], false, 'Return Address / Result', 'Return Address register; integer return value in ABI.'],
      [2, 'rb', ['x2', 'r2'], false, 'Base / Arg 0', 'Base register, used for base addressing and arg 0.'],
      [3, 'rc', ['x3', 'r3'], false, 'Counter', 'Counter register, used for loop counting.'],
      [4, 'rd', ['x4', 'r4'], false, 'Data / Arg 1', 'Data register, used for general data storage and arg 1.'],
      [5, 'ri', ['x5', 'r5'], false, 'Index / IO / Arg 2', 'Index register and default port I/O accumulator.'],
      [6, 'bp', ['x6', 'r6', 'fp'], false, 'Base Pointer', 'Base Pointer register, used for stack frame management.'],
      [7, 'sp', ['x7', 'r7'], false, 'Stack Pointer', 'Stack Pointer register, points to the top of the stack.']
    ];
    for (var i = 8; i <= 23; i++) {
      gprDefs.push([i, 'r' + i, ['x' + i], false, 'GPR ' + i, 'General Purpose Register ' + i + '.']);
    }
    for (var t = 0; t < 8; t++) {
      gprDefs.push([24 + t, 't' + t, ['x' + (24 + t), 'r' + (24 + t)], false, 'Temporary ' + t, 'Temporary Register ' + t + ' (requires REX prefix).']);
    }

    var gprs = gprDefs.map(function (d) {
      return { index: d[0], name: d[1], aliases: d[2], hardwiredZero: d[3], role: d[4], description: d[5] };
    });

    var fprs = [];
    for (var f = 0; f < 16; f++) {
      fprs.push({ index: f, name: 'f' + f, aliases: [], hardwiredZero: false, role: 'Float32', description: 'Single Precision Floating Point Register ' + f + '.' });
    }
    for (var dIdx = 0; dIdx < 16; dIdx++) {
      fprs.push({ index: 16 + dIdx, name: 'd' + dIdx, aliases: ['f' + (16 + dIdx)], hardwiredZero: false, role: 'Float64', description: 'Double Precision Floating Point Register ' + dIdx + '.' });
    }

    return {
      schemaVersion: '1.0',
      meta: {
        name: 'Hayneko_Arch32S',
        version: '1.0',
        author: 'Hayneko',
        license: 'MIT',
        description: 'Hayneko_Arch32S is a 32-bit variable-length Harvard RISC-like architecture with nibble-packed register operands, REX extension prefixes, 7-stage pipeline, and modular coprocessors.',
        architectureType: 'harvard',
        encodingMode: 'variable',
        endianness: 'switchable'
      },
      hardware: {
        dataWidth: 32,
        addressWidth: 32,
        instructionWidth: 8,
        instructionAlignBytes: 1,
        maxInstructionBytes: 16,
        opcodeBits: 8
      },
      memoryMap: [
        { id: 'hk_rom', name: 'Boot ROM', start: 0x00000000, size: 0x00000400, type: 'ROM', access: 'RX', description: '1 KiB ROM image (rom.hvd).' },
        { id: 'hk_ram', name: 'Main RAM', start: 0x00000400, size: 0x00FFFC00, type: 'RAM', access: 'RWX', description: 'General executable/data RAM.' },
        { id: 'hk_stack', name: 'Stack & IDT', start: 0x01000000, size: 0x00100000, type: 'STACK', access: 'RW', description: 'Runtime stack and Interrupt Descriptor Table.' },
        { id: 'hk_mmio', name: 'Display & MMIO', start: 0xF0000000, size: 0x00040000, type: 'MMIO', access: 'RW', description: '256x256 RGBA framebuffer and peripheral registers.' }
      ],
      ioPorts: [
        { id: 'hk_p00', address: 0x00, width: 8, direction: 'OUT', name: 'CONSOLE_CHAR', protocol: 'Console', description: 'Output ri & 0xFF as ASCII character.' },
        { id: 'hk_p01', address: 0x01, width: 32, direction: 'OUT', name: 'CONSOLE_DEC', protocol: 'Console', description: 'Print ri as signed/unsigned decimal integer.' },
        { id: 'hk_p02', address: 0x02, width: 8, direction: 'IN', name: 'CONSOLE_IN', protocol: 'Console', description: 'Read one byte from stdin into ri.' },
        { id: 'hk_p04', address: 0x04, width: 8, direction: 'OUT', name: 'MNTRCONTROL', protocol: 'Display', description: '256x256 display cursor shift register [x, y, 0, 0].' },
        { id: 'hk_p05', address: 0x05, width: 8, direction: 'OUT', name: 'MNTRCOLOR', protocol: 'Display', description: '256x256 pixel RGBA/refresh shift register [R, G, B, refresh].' },
        { id: 'hk_p10', address: 0x10, width: 32, direction: 'OUT', name: 'VM_EXIT', protocol: 'System', description: 'Terminate VM with exit code in ri.' },
        { id: 'hk_p20', address: 0x20, width: 32, direction: 'OUT', name: 'DISK_READ', protocol: 'Block512', description: 'Read 512B sector LBA=rd into RAM address=ri.' },
        { id: 'hk_p21', address: 0x21, width: 32, direction: 'OUT', name: 'DISK_WRITE', protocol: 'Block512', description: 'Write 512B sector from RAM address=ri to LBA=rd.' }
      ],
      registerBanks: [
        { id: 'gpr', name: 'Integer GPRs (x0-t7)', kind: 'GPR', bitWidth: 32, minPrivilege: 'L0', registers: gprs },
        { id: 'fpr', name: 'Floating-Point (f0-f15, d0-d15)', kind: 'FPR', bitWidth: 64, minPrivilege: 'L0', registers: fprs },
        {
          id: 'cr',
          name: 'Control Registers (cr0-cr3)',
          kind: 'CR',
          bitWidth: 32,
          minPrivilege: 'L2',
          registers: [
            { index: 0, name: 'cr0', aliases: [], hardwiredZero: false, role: 'System Control', description: 'System control and configuration.' },
            { index: 1, name: 'cr1', aliases: [], hardwiredZero: false, role: 'MMU / Protection', description: 'Memory management and protection.' },
            { index: 2, name: 'cr2', aliases: [], hardwiredZero: false, role: 'Interrupt Status', description: 'Interrupt handling and fault status.' },
            { index: 3, name: 'cr3', aliases: [], hardwiredZero: false, role: 'Perf Monitor', description: 'System performance monitoring.' }
          ]
        },
        {
          id: 'kr',
          name: 'Kernel Registers',
          kind: 'KR',
          bitWidth: 32,
          minPrivilege: 'L2',
          registers: [
            { index: 0, name: 'mode', aliases: [], hardwiredZero: false, role: 'Privilege Mode', description: 'Current operating privilege level.' },
            { index: 1, name: 'status', aliases: [], hardwiredZero: false, role: 'Kernel Status', description: 'Kernel status flags.' },
            { index: 2, name: 'ip', aliases: ['pc'], hardwiredZero: false, role: 'Instruction Pointer', description: 'Address of next instruction.' },
            { index: 3, name: 'idt', aliases: [], hardwiredZero: false, role: 'IDT Base', description: 'Interrupt Descriptor Table base pointer.' }
          ]
        }
      ],
      flags: [
        { id: 'hk_zf', bit: 0, name: 'ZF', register: 'FLAGS', resetValue: 0, access: 'RW', description: 'Zero Flag.' },
        { id: 'hk_cf', bit: 1, name: 'CF', register: 'FLAGS', resetValue: 0, access: 'RW', description: 'Carry Flag.' },
        { id: 'hk_of', bit: 2, name: 'OF', register: 'FLAGS', resetValue: 0, access: 'RW', description: 'Overflow Flag.' },
        { id: 'hk_nf', bit: 3, name: 'NF', register: 'FLAGS', resetValue: 0, access: 'RW', description: 'Negative Flag.' },
        { id: 'hk_df', bit: 4, name: 'DF', register: 'FLAGS', resetValue: 0, access: 'RW', description: 'Direction Flag for string ops.' },
        { id: 'hk_flz', bit: 5, name: 'FLZ', register: 'FLAGS', resetValue: 0, access: 'RW', description: 'Floating-Point Divide-by-Zero Flag.' },
        { id: 'hk_flo', bit: 6, name: 'FLO', register: 'FLAGS', resetValue: 0, access: 'RW', description: 'Floating-Point Overflow Flag.' },
        { id: 'hk_flv', bit: 7, name: 'FLV', register: 'FLAGS', resetValue: 0, access: 'RW', description: 'Floating-Point Inaccurate / Invalid Flag.' },
        { id: 'hk_if', bit: 8, name: 'IF', register: 'FLAGS', resetValue: 0, access: 'RW', description: 'Interrupt Enable Flag.' },
        { id: 'hk_be', bit: 12, name: 'BE', register: 'FLAGS', resetValue: 0, access: 'RW', description: 'Big Endian Data Mode Flag.' },
        { id: 'hk_ac', bit: 13, name: 'AC', register: 'FLAGS', resetValue: 0, access: 'RW', description: 'Alignment Check Flag.' },
        { id: 'hk_xte', bit: 16, name: 'XTE', register: 'STATUS', resetValue: 0, access: 'RW', description: 'XTU Coprocessor Enable.' },
        { id: 'hk_bme', bit: 17, name: 'BME', register: 'STATUS', resetValue: 0, access: 'RW', description: 'BMU Coprocessor Enable.' },
        { id: 'hk_cie', bit: 18, name: 'CIE', register: 'STATUS', resetValue: 0, access: 'RW', description: 'CIU Coprocessor Enable.' },
        { id: 'hk_vie', bit: 24, name: 'VIE', register: 'STATUS', resetValue: 0, access: 'RW', description: 'Virtual Mode Interrupt Enable.' },
        { id: 'hk_prot', bit: 30, name: 'PROT', register: 'STATUS', resetValue: 0, access: 'RW', description: 'Protected Mode Enable.' }
      ],
      privilegeModes: [
        { id: 'hk_l0', level: 0, name: 'L0', description: 'User mode for applications.' },
        { id: 'hk_l1', level: 1, name: 'L1', description: 'Trusted application mode.' },
        { id: 'hk_l2', level: 2, name: 'L2', description: 'Restricted / sandboxed mode.' },
        { id: 'hk_l3', level: 3, name: 'L3', description: 'Host OS kernel mode.' },
        { id: 'hk_l4', level: 4, name: 'L4', description: 'Hardware / firmware mode.' },
        { id: 'hk_l5', level: 5, name: 'L5', description: 'Hypervisor mode.' },
        { id: 'hk_l6', level: 6, name: 'L6', description: 'Virtual Machine guest mode.' },
        { id: 'hk_l7', level: 7, name: 'L7', description: 'Platform Secure enclave mode.' }
      ],
      interrupts: [
        { vector: 0, name: '#BRK', kind: 'trap', returnAddr: 'next', description: 'Breakpoint trap.' },
        { vector: 1, name: '#DIV', kind: 'exception', returnAddr: 'fault', description: 'Divide-by-zero fault.' },
        { vector: 2, name: '#NMI', kind: 'irq', returnAddr: 'next', description: 'Non-maskable interrupt.' },
        { vector: 3, name: '#HLT', kind: 'exception', returnAddr: 'fault', description: 'Halt interrupt.' },
        { vector: 4, name: '#MCC', kind: 'exception', returnAddr: 'fault', description: 'Machine check fault.' },
        { vector: 5, name: '#MAV', kind: 'exception', returnAddr: 'fault', description: 'Memory access violation.' },
        { vector: 6, name: '#UDI', kind: 'exception', returnAddr: 'fault', description: 'Undefined instruction fault.' },
        { vector: 7, name: '#PGF', kind: 'exception', returnAddr: 'fault', description: 'Page fault.' },
        { vector: 8, name: '~KBD', kind: 'irq', returnAddr: 'next', description: 'Keyboard IRQ.' },
        { vector: 15, name: '~PIT', kind: 'irq', returnAddr: 'next', description: 'Programmable Interval Timer IRQ.' },
        { vector: 17, name: '~HDD', kind: 'irq', returnAddr: 'next', description: 'Hard disk IRQ.' },
        { vector: 64, name: 'SYSCALL', kind: 'syscall', returnAddr: 'next', description: 'Default software syscall vector (0x40).' }
      ],
      microarch: {
        pipelineStages: [
          { name: 'Instruction Fetch', abbr: 'IF', description: 'Fetch raw byte stream into decode buffer.' },
          { name: 'Instruction Get Length', abbr: 'IGL', description: 'Pre-decode prefixes and determine variable instruction length.' },
          { name: 'Instruction Decode', abbr: 'ID', description: 'Decode opcode, sub-opcode, and register fields.' },
          { name: 'Address Calculation', abbr: 'AC', description: 'Compute effective memory/branch addresses.' },
          { name: 'Execute', abbr: 'EX', description: 'ALU / FPU / Coprocessor execution.' },
          { name: 'Memory Access', abbr: 'MEM', description: 'Load/store cache and MMU translation.' },
          { name: 'Write Back', abbr: 'WB', description: 'Commit register and flag results.' }
        ],
        outOfOrder: false,
        coprocessors: [
          { name: 'XTU', arch: 'hayneko_arch32X', description: 'Extension Unit for additional and vector instructions.' },
          { name: 'BMU', arch: 'hayneko_arch32B', description: 'Big Math Unit for complex math operations.' },
          { name: 'MMU', arch: 'hayneko_arch32M', description: 'Memory Management Unit for two-level paging.' },
          { name: 'KCU', arch: 'hayneko_arch32K (inbuilt)', description: 'Kernel Control Unit for system operations.' },
          { name: 'CIU', arch: 'hayneko_arch32C', description: 'Complex Instruction Extension Unit.' }
        ],
        cache: { l1iKB: 32, l1dKB: 32, l2KB: 1024, lineBytes: 64, associativity: '4-way L1 / 8-way L2', notes: 'L2 line size 256 bytes.' },
        virtualMemory: { supported: true, pageSizeBytes: 4096, levels: 2, translation: 'two-level paging', notes: '4 KiB pages.' },
        abi: {
          intReturn: 'ra',
          intArgs: ['rb', 'rd', 'ri', 'r8', 'r9', 'r10', 'r11', 'r12'],
          fpReturn: ['f0', 'd0'],
          fpArgs: ['f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7', 'f8', 'd1', 'd2', 'd3', 'd4', 'd5', 'd6', 'd7', 'd8'],
          syscallArgs: ['ra', 'rc', 'r13', 'r14', 'r15'],
          calleeSaved: ['bp', 'sp', 'r16', 'r17', 'r18', 'r19', 'r20', 'r21', 'r22', 'r23'],
          stackPointer: 'sp',
          framePointer: 'bp',
          linkRegister: 'ra',
          notes: 'Hayneko_Arch32S v1 calling convention.'
        }
      },
      prefixes: [
        { id: 'hk_rex', name: 'REX', byteValue: 0xE0, byteMask: 0xF0, kind: 'rex', extendsFields: ['DRG', 'SR1', 'SR2', 'SR3'], extraBits: 1, description: 'Register Extension Prefix (0xE0..0xEF): extends 4-bit register fields to r16-r31 (t0-t7).' },
        { id: 'hk_isl', name: 'ISL', byteValue: 0xD0, byteMask: 0xF0, kind: 'length', extendsFields: [], extraBits: 0, description: 'Instruction Specific Length Prefix (0xD0..0xDF).' },
        { id: 'hk_dbi', name: 'DBI', byteValue: 0xF0, byteMask: 0xFF, kind: 'extension', extendsFields: [], extraBits: 0, description: 'Double Byte Instruction escape prefix.' },
        { id: 'hk_tbi', name: 'TBI', byteValue: 0xF1, byteMask: 0xFF, kind: 'extension', extendsFields: [], extraBits: 0, description: 'Triple Byte Instruction escape prefix.' },
        { id: 'hk_brh', name: 'BRH_H', byteValue: 0xF2, byteMask: 0xFE, kind: 'other', extendsFields: [], extraBits: 0, description: 'Branch Hint Prefix (0xF2 NT / 0xF3 T).' },
        { id: 'hk_lock', name: 'LOCK', byteValue: 0xF4, byteMask: 0xFF, kind: 'lock', extendsFields: [], extraBits: 0, description: 'Atomic memory bus lock prefix.' },
        { id: 'hk_xtu', name: 'XTU', byteValue: 0xF5, byteMask: 0xFF, kind: 'extension', extendsFields: [], extraBits: 0, description: 'Extended Instruction Unit prefix.' },
        { id: 'hk_bmu', name: 'BMU', byteValue: 0xF6, byteMask: 0xFF, kind: 'extension', extendsFields: [], extraBits: 0, description: 'Big Math Unit prefix.' }
      ],
      fields: [
        { id: 'hk_f_opc', code: 'OPC', name: 'Opcode', bits: 8, kind: 'opcode', bankId: null, defaultValue: 0, description: 'Primary 8-bit opcode byte.' },
        { id: 'hk_f_sop', code: 'SOP', name: 'Sub-Opcode', bits: 4, kind: 'sub_opcode', bankId: null, defaultValue: 0, description: '4-bit sub-opcode nibble.' },
        { id: 'hk_f_drg', code: 'DRG', name: 'Dest GPR', bits: 4, kind: 'reg', bankId: 'gpr', defaultValue: 0, description: 'Destination GPR (extended to 5b via REX).' },
        { id: 'hk_f_sr1', code: 'SR1', name: 'Source GPR 1', bits: 4, kind: 'reg', bankId: 'gpr', defaultValue: 0, description: 'Source GPR 1 (extended to 5b via REX).' },
        { id: 'hk_f_sr2', code: 'SR2', name: 'Source GPR 2', bits: 4, kind: 'reg', bankId: 'gpr', defaultValue: 0, description: 'Source GPR 2 (extended to 5b via REX).' },
        { id: 'hk_f_sr3', code: 'SR3', name: 'Source GPR 3', bits: 4, kind: 'reg', bankId: 'gpr', defaultValue: 0, description: 'Source GPR 3 (extended to 5b via REX).' },
        { id: 'hk_f_drc', code: 'DRC', name: 'Dest CR', bits: 4, kind: 'reg', bankId: 'cr', defaultValue: 0, description: 'Destination Control Register.' },
        { id: 'hk_f_src', code: 'SRC', name: 'Source CR', bits: 4, kind: 'reg', bankId: 'cr', defaultValue: 0, description: 'Source Control Register.' },
        { id: 'hk_f_im8', code: 'IM8', name: 'Imm8', bits: 8, kind: 'imm_u', bankId: null, defaultValue: 0, description: '8-bit immediate value.' },
        { id: 'hk_f_i16', code: 'I16', name: 'Imm16', bits: 16, kind: 'imm_u', bankId: null, defaultValue: 0, description: '16-bit immediate value.' },
        { id: 'hk_f_i32', code: 'I32', name: 'Imm32', bits: 32, kind: 'imm_u', bankId: null, defaultValue: 0, description: '32-bit immediate value.' },
        { id: 'hk_f_of8', code: 'OF8', name: 'Offset8', bits: 8, kind: 'offset_s', bankId: null, defaultValue: 0, description: 'Signed 8-bit memory offset.' },
        { id: 'hk_f_o16', code: 'O16', name: 'Offset16', bits: 16, kind: 'offset_s', bankId: null, defaultValue: 0, description: 'Signed 16-bit PC-relative offset.' },
        { id: 'hk_f_a16', code: 'A16', name: 'Addr16', bits: 16, kind: 'addr', bankId: null, defaultValue: 0, description: '16-bit absolute address.' },
        { id: 'hk_f_a32', code: 'A32', name: 'Addr32', bits: 32, kind: 'addr', bankId: null, defaultValue: 0, description: '32-bit absolute address.' },
        { id: 'hk_f_prt', code: 'PRT', name: 'Port8', bits: 8, kind: 'imm_u', bankId: null, defaultValue: 0, description: '8-bit I/O port address.' }
      ],
      formats: [
        { id: 'fmt_opc', name: '1B OPC', description: 'Single-byte opcode only.', slots: [{ fieldCode: 'OPC', label: 'OPC' }] },
        { id: 'fmt_rr', name: '2B DRG-SR1', description: 'Opcode + DRG/SR1 nibbles.', slots: [{ fieldCode: 'OPC', label: 'OPC' }, { fieldCode: 'DRG', label: 'DRG' }, { fieldCode: 'SR1', label: 'SR1' }] },
        { id: 'fmt_cmp', name: '2B SR1-SR2', description: 'Opcode + SR1/SR2 nibbles.', slots: [{ fieldCode: 'OPC', label: 'OPC' }, { fieldCode: 'SR1', label: 'SR1' }, { fieldCode: 'SR2', label: 'SR2' }] },
        { id: 'fmt_r0', name: '2B DRG-0x0', description: 'Opcode + DRG + zero nibble.', slots: [{ fieldCode: 'OPC', label: 'OPC' }, { fieldCode: 'DRG', label: 'DRG' }, { fieldCode: '0x0', bits: 4, fixedValue: 0, label: '0x0' }] },
        { id: 'fmt_sop_r', name: '2B DRG-SOP', description: 'Opcode + DRG + SOP.', slots: [{ fieldCode: 'OPC', label: 'OPC' }, { fieldCode: 'DRG', label: 'DRG' }, { fieldCode: 'SOP', label: 'SOP' }] },
        { id: 'fmt_io', name: '2B Port', description: 'Opcode + 8-bit I/O port.', slots: [{ fieldCode: 'OPC', label: 'OPC' }, { fieldCode: 'PRT', label: 'PRT' }] },
        { id: 'fmt_jmp16', name: '3B Addr16', description: 'Opcode + 16-bit absolute address.', slots: [{ fieldCode: 'OPC', label: 'OPC' }, { fieldCode: 'A16', label: 'A16' }] },
        { id: 'fmt_br16', name: '3B Off16', description: 'Opcode + 16-bit signed relative offset.', slots: [{ fieldCode: 'OPC', label: 'OPC' }, { fieldCode: 'O16', label: 'O16' }] },
        { id: 'fmt_mem8', name: '3B DRG-SR1-OF8', description: 'Load / LEA with 8-bit signed offset.', slots: [{ fieldCode: 'OPC', label: 'OPC' }, { fieldCode: 'DRG', label: 'DRG' }, { fieldCode: 'SR1', label: 'SR1' }, { fieldCode: 'OF8', label: 'OF8' }] },
        { id: 'fmt_st8', name: '3B SR1-DRG-OF8', description: 'Store SR1 into [DRG + OF8].', slots: [{ fieldCode: 'OPC', label: 'OPC' }, { fieldCode: 'SR1', label: 'SR1' }, { fieldCode: 'DRG', label: 'DRG' }, { fieldCode: 'OF8', label: 'OF8' }] },
        { id: 'fmt_rrr', name: '3B DRG-0-SR1-SR2', description: '3-register arithmetic instruction.', slots: [{ fieldCode: 'OPC', label: 'OPC' }, { fieldCode: 'DRG', label: 'DRG' }, { fieldCode: '0x0', bits: 4, fixedValue: 0, label: '0x0' }, { fieldCode: 'SR1', label: 'SR1' }, { fieldCode: 'SR2', label: 'SR2' }] },
        { id: 'fmt_sop_rrr', name: '3B DRG-SOP-SR1-SR2', description: '3-register logic instruction with SOP.', slots: [{ fieldCode: 'OPC', label: 'OPC' }, { fieldCode: 'DRG', label: 'DRG' }, { fieldCode: 'SOP', label: 'SOP' }, { fieldCode: 'SR1', label: 'SR1' }, { fieldCode: 'SR2', label: 'SR2' }] },
        { id: 'fmt_sop_im8', name: '3B DRG-SOP-IM8', description: 'Load 8-bit immediate with SOP.', slots: [{ fieldCode: 'OPC', label: 'OPC' }, { fieldCode: 'DRG', label: 'DRG' }, { fieldCode: 'SOP', label: 'SOP' }, { fieldCode: 'IM8', label: 'IM8' }] },
        { id: 'fmt_sop_i32', name: '6B DRG-SOP-I32', description: 'Load 32-bit immediate with SOP.', slots: [{ fieldCode: 'OPC', label: 'OPC' }, { fieldCode: 'DRG', label: 'DRG' }, { fieldCode: 'SOP', label: 'SOP' }, { fieldCode: 'I32', label: 'I32' }] }
      ],
      instructions: [
        { id: 'hk_nop', mnemonic: 'NOP', category: 'control', formatId: 'fmt_opc', customSlots: null, opcode: 0x00, subOpcode: null, fixedBits: {}, allowedPrefixes: [], modifyFlags: [], minPrivilege: 'L0', coprocessor: null, cycles: 1, rtl: 'IP = IP + 1', asmTemplate: 'NOP', description: 'No Operation - occupies 1 byte.' },
        { id: 'hk_mov', mnemonic: 'MOV', category: 'data_transfer', formatId: 'fmt_rr', customSlots: null, opcode: 0x01, subOpcode: null, fixedBits: {}, allowedPrefixes: ['REX'], modifyFlags: [], minPrivilege: 'L0', coprocessor: null, cycles: 1, rtl: 'GPR[DRG] = GPR[SR1]', asmTemplate: 'MOV {DRG}, {SR1}', description: 'Copy value from SR1 to DRG.' },
        { id: 'hk_lea', mnemonic: 'LEA', category: 'control', formatId: 'fmt_mem8', customSlots: null, opcode: 0x04, subOpcode: null, fixedBits: {}, allowedPrefixes: ['REX'], modifyFlags: [], minPrivilege: 'L0', coprocessor: null, cycles: 1, rtl: 'GPR[DRG] = GPR[SR1] + sext(OF8)', asmTemplate: 'LEA {DRG}, {SR1}, {OF8}', description: 'Load effective address SR1 + signed OF8.' },
        { id: 'hk_cmp', mnemonic: 'CMP', category: 'control', formatId: 'fmt_cmp', customSlots: null, opcode: 0x07, subOpcode: null, fixedBits: {}, allowedPrefixes: ['REX'], modifyFlags: ['ZF', 'CF', 'OF', 'NF'], minPrivilege: 'L0', coprocessor: null, cycles: 1, rtl: 'flags(GPR[SR1] - GPR[SR2])', asmTemplate: 'CMP {SR1}, {SR2}', description: 'Compare SR1 and SR2 and update flags.' },
        { id: 'hk_jmp', mnemonic: 'JMP', category: 'control', formatId: 'fmt_jmp16', customSlots: null, opcode: 0x08, subOpcode: null, fixedBits: {}, allowedPrefixes: [], modifyFlags: [], minPrivilege: 'L0', coprocessor: null, cycles: 2, rtl: 'IP = A16', asmTemplate: 'JMP {A16}', description: 'Jump near to 16-bit absolute address.' },
        { id: 'hk_jmpr', mnemonic: 'JMPR', category: 'control', formatId: 'fmt_r0', customSlots: null, opcode: 0x09, subOpcode: null, fixedBits: {}, allowedPrefixes: ['REX'], modifyFlags: [], minPrivilege: 'L0', coprocessor: null, cycles: 2, rtl: 'IP = GPR[DRG]', asmTemplate: 'JMPR {DRG}', description: 'Jump unconditionally to address in DRG.' },
        { id: 'hk_in', mnemonic: 'IN', category: 'io', formatId: 'fmt_io', customSlots: null, opcode: 0x0D, subOpcode: null, fixedBits: {}, allowedPrefixes: [], modifyFlags: [], minPrivilege: 'L0', coprocessor: null, cycles: 2, rtl: 'GPR[ri] = io_in(PRT)', asmTemplate: 'IN {PRT}', description: 'Read byte from I/O port PRT into ri.' },
        { id: 'hk_out', mnemonic: 'OUT', category: 'io', formatId: 'fmt_io', customSlots: null, opcode: 0x0E, subOpcode: null, fixedBits: {}, allowedPrefixes: [], modifyFlags: [], minPrivilege: 'L0', coprocessor: null, cycles: 2, rtl: 'io_out(PRT, GPR[ri])', asmTemplate: 'OUT {PRT}', description: 'Write ri to I/O port PRT.' },
        { id: 'hk_syscall', mnemonic: 'SYSCALL', category: 'system', formatId: 'fmt_opc', customSlots: null, opcode: 0x0F, subOpcode: null, fixedBits: {}, allowedPrefixes: [], modifyFlags: [], minPrivilege: 'L0', coprocessor: null, cycles: 6, rtl: 'push(FLAGS); push(next_IP); IP = mem32[IDT + 0x40 * 4]', asmTemplate: 'SYSCALL', description: 'Invoke operating system call vector.' },

        { id: 'hk_ld', mnemonic: 'LD', category: 'load_store', formatId: 'fmt_mem8', customSlots: null, opcode: 0x10, subOpcode: null, fixedBits: {}, allowedPrefixes: ['REX', 'LOCK'], modifyFlags: [], minPrivilege: 'L0', coprocessor: null, cycles: 2, rtl: 'GPR[DRG] = mem32[GPR[SR1] + sext(OF8)]', asmTemplate: 'LD {DRG}, {SR1}, {OF8}', description: 'Load 32-bit word from [SR1 + OF8].' },
        { id: 'hk_st', mnemonic: 'ST', category: 'load_store', formatId: 'fmt_st8', customSlots: null, opcode: 0x11, subOpcode: null, fixedBits: {}, allowedPrefixes: ['REX', 'LOCK'], modifyFlags: [], minPrivilege: 'L0', coprocessor: null, cycles: 2, rtl: 'mem32[GPR[DRG] + sext(OF8)] = GPR[SR1]', asmTemplate: 'ST {SR1}, {DRG}, {OF8}', description: 'Store 32-bit word SR1 to [DRG + OF8].' },

        { id: 'hk_jz', mnemonic: 'JZ', category: 'branch', formatId: 'fmt_br16', customSlots: null, opcode: 0x20, subOpcode: null, fixedBits: {}, allowedPrefixes: ['BRH_H'], modifyFlags: [], minPrivilege: 'L0', coprocessor: null, cycles: 2, rtl: 'if (ZF) IP = start_IP + sext(O16)', asmTemplate: 'JZ {O16}', description: 'Jump relative if Zero Flag is set.' },
        { id: 'hk_jnz', mnemonic: 'JNZ', category: 'branch', formatId: 'fmt_br16', customSlots: null, opcode: 0x24, subOpcode: null, fixedBits: {}, allowedPrefixes: ['BRH_H'], modifyFlags: [], minPrivilege: 'L0', coprocessor: null, cycles: 2, rtl: 'if (!ZF) IP = start_IP + sext(O16)', asmTemplate: 'JNZ {O16}', description: 'Jump relative if Zero Flag is clear.' },
        { id: 'hk_call', mnemonic: 'CALL', category: 'control', formatId: 'fmt_jmp16', customSlots: null, opcode: 0x2E, subOpcode: null, fixedBits: {}, allowedPrefixes: [], modifyFlags: [], minPrivilege: 'L0', coprocessor: null, cycles: 3, rtl: 'SP -= 4; mem32[SP] = next_IP; IP = A16', asmTemplate: 'CALL {A16}', description: 'Call subroutine at 16-bit address.' },
        { id: 'hk_ret', mnemonic: 'RET', category: 'control', formatId: 'fmt_opc', customSlots: null, opcode: 0x2F, subOpcode: null, fixedBits: {}, allowedPrefixes: [], modifyFlags: [], minPrivilege: 'L0', coprocessor: null, cycles: 3, rtl: 'IP = mem32[SP]; SP += 4', asmTemplate: 'RET', description: 'Return from subroutine.' },

        { id: 'hk_push', mnemonic: 'PUSH', category: 'stack', formatId: 'fmt_sop_r', customSlots: null, opcode: 0x48, subOpcode: 0x8, fixedBits: {}, allowedPrefixes: ['REX'], modifyFlags: [], minPrivilege: 'L0', coprocessor: null, cycles: 2, rtl: 'SP -= 4; mem32[SP] = GPR[DRG]', asmTemplate: 'PUSH {DRG}', description: 'Push register DRG onto stack.' },
        { id: 'hk_pop', mnemonic: 'POP', category: 'stack', formatId: 'fmt_sop_r', customSlots: null, opcode: 0x48, subOpcode: 0x9, fixedBits: {}, allowedPrefixes: ['REX'], modifyFlags: [], minPrivilege: 'L0', coprocessor: null, cycles: 2, rtl: 'GPR[DRG] = mem32[SP]; SP += 4', asmTemplate: 'POP {DRG}', description: 'Pop top of stack into register DRG.' },

        { id: 'hk_xor', mnemonic: 'XOR', category: 'logic', formatId: 'fmt_sop_rrr', customSlots: null, opcode: 0x50, subOpcode: 0x1, fixedBits: {}, allowedPrefixes: ['REX'], modifyFlags: ['ZF', 'NF'], minPrivilege: 'L0', coprocessor: null, cycles: 1, rtl: 'GPR[DRG] = GPR[SR1] ^ GPR[SR2]', asmTemplate: 'XOR {DRG}, {SR1}, {SR2}', description: 'Bitwise XOR of SR1 and SR2.' },
        { id: 'hk_and', mnemonic: 'AND', category: 'logic', formatId: 'fmt_sop_rrr', customSlots: null, opcode: 0x50, subOpcode: 0x2, fixedBits: {}, allowedPrefixes: ['REX'], modifyFlags: ['ZF', 'NF'], minPrivilege: 'L0', coprocessor: null, cycles: 1, rtl: 'GPR[DRG] = GPR[SR1] & GPR[SR2]', asmTemplate: 'AND {DRG}, {SR1}, {SR2}', description: 'Bitwise AND of SR1 and SR2.' },
        { id: 'hk_or', mnemonic: 'OR', category: 'logic', formatId: 'fmt_sop_rrr', customSlots: null, opcode: 0x50, subOpcode: 0x3, fixedBits: {}, allowedPrefixes: ['REX'], modifyFlags: ['ZF', 'NF'], minPrivilege: 'L0', coprocessor: null, cycles: 1, rtl: 'GPR[DRG] = GPR[SR1] | GPR[SR2]', asmTemplate: 'OR {DRG}, {SR1}, {SR2}', description: 'Bitwise OR of SR1 and SR2.' },
        { id: 'hk_imm', mnemonic: 'IMM', category: 'control', formatId: 'fmt_sop_i32', customSlots: null, opcode: 0x50, subOpcode: 0xA, fixedBits: {}, allowedPrefixes: ['REX'], modifyFlags: [], minPrivilege: 'L0', coprocessor: null, cycles: 1, rtl: 'GPR[DRG] = I32', asmTemplate: 'IMM {DRG}, {I32}', description: 'Load 32-bit immediate into DRG.' },
        { id: 'hk_immb', mnemonic: 'IMMB', category: 'control', formatId: 'fmt_sop_im8', customSlots: null, opcode: 0x50, subOpcode: 0xB, fixedBits: {}, allowedPrefixes: ['REX'], modifyFlags: [], minPrivilege: 'L0', coprocessor: null, cycles: 1, rtl: 'GPR[DRG] = zext(IM8)', asmTemplate: 'IMMB {DRG}, {IM8}', description: 'Load zero-extended 8-bit immediate into DRG.' },
        { id: 'hk_not', mnemonic: 'NOT', category: 'logic', formatId: 'fmt_rr', customSlots: null, opcode: 0x54, subOpcode: null, fixedBits: {}, allowedPrefixes: ['REX'], modifyFlags: ['ZF', 'NF'], minPrivilege: 'L0', coprocessor: null, cycles: 1, rtl: 'GPR[DRG] = ~GPR[SR1]', asmTemplate: 'NOT {DRG}, {SR1}', description: 'Bitwise NOT of SR1 into DRG.' },

        { id: 'hk_inc', mnemonic: 'INC', category: 'arithmetic', formatId: 'fmt_rr', customSlots: null, opcode: 0x68, subOpcode: null, fixedBits: {}, allowedPrefixes: ['REX'], modifyFlags: ['ZF', 'CF', 'OF', 'NF'], minPrivilege: 'L0', coprocessor: null, cycles: 1, rtl: 'GPR[DRG] = GPR[SR1] + 1', asmTemplate: 'INC {DRG}, {SR1}', description: 'Increment SR1 and store in DRG.' },
        { id: 'hk_dec', mnemonic: 'DEC', category: 'arithmetic', formatId: 'fmt_rr', customSlots: null, opcode: 0x6C, subOpcode: null, fixedBits: {}, allowedPrefixes: ['REX'], modifyFlags: ['ZF', 'CF', 'OF', 'NF'], minPrivilege: 'L0', coprocessor: null, cycles: 1, rtl: 'GPR[DRG] = GPR[SR1] - 1', asmTemplate: 'DEC {DRG}, {SR1}', description: 'Decrement SR1 and store in DRG.' },
        { id: 'hk_add', mnemonic: 'ADD', category: 'arithmetic', formatId: 'fmt_rrr', customSlots: null, opcode: 0x70, subOpcode: null, fixedBits: {}, allowedPrefixes: ['REX'], modifyFlags: ['ZF', 'CF', 'OF', 'NF'], minPrivilege: 'L0', coprocessor: null, cycles: 1, rtl: 'GPR[DRG] = GPR[SR1] + GPR[SR2]', asmTemplate: 'ADD {DRG}, {SR1}, {SR2}', description: 'Add SR1 and SR2 into DRG.' },
        { id: 'hk_sub', mnemonic: 'SUB', category: 'arithmetic', formatId: 'fmt_rrr', customSlots: null, opcode: 0x74, subOpcode: null, fixedBits: {}, allowedPrefixes: ['REX'], modifyFlags: ['ZF', 'CF', 'OF', 'NF'], minPrivilege: 'L0', coprocessor: null, cycles: 1, rtl: 'GPR[DRG] = GPR[SR1] - GPR[SR2]', asmTemplate: 'SUB {DRG}, {SR1}, {SR2}', description: 'Subtract SR2 from SR1 into DRG.' },
        { id: 'hk_halt', mnemonic: 'HALT', category: 'system', formatId: 'fmt_opc', customSlots: null, opcode: 0x90, subOpcode: null, fixedBits: {}, allowedPrefixes: [], modifyFlags: [], minPrivilege: 'L0', coprocessor: null, cycles: 1, rtl: 'HALTED = 1', asmTemplate: 'HALT', description: 'Stop processor execution.' }
      ]
    };
  }

  var REGISTRY = [
    {
      id: 'rv32-mini',
      name: 'RV32-Mini',
      mode: 'fixed',
      summary: 'Fixed 32-bit RISC (RV32I-inspired, 32 GPRs, R/I/S/B/U/J formats, 5-stage pipeline, 26 instructions)',
      builder: buildRV32Mini,
      sampleAsm: [
        '; RV32-Mini Demo: sum 1..5 in a0',
        'ADDI a0, zero, 0',
        'ADDI t0, zero, 5',
        'loop:',
        'ADD  a0, a0, t0',
        'ADDI t0, t0, -1',
        'BNE  t0, zero, loop',
        'ECALL'
      ].join('\n')
    },
    {
      id: 'toy-16',
      name: 'Toy-16 Softcore',
      mode: 'fixed',
      summary: 'Fixed 16-bit minimal educational softcore (8 GPRs, 4-bit opcode, 4 formats, 17 instructions)',
      builder: buildToy16,
      sampleAsm: [
        '; Toy-16 Demo: compute 3 + 4 and output to LEDs',
        'LDI  r1, 3',
        'LDI  r2, 4',
        'ADD  r3, r1, r2',
        'OUT  r3, 0x02',
        'HALT'
      ].join('\n')
    },
    {
      id: 'hayneko-arch32s',
      name: 'Hayneko_Arch32S',
      mode: 'variable',
      summary: 'Variable-length 32-bit Harvard byte/nibble stream (32 GPRs + REX prefix, 7-stage pipeline, 28 instructions)',
      builder: buildHaynekoArch32S,
      sampleAsm: [
        '; Hayneko_Arch32S Demo: print "A" and add using REX register t0',
        'IMMB ri, 0x41',
        'OUT  0x00',
        'IMMB t0, 10',
        'IMMB rb, 32',
        'ADD  ra, t0, rb',
        'HALT'
      ].join('\n')
    }
  ];

  function list() {
    return REGISTRY.map(function (p) {
      return {
        id: p.id,
        name: p.name,
        mode: p.mode,
        summary: p.summary
      };
    });
  }

  function get(id) {
    for (var i = 0; i < REGISTRY.length; i++) {
      if (REGISTRY[i].id === id) {
        var raw = REGISTRY[i].builder();
        return Schema ? Schema.normalizeISA(raw) : raw;
      }
    }
    return null;
  }

  function getSampleAsm(id) {
    for (var i = 0; i < REGISTRY.length; i++) {
      if (REGISTRY[i].id === id) return REGISTRY[i].sampleAsm;
    }
    return '';
  }

  return {
    list: list,
    get: get,
    getSampleAsm: getSampleAsm
  };
});
