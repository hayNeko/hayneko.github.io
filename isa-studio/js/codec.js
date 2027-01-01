/**
 * ISA Studio - Bidirectional Assembler & Disassembler (Codec)
 * Supports Fixed-width bit-packed ISAs (with split immediates) and
 * Variable-length byte/nibble ISAs (with automatic REX prefix insertion).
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

  function parseNum(val, fallback) {
    var Schema = getSchema();
    if (Schema && typeof Schema.parseNumber === 'function') {
      return Schema.parseNumber(val, fallback);
    }
    if (val === null || val === undefined || val === '') return fallback;
    if (typeof val === 'number') return Number.isFinite(val) ? val : fallback;
    if (typeof val === 'bigint') return Number(val);
    var s = String(val).trim();
    if (!s) return fallback;
    if (/^[+-]?0x[0-9a-f]+$/i.test(s)) return parseInt(s, 16);
    if (/^[+-]?0b[01]+$/i.test(s)) {
      var neg = s[0] === '-';
      var body = s.replace(/^[+-]?0b/i, '');
      var parsed = parseInt(body, 2);
      return neg ? -parsed : parsed;
    }
    var n = Number(s);
    return Number.isFinite(n) ? n : fallback;
  }

  function parseFixedBitsLiteral(raw, bits) {
    if (raw === null || raw === undefined || raw === '') return null;
    if (typeof raw === 'bigint') return raw;
    if (typeof raw === 'number') return Number.isFinite(raw) ? BigInt(Math.trunc(raw)) : null;
    var s = String(raw).trim();
    if (!s) return null;
    if (/^0x[0-9a-f]+$/i.test(s)) return BigInt(s);
    if (/^0b[01]+$/i.test(s)) return BigInt(s);
    if (/^[01]+$/.test(s) && (s.length === bits || (s.length > 1 && s[0] === '0'))) {
      return BigInt('0b' + s);
    }
    if (/^\d+$/.test(s)) return BigInt(s);
    return null;
  }

  function toHexByte(b) {
    return (b & 0xFF).toString(16).toUpperCase().padStart(2, '0');
  }

  function toBinStr(valBig, bits) {
    if (bits <= 0) return '';
    var mask = (1n << BigInt(bits)) - 1n;
    return (valBig & mask).toString(2).padStart(bits, '0');
  }

  function toHexStr(valBig, bits) {
    if (bits <= 0) return '0x0';
    var mask = (1n << BigInt(bits)) - 1n;
    var digits = Math.max(1, Math.ceil(bits / 4));
    return '0x' + (valBig & mask).toString(16).toUpperCase().padStart(digits, '0');
  }

  function signExtendBigInt(val, bits) {
    if (bits <= 0) return 0n;
    var mask = (1n << BigInt(bits)) - 1n;
    var u = val & mask;
    var signBit = 1n << BigInt(bits - 1);
    if (u & signBit) {
      return u - (1n << BigInt(bits));
    }
    return u;
  }

  function popcountBigInt(v) {
    var count = 0;
    var x = v;
    while (x > 0n) {
      count += Number(x & 1n);
      x >>= 1n;
    }
    return count;
  }

  function buildFieldMap(isa) {
    var map = Object.create(null);
    var fields = Array.isArray(isa.fields) ? isa.fields : [];
    for (var i = 0; i < fields.length; i++) {
      var f = fields[i];
      if (f && f.code) {
        map[String(f.code)] = f;
        map[String(f.code).toUpperCase()] = f;
      }
    }
    return map;
  }

  function getLayout(isa, inst, fieldMap) {
    var Schema = getSchema();
    var mode = (isa.meta && isa.meta.encodingMode) === 'variable' ? 'variable' : 'fixed';
    var slots = [];
    if (Schema && typeof Schema.getInstructionSlots === 'function') {
      slots = Schema.getInstructionSlots(isa, inst) || [];
    } else if (Array.isArray(inst.customSlots) && inst.customSlots.length > 0) {
      slots = inst.customSlots;
    } else {
      var fmts = Array.isArray(isa.formats) ? isa.formats : [];
      for (var fi = 0; fi < fmts.length; fi++) {
        if (fmts[fi] && fmts[fi].id === inst.formatId) {
          slots = fmts[fi].slots || [];
          break;
        }
      }
    }

    var schemaLayout = null;
    if (Schema && typeof Schema.computeInstructionLayout === 'function') {
      try {
        schemaLayout = Schema.computeInstructionLayout(isa, inst);
      } catch (_) {}
    }

    var segments = [];
    if (schemaLayout && Array.isArray(schemaLayout.segments) && schemaLayout.segments.length > 0) {
      for (var s = 0; s < schemaLayout.segments.length; s++) {
        var seg = schemaLayout.segments[s];
        var fld = fieldMap[seg.fieldCode] || fieldMap[String(seg.fieldCode || '').toUpperCase()] || null;
        segments.push({
          index: seg.index !== undefined ? seg.index : s,
          fieldCode: seg.fieldCode || '',
          label: seg.label || seg.fieldCode || ('slot' + s),
          kind: seg.kind || (fld ? fld.kind : 'const'),
          bits: Number(seg.bits) || 0,
          msb: seg.msb !== undefined ? Number(seg.msb) : null,
          lsb: seg.lsb !== undefined ? Number(seg.lsb) : null,
          bitOffset: Number(seg.bitOffset) || 0,
          byteOffset: Number(seg.byteOffset) || 0,
          fixedValue: seg.fixedValue !== undefined ? seg.fixedValue : null,
          bankId: seg.bankId || (fld ? fld.bankId : null)
        });
      }
    } else {
      var offset = 0;
      for (var i = 0; i < slots.length; i++) {
        var sl = slots[i];
        var code = sl.fieldCode ? String(sl.fieldCode) : '';
        var fld2 = fieldMap[code] || fieldMap[code.toUpperCase()] || null;
        var kind = sl.kind || (fld2 ? fld2.kind : 'const');
        var bits = 0;
        var msb = null;
        var lsb = null;
        if (mode === 'fixed') {
          msb = parseNum(sl.msb, 0);
          lsb = parseNum(sl.lsb, 0);
          bits = msb - lsb + 1;
        } else {
          bits = parseNum(sl.bits, 0) || (fld2 ? parseNum(fld2.bits, 0) : 0);
          if (!bits && /^0x[0-9a-f]+$/i.test(code)) bits = (code.length - 2) * 4;
          if (!bits && /^0b[01]+$/i.test(code)) bits = code.length - 2;
        }
        var fval = sl.fixedValue !== undefined && sl.fixedValue !== null && sl.fixedValue !== ''
          ? sl.fixedValue
          : (/^0x[0-9a-f]+$/i.test(code) || /^0b[01]+$/i.test(code) ? code : null);
        segments.push({
          index: i,
          fieldCode: code,
          label: sl.label || code || ('slot' + i),
          kind: kind,
          bits: bits,
          msb: msb,
          lsb: lsb,
          bitOffset: mode === 'fixed' ? lsb : offset,
          byteOffset: Math.floor(offset / 8),
          fixedValue: fval,
          bankId: sl.bankId || (fld2 ? fld2.bankId : null)
        });
        offset += Math.max(0, bits);
      }
    }

    // Annotate each segment with resolved fixed value (opcode, subOpcode, fixedBits, const/pad)
    var fixedBitsMap = (inst && inst.fixedBits && typeof inst.fixedBits === 'object') ? inst.fixedBits : {};
    var fixedMask = 0n;
    var fixedValue = 0n;
    var totalBits = 0;

    for (var k = 0; k < segments.length; k++) {
      var sg = segments[k];
      totalBits += Math.max(0, sg.bits);
      var resolvedFixed = null;
      var rawFb = null;
      if (Object.prototype.hasOwnProperty.call(fixedBitsMap, String(sg.index))) {
        rawFb = fixedBitsMap[String(sg.index)];
      } else if (sg.fieldCode && Object.prototype.hasOwnProperty.call(fixedBitsMap, sg.fieldCode)) {
        rawFb = fixedBitsMap[sg.fieldCode];
      } else if (sg.label && Object.prototype.hasOwnProperty.call(fixedBitsMap, sg.label)) {
        rawFb = fixedBitsMap[sg.label];
      }

      if (rawFb !== null && rawFb !== undefined && rawFb !== '') {
        resolvedFixed = parseFixedBitsLiteral(rawFb, sg.bits);
      } else if (sg.kind === 'opcode' && inst.opcode !== null && inst.opcode !== undefined && inst.opcode !== '') {
        resolvedFixed = parseFixedBitsLiteral(inst.opcode, sg.bits);
      } else if (sg.kind === 'sub_opcode' && inst.subOpcode !== null && inst.subOpcode !== undefined && inst.subOpcode !== '') {
        resolvedFixed = parseFixedBitsLiteral(inst.subOpcode, sg.bits);
      } else if (sg.fixedValue !== null && sg.fixedValue !== undefined && sg.fixedValue !== '') {
        resolvedFixed = parseFixedBitsLiteral(sg.fixedValue, sg.bits);
      } else if (sg.kind === 'pad') {
        resolvedFixed = 0n;
      }

      sg.resolvedFixedValue = resolvedFixed;
      if (mode === 'fixed' && resolvedFixed !== null && sg.bits > 0 && sg.lsb >= 0) {
        var mask = (1n << BigInt(sg.bits)) - 1n;
        fixedMask |= (mask << BigInt(sg.lsb));
        fixedValue |= ((resolvedFixed & mask) << BigInt(sg.lsb));
      }
    }

    return {
      mode: mode,
      segments: segments,
      totalBits: totalBits,
      totalBytes: Math.ceil(totalBits / 8),
      fixedMaskBigInt: (schemaLayout && typeof schemaLayout.fixedMaskBigInt === 'bigint' && schemaLayout.fixedMaskBigInt !== 0n)
        ? schemaLayout.fixedMaskBigInt
        : fixedMask,
      fixedValueBigInt: (schemaLayout && typeof schemaLayout.fixedValueBigInt === 'bigint' && schemaLayout.fixedMaskBigInt !== 0n)
        ? schemaLayout.fixedValueBigInt
        : fixedValue
    };
  }

  /**
   * Parse slice notation such as "imm[11:5]" or "imm[12]" or "offset[10:5]"
   */
  function parseSliceSpec(text) {
    if (!text) return null;
    var m = /^([A-Za-z_][\w]*)\s*\[\s*(\d+)(?:\s*:\s*(\d+))?\s*\]$/.exec(String(text).trim());
    if (!m) return null;
    var hi = parseInt(m[2], 10);
    var lo = m[3] !== undefined ? parseInt(m[3], 10) : hi;
    return {
      baseName: m[1],
      hi: Math.max(hi, lo),
      lo: Math.min(hi, lo),
      width: Math.abs(hi - lo) + 1
    };
  }

  /**
   * Group variable (non-fixed) segments into logical operands.
   * Split immediates sharing a base name (e.g. imm[11:5] + imm[4:0] or same fieldCode)
   * are merged into one logical operand with ordered slices.
   */
  function buildOperandSpecs(layout, inst) {
    var groups = [];
    var byKey = Object.create(null);

    for (var i = 0; i < layout.segments.length; i++) {
      var seg = layout.segments[i];
      if (seg.resolvedFixedValue !== null) continue;
      if (seg.kind === 'opcode' || seg.kind === 'sub_opcode' || seg.kind === 'const' || seg.kind === 'pad') continue;

      var labelSlice = parseSliceSpec(seg.label);
      var codeSlice = parseSliceSpec(seg.fieldCode);
      var slice = labelSlice || codeSlice;

      var isImmLike = (seg.kind === 'imm_u' || seg.kind === 'imm_s' || seg.kind === 'addr' || seg.kind === 'offset_s');
      var baseKey;
      var displayName;

      if (slice) {
        baseKey = slice.baseName.toLowerCase();
        displayName = slice.baseName;
      } else if (isImmLike && seg.label && seg.label.toLowerCase().indexOf('imm') === 0) {
        baseKey = 'imm';
        displayName = 'imm';
      } else if (isImmLike && seg.fieldCode && byKey['code:' + seg.fieldCode.toLowerCase()]) {
        baseKey = 'code:' + seg.fieldCode.toLowerCase();
        displayName = seg.label || seg.fieldCode;
      } else {
        var normLabel = String(seg.label || seg.fieldCode || ('op' + i)).trim();
        baseKey = (isImmLike ? 'code:' : 'slot:') + normLabel.toLowerCase() + (isImmLike ? '' : '_' + i);
        displayName = normLabel;
      }

      if (!byKey[baseKey]) {
        var grp = {
          key: baseKey,
          name: displayName,
          fieldCode: seg.fieldCode,
          kind: seg.kind,
          bankId: seg.bankId,
          totalBits: 0,
          hasExplicitSlices: !!slice,
          maxSliceBit: slice ? slice.hi : -1,
          minSliceBit: slice ? slice.lo : 0,
          parts: []
        };
        byKey[baseKey] = grp;
        groups.push(grp);
      }

      var target = byKey[baseKey];
      target.parts.push({
        segment: seg,
        slice: slice
      });
      target.totalBits += seg.bits;
      if (slice) {
        target.hasExplicitSlices = true;
        if (slice.hi > target.maxSliceBit) target.maxSliceBit = slice.hi;
        if (target.parts.length === 1 || slice.lo < target.minSliceBit) target.minSliceBit = slice.lo;
      }
    }

    // Reorder groups according to asmTemplate placeholder order if present
    var template = inst && inst.asmTemplate ? String(inst.asmTemplate) : '';
    if (template) {
      var placeholders = [];
      var re = /\{([^}]+)\}/g;
      var m;
      while ((m = re.exec(template)) !== null) {
        var ph = m[1].trim();
        if (ph.toLowerCase() === 'mnemonic') continue;
        placeholders.push(ph);
      }
      if (placeholders.length > 0) {
        var ordered = [];
        var used = Object.create(null);
        for (var p = 0; p < placeholders.length; p++) {
          var phLow = placeholders[p].toLowerCase();
          var foundIdx = -1;
          for (var g = 0; g < groups.length; g++) {
            if (used[g]) continue;
            var grpName = String(groups[g].name || '').toLowerCase();
            var grpCode = String(groups[g].fieldCode || '').toLowerCase();
            if (grpName === phLow || grpCode === phLow) {
              foundIdx = g;
              break;
            }
          }
          // Secondary fuzzy match for imm / offset / addr aliases
          if (foundIdx === -1) {
            for (var g2 = 0; g2 < groups.length; g2++) {
              if (used[g2]) continue;
              var k2 = groups[g2].kind;
              if ((phLow === 'imm' || phLow === 'offset' || phLow === 'addr' || phLow === 'target' || phLow === 'label') &&
                  (k2 === 'imm_u' || k2 === 'imm_s' || k2 === 'offset_s' || k2 === 'addr')) {
                foundIdx = g2;
                break;
              }
            }
          }
          if (foundIdx !== -1) {
            used[foundIdx] = true;
            groups[foundIdx].templateName = placeholders[p];
            ordered.push(groups[foundIdx]);
          }
        }
        for (var rem = 0; rem < groups.length; rem++) {
          if (!used[rem]) ordered.push(groups[rem]);
        }
        return ordered;
      }
    }

    return groups;
  }

  function findBank(isa, bankId) {
    var banks = Array.isArray(isa.registerBanks) ? isa.registerBanks : [];
    if (bankId) {
      for (var i = 0; i < banks.length; i++) {
        if (banks[i] && (banks[i].id === bankId || banks[i].name === bankId || banks[i].kind === bankId)) {
          return banks[i];
        }
      }
    }
    for (var j = 0; j < banks.length; j++) {
      if (banks[j] && banks[j].kind === 'GPR') return banks[j];
    }
    return banks[0] || null;
  }

  function lookupRegisterIndex(isa, bankId, token) {
    var raw = String(token || '').trim();
    if (!raw) return null;
    // Strip optional leading '%' or '$'
    var clean = raw.replace(/^[%$]/, '');
    var low = clean.toLowerCase();

    var banksToSearch = [];
    var primaryBank = findBank(isa, bankId);
    if (primaryBank) banksToSearch.push(primaryBank);
    if (!bankId) {
      var allBanks = Array.isArray(isa.registerBanks) ? isa.registerBanks : [];
      for (var bi = 0; bi < allBanks.length; bi++) {
        if (allBanks[bi] && allBanks[bi] !== primaryBank) banksToSearch.push(allBanks[bi]);
      }
    }

    // 1. Exact register name or alias lookup
    for (var b = 0; b < banksToSearch.length; b++) {
      var regs = Array.isArray(banksToSearch[b].registers) ? banksToSearch[b].registers : [];
      for (var r = 0; r < regs.length; r++) {
        var reg = regs[r];
        if (!reg) continue;
        if (String(reg.name || '').toLowerCase() === low) {
          return { index: parseNum(reg.index, r), name: reg.name, bank: banksToSearch[b] };
        }
        var aliases = Array.isArray(reg.aliases) ? reg.aliases : [];
        for (var a = 0; a < aliases.length; a++) {
          if (String(aliases[a] || '').toLowerCase() === low) {
            return { index: parseNum(reg.index, r), name: reg.name, bank: banksToSearch[b] };
          }
        }
      }
    }

    // 2. Generic fallback xN / rN / fN / crN
    var m = /^(?:x|r|f|cr)(\d+)$/i.exec(clean);
    if (m) {
      return { index: parseInt(m[1], 10), name: clean, bank: primaryBank };
    }
    var md = /^d(\d+)$/i.exec(clean);
    if (md && primaryBank && primaryBank.kind === 'FPR') {
      return { index: 16 + parseInt(md[1], 10), name: clean, bank: primaryBank };
    }

    return null;
  }

  function lookupRegisterName(isa, bankId, index) {
    var bank = findBank(isa, bankId);
    if (bank && Array.isArray(bank.registers)) {
      for (var i = 0; i < bank.registers.length; i++) {
        var reg = bank.registers[i];
        if (reg && parseNum(reg.index, i) === index) {
          return reg.name || ('r' + index);
        }
      }
    }
    if (bank && bank.kind === 'FPR') return 'f' + index;
    if (bank && bank.kind === 'CR') return 'cr' + index;
    return 'r' + index;
  }

  function parseImmediateToken(token, kind, symbols, pc, allowUnresolved) {
    var raw = String(token || '').trim();
    if (!raw) return { ok: false, error: 'Empty immediate operand' };

    // Char literal: 'A', '\n', '\0'
    var cm = /^'((?:\\.|[^'\\]))'$/.exec(raw);
    if (cm) {
      var ch = cm[1];
      var code;
      if (ch === '\\n') code = 10;
      else if (ch === '\\r') code = 13;
      else if (ch === '\\t') code = 9;
      else if (ch === '\\0') code = 0;
      else if (ch.length === 2 && ch[0] === '\\') code = ch.charCodeAt(1);
      else code = ch.charCodeAt(0);
      return { ok: true, value: BigInt(code) };
    }

    // Numeric literal (hex, bin, decimal, signed)
    var numStr = raw.replace(/^#/, '');
    if (/^[+-]?0x[0-9a-f]+$/i.test(numStr)) {
      var negH = numStr[0] === '-';
      return { ok: true, value: negH ? -BigInt(numStr.slice(1)) : BigInt(numStr.replace(/^\+/, '')) };
    }
    if (/^[+-]?0b[01]+$/i.test(numStr)) {
      var negB = numStr[0] === '-';
      return { ok: true, value: negB ? -BigInt(numStr.slice(1)) : BigInt(numStr.replace(/^\+/, '')) };
    }
    if (/^[+-]?\d+$/.test(numStr)) {
      return { ok: true, value: BigInt(numStr) };
    }

    // Symbol / label lookup
    if (symbols && typeof symbols === 'object') {
      var symVal = null;
      if (Object.prototype.hasOwnProperty.call(symbols, raw)) {
        symVal = symbols[raw];
      } else {
        var rawLow = raw.toLowerCase();
        var keys = Object.keys(symbols);
        for (var i = 0; i < keys.length; i++) {
          if (keys[i].toLowerCase() === rawLow) {
            symVal = symbols[keys[i]];
            break;
          }
        }
      }
      if (symVal !== null && symVal !== undefined) {
        var addrBig = typeof symVal === 'bigint' ? symVal : BigInt(Math.trunc(Number(symVal)));
        if (kind === 'offset_s') {
          var pcBig = BigInt(Math.trunc(Number(pc) || 0));
          return { ok: true, value: addrBig - pcBig };
        }
        return { ok: true, value: addrBig };
      }
    }

    if (allowUnresolved && /^[A-Za-z_.$][\w.$]*$/.test(raw)) {
      return { ok: true, value: 0n, unresolved: true };
    }

    return { ok: false, error: 'Unrecognized immediate or undefined symbol: "' + raw + '"' };
  }

  function stripComment(line) {
    var inSingle = false;
    var inDouble = false;
    for (var i = 0; i < line.length; i++) {
      var ch = line[i];
      if (ch === '\\' && (inSingle || inDouble)) {
        i += 1;
        continue;
      }
      if (ch === "'" && !inDouble) {
        inSingle = !inSingle;
        continue;
      }
      if (ch === '"' && !inSingle) {
        inDouble = !inDouble;
        continue;
      }
      if (!inSingle && !inDouble && (ch === ';' || ch === '#')) {
        return line.slice(0, i);
      }
    }
    return line;
  }

  function splitOperands(opStr) {
    if (!opStr || !opStr.trim()) return [];
    var rawParts = [];
    var cur = '';
    var inSingle = false;
    var depth = 0;
    for (var i = 0; i < opStr.length; i++) {
      var ch = opStr[i];
      if (ch === '\\' && inSingle) {
        cur += ch;
        if (i + 1 < opStr.length) cur += opStr[++i];
        continue;
      }
      if (ch === "'") {
        inSingle = !inSingle;
        cur += ch;
        continue;
      }
      if (!inSingle) {
        if (ch === '(' || ch === '[') depth += 1;
        else if (ch === ')' || ch === ']') depth = Math.max(0, depth - 1);
        else if (ch === ',' && depth === 0) {
          rawParts.push(cur.trim());
          cur = '';
          continue;
        }
      }
      cur += ch;
    }
    if (cur.trim()) rawParts.push(cur.trim());

    // Expand memory operand forms like "8(x2)", "-4(sp)", "[r1 + 8]", "[r1]"
    // Preserving mem-pair metadata so operand order matches either {imm}({rs1}) or {rs1}, {imm}
    var expanded = [];
    for (var p = 0; p < rawParts.length; p++) {
      var tok = rawParts[p];
      var memParen = /^([+-]?(?:0x[0-9a-fA-F]+|0b[01]+|\d+|[A-Za-z_.$][\w.$]*))\s*\(\s*([^)]+)\s*\)$/.exec(tok);
      if (memParen) {
        expanded.push({ memPair: true, imm: memParen[1].trim(), reg: memParen[2].trim() });
        continue;
      }
      var memBrack = /^\[\s*([A-Za-z_%$][\w]*)\s*(?:([+-])\s*([^\]\s]+))?\s*\]$/.exec(tok);
      if (memBrack) {
        if (memBrack[3]) {
          expanded.push({ memPair: true, reg: memBrack[1].trim(), imm: (memBrack[2] === '-' ? '-' : '') + memBrack[3].trim() });
        } else {
          expanded.push(memBrack[1].trim());
        }
        continue;
      }
      expanded.push(tok);
    }
    return expanded;
  }

  function flattenOperandTokens(rawTokens, operandSpecs) {
    var out = [];
    for (var i = 0; i < rawTokens.length; i++) {
      var item = rawTokens[i];
      if (item && typeof item === 'object' && item.memPair) {
        var idx = out.length;
        var sp0 = operandSpecs[idx];
        var sp1 = operandSpecs[idx + 1];
        if (sp0 && sp0.kind === 'reg' && (!sp1 || sp1.kind !== 'reg')) {
          out.push(item.reg);
          out.push(item.imm);
        } else {
          out.push(item.imm);
          out.push(item.reg);
        }
      } else {
        out.push(item);
      }
    }
    return out;
  }

  function findRexPrefixForField(isa, inst, fieldCode, neededBits) {
    var prefixes = Array.isArray(isa.prefixes) ? isa.prefixes : [];
    var allowed = Array.isArray(inst.allowedPrefixes) ? inst.allowedPrefixes : [];
    var allowedSet = Object.create(null);
    for (var a = 0; a < allowed.length; a++) {
      if (allowed[a] !== null && allowed[a] !== undefined) {
        allowedSet[String(allowed[a]).toUpperCase()] = true;
      }
    }
    var fcUpper = String(fieldCode || '').toUpperCase();
    for (var i = 0; i < prefixes.length; i++) {
      var pfx = prefixes[i];
      if (!pfx || String(pfx.kind || '').toLowerCase() !== 'rex') continue;
      var idU = String(pfx.id || '').toUpperCase();
      var nameU = String(pfx.name || '').toUpperCase();
      if (!allowedSet[idU] && !allowedSet[nameU]) continue;
      var ext = Array.isArray(pfx.extendsFields) ? pfx.extendsFields : [];
      var pos = -1;
      for (var e = 0; e < ext.length; e++) {
        if (String(ext[e]).toUpperCase() === fcUpper) {
          pos = e;
          break;
        }
      }
      if (pos === -1) continue;
      var extra = Math.max(1, parseNum(pfx.extraBits, 1));
      if (extra >= neededBits) {
        return { prefix: pfx, fieldPos: pos, extraBits: extra };
      }
    }
    return null;
  }

  function getRexBitMaskForPosition(prefix, fieldPos) {
    var baseByte = parseNum(prefix.byteValue, 0xE0) & 0xFF;
    if ((baseByte & 0x0F) === 0) {
      // Hayneko / x86 style: high nibble fixed (e.g. 0xE0), low 4 bits map pos 0->bit3, 1->bit2, 2->bit1, 3->bit0
      var bitIndex = 3 - (fieldPos % 4);
      return 1 << bitIndex;
    }
    return 0;
  }

  function packVariableBytes(segments, valuesBySegIdx, endianness) {
    var bytes = [];
    var curByte = 0;
    var bitsInByte = 0;
    var isBigEndian = endianness === 'big';

    for (var i = 0; i < segments.length; i++) {
      var seg = segments[i];
      var bits = seg.bits;
      if (bits <= 0) continue;
      var val = valuesBySegIdx[i] !== undefined ? valuesBySegIdx[i] : 0n;
      var mask = (1n << BigInt(bits)) - 1n;
      var uval = val & mask;

      if (bitsInByte === 0 && bits >= 8 && bits % 8 === 0) {
        var nBytes = bits / 8;
        if (isBigEndian) {
          for (var b = nBytes - 1; b >= 0; b--) {
            bytes.push(Number((uval >> BigInt(b * 8)) & 0xFFn));
          }
        } else {
          for (var l = 0; l < nBytes; l++) {
            bytes.push(Number((uval >> BigInt(l * 8)) & 0xFFn));
          }
        }
      } else {
        // Pack bit-by-bit MSB-first within each byte (high nibble first per byte)
        for (var bitPos = bits - 1; bitPos >= 0; bitPos--) {
          var bit = Number((uval >> BigInt(bitPos)) & 1n);
          curByte = (curByte << 1) | bit;
          bitsInByte += 1;
          if (bitsInByte === 8) {
            bytes.push(curByte & 0xFF);
            curByte = 0;
            bitsInByte = 0;
          }
        }
      }
    }

    if (bitsInByte > 0) {
      bytes.push((curByte << (8 - bitsInByte)) & 0xFF);
    }
    return bytes;
  }

  function unpackVariableSegment(bytes, startByte, bitOffset, bits, endianness) {
    var isBigEndian = endianness === 'big';
    if (bitOffset % 8 === 0 && bits >= 8 && bits % 8 === 0) {
      var baseIdx = startByte + (bitOffset / 8);
      var nBytes = bits / 8;
      var val = 0n;
      if (isBigEndian) {
        for (var b = 0; b < nBytes; b++) {
          val = (val << 8n) | BigInt(bytes[baseIdx + b] & 0xFF);
        }
      } else {
        for (var l = nBytes - 1; l >= 0; l--) {
          val = (val << 8n) | BigInt(bytes[baseIdx + l] & 0xFF);
        }
      }
      return val;
    }

    // MSB-first bit stream within each byte (high nibble first)
    var out = 0n;
    for (var i = 0; i < bits; i++) {
      var absBit = bitOffset + i;
      var byteIdx = startByte + Math.floor(absBit / 8);
      var bitInByte = 7 - (absBit % 8);
      var bitVal = (bytes[byteIdx] >> bitInByte) & 1;
      out = (out << 1n) | BigInt(bitVal);
    }
    return out;
  }

  function assembleLine(rawIsa, line, symbols, options) {
    var Schema = getSchema();
    var isa = (Schema && typeof Schema.normalizeISA === 'function')
      ? Schema.normalizeISA(rawIsa)
      : (rawIsa || {});
    var opts = options || {};
    var pc = opts.pc !== undefined ? opts.pc : 0;
    var allowUnresolved = !!opts.allowUnresolved;

    var cleaned = stripComment(String(line || '')).trim();
    if (!cleaned) {
      return {
        ok: false,
        error: 'Empty assembly line',
        mnemonic: '',
        instructionId: null,
        bytes: [],
        hex: '',
        binary: '',
        prefixesUsed: [],
        segments: []
      };
    }

    // Strip optional leading label "label: MNEM ..."
    var labelMatch = /^([A-Za-z_.$][\w.$]*)\s*:\s*(.*)$/.exec(cleaned);
    if (labelMatch) {
      cleaned = labelMatch[2].trim();
      if (!cleaned) {
        return {
          ok: true,
          error: null,
          mnemonic: '',
          instructionId: null,
          bytes: [],
          hex: '',
          binary: '',
          prefixesUsed: [],
          segments: []
        };
      }
    }

    var mode = (isa.meta && isa.meta.encodingMode) === 'variable' ? 'variable' : 'fixed';
    var endianness = (isa.meta && isa.meta.endianness) || 'little';
    var hw = isa.hardware || {};
    var prefixes = Array.isArray(isa.prefixes) ? isa.prefixes : [];
    var instructions = Array.isArray(isa.instructions) ? isa.instructions : [];
    var fieldMap = buildFieldMap(isa);

    // Build prefix lookup map by name/id
    var prefixByName = Object.create(null);
    for (var pi = 0; pi < prefixes.length; pi++) {
      var pf = prefixes[pi];
      if (!pf) continue;
      if (pf.name) prefixByName[String(pf.name).toUpperCase()] = pf;
      if (pf.id) prefixByName[String(pf.id).toUpperCase()] = pf;
    }

    // Extract leading explicit prefix tokens (variable mode) + mnemonic + operand string
    var explicitPrefixes = [];
    var rest = cleaned;
    var mnemonic = '';
    while (rest) {
      var tokMatch = /^([^\s,]+)(?:\s+(.*))?$/.exec(rest);
      if (!tokMatch) break;
      var head = tokMatch[1];
      var tail = tokMatch[2] ? tokMatch[2].trim() : '';
      var headUp = head.toUpperCase();
      if (mode === 'variable' && prefixByName[headUp] && tail) {
        explicitPrefixes.push(prefixByName[headUp]);
        rest = tail;
      } else {
        mnemonic = head;
        rest = tail;
        break;
      }
    }

    // Find instruction by mnemonic (case-insensitive)
    var inst = null;
    var mnemUpper = mnemonic.toUpperCase();
    for (var ii = 0; ii < instructions.length; ii++) {
      if (instructions[ii] && String(instructions[ii].mnemonic || '').toUpperCase() === mnemUpper) {
        inst = instructions[ii];
        break;
      }
    }

    if (!inst) {
      return {
        ok: false,
        error: 'Unknown instruction mnemonic: "' + mnemonic + '"',
        mnemonic: mnemonic,
        instructionId: null,
        bytes: [],
        hex: '',
        binary: '',
        prefixesUsed: [],
        segments: []
      };
    }

    var layout = getLayout(isa, inst, fieldMap);
    var operandSpecs = buildOperandSpecs(layout, inst);
    var operandTokens = flattenOperandTokens(splitOperands(rest), operandSpecs);

    if (operandTokens.length !== operandSpecs.length) {
      var expectedSig = operandSpecs.map(function (o) { return o.name; }).join(', ');
      return {
        ok: false,
        error: 'Operand count mismatch for "' + inst.mnemonic + '": expected ' + operandSpecs.length +
          (expectedSig ? ' (' + expectedSig + ')' : '') + ', got ' + operandTokens.length,
        mnemonic: inst.mnemonic,
        instructionId: inst.id,
        bytes: [],
        hex: '',
        binary: '',
        prefixesUsed: [],
        segments: []
      };
    }

    // Resolve each operand and populate segment values
    var valuesBySegIdx = Object.create(null);
    for (var s = 0; s < layout.segments.length; s++) {
      if (layout.segments[s].resolvedFixedValue !== null) {
        valuesBySegIdx[s] = layout.segments[s].resolvedFixedValue;
      }
    }

    var autoRexMap = Object.create(null); // prefixId -> { prefix, byteVal }
    var prefixesUsed = [];

    for (var oi = 0; oi < operandSpecs.length; oi++) {
      var spec = operandSpecs[oi];
      var tok = operandTokens[oi];

      if (spec.kind === 'reg') {
        var regMatch = lookupRegisterIndex(isa, spec.bankId, tok);
        if (!regMatch) {
          return {
            ok: false,
            error: 'Unknown register "' + tok + '" for operand ' + spec.name + ' of "' + inst.mnemonic + '"',
            mnemonic: inst.mnemonic,
            instructionId: inst.id,
            bytes: [],
            hex: '',
            binary: '',
            prefixesUsed: [],
            segments: []
          };
        }
        var regIdx = regMatch.index;
        var seg = spec.parts[0].segment;
        var maxBase = 1 << seg.bits;

        if (regIdx < 0) {
          return {
            ok: false,
            error: 'Invalid negative register index for "' + tok + '"',
            mnemonic: inst.mnemonic,
            instructionId: inst.id,
            bytes: [],
            hex: '',
            binary: '',
            prefixesUsed: [],
            segments: []
          };
        }

        if (regIdx >= maxBase) {
          if (mode === 'variable') {
            var rexInfo = findRexPrefixForField(isa, inst, seg.fieldCode || seg.label, 1);
            if (!rexInfo || regIdx >= (1 << (seg.bits + rexInfo.extraBits))) {
              return {
                ok: false,
                error: 'Register "' + tok + '" (index ' + regIdx + ') exceeds ' + seg.bits + '-bit field ' +
                  (seg.fieldCode || seg.label) + ' and no allowed REX prefix extends it for "' + inst.mnemonic + '"',
                mnemonic: inst.mnemonic,
                instructionId: inst.id,
                bytes: [],
                hex: '',
                binary: '',
                prefixesUsed: [],
                segments: []
              };
            }
            var pKey = rexInfo.prefix.id || rexInfo.prefix.name || 'REX';
            if (!autoRexMap[pKey]) {
              autoRexMap[pKey] = {
                prefix: rexInfo.prefix,
                byteVal: parseNum(rexInfo.prefix.byteValue, 0xE0) & 0xFF
              };
            }
            autoRexMap[pKey].byteVal |= getRexBitMaskForPosition(rexInfo.prefix, rexInfo.fieldPos);
            valuesBySegIdx[seg.index] = BigInt(regIdx & (maxBase - 1));
          } else {
            return {
              ok: false,
              error: 'Register "' + tok + '" (index ' + regIdx + ') exceeds ' + seg.bits + '-bit field ' + (seg.fieldCode || seg.label),
              mnemonic: inst.mnemonic,
              instructionId: inst.id,
              bytes: [],
              hex: '',
              binary: '',
              prefixesUsed: [],
              segments: []
            };
          }
        } else {
          valuesBySegIdx[seg.index] = BigInt(regIdx);
        }
      } else {
        // Immediate / Address / Offset / Scale
        var immRes = parseImmediateToken(tok, spec.kind, symbols, pc, allowUnresolved);
        if (!immRes.ok) {
          return {
            ok: false,
            error: immRes.error + ' in "' + inst.mnemonic + '"',
            mnemonic: inst.mnemonic,
            instructionId: inst.id,
            bytes: [],
            hex: '',
            binary: '',
            prefixesUsed: [],
            segments: []
          };
        }
        var valBig = immRes.value;

        if (spec.parts.length === 1 && !spec.hasExplicitSlices) {
          var onlySeg = spec.parts[0].segment;
          valuesBySegIdx[onlySeg.index] = BigInt.asUintN(onlySeg.bits, valBig);
        } else if (spec.hasExplicitSlices) {
          for (var sp = 0; sp < spec.parts.length; sp++) {
            var part = spec.parts[sp];
            var pSeg = part.segment;
            var shift = part.slice ? part.slice.lo : 0;
            var pMask = (1n << BigInt(pSeg.bits)) - 1n;
            valuesBySegIdx[pSeg.index] = (BigInt.asUintN(64, valBig) >> BigInt(shift)) & pMask;
          }
        } else {
          // Sequential split parts: order by highest MSB first (fixed) or slot order (variable)
          var sortedParts = spec.parts.slice();
          if (mode === 'fixed') {
            sortedParts.sort(function (a, b) { return (b.segment.msb || 0) - (a.segment.msb || 0); });
          }
          var remainingShift = spec.totalBits;
          for (var sp2 = 0; sp2 < sortedParts.length; sp2++) {
            var pSeg2 = sortedParts[sp2].segment;
            remainingShift -= pSeg2.bits;
            var pMask2 = (1n << BigInt(pSeg2.bits)) - 1n;
            valuesBySegIdx[pSeg2.index] = (BigInt.asUintN(64, valBig) >> BigInt(remainingShift)) & pMask2;
          }
        }
      }
    }

    var outBytes = [];
    var outSegments = [];
    var binaryStr = '';

    if (mode === 'fixed') {
      var instWidth = parseNum(hw.instructionWidth, 32);
      var word = 0n;
      for (var fs = 0; fs < layout.segments.length; fs++) {
        var fSeg = layout.segments[fs];
        var fVal = valuesBySegIdx[fs] !== undefined ? valuesBySegIdx[fs] : 0n;
        var fMask = (1n << BigInt(fSeg.bits)) - 1n;
        var masked = fVal & fMask;
        word |= (masked << BigInt(fSeg.lsb));
        outSegments.push({
          label: fSeg.label,
          fieldCode: fSeg.fieldCode,
          kind: fSeg.kind,
          bits: fSeg.bits,
          msb: fSeg.msb,
          lsb: fSeg.lsb,
          rawValue: Number(masked),
          bitStr: toBinStr(masked, fSeg.bits),
          hexStr: toHexStr(masked, fSeg.bits)
        });
      }
      // Sort output segments MSB->LSB for clean visual display
      outSegments.sort(function (a, b) { return (b.msb || 0) - (a.msb || 0); });

      var wordBytes = Math.ceil(instWidth / 8);
      if (endianness === 'big') {
        for (var bi = wordBytes - 1; bi >= 0; bi--) {
          outBytes.push(Number((word >> BigInt(bi * 8)) & 0xFFn));
        }
      } else {
        for (var li = 0; li < wordBytes; li++) {
          outBytes.push(Number((word >> BigInt(li * 8)) & 0xFFn));
        }
      }
      binaryStr = toBinStr(word, instWidth);
    } else {
      // Variable mode: emit explicit prefixes + auto REX prefixes first
      var emittedPfxIds = Object.create(null);
      for (var ep = 0; ep < explicitPrefixes.length; ep++) {
        var ePfx = explicitPrefixes[ep];
        var epKey = ePfx.id || ePfx.name;
        var epByte = autoRexMap[epKey] ? autoRexMap[epKey].byteVal : (parseNum(ePfx.byteValue, 0) & 0xFF);
        emittedPfxIds[epKey] = true;
        outBytes.push(epByte);
        prefixesUsed.push(ePfx.name || epKey);
        outSegments.push({
          label: ePfx.name || 'PFX',
          fieldCode: ePfx.name || 'PFX',
          kind: 'prefix',
          bits: 8,
          rawValue: epByte,
          bitStr: toBinStr(BigInt(epByte), 8),
          hexStr: toHexStr(BigInt(epByte), 8)
        });
      }
      var autoKeys = Object.keys(autoRexMap);
      for (var ak = 0; ak < autoKeys.length; ak++) {
        var kName = autoKeys[ak];
        if (emittedPfxIds[kName]) continue;
        var rec = autoRexMap[kName];
        outBytes.push(rec.byteVal & 0xFF);
        prefixesUsed.push(rec.prefix.name || kName);
        outSegments.push({
          label: rec.prefix.name || 'REX',
          fieldCode: rec.prefix.name || 'REX',
          kind: 'prefix',
          bits: 8,
          rawValue: rec.byteVal & 0xFF,
          bitStr: toBinStr(BigInt(rec.byteVal & 0xFF), 8),
          hexStr: toHexStr(BigInt(rec.byteVal & 0xFF), 8)
        });
      }

      var bodyBytes = packVariableBytes(layout.segments, valuesBySegIdx, endianness);
      for (var bb = 0; bb < bodyBytes.length; bb++) outBytes.push(bodyBytes[bb]);

      for (var vs = 0; vs < layout.segments.length; vs++) {
        var vSeg = layout.segments[vs];
        var vVal = valuesBySegIdx[vs] !== undefined ? valuesBySegIdx[vs] : 0n;
        var vMask = (1n << BigInt(vSeg.bits)) - 1n;
        var vMasked = vVal & vMask;
        outSegments.push({
          label: vSeg.label,
          fieldCode: vSeg.fieldCode,
          kind: vSeg.kind,
          bits: vSeg.bits,
          rawValue: Number(vMasked),
          bitStr: toBinStr(vMasked, vSeg.bits),
          hexStr: toHexStr(vMasked, vSeg.bits)
        });
      }

      binaryStr = outBytes.map(function (b) { return toBinStr(BigInt(b), 8); }).join(' ');
    }

    var hexStr = outBytes.map(toHexByte).join(' ');

    return {
      ok: true,
      error: null,
      mnemonic: inst.mnemonic,
      instructionId: inst.id,
      bytes: outBytes,
      hex: hexStr,
      binary: binaryStr,
      prefixesUsed: prefixesUsed,
      segments: outSegments
    };
  }

  function assembleProgram(rawIsa, text) {
    var Schema = getSchema();
    var isa = (Schema && typeof Schema.normalizeISA === 'function')
      ? Schema.normalizeISA(rawIsa)
      : (rawIsa || {});
    var rawLines = String(text || '').replace(/\r\n/g, '\n').split('\n');
    var symbols = Object.create(null);
    var parsed = [];
    var errors = [];
    var pc = 0;

    // Pass 1: collect labels and compute instruction sizes/PCs
    for (var i = 0; i < rawLines.length; i++) {
      var lineNo = i + 1;
      var orig = rawLines[i];
      var cleaned = stripComment(orig).trim();
      if (!cleaned) continue;

      var label = null;
      var lblMatch = /^([A-Za-z_.$][\w.$]*)\s*:\s*(.*)$/.exec(cleaned);
      if (lblMatch) {
        label = lblMatch[1];
        symbols[label] = pc;
        cleaned = lblMatch[2].trim();
        if (!cleaned) {
          parsed.push({ lineNo: lineNo, pc: pc, text: orig, label: label, isDirective: true, code: '' });
          continue;
        }
      }

      // Directives (.org, .byte)
      var orgMatch = /^\.org\s+(.+)$/i.exec(cleaned);
      if (orgMatch) {
        var newPc = parseNum(orgMatch[1].trim(), null);
        if (newPc === null || !Number.isFinite(newPc) || newPc < 0) {
          errors.push({ lineNo: lineNo, text: orig, error: 'Invalid .org address: ' + orgMatch[1] });
        } else {
          pc = newPc;
        }
        parsed.push({ lineNo: lineNo, pc: pc, text: orig, label: label, isDirective: true, directive: '.org', code: '' });
        continue;
      }

      var byteDirMatch = /^\.(?:byte|db)\s+(.+)$/i.exec(cleaned);
      if (byteDirMatch) {
        var vals = splitOperands(byteDirMatch[1]);
        var dirBytes = [];
        for (var bv = 0; bv < vals.length; bv++) {
          var bNum = parseNum(vals[bv], null);
          if (bNum === null) {
            errors.push({ lineNo: lineNo, text: orig, error: 'Invalid .byte literal: ' + vals[bv] });
          } else {
            dirBytes.push(bNum & 0xFF);
          }
        }
        parsed.push({ lineNo: lineNo, pc: pc, text: orig, label: label, isDirective: true, directive: '.byte', bytes: dirBytes, code: '' });
        pc += dirBytes.length;
        continue;
      }

      var probe = assembleLine(isa, cleaned, symbols, { pc: pc, allowUnresolved: true });
      parsed.push({ lineNo: lineNo, pc: pc, text: orig, label: label, isDirective: false, code: cleaned });
      if (probe.ok) {
        pc += probe.bytes.length;
      } else {
        // Estimate size so subsequent PCs stay reasonable
        var mode = (isa.meta && isa.meta.encodingMode) === 'variable' ? 'variable' : 'fixed';
        if (mode === 'fixed') {
          pc += Math.ceil(parseNum(isa.hardware && isa.hardware.instructionWidth, 32) / 8);
        }
      }
    }

    // Pass 2: assemble with full symbol table
    var outLines = [];
    var allBytes = [];

    for (var j = 0; j < parsed.length; j++) {
      var item = parsed[j];
      if (item.isDirective) {
        var dBytes = item.bytes || [];
        for (var db = 0; db < dBytes.length; db++) allBytes.push(dBytes[db]);
        outLines.push({
          lineNo: item.lineNo,
          pc: item.pc,
          text: item.text,
          label: item.label,
          isDirective: true,
          ok: true,
          error: null,
          mnemonic: item.directive || '',
          instructionId: null,
          bytes: dBytes,
          hex: dBytes.map(toHexByte).join(' '),
          binary: dBytes.map(function (b) { return toBinStr(BigInt(b), 8); }).join(' '),
          prefixesUsed: [],
          segments: []
        });
        continue;
      }

      var res = assembleLine(isa, item.code, symbols, { pc: item.pc, allowUnresolved: false });
      outLines.push({
        lineNo: item.lineNo,
        pc: item.pc,
        text: item.text,
        label: item.label,
        isDirective: false,
        ok: res.ok,
        error: res.error,
        mnemonic: res.mnemonic,
        instructionId: res.instructionId,
        bytes: res.bytes,
        hex: res.hex,
        binary: res.binary,
        prefixesUsed: res.prefixesUsed,
        segments: res.segments
      });

      if (res.ok) {
        for (var b = 0; b < res.bytes.length; b++) allBytes.push(res.bytes[b]);
      } else {
        errors.push({ lineNo: item.lineNo, text: item.text, error: res.error });
      }
    }

    return {
      ok: errors.length === 0,
      lines: outLines,
      bytes: allBytes,
      hex: allBytes.map(toHexByte).join(' '),
      symbols: symbols,
      errors: errors
    };
  }

  function parseInputBytes(input) {
    if (Array.isArray(input) || (typeof Uint8Array !== 'undefined' && input instanceof Uint8Array)) {
      var arr = [];
      for (var i = 0; i < input.length; i++) {
        arr.push(Number(input[i]) & 0xFF);
      }
      return { ok: true, bytes: arr, errors: [] };
    }
    var raw = String(input || '');
    var lines = raw.replace(/\r\n/g, '\n').split('\n');
    var hexChars = '';
    for (var l = 0; l < lines.length; l++) {
      var noComment = stripComment(lines[l]);
      // Remove optional 0x prefixes and delimiters
      var cleaned = noComment.replace(/0x/gi, ' ').replace(/[,:;\[\]{}\t]/g, ' ');
      var tokens = cleaned.trim().split(/\s+/).filter(Boolean);
      for (var t = 0; t < tokens.length; t++) {
        var tok = tokens[t];
        if (!/^[0-9a-fA-F]+$/.test(tok)) {
          return { ok: false, bytes: [], errors: [{ offset: Math.floor(hexChars.length / 2), error: 'Invalid hex token: "' + tok + '"' }] };
        }
        if (tok.length === 1) hexChars += '0' + tok;
        else hexChars += tok;
      }
    }
    if (hexChars.length % 2 !== 0) {
      return { ok: false, bytes: [], errors: [{ offset: Math.floor(hexChars.length / 2), error: 'Odd number of hex digits in input stream' }] };
    }
    var out = [];
    for (var h = 0; h < hexChars.length; h += 2) {
      out.push(parseInt(hexChars.slice(h, h + 2), 16));
    }
    return { ok: true, bytes: out, errors: [] };
  }

  function formatDecodedAsm(inst, operandSpecs, decodedValuesByName, leadingPrefixes) {
    var prefixStr = (leadingPrefixes && leadingPrefixes.length > 0) ? leadingPrefixes.join(' ') + ' ' : '';
    var tpl = inst && inst.asmTemplate ? String(inst.asmTemplate).trim() : '';
    if (tpl) {
      var formatted = tpl.replace(/\{([^}]+)\}/g, function (_, key) {
        var k = key.trim();
        if (k.toLowerCase() === 'mnemonic') return inst.mnemonic;
        if (Object.prototype.hasOwnProperty.call(decodedValuesByName, k)) {
          return decodedValuesByName[k];
        }
        var kLow = k.toLowerCase();
        var keys = Object.keys(decodedValuesByName);
        for (var i = 0; i < keys.length; i++) {
          if (keys[i].toLowerCase() === kLow) return decodedValuesByName[keys[i]];
        }
        return '{' + k + '}';
      });
      if (formatted.indexOf('{') === -1) {
        return prefixStr + formatted;
      }
    }
    var opStrings = [];
    for (var s = 0; s < operandSpecs.length; s++) {
      var nm = operandSpecs[s].templateName || operandSpecs[s].name;
      if (decodedValuesByName[nm] !== undefined) {
        opStrings.push(decodedValuesByName[nm]);
      }
    }
    return prefixStr + inst.mnemonic + (opStrings.length > 0 ? ' ' + opStrings.join(', ') : '');
  }

  function reconstructOperandValue(spec, segValues, mode) {
    if (spec.parts.length === 1 && !spec.hasExplicitSlices) {
      var onlySeg = spec.parts[0].segment;
      var raw = segValues[onlySeg.index] !== undefined ? segValues[onlySeg.index] : 0n;
      if (spec.kind === 'imm_s' || spec.kind === 'offset_s') {
        return signExtendBigInt(raw, onlySeg.bits);
      }
      return raw;
    }

    if (spec.hasExplicitSlices) {
      var acc = 0n;
      var maxBit = 0;
      for (var i = 0; i < spec.parts.length; i++) {
        var part = spec.parts[i];
        var pSeg = part.segment;
        var pVal = segValues[pSeg.index] !== undefined ? segValues[pSeg.index] : 0n;
        var lo = part.slice ? part.slice.lo : 0;
        var hi = part.slice ? part.slice.hi : (pSeg.bits - 1);
        acc |= (pVal << BigInt(lo));
        if (hi > maxBit) maxBit = hi;
      }
      if (spec.kind === 'imm_s' || spec.kind === 'offset_s') {
        return signExtendBigInt(acc, maxBit + 1);
      }
      return acc;
    }

    var sortedParts = spec.parts.slice();
    if (mode === 'fixed') {
      sortedParts.sort(function (a, b) { return (b.segment.msb || 0) - (a.segment.msb || 0); });
    }
    var combined = 0n;
    for (var j = 0; j < sortedParts.length; j++) {
      var sg = sortedParts[j].segment;
      var sv = segValues[sg.index] !== undefined ? segValues[sg.index] : 0n;
      combined = (combined << BigInt(sg.bits)) | sv;
    }
    if (spec.kind === 'imm_s' || spec.kind === 'offset_s') {
      return signExtendBigInt(combined, spec.totalBits);
    }
    return combined;
  }

  function formatOperandValue(isa, spec, valBig) {
    if (spec.kind === 'reg') {
      return lookupRegisterName(isa, spec.bankId, Number(valBig));
    }
    if (spec.kind === 'addr') {
      var digits = Math.max(2, Math.ceil(spec.totalBits / 4));
      return '0x' + (valBig < 0n ? BigInt.asUintN(spec.totalBits, valBig) : valBig).toString(16).toUpperCase().padStart(digits, '0');
    }
    if (spec.kind === 'imm_s' || spec.kind === 'offset_s') {
      return valBig.toString(10);
    }
    if (spec.totalBits >= 16 && valBig > 255n) {
      return '0x' + valBig.toString(16).toUpperCase();
    }
    return valBig.toString(10);
  }

  function disassembleBytes(rawIsa, input) {
    var Schema = getSchema();
    var isa = (Schema && typeof Schema.normalizeISA === 'function')
      ? Schema.normalizeISA(rawIsa)
      : (rawIsa || {});

    var parsed = parseInputBytes(input);
    if (!parsed.ok) {
      return { ok: false, items: [], errors: parsed.errors };
    }

    var bytes = parsed.bytes;
    var mode = (isa.meta && isa.meta.encodingMode) === 'variable' ? 'variable' : 'fixed';
    var endianness = (isa.meta && isa.meta.endianness) || 'little';
    var hw = isa.hardware || {};
    var instructions = Array.isArray(isa.instructions) ? isa.instructions : [];
    var prefixes = Array.isArray(isa.prefixes) ? isa.prefixes : [];
    var fieldMap = buildFieldMap(isa);

    // Precompute instruction layouts
    var instEntries = [];
    for (var i = 0; i < instructions.length; i++) {
      if (!instructions[i]) continue;
      var lay = getLayout(isa, instructions[i], fieldMap);
      instEntries.push({
        inst: instructions[i],
        layout: lay,
        specificity: popcountBigInt(lay.fixedMaskBigInt),
        opcode: parseNum(instructions[i].opcode, null),
        subOpcode: (instructions[i].subOpcode !== null && instructions[i].subOpcode !== undefined && instructions[i].subOpcode !== '')
          ? parseNum(instructions[i].subOpcode, null)
          : null
      });
    }

    var items = [];
    var errors = [];

    if (mode === 'fixed') {
      var instWidth = parseNum(hw.instructionWidth, 32);
      var wordBytes = Math.ceil(instWidth / 8);

      for (var offset = 0; offset < bytes.length; offset += wordBytes) {
        if (offset + wordBytes > bytes.length) {
          errors.push({
            offset: offset,
            error: 'Truncated fixed instruction at offset 0x' + offset.toString(16).toUpperCase() +
              ' (need ' + wordBytes + ' bytes, have ' + (bytes.length - offset) + ')'
          });
          break;
        }
        var slice = bytes.slice(offset, offset + wordBytes);
        var word = 0n;
        if (endianness === 'big') {
          for (var b = 0; b < wordBytes; b++) {
            word = (word << 8n) | BigInt(slice[b]);
          }
        } else {
          for (var l = wordBytes - 1; l >= 0; l--) {
            word = (word << 8n) | BigInt(slice[l]);
          }
        }

        // Match instruction with highest fixedMask specificity
        var best = null;
        for (var e = 0; e < instEntries.length; e++) {
          var ent = instEntries[e];
          var mask = ent.layout.fixedMaskBigInt;
          if (mask === 0n) continue;
          if ((word & mask) === (ent.layout.fixedValueBigInt & mask)) {
            if (!best || ent.specificity > best.specificity) {
              best = ent;
            }
          }
        }

        if (!best) {
          errors.push({
            offset: offset,
            error: 'Unknown instruction word 0x' + word.toString(16).toUpperCase().padStart(Math.ceil(instWidth / 4), '0') +
              ' at offset 0x' + offset.toString(16).toUpperCase()
          });
          items.push({
            offset: offset,
            length: wordBytes,
            rawHex: slice.map(toHexByte).join(' '),
            mnemonic: '???',
            asm: '.word 0x' + word.toString(16).toUpperCase().padStart(Math.ceil(instWidth / 4), '0'),
            rtl: '',
            instructionId: null,
            fields: [],
            segments: []
          });
          continue;
        }

        var segValues = Object.create(null);
        var outSegments = [];
        for (var s = 0; s < best.layout.segments.length; s++) {
          var seg = best.layout.segments[s];
          var segMask = (1n << BigInt(seg.bits)) - 1n;
          var segVal = (word >> BigInt(seg.lsb)) & segMask;
          segValues[seg.index] = segVal;
          outSegments.push({
            label: seg.label,
            fieldCode: seg.fieldCode,
            kind: seg.kind,
            bits: seg.bits,
            msb: seg.msb,
            lsb: seg.lsb,
            rawValue: Number(segVal),
            bitStr: toBinStr(segVal, seg.bits),
            hexStr: toHexStr(segVal, seg.bits)
          });
        }
        outSegments.sort(function (a, b) { return (b.msb || 0) - (a.msb || 0); });

        var opSpecs = buildOperandSpecs(best.layout, best.inst);
        var decodedFields = [];
        var byName = Object.create(null);
        for (var oi = 0; oi < opSpecs.length; oi++) {
          var sp = opSpecs[oi];
          var valBig = reconstructOperandValue(sp, segValues, 'fixed');
          var formatted = formatOperandValue(isa, sp, valBig);
          var keyName = sp.templateName || sp.name;
          byName[keyName] = formatted;
          byName[sp.name] = formatted;
          if (sp.fieldCode) byName[sp.fieldCode] = formatted;
          decodedFields.push({
            label: sp.name,
            kind: sp.kind,
            value: Number(valBig),
            formatted: formatted
          });
        }

        items.push({
          offset: offset,
          length: wordBytes,
          rawHex: slice.map(toHexByte).join(' '),
          mnemonic: best.inst.mnemonic,
          asm: formatDecodedAsm(best.inst, opSpecs, byName, []),
          rtl: best.inst.rtl || '',
          instructionId: best.inst.id,
          fields: decodedFields,
          segments: outSegments
        });
      }
    } else {
      // Variable mode decoding
      var pos = 0;
      while (pos < bytes.length) {
        var instStart = pos;
        var activePrefixes = [];
        var rexFieldExtensions = Object.create(null); // fieldCodeUpper -> extraValue (e.g. 16)
        var nonRexPrefixNames = [];
        var prefixSegments = [];

        // Scan up to 4 prefix bytes
        for (var pTry = 0; pTry < 4 && pos < bytes.length; pTry++) {
          var curB = bytes[pos];
          var matchedPfx = null;
          for (var pi = 0; pi < prefixes.length; pi++) {
            var pfx = prefixes[pi];
            if (!pfx) continue;
            var pb = parseNum(pfx.byteValue, null);
            if (pb === null) continue;
            var isRex = String(pfx.kind || '').toLowerCase() === 'rex';
            var pMask = (pfx.byteMask !== undefined && pfx.byteMask !== null)
              ? (parseNum(pfx.byteMask, 0xFF) & 0xFF)
              : ((isRex && (pb & 0x0F) === 0) ? 0xF0 : 0xFF);
            if ((curB & pMask) === (pb & pMask)) {
              matchedPfx = pfx;
              break;
            }
          }
          if (!matchedPfx) break;

          activePrefixes.push({ prefix: matchedPfx, byteVal: curB });
          prefixSegments.push({
            label: matchedPfx.name || 'PFX',
            fieldCode: matchedPfx.name || 'PFX',
            kind: 'prefix',
            bits: 8,
            rawValue: curB,
            bitStr: toBinStr(BigInt(curB), 8),
            hexStr: toHexStr(BigInt(curB), 8)
          });

          if (String(matchedPfx.kind || '').toLowerCase() === 'rex') {
            var extFields = Array.isArray(matchedPfx.extendsFields) ? matchedPfx.extendsFields : [];
            var pbRex = parseNum(matchedPfx.byteValue, 0xE0) & 0xFF;
            if ((pbRex & 0x0F) === 0) {
              for (var ef = 0; ef < extFields.length; ef++) {
                var maskBit = getRexBitMaskForPosition(matchedPfx, ef);
                if (curB & maskBit) {
                  rexFieldExtensions[String(extFields[ef]).toUpperCase()] = true;
                }
              }
            } else {
              for (var ef2 = 0; ef2 < extFields.length; ef2++) {
                rexFieldExtensions[String(extFields[ef2]).toUpperCase()] = true;
              }
            }
          } else {
            nonRexPrefixNames.push(matchedPfx.name || matchedPfx.id || 'PFX');
          }
          pos += 1;
        }

        if (pos >= bytes.length) {
          errors.push({
            offset: instStart,
            error: 'Dangling prefix byte(s) without instruction opcode at offset 0x' + instStart.toString(16).toUpperCase()
          });
          break;
        }

        var opcByte = bytes[pos];
        var candidates = [];
        for (var ci = 0; ci < instEntries.length; ci++) {
          if (instEntries[ci].opcode === opcByte) {
            var ds = instEntries[ci].inst.decodeSpace;
            if (!ds || ds === 'primary') {
              candidates.push(instEntries[ci]);
            }
          }
        }

        var matchedEntry = null;
        if (candidates.length === 1 && candidates[0].subOpcode === null) {
          matchedEntry = candidates[0];
        } else if (candidates.length > 0) {
          for (var c2 = 0; c2 < candidates.length; c2++) {
            var cand = candidates[c2];
            var sopSeg = null;
            for (var ss = 0; ss < cand.layout.segments.length; ss++) {
              if (cand.layout.segments[ss].kind === 'sub_opcode') {
                sopSeg = cand.layout.segments[ss];
                break;
              }
            }
            if (sopSeg) {
              var neededBytes = Math.ceil((sopSeg.bitOffset + sopSeg.bits) / 8);
              if (pos + neededBytes <= bytes.length) {
                var extractedSop = Number(unpackVariableSegment(bytes, pos, sopSeg.bitOffset, sopSeg.bits, endianness));
                if (cand.subOpcode === extractedSop) {
                  matchedEntry = cand;
                  break;
                }
              }
            } else if (cand.subOpcode === null) {
              matchedEntry = cand;
              break;
            }
          }
        }

        if (!matchedEntry) {
          errors.push({
            offset: instStart,
            error: 'Unknown opcode 0x' + toHexByte(opcByte) + ' at offset 0x' + instStart.toString(16).toUpperCase()
          });
          items.push({
            offset: instStart,
            length: (pos - instStart) + 1,
            rawHex: bytes.slice(instStart, pos + 1).map(toHexByte).join(' '),
            mnemonic: '???',
            asm: '.byte 0x' + toHexByte(opcByte),
            rtl: '',
            instructionId: null,
            fields: [],
            segments: prefixSegments
          });
          pos += 1;
          continue;
        }

        var bodyLen = matchedEntry.layout.totalBytes;
        if (pos + bodyLen > bytes.length) {
          errors.push({
            offset: instStart,
            error: 'Truncated instruction "' + matchedEntry.inst.mnemonic + '" at offset 0x' +
              instStart.toString(16).toUpperCase() + ' (need ' + bodyLen + ' body bytes, have ' + (bytes.length - pos) + ')'
          });
          break;
        }

        var vSegValues = Object.create(null);
        var vOutSegments = prefixSegments.slice();
        for (var vs = 0; vs < matchedEntry.layout.segments.length; vs++) {
          var vSeg = matchedEntry.layout.segments[vs];
          var rawVal = unpackVariableSegment(bytes, pos, vSeg.bitOffset, vSeg.bits, endianness);
          var effectiveVal = rawVal;
          if (vSeg.kind === 'reg') {
            var fcKey = String(vSeg.fieldCode || vSeg.label || '').toUpperCase();
            if (rexFieldExtensions[fcKey]) {
              effectiveVal = rawVal | (1n << BigInt(vSeg.bits));
            }
          }
          vSegValues[vSeg.index] = effectiveVal;
          vOutSegments.push({
            label: vSeg.label,
            fieldCode: vSeg.fieldCode,
            kind: vSeg.kind,
            bits: vSeg.bits,
            rawValue: Number(rawVal),
            extendedValue: Number(effectiveVal),
            bitStr: toBinStr(rawVal, vSeg.bits),
            hexStr: toHexStr(rawVal, vSeg.bits)
          });
        }

        var vOpSpecs = buildOperandSpecs(matchedEntry.layout, matchedEntry.inst);
        var vDecodedFields = [];
        var vByName = Object.create(null);
        for (var voi = 0; voi < vOpSpecs.length; voi++) {
          var vSp = vOpSpecs[voi];
          var vValBig = reconstructOperandValue(vSp, vSegValues, 'variable');
          var vFormatted = formatOperandValue(isa, vSp, vValBig);
          var vKeyName = vSp.templateName || vSp.name;
          vByName[vKeyName] = vFormatted;
          vByName[vSp.name] = vFormatted;
          if (vSp.fieldCode) vByName[vSp.fieldCode] = vFormatted;
          vDecodedFields.push({
            label: vSp.name,
            kind: vSp.kind,
            value: Number(vValBig),
            formatted: vFormatted
          });
        }

        var totalLen = (pos - instStart) + bodyLen;
        items.push({
          offset: instStart,
          length: totalLen,
          rawHex: bytes.slice(instStart, instStart + totalLen).map(toHexByte).join(' '),
          mnemonic: matchedEntry.inst.mnemonic,
          asm: formatDecodedAsm(matchedEntry.inst, vOpSpecs, vByName, nonRexPrefixNames),
          rtl: matchedEntry.inst.rtl || '',
          instructionId: matchedEntry.inst.id,
          prefixesUsed: activePrefixes.map(function (p) { return p.prefix.name || p.prefix.id; }),
          fields: vDecodedFields,
          segments: vOutSegments
        });

        pos += bodyLen;
      }
    }

    return {
      ok: errors.length === 0,
      items: items,
      errors: errors
    };
  }

  var Codec = {
    assembleLine: assembleLine,
    assembleProgram: assembleProgram,
    disassembleBytes: disassembleBytes
  };

  ISAStudio.Codec = Codec;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = Codec;
  }
})(typeof window !== 'undefined' ? window : globalThis);
