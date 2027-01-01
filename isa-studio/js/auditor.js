/**
 * ISA Studio - Rule Auditor & Opcode Matrix Engine
 * Zero-build vanilla JS (browser global + Node CommonJS).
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
      } catch (_) {
        // Fallback to local helpers when schema.js is not loaded yet
      }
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

  function parseBigIntValue(val, fallback) {
    if (val === null || val === undefined || val === '') return fallback;
    if (typeof val === 'bigint') return val;
    if (typeof val === 'number') {
      if (!Number.isFinite(val)) return fallback;
      return BigInt(Math.trunc(val));
    }
    var s = String(val).trim();
    if (!s) return fallback;
    try {
      if (/^[+-]?0x[0-9a-f]+$/i.test(s)) {
        var negHex = s[0] === '-';
        var hexBody = s.replace(/^[+-]?/, '');
        return negHex ? -BigInt(hexBody) : BigInt(hexBody);
      }
      if (/^[+-]?0b[01]+$/i.test(s)) {
        var negBin = s[0] === '-';
        var binBody = s.replace(/^[+-]?/, '');
        return negBin ? -BigInt(binBody) : BigInt(binBody);
      }
      if (/^[01]+$/.test(s) && s.length > 1 && fallback === 'bin') {
        return BigInt('0b' + s);
      }
      return BigInt(s);
    } catch (_) {
      var num = parseNum(s, null);
      return num === null ? fallback : BigInt(Math.trunc(num));
    }
  }

  function parseFixedBitsLiteral(raw, bits) {
    if (raw === null || raw === undefined || raw === '') return null;
    if (typeof raw === 'bigint') return raw;
    if (typeof raw === 'number') return Number.isFinite(raw) ? BigInt(Math.trunc(raw)) : null;
    var s = String(raw).trim();
    if (!s) return null;
    if (/^0x[0-9a-f]+$/i.test(s)) return BigInt(s);
    if (/^0b[01]+$/i.test(s)) return BigInt(s);
    // Pure bitstring like "000" or "0100000" matching slot width (or containing leading zero)
    if (/^[01]+$/.test(s) && (s.length === bits || (s.length > 1 && s[0] === '0'))) {
      return BigInt('0b' + s);
    }
    if (/^\d+$/.test(s)) return BigInt(s);
    return null;
  }

  function formatHex(num, digits) {
    var Schema = getSchema();
    if (Schema && typeof Schema.formatHex === 'function') {
      return Schema.formatHex(num, digits);
    }
    var n = typeof num === 'bigint' ? num : BigInt(Math.max(0, Math.trunc(Number(num) || 0)));
    var str = n.toString(16).toUpperCase();
    var pad = digits || 2;
    while (str.length < pad) str = '0' + str;
    return '0x' + str;
  }

  function buildFieldMap(isa) {
    var map = Object.create(null);
    var fields = Array.isArray(isa.fields) ? isa.fields : [];
    for (var i = 0; i < fields.length; i++) {
      var f = fields[i];
      if (f && f.code) {
        map[String(f.code).toUpperCase()] = f;
        map[String(f.code)] = f;
      }
    }
    return map;
  }

  function findFormat(isa, formatId) {
    var formats = Array.isArray(isa.formats) ? isa.formats : [];
    for (var i = 0; i < formats.length; i++) {
      if (formats[i] && formats[i].id === formatId) return formats[i];
    }
    return null;
  }

  function getSlots(isa, inst) {
    var Schema = getSchema();
    if (Schema && typeof Schema.getInstructionSlots === 'function') {
      return Schema.getInstructionSlots(isa, inst) || [];
    }
    if (Array.isArray(inst.customSlots) && inst.customSlots.length > 0) {
      return inst.customSlots;
    }
    var fmt = findFormat(isa, inst.formatId);
    return fmt && Array.isArray(fmt.slots) ? fmt.slots : [];
  }

  function resolveSlotMeta(slot, fieldMap, mode) {
    var code = slot.fieldCode !== undefined && slot.fieldCode !== null ? String(slot.fieldCode) : '';
    var field = fieldMap[code] || fieldMap[code.toUpperCase()] || null;
    var kind = slot.kind || (field ? field.kind : null);
    if (!kind) {
      var uc = code.toUpperCase();
      if (uc === 'OPC' || uc === 'OPCODE') kind = 'opcode';
      else if (uc === 'SOP' || uc === 'SUB_OPCODE' || uc === 'SUBOPC') kind = 'sub_opcode';
      else if (uc === 'CONST' || /^0x[0-9a-f]+$/i.test(code) || /^0b[01]+$/i.test(code)) kind = 'const';
      else if (uc === 'PAD' || uc === 'ZERO') kind = 'pad';
      else kind = 'const';
    }
    var bits = 0;
    var msb = null;
    var lsb = null;
    if (mode === 'fixed') {
      msb = parseNum(slot.msb, NaN);
      lsb = parseNum(slot.lsb, NaN);
      if (Number.isFinite(msb) && Number.isFinite(lsb)) {
        bits = msb - lsb + 1;
      } else if (slot.bits !== undefined && slot.bits !== null) {
        bits = parseNum(slot.bits, 0);
      } else if (field) {
        bits = parseNum(field.bits, 0);
      }
    } else {
      if (slot.bits !== undefined && slot.bits !== null && parseNum(slot.bits, 0) > 0) {
        bits = parseNum(slot.bits, 0);
      } else if (field && parseNum(field.bits, 0) > 0) {
        bits = parseNum(field.bits, 0);
      } else if (/^0x[0-9a-f]+$/i.test(code)) {
        bits = (code.length - 2) * 4;
      } else if (/^0b[01]+$/i.test(code)) {
        bits = code.length - 2;
      }
    }
    var fixedValue = slot.fixedValue !== undefined && slot.fixedValue !== null && slot.fixedValue !== ''
      ? slot.fixedValue
      : (field && field.defaultValue !== undefined && field.defaultValue !== null && field.defaultValue !== '' && (kind === 'const' || kind === 'pad')
          ? field.defaultValue
          : (/^0x[0-9a-f]+$/i.test(code) || /^0b[01]+$/i.test(code) ? code : null));
    return {
      fieldCode: code,
      label: slot.label || (field ? field.code : code) || 'slot',
      kind: kind,
      bits: bits,
      msb: msb,
      lsb: lsb,
      fixedValue: fixedValue,
      bankId: slot.bankId || (field ? field.bankId : null)
    };
  }

  function computeLayout(isa, inst, fieldMap) {
    var Schema = getSchema();
    var mode = (isa.meta && isa.meta.encodingMode) || 'fixed';
    var slots = getSlots(isa, inst);
    var layout = null;
    if (Schema && typeof Schema.computeInstructionLayout === 'function') {
      try {
        layout = Schema.computeInstructionLayout(isa, inst);
      } catch (_) {
        layout = null;
      }
    }

    // Build / augment segments and ensure accurate fixedMaskBigInt / fixedValueBigInt
    var segments = [];
    if (layout && Array.isArray(layout.segments) && layout.segments.length > 0) {
      segments = layout.segments;
    } else {
      var bitOffset = 0;
      for (var i = 0; i < slots.length; i++) {
        var meta = resolveSlotMeta(slots[i], fieldMap, mode);
        segments.push({
          index: i,
          fieldCode: meta.fieldCode,
          label: meta.label,
          kind: meta.kind,
          bits: meta.bits,
          msb: meta.msb,
          lsb: meta.lsb,
          bitOffset: mode === 'fixed' ? (Number.isFinite(meta.lsb) ? meta.lsb : 0) : bitOffset,
          byteOffset: Math.floor(bitOffset / 8),
          fixedValue: meta.fixedValue,
          bankId: meta.bankId
        });
        bitOffset += Math.max(0, meta.bits);
      }
    }

    var totalBits = 0;
    for (var s = 0; s < segments.length; s++) {
      totalBits += Math.max(0, Number(segments[s].bits) || 0);
    }

    var fixedMask = 0n;
    var fixedVal = 0n;
    var hasFixedMaskFromSchema = layout && typeof layout.fixedMaskBigInt === 'bigint' && typeof layout.fixedValueBigInt === 'bigint';

    if (mode === 'fixed') {
      if (hasFixedMaskFromSchema && layout.fixedMaskBigInt !== 0n) {
        fixedMask = layout.fixedMaskBigInt;
        fixedVal = layout.fixedValueBigInt;
      } else {
        var fixedBitsMap = (inst && inst.fixedBits && typeof inst.fixedBits === 'object') ? inst.fixedBits : {};
        for (var k = 0; k < segments.length; k++) {
          var seg = segments[k];
          var lsb = Number(seg.lsb);
          var bits = Number(seg.bits);
          if (!Number.isFinite(lsb) || !Number.isFinite(bits) || bits <= 0 || lsb < 0) continue;
          var valBig = null;
          var fVal = null;
          if (Object.prototype.hasOwnProperty.call(fixedBitsMap, String(k))) {
            fVal = fixedBitsMap[String(k)];
          } else if (seg.fieldCode && Object.prototype.hasOwnProperty.call(fixedBitsMap, seg.fieldCode)) {
            fVal = fixedBitsMap[seg.fieldCode];
          } else if (seg.label && Object.prototype.hasOwnProperty.call(fixedBitsMap, seg.label)) {
            fVal = fixedBitsMap[seg.label];
          }

          if (fVal !== null && fVal !== undefined && fVal !== '') {
            valBig = parseFixedBitsLiteral(fVal, bits);
          } else if (seg.kind === 'opcode' && inst.opcode !== null && inst.opcode !== undefined && inst.opcode !== '') {
            valBig = parseFixedBitsLiteral(inst.opcode, bits);
          } else if (seg.kind === 'sub_opcode' && inst.subOpcode !== null && inst.subOpcode !== undefined && inst.subOpcode !== '') {
            valBig = parseFixedBitsLiteral(inst.subOpcode, bits);
          } else if (seg.fixedValue !== null && seg.fixedValue !== undefined && seg.fixedValue !== '') {
            valBig = parseFixedBitsLiteral(seg.fixedValue, bits);
          } else if (seg.kind === 'pad') {
            valBig = 0n;
          }

          if (valBig !== null) {
            var segMask = (1n << BigInt(bits)) - 1n;
            fixedMask |= (segMask << BigInt(lsb));
            fixedVal |= ((valBig & segMask) << BigInt(lsb));
          }
        }
      }
    }

    return {
      mode: mode,
      slots: slots,
      segments: segments,
      totalBits: totalBits,
      totalBytes: Math.ceil(totalBits / 8),
      aligned: totalBits > 0 && totalBits % 8 === 0,
      fixedMaskBigInt: fixedMask,
      fixedValueBigInt: fixedVal
    };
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

  function getBankCapacity(bank) {
    if (!bank || !Array.isArray(bank.registers) || bank.registers.length === 0) return 0;
    var maxIdx = -1;
    for (var i = 0; i < bank.registers.length; i++) {
      var idx = parseNum(bank.registers[i].index, i);
      if (idx > maxIdx) maxIdx = idx;
    }
    return Math.max(bank.registers.length, maxIdx + 1);
  }

  function formatBitRanges(bitsArray) {
    if (!bitsArray || bitsArray.length === 0) return '';
    var sorted = bitsArray.slice().sort(function (a, b) { return b - a; });
    var ranges = [];
    var start = sorted[0];
    var prev = sorted[0];
    for (var i = 1; i < sorted.length; i++) {
      if (sorted[i] === prev - 1) {
        prev = sorted[i];
      } else {
        ranges.push(start === prev ? '[' + start + ']' : '[' + start + ':' + prev + ']');
        start = sorted[i];
        prev = sorted[i];
      }
    }
    ranges.push(start === prev ? '[' + start + ']' : '[' + start + ':' + prev + ']');
    return ranges.join(', ');
  }

  function checkFixedSlots(slots, instWidth, fieldMap, labelZh, labelEn, targetType, targetId, pushIssue) {
    if (!slots || slots.length === 0) {
      pushIssue(
        'error',
        'EMPTY_FORMAT',
        labelZh + ' 未定义任何位字段槽位。',
        labelEn + ' has no bit-field slots defined.',
        targetType,
        targetId
      );
      return;
    }

    var occupied = new Array(instWidth);
    for (var b = 0; b < instWidth; b++) occupied[b] = null;

    var totalBits = 0;
    var overlapReported = Object.create(null);

    for (var i = 0; i < slots.length; i++) {
      var meta = resolveSlotMeta(slots[i], fieldMap, 'fixed');
      var msb = meta.msb;
      var lsb = meta.lsb;
      var slotName = meta.label || meta.fieldCode || ('slot#' + i);

      if (!Number.isFinite(msb) || !Number.isFinite(lsb) || lsb < 0 || msb < lsb || msb >= instWidth) {
        pushIssue(
          'error',
          'BIT_OUT_OF_RANGE',
          labelZh + ' 字段 "' + slotName + '" 位范围 [' + msb + ':' + lsb + '] 越界（有效范围 [0..' + (instWidth - 1) + ']）。',
          labelEn + ' slot "' + slotName + '" bit range [' + msb + ':' + lsb + '] is out of range [0..' + (instWidth - 1) + '].',
          targetType,
          targetId
        );
        if (Number.isFinite(msb) && Number.isFinite(lsb) && msb >= lsb) {
          totalBits += (msb - lsb + 1);
          var loClamp = Math.max(0, lsb);
          var hiClamp = Math.min(instWidth - 1, msb);
          for (var cbit = loClamp; cbit <= hiClamp; cbit++) {
            if (occupied[cbit] !== null) {
              var ckey = occupied[cbit] + '::' + slotName;
              if (!overlapReported[ckey]) {
                overlapReported[ckey] = true;
                pushIssue(
                  'error',
                  'BIT_OVERLAP',
                  labelZh + ' 字段 "' + occupied[cbit] + '" 与 "' + slotName + '" 在位 ' + cbit + ' 发生重叠。',
                  labelEn + ' slots "' + occupied[cbit] + '" and "' + slotName + '" overlap at bit ' + cbit + '.',
                  targetType,
                  targetId
                );
              }
            } else {
              occupied[cbit] = slotName;
            }
          }
        }
        continue;
      }

      totalBits += (msb - lsb + 1);
      for (var bit = lsb; bit <= msb; bit++) {
        if (occupied[bit] !== null) {
          var key = occupied[bit] + '::' + slotName;
          if (!overlapReported[key]) {
            overlapReported[key] = true;
            pushIssue(
              'error',
              'BIT_OVERLAP',
              labelZh + ' 字段 "' + occupied[bit] + '" 与 "' + slotName + '" 在位 ' + bit + ' 发生重叠。',
              labelEn + ' slots "' + occupied[bit] + '" and "' + slotName + '" overlap at bit ' + bit + '.',
              targetType,
              targetId
            );
          }
        } else {
          occupied[bit] = slotName;
        }
      }
    }

    if (totalBits !== instWidth) {
      pushIssue(
        'error',
        'FIXED_WIDTH_MISMATCH',
        labelZh + ' 总位宽为 ' + totalBits + ' 位，与固定指令字长 ' + instWidth + ' 位不匹配。',
        labelEn + ' total width is ' + totalBits + ' bits, expected ' + instWidth + ' bits.',
        targetType,
        targetId
      );
    }

    var gapBits = [];
    for (var g = 0; g < instWidth; g++) {
      if (occupied[g] === null) gapBits.push(g);
    }
    if (gapBits.length > 0) {
      var rangeStr = formatBitRanges(gapBits);
      pushIssue(
        totalBits === instWidth ? 'error' : 'warning',
        'BIT_GAP',
        labelZh + ' 存在未覆盖的空洞位 ' + rangeStr + '（共 ' + gapBits.length + ' 位）。',
        labelEn + ' has uncovered gap bits ' + rangeStr + ' (' + gapBits.length + ' bits).',
        targetType,
        targetId
      );
    }
  }

  function checkVariableSlots(slots, hw, fieldMap, labelZh, labelEn, targetType, targetId, pushIssue) {
    if (!slots || slots.length === 0) {
      pushIssue(
        'error',
        'EMPTY_FORMAT',
        labelZh + ' 未定义任何编码字段槽位。',
        labelEn + ' has no encoding slots defined.',
        targetType,
        targetId
      );
      return;
    }

    var totalBits = 0;
    for (var i = 0; i < slots.length; i++) {
      var meta = resolveSlotMeta(slots[i], fieldMap, 'variable');
      if (meta.bits <= 0) {
        pushIssue(
          'error',
          'INVALID_SLOT_WIDTH',
          labelZh + ' 字段 "' + meta.label + '" 位宽无效（' + meta.bits + ' 位）。',
          labelEn + ' slot "' + meta.label + '" has invalid width (' + meta.bits + ' bits).',
          targetType,
          targetId
        );
      } else {
        totalBits += meta.bits;
      }
    }

    if (totalBits % 8 !== 0) {
      pushIssue(
        'error',
        'VAR_NOT_BYTE_ALIGNED',
        labelZh + ' 总位宽为 ' + totalBits + ' 位，不是 8 位字节对齐（缺少 ' + (8 - (totalBits % 8)) + ' 位填充）。',
        labelEn + ' total width is ' + totalBits + ' bits, not a multiple of 8 (nibble/bit misalignment).',
        targetType,
        targetId
      );
    }

    var totalBytes = Math.ceil(totalBits / 8);
    var maxBytes = parseNum(hw.maxInstructionBytes, 16);
    if (maxBytes > 0 && totalBytes > maxBytes) {
      pushIssue(
        'warning',
        'VAR_EXCEEDS_MAX_BYTES',
        labelZh + ' 长度 ' + totalBytes + ' 字节超过最大指令长度限制 ' + maxBytes + ' 字节。',
        labelEn + ' length (' + totalBytes + ' B) exceeds maxInstructionBytes (' + maxBytes + ' B).',
        targetType,
        targetId
      );
    }
    var alignBytes = parseNum(hw.instructionAlignBytes, 1);
    if (alignBytes > 1 && totalBytes % alignBytes !== 0) {
      pushIssue(
        'warning',
        'VAR_ALIGNMENT_MISMATCH',
        labelZh + ' 长度 ' + totalBytes + ' 字节未按 ' + alignBytes + ' 字节对齐。',
        labelEn + ' length (' + totalBytes + ' B) is not a multiple of instructionAlignBytes (' + alignBytes + ' B).',
        targetType,
        targetId
      );
    }
  }

  function audit(rawIsa) {
    var Schema = getSchema();
    var isa = (Schema && typeof Schema.normalizeISA === 'function')
      ? Schema.normalizeISA(rawIsa)
      : (rawIsa || {});

    var meta = isa.meta || {};
    var hw = isa.hardware || {};
    var mode = meta.encodingMode === 'variable' ? 'variable' : 'fixed';
    var dataWidth = parseNum(hw.dataWidth, 32);
    var addressWidth = parseNum(hw.addressWidth, 32);
    var instWidth = parseNum(hw.instructionWidth, 32);
    var opcodeBits = Math.max(1, Math.min(8, parseNum(hw.opcodeBits, mode === 'variable' ? 8 : 7)));

    var formats = Array.isArray(isa.formats) ? isa.formats : [];
    var instructions = Array.isArray(isa.instructions) ? isa.instructions : [];
    var prefixes = Array.isArray(isa.prefixes) ? isa.prefixes : [];
    var flags = Array.isArray(isa.flags) ? isa.flags : [];
    var memoryMap = Array.isArray(isa.memoryMap) ? isa.memoryMap : [];
    var ioPorts = Array.isArray(isa.ioPorts) ? isa.ioPorts : [];
    var registerBanks = Array.isArray(isa.registerBanks) ? isa.registerBanks : [];

    var fieldMap = buildFieldMap(isa);

    var errors = [];
    var warnings = [];
    var info = [];
    var seqCounter = 0;

    function pushIssue(severity, code, message, messageEn, targetType, targetId) {
      seqCounter += 1;
      var issue = {
        id: 'aud_' + severity + '_' + seqCounter,
        severity: severity,
        code: code,
        message: message,
        messageEn: messageEn,
        targetType: targetType || 'hardware',
        targetId: targetId !== undefined ? targetId : null
      };
      if (severity === 'error') errors.push(issue);
      else if (severity === 'warning') warnings.push(issue);
      else info.push(issue);
      return issue;
    }

    // Hardware sanity checks
    if (dataWidth <= 0 || dataWidth > 128) {
      pushIssue(
        'error',
        'INVALID_DATA_WIDTH',
        '数据位宽 ' + dataWidth + ' 无效（应在 1..128 之间）。',
        'Invalid dataWidth ' + dataWidth + ' (must be in 1..128).',
        'hardware',
        'dataWidth'
      );
    }
    if (addressWidth <= 0 || addressWidth > 64) {
      pushIssue(
        'error',
        'INVALID_ADDR_WIDTH',
        '地址总线位宽 ' + addressWidth + ' 无效（应在 1..64 之间）。',
        'Invalid addressWidth ' + addressWidth + ' (must be in 1..64).',
        'hardware',
        'addressWidth'
      );
    }
    if (mode === 'fixed' && (instWidth <= 0 || instWidth > 128)) {
      pushIssue(
        'error',
        'INVALID_INST_WIDTH',
        '固定指令字长 ' + instWidth + ' 无效（应在 1..128 之间）。',
        'Invalid fixed instructionWidth ' + instWidth + ' (must be in 1..128).',
        'hardware',
        'instructionWidth'
      );
    }

    // (a) & (b) Format template checks
    for (var fi = 0; fi < formats.length; fi++) {
      var fmt = formats[fi];
      if (!fmt) continue;
      var fmtName = fmt.name || fmt.id || ('Format #' + (fi + 1));
      if (mode === 'fixed') {
        checkFixedSlots(
          fmt.slots,
          instWidth,
          fieldMap,
          '格式模板 "' + fmtName + '"',
          'Format "' + fmtName + '"',
          'format',
          fmt.id || fmtName,
          pushIssue
        );
      } else {
        checkVariableSlots(
          fmt.slots,
          hw,
          fieldMap,
          '格式模板 "' + fmtName + '"',
          'Format "' + fmtName + '"',
          'format',
          fmt.id || fmtName,
          pushIssue
        );
      }
    }

    // Precompute instruction layouts & check (a), (b), (d), (h)
    var layouts = [];
    var seenMnemonics = Object.create(null);
    var conflictingInstIds = Object.create(null);

    for (var ii = 0; ii < instructions.length; ii++) {
      var inst = instructions[ii];
      if (!inst) {
        layouts.push(null);
        continue;
      }
      var mnem = String(inst.mnemonic || '').trim();
      var mnemKey = mnem.toUpperCase();
      var instId = inst.id || ('inst_' + ii);

      // (h) Duplicate or empty mnemonics
      if (!mnem) {
        pushIssue(
          'error',
          'EMPTY_MNEMONIC',
          '第 ' + (ii + 1) + ' 条指令缺少助记符 (mnemonic)。',
          'Instruction #' + (ii + 1) + ' has an empty mnemonic.',
          'instruction',
          instId
        );
      } else if (seenMnemonics[mnemKey]) {
        pushIssue(
          'error',
          'DUPLICATE_MNEMONIC',
          '指令助记符 "' + mnem + '" 重复定义。',
          'Duplicate instruction mnemonic "' + mnem + '".',
          'instruction',
          instId
        );
      } else {
        seenMnemonics[mnemKey] = instId;
      }

      var layout = computeLayout(isa, inst, fieldMap);
      layouts.push(layout);

      // Layout width / alignment / overlap checks on instruction
      if (mode === 'fixed') {
        checkFixedSlots(
          layout.slots,
          instWidth,
          fieldMap,
          '指令 "' + (mnem || instId) + '"',
          'Instruction "' + (mnem || instId) + '"',
          'instruction',
          instId,
          pushIssue
        );
      } else {
        checkVariableSlots(
          layout.slots,
          hw,
          fieldMap,
          '指令 "' + (mnem || instId) + '"',
          'Instruction "' + (mnem || instId) + '"',
          'instruction',
          instId,
          pushIssue
        );
      }

      // (d) Register field width vs bank capacity
      var allowedPfx = Array.isArray(inst.allowedPrefixes) ? inst.allowedPrefixes : [];
      var allowedPfxSet = Object.create(null);
      for (var ap = 0; ap < allowedPfx.length; ap++) {
        if (allowedPfx[ap] !== null && allowedPfx[ap] !== undefined) {
          allowedPfxSet[String(allowedPfx[ap]).toUpperCase()] = true;
        }
      }

      for (var si = 0; si < layout.segments.length; si++) {
        var seg = layout.segments[si];
        if (seg.kind !== 'reg') continue;
        var bank = findBank(isa, seg.bankId);
        if (!bank) continue;
        var capacity = getBankCapacity(bank);
        var fieldMax = Math.pow(2, Math.max(0, seg.bits));
        if (capacity > fieldMax) {
          var coveredByRex = false;
          for (var pi = 0; pi < prefixes.length; pi++) {
            var pfx = prefixes[pi];
            if (!pfx || String(pfx.kind || '').toLowerCase() !== 'rex') continue;
            var pIdUpper = String(pfx.id || '').toUpperCase();
            var pNameUpper = String(pfx.name || '').toUpperCase();
            if (!allowedPfxSet[pIdUpper] && !allowedPfxSet[pNameUpper]) continue;
            var extFields = Array.isArray(pfx.extendsFields) ? pfx.extendsFields : [];
            var matchesField = false;
            for (var ef = 0; ef < extFields.length; ef++) {
              if (String(extFields[ef]).toUpperCase() === String(seg.fieldCode || seg.label || '').toUpperCase()) {
                matchesField = true;
                break;
              }
            }
            if (!matchesField) continue;
            var extraBits = Math.max(1, parseNum(pfx.extraBits, 1));
            if (Math.pow(2, seg.bits + extraBits) >= capacity) {
              coveredByRex = true;
              break;
            }
          }
          if (!coveredByRex) {
            pushIssue(
              'warning',
              'REG_FIELD_OVERFLOW',
              '指令 "' + (mnem || instId) + '" 的寄存器字段 ' + (seg.fieldCode || seg.label) + ' 仅 ' + seg.bits + ' 位（可寻址 ' + fieldMax + ' 个），不足以覆盖寄存器组 "' + (bank.name || bank.kind) + '"（' + capacity + ' 个），且未允许足够的 REX 扩展前缀。',
              'Instruction "' + (mnem || instId) + '" register field ' + (seg.fieldCode || seg.label) + ' (' + seg.bits + ' bits, max ' + fieldMax + ') cannot address all ' + capacity + ' registers in bank "' + (bank.name || bank.kind) + '" without an allowed REX prefix.',
              'instruction',
              instId
            );
          }
        }
      }
    }

    // (c) Opcode / bit-mask collisions
    if (mode === 'fixed') {
      for (var a = 0; a < instructions.length; a++) {
        var instA = instructions[a];
        var layA = layouts[a];
        if (!instA || !layA || layA.slots.length === 0) continue;
        for (var b = a + 1; b < instructions.length; b++) {
          var instB = instructions[b];
          var layB = layouts[b];
          if (!instB || !layB || layB.slots.length === 0) continue;
          var commonMask = layA.fixedMaskBigInt & layB.fixedMaskBigInt;
          if ((layA.fixedValueBigInt & commonMask) === (layB.fixedValueBigInt & commonMask)) {
            conflictingInstIds[instA.id || ('inst_' + a)] = true;
            conflictingInstIds[instB.id || ('inst_' + b)] = true;
            pushIssue(
              'error',
              'FIXED_MASK_COLLISION',
              '固定编码位掩码冲突：指令 "' + instA.mnemonic + '" 与 "' + instB.mnemonic + '" 的固定位模式存在重叠，硬件译码器无法区分。',
              'Fixed bit-mask collision between "' + instA.mnemonic + '" and "' + instB.mnemonic + '": fixed bit patterns overlap.',
              'instruction',
              instB.id || ('inst_' + b)
            );
          }
        }
      }
    } else {
      // Variable mode: opcode + subOpcode collisions (scoped by decodeSpace), mixed SOP usage, prefix-opcode collisions
      var bySpaceOpcode = Object.create(null);
      var primaryByOpcode = Object.create(null);

      for (var vi = 0; vi < instructions.length; vi++) {
        var vInst = instructions[vi];
        var vLay = layouts[vi];
        if (!vInst || !vLay) continue;
        var opVal = parseNum(vInst.opcode, null);
        if (opVal === null || !Number.isFinite(opVal)) {
          pushIssue(
            'error',
            'MISSING_OPCODE',
            '变长指令 "' + (vInst.mnemonic || vInst.id) + '" 缺少主操作码 (opcode)。',
            'Variable-mode instruction "' + (vInst.mnemonic || vInst.id) + '" is missing primary opcode.',
            'instruction',
            vInst.id || ('inst_' + vi)
          );
          continue;
        }
        var hasSopSlot = false;
        for (var sIdx = 0; sIdx < vLay.segments.length; sIdx++) {
          if (vLay.segments[sIdx].kind === 'sub_opcode') {
            hasSopSlot = true;
            break;
          }
        }
        var subVal = (vInst.subOpcode !== null && vInst.subOpcode !== undefined && vInst.subOpcode !== '')
          ? parseNum(vInst.subOpcode, null)
          : null;
        var usesSop = hasSopSlot || subVal !== null;

        if (hasSopSlot && subVal === null) {
          pushIssue(
            'error',
            'MISSING_SUB_OPCODE',
            '指令 "' + vInst.mnemonic + '" 格式包含 SOP 槽位，但未设置 subOpcode 值。',
            'Instruction "' + vInst.mnemonic + '" has a SOP slot in its format but subOpcode is unset.',
            'instruction',
            vInst.id || ('inst_' + vi)
          );
        }

        var dSpace = (vInst.decodeSpace && String(vInst.decodeSpace).trim()) ? String(vInst.decodeSpace).trim() : 'primary';
        var spaceKey = dSpace + ':' + opVal;
        var rec = {
          inst: vInst,
          id: vInst.id || ('inst_' + vi),
          decodeSpace: dSpace,
          opcode: opVal,
          usesSop: usesSop,
          subOpcode: subVal
        };
        if (!bySpaceOpcode[spaceKey]) bySpaceOpcode[spaceKey] = [];
        bySpaceOpcode[spaceKey].push(rec);
        if (dSpace === 'primary') {
          if (!primaryByOpcode[opVal]) primaryByOpcode[opVal] = [];
          primaryByOpcode[opVal].push(rec);
        }
      }

      var spaceKeys = Object.keys(bySpaceOpcode);
      for (var ok = 0; ok < spaceKeys.length; ok++) {
        var group = bySpaceOpcode[spaceKeys[ok]];
        var opNum = group[0].opcode;
        var spaceTag = group[0].decodeSpace !== 'primary' ? (' [' + group[0].decodeSpace + ']') : '';
        var withSop = [];
        var withoutSop = [];
        for (var gIdx = 0; gIdx < group.length; gIdx++) {
          if (group[gIdx].usesSop) withSop.push(group[gIdx]);
          else withoutSop.push(group[gIdx]);
        }

        // Mixed SOP and non-SOP under same opcode in same decode space
        if (withSop.length > 0 && withoutSop.length > 0) {
          for (var ms = 0; ms < group.length; ms++) {
            conflictingInstIds[group[ms].id] = true;
          }
          var namesWith = withSop.map(function (x) { return x.inst.mnemonic; }).join(', ');
          var namesWithout = withoutSop.map(function (x) { return x.inst.mnemonic; }).join(', ');
          pushIssue(
            'error',
            'VAR_MIXED_SOP',
            '操作码 ' + formatHex(opNum, 2) + spaceTag + ' 混用了带子操作码 SOP (' + namesWith + ') 与不带 SOP (' + namesWithout + ') 的指令。',
            'Opcode ' + formatHex(opNum, 2) + spaceTag + ' mixes instructions with SOP (' + namesWith + ') and without SOP (' + namesWithout + ').',
            'instruction',
            withoutSop[0].id
          );
        }

        // Duplicate non-SOP instructions on same opcode
        if (withoutSop.length > 1) {
          for (var nIdx = 0; nIdx < withoutSop.length; nIdx++) {
            conflictingInstIds[withoutSop[nIdx].id] = true;
          }
          for (var n2 = 1; n2 < withoutSop.length; n2++) {
            pushIssue(
              'error',
              'VAR_OPCODE_COLLISION',
              '操作码冲突：指令 "' + withoutSop[0].inst.mnemonic + '" 与 "' + withoutSop[n2].inst.mnemonic + '" 共用操作码 ' + formatHex(opNum, 2) + spaceTag + '。',
              'Opcode collision: "' + withoutSop[0].inst.mnemonic + '" and "' + withoutSop[n2].inst.mnemonic + '" share opcode ' + formatHex(opNum, 2) + spaceTag + '.',
              'instruction',
              withoutSop[n2].id
            );
          }
        }

        // Duplicate (opcode, subOpcode) pairs
        var seenSop = Object.create(null);
        for (var wIdx = 0; wIdx < withSop.length; wIdx++) {
          var entry = withSop[wIdx];
          if (entry.subOpcode === null) continue;
          var sopKey = String(entry.subOpcode);
          if (seenSop[sopKey]) {
            conflictingInstIds[seenSop[sopKey].id] = true;
            conflictingInstIds[entry.id] = true;
            pushIssue(
              'error',
              'VAR_SUBOPCODE_COLLISION',
              '子操作码冲突：指令 "' + seenSop[sopKey].inst.mnemonic + '" 与 "' + entry.inst.mnemonic + '" 共用 (' + formatHex(opNum, 2) + spaceTag + ', SOP=' + formatHex(entry.subOpcode, 1) + ')。',
              'Sub-opcode collision: "' + seenSop[sopKey].inst.mnemonic + '" and "' + entry.inst.mnemonic + '" share (' + formatHex(opNum, 2) + spaceTag + ', SOP=' + formatHex(entry.subOpcode, 1) + ').',
              'instruction',
              entry.id
            );
          } else {
            seenSop[sopKey] = entry;
          }
        }
      }

      // Prefix byte colliding with primary opcode byte
      var primaryOpKeys = Object.keys(primaryByOpcode);
      for (var pIdx = 0; pIdx < prefixes.length; pIdx++) {
        var pf = prefixes[pIdx];
        if (!pf) continue;
        var pByte = parseNum(pf.byteValue, null);
        if (pByte === null || !Number.isFinite(pByte)) continue;
        var isMaskedRex = String(pf.kind || '').toLowerCase() === 'rex' && (pByte & 0x0F) === 0;
        var pMask = (pf.byteMask !== undefined && pf.byteMask !== null)
          ? (parseNum(pf.byteMask, 0xFF) & 0xFF)
          : (isMaskedRex ? 0xF0 : 0xFF);
        var isRange = pMask !== 0xFF;
        for (var oi = 0; oi < primaryOpKeys.length; oi++) {
          var candOp = Number(primaryOpKeys[oi]);
          var collides = (candOp & pMask) === (pByte & pMask);
          if (collides) {
            var hitList = primaryByOpcode[primaryOpKeys[oi]];
            for (var h = 0; h < hitList.length; h++) {
              conflictingInstIds[hitList[h].id] = true;
              pushIssue(
                'error',
                'PREFIX_OPCODE_COLLISION',
                '前缀 "' + (pf.name || pf.id) + '" (' + formatHex(pByte, 2) + (isRange ? '..' + formatHex(pByte | (~pMask & 0xFF), 2) : '') + ') 与指令 "' + hitList[h].inst.mnemonic + '" 的主操作码 ' + formatHex(candOp, 2) + ' 冲突。',
                'Prefix "' + (pf.name || pf.id) + '" (' + formatHex(pByte, 2) + (isRange ? '..' + formatHex(pByte | (~pMask & 0xFF), 2) : '') + ') collides with primary opcode ' + formatHex(candOp, 2) + ' of "' + hitList[h].inst.mnemonic + '".',
                'instruction',
                hitList[h].id
              );
            }
          }
        }
      }
    }

    // (e) Flag bit duplicates & bit index >= hardware.dataWidth
    var seenFlagBits = Object.create(null);
    for (var fli = 0; fli < flags.length; fli++) {
      var fl = flags[fli];
      if (!fl) continue;
      var flId = fl.id || fl.name || ('flag_' + fli);
      var flBit = parseNum(fl.bit, -1);
      var flReg = String(fl.register || 'FLAGS').toUpperCase();
      if (flBit < 0 || flBit >= dataWidth) {
        pushIssue(
          'error',
          'FLAG_BIT_OUT_OF_RANGE',
          '标志位 "' + (fl.name || flId) + '" 位于位 ' + flBit + '，超出数据位宽 ' + dataWidth + '（有效 0..' + (dataWidth - 1) + '）。',
          'Flag "' + (fl.name || flId) + '" bit index ' + flBit + ' is out of range for dataWidth ' + dataWidth + ' (0..' + (dataWidth - 1) + ').',
          'flag',
          flId
        );
      }
      var flagKey = flReg + ':' + flBit;
      if (seenFlagBits[flagKey]) {
        pushIssue(
          'error',
          'FLAG_BIT_DUPLICATE',
          '标志寄存器 ' + flReg + ' 的位 ' + flBit + ' 被 "' + seenFlagBits[flagKey] + '" 与 "' + (fl.name || flId) + '" 重复占用。',
          'Duplicate flag bit ' + flBit + ' in ' + flReg + ': "' + seenFlagBits[flagKey] + '" and "' + (fl.name || flId) + '".',
          'flag',
          flId
        );
      } else {
        seenFlagBits[flagKey] = fl.name || flId;
      }
    }

    // (f) Memory map overlaps & region exceeding 2^addressWidth
    var clampedAddrBits = Math.max(1, Math.min(64, addressWidth));
    var maxAddrSpace = 1n << BigInt(clampedAddrBits);
    var parsedMem = [];
    for (var mi = 0; mi < memoryMap.length; mi++) {
      var mem = memoryMap[mi];
      if (!mem) continue;
      var memId = mem.id || mem.name || ('mem_' + mi);
      var startBig = parseBigIntValue(mem.start, 0n);
      var sizeBig = parseBigIntValue(mem.size, 0n);
      if (sizeBig <= 0n) {
        pushIssue(
          'warning',
          'MEM_INVALID_SIZE',
          '内存区域 "' + (mem.name || memId) + '" 大小无效（' + sizeBig.toString() + ' 字节）。',
          'Memory region "' + (mem.name || memId) + '" has non-positive size (' + sizeBig.toString() + ').',
          'memory',
          memId
        );
        continue;
      }
      var endBig = startBig + sizeBig;
      if (startBig < 0n || endBig > maxAddrSpace) {
        pushIssue(
          'error',
          'MEM_EXCEEDS_ADDR_SPACE',
          '内存区域 "' + (mem.name || memId) + '" 范围 [' + formatHex(startBig, 4) + '..' + formatHex(endBig - 1n, 4) + '] 超出 ' + addressWidth + ' 位地址空间上限。',
          'Memory region "' + (mem.name || memId) + '" exceeds ' + addressWidth + '-bit addressable space (2^' + addressWidth + ').',
          'memory',
          memId
        );
      }
      parsedMem.push({ mem: mem, id: memId, start: startBig, end: endBig });
    }
    for (var ma = 0; ma < parsedMem.length; ma++) {
      for (var mb = ma + 1; mb < parsedMem.length; mb++) {
        var rA = parsedMem[ma];
        var rB = parsedMem[mb];
        if (rA.start < rB.end && rB.start < rA.end) {
          pushIssue(
            'error',
            'MEM_OVERLAP',
            '内存区域重叠："' + (rA.mem.name || rA.id) + '" 与 "' + (rB.mem.name || rB.id) + '" 地址范围交叉。',
            'Memory map overlap between "' + (rA.mem.name || rA.id) + '" and "' + (rB.mem.name || rB.id) + '".',
            'memory',
            rB.id
          );
        }
      }
    }

    // (g) I/O port address duplicates
    var seenPorts = Object.create(null);
    for (var ipi = 0; ipi < ioPorts.length; ipi++) {
      var port = ioPorts[ipi];
      if (!port) continue;
      var portId = port.id || port.name || ('port_' + ipi);
      var portAddr = parseNum(port.address, null);
      if (portAddr === null || !Number.isFinite(portAddr) || portAddr < 0) {
        pushIssue(
          'error',
          'PORT_INVALID_ADDR',
          'I/O 端口 "' + (port.name || portId) + '" 地址无效。',
          'I/O port "' + (port.name || portId) + '" has an invalid address.',
          'port',
          portId
        );
        continue;
      }
      var pKey = String(portAddr);
      if (seenPorts[pKey]) {
        pushIssue(
          'error',
          'PORT_DUPLICATE',
          'I/O 端口地址 ' + formatHex(portAddr, 2) + ' 冲突："' + seenPorts[pKey] + '" 与 "' + (port.name || portId) + '" 共用同一端口地址。',
          'Duplicate I/O port address ' + formatHex(portAddr, 2) + ': "' + seenPorts[pKey] + '" and "' + (port.name || portId) + '".',
          'port',
          portId
        );
      } else {
        seenPorts[pKey] = port.name || portId;
      }
    }

    // Register bank duplicate index check (warning)
    for (var rbi = 0; rbi < registerBanks.length; rbi++) {
      var bank = registerBanks[rbi];
      if (!bank || !Array.isArray(bank.registers)) continue;
      var seenRegIdx = Object.create(null);
      for (var ri = 0; ri < bank.registers.length; ri++) {
        var reg = bank.registers[ri];
        if (!reg) continue;
        var rIdx = parseNum(reg.index, ri);
        if (seenRegIdx[rIdx]) {
          pushIssue(
            'warning',
            'REG_INDEX_DUPLICATE',
            '寄存器组 "' + (bank.name || bank.id) + '" 中索引 #' + rIdx + ' 被 "' + seenRegIdx[rIdx] + '" 与 "' + reg.name + '" 重复使用。',
            'Duplicate register index #' + rIdx + ' in bank "' + (bank.name || bank.id) + '": "' + seenRegIdx[rIdx] + '" and "' + reg.name + '".',
            'register',
            bank.id || ('bank_' + rbi)
          );
        } else {
          seenRegIdx[rIdx] = reg.name || ('#' + rIdx);
        }
      }
    }

    // Build opcodeMatrix (2^opcodeBits capped at 256)
    var maxOpcodes = Math.min(256, 1 << opcodeBits);
    var hexDigits = opcodeBits <= 4 ? 1 : 2;
    var opcodeMatrix = new Array(maxOpcodes);

    // Map prefix bytes for visual annotation in variable mode
    var prefixByByte = Object.create(null);
    if (mode === 'variable') {
      for (var pm = 0; pm < prefixes.length; pm++) {
        var pItem = prefixes[pm];
        if (!pItem) continue;
        var pb = parseNum(pItem.byteValue, null);
        if (pb === null || pb < 0 || pb >= maxOpcodes) continue;
        if (String(pItem.kind || '').toLowerCase() === 'rex' && (pb & 0x0F) === 0) {
          for (var nib = 0; nib < 16; nib++) {
            if ((pb | nib) < maxOpcodes) prefixByByte[pb | nib] = pItem.name || pItem.id || 'REX';
          }
        } else {
          prefixByByte[pb] = pItem.name || pItem.id || 'PFX';
        }
      }
    }

    for (var c = 0; c < maxOpcodes; c++) {
      opcodeMatrix[c] = {
        opcode: c,
        hex: formatHex(c, hexDigits),
        instructions: [],
        hasSubOpcodes: false,
        hasConflict: false,
        primaryCategory: null,
        isPrefix: !!prefixByByte[c],
        prefixName: prefixByByte[c] || null
      };
    }

    for (var mi2 = 0; mi2 < instructions.length; mi2++) {
      var mInst = instructions[mi2];
      if (!mInst) continue;
      if (mode === 'variable' && mInst.decodeSpace && mInst.decodeSpace !== 'primary') continue;
      var mId = mInst.id || ('inst_' + mi2);
      var mOp = parseNum(mInst.opcode, null);
      if (mOp === null || !Number.isFinite(mOp) || mOp < 0 || mOp >= maxOpcodes) continue;
      var cell = opcodeMatrix[mOp];
      var subOp = (mInst.subOpcode !== null && mInst.subOpcode !== undefined && mInst.subOpcode !== '')
        ? parseNum(mInst.subOpcode, null)
        : null;
      cell.instructions.push({
        id: mId,
        mnemonic: mInst.mnemonic || '',
        category: mInst.category || 'general',
        subOpcode: subOp
      });
      if (subOp !== null || (mInst.fixedBits && Object.keys(mInst.fixedBits).length > 0)) {
        cell.hasSubOpcodes = true;
      }
      if (conflictingInstIds[mId]) {
        cell.hasConflict = true;
      }
      if (!cell.primaryCategory && mInst.category) {
        cell.primaryCategory = mInst.category;
      }
    }

    var uniqueOpcodes = 0;
    for (var u = 0; u < opcodeMatrix.length; u++) {
      if (opcodeMatrix[u].instructions.length > 0) {
        uniqueOpcodes += 1;
        if (opcodeMatrix[u].instructions.length > 1) {
          opcodeMatrix[u].hasSubOpcodes = true;
        }
      }
    }

    var opcodeCoverage = maxOpcodes > 0
      ? Number(((uniqueOpcodes / maxOpcodes) * 100).toFixed(1))
      : 0;

    return {
      errors: errors,
      warnings: warnings,
      info: info,
      summary: {
        errorCount: errors.length,
        warningCount: warnings.length,
        infoCount: info.length,
        instructionCount: instructions.length,
        opcodeCoverage: opcodeCoverage,
        uniqueOpcodes: uniqueOpcodes,
        maxOpcodes: maxOpcodes
      },
      opcodeMatrix: opcodeMatrix
    };
  }

  var Auditor = {
    audit: audit
  };

  ISAStudio.Auditor = Auditor;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = Auditor;
  }
})(typeof window !== 'undefined' ? window : globalThis);
