(function (root, factory) {
  var Schema = (typeof window !== 'undefined' && window.ISAStudio && window.ISAStudio.Schema)
    ? window.ISAStudio.Schema
    : (typeof require === 'function' ? require('./schema.js') : null);
  var mod = factory(Schema);
  if (typeof window !== 'undefined') {
    window.ISAStudio = window.ISAStudio || {};
    window.ISAStudio.HaynekoIO = mod;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = mod;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Schema) {
  'use strict';

  var KNOWN_HAYNEKO_PORTS = [
    { id: 'hk_p00', address: 0x00, width: 8, direction: 'OUT', name: 'CONSOLE_CHAR', protocol: 'Console', description: 'Output ri & 0xFF as ASCII character.' },
    { id: 'hk_p01', address: 0x01, width: 32, direction: 'OUT', name: 'CONSOLE_DEC', protocol: 'Console', description: 'Output ri as decimal integer.' },
    { id: 'hk_p02', address: 0x02, width: 8, direction: 'IN', name: 'CONSOLE_IN', protocol: 'Console', description: 'Read one byte from stdin into ri.' },
    { id: 'hk_p04', address: 0x04, width: 8, direction: 'OUT', name: 'MNTRCONTROL', protocol: 'Display', description: '256x256 display cursor [x, y, 0, 0] shift register.' },
    { id: 'hk_p05', address: 0x05, width: 8, direction: 'OUT', name: 'MNTRCOLOR', protocol: 'Display', description: '256x256 pixel [R, G, B, refresh] shift register.' },
    { id: 'hk_p10', address: 0x10, width: 32, direction: 'OUT', name: 'VM_EXIT', protocol: 'System', description: 'Halt VM with exit code in ri.' },
    { id: 'hk_p20', address: 0x20, width: 32, direction: 'OUT', name: 'DISK_READ', protocol: 'Block512', description: 'Read 512B sector LBA=rd into RAM address=ri.' },
    { id: 'hk_p21', address: 0x21, width: 32, direction: 'OUT', name: 'DISK_WRITE', protocol: 'Block512', description: 'Write 512B sector from RAM address=ri to LBA=rd.' }
  ];

  function isPlainObject(v) {
    return v !== null && typeof v === 'object' && !Array.isArray(v);
  }

  function isHaynekoJSON(obj) {
    if (!isPlainObject(obj)) return false;
    if (obj.schemaVersion && Array.isArray(obj.instructions)) return false;
    if (!isPlainObject(obj.instructions)) return false;
    return Boolean(
      isPlainObject(obj.encode) ||
      isPlainObject(obj.architecture) ||
      isPlainObject(obj.registers) ||
      isPlainObject(obj.interrupt_vectors) ||
      isPlainObject(obj.prefixes)
    );
  }

  function parsePrefixBytePattern(fmt) {
    // Parse Hayneko prefix bit array e.g. ["1","1","1","0",["DRG","SR1","SR2","SR3"]]
    var byteValue = 0;
    var byteMask = 0;
    var extendsFields = [];
    var bitPos = 7;

    if (!Array.isArray(fmt)) {
      return { byteValue: 0, byteMask: 0xFF, extendsFields: [], lengthBytes: 1 };
    }

    for (var i = 0; i < fmt.length; i++) {
      var item = fmt[i];
      if (bitPos >= 0) {
        if (item === '1' || item === 1) {
          byteValue |= (1 << bitPos);
          byteMask |= (1 << bitPos);
          bitPos -= 1;
        } else if (item === '0' || item === 0) {
          byteMask |= (1 << bitPos);
          bitPos -= 1;
        } else if (Array.isArray(item)) {
          if (item.length > 1) {
            for (var k = 0; k < item.length; k++) {
              extendsFields.push(String(item[k]));
              bitPos -= 1;
            }
          } else {
            bitPos -= 1;
          }
        } else {
          bitPos -= 1;
        }
      }
    }

    return {
      byteValue: byteValue & 0xFF,
      byteMask: byteMask & 0xFF,
      extendsFields: extendsFields
    };
  }

  function classifyPrefixKind(name) {
    var up = String(name || '').toUpperCase();
    if (up === 'REX') return 'rex';
    if (up === 'LOCK') return 'lock';
    if (up === 'ISL') return 'length';
    if (up === 'XTU' || up === 'BMU' || up === 'CIU' || up === 'DBI' || up === 'TBI' || up === 'EVX') return 'extension';
    return 'other';
  }

  function inferFieldKindAndBank(code, availableBanks) {
    var c = String(code || '').toUpperCase();
    if (c === 'OPC') return { kind: 'opcode', bankId: null };
    if (c === 'SOP' || c === 'SOP8') return { kind: 'sub_opcode', bankId: null };
    if (c === 'DRG' || c === 'SR1' || c === 'SR2' || c === 'SR3') return { kind: 'reg', bankId: 'gpr' };
    if (c === 'DRC' || c === 'SRC' || c === 'CR') return { kind: 'reg', bankId: 'cr' };
    if (c === 'DFR' || c === 'SF1' || c === 'SF2' || c === 'SF3') return { kind: 'reg', bankId: 'fpr' };
    if (c === 'VDG' || c === 'VF1' || c === 'VF2' || c === 'VF3') {
      return { kind: 'reg', bankId: availableBanks.vec ? 'vec' : 'gpr' };
    }
    if (c === 'KDG' || c === 'KM1' || c === 'KM2') {
      return { kind: 'reg', bankId: availableBanks.mask ? 'mask' : 'cr' };
    }
    if (c === 'SCL') return { kind: 'scale', bankId: null };
    if (c === 'OF8' || c === 'O16' || c === 'O32' || c === 'OF16') return { kind: 'offset_s', bankId: null };
    if (c === 'AD8' || c === 'A16' || c === 'A32') return { kind: 'addr', bankId: null };
    return { kind: 'imm_u', bankId: null };
  }

  function extractRegisterEntries(container) {
    var regs = [];
    var minPriv = 'L0';
    var bitWidth = null;
    if (!isPlainObject(container)) return { regs: regs, minPriv: minPriv, bitWidth: bitWidth };

    if (typeof container.minimum_privileged_level === 'string') {
      minPriv = container.minimum_privileged_level;
    }
    if (typeof container.width_bits === 'number') {
      bitWidth = container.width_bits;
    }

    var keys = Object.keys(container);
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      var val = container[k];
      if (!isPlainObject(val)) continue;
      if (!Object.prototype.hasOwnProperty.call(val, 'number') && !Object.prototype.hasOwnProperty.call(val, 'type')) {
        continue;
      }
      var num = val.number === null || val.number === undefined ? null : Math.trunc(Schema.parseNumber(val.number, 0));
      regs.push({
        index: num,
        name: k,
        aliases: [],
        hardwiredZero: k === 'x0' || (num === 0 && /zero/i.test(String(val.description || ''))),
        role: val.type ? String(val.type) : '',
        description: val.description ? String(val.description) : ''
      });
    }

    regs.sort(function (a, b) {
      if (a.index === null && b.index === null) return 0;
      if (a.index === null) return 1;
      if (b.index === null) return -1;
      return a.index - b.index;
    });

    return { regs: regs, minPriv: minPriv, bitWidth: bitWidth };
  }

  function parsePipelineStage(str, idx) {
    var s = String(str || '').trim();
    var m = s.match(/^(.+?)\s*\(([^)]+)\)\s*$/);
    if (m) {
      return { name: m[1].trim(), abbr: m[2].trim(), description: '' };
    }
    return { name: s || ('Stage ' + idx), abbr: s.slice(0, 3).toUpperCase() || ('S' + idx), description: '' };
  }

  function parseCacheLineBytes(val) {
    if (typeof val === 'number') return val;
    var m = String(val || '').match(/(\d+)/);
    return m ? parseInt(m[1], 10) : 64;
  }

  function buildAsmTemplate(mnemonic, tokens) {
    if (!Array.isArray(tokens) || tokens.length === 0) return mnemonic;
    var ops = [];
    for (var i = 0; i < tokens.length; i++) {
      var tok = String(tokens[i]).trim();
      if (!tok || tok === 'OPC' || tok === 'SOP' || /^0[xXbB][0-9a-fA-F]+$/.test(tok)) continue;
      ops.push('{' + tok + '}');
    }
    return ops.length > 0 ? (mnemonic + ' ' + ops.join(', ')) : mnemonic;
  }

  function importHaynekoJSON(obj) {
    if (!isPlainObject(obj)) {
      throw new Error('HaynekoIO.importHaynekoJSON expects a JSON object.');
    }

    var arch = isPlainObject(obj.architecture) ? obj.architecture : {};
    var hwInfo = isPlainObject(arch.hardware_info) ? arch.hardware_info : {};
    var isV2 = Boolean(obj.decode_spaces || obj.changelog || obj.isa_invariants);

    var bitSize = Math.max(8, Math.trunc(Schema.parseNumber(arch.bit_size, 32)));
    var memSize = Schema.parseNumber(hwInfo.memory_size, Math.pow(2, bitSize));
    var addrWidth = memSize > 0 ? Math.max(8, Math.min(64, Math.round(Math.log2(memSize)))) : bitSize;

    var maxInstBytes = 16;
    if (Array.isArray(hwInfo.instruction_length) && hwInfo.instruction_length.length > 0) {
      maxInstBytes = Math.max.apply(null, hwInfo.instruction_length.map(function (n) {
        return Schema.parseNumber(n, 1);
      }));
    }

    var archStr = String(arch.architecture || '');
    var archType = /harvard/i.test(archStr) ? 'harvard' : 'von_neumann';
    var endian = 'little';
    if (typeof arch.endian === 'string') {
      if (/big/i.test(arch.endian)) endian = 'big';
      else if (/switch|bi/i.test(arch.endian)) endian = 'switchable';
    }
    // Hayneko has a BE flag allowing big-endian data mode switch
    if (isPlainObject(obj.flags) && obj.flags.BE) endian = 'switchable';

    var license = 'MIT';
    if (isPlainObject(arch.opensource_license) && arch.opensource_license.name) {
      license = String(arch.opensource_license.name);
    } else if (typeof arch.opensource_license === 'string') {
      license = arch.opensource_license;
    }

    var author = 'Hayneko';
    if (typeof arch.copyright === 'string') {
      var cm = arch.copyright.match(/Copyright\s*(?:\(c\))?\s*\d*\s*([^,.]+)/i);
      if (cm && cm[1]) author = cm[1].trim();
    }

    // 1. Register Banks
    var registerBanks = [];
    var availableBanks = {};
    var regsRoot = isPlainObject(obj.registers) ? obj.registers : {};
    var specialRegs = [];

    // Integer GPRs ("interger" typo in real Hayneko JSON)
    var intContainer = regsRoot.interger || regsRoot.integer;
    if (isPlainObject(intContainer)) {
      var intParsed = extractRegisterEntries(intContainer);
      var gprList = [];
      for (var gi = 0; gi < intParsed.regs.length; gi++) {
        var g = intParsed.regs[gi];
        if (g.index === null) {
          specialRegs.push({
            index: specialRegs.length,
            name: g.name,
            aliases: [],
            hardwiredZero: false,
            role: 'Special',
            description: g.description
          });
        } else {
          if (g.name !== 'x' + g.index) g.aliases.push('x' + g.index);
          if (g.index === 0) g.aliases.push('zero');
          gprList.push(g);
        }
      }
      registerBanks.push({
        id: 'gpr',
        name: 'General Purpose Registers',
        kind: 'GPR',
        bitWidth: bitSize,
        minPrivilege: intParsed.minPriv,
        registers: gprList
      });
      availableBanks.gpr = true;
    }

    // Floating Point (float + double)
    if (isPlainObject(regsRoot.floating_point)) {
      var fpRegs = [];
      var fpPriv = 'L0';
      if (isPlainObject(regsRoot.floating_point.float)) {
        var fParsed = extractRegisterEntries(regsRoot.floating_point.float);
        fpPriv = fParsed.minPriv;
        fpRegs = fpRegs.concat(fParsed.regs);
      }
      if (isPlainObject(regsRoot.floating_point.double)) {
        var dParsed = extractRegisterEntries(regsRoot.floating_point.double);
        fpRegs = fpRegs.concat(dParsed.regs);
      }
      if (fpRegs.length === 0) {
        var directFp = extractRegisterEntries(regsRoot.floating_point);
        fpPriv = directFp.minPriv;
        fpRegs = directFp.regs;
      }
      if (fpRegs.length > 0) {
        registerBanks.push({
          id: 'fpr',
          name: 'Floating-Point Registers',
          kind: 'FPR',
          bitWidth: 64,
          minPrivilege: fpPriv,
          registers: fpRegs
        });
        availableBanks.fpr = true;
      }
    }

    // Control Registers
    if (isPlainObject(regsRoot.control)) {
      var crParsed = extractRegisterEntries(regsRoot.control);
      if (crParsed.regs.length > 0) {
        registerBanks.push({
          id: 'cr',
          name: 'Control Registers',
          kind: 'CR',
          bitWidth: bitSize,
          minPrivilege: crParsed.minPriv,
          registers: crParsed.regs
        });
        availableBanks.cr = true;
      }
    }

    // Kernel Registers
    if (isPlainObject(regsRoot.kernel)) {
      var krParsed = extractRegisterEntries(regsRoot.kernel);
      if (krParsed.regs.length > 0) {
        registerBanks.push({
          id: 'kr',
          name: 'Kernel Registers',
          kind: 'KR',
          bitWidth: bitSize,
          minPrivilege: krParsed.minPriv,
          registers: krParsed.regs
        });
        availableBanks.kr = true;
      }
    }

    // v2 Vector Registers
    if (isPlainObject(regsRoot.vector) && isPlainObject(regsRoot.vector.vector_registers)) {
      var vecParsed = extractRegisterEntries(regsRoot.vector.vector_registers);
      if (vecParsed.regs.length > 0) {
        registerBanks.push({
          id: 'vec',
          name: 'Vector Registers',
          kind: 'SPECIAL',
          bitWidth: vecParsed.bitWidth || 256,
          minPrivilege: vecParsed.minPriv,
          registers: vecParsed.regs
        });
        availableBanks.vec = true;
      }
    }

    // v2 Mask Registers
    if (isPlainObject(regsRoot.mask) && isPlainObject(regsRoot.mask.mask_registers)) {
      var maskParsed = extractRegisterEntries(regsRoot.mask.mask_registers);
      if (maskParsed.regs.length > 0) {
        registerBanks.push({
          id: 'mask',
          name: 'Predicate Mask Registers',
          kind: 'SPECIAL',
          bitWidth: maskParsed.bitWidth || 32,
          minPrivilege: maskParsed.minPriv,
          registers: maskParsed.regs
        });
        availableBanks.mask = true;
      }
    }

    if (specialRegs.length > 0) {
      registerBanks.push({
        id: 'special',
        name: 'Special Registers',
        kind: 'SPECIAL',
        bitWidth: bitSize,
        minPrivilege: 'L0',
        registers: specialRegs
      });
      availableBanks.special = true;
    }

    // 2. Flags + Status Flags
    var flags = [];
    if (isPlainObject(obj.flags)) {
      Object.keys(obj.flags).forEach(function (fname) {
        var fd = obj.flags[fname];
        if (!isPlainObject(fd)) return;
        flags.push({
          id: 'flg_' + fname.toLowerCase(),
          bit: Math.trunc(Schema.parseNumber(fd.bit_position, 0)),
          name: fname,
          register: 'FLAGS',
          resetValue: 0,
          access: 'RW',
          description: fd.description ? String(fd.description) : ''
        });
      });
    }
    if (isPlainObject(obj.status_flags)) {
      Object.keys(obj.status_flags).forEach(function (sname) {
        var sd = obj.status_flags[sname];
        if (!isPlainObject(sd)) return;
        flags.push({
          id: 'sts_' + sname.toLowerCase(),
          bit: Math.trunc(Schema.parseNumber(sd.bit_position, 0)),
          name: sname,
          register: 'STATUS',
          resetValue: 0,
          access: 'RW',
          description: sd.description ? String(sd.description) : ''
        });
      });
    }
    flags.sort(function (a, b) { return a.bit - b.bit; });

    // 3. Privilege Modes (filter out non-mode metadata like v2 capability_bits/mask_rules)
    var privilegeModes = [];
    if (isPlainObject(arch.modes)) {
      Object.keys(arch.modes).forEach(function (mname) {
        var md = arch.modes[mname];
        if (!isPlainObject(md) || typeof md.level !== 'number') return;
        privilegeModes.push({
          id: 'mode_' + mname.toLowerCase(),
          level: md.level,
          name: mname,
          description: md.description ? String(md.description) : ''
        });
      });
      privilegeModes.sort(function (a, b) { return a.level - b.level; });
    }

    // 4. Interrupt Vectors
    var interrupts = [];
    if (isPlainObject(obj.interrupt_vectors)) {
      Object.keys(obj.interrupt_vectors).forEach(function (iname) {
        var iv = obj.interrupt_vectors[iname];
        if (!isPlainObject(iv) || typeof iv.vector !== 'number') return;
        var kind = 'irq';
        var retAddr = 'next';
        if (iname.charAt(0) === '#') {
          if (iname === '#BRK') {
            kind = 'trap';
            retAddr = 'next';
          } else {
            kind = 'exception';
            retAddr = 'fault';
          }
        } else if (iname.charAt(0) === '~') {
          kind = 'irq';
          retAddr = 'next';
        } else if (/syscall/i.test(iname)) {
          kind = 'syscall';
          retAddr = 'next';
        }
        interrupts.push({
          vector: iv.vector,
          name: iname,
          kind: kind,
          returnAddr: retAddr,
          description: iv.description ? String(iv.description) : ''
        });
      });
      interrupts.sort(function (a, b) { return a.vector - b.vector; });
    }

    // 5. Microarchitecture & ABI
    var pipeStages = [];
    if (isPlainObject(arch.pipelining) && Array.isArray(arch.pipelining.operations)) {
      pipeStages = arch.pipelining.operations.map(parsePipelineStage);
    }
    var copros = Array.isArray(arch.coprocessor) ? arch.coprocessor.map(function (cp) {
      return {
        name: cp.name ? String(cp.name) : '',
        arch: cp.architecture ? String(cp.architecture) : '',
        description: cp.description ? String(cp.description) : ''
      };
    }) : [];

    var l1KB = isPlainObject(arch.L1_cache) ? Math.round(Schema.parseNumber(arch.L1_cache.size, 0) / 1024) : 0;
    var l2KB = isPlainObject(arch.L2_cache) ? Math.round(Schema.parseNumber(arch.L2_cache.size, 0) / 1024) : 0;
    var lineBytes = isPlainObject(arch.L1_cache) ? parseCacheLineBytes(arch.L1_cache.line_size) : 64;
    var assoc = isPlainObject(arch.L1_cache) && arch.L1_cache.associativity ? String(arch.L1_cache.associativity) : '';

    var vmObj = isPlainObject(arch.virtual_memory) ? arch.virtual_memory : {};
    var abiFmt = (isPlainObject(obj.ABI) && isPlainObject(obj.ABI.format)) ? obj.ABI.format : {};

    var microarch = {
      pipelineStages: pipeStages,
      outOfOrder: Boolean(isPlainObject(arch.out_of_order_execution) && arch.out_of_order_execution.supported),
      coprocessors: copros,
      cache: {
        l1iKB: l1KB,
        l1dKB: l1KB,
        l2KB: l2KB,
        lineBytes: lineBytes,
        associativity: assoc,
        notes: isPlainObject(arch.L2_cache) && arch.L2_cache.line_size ? ('L2 line: ' + arch.L2_cache.line_size) : ''
      },
      virtualMemory: {
        supported: Boolean(vmObj.supported),
        pageSizeBytes: Math.trunc(Schema.parseNumber(vmObj.page_size, 4096)),
        levels: Math.trunc(Schema.parseNumber(vmObj.levels, 2)),
        translation: vmObj.address_translation ? String(vmObj.address_translation) : '',
        notes: vmObj.description ? String(vmObj.description) : ''
      },
      abi: {
        intReturn: abiFmt.integer_return_value_register ? String(abiFmt.integer_return_value_register) : 'ra',
        intArgs: Array.isArray(abiFmt.integer_register_parameters) ? abiFmt.integer_register_parameters.slice() : [],
        fpReturn: Array.isArray(abiFmt.floating_point_return_value_register) ? abiFmt.floating_point_return_value_register.slice() : [],
        fpArgs: Array.isArray(abiFmt.floating_point_register_parameters) ? abiFmt.floating_point_register_parameters.slice() : [],
        syscallArgs: Array.isArray(abiFmt.system_call_parameters) ? abiFmt.system_call_parameters.slice() : [],
        calleeSaved: [],
        stackPointer: 'sp',
        framePointer: 'bp',
        linkRegister: 'ra',
        notes: ''
      }
    };

    // 6. Prefixes
    var prefixes = [];
    if (isPlainObject(obj.prefixes) && isPlainObject(obj.prefixes.types)) {
      Object.keys(obj.prefixes.types).forEach(function (pname) {
        var pd = obj.prefixes.types[pname];
        if (!isPlainObject(pd)) return;
        var parsed = parsePrefixBytePattern(pd.format);
        var kind = classifyPrefixKind(pname);
        var extFields = parsed.extendsFields;
        if (kind === 'rex' && extFields.length === 0) {
          extFields = ['DRG', 'SR1', 'SR2', 'SR3'];
        }
        prefixes.push({
          id: 'pfx_' + pname.toLowerCase(),
          name: pname,
          byteValue: parsed.byteValue,
          byteMask: parsed.byteMask,
          lengthBytes: Math.max(1, Math.trunc(Schema.parseNumber(pd.length, 1))),
          kind: kind,
          extendsFields: extFields,
          extraBits: kind === 'rex' ? 1 : 0,
          description: pd.description ? String(pd.description) : ''
        });
      });
    }

    // 7. Encode Fields
    var fields = [];
    var fieldMap = {};
    if (isPlainObject(obj.encode)) {
      Object.keys(obj.encode).forEach(function (fcode) {
        var fd = obj.encode[fcode];
        if (!isPlainObject(fd)) return;
        var info = inferFieldKindAndBank(fcode, availableBanks);
        var fld = {
          id: 'fld_' + fcode.toLowerCase(),
          code: fcode,
          name: fcode,
          bits: Math.max(1, Math.trunc(Schema.parseNumber(fd.size, 4))),
          kind: info.kind,
          bankId: info.bankId,
          defaultValue: 0,
          description: fd.description ? String(fd.description) : ''
        };
        fields.push(fld);
        fieldMap[fcode] = fld;
      });
    }

    // Ensure common v1 format alias tokens (IM16, OF16) exist if referenced
    function ensureFieldForToken(tok) {
      if (fieldMap[tok] || /^0[xXbB][0-9a-fA-F]+$/.test(tok)) return;
      var aliasBits = 8;
      var aliasKind = 'imm_u';
      if (tok === 'IM16') { aliasBits = 16; aliasKind = 'imm_u'; }
      else if (tok === 'OF16') { aliasBits = 16; aliasKind = 'offset_s'; }
      else if (/\d+$/.test(tok)) {
        var m = tok.match(/(\d+)$/);
        aliasBits = Math.max(1, parseInt(m[1], 10));
        aliasKind = inferFieldKindAndBank(tok, availableBanks).kind;
      }
      var fld = {
        id: 'fld_' + tok.toLowerCase(),
        code: tok,
        name: tok,
        bits: aliasBits,
        kind: aliasKind,
        bankId: inferFieldKindAndBank(tok, availableBanks).bankId,
        defaultValue: 0,
        description: 'Auto-synthesized field from Hayneko instruction format.'
      };
      fields.push(fld);
      fieldMap[tok] = fld;
    }

    // 8. Formats & Instructions across categories
    var formats = [];
    var formatBySig = {};
    var instructions = [];
    var instIdx = 0;

    Object.keys(obj.instructions).forEach(function (category) {
      var catMap = obj.instructions[category];
      if (!isPlainObject(catMap)) return;

      Object.keys(catMap).forEach(function (mnemonic) {
        var def = catMap[mnemonic];
        if (!isPlainObject(def)) return;

        var rawFmt = Array.isArray(def.format) ? def.format.map(function (t) { return String(t).trim(); }) : ['OPC'];
        for (var ti = 0; ti < rawFmt.length; ti++) {
          ensureFieldForToken(rawFmt[ti]);
        }

        var sig = rawFmt.join('|');
        var fmtId = formatBySig[sig];
        if (!fmtId) {
          fmtId = 'fmt_' + (formats.length + 1);
          formatBySig[sig] = fmtId;
          var slots = rawFmt.map(function (tok) {
            if (/^0[xX][0-9a-fA-F]+$/.test(tok)) {
              var hexDigits = tok.slice(2).length;
              return {
                fieldCode: tok,
                bits: Math.max(4, hexDigits * 4),
                fixedValue: parseInt(tok.slice(2), 16),
                label: tok
              };
            }
            return {
              fieldCode: tok,
              fixedValue: null,
              label: tok
            };
          });
          formats.push({
            id: fmtId,
            name: rawFmt.join('-'),
            description: 'Imported format: [' + rawFmt.join(', ') + ']',
            slots: slots
          });
        }

        var allowedPrefixes = Array.isArray(def.can_use_with_prefixes)
          ? def.can_use_with_prefixes.filter(function (p) { return p !== null && p !== undefined && String(p).trim() !== ''; }).map(String)
          : [];

        var modFlags = Array.isArray(def.modify_flags)
          ? def.modify_flags.filter(function (f) { return f !== null && f !== undefined && String(f).trim() !== ''; }).map(String)
          : [];

        var cycles = (isPlainObject(def.timing) && typeof def.timing.latency === 'number')
          ? Math.max(1, Math.trunc(def.timing.latency))
          : 1;

        var instObj = {
          id: 'inst_' + (++instIdx),
          mnemonic: mnemonic,
          category: category,
          formatId: fmtId,
          customSlots: null,
          opcode: def.opcode !== undefined && def.opcode !== null ? Math.trunc(Schema.parseNumber(def.opcode, 0)) : null,
          subOpcode: def.sub_opcode !== undefined && def.sub_opcode !== null ? Math.trunc(Schema.parseNumber(def.sub_opcode, 0)) : null,
          fixedBits: {},
          allowedPrefixes: allowedPrefixes,
          modifyFlags: modFlags,
          minPrivilege: def.mode ? String(def.mode) : 'L0',
          coprocessor: def.needs_coprocessor ? String(def.needs_coprocessor) : null,
          cycles: cycles,
          rtl: def.pseudo_semantics ? String(def.pseudo_semantics) : '',
          asmTemplate: buildAsmTemplate(mnemonic, rawFmt),
          description: def.description ? String(def.description) : ''
        };

        if (def.decode_space && String(def.decode_space) !== 'base') {
          instObj.decodeSpace = String(def.decode_space);
        }

        instructions.push(instObj);
      });
    });

    // 9. Standard Hayneko Memory Map & I/O Ports
    var memoryMap = [
      { id: 'hk_rom', name: 'Boot ROM', start: 0x00000000, size: 0x00000400, type: 'ROM', access: 'RX', description: '1 KiB ROM image (rom.hvd).' },
      { id: 'hk_ram', name: 'Main RAM', start: 0x00000400, size: 0x00FFFC00, type: 'RAM', access: 'RWX', description: 'Main memory space.' },
      { id: 'hk_stack', name: 'Stack & IDT', start: 0x01000000, size: 0x00100000, type: 'STACK', access: 'RW', description: 'Stack and interrupt descriptor table.' },
      { id: 'hk_mmio', name: 'MMIO & Display', start: 0xF0000000, size: 0x00040000, type: 'MMIO', access: 'RW', description: 'Peripheral and framebuffer region.' }
    ];

    var rawCanonical = {
      schemaVersion: '1.0',
      meta: {
        name: arch.name ? String(arch.name) : 'Hayneko_Arch32S',
        version: isV2 ? '2.0' : '1.0',
        author: author,
        license: license,
        description: arch.description ? String(arch.description) : '',
        architectureType: archType,
        encodingMode: 'variable',
        endianness: endian
      },
      hardware: {
        dataWidth: bitSize,
        addressWidth: addrWidth,
        instructionWidth: 8,
        instructionAlignBytes: 1,
        maxInstructionBytes: maxInstBytes,
        opcodeBits: 8
      },
      memoryMap: memoryMap,
      ioPorts: KNOWN_HAYNEKO_PORTS.map(function (p) { return Object.assign({}, p); }),
      registerBanks: registerBanks,
      flags: flags,
      privilegeModes: privilegeModes,
      interrupts: interrupts,
      microarch: microarch,
      prefixes: prefixes,
      fields: fields,
      formats: formats,
      instructions: instructions
    };

    return Schema ? Schema.normalizeISA(rawCanonical) : rawCanonical;
  }

  function exportHaynekoJSON(isaInput) {
    var isa = Schema ? Schema.normalizeISA(isaInput) : isaInput;
    var instructionsOut = {};

    for (var i = 0; i < isa.instructions.length; i++) {
      var inst = isa.instructions[i];
      var cat = inst.category || 'general';
      if (!instructionsOut[cat]) instructionsOut[cat] = {};

      var layout = Schema ? Schema.computeInstructionLayout(isa, inst) : { totalBytes: 1, segments: [] };
      var formatTokens = layout.segments.map(function (seg) { return seg.fieldCode; });

      var entry = {
        opcode: inst.opcode !== null && inst.opcode !== undefined ? Schema.formatHex(inst.opcode, 2) : '0x00'
      };
      if (inst.subOpcode !== null && inst.subOpcode !== undefined) {
        entry.sub_opcode = Schema.formatHex(inst.subOpcode, 1);
      }
      entry.length = Math.max(1, layout.totalBytes || 1);
      entry.format = formatTokens;
      entry.modify_flags = Array.isArray(inst.modifyFlags) ? inst.modifyFlags.slice() : [];
      entry.needs_coprocessor = inst.coprocessor || null;
      entry.mode = inst.minPrivilege || 'L0';
      entry.can_use_with_prefixes = Array.isArray(inst.allowedPrefixes) ? inst.allowedPrefixes.slice() : [];
      if (inst.decodeSpace && inst.decodeSpace !== 'base') {
        entry.decode_space = inst.decodeSpace;
      }
      if (inst.rtl) {
        entry.pseudo_semantics = inst.rtl;
      }
      entry.description = inst.description || '';

      instructionsOut[cat][inst.mnemonic] = entry;
    }

    // Prefixes
    var prefixTypes = {};
    var prefixOrder = [];
    for (var pi = 0; pi < isa.prefixes.length; pi++) {
      var pf = isa.prefixes[pi];
      var bitsArr = [];
      var mask = pf.byteMask !== undefined ? pf.byteMask : (pf.kind === 'rex' || pf.kind === 'length' ? 0xF0 : 0xFF);
      var extUsed = false;
      for (var b = 7; b >= 0; b--) {
        if ((mask >> b) & 1) {
          bitsArr.push(String((pf.byteValue >> b) & 1));
        } else if (pf.kind === 'rex' && !extUsed && pf.extendsFields && pf.extendsFields.length > 0) {
          bitsArr.push(pf.extendsFields.slice());
          extUsed = true;
          b -= (pf.extendsFields.length - 1);
        } else {
          bitsArr.push([pf.name]);
        }
      }
      prefixTypes[pf.name] = {
        length: pf.lengthBytes || 1,
        mnemonic: pf.name,
        format: bitsArr,
        description: pf.description || ''
      };
      prefixOrder.push(pf.name);
    }
    prefixOrder.push('OPC');

    // Encode dictionary
    var encodeOut = {};
    for (var fi = 0; fi < isa.fields.length; fi++) {
      var fld = isa.fields[fi];
      encodeOut[fld.code] = {
        size: fld.bits,
        description: fld.description || fld.name
      };
    }

    // Interrupt vectors
    var interruptsOut = {};
    for (var ii = 0; ii < isa.interrupts.length; ii++) {
      var iv = isa.interrupts[ii];
      interruptsOut[iv.name] = {
        vector: iv.vector,
        description: iv.description || ''
      };
    }

    // Flags & status_flags
    var flagsOut = {};
    var statusFlagsOut = {};
    for (var fli = 0; fli < isa.flags.length; fli++) {
      var fl = isa.flags[fli];
      var maskVal = fl.bit < 32 ? ((1 << fl.bit) >>> 0) : Number(1n << BigInt(fl.bit));
      var flEntry = {
        bit_position: fl.bit,
        mask: Schema.formatHex(maskVal, 8),
        description: fl.description || ''
      };
      if (fl.register === 'STATUS') {
        statusFlagsOut[fl.name] = flEntry;
      } else {
        flagsOut[fl.name] = flEntry;
      }
    }

    // Registers
    var registersOut = {
      interger: { minimum_privileged_level: 'L0' },
      floating_point: {
        float: { minimum_privileged_level: 'L0' },
        double: { minimum_privileged_level: 'L0' }
      },
      control: { minimum_privileged_level: 'L2' },
      kernel: { minimum_privileged_level: 'L2' }
    };
    var gprCount = 0;
    var fprCount = 0;
    var crCount = 0;

    for (var bi = 0; bi < isa.registerBanks.length; bi++) {
      var bank = isa.registerBanks[bi];
      if (bank.kind === 'GPR') {
        registersOut.interger.minimum_privileged_level = bank.minPrivilege || 'L0';
        for (var r1 = 0; r1 < bank.registers.length; r1++) {
          var rg1 = bank.registers[r1];
          gprCount += 1;
          registersOut.interger[rg1.name] = {
            number: rg1.index,
            type: 'GPR',
            description: rg1.description || ''
          };
        }
      } else if (bank.kind === 'FPR') {
        registersOut.floating_point.float.minimum_privileged_level = bank.minPrivilege || 'L0';
        registersOut.floating_point.double.minimum_privileged_level = bank.minPrivilege || 'L0';
        for (var r2 = 0; r2 < bank.registers.length; r2++) {
          var rg2 = bank.registers[r2];
          fprCount += 1;
          var targetSub = (rg2.index !== null && rg2.index >= 16) || /^d/i.test(rg2.name)
            ? registersOut.floating_point.double
            : registersOut.floating_point.float;
          targetSub[rg2.name] = {
            number: rg2.index,
            type: 'FPR',
            description: rg2.description || ''
          };
        }
      } else if (bank.kind === 'CR') {
        registersOut.control.minimum_privileged_level = bank.minPrivilege || 'L2';
        for (var r3 = 0; r3 < bank.registers.length; r3++) {
          var rg3 = bank.registers[r3];
          crCount += 1;
          registersOut.control[rg3.name] = {
            number: rg3.index,
            type: 'CR',
            description: rg3.description || ''
          };
        }
      } else if (bank.kind === 'KR') {
        registersOut.kernel.minimum_privileged_level = bank.minPrivilege || 'L2';
        for (var r4 = 0; r4 < bank.registers.length; r4++) {
          var rg4 = bank.registers[r4];
          registersOut.kernel[rg4.name] = {
            number: rg4.index,
            type: 'KR',
            description: rg4.description || ''
          };
        }
      } else {
        var key = bank.id || ('bank_' + bi);
        registersOut[key] = { minimum_privileged_level: bank.minPrivilege || 'L0' };
        for (var r5 = 0; r5 < bank.registers.length; r5++) {
          var rg5 = bank.registers[r5];
          registersOut[key][rg5.name] = {
            number: rg5.index,
            type: bank.kind,
            description: rg5.description || ''
          };
        }
      }
    }

    // Modes
    var modesOut = {};
    for (var mi = 0; mi < isa.privilegeModes.length; mi++) {
      var pm = isa.privilegeModes[mi];
      modesOut[pm.name] = {
        level: pm.level,
        description: pm.description || ''
      };
    }

    var instLengths = [];
    var maxLen = isa.meta.encodingMode === 'fixed'
      ? Math.max(1, Math.ceil(isa.hardware.instructionWidth / 8))
      : Math.max(1, isa.hardware.maxInstructionBytes || 16);
    var minLen = isa.meta.encodingMode === 'fixed' ? maxLen : 1;
    for (var l = minLen; l <= maxLen; l++) instLengths.push(l);

    var ma = isa.microarch || {};
    var cache = ma.cache || {};
    var vm = ma.virtualMemory || {};
    var abi = ma.abi || {};

    return {
      instructions: instructionsOut,
      prefixes: {
        types: prefixTypes,
        order: prefixOrder,
        max_size: 4
      },
      encode: encodeOut,
      interrupt_vectors: interruptsOut,
      flags: flagsOut,
      status_flags: statusFlagsOut,
      architecture: {
        name: isa.meta.name,
        architecture: isa.meta.architectureType === 'harvard' ? 'RISC-like, Harvard architecture' : 'RISC-like, Von Neumann architecture',
        copyright: isa.meta.author ? ('Copyright (c) ' + isa.meta.author) : '',
        opensource_license: { name: isa.meta.license || 'MIT' },
        bit_size: isa.hardware.dataWidth,
        endian: isa.meta.endianness === 'big' ? 'big' : 'little',
        is_support_fpu: fprCount > 0,
        description: isa.meta.description || '',
        hardware_info: {
          GPR: gprCount,
          FPR: fprCount,
          CR: crCount,
          memory_size: Math.pow(2, isa.hardware.addressWidth),
          instruction_length_type: isa.meta.encodingMode === 'fixed' ? 'fixed' : 'float',
          instruction_length: instLengths
        },
        coprocessor: (ma.coprocessors || []).map(function (cp) {
          return {
            name: cp.name,
            architecture: cp.arch || '',
            description: cp.description || ''
          };
        }),
        pipelining: {
          pipeline_stages: (ma.pipelineStages || []).length,
          operations: (ma.pipelineStages || []).map(function (st) {
            return st.abbr ? (st.name + ' (' + st.abbr + ')') : st.name;
          }),
          description: ''
        },
        out_of_order_execution: {
          supported: Boolean(ma.outOfOrder),
          description: ''
        },
        virtual_memory: {
          supported: Boolean(vm.supported),
          page_size: vm.pageSizeBytes || 4096,
          levels: vm.levels || 0,
          address_translation: vm.translation || '',
          description: vm.notes || ''
        },
        modes: modesOut,
        L1_cache: {
          size: (cache.l1dKB || cache.l1iKB || 0) * 1024,
          associativity: cache.associativity || '',
          line_size: (cache.lineBytes || 64) + ' bytes',
          description: ''
        },
        L2_cache: {
          size: (cache.l2KB || 0) * 1024,
          associativity: cache.associativity || '',
          line_size: (cache.lineBytes || 64) + ' bytes',
          description: ''
        }
      },
      register_renaming: {},
      registers: registersOut,
      ABI: {
        format: {
          integer_return_value_register: abi.intReturn || '',
          integer_register_parameters: Array.isArray(abi.intArgs) ? abi.intArgs.slice() : [],
          floating_point_return_value_register: Array.isArray(abi.fpReturn) ? abi.fpReturn.slice() : [],
          floating_point_register_parameters: Array.isArray(abi.fpArgs) ? abi.fpArgs.slice() : [],
          system_call_parameters: Array.isArray(abi.syscallArgs) ? abi.syscallArgs.slice() : []
        }
      }
    };
  }

  return {
    isHaynekoJSON: isHaynekoJSON,
    importHaynekoJSON: importHaynekoJSON,
    exportHaynekoJSON: exportHaynekoJSON
  };
});
