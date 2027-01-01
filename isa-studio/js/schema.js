(function (root, factory) {
  var mod = factory();
  if (typeof window !== 'undefined') {
    window.ISAStudio = window.ISAStudio || {};
    window.ISAStudio.Schema = mod;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = mod;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var SCHEMA_VERSION = '1.0';
  var uidCounter = 0;

  function uid(prefix) {
    uidCounter += 1;
    var p = prefix ? String(prefix) : 'id';
    var rand = Math.floor(Math.random() * 0x10000).toString(36);
    return p + '_' + uidCounter.toString(36) + rand;
  }

  function deepClone(obj) {
    if (obj === null || typeof obj !== 'object') return obj;
    if (Array.isArray(obj)) {
      var arr = new Array(obj.length);
      for (var i = 0; i < obj.length; i++) arr[i] = deepClone(obj[i]);
      return arr;
    }
    var out = {};
    var keys = Object.keys(obj);
    for (var j = 0; j < keys.length; j++) {
      var k = keys[j];
      out[k] = deepClone(obj[k]);
    }
    return out;
  }

  function parseNumber(val, fallback) {
    var fb = arguments.length >= 2 ? fallback : 0;
    if (val === null || val === undefined || val === '') return fb;
    if (typeof val === 'number') return Number.isFinite(val) ? val : fb;
    if (typeof val === 'bigint') return Number(val);
    if (typeof val === 'boolean') return val ? 1 : 0;

    var s = String(val).trim().replace(/_/g, '');
    if (!s) return fb;

    var sign = 1;
    if (s[0] === '-') {
      sign = -1;
      s = s.slice(1).trim();
    } else if (s[0] === '+') {
      s = s.slice(1).trim();
    }
    if (!s) return fb;

    var parsed;
    if (/^0[xX][0-9a-fA-F]+$/.test(s)) {
      parsed = parseInt(s.slice(2), 16);
    } else if (/^0[bB][01]+$/.test(s)) {
      parsed = parseInt(s.slice(2), 2);
    } else if (/^0[oO][0-7]+$/.test(s)) {
      parsed = parseInt(s.slice(2), 8);
    } else if (/^[0-9]+(\.[0-9]+)?([eE][+-]?[0-9]+)?$/.test(s)) {
      parsed = Number(s);
    } else {
      return fb;
    }

    if (!Number.isFinite(parsed)) return fb;
    return sign * parsed;
  }

  function parseBitValue(val, width) {
    if (val === null || val === undefined || val === '') return null;
    if (typeof val === 'number') return Number.isFinite(val) ? Math.trunc(val) : null;
    if (typeof val === 'bigint') return Number(val);

    var s = String(val).trim().replace(/_/g, '');
    if (!s) return null;

    if (/^0[xX][0-9a-fA-F]+$/.test(s)) return parseInt(s.slice(2), 16);
    if (/^0[bB][01]+$/.test(s)) return parseInt(s.slice(2), 2);
    if (/^[01]+$/.test(s)) {
      // Treat exact-width bitstrings (e.g. "000", "0100000", "10") or leading-zero bitstrings as binary.
      if ((width && s.length === width) || (s.length > 1 && s[0] === '0')) {
        return parseInt(s, 2);
      }
    }
    var n = parseNumber(s, NaN);
    return Number.isFinite(n) ? Math.trunc(n) : null;
  }

  function formatHex(num, digits) {
    var d = digits === undefined || digits === null ? 2 : Math.max(1, parseInt(digits, 10) || 1);
    if (typeof num === 'bigint') {
      var neg = num < 0n;
      var absBig = neg ? -num : num;
      var sBig = absBig.toString(16).toUpperCase();
      while (sBig.length < d) sBig = '0' + sBig;
      return (neg ? '-' : '') + '0x' + sBig;
    }
    var n = parseNumber(num, 0);
    if (!Number.isFinite(n)) n = 0;
    var negative = n < 0;
    var abs = Math.floor(Math.abs(n));
    var hex = abs.toString(16).toUpperCase();
    while (hex.length < d) hex = '0' + hex;
    return (negative ? '-' : '') + '0x' + hex;
  }

  function formatBytes(bytes) {
    var b = typeof bytes === 'bigint' ? Number(bytes) : parseNumber(bytes, 0);
    if (!Number.isFinite(b) || b <= 0) return '0 B';
    var units = ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB', 'EiB'];
    var idx = 0;
    var val = b;
    while (val >= 1024 && idx < units.length - 1) {
      val /= 1024;
      idx += 1;
    }
    if (idx === 0) return Math.round(val) + ' B';
    var rounded = Math.abs(val - Math.round(val)) < 1e-6
      ? String(Math.round(val))
      : val.toFixed(val < 10 ? 2 : 1).replace(/\.0+$/, '').replace(/(\.\d*[1-9])0+$/, '$1');
    return rounded + ' ' + units[idx];
  }

  function normalizeStringArray(arr) {
    if (!Array.isArray(arr)) return [];
    var out = [];
    for (var i = 0; i < arr.length; i++) {
      var item = arr[i];
      if (item !== null && item !== undefined && String(item).trim() !== '') {
        out.push(String(item).trim());
      }
    }
    return out;
  }

  function normalizeEnum(val, allowed, fallback) {
    if (typeof val === 'string') {
      for (var i = 0; i < allowed.length; i++) {
        if (allowed[i] === val) return val;
      }
      var lower = val.toLowerCase();
      for (var j = 0; j < allowed.length; j++) {
        if (allowed[j].toLowerCase() === lower) return allowed[j];
      }
    }
    return fallback;
  }

  function normalizeSlot(slot, mode) {
    var s = slot && typeof slot === 'object' ? slot : {};
    var fieldCode = s.fieldCode !== undefined && s.fieldCode !== null
      ? String(s.fieldCode).trim()
      : 'CONST';
    var out = {
      fieldCode: fieldCode || 'CONST',
      msb: s.msb !== undefined && s.msb !== null && s.msb !== '' ? Math.trunc(parseNumber(s.msb, 0)) : null,
      lsb: s.lsb !== undefined && s.lsb !== null && s.lsb !== '' ? Math.trunc(parseNumber(s.lsb, 0)) : null,
      fixedValue: s.fixedValue !== undefined && s.fixedValue !== '' ? s.fixedValue : null,
      label: s.label !== undefined && s.label !== null ? String(s.label) : ''
    };
    if (s.bits !== undefined && s.bits !== null && s.bits !== '') {
      out.bits = Math.max(0, Math.trunc(parseNumber(s.bits, 0)));
    }
    if (mode === 'fixed') {
      if (out.msb === null) out.msb = 0;
      if (out.lsb === null) out.lsb = 0;
    }
    return out;
  }

  function normalizeISA(raw) {
    var src = raw && typeof raw === 'object' ? deepClone(raw) : {};
    var rawMeta = src.meta && typeof src.meta === 'object' ? src.meta : {};
    var encodingMode = normalizeEnum(rawMeta.encodingMode, ['fixed', 'variable'], 'fixed');

    var meta = {
      name: rawMeta.name !== undefined && rawMeta.name !== null ? String(rawMeta.name) : 'Untitled ISA',
      version: rawMeta.version !== undefined && rawMeta.version !== null ? String(rawMeta.version) : '1.0',
      author: rawMeta.author !== undefined && rawMeta.author !== null ? String(rawMeta.author) : '',
      license: rawMeta.license !== undefined && rawMeta.license !== null ? String(rawMeta.license) : 'MIT',
      description: rawMeta.description !== undefined && rawMeta.description !== null ? String(rawMeta.description) : '',
      architectureType: normalizeEnum(rawMeta.architectureType, ['harvard', 'von_neumann'], 'von_neumann'),
      encodingMode: encodingMode,
      endianness: normalizeEnum(rawMeta.endianness, ['little', 'big', 'switchable'], 'little')
    };

    var rawHw = src.hardware && typeof src.hardware === 'object' ? src.hardware : {};
    var dataWidth = Math.max(1, Math.trunc(parseNumber(rawHw.dataWidth, 32)));
    var addressWidth = Math.max(1, Math.min(64, Math.trunc(parseNumber(rawHw.addressWidth, 32))));
    var defaultInstWidth = encodingMode === 'fixed' ? 32 : 8;
    var instructionWidth = Math.max(1, Math.trunc(parseNumber(rawHw.instructionWidth, defaultInstWidth)));
    var defaultAlign = encodingMode === 'fixed' ? Math.max(1, Math.ceil(instructionWidth / 8)) : 1;
    var defaultMaxBytes = encodingMode === 'fixed' ? Math.max(1, Math.ceil(instructionWidth / 8)) : 16;
    var defaultOpcodeBits = encodingMode === 'fixed' ? 6 : 8;

    var hardware = {
      dataWidth: dataWidth,
      addressWidth: addressWidth,
      instructionWidth: instructionWidth,
      instructionAlignBytes: Math.max(1, Math.trunc(parseNumber(rawHw.instructionAlignBytes, defaultAlign))),
      maxInstructionBytes: Math.max(1, Math.trunc(parseNumber(rawHw.maxInstructionBytes, defaultMaxBytes))),
      opcodeBits: Math.max(1, Math.min(16, Math.trunc(parseNumber(rawHw.opcodeBits, defaultOpcodeBits))))
    };

    var memoryMap = Array.isArray(src.memoryMap) ? src.memoryMap.map(function (m, idx) {
      var r = m && typeof m === 'object' ? m : {};
      return {
        id: r.id ? String(r.id) : 'mem_' + idx,
        name: r.name !== undefined && r.name !== null ? String(r.name) : 'Region ' + idx,
        start: Math.max(0, parseNumber(r.start, 0)),
        size: Math.max(0, parseNumber(r.size, 0)),
        type: normalizeEnum(r.type, ['ROM', 'RAM', 'MMIO', 'STACK', 'RESERVED'], 'RAM'),
        access: normalizeEnum(r.access, ['R', 'RW', 'RX', 'RWX'], 'RW'),
        description: r.description !== undefined && r.description !== null ? String(r.description) : ''
      };
    }) : [];

    var ioPorts = Array.isArray(src.ioPorts) ? src.ioPorts.map(function (p, idx) {
      var r = p && typeof p === 'object' ? p : {};
      return {
        id: r.id ? String(r.id) : 'port_' + idx,
        address: Math.max(0, Math.trunc(parseNumber(r.address, 0))),
        width: Math.max(1, Math.trunc(parseNumber(r.width, 8))),
        direction: normalizeEnum(r.direction, ['IN', 'OUT', 'RW'], 'RW'),
        name: r.name !== undefined && r.name !== null ? String(r.name) : 'PORT_' + idx,
        protocol: r.protocol !== undefined && r.protocol !== null ? String(r.protocol) : '',
        description: r.description !== undefined && r.description !== null ? String(r.description) : ''
      };
    }) : [];

    var registerBanks = Array.isArray(src.registerBanks) ? src.registerBanks.map(function (b, bIdx) {
      var r = b && typeof b === 'object' ? b : {};
      var regs = Array.isArray(r.registers) ? r.registers.map(function (reg, rIdx) {
        var rg = reg && typeof reg === 'object' ? reg : {};
        var regIndex = rg.index === null ? null : Math.trunc(parseNumber(rg.index, rIdx));
        return {
          index: regIndex,
          name: rg.name !== undefined && rg.name !== null ? String(rg.name) : 'r' + rIdx,
          aliases: normalizeStringArray(rg.aliases),
          hardwiredZero: Boolean(rg.hardwiredZero),
          role: rg.role !== undefined && rg.role !== null ? String(rg.role) : '',
          description: rg.description !== undefined && rg.description !== null ? String(rg.description) : ''
        };
      }) : [];
      return {
        id: r.id ? String(r.id) : 'bank_' + bIdx,
        name: r.name !== undefined && r.name !== null ? String(r.name) : 'Bank ' + bIdx,
        kind: normalizeEnum(r.kind, ['GPR', 'FPR', 'CR', 'KR', 'SPECIAL'], 'GPR'),
        bitWidth: Math.max(1, Math.trunc(parseNumber(r.bitWidth, dataWidth))),
        minPrivilege: r.minPrivilege !== undefined && r.minPrivilege !== null ? String(r.minPrivilege) : 'L0',
        registers: regs
      };
    }) : [];

    var flags = Array.isArray(src.flags) ? src.flags.map(function (f, idx) {
      var r = f && typeof f === 'object' ? f : {};
      return {
        id: r.id ? String(r.id) : 'flag_' + idx,
        bit: Math.max(0, Math.trunc(parseNumber(r.bit, idx))),
        name: r.name !== undefined && r.name !== null ? String(r.name) : 'F' + idx,
        register: normalizeEnum(r.register, ['FLAGS', 'STATUS'], 'FLAGS'),
        resetValue: parseNumber(r.resetValue, 0) ? 1 : 0,
        access: normalizeEnum(r.access, ['RW', 'RO', 'W1C'], 'RW'),
        description: r.description !== undefined && r.description !== null ? String(r.description) : ''
      };
    }) : [];

    var privilegeModes = Array.isArray(src.privilegeModes) ? src.privilegeModes.map(function (pm, idx) {
      var r = pm && typeof pm === 'object' ? pm : {};
      return {
        id: r.id ? String(r.id) : 'priv_' + idx,
        level: Math.trunc(parseNumber(r.level, idx)),
        name: r.name !== undefined && r.name !== null ? String(r.name) : 'L' + idx,
        description: r.description !== undefined && r.description !== null ? String(r.description) : ''
      };
    }) : [];

    var interrupts = Array.isArray(src.interrupts) ? src.interrupts.map(function (iv, idx) {
      var r = iv && typeof iv === 'object' ? iv : {};
      return {
        vector: Math.max(0, Math.trunc(parseNumber(r.vector, idx))),
        name: r.name !== undefined && r.name !== null ? String(r.name) : 'INT_' + idx,
        kind: normalizeEnum(r.kind, ['exception', 'irq', 'syscall', 'trap'], 'irq'),
        returnAddr: normalizeEnum(r.returnAddr, ['next', 'fault'], 'next'),
        description: r.description !== undefined && r.description !== null ? String(r.description) : ''
      };
    }) : [];

    var rawMa = src.microarch && typeof src.microarch === 'object' ? src.microarch : {};
    var rawCache = rawMa.cache && typeof rawMa.cache === 'object' ? rawMa.cache : {};
    var rawVm = rawMa.virtualMemory && typeof rawMa.virtualMemory === 'object' ? rawMa.virtualMemory : {};
    var rawAbi = rawMa.abi && typeof rawMa.abi === 'object' ? rawMa.abi : {};

    var microarch = {
      pipelineStages: Array.isArray(rawMa.pipelineStages) ? rawMa.pipelineStages.map(function (st, idx) {
        var r = st && typeof st === 'object' ? st : {};
        return {
          name: r.name !== undefined && r.name !== null ? String(r.name) : 'Stage ' + idx,
          abbr: r.abbr !== undefined && r.abbr !== null ? String(r.abbr) : 'S' + idx,
          description: r.description !== undefined && r.description !== null ? String(r.description) : ''
        };
      }) : [],
      outOfOrder: Boolean(rawMa.outOfOrder),
      coprocessors: Array.isArray(rawMa.coprocessors) ? rawMa.coprocessors.map(function (cp, idx) {
        var r = cp && typeof cp === 'object' ? cp : {};
        return {
          name: r.name !== undefined && r.name !== null ? String(r.name) : 'COP' + idx,
          arch: r.arch !== undefined && r.arch !== null ? String(r.arch) : '',
          description: r.description !== undefined && r.description !== null ? String(r.description) : ''
        };
      }) : [],
      cache: {
        l1iKB: Math.max(0, parseNumber(rawCache.l1iKB, 0)),
        l1dKB: Math.max(0, parseNumber(rawCache.l1dKB, 0)),
        l2KB: Math.max(0, parseNumber(rawCache.l2KB, 0)),
        lineBytes: Math.max(0, Math.trunc(parseNumber(rawCache.lineBytes, 64))),
        associativity: rawCache.associativity !== undefined && rawCache.associativity !== null ? String(rawCache.associativity) : '',
        notes: rawCache.notes !== undefined && rawCache.notes !== null ? String(rawCache.notes) : ''
      },
      virtualMemory: {
        supported: Boolean(rawVm.supported),
        pageSizeBytes: Math.max(0, Math.trunc(parseNumber(rawVm.pageSizeBytes, 4096))),
        levels: Math.max(0, Math.trunc(parseNumber(rawVm.levels, 0))),
        translation: rawVm.translation !== undefined && rawVm.translation !== null ? String(rawVm.translation) : '',
        notes: rawVm.notes !== undefined && rawVm.notes !== null ? String(rawVm.notes) : ''
      },
      abi: {
        intReturn: rawAbi.intReturn !== undefined && rawAbi.intReturn !== null ? String(rawAbi.intReturn) : '',
        intArgs: normalizeStringArray(rawAbi.intArgs),
        fpReturn: normalizeStringArray(rawAbi.fpReturn),
        fpArgs: normalizeStringArray(rawAbi.fpArgs),
        syscallArgs: normalizeStringArray(rawAbi.syscallArgs),
        calleeSaved: normalizeStringArray(rawAbi.calleeSaved),
        stackPointer: rawAbi.stackPointer !== undefined && rawAbi.stackPointer !== null ? String(rawAbi.stackPointer) : '',
        framePointer: rawAbi.framePointer !== undefined && rawAbi.framePointer !== null ? String(rawAbi.framePointer) : '',
        linkRegister: rawAbi.linkRegister !== undefined && rawAbi.linkRegister !== null ? String(rawAbi.linkRegister) : '',
        notes: rawAbi.notes !== undefined && rawAbi.notes !== null ? String(rawAbi.notes) : ''
      }
    };

    var prefixes = Array.isArray(src.prefixes) ? src.prefixes.map(function (pf, idx) {
      var r = pf && typeof pf === 'object' ? pf : {};
      var pObj = {
        id: r.id ? String(r.id) : 'pfx_' + idx,
        name: r.name !== undefined && r.name !== null ? String(r.name) : 'PFX' + idx,
        byteValue: Math.max(0, Math.min(255, Math.trunc(parseNumber(r.byteValue, 0)))),
        kind: normalizeEnum(r.kind, ['rex', 'lock', 'extension', 'length', 'other'], 'other'),
        extendsFields: normalizeStringArray(r.extendsFields),
        extraBits: Math.max(0, Math.trunc(parseNumber(r.extraBits, r.kind === 'rex' ? 1 : 0))),
        description: r.description !== undefined && r.description !== null ? String(r.description) : ''
      };
      if (r.byteMask !== undefined && r.byteMask !== null) {
        pObj.byteMask = Math.max(0, Math.min(255, Math.trunc(parseNumber(r.byteMask, 255))));
      } else {
        pObj.byteMask = pObj.kind === 'rex' || pObj.kind === 'length' ? 0xF0 : 0xFF;
      }
      if (r.lengthBytes !== undefined && r.lengthBytes !== null) {
        pObj.lengthBytes = Math.max(1, Math.trunc(parseNumber(r.lengthBytes, 1)));
      }
      return pObj;
    }) : [];

    var allowedFieldKinds = ['opcode', 'sub_opcode', 'reg', 'imm_u', 'imm_s', 'addr', 'offset_s', 'scale', 'const', 'pad'];
    var fields = Array.isArray(src.fields) ? src.fields.map(function (fld, idx) {
      var r = fld && typeof fld === 'object' ? fld : {};
      return {
        id: r.id ? String(r.id) : 'fld_' + idx,
        code: r.code !== undefined && r.code !== null ? String(r.code).trim() : 'F' + idx,
        name: r.name !== undefined && r.name !== null ? String(r.name) : (r.code ? String(r.code) : 'Field ' + idx),
        bits: Math.max(1, Math.trunc(parseNumber(r.bits, 4))),
        kind: normalizeEnum(r.kind, allowedFieldKinds, 'imm_u'),
        bankId: r.bankId !== undefined && r.bankId !== null && r.bankId !== '' ? String(r.bankId) : null,
        defaultValue: r.defaultValue !== undefined && r.defaultValue !== null && r.defaultValue !== '' ? parseNumber(r.defaultValue, 0) : 0,
        description: r.description !== undefined && r.description !== null ? String(r.description) : ''
      };
    }) : [];

    var formats = Array.isArray(src.formats) ? src.formats.map(function (fmt, idx) {
      var r = fmt && typeof fmt === 'object' ? fmt : {};
      return {
        id: r.id ? String(r.id) : 'fmt_' + idx,
        name: r.name !== undefined && r.name !== null ? String(r.name) : 'Format ' + idx,
        description: r.description !== undefined && r.description !== null ? String(r.description) : '',
        slots: Array.isArray(r.slots) ? r.slots.map(function (s) { return normalizeSlot(s, encodingMode); }) : []
      };
    }) : [];

    var instructions = Array.isArray(src.instructions) ? src.instructions.map(function (inst, idx) {
      var r = inst && typeof inst === 'object' ? inst : {};
      var opc = r.opcode === null || r.opcode === undefined || r.opcode === '' ? null : Math.trunc(parseNumber(r.opcode, 0));
      var sop = r.subOpcode === null || r.subOpcode === undefined || r.subOpcode === '' ? null : Math.trunc(parseNumber(r.subOpcode, 0));
      var fixedBits = {};
      if (r.fixedBits && typeof r.fixedBits === 'object' && !Array.isArray(r.fixedBits)) {
        var fbKeys = Object.keys(r.fixedBits);
        for (var fk = 0; fk < fbKeys.length; fk++) {
          var key = fbKeys[fk];
          var val = r.fixedBits[key];
          if (val !== null && val !== undefined && val !== '') {
            fixedBits[key] = val;
          }
        }
      }
      var obj = {
        id: r.id ? String(r.id) : 'inst_' + idx,
        mnemonic: r.mnemonic !== undefined && r.mnemonic !== null ? String(r.mnemonic).trim() : 'OP_' + idx,
        category: r.category !== undefined && r.category !== null && String(r.category).trim() !== '' ? String(r.category).trim() : 'general',
        formatId: r.formatId !== undefined && r.formatId !== null && r.formatId !== '' ? String(r.formatId) : null,
        customSlots: Array.isArray(r.customSlots) ? r.customSlots.map(function (s) { return normalizeSlot(s, encodingMode); }) : null,
        opcode: opc,
        subOpcode: sop,
        fixedBits: fixedBits,
        allowedPrefixes: normalizeStringArray(r.allowedPrefixes),
        modifyFlags: normalizeStringArray(r.modifyFlags),
        minPrivilege: r.minPrivilege !== undefined && r.minPrivilege !== null ? String(r.minPrivilege) : (privilegeModes[0] ? privilegeModes[0].name : 'L0'),
        coprocessor: r.coprocessor !== undefined && r.coprocessor !== null && r.coprocessor !== '' ? String(r.coprocessor) : null,
        cycles: Math.max(1, Math.trunc(parseNumber(r.cycles, 1))),
        rtl: r.rtl !== undefined && r.rtl !== null ? String(r.rtl) : '',
        asmTemplate: r.asmTemplate !== undefined && r.asmTemplate !== null ? String(r.asmTemplate) : '',
        description: r.description !== undefined && r.description !== null ? String(r.description) : ''
      };
      if (r.decodeSpace !== undefined && r.decodeSpace !== null && r.decodeSpace !== '') {
        obj.decodeSpace = String(r.decodeSpace);
      }
      return obj;
    }) : [];

    return {
      schemaVersion: SCHEMA_VERSION,
      meta: meta,
      hardware: hardware,
      memoryMap: memoryMap,
      ioPorts: ioPorts,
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
  }

  function createBlankISA(mode) {
    var m = mode === 'variable' ? 'variable' : 'fixed';
    if (m === 'variable') {
      return normalizeISA({
        schemaVersion: SCHEMA_VERSION,
        meta: {
          name: 'New Variable ISA',
          version: '1.0',
          author: '',
          license: 'MIT',
          description: 'Custom variable-length byte-stream instruction set architecture.',
          architectureType: 'harvard',
          encodingMode: 'variable',
          endianness: 'little'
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
          { id: 'mem_rom', name: 'Boot ROM', start: 0x00000000, size: 0x00004000, type: 'ROM', access: 'RX', description: 'Startup code and vector table.' },
          { id: 'mem_ram', name: 'Main RAM', start: 0x00010000, size: 0x00100000, type: 'RAM', access: 'RWX', description: 'General read/write memory.' }
        ],
        ioPorts: [
          { id: 'port_tx', address: 0x00, width: 8, direction: 'OUT', name: 'CONSOLE_OUT', protocol: 'UART', description: 'Console character output.' }
        ],
        registerBanks: [
          {
            id: 'gpr',
            name: 'General Purpose Registers',
            kind: 'GPR',
            bitWidth: 32,
            minPrivilege: 'L0',
            registers: (function () {
              var regs = [];
              for (var i = 0; i < 16; i++) {
                regs.push({
                  index: i,
                  name: 'r' + i,
                  aliases: i === 0 ? ['zero'] : (i === 15 ? ['sp'] : []),
                  hardwiredZero: i === 0,
                  role: i === 0 ? 'Zero' : (i === 15 ? 'Stack Pointer' : 'GPR'),
                  description: i === 0 ? 'Hardwired zero register.' : 'General purpose register ' + i + '.'
                });
              }
              return regs;
            })()
          }
        ],
        flags: [
          { id: 'f_zf', bit: 0, name: 'ZF', register: 'FLAGS', resetValue: 0, access: 'RW', description: 'Zero flag.' },
          { id: 'f_cf', bit: 1, name: 'CF', register: 'FLAGS', resetValue: 0, access: 'RW', description: 'Carry flag.' },
          { id: 'f_of', bit: 2, name: 'OF', register: 'FLAGS', resetValue: 0, access: 'RW', description: 'Overflow flag.' },
          { id: 'f_nf', bit: 3, name: 'NF', register: 'FLAGS', resetValue: 0, access: 'RW', description: 'Negative flag.' }
        ],
        privilegeModes: [
          { id: 'priv_0', level: 0, name: 'L0', description: 'User mode.' },
          { id: 'priv_1', level: 1, name: 'L1', description: 'Kernel mode.' }
        ],
        interrupts: [
          { vector: 0, name: '#RESET', kind: 'exception', returnAddr: 'fault', description: 'Reset vector.' }
        ],
        microarch: {
          pipelineStages: [
            { name: 'Instruction Fetch', abbr: 'IF', description: 'Fetch instruction bytes.' },
            { name: 'Decode', abbr: 'ID', description: 'Decode opcode and operands.' },
            { name: 'Execute', abbr: 'EX', description: 'ALU / address execution.' },
            { name: 'Write Back', abbr: 'WB', description: 'Write result to register file.' }
          ],
          outOfOrder: false,
          coprocessors: [],
          cache: { l1iKB: 16, l1dKB: 16, l2KB: 0, lineBytes: 64, associativity: '2-way', notes: '' },
          virtualMemory: { supported: false, pageSizeBytes: 4096, levels: 0, translation: '', notes: '' },
          abi: { intReturn: 'r1', intArgs: ['r1', 'r2', 'r3', 'r4'], fpReturn: [], fpArgs: [], syscallArgs: ['r1'], calleeSaved: ['r8', 'r9'], stackPointer: 'sp', framePointer: 'r14', linkRegister: 'r13', notes: '' }
        },
        prefixes: [
          { id: 'pfx_rex', name: 'REX', byteValue: 0xE0, byteMask: 0xF0, kind: 'rex', extendsFields: ['DRG', 'SR1', 'SR2'], extraBits: 1, description: 'Register extension prefix.' }
        ],
        fields: [
          { id: 'fld_opc', code: 'OPC', name: 'Opcode', bits: 8, kind: 'opcode', bankId: null, defaultValue: 0, description: 'Primary 8-bit opcode.' },
          { id: 'fld_sop', code: 'SOP', name: 'Sub-Opcode', bits: 4, kind: 'sub_opcode', bankId: null, defaultValue: 0, description: '4-bit sub-opcode.' },
          { id: 'fld_drg', code: 'DRG', name: 'Dest Register', bits: 4, kind: 'reg', bankId: 'gpr', defaultValue: 0, description: 'Destination GPR.' },
          { id: 'fld_sr1', code: 'SR1', name: 'Source Reg 1', bits: 4, kind: 'reg', bankId: 'gpr', defaultValue: 0, description: 'First source GPR.' },
          { id: 'fld_sr2', code: 'SR2', name: 'Source Reg 2', bits: 4, kind: 'reg', bankId: 'gpr', defaultValue: 0, description: 'Second source GPR.' },
          { id: 'fld_im8', code: 'IM8', name: 'Imm8', bits: 8, kind: 'imm_u', bankId: null, defaultValue: 0, description: '8-bit immediate.' },
          { id: 'fld_a16', code: 'A16', name: 'Addr16', bits: 16, kind: 'addr', bankId: null, defaultValue: 0, description: '16-bit address.' }
        ],
        formats: [
          {
            id: 'fmt_opc',
            name: 'OPC-Only',
            description: 'Single-byte opcode-only instruction.',
            slots: [{ fieldCode: 'OPC', label: 'opcode' }]
          },
          {
            id: 'fmt_rr',
            name: 'Reg-Reg',
            description: '2-byte register-to-register instruction.',
            slots: [
              { fieldCode: 'OPC', label: 'opcode' },
              { fieldCode: 'DRG', label: 'rd' },
              { fieldCode: 'SR1', label: 'rs1' }
            ]
          }
        ],
        instructions: [
          {
            id: 'inst_nop',
            mnemonic: 'NOP',
            category: 'control',
            formatId: 'fmt_opc',
            customSlots: null,
            opcode: 0x00,
            subOpcode: null,
            fixedBits: {},
            allowedPrefixes: [],
            modifyFlags: [],
            minPrivilege: 'L0',
            coprocessor: null,
            cycles: 1,
            rtl: 'PC = PC + 1',
            asmTemplate: 'NOP',
            description: 'No operation.'
          }
        ]
      });
    }

    // Default: Fixed 32-bit starter
    return normalizeISA({
      schemaVersion: SCHEMA_VERSION,
      meta: {
        name: 'New Fixed-32 ISA',
        version: '1.0',
        author: '',
        license: 'MIT',
        description: 'Custom fixed-width 32-bit RISC instruction set architecture.',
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
        opcodeBits: 6
      },
      memoryMap: [
        { id: 'mem_rom', name: 'Boot ROM', start: 0x00000000, size: 0x00010000, type: 'ROM', access: 'RX', description: 'Boot firmware.' },
        { id: 'mem_ram', name: 'Main RAM', start: 0x10000000, size: 0x00100000, type: 'RAM', access: 'RWX', description: 'System RAM.' }
      ],
      ioPorts: [
        { id: 'port_uart', address: 0x00, width: 8, direction: 'OUT', name: 'UART_TX', protocol: 'UART', description: 'Serial transmit.' }
      ],
      registerBanks: [
        {
          id: 'gpr',
          name: 'General Purpose Registers',
          kind: 'GPR',
          bitWidth: 32,
          minPrivilege: 'U',
          registers: (function () {
            var regs = [];
            for (var i = 0; i < 16; i++) {
              regs.push({
                index: i,
                name: 'r' + i,
                aliases: i === 0 ? ['zero'] : (i === 14 ? ['sp'] : (i === 15 ? ['lr'] : [])),
                hardwiredZero: i === 0,
                role: i === 0 ? 'Zero' : (i === 14 ? 'Stack Pointer' : (i === 15 ? 'Link Register' : 'GPR')),
                description: i === 0 ? 'Hardwired zero register.' : 'General purpose register ' + i + '.'
              });
            }
            return regs;
          })()
        }
      ],
      flags: [
        { id: 'f_z', bit: 0, name: 'Z', register: 'FLAGS', resetValue: 0, access: 'RW', description: 'Zero flag.' },
        { id: 'f_c', bit: 1, name: 'C', register: 'FLAGS', resetValue: 0, access: 'RW', description: 'Carry flag.' },
        { id: 'f_n', bit: 2, name: 'N', register: 'FLAGS', resetValue: 0, access: 'RW', description: 'Negative flag.' },
        { id: 'f_v', bit: 3, name: 'V', register: 'FLAGS', resetValue: 0, access: 'RW', description: 'Overflow flag.' }
      ],
      privilegeModes: [
        { id: 'priv_u', level: 0, name: 'U', description: 'User mode.' },
        { id: 'priv_m', level: 1, name: 'M', description: 'Machine mode.' }
      ],
      interrupts: [
        { vector: 0, name: 'RESET', kind: 'exception', returnAddr: 'fault', description: 'Reset vector.' }
      ],
      microarch: {
        pipelineStages: [
          { name: 'Instruction Fetch', abbr: 'IF', description: 'Fetch 32-bit instruction word.' },
          { name: 'Instruction Decode', abbr: 'ID', description: 'Decode fields and read registers.' },
          { name: 'Execute', abbr: 'EX', description: 'ALU / branch evaluation.' },
          { name: 'Memory Access', abbr: 'MEM', description: 'Data load/store access.' },
          { name: 'Write Back', abbr: 'WB', description: 'Commit result to register bank.' }
        ],
        outOfOrder: false,
        coprocessors: [],
        cache: { l1iKB: 16, l1dKB: 16, l2KB: 0, lineBytes: 64, associativity: '2-way', notes: '' },
        virtualMemory: { supported: false, pageSizeBytes: 4096, levels: 0, translation: '', notes: '' },
        abi: { intReturn: 'r1', intArgs: ['r1', 'r2', 'r3', 'r4'], fpReturn: [], fpArgs: [], syscallArgs: ['r1'], calleeSaved: ['r8', 'r9', 'r10'], stackPointer: 'sp', framePointer: 'r13', linkRegister: 'lr', notes: '' }
      },
      prefixes: [],
      fields: [
        { id: 'fld_opc', code: 'OPC', name: 'Opcode', bits: 6, kind: 'opcode', bankId: null, defaultValue: 0, description: 'Primary 6-bit opcode.' },
        { id: 'fld_rd', code: 'RD', name: 'Dest Reg', bits: 4, kind: 'reg', bankId: 'gpr', defaultValue: 0, description: 'Destination register.' },
        { id: 'fld_rs1', code: 'RS1', name: 'Src Reg 1', bits: 4, kind: 'reg', bankId: 'gpr', defaultValue: 0, description: 'Source register 1.' },
        { id: 'fld_rs2', code: 'RS2', name: 'Src Reg 2', bits: 4, kind: 'reg', bankId: 'gpr', defaultValue: 0, description: 'Source register 2.' },
        { id: 'fld_fn', code: 'FUNCT', name: 'Function', bits: 14, kind: 'sub_opcode', bankId: null, defaultValue: 0, description: 'Function / sub-opcode.' },
        { id: 'fld_imm', code: 'IMM18', name: 'Imm18', bits: 18, kind: 'imm_s', bankId: null, defaultValue: 0, description: '18-bit signed immediate.' }
      ],
      formats: [
        {
          id: 'fmt_r',
          name: 'R-Type',
          description: '3-register ALU instruction.',
          slots: [
            { fieldCode: 'OPC', msb: 31, lsb: 26, fixedValue: null, label: 'opcode' },
            { fieldCode: 'RD', msb: 25, lsb: 22, fixedValue: null, label: 'rd' },
            { fieldCode: 'RS1', msb: 21, lsb: 18, fixedValue: null, label: 'rs1' },
            { fieldCode: 'RS2', msb: 17, lsb: 14, fixedValue: null, label: 'rs2' },
            { fieldCode: 'FUNCT', msb: 13, lsb: 0, fixedValue: null, label: 'funct' }
          ]
        },
        {
          id: 'fmt_i',
          name: 'I-Type',
          description: 'Register + signed 18-bit immediate.',
          slots: [
            { fieldCode: 'OPC', msb: 31, lsb: 26, fixedValue: null, label: 'opcode' },
            { fieldCode: 'RD', msb: 25, lsb: 22, fixedValue: null, label: 'rd' },
            { fieldCode: 'RS1', msb: 21, lsb: 18, fixedValue: null, label: 'rs1' },
            { fieldCode: 'IMM18', msb: 17, lsb: 0, fixedValue: null, label: 'imm' }
          ]
        }
      ],
      instructions: [
        {
          id: 'inst_nop',
          mnemonic: 'NOP',
          category: 'control',
          formatId: 'fmt_i',
          customSlots: null,
          opcode: 0x00,
          subOpcode: null,
          fixedBits: { RD: 0, RS1: 0, IMM18: 0 },
          allowedPrefixes: [],
          modifyFlags: [],
          minPrivilege: 'U',
          coprocessor: null,
          cycles: 1,
          rtl: 'PC = PC + 4',
          asmTemplate: 'NOP',
          description: 'No operation.'
        }
      ]
    });
  }

  function buildFieldMap(isa) {
    var map = {};
    var fields = (isa && Array.isArray(isa.fields)) ? isa.fields : [];
    for (var i = 0; i < fields.length; i++) {
      var f = fields[i];
      if (f && f.code) map[f.code] = f;
    }
    return map;
  }

  function getInstructionSlots(isa, inst) {
    if (!inst || typeof inst !== 'object') return [];
    // Allow passing a format object directly (has slots array and no formatId/customSlots)
    if (Array.isArray(inst.slots) && inst.formatId === undefined && inst.customSlots === undefined) {
      return inst.slots;
    }
    if (Array.isArray(inst.customSlots)) {
      return inst.customSlots;
    }
    if (inst.formatId && isa && Array.isArray(isa.formats)) {
      for (var i = 0; i < isa.formats.length; i++) {
        if (isa.formats[i] && isa.formats[i].id === inst.formatId) {
          return Array.isArray(isa.formats[i].slots) ? isa.formats[i].slots : [];
        }
      }
    }
    return [];
  }

  function isHexLiteralCode(code) {
    return typeof code === 'string' && /^0[xX][0-9a-fA-F]+$/.test(code.trim());
  }

  function isBinLiteralCode(code) {
    return typeof code === 'string' && /^0[bB][01]+$/.test(code.trim());
  }

  function resolveFixedBitForSlot(inst, slot, index, field, width) {
    var fb = inst && inst.fixedBits && typeof inst.fixedBits === 'object' ? inst.fixedBits : null;
    var raw = undefined;

    if (fb) {
      if (Object.prototype.hasOwnProperty.call(fb, String(index))) {
        raw = fb[String(index)];
      } else if (slot.label && Object.prototype.hasOwnProperty.call(fb, slot.label)) {
        raw = fb[slot.label];
      } else if (slot.fieldCode && Object.prototype.hasOwnProperty.call(fb, slot.fieldCode)) {
        raw = fb[slot.fieldCode];
      }
    }

    if (raw !== undefined && raw !== null && raw !== '') {
      return parseBitValue(raw, width);
    }

    var kind = field ? field.kind : (slot.fieldCode === 'CONST' ? 'const' : null);
    if (kind === 'opcode' && inst && inst.opcode !== null && inst.opcode !== undefined) {
      return Math.trunc(parseNumber(inst.opcode, 0));
    }
    if (kind === 'sub_opcode' && inst && inst.subOpcode !== null && inst.subOpcode !== undefined) {
      return Math.trunc(parseNumber(inst.subOpcode, 0));
    }
    if (slot.fixedValue !== null && slot.fixedValue !== undefined && slot.fixedValue !== '') {
      return parseBitValue(slot.fixedValue, width);
    }
    if (isHexLiteralCode(slot.fieldCode)) {
      return parseInt(slot.fieldCode.trim().slice(2), 16);
    }
    if (isBinLiteralCode(slot.fieldCode)) {
      return parseInt(slot.fieldCode.trim().slice(2), 2);
    }
    if (kind === 'pad' || kind === 'const') {
      if (field && field.defaultValue !== undefined && field.defaultValue !== null) {
        return Math.trunc(parseNumber(field.defaultValue, 0));
      }
      return 0;
    }
    return null;
  }

  function computeInstructionLayout(isa, inst) {
    var mode = (isa && isa.meta && isa.meta.encodingMode === 'variable') ? 'variable' : 'fixed';
    var hw = (isa && isa.hardware) ? isa.hardware : { instructionWidth: mode === 'fixed' ? 32 : 8 };
    var fieldMap = buildFieldMap(isa);
    var slots = getInstructionSlots(isa, inst);
    var segments = [];
    var errors = [];
    var fixedMaskBigInt = 0n;
    var fixedValueBigInt = 0n;

    if (!slots || slots.length === 0) {
      return {
        mode: mode,
        totalBits: 0,
        totalBytes: 0,
        aligned: false,
        segments: [],
        fixedMaskBigInt: 0n,
        fixedValueBigInt: 0n,
        error: 'Empty instruction format (no slots defined).'
      };
    }

    if (mode === 'fixed') {
      var instWidth = Math.max(1, Math.trunc(parseNumber(hw.instructionWidth, 32)));
      var occupiedMask = 0n;
      var totalBits = 0;
      var hasOverlap = false;
      var outOfRange = false;

      for (var i = 0; i < slots.length; i++) {
        var slot = slots[i] || {};
        var code = slot.fieldCode ? String(slot.fieldCode).trim() : 'CONST';
        var field = fieldMap[code] || null;
        var msb = Math.trunc(parseNumber(slot.msb, 0));
        var lsb = Math.trunc(parseNumber(slot.lsb, 0));
        var bits = msb >= lsb ? (msb - lsb + 1) : 0;

        if (msb < lsb || lsb < 0) {
          errors.push('Slot #' + i + ' (' + code + ') has invalid bit range [' + msb + ':' + lsb + '].');
          outOfRange = true;
        }
        if (msb >= instWidth) {
          errors.push('Slot #' + i + ' (' + code + ') msb ' + msb + ' exceeds instructionWidth ' + instWidth + '.');
          outOfRange = true;
        }

        var kind = field
          ? field.kind
          : (code === 'CONST' || isHexLiteralCode(code) || isBinLiteralCode(code) ? 'const' : 'imm_u');
        var label = slot.label ? String(slot.label) : (field ? field.code : code);
        var fixedVal = bits > 0 ? resolveFixedBitForSlot(inst, slot, i, field, bits) : null;
        var bitOffset = Math.max(0, (instWidth - 1) - msb);
        var byteOffset = Math.floor(bitOffset / 8);

        if (bits > 0 && lsb >= 0) {
          var slotMask = ((1n << BigInt(bits)) - 1n) << BigInt(lsb);
          if ((occupiedMask & slotMask) !== 0n) {
            hasOverlap = true;
            errors.push('Slot #' + i + ' (' + code + ' [' + msb + ':' + lsb + ']) overlaps another slot.');
          }
          occupiedMask |= slotMask;
          totalBits += bits;

          if (fixedVal !== null) {
            var valMask = (1n << BigInt(bits)) - 1n;
            var clamped = BigInt(fixedVal) & valMask;
            fixedMaskBigInt |= slotMask;
            fixedValueBigInt |= (clamped << BigInt(lsb));
          }
        }

        segments.push({
          index: i,
          fieldCode: code,
          label: label,
          kind: kind,
          bits: bits,
          msb: msb,
          lsb: lsb,
          bitOffset: bitOffset,
          byteOffset: byteOffset,
          nibbleOffset: Math.floor(bitOffset / 4),
          fixedValue: fixedVal,
          bankId: field ? field.bankId : null
        });
      }

      var aligned = !hasOverlap && !outOfRange && totalBits === instWidth;
      return {
        mode: 'fixed',
        totalBits: totalBits,
        totalBytes: Math.ceil(totalBits / 8),
        aligned: aligned,
        segments: segments,
        fixedMaskBigInt: fixedMaskBigInt,
        fixedValueBigInt: fixedValueBigInt,
        error: errors.length > 0 ? errors.join(' ') : null
      };
    }

    // Variable mode: sequential byte/nibble stream starting at bitOffset 0 (MSB of byte 0)
    var bitOffsetVar = 0;
    for (var j = 0; j < slots.length; j++) {
      var vSlot = slots[j] || {};
      var vCode = vSlot.fieldCode ? String(vSlot.fieldCode).trim() : 'CONST';
      var vField = fieldMap[vCode] || null;
      var vBits = 0;
      var vKind = 'imm_u';

      if (vField) {
        vBits = (vSlot.bits && vSlot.bits > 0) ? Math.trunc(vSlot.bits) : vField.bits;
        vKind = vField.kind;
      } else if (isHexLiteralCode(vCode)) {
        var hexLen = vCode.slice(2).length;
        vBits = (vSlot.bits && vSlot.bits > 0) ? Math.trunc(vSlot.bits) : Math.max(4, hexLen * 4);
        vKind = 'const';
      } else if (isBinLiteralCode(vCode)) {
        var binLen = vCode.slice(2).length;
        vBits = (vSlot.bits && vSlot.bits > 0) ? Math.trunc(vSlot.bits) : Math.max(1, binLen);
        vKind = 'const';
      } else if (vCode === 'CONST' || vCode === 'PAD') {
        vBits = (vSlot.bits && vSlot.bits > 0) ? Math.trunc(vSlot.bits) : 4;
        vKind = vCode === 'PAD' ? 'pad' : 'const';
      } else if (vSlot.bits && vSlot.bits > 0) {
        vBits = Math.trunc(vSlot.bits);
        vKind = 'imm_u';
      } else {
        errors.push('Unknown field code "' + vCode + '" at slot #' + j + '.');
        vBits = 0;
      }

      var vLabel = vSlot.label ? String(vSlot.label) : (vField ? vField.code : vCode);
      var vFixedVal = vBits > 0 ? resolveFixedBitForSlot(inst, vSlot, j, vField, vBits) : null;
      var vByteOffset = Math.floor(bitOffsetVar / 8);

      segments.push({
        index: j,
        fieldCode: vCode,
        label: vLabel,
        kind: vKind,
        bits: vBits,
        msb: vBits > 0 ? vBits - 1 : 0,
        lsb: 0,
        bitOffset: bitOffsetVar,
        byteOffset: vByteOffset,
        nibbleOffset: Math.floor(bitOffsetVar / 4),
        fixedValue: vFixedVal,
        bankId: vField ? vField.bankId : null
      });

      bitOffsetVar += vBits;
    }

    var varTotalBits = bitOffsetVar;
    var varTotalBytes = Math.ceil(varTotalBits / 8);

    // Pack fixedMaskBigInt / fixedValueBigInt big-endian across the instruction stream
    for (var sIdx = 0; sIdx < segments.length; sIdx++) {
      var seg = segments[sIdx];
      if (seg.bits > 0 && seg.fixedValue !== null) {
        var shift = BigInt(varTotalBits - seg.bitOffset - seg.bits);
        var segMask = (1n << BigInt(seg.bits)) - 1n;
        var segVal = BigInt(seg.fixedValue) & segMask;
        fixedMaskBigInt |= (segMask << shift);
        fixedValueBigInt |= (segVal << shift);
      }
    }

    var varAligned = errors.length === 0 && varTotalBits > 0 && (varTotalBits % 8 === 0);
    return {
      mode: 'variable',
      totalBits: varTotalBits,
      totalBytes: varTotalBytes,
      aligned: varAligned,
      segments: segments,
      fixedMaskBigInt: fixedMaskBigInt,
      fixedValueBigInt: fixedValueBigInt,
      error: errors.length > 0 ? errors.join(' ') : null
    };
  }

  return {
    SCHEMA_VERSION: SCHEMA_VERSION,
    createBlankISA: createBlankISA,
    normalizeISA: normalizeISA,
    getInstructionSlots: getInstructionSlots,
    computeInstructionLayout: computeInstructionLayout,
    parseNumber: parseNumber,
    parseBitValue: parseBitValue,
    formatHex: formatHex,
    formatBytes: formatBytes,
    uid: uid,
    deepClone: deepClone
  };
});
