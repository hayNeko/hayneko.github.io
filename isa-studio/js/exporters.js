/**
 * ISA Studio - Multi-Format Standard Exporters
 * Generates SystemVerilog (.sv), SystemRDL 2.0 (.rdl), Ghidra SLEIGH (.slaspec),
 * Canonical JSON (.json), Hayneko JSON (.json), and Markdown Spec (.md).
 */
(function (root) {
  'use strict';

  var ISAStudio = (root.ISAStudio = root.ISAStudio || {});

  function getSchema() {
    if (ISAStudio.Schema) return ISAStudio.Schema;
    if (typeof require === 'function') {
      try {
        var mod = require('./schema.js');
        if (mod) {
          ISAStudio.Schema = mod;
          return mod;
        }
      } catch (_) {}
    }
    return null;
  }

  function getHaynekoIO() {
    if (ISAStudio.HaynekoIO) return ISAStudio.HaynekoIO;
    if (typeof require === 'function') {
      try {
        var mod = require('./hayneko-io.js');
        if (mod) {
          ISAStudio.HaynekoIO = mod;
          return mod;
        }
      } catch (_) {}
    }
    return null;
  }

  function normalize(rawIsa) {
    var Schema = getSchema();
    if (Schema && typeof Schema.normalizeISA === 'function') {
      return Schema.normalizeISA(rawIsa);
    }
    return rawIsa || {};
  }

  function parseNum(val, fallback) {
    var Schema = getSchema();
    if (Schema && typeof Schema.parseNumber === 'function') {
      return Schema.parseNumber(val, fallback);
    }
    if (val === null || val === undefined || val === '') return fallback;
    if (typeof val === 'number') return Number.isFinite(val) ? val : fallback;
    var s = String(val).trim();
    if (/^[+-]?0x[0-9a-f]+$/i.test(s)) return parseInt(s, 16);
    if (/^[+-]?0b[01]+$/i.test(s)) return parseInt(s.replace(/0b/i, ''), 2);
    var n = Number(s);
    return Number.isFinite(n) ? n : fallback;
  }

  function formatHex(num, digits) {
    var n = typeof num === 'bigint' ? num : BigInt(Math.max(0, Math.trunc(Number(num) || 0)));
    var str = n.toString(16).toUpperCase();
    var pad = digits || 2;
    while (str.length < pad) str = '0' + str;
    return '0x' + str;
  }

  function formatBytes(bytes) {
    var Schema = getSchema();
    if (Schema && typeof Schema.formatBytes === 'function') {
      return Schema.formatBytes(bytes);
    }
    var n = Number(bytes) || 0;
    if (n >= 1073741824) return (n / 1073741824).toFixed(n % 1073741824 === 0 ? 0 : 2) + ' GiB';
    if (n >= 1048576) return (n / 1048576).toFixed(n % 1048576 === 0 ? 0 : 2) + ' MiB';
    if (n >= 1024) return (n / 1024).toFixed(n % 1024 === 0 ? 0 : 2) + ' KiB';
    return n + ' B';
  }

  function toSlug(name, fallback) {
    var s = String(name || fallback || 'custom_isa')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');
    if (!s || /^[0-9]/.test(s)) s = 'isa_' + s;
    return s;
  }

  function toUpperIdent(name, fallback) {
    var s = String(name || fallback || 'ITEM')
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');
    if (!s || /^[0-9]/.test(s)) s = 'ID_' + s;
    return s;
  }

  function escapeStr(s) {
    return String(s || '').replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n/g, ' ');
  }

  function buildFieldMap(isa) {
    var map = Object.create(null);
    var fields = Array.isArray(isa.fields) ? isa.fields : [];
    for (var i = 0; i < fields.length; i++) {
      if (fields[i] && fields[i].code) {
        map[fields[i].code] = fields[i];
        map[String(fields[i].code).toUpperCase()] = fields[i];
      }
    }
    return map;
  }

  function getLayout(isa, inst, fieldMap) {
    var Schema = getSchema();
    if (Schema && typeof Schema.computeInstructionLayout === 'function') {
      try {
        var lay = Schema.computeInstructionLayout(isa, inst);
        if (lay && Array.isArray(lay.segments)) return lay;
      } catch (_) {}
    }
    var mode = (isa.meta && isa.meta.encodingMode) === 'variable' ? 'variable' : 'fixed';
    var slots = (Array.isArray(inst.customSlots) && inst.customSlots.length > 0) ? inst.customSlots : [];
    if (slots.length === 0) {
      var fmts = Array.isArray(isa.formats) ? isa.formats : [];
      for (var i = 0; i < fmts.length; i++) {
        if (fmts[i] && fmts[i].id === inst.formatId) {
          slots = fmts[i].slots || [];
          break;
        }
      }
    }
    var segs = [];
    var bitOff = 0;
    var fixedMask = 0n;
    var fixedVal = 0n;
    var fixedBits = (inst && inst.fixedBits) || {};
    for (var s = 0; s < slots.length; s++) {
      var sl = slots[s];
      var f = fieldMap[sl.fieldCode] || fieldMap[String(sl.fieldCode || '').toUpperCase()] || null;
      var kind = sl.kind || (f ? f.kind : 'const');
      var bits = mode === 'fixed' ? (parseNum(sl.msb, 0) - parseNum(sl.lsb, 0) + 1) : (parseNum(sl.bits, 0) || (f ? parseNum(f.bits, 0) : 0));
      var lsb = mode === 'fixed' ? parseNum(sl.lsb, 0) : bitOff;
      var msb = mode === 'fixed' ? parseNum(sl.msb, 0) : bitOff + bits - 1;
      segs.push({
        index: s,
        fieldCode: sl.fieldCode || '',
        label: sl.label || sl.fieldCode || ('slot' + s),
        kind: kind,
        bits: bits,
        msb: msb,
        lsb: lsb,
        bitOffset: bitOff,
        byteOffset: Math.floor(bitOff / 8),
        fixedValue: sl.fixedValue !== undefined ? sl.fixedValue : null,
        bankId: sl.bankId || (f ? f.bankId : null)
      });
      if (mode === 'fixed' && bits > 0 && lsb >= 0) {
        var val = null;
        if (Object.prototype.hasOwnProperty.call(fixedBits, String(s))) val = BigInt(parseNum(fixedBits[String(s)], 0));
        else if (sl.fieldCode && Object.prototype.hasOwnProperty.call(fixedBits, sl.fieldCode)) val = BigInt(parseNum(fixedBits[sl.fieldCode], 0));
        else if (kind === 'opcode' && inst.opcode !== null && inst.opcode !== undefined) val = BigInt(parseNum(inst.opcode, 0));
        else if (kind === 'sub_opcode' && inst.subOpcode !== null && inst.subOpcode !== undefined) val = BigInt(parseNum(inst.subOpcode, 0));
        else if (sl.fixedValue !== null && sl.fixedValue !== undefined && sl.fixedValue !== '') val = BigInt(parseNum(sl.fixedValue, 0));
        if (val !== null) {
          var m = (1n << BigInt(bits)) - 1n;
          fixedMask |= (m << BigInt(lsb));
          fixedVal |= ((val & m) << BigInt(lsb));
        }
      }
      bitOff += Math.max(0, bits);
    }
    return {
      mode: mode,
      totalBits: bitOff,
      totalBytes: Math.ceil(bitOff / 8),
      aligned: bitOff % 8 === 0,
      segments: segs,
      fixedMaskBigInt: fixedMask,
      fixedValueBigInt: fixedVal
    };
  }

  function isMemoryInstruction(inst) {
    var cat = String(inst.category || '').toLowerCase();
    var mnem = String(inst.mnemonic || '').toUpperCase();
    var rtl = String(inst.rtl || '').toUpperCase();
    return cat.indexOf('mem') !== -1 || cat.indexOf('load') !== -1 || cat.indexOf('store') !== -1 ||
      /^(LD|ST|LW|SW|LH|SH|LB|SB|LOAD|STORE|PUSH|POP)/.test(mnem) || rtl.indexOf('MEM[') !== -1;
  }

  function isBranchInstruction(inst) {
    var cat = String(inst.category || '').toLowerCase();
    var mnem = String(inst.mnemonic || '').toUpperCase();
    var rtl = String(inst.rtl || '').toUpperCase();
    return cat.indexOf('branch') !== -1 || cat.indexOf('jump') !== -1 || cat.indexOf('control') !== -1 ||
      /^(B[A-Z]{2}|J|JMP|JAL|JALR|CALL|RET|BR)/.test(mnem) || rtl.indexOf('PC =') !== -1 || rtl.indexOf('PC=') !== -1;
  }

  // ---------------------------------------------------------------------------
  // 1. SystemVerilog (.sv)
  // ---------------------------------------------------------------------------
  function toSystemVerilog(rawIsa) {
    var isa = normalize(rawIsa);
    var meta = isa.meta || {};
    var hw = isa.hardware || {};
    var mode = meta.encodingMode === 'variable' ? 'variable' : 'fixed';
    var slug = toSlug(meta.name, 'custom_isa');
    var dataW = parseNum(hw.dataWidth, 32);
    var addrW = parseNum(hw.addressWidth, 32);
    var instW = parseNum(hw.instructionWidth, 32);
    var alignB = parseNum(hw.instructionAlignBytes, 1);
    var maxB = parseNum(hw.maxInstructionBytes, 16);
    var opcBits = parseNum(hw.opcodeBits, 8);
    var instructions = Array.isArray(isa.instructions) ? isa.instructions : [];
    var banks = Array.isArray(isa.registerBanks) ? isa.registerBanks : [];
    var flags = Array.isArray(isa.flags) ? isa.flags : [];
    var ports = Array.isArray(isa.ioPorts) ? isa.ioPorts : [];
    var memMap = Array.isArray(isa.memoryMap) ? isa.memoryMap : [];
    var prefixes = Array.isArray(isa.prefixes) ? isa.prefixes : [];
    var fieldMap = buildFieldMap(isa);

    var lines = [];
    lines.push('// ============================================================================');
    lines.push('// Auto-generated by ISA Studio');
    lines.push('// Architecture : ' + (meta.name || 'Custom ISA') + ' v' + (meta.version || '1.0'));
    lines.push('// Encoding Mode: ' + mode.toUpperCase() + ' | Endianness: ' + (meta.endianness || 'little'));
    lines.push('// ============================================================================');
    lines.push('');
    lines.push('package ' + slug + '_isa_pkg;');
    lines.push('');
    lines.push('  // --- Core Hardware Bus & Instruction Parameters ---');
    lines.push('  localparam int DATA_WIDTH      = ' + dataW + ';');
    lines.push('  localparam int ADDR_WIDTH      = ' + addrW + ';');
    lines.push('  localparam int INST_WIDTH      = ' + instW + ';');
    lines.push('  localparam int ALIGN_BYTES     = ' + alignB + ';');
    lines.push('  localparam int MAX_INST_BYTES  = ' + maxB + ';');
    lines.push('  localparam int OPCODE_BITS     = ' + opcBits + ';');
    lines.push('');

    // Register bank counts
    if (banks.length > 0) {
      lines.push('  // --- Register Banks ---');
      for (var bi = 0; bi < banks.length; bi++) {
        var b = banks[bi];
        var bName = toUpperIdent(b.kind || b.name, 'BANK' + bi);
        var bCnt = Array.isArray(b.registers) ? b.registers.length : 0;
        var bW = parseNum(b.bitWidth, dataW);
        lines.push('  localparam int ' + bName + '_COUNT = ' + bCnt + ';');
        lines.push('  localparam int ' + bName + '_WIDTH = ' + bW + ';');
      }
      lines.push('');
    }

    // Flag bit positions
    if (flags.length > 0) {
      lines.push('  // --- Status / Condition Flags ---');
      for (var fi = 0; fi < flags.length; fi++) {
        var fl = flags[fi];
        var fId = toUpperIdent(fl.name, 'FLAG' + fi);
        var fBit = parseNum(fl.bit, 0);
        lines.push('  localparam int FLAG_' + fId + '_BIT = ' + fBit + ';');
      }
      lines.push('');
    }

    // I/O Ports
    if (ports.length > 0) {
      lines.push('  // --- I/O Port Addresses ---');
      for (var pi = 0; pi < ports.length; pi++) {
        var pt = ports[pi];
        var pId = toUpperIdent(pt.name, 'PORT' + pi);
        var pAddr = parseNum(pt.address, 0);
        lines.push('  localparam logic [' + (addrW - 1) + ':0] PORT_' + pId + '_ADDR = ' + addrW + "'h" + pAddr.toString(16).toUpperCase() + ';');
      }
      lines.push('');
    }

    // Memory Map
    if (memMap.length > 0) {
      lines.push('  // --- Memory Map Regions ---');
      for (var mi = 0; mi < memMap.length; mi++) {
        var mm = memMap[mi];
        var mId = toUpperIdent(mm.name, 'MEM' + mi);
        var mStart = BigInt(Math.max(0, Math.trunc(parseNum(mm.start, 0))));
        var mSize = BigInt(Math.max(0, Math.trunc(parseNum(mm.size, 0))));
        lines.push('  localparam logic [' + (addrW - 1) + ':0] MEM_' + mId + '_BASE = ' + addrW + "'h" + mStart.toString(16).toUpperCase() + ';');
        lines.push('  localparam logic [' + (addrW - 1) + ':0] MEM_' + mId + '_SIZE = ' + addrW + "'h" + mSize.toString(16).toUpperCase() + ';');
      }
      lines.push('');
    }

    // Prefixes
    if (prefixes.length > 0) {
      lines.push('  // --- Instruction Prefix Bytes ---');
      for (var px = 0; px < prefixes.length; px++) {
        var pfx = prefixes[px];
        var pxName = toUpperIdent(pfx.name, 'PFX' + px);
        var pxByte = parseNum(pfx.byteValue, 0) & 0xFF;
        lines.push('  localparam logic [7:0] PFX_' + pxName + " = 8'h" + pxByte.toString(16).toUpperCase().padStart(2, '0') + ';');
      }
      lines.push('');
    }

    // Opcode constants + op_id_e enum
    var enumBits = Math.max(1, Math.ceil(Math.log2(instructions.length + 2)));
    lines.push('  // --- Decoded Operation IDs ---');
    lines.push('  typedef enum logic [' + (enumBits - 1) + ':0] {');
    lines.push('    OP_ILLEGAL = ' + enumBits + "'d0" + (instructions.length > 0 ? ',' : ''));
    var usedEnumNames = Object.create(null);
    var instEnumNames = [];
    for (var ii = 0; ii < instructions.length; ii++) {
      var baseOp = 'OP_' + toUpperIdent(instructions[ii].mnemonic, 'INST_' + ii);
      var opName = baseOp;
      if (usedEnumNames[opName]) {
        opName = baseOp + '_' + ii;
      }
      usedEnumNames[opName] = true;
      instEnumNames.push(opName);
      var comma = ii < instructions.length - 1 ? ',' : '';
      lines.push('    ' + opName + ' = ' + enumBits + "'d" + (ii + 1) + comma);
    }
    lines.push('  } op_id_e;');
    lines.push('');

    lines.push('  // --- Primary Opcode Constants ---');
    for (var oi = 0; oi < instructions.length; oi++) {
      var oInst = instructions[oi];
      var oVal = parseNum(oInst.opcode, null);
      if (oVal !== null) {
        lines.push('  localparam logic [' + (opcBits - 1) + ':0] OPC_' + instEnumNames[oi].slice(3) + ' = ' + opcBits + "'h" + oVal.toString(16).toUpperCase() + ';');
      }
      if (oInst.subOpcode !== null && oInst.subOpcode !== undefined && oInst.subOpcode !== '') {
        var sVal = parseNum(oInst.subOpcode, 0);
        lines.push('  localparam logic [3:0] SOP_' + instEnumNames[oi].slice(3) + " = 4'h" + (sVal & 0xF).toString(16).toUpperCase() + ';');
      }
    }
    lines.push('');
    lines.push('endpackage : ' + slug + '_isa_pkg');
    lines.push('');

    // Decoder Module
    lines.push('module ' + slug + '_decoder');
    lines.push('  import ' + slug + '_isa_pkg::*;');
    lines.push('(');
    if (mode === 'fixed') {
      lines.push('  input  logic [INST_WIDTH-1:0] instr_i,');
    } else {
      lines.push('  input  logic [7:0]            bytes_i [0:MAX_INST_BYTES-1],');
      lines.push('  output logic [4:0]            inst_len_o,');
      lines.push('  output logic                  has_rex_o,');
    }
    lines.push('  output logic                  op_valid_o,');
    lines.push('  output op_id_e                op_id_o,');
    lines.push('  output logic [5:0]            rd_o,');
    lines.push('  output logic [5:0]            rs1_o,');
    lines.push('  output logic [5:0]            rs2_o,');
    lines.push('  output logic [DATA_WIDTH-1:0] imm_o,');
    lines.push('  output logic                  uses_mem_o,');
    lines.push('  output logic                  writes_flags_o,');
    lines.push('  output logic                  is_branch_o');
    lines.push(');');
    lines.push('');

    if (mode === 'fixed') {
      lines.push('  always_comb begin');
      lines.push('    op_valid_o     = 1\'b0;');
      lines.push('    op_id_o        = OP_ILLEGAL;');
      lines.push('    rd_o           = 6\'d0;');
      lines.push('    rs1_o          = 6\'d0;');
      lines.push('    rs2_o          = 6\'d0;');
      lines.push('    imm_o          = \'0;');
      lines.push('    uses_mem_o     = 1\'b0;');
      lines.push('    writes_flags_o = 1\'b0;');
      lines.push('    is_branch_o    = 1\'b0;');
      lines.push('');
      lines.push('    casez (instr_i)');

      for (var di = 0; di < instructions.length; di++) {
        var dInst = instructions[di];
        var dLay = getLayout(isa, dInst, fieldMap);
        // Build casez pattern string of length instW
        var pattern = '';
        for (var bit = instW - 1; bit >= 0; bit--) {
          var isFixed = (dLay.fixedMaskBigInt >> BigInt(bit)) & 1n;
          if (isFixed) {
            var bv = (dLay.fixedValueBigInt >> BigInt(bit)) & 1n;
            pattern += bv ? '1' : '0';
          } else {
            pattern += '?';
          }
          if (bit > 0 && bit % 4 === 0) pattern += '_';
        }
        lines.push('      // ' + dInst.mnemonic + (dInst.rtl ? ' | RTL: ' + dInst.rtl : ''));
        lines.push("      " + instW + "'b" + pattern + ': begin');
        lines.push('        op_valid_o     = 1\'b1;');
        lines.push('        op_id_o        = ' + instEnumNames[di] + ';');

        // Extract reg/imm slices from layout
        var regSlots = [];
        var immSlots = [];
        for (var sg = 0; sg < dLay.segments.length; sg++) {
          var seg = dLay.segments[sg];
          if (seg.kind === 'reg') regSlots.push(seg);
          else if (seg.kind === 'imm_u' || seg.kind === 'imm_s' || seg.kind === 'addr' || seg.kind === 'offset_s') {
            immSlots.push(seg);
          }
        }
        for (var rs = 0; rs < regSlots.length; rs++) {
          var rSeg = regSlots[rs];
          var rLbl = String(rSeg.label || rSeg.fieldCode || '').toLowerCase();
          var targetOut = rs === 0 ? 'rd_o' : (rs === 1 ? 'rs1_o' : 'rs2_o');
          if (rLbl === 'rd' || rLbl === 'drg') targetOut = 'rd_o';
          else if (rLbl === 'rs1' || rLbl === 'sr1') targetOut = 'rs1_o';
          else if (rLbl === 'rs2' || rLbl === 'sr2') targetOut = 'rs2_o';
          lines.push('        ' + targetOut + ' = 6\'(instr_i[' + rSeg.msb + ':' + rSeg.lsb + ']);');
        }
        if (immSlots.length > 0) {
          var immParts = immSlots
            .slice()
            .sort(function (a, b) { return b.msb - a.msb; })
            .map(function (im) { return 'instr_i[' + im.msb + ':' + im.lsb + ']'; });
          lines.push('        imm_o = DATA_WIDTH\'({' + immParts.join(', ') + '});');
        }
        lines.push('        uses_mem_o     = 1\'b' + (isMemoryInstruction(dInst) ? '1' : '0') + ';');
        lines.push('        writes_flags_o = 1\'b' + ((Array.isArray(dInst.modifyFlags) && dInst.modifyFlags.length > 0) ? '1' : '0') + ';');
        lines.push('        is_branch_o    = 1\'b' + (isBranchInstruction(dInst) ? '1' : '0') + ';');
        lines.push('      end');
      }

      lines.push('      default: begin');
      lines.push('        op_valid_o = 1\'b0;');
      lines.push('        op_id_o    = OP_ILLEGAL;');
      lines.push('      end');
      lines.push('    endcase');
      lines.push('  end');
    } else {
      // Variable-length combinational decoder
      var rexPfx = null;
      for (var rp = 0; rp < prefixes.length; rp++) {
        if (prefixes[rp] && String(prefixes[rp].kind || '').toLowerCase() === 'rex') {
          rexPfx = prefixes[rp];
          break;
        }
      }
      var rexBaseHex = rexPfx ? ((parseNum(rexPfx.byteValue, 0xE0) & 0xF0) >> 4).toString(16).toUpperCase() : 'E';

      lines.push('  logic [7:0] opc_byte;');
      lines.push('  logic [7:0] op1_byte;');
      lines.push('  logic [7:0] op2_byte;');
      lines.push('  logic [3:0] rex_bits;');
      lines.push('  logic [1:0] pfx_len;');
      lines.push('');
      lines.push('  always_comb begin');
      lines.push("    has_rex_o = (bytes_i[0][7:4] == 4'h" + rexBaseHex + ');');
      lines.push('    rex_bits  = has_rex_o ? bytes_i[0][3:0] : 4\'h0;');
      lines.push('    pfx_len   = has_rex_o ? 2\'d1 : 2\'d0;');
      lines.push('    opc_byte  = has_rex_o ? bytes_i[1] : bytes_i[0];');
      lines.push('    op1_byte  = has_rex_o ? bytes_i[2] : bytes_i[1];');
      lines.push('    op2_byte  = has_rex_o ? bytes_i[3] : bytes_i[2];');
      lines.push('');
      lines.push('    op_valid_o     = 1\'b0;');
      lines.push('    op_id_o        = OP_ILLEGAL;');
      lines.push('    inst_len_o     = 5\'d1;');
      lines.push('    rd_o           = 6\'d0;');
      lines.push('    rs1_o          = 6\'d0;');
      lines.push('    rs2_o          = 6\'d0;');
      lines.push('    imm_o          = \'0;');
      lines.push('    uses_mem_o     = 1\'b0;');
      lines.push('    writes_flags_o = 1\'b0;');
      lines.push('    is_branch_o    = 1\'b0;');
      lines.push('');
      lines.push('    case (opc_byte)');

      // Group variable instructions by primary opcode
      var byOp = Object.create(null);
      var opOrder = [];
      for (var vi = 0; vi < instructions.length; vi++) {
        var vInst = instructions[vi];
        var vOp = parseNum(vInst.opcode, null);
        if (vOp === null) continue;
        if (!byOp[vOp]) {
          byOp[vOp] = [];
          opOrder.push(vOp);
        }
        byOp[vOp].push({ inst: vInst, enumName: instEnumNames[vi], layout: getLayout(isa, vInst, fieldMap) });
      }
      opOrder.sort(function (a, b) { return a - b; });

      for (var oi2 = 0; oi2 < opOrder.length; oi2++) {
        var opVal = opOrder[oi2];
        var grp = byOp[opVal];
        var opHex = opVal.toString(16).toUpperCase().padStart(2, '0');
        var usesSop = grp.some(function (g) {
          return g.inst.subOpcode !== null && g.inst.subOpcode !== undefined && g.inst.subOpcode !== '';
        });

        lines.push("      8'h" + opHex + ': begin');
        if (usesSop) {
          lines.push('        case (op1_byte[3:0]) // Sub-opcode (SOP)');
          for (var gi = 0; gi < grp.length; gi++) {
            var gItem = grp[gi];
            var sopVal = parseNum(gItem.inst.subOpcode, 0) & 0xF;
            lines.push('          // ' + gItem.inst.mnemonic + (gItem.inst.rtl ? ' | RTL: ' + gItem.inst.rtl : ''));
            lines.push("          4'h" + sopVal.toString(16).toUpperCase() + ': begin');
            lines.push('            op_valid_o     = 1\'b1;');
            lines.push('            op_id_o        = ' + gItem.enumName + ';');
            lines.push('            inst_len_o     = 5\'d' + gItem.layout.totalBytes + ' + 5\'(pfx_len);');
            lines.push('            rd_o           = {1\'b0, rex_bits[3], op1_byte[7:4]};');
            lines.push('            uses_mem_o     = 1\'b' + (isMemoryInstruction(gItem.inst) ? '1' : '0') + ';');
            lines.push('            writes_flags_o = 1\'b' + ((Array.isArray(gItem.inst.modifyFlags) && gItem.inst.modifyFlags.length > 0) ? '1' : '0') + ';');
            lines.push('            is_branch_o    = 1\'b' + (isBranchInstruction(gItem.inst) ? '1' : '0') + ';');
            lines.push('          end');
          }
          lines.push('          default: op_valid_o = 1\'b0;');
          lines.push('        endcase');
        } else {
          var single = grp[0];
          lines.push('        // ' + single.inst.mnemonic + (single.inst.rtl ? ' | RTL: ' + single.inst.rtl : ''));
          lines.push('        op_valid_o     = 1\'b1;');
          lines.push('        op_id_o        = ' + single.enumName + ';');
          lines.push('        inst_len_o     = 5\'d' + single.layout.totalBytes + ' + 5\'(pfx_len);');
          if (single.layout.totalBytes >= 2) {
            lines.push('        rd_o           = {1\'b0, rex_bits[3], op1_byte[7:4]};');
            lines.push('        rs1_o          = {1\'b0, rex_bits[2], op1_byte[3:0]};');
          }
          if (single.layout.totalBytes >= 3) {
            lines.push('        rs2_o          = {1\'b0, rex_bits[1], op2_byte[7:4]};');
          }
          lines.push('        uses_mem_o     = 1\'b' + (isMemoryInstruction(single.inst) ? '1' : '0') + ';');
          lines.push('        writes_flags_o = 1\'b' + ((Array.isArray(single.inst.modifyFlags) && single.inst.modifyFlags.length > 0) ? '1' : '0') + ';');
          lines.push('        is_branch_o    = 1\'b' + (isBranchInstruction(single.inst) ? '1' : '0') + ';');
        }
        lines.push('      end');
      }

      lines.push('      default: begin');
      lines.push('        op_valid_o = 1\'b0;');
      lines.push('        op_id_o    = OP_ILLEGAL;');
      lines.push('      end');
      lines.push('    endcase');
      lines.push('  end');
    }

    lines.push('');
    lines.push('endmodule : ' + slug + '_decoder');
    return lines.join('\n');
  }

  // ---------------------------------------------------------------------------
  // 2. Accellera SystemRDL 2.0 (.rdl)
  // ---------------------------------------------------------------------------
  function toSystemRDL(rawIsa) {
    var isa = normalize(rawIsa);
    var meta = isa.meta || {};
    var hw = isa.hardware || {};
    var slug = toSlug(meta.name, 'custom_isa');
    var dataW = parseNum(hw.dataWidth, 32);
    var regBytes = Math.max(1, Math.ceil(dataW / 8));
    var flags = Array.isArray(isa.flags) ? isa.flags : [];
    var banks = Array.isArray(isa.registerBanks) ? isa.registerBanks : [];
    var ports = Array.isArray(isa.ioPorts) ? isa.ioPorts : [];
    var memMap = Array.isArray(isa.memoryMap) ? isa.memoryMap : [];

    var lines = [];
    lines.push('// ============================================================================');
    lines.push('// Accellera SystemRDL 2.0 Hardware Register & Address Map Specification');
    lines.push('// Generated by ISA Studio for ' + (meta.name || 'Custom ISA') + ' v' + (meta.version || '1.0'));
    lines.push('// ============================================================================');
    lines.push('');
    lines.push('addrmap ' + slug + '_hw {');
    lines.push('  name = "' + escapeStr(meta.name || 'Custom ISA') + ' Hardware Map";');
    lines.push('  desc = "' + escapeStr(meta.description || 'Auto-generated hardware CSR, I/O port, and memory map') + '";');
    lines.push('  default regwidth = ' + dataW + ';');
    lines.push('  default sw = rw;');
    lines.push('  default hw = r;');
    lines.push('');

    var csrOffset = 0;

    // Group flags by register (FLAGS / STATUS)
    var flagGroups = Object.create(null);
    var flagGroupOrder = [];
    for (var fi = 0; fi < flags.length; fi++) {
      var fl = flags[fi];
      if (!fl) continue;
      var regName = String(fl.register || 'FLAGS').toUpperCase();
      if (!flagGroups[regName]) {
        flagGroups[regName] = [];
        flagGroupOrder.push(regName);
      }
      flagGroups[regName].push(fl);
    }

    if (flagGroupOrder.length > 0) {
      lines.push('  // --- Architecture Flag / Status Registers ---');
      for (var fg = 0; fg < flagGroupOrder.length; fg++) {
        var rName = flagGroupOrder[fg];
        var rSlug = toSlug(rName, 'flags');
        lines.push('  reg ' + rSlug + '_reg {');
        lines.push('    name = "' + escapeStr(rName) + '";');
        lines.push('    desc = "Processor ' + escapeStr(rName) + ' bitfield register";');
        var list = flagGroups[rName].slice().sort(function (a, b) { return parseNum(a.bit, 0) - parseNum(b.bit, 0); });
        for (var i = 0; i < list.length; i++) {
          var item = list[i];
          var fSlug = toSlug(item.name, 'flag_' + i);
          var bit = parseNum(item.bit, 0);
          var rst = parseNum(item.resetValue, 0) ? 1 : 0;
          var acc = String(item.access || 'RW').toUpperCase();
          var swAttr = acc === 'RO' ? 'r' : 'rw';
          var w1cAttr = acc === 'W1C' ? ' onwrite = woclr;' : '';
          lines.push('    field {');
          lines.push('      sw = ' + swAttr + '; hw = rw;' + w1cAttr);
          lines.push('      desc = "' + escapeStr(item.description || item.name) + '";');
          lines.push('    } ' + fSlug + '[' + bit + ':' + bit + '] = ' + rst + ';');
        }
        lines.push('  } ' + rSlug + ' @ ' + formatHex(csrOffset, 4) + ';');
        lines.push('');
        csrOffset += regBytes;
      }
    }

    // Control / Kernel / Special register banks
    var ctrlRegs = [];
    for (var bi = 0; bi < banks.length; bi++) {
      var bank = banks[bi];
      if (!bank) continue;
      var k = String(bank.kind || '').toUpperCase();
      if (k === 'CR' || k === 'KR' || k === 'SPECIAL') {
        ctrlRegs.push(bank);
      }
    }
    if (ctrlRegs.length > 0) {
      lines.push('  // --- Control & System Registers ---');
      for (var ci = 0; ci < ctrlRegs.length; ci++) {
        var cBank = ctrlRegs[ci];
        var bW = parseNum(cBank.bitWidth, dataW);
        var bBytes = Math.max(1, Math.ceil(bW / 8));
        var regs = Array.isArray(cBank.registers) ? cBank.registers : [];
        for (var ri = 0; ri < regs.length; ri++) {
          var r = regs[ri];
          var regSlug = toSlug((cBank.kind || 'cr') + '_' + (r.name || ri), 'cr_' + ri);
          lines.push('  reg ' + regSlug + '_reg {');
          lines.push('    regwidth = ' + bW + ';');
          lines.push('    name = "' + escapeStr(r.name || regSlug) + '";');
          lines.push('    desc = "' + escapeStr(r.description || r.role || 'Control register') + '";');
          lines.push('    field { sw = rw; hw = rw; } value[' + (bW - 1) + ':0] = 0;');
          lines.push('  } ' + regSlug + ' @ ' + formatHex(csrOffset, 4) + ';');
          csrOffset += bBytes;
        }
      }
      lines.push('');
    }

    // I/O Ports
    if (ports.length > 0) {
      lines.push('  // --- Peripheral I/O Ports ---');
      lines.push('  regfile io_ports_rf {');
      lines.push('    name = "I/O Port Space";');
      for (var pi = 0; pi < ports.length; pi++) {
        var pt = ports[pi];
        var pSlug = toSlug('port_' + (pt.name || pi), 'port_' + pi);
        var pW = Math.max(8, parseNum(pt.width, 8));
        var pAddr = parseNum(pt.address, pi);
        var dir = String(pt.direction || 'RW').toUpperCase();
        var swMode = dir === 'IN' ? 'r' : (dir === 'OUT' ? 'w' : 'rw');
        var hwMode = dir === 'IN' ? 'w' : (dir === 'OUT' ? 'r' : 'rw');
        lines.push('    reg ' + pSlug + '_reg {');
        lines.push('      regwidth = ' + pW + ';');
        lines.push('      name = "' + escapeStr(pt.name || pSlug) + '";');
        lines.push('      desc = "' + escapeStr((pt.protocol ? '[' + pt.protocol + '] ' : '') + (pt.description || 'I/O Port')) + '";');
        lines.push('      field { sw = ' + swMode + '; hw = ' + hwMode + '; } data[' + (pW - 1) + ':0] = 0;');
        lines.push('    } ' + pSlug + ' @ ' + formatHex(pAddr, 4) + ';');
      }
      lines.push('  } io_ports @ 0x00010000;');
      lines.push('');
    }

    // External Memory Map Regions
    if (memMap.length > 0) {
      lines.push('  // --- Addressable Memory Map Regions ---');
      for (var mi = 0; mi < memMap.length; mi++) {
        var mm = memMap[mi];
        var mSlug = toSlug(mm.name, 'region_' + mi);
        var mStart = BigInt(Math.max(0, Math.trunc(parseNum(mm.start, 0))));
        var mSize = BigInt(Math.max(1, Math.trunc(parseNum(mm.size, regBytes))));
        var entries = mSize / BigInt(regBytes);
        if (entries < 1n) entries = 1n;
        var acc = String(mm.access || 'RW').toUpperCase();
        var mSw = acc.indexOf('W') !== -1 ? 'rw' : 'r';
        lines.push('  external mem ' + mSlug + '_mem {');
        lines.push('    name = "' + escapeStr(mm.name || mSlug) + ' (' + (mm.type || 'RAM') + ')";');
        lines.push('    desc = "' + escapeStr(mm.description || (mm.type + ' memory region')) + '";');
        lines.push('    memwidth = ' + dataW + ';');
        lines.push('    mementries = ' + entries.toString() + ';');
        lines.push('    sw = ' + mSw + ';');
        lines.push('  } ' + mSlug + ' @ ' + formatHex(mStart, 8) + ';');
      }
    }

    lines.push('};');
    return lines.join('\n');
  }

  // ---------------------------------------------------------------------------
  // 3. Ghidra SLEIGH (.slaspec)
  // ---------------------------------------------------------------------------
  function toSleigh(rawIsa) {
    var isa = normalize(rawIsa);
    var meta = isa.meta || {};
    var hw = isa.hardware || {};
    var mode = meta.encodingMode === 'variable' ? 'variable' : 'fixed';
    var endian = meta.endianness === 'big' ? 'big' : 'little';
    var addrW = parseNum(hw.addressWidth, 32);
    var dataW = parseNum(hw.dataWidth, 32);
    var instW = parseNum(hw.instructionWidth, 32);
    var alignB = Math.max(1, parseNum(hw.instructionAlignBytes, mode === 'fixed' ? Math.ceil(instW / 8) : 1));
    var addrBytes = Math.max(1, Math.ceil(addrW / 8));
    var dataBytes = Math.max(1, Math.ceil(dataW / 8));
    var banks = Array.isArray(isa.registerBanks) ? isa.registerBanks : [];
    var instructions = Array.isArray(isa.instructions) ? isa.instructions : [];
    var fieldMap = buildFieldMap(isa);

    var lines = [];
    lines.push('# ============================================================================');
    lines.push('# Ghidra SLEIGH Processor Specification (.slaspec)');
    lines.push('# Architecture : ' + (meta.name || 'Custom ISA') + ' v' + (meta.version || '1.0'));
    lines.push('# Encoding Mode: ' + mode.toUpperCase());
    lines.push('# ============================================================================');
    lines.push('');
    lines.push('define endian = ' + endian + ';');
    lines.push('define alignment = ' + alignB + ';');
    lines.push('');
    lines.push('define space ram      type=ram_space      size=' + addrBytes + ' default;');
    lines.push('define space register type=register_space size=4;');
    lines.push('');

    // Register declarations
    var regOffset = 0;
    var declaredRegs = Object.create(null);
    var bankRegNames = Object.create(null);

    lines.push('# --- Register Space Definitions ---');
    for (var bi = 0; bi < banks.length; bi++) {
      var bank = banks[bi];
      if (!bank || !Array.isArray(bank.registers) || bank.registers.length === 0) continue;
      var regSz = Math.max(1, Math.ceil(parseNum(bank.bitWidth, dataW) / 8));
      var names = [];
      for (var ri = 0; ri < bank.registers.length; ri++) {
        var r = bank.registers[ri];
        var rn = String(r.name || ('r' + ri)).replace(/[^A-Za-z0-9_]/g, '_');
        if (declaredRegs[rn.toLowerCase()]) rn = rn + '_' + bi;
        declaredRegs[rn.toLowerCase()] = true;
        names.push(rn);
      }
      bankRegNames[bank.id || bank.kind || ('bank_' + bi)] = names;
      lines.push('# Bank: ' + (bank.name || bank.kind));
      lines.push('define register offset=' + formatHex(regOffset, 4) + ' size=' + regSz + ' [');
      lines.push('  ' + names.join(' '));
      lines.push('];');
      regOffset += names.length * regSz;
    }

    // Ensure PC and FLAGS registers exist
    var sysRegs = [];
    if (!declaredRegs['pc']) sysRegs.push('PC');
    if (!declaredRegs['flags']) sysRegs.push('FLAGS');
    if (sysRegs.length > 0) {
      lines.push('define register offset=' + formatHex(regOffset, 4) + ' size=' + dataBytes + ' [ ' + sysRegs.join(' ') + ' ];');
    }
    lines.push('');

    if (mode === 'fixed') {
      // Collect unique fixed-mode bitfields across all instructions
      var tokenFields = Object.create(null);
      var tokenFieldList = [];
      var regAttachByBank = Object.create(null);

      for (var ii = 0; ii < instructions.length; ii++) {
        var lay = getLayout(isa, instructions[ii], fieldMap);
        for (var s = 0; s < lay.segments.length; s++) {
          var seg = lay.segments[s];
          var tokName = toSlug((seg.fieldCode || seg.label || 'f') + '_' + seg.lsb + '_' + seg.msb, 'f');
          if (!tokenFields[tokName]) {
            tokenFields[tokName] = {
              name: tokName,
              lsb: seg.lsb,
              msb: seg.msb,
              signed: seg.kind === 'imm_s' || seg.kind === 'offset_s',
              kind: seg.kind,
              bankId: seg.bankId
            };
            tokenFieldList.push(tokenFields[tokName]);
            if (seg.kind === 'reg') {
              var bKey = seg.bankId || (banks[0] ? (banks[0].id || banks[0].kind) : 'GPR');
              if (!regAttachByBank[bKey]) regAttachByBank[bKey] = [];
              regAttachByBank[bKey].push(tokName);
            }
          }
        }
      }

      lines.push('# --- Fixed Instruction Word Token ---');
      lines.push('define token instr (' + instW + ')');
      for (var tf = 0; tf < tokenFieldList.length; tf++) {
        var fObj = tokenFieldList[tf];
        lines.push('  ' + fObj.name + ' = (' + fObj.lsb + ',' + fObj.msb + ')' + (fObj.signed ? ' signed' : ''));
      }
      lines.push(';');
      lines.push('');

      var attachKeys = Object.keys(regAttachByBank);
      for (var ak = 0; ak < attachKeys.length; ak++) {
        var bk = attachKeys[ak];
        var rNames = bankRegNames[bk] || bankRegNames[banks[0] && banks[0].id] || null;
        if (rNames && rNames.length > 0) {
          lines.push('attach variables [ ' + regAttachByBank[bk].join(' ') + ' ] [ ' + rNames.join(' ') + ' ];');
        }
      }
      lines.push('');

      lines.push('# --- Instruction Constructors ---');
      for (var ci = 0; ci < instructions.length; ci++) {
        var inst = instructions[ci];
        var iLay = getLayout(isa, inst, fieldMap);
        var constraints = [];
        var operands = [];
        var fb = (inst && inst.fixedBits) || {};

        for (var k = 0; k < iLay.segments.length; k++) {
          var sg = iLay.segments[k];
          var tn = toSlug((sg.fieldCode || sg.label || 'f') + '_' + sg.lsb + '_' + sg.msb, 'f');
          var fixedVal = null;
          if (Object.prototype.hasOwnProperty.call(fb, String(sg.index))) fixedVal = parseNum(fb[String(sg.index)], null);
          else if (sg.fieldCode && Object.prototype.hasOwnProperty.call(fb, sg.fieldCode)) fixedVal = parseNum(fb[sg.fieldCode], null);
          else if (sg.kind === 'opcode' && inst.opcode !== null && inst.opcode !== undefined) fixedVal = parseNum(inst.opcode, null);
          else if (sg.kind === 'sub_opcode' && inst.subOpcode !== null && inst.subOpcode !== undefined) fixedVal = parseNum(inst.subOpcode, null);
          else if (sg.fixedValue !== null && sg.fixedValue !== undefined && sg.fixedValue !== '') fixedVal = parseNum(sg.fixedValue, null);

          if (fixedVal !== null) {
            constraints.push(tn + '=' + formatHex(fixedVal, 1));
          } else if (sg.kind !== 'pad' && sg.kind !== 'const') {
            operands.push(tn);
          }
        }

        var opDisplay = operands.length > 0 ? ' ' + operands.join(', ') : '';
        var patStr = constraints.length > 0 ? constraints.join(' & ') : 'instr';
        var rtlComment = inst.rtl ? ' # RTL: ' + inst.rtl : '';
        lines.push(':' + inst.mnemonic + opDisplay + ' is ' + patStr + ' {' + rtlComment);
        lines.push('  # ' + (inst.description || inst.mnemonic));
        lines.push('}');
      }
    } else {
      // Variable mode SLEIGH tokens and constructors
      lines.push('# --- Variable-Length Stream Tokens ---');
      lines.push('define token opbyte (8)');
      lines.push('  opc    = (0,7)');
      lines.push(';');
      lines.push('define token nibbyte (8)');
      lines.push('  hi_nib = (4,7)');
      lines.push('  lo_nib = (0,3)');
      lines.push(';');
      lines.push('define token imm8_tok (8)');
      lines.push('  imm8   = (0,7)');
      lines.push('  simm8  = (0,7) signed');
      lines.push(';');
      lines.push('define token imm16_tok (16)');
      lines.push('  imm16  = (0,15)');
      lines.push('  simm16 = (0,15) signed');
      lines.push(';');
      lines.push('define token imm32_tok (32)');
      lines.push('  imm32  = (0,31)');
      lines.push('  simm32 = (0,31) signed');
      lines.push(';');
      lines.push('');

      var primaryGprNames = banks[0] && bankRegNames[banks[0].id || banks[0].kind] ? bankRegNames[banks[0].id || banks[0].kind].slice(0, 16) : null;
      if (primaryGprNames && primaryGprNames.length > 0) {
        lines.push('attach variables [ hi_nib lo_nib ] [ ' + primaryGprNames.join(' ') + ' ];');
        lines.push('');
      }

      lines.push('# --- Instruction Constructors ---');
      for (var vi = 0; vi < instructions.length; vi++) {
        var vInst = instructions[vi];
        var vLay = getLayout(isa, vInst, fieldMap);
        var opVal = parseNum(vInst.opcode, 0);
        var seqParts = ['opc=' + formatHex(opVal, 2)];
        var vOperands = [];

        // Group segments after byte 0 into byte tokens
        var bitCursor = 0;
        var nibPair = [];
        for (var vs = 0; vs < vLay.segments.length; vs++) {
          var vSeg = vLay.segments[vs];
          if (vs === 0 && vSeg.kind === 'opcode') {
            bitCursor += vSeg.bits;
            continue;
          }
          if (vSeg.bits === 4) {
            nibPair.push(vSeg);
            if (nibPair.length === 2) {
              var hi = nibPair[0];
              var lo = nibPair[1];
              var constraintsByte = [];
              if (hi.kind === 'sub_opcode' && vInst.subOpcode !== null && vInst.subOpcode !== undefined) {
                constraintsByte.push('hi_nib=' + formatHex(parseNum(vInst.subOpcode, 0), 1));
              } else if (hi.kind === 'const' || hi.kind === 'pad') {
                constraintsByte.push('hi_nib=' + formatHex(parseNum(hi.fixedValue, 0), 1));
              } else {
                vOperands.push('hi_nib');
              }
              if (lo.kind === 'sub_opcode' && vInst.subOpcode !== null && vInst.subOpcode !== undefined) {
                constraintsByte.push('lo_nib=' + formatHex(parseNum(vInst.subOpcode, 0), 1));
              } else if (lo.kind === 'const' || lo.kind === 'pad') {
                constraintsByte.push('lo_nib=' + formatHex(parseNum(lo.fixedValue, 0), 1));
              } else {
                vOperands.push('lo_nib');
              }
              seqParts.push(constraintsByte.length > 0 ? constraintsByte.join(' & ') : 'hi_nib & lo_nib');
              nibPair = [];
            }
          } else if (vSeg.bits === 8) {
            var t8 = (vSeg.kind === 'imm_s' || vSeg.kind === 'offset_s') ? 'simm8' : 'imm8';
            seqParts.push(t8);
            vOperands.push(t8);
          } else if (vSeg.bits === 16) {
            var t16 = (vSeg.kind === 'imm_s' || vSeg.kind === 'offset_s') ? 'simm16' : 'imm16';
            seqParts.push(t16);
            vOperands.push(t16);
          } else if (vSeg.bits === 32) {
            var t32 = (vSeg.kind === 'imm_s' || vSeg.kind === 'offset_s') ? 'simm32' : 'imm32';
            seqParts.push(t32);
            vOperands.push(t32);
          }
          bitCursor += vSeg.bits;
        }

        var vOpStr = vOperands.length > 0 ? ' ' + vOperands.join(', ') : '';
        var vRtl = vInst.rtl ? ' # RTL: ' + vInst.rtl : '';
        lines.push(':' + vInst.mnemonic + vOpStr + ' is ' + seqParts.join('; ') + ' {' + vRtl);
        lines.push('  # ' + (vInst.description || vInst.mnemonic));
        lines.push('}');
      }
    }

    return lines.join('\n');
  }

  // ---------------------------------------------------------------------------
  // 4. Canonical JSON (.json)
  // ---------------------------------------------------------------------------
  function toCanonicalJSON(rawIsa) {
    var isa = normalize(rawIsa);
    return JSON.stringify(isa, null, 2);
  }

  // ---------------------------------------------------------------------------
  // 5. Hayneko JSON (.json)
  // ---------------------------------------------------------------------------
  function toHaynekoJSON(rawIsa) {
    var isa = normalize(rawIsa);
    var HaynekoIO = getHaynekoIO();
    if (HaynekoIO && typeof HaynekoIO.exportHaynekoJSON === 'function') {
      var obj = HaynekoIO.exportHaynekoJSON(isa);
      return typeof obj === 'string' ? obj : JSON.stringify(obj, null, 2);
    }
    return JSON.stringify({ error: 'ISAStudio.HaynekoIO is not loaded', canonicalFallback: isa }, null, 2);
  }

  // ---------------------------------------------------------------------------
  // 6. Markdown Architecture Reference Manual (.md)
  // ---------------------------------------------------------------------------
  function mdCell(val) {
    return String(val === null || val === undefined ? '' : val).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
  }

  function toMarkdownSpec(rawIsa) {
    var isa = normalize(rawIsa);
    var meta = isa.meta || {};
    var hw = isa.hardware || {};
    var mode = meta.encodingMode === 'variable' ? 'variable' : 'fixed';
    var fieldMap = buildFieldMap(isa);
    var lines = [];

    lines.push('# ' + (meta.name || 'Custom ISA') + ' Architecture Reference Manual');
    lines.push('');
    lines.push('> **Version:** `' + (meta.version || '1.0') + '` | **Author:** ' + (meta.author || 'Unknown') + ' | **License:** ' + (meta.license || 'MIT'));
    lines.push('');
    if (meta.description) {
      lines.push(meta.description);
      lines.push('');
    }

    // Hardware Summary
    var addrW = parseNum(hw.addressWidth, 32);
    var addrSpaceStr = addrW <= 53 ? formatBytes(Math.pow(2, addrW)) : ('2^' + addrW + ' B');
    lines.push('## 1. Hardware & Bus Architecture');
    lines.push('');
    lines.push('| Parameter | Value |');
    lines.push('| :--- | :--- |');
    lines.push('| Architecture Type | `' + (meta.architectureType || 'harvard') + '` |');
    lines.push('| Encoding Mode | `' + mode + '` |');
    lines.push('| Endianness | `' + (meta.endianness || 'little') + '` |');
    lines.push('| Data Width | ' + parseNum(hw.dataWidth, 32) + ' bits |');
    lines.push('| Address Bus Width | ' + addrW + ' bits (' + addrSpaceStr + ') |');
    if (mode === 'fixed') {
      lines.push('| Instruction Width | ' + parseNum(hw.instructionWidth, 32) + ' bits |');
    } else {
      lines.push('| Instruction Alignment | ' + parseNum(hw.instructionAlignBytes, 1) + ' byte(s) |');
      lines.push('| Max Instruction Length | ' + parseNum(hw.maxInstructionBytes, 16) + ' bytes |');
    }
    lines.push('| Primary Opcode Width | ' + parseNum(hw.opcodeBits, 8) + ' bits |');
    lines.push('');

    // Memory Map
    var memMap = Array.isArray(isa.memoryMap) ? isa.memoryMap : [];
    if (memMap.length > 0) {
      lines.push('## 2. Memory Map');
      lines.push('');
      lines.push('| Region | Start | Size | Type | Access | Description |');
      lines.push('| :--- | :--- | :--- | :--- | :--- | :--- |');
      for (var mi = 0; mi < memMap.length; mi++) {
        var m = memMap[mi];
        lines.push('| ' + mdCell(m.name) + ' | `' + formatHex(parseNum(m.start, 0), 8) + '` | `' + formatBytes(parseNum(m.size, 0)) + '` | ' + mdCell(m.type) + ' | `' + mdCell(m.access) + '` | ' + mdCell(m.description) + ' |');
      }
      lines.push('');
    }

    // I/O Ports
    var ports = Array.isArray(isa.ioPorts) ? isa.ioPorts : [];
    if (ports.length > 0) {
      lines.push('## 3. I/O Ports');
      lines.push('');
      lines.push('| Port Address | Width | Direction | Name | Protocol | Description |');
      lines.push('| :--- | :---: | :---: | :--- | :--- | :--- |');
      for (var pi = 0; pi < ports.length; pi++) {
        var p = ports[pi];
        lines.push('| `' + formatHex(parseNum(p.address, 0), 2) + '` | ' + parseNum(p.width, 8) + 'b | `' + mdCell(p.direction) + '` | ' + mdCell(p.name) + ' | ' + mdCell(p.protocol) + ' | ' + mdCell(p.description) + ' |');
      }
      lines.push('');
    }

    // Registers
    var banks = Array.isArray(isa.registerBanks) ? isa.registerBanks : [];
    if (banks.length > 0) {
      lines.push('## 4. Register File');
      lines.push('');
      for (var bi = 0; bi < banks.length; bi++) {
        var b = banks[bi];
        lines.push('### ' + (b.name || b.kind) + ' (`' + (b.kind || 'GPR') + '`, ' + parseNum(b.bitWidth, 32) + '-bit, Min Privilege: `' + (b.minPrivilege || 'L0') + '`)');
        lines.push('');
        lines.push('| Index | Name | Aliases | Zero-Wired | Role | Description |');
        lines.push('| :---: | :--- | :--- | :---: | :--- | :--- |');
        var regs = Array.isArray(b.registers) ? b.registers : [];
        for (var ri = 0; ri < regs.length; ri++) {
          var r = regs[ri];
          var aliases = Array.isArray(r.aliases) ? r.aliases.join(', ') : '';
          lines.push('| ' + parseNum(r.index, ri) + ' | `' + mdCell(r.name) + '` | ' + mdCell(aliases) + ' | ' + (r.hardwiredZero ? 'Yes' : 'No') + ' | ' + mdCell(r.role) + ' | ' + mdCell(r.description) + ' |');
        }
        lines.push('');
      }
    }

    // Flags
    var flags = Array.isArray(isa.flags) ? isa.flags : [];
    if (flags.length > 0) {
      lines.push('## 5. Flags & Status Bits');
      lines.push('');
      lines.push('| Bit | Name | Register | Reset | Access | Description |');
      lines.push('| :---: | :--- | :--- | :---: | :---: | :--- |');
      for (var fi = 0; fi < flags.length; fi++) {
        var fl = flags[fi];
        lines.push('| ' + parseNum(fl.bit, 0) + ' | `' + mdCell(fl.name) + '` | `' + mdCell(fl.register || 'FLAGS') + '` | `' + parseNum(fl.resetValue, 0) + '` | `' + mdCell(fl.access || 'RW') + '` | ' + mdCell(fl.description) + ' |');
      }
      lines.push('');
    }

    // Interrupts & Privilege Modes
    var interrupts = Array.isArray(isa.interrupts) ? isa.interrupts : [];
    if (interrupts.length > 0) {
      lines.push('## 6. Interrupt & Exception Vectors');
      lines.push('');
      lines.push('| Vector | Name | Kind | Return Addr | Description |');
      lines.push('| :---: | :--- | :--- | :--- | :--- |');
      for (var ti = 0; ti < interrupts.length; ti++) {
        var iv = interrupts[ti];
        lines.push('| `' + parseNum(iv.vector, ti) + '` | `' + mdCell(iv.name) + '` | ' + mdCell(iv.kind) + ' | `' + mdCell(iv.returnAddr) + '` | ' + mdCell(iv.description) + ' |');
      }
      lines.push('');
    }

    // Microarchitecture & ABI
    var uarch = isa.microarch || {};
    if ((uarch.pipelineStages && uarch.pipelineStages.length > 0) || uarch.abi) {
      lines.push('## 7. Microarchitecture & ABI');
      lines.push('');
      if (Array.isArray(uarch.pipelineStages) && uarch.pipelineStages.length > 0) {
        var stageStr = uarch.pipelineStages.map(function (st) { return '`' + (st.abbr || st.name) + '` (' + st.name + ')'; }).join(' -> ');
        lines.push('- **Pipeline (' + uarch.pipelineStages.length + ' stages):** ' + stageStr);
        lines.push('- **Out-of-Order Execution:** ' + (uarch.outOfOrder ? 'Supported' : 'In-order'));
      }
      if (uarch.abi) {
        var abi = uarch.abi;
        if (abi.intReturn) lines.push('- **Integer Return Register:** `' + abi.intReturn + '`');
        if (Array.isArray(abi.intArgs) && abi.intArgs.length > 0) lines.push('- **Integer Arg Registers:** `' + abi.intArgs.join('`, `') + '`');
        if (abi.stackPointer || abi.framePointer || abi.linkRegister) {
          lines.push('- **Special ABI Pointers:** SP=`' + (abi.stackPointer || '-') + '`, FP=`' + (abi.framePointer || '-') + '`, LR=`' + (abi.linkRegister || '-') + '`');
        }
      }
      lines.push('');
    }

    // Instructions
    var instructions = Array.isArray(isa.instructions) ? isa.instructions : [];
    lines.push('## 8. Instruction Set Reference (' + instructions.length + ' Instructions)');
    lines.push('');
    lines.push('| Mnemonic | Category | Opcode | Sub-Op | Size | Bit Layout | Flags | RTL |');
    lines.push('| :--- | :--- | :---: | :---: | :---: | :--- | :--- | :--- |');
    for (var ii = 0; ii < instructions.length; ii++) {
      var inst = instructions[ii];
      var lay = getLayout(isa, inst, fieldMap);
      var opStr = inst.opcode !== null && inst.opcode !== undefined ? '`' + formatHex(parseNum(inst.opcode, 0), 2) + '`' : '-';
      var sopStr = (inst.subOpcode !== null && inst.subOpcode !== undefined && inst.subOpcode !== '') ? '`' + formatHex(parseNum(inst.subOpcode, 0), 1) + '`' : '-';
      var sizeStr = mode === 'fixed' ? (lay.totalBits + 'b') : (lay.totalBytes + 'B');
      var layoutSummary = lay.segments.map(function (s) {
        return mode === 'fixed' ? (s.label + '[' + s.msb + ':' + s.lsb + ']') : (s.label + '(' + s.bits + 'b)');
      }).join(' | ');
      var modFlags = Array.isArray(inst.modifyFlags) && inst.modifyFlags.length > 0 ? inst.modifyFlags.join(', ') : '-';
      var rtlStr = inst.rtl ? '`' + mdCell(inst.rtl) + '`' : '-';
      lines.push('| **' + mdCell(inst.mnemonic) + '** | ' + mdCell(inst.category) + ' | ' + opStr + ' | ' + sopStr + ' | ' + sizeStr + ' | `' + mdCell(layoutSummary) + '` | ' + mdCell(modFlags) + ' | ' + rtlStr + ' |');
    }
    lines.push('');

    return lines.join('\n');
  }

  var FORMAT_LIST = [
    {
      id: 'systemverilog',
      name: 'SystemVerilog',
      ext: 'sv',
      mime: 'text/plain',
      badge: 'IEEE 1800 / RTL',
      description: 'Synthesizable ISA package & combinational hardware decoder',
      descriptionZh: '可综合 ISA 参数包与组合逻辑硬件译码器'
    },
    {
      id: 'systemrdl',
      name: 'SystemRDL 2.0',
      ext: 'rdl',
      mime: 'text/plain',
      badge: 'Accellera CSR',
      description: 'Hardware CSRs, flag bitfields, I/O ports & memory address map',
      descriptionZh: '硬件控制寄存器、标志位域、I/O 端口与内存地址空间'
    },
    {
      id: 'sleigh',
      name: 'Ghidra SLEIGH',
      ext: 'slaspec',
      mime: 'text/plain',
      badge: 'Disassembler / Lifter',
      description: 'Ghidra SLEIGH processor specification for binary decoding',
      descriptionZh: 'Ghidra SLEIGH 处理器二进制解码与语义规范'
    },
    {
      id: 'canonical-json',
      name: 'Canonical JSON',
      ext: 'json',
      mime: 'application/json',
      badge: 'ISA Studio v1.0',
      description: 'Lossless 2-space formatted ISA Studio project JSON',
      descriptionZh: '无损 ISA Studio 标准工程 JSON'
    },
    {
      id: 'hayneko-json',
      name: 'Hayneko JSON',
      ext: 'json',
      mime: 'application/json',
      badge: 'Hayneko Arch32S',
      description: 'Hayneko_Arch32S compatible architecture JSON export',
      descriptionZh: 'Hayneko_Arch32S 兼容格式 JSON 导出'
    },
    {
      id: 'markdown',
      name: 'Markdown Spec',
      ext: 'md',
      mime: 'text/markdown',
      badge: 'ISA Reference Manual',
      description: 'Human-readable Markdown architecture reference manual',
      descriptionZh: '可读 Markdown 架构参考手册'
    }
  ];

  function formats() {
    return FORMAT_LIST.map(function (f) { return Object.assign({}, f); });
  }

  function exportFormat(isa, formatId) {
    var key = String(formatId || '').toLowerCase().trim();
    if (key === 'systemverilog' || key === 'sv') return toSystemVerilog(isa);
    if (key === 'systemrdl' || key === 'rdl') return toSystemRDL(isa);
    if (key === 'sleigh' || key === 'slaspec') return toSleigh(isa);
    if (key === 'canonical-json' || key === 'json' || key === 'canonical') return toCanonicalJSON(isa);
    if (key === 'hayneko-json' || key === 'hayneko') return toHaynekoJSON(isa);
    if (key === 'markdown' || key === 'md' || key === 'spec') return toMarkdownSpec(isa);
    throw new Error('Unknown export format: ' + formatId);
  }

  var Exporters = {
    formats: formats,
    exportFormat: exportFormat,
    toSystemVerilog: toSystemVerilog,
    toSystemRDL: toSystemRDL,
    toSleigh: toSleigh,
    toCanonicalJSON: toCanonicalJSON,
    toHaynekoJSON: toHaynekoJSON,
    toMarkdownSpec: toMarkdownSpec
  };

  ISAStudio.Exporters = Exporters;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = Exporters;
  }
})(typeof window !== 'undefined' ? window : globalThis);
