#!/usr/bin/env node
'use strict';

/**
 * ISA Studio - Comprehensive Node.js Verification Suite
 * Tests: module loading, presets, Hayneko v1/v2 import/export,
 * Auditor fault detection, Codec assemble/disassemble round-trips,
 * and all 6 standard exporters for fixed & variable ISAs.
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const JS_DIR = path.resolve(__dirname, '..', 'js');

let passed = 0;
let failed = 0;
const failures = [];

function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`  [PASS] ${name}`);
  } catch (err) {
    failed += 1;
    const msg = err && err.message ? err.message : String(err);
    failures.push({ name, error: msg });
    console.error(`  [FAIL] ${name}\n         ${msg}`);
  }
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg || 'Assertion failed');
}

function assertEqual(actual, expected, msg) {
  if (actual !== expected) {
    throw new Error(`${msg || 'Expected equality'}: actual=${JSON.stringify(actual)} expected=${JSON.stringify(expected)}`);
  }
}

function assertIncludes(str, needle, msg) {
  if (typeof str !== 'string' || !str.includes(needle)) {
    throw new Error(`${msg || 'Expected substring'}: missing ${JSON.stringify(needle)}`);
  }
}

// ============================================================================
// 1. Module Loading
// ============================================================================
console.log('\n=== 1. Module Loading ===');

let Schema, Presets, HaynekoIO, Auditor, Codec, Exporters;

test('Load schema.js, presets.js, hayneko-io.js, auditor.js, codec.js, exporters.js cleanly', () => {
  Schema = require(path.join(JS_DIR, 'schema.js'));
  Presets = require(path.join(JS_DIR, 'presets.js'));
  HaynekoIO = require(path.join(JS_DIR, 'hayneko-io.js'));
  Auditor = require(path.join(JS_DIR, 'auditor.js'));
  Codec = require(path.join(JS_DIR, 'codec.js'));
  Exporters = require(path.join(JS_DIR, 'exporters.js'));

  assert(Schema && typeof Schema.normalizeISA === 'function', 'Schema.normalizeISA missing');
  assert(typeof Schema.createBlankISA === 'function', 'Schema.createBlankISA missing');
  assert(typeof Schema.computeInstructionLayout === 'function', 'Schema.computeInstructionLayout missing');
  assert(Presets && typeof Presets.list === 'function' && typeof Presets.get === 'function', 'Presets API missing');
  assert(HaynekoIO && typeof HaynekoIO.importHaynekoJSON === 'function' && typeof HaynekoIO.exportHaynekoJSON === 'function', 'HaynekoIO API missing');
  assert(Auditor && typeof Auditor.audit === 'function', 'Auditor.audit missing');
  assert(Codec && typeof Codec.assembleLine === 'function' && typeof Codec.assembleProgram === 'function' && typeof Codec.disassembleBytes === 'function', 'Codec API missing');
  assert(Exporters && typeof Exporters.exportFormat === 'function' && typeof Exporters.formats === 'function', 'Exporters API missing');
});

// ============================================================================
// 2. Presets Normalization & Audit
// ============================================================================
console.log('\n=== 2. Presets Normalization & Audit ===');

const PRESET_IDS = ['rv32-mini', 'toy-16', 'hayneko-arch32s'];

test('Presets.list() returns all 3 expected presets', () => {
  const list = Presets.list();
  assert(Array.isArray(list) && list.length >= 3, 'Expected at least 3 presets');
  const ids = list.map((p) => p.id);
  for (const id of PRESET_IDS) {
    assert(ids.includes(id), `Missing preset id: ${id}`);
  }
});

for (const presetId of PRESET_IDS) {
  test(`Preset "${presetId}" normalizes cleanly and passes Auditor.audit with 0 errors`, () => {
    const raw = Presets.get(presetId);
    assert(raw && raw.meta && raw.meta.name, `Preset ${presetId} returned invalid object`);
    const norm = Schema.normalizeISA(raw);
    assert(Array.isArray(norm.instructions) && norm.instructions.length > 0, `Preset ${presetId} has no instructions`);

    const report = Auditor.audit(norm);
    assert(report && report.summary, 'Audit report missing summary');
    assertEqual(report.errors.length, 0, `${presetId} audit errors: ${JSON.stringify(report.errors)}`);
    assertEqual(report.summary.errorCount, 0, `${presetId} summary.errorCount`);
    assert(Array.isArray(report.opcodeMatrix) && report.opcodeMatrix.length > 0, `${presetId} opcodeMatrix empty`);

    // Check every instruction has a valid layout
    for (const inst of norm.instructions) {
      const lay = Schema.computeInstructionLayout(norm, inst);
      assert(!lay.error, `${presetId} instruction ${inst.mnemonic} layout error: ${lay.error}`);
      assert(lay.aligned, `${presetId} instruction ${inst.mnemonic} not aligned`);
    }
  });
}

test('Blank fixed and variable ISAs normalize and audit with 0 errors', () => {
  for (const mode of ['fixed', 'variable']) {
    const blank = Schema.normalizeISA(Schema.createBlankISA(mode));
    assertEqual(blank.meta.encodingMode, mode, 'Blank ISA mode mismatch');
    const report = Auditor.audit(blank);
    assertEqual(report.errors.length, 0, `Blank ${mode} ISA audit errors: ${JSON.stringify(report.errors)}`);
  }
});

// ============================================================================
// 3. Real Hayneko JSON Import / Export (v1 & v2)
// ============================================================================
console.log('\n=== 3. Real Hayneko JSON Import / Export ===');

const V1_PATH = path.join(ROOT, 'HaynekoArch32VM_python', 'hayneko_arch32S-v1.json');
const V2_PATH = path.join(ROOT, 'HaynekoArch32VM_python', 'hayneko_arch32S-v2.json');

test('HaynekoIO.isHaynekoJSON distinguishes Hayneko JSON from Canonical JSON', () => {
  const v1Raw = JSON.parse(fs.readFileSync(V1_PATH, 'utf8'));
  const canon = Presets.get('rv32-mini');
  assertEqual(HaynekoIO.isHaynekoJSON(v1Raw), true, 'Expected v1Raw to be detected as Hayneko JSON');
  assertEqual(HaynekoIO.isHaynekoJSON(canon), false, 'Expected canonical ISA not to be detected as Hayneko JSON');
});

for (const [label, filePath, minInsts] of [
  ['hayneko_arch32S-v1.json', V1_PATH, 100],
  ['hayneko_arch32S-v2.json', V2_PATH, 400]
]) {
  test(`Import & re-export real repo file ${label}`, () => {
    assert(fs.existsSync(filePath), `File not found: ${filePath}`);
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    assertEqual(HaynekoIO.isHaynekoJSON(raw), true, `${label} should be recognized as Hayneko JSON`);

    const imported = HaynekoIO.importHaynekoJSON(raw);
    assert(imported && imported.schemaVersion === '1.0', 'Imported ISA missing schemaVersion');
    assertEqual(imported.meta.encodingMode, 'variable', 'Imported Hayneko ISA should be variable mode');
    assert(imported.instructions.length >= minInsts, `Expected >=${minInsts} instructions, got ${imported.instructions.length}`);
    assert(imported.registerBanks.length >= 2, 'Expected multiple register banks');
    assert(imported.flags.length >= 4, 'Expected flags imported');
    assert(imported.interrupts.length >= 4, 'Expected interrupts imported');
    assert(imported.ioPorts.length >= 4, 'Expected I/O ports imported');
    assert(imported.prefixes.length >= 1, 'Expected prefixes imported');

    // Every imported instruction must compute a clean byte-aligned layout
    let unaligned = 0;
    for (const inst of imported.instructions) {
      const lay = Schema.computeInstructionLayout(imported, inst);
      if (lay.error || !lay.aligned) unaligned += 1;
    }
    assertEqual(unaligned, 0, `${label} had ${unaligned} unaligned/error instruction layouts`);

    // Export back to Hayneko JSON and verify valid JSON + re-importability
    const exported = HaynekoIO.exportHaynekoJSON(imported);
    const jsonText = JSON.stringify(exported, null, 2);
    const reparsed = JSON.parse(jsonText);
    assertEqual(HaynekoIO.isHaynekoJSON(reparsed), true, `Re-exported ${label} must pass isHaynekoJSON`);
    assert(reparsed.instructions && typeof reparsed.instructions === 'object', 'Exported JSON missing instructions map');
    assert(reparsed.encode && typeof reparsed.encode === 'object', 'Exported JSON missing encode map');
    assert(reparsed.registers && typeof reparsed.registers === 'object', 'Exported JSON missing registers');

    const reimported = HaynekoIO.importHaynekoJSON(reparsed);
    assertEqual(reimported.instructions.length, imported.instructions.length, `${label} round-trip instruction count mismatch`);
  });
}

// ============================================================================
// 4. Auditor Intentional Fault Detection
// ============================================================================
console.log('\n=== 4. Auditor Intentional Fault Detection ===');

function hasIssue(report, severity, codeOrPattern) {
  const list = severity === 'error' ? report.errors : severity === 'warning' ? report.warnings : [...report.errors, ...report.warnings];
  return list.some((iss) => {
    if (typeof codeOrPattern === 'string') return iss.code === codeOrPattern;
    return codeOrPattern.test(iss.code || '') || codeOrPattern.test(iss.messageEn || '') || codeOrPattern.test(iss.message || '');
  });
}

test('Auditor catches fixed bit-mask collision', () => {
  const isa = Presets.get('rv32-mini');
  // Clone ADD with identical opcode & fixedBits as SUB or ADD itself
  const add = isa.instructions.find((i) => i.mnemonic === 'ADD');
  assert(add, 'ADD not found in rv32-mini');
  const dup = Schema.deepClone(add);
  dup.id = 'fault_coll';
  dup.mnemonic = 'ADD_COLLIDE';
  isa.instructions.push(dup);

  const report = Auditor.audit(isa);
  assert(report.errors.length > 0, 'Expected collision error');
  assert(hasIssue(report, 'error', /COLLISION/i), `Expected COLLISION error, got: ${JSON.stringify(report.errors)}`);
});

test('Auditor catches fixed bit-width mismatch', () => {
  const isa = Presets.get('rv32-mini');
  // Shorten a format so totalBits !== 32
  isa.formats.push({
    id: 'fmt_bad_width',
    name: 'BadWidth',
    description: '24-bit format in 32-bit ISA',
    slots: [
      { fieldCode: 'RD', msb: 11, lsb: 7, label: 'rd' },
      { fieldCode: 'OPCODE', msb: 6, lsb: 0, label: 'opcode' }
    ]
  });
  isa.instructions.push({
    id: 'fault_width',
    mnemonic: 'BADW',
    category: 'System',
    formatId: 'fmt_bad_width',
    opcode: 0x7F,
    fixedBits: {}
  });

  const report = Auditor.audit(isa);
  assert(hasIssue(report, 'error', /WIDTH|GAP|MISMATCH/i), `Expected width/gap error, got: ${JSON.stringify(report.errors)}`);
});

test('Auditor catches variable OPC/SOP duplicate', () => {
  const isa = Presets.get('hayneko-arch32s');
  const target = isa.instructions.find((i) => i.subOpcode !== null && i.subOpcode !== undefined) || isa.instructions[0];
  const dup = Schema.deepClone(target);
  dup.id = 'fault_var_dup';
  dup.mnemonic = 'VAR_COLLIDE';
  isa.instructions.push(dup);

  const report = Auditor.audit(isa);
  assert(report.errors.length > 0, 'Expected variable OPC/SOP duplicate error');
  assert(hasIssue(report, 'error', /COLLISION|DUP|OPC|SOP/i), `Expected OPC/SOP collision error, got: ${JSON.stringify(report.errors)}`);
});

test('Auditor catches variable nibble misalignment (totalBits % 8 !== 0)', () => {
  const isa = Presets.get('hayneko-arch32s');
  isa.formats.push({
    id: 'fmt_bad_nibble',
    name: 'Misaligned12b',
    description: '12-bit unaligned format',
    slots: [
      { fieldCode: 'OPC', label: 'OPC' }, // 8 bits
      { fieldCode: 'DRG', label: 'DRG' }  // 4 bits -> 12 bits total!
    ]
  });
  isa.instructions.push({
    id: 'fault_nibble',
    mnemonic: 'BADNIB',
    category: 'System',
    formatId: 'fmt_bad_nibble',
    opcode: 0xCE
  });

  const report = Auditor.audit(isa);
  assert(hasIssue(report, 'error', /ALIGN|NIBBLE|BYTE/i), `Expected nibble/byte alignment error, got: ${JSON.stringify(report.errors)}`);
});

test('Auditor catches register overflow without REX', () => {
  const isa = Presets.get('hayneko-arch32s');
  // Remove REX prefix so 4-bit DRG/SR1 cannot address 32 GPRs
  isa.prefixes = isa.prefixes.filter((p) => p.kind !== 'rex');
  const report = Auditor.audit(isa);
  assert(hasIssue(report, 'any', /REG.*OVERFLOW|REX|CAPACITY/i), `Expected register overflow warning/error, got warnings=${JSON.stringify(report.warnings)} errors=${JSON.stringify(report.errors)}`);
});

test('Auditor catches flag duplicate bit', () => {
  const isa = Presets.get('rv32-mini');
  const existing = isa.flags[0];
  isa.flags.push({
    id: 'fault_flag_dup',
    bit: existing.bit,
    name: 'DUP_FLAG',
    register: existing.register,
    resetValue: 0,
    access: 'RW',
    description: 'Duplicate flag bit'
  });

  const report = Auditor.audit(isa);
  assert(hasIssue(report, 'error', /FLAG/i), `Expected flag duplicate error, got: ${JSON.stringify(report.errors)}`);
});

test('Auditor catches memory map overlap', () => {
  const isa = Presets.get('rv32-mini');
  const rom = isa.memoryMap[0];
  isa.memoryMap.push({
    id: 'fault_mem_ovl',
    name: 'Overlapping Region',
    start: rom.start + 0x1000,
    size: 0x4000,
    type: 'RAM',
    access: 'RW',
    description: 'Overlaps Boot ROM'
  });

  const report = Auditor.audit(isa);
  assert(hasIssue(report, 'error', /MEM.*OVERLAP/i), `Expected memory overlap error, got: ${JSON.stringify(report.errors)}`);
});

test('Auditor catches I/O port address duplicate', () => {
  const isa = Presets.get('rv32-mini');
  const p0 = isa.ioPorts[0];
  isa.ioPorts.push({
    id: 'fault_port_dup',
    address: p0.address,
    width: 8,
    direction: 'RW',
    name: 'DUP_PORT',
    protocol: 'UART',
    description: 'Duplicate port address'
  });

  const report = Auditor.audit(isa);
  assert(hasIssue(report, 'error', /PORT/i), `Expected port duplicate error, got: ${JSON.stringify(report.errors)}`);
});

// ============================================================================
// 5. Codec Assemble -> Disassemble Round-Trips
// ============================================================================
console.log('\n=== 5. Codec Round-Trips ===');

test('RV32-Mini fixed 32-bit instruction round-trips (R, I, S, B, U, J + aliases)', () => {
  const isa = Presets.get('rv32-mini');
  const lines = [
    'ADD x3, x1, x2',
    'SUB a0, sp, t0',
    'ADDI x5, x0, -16',
    'LW x6, 8(x2)',
    'SW x6, 12(x2)',
    'BEQ x1, x2, 16',
    'LUI x7, 0x12345',
    'JAL x1, 32'
  ];

  for (const line of lines) {
    const asm = Codec.assembleLine(isa, line);
    assert(asm.ok, `RV32 assemble failed for "${line}": ${asm.error}`);
    assertEqual(asm.bytes.length, 4, `RV32 "${line}" should be 4 bytes`);
    const dis = Codec.disassembleBytes(isa, asm.bytes);
    assert(dis.ok && dis.items.length === 1, `RV32 disassemble failed for "${line}": ${JSON.stringify(dis.errors)}`);
    assertEqual(dis.items[0].mnemonic, asm.mnemonic, `RV32 mnemonic mismatch for "${line}"`);
    // Re-assemble the disassembled output and verify identical bytes!
    const reasm = Codec.assembleLine(isa, dis.items[0].asm);
    assert(reasm.ok, `RV32 re-assemble failed for "${dis.items[0].asm}": ${reasm.error}`);
    assertEqual(reasm.hex, asm.hex, `RV32 round-trip hex mismatch for "${line}" -> "${dis.items[0].asm}"`);
  }

  // Full sample program
  const sample = Presets.getSampleAsm('rv32-mini');
  const prog = Codec.assembleProgram(isa, sample);
  assert(prog.ok, `RV32 sample program failed: ${JSON.stringify(prog.errors)}`);
  assert(prog.bytes.length >= 16, 'RV32 sample program too short');
  const disProg = Codec.disassembleBytes(isa, prog.bytes);
  assert(disProg.ok && disProg.items.length > 0, `RV32 sample disassemble failed: ${JSON.stringify(disProg.errors)}`);
});

test('Toy-16 fixed 16-bit instruction round-trips', () => {
  const isa = Presets.get('toy-16');
  const sample = Presets.getSampleAsm('toy-16');
  const prog = Codec.assembleProgram(isa, sample);
  assert(prog.ok, `Toy-16 sample program failed: ${JSON.stringify(prog.errors)}`);
  assert(prog.bytes.length >= 8 && prog.bytes.length % 2 === 0, 'Toy-16 program length invalid');

  const dis = Codec.disassembleBytes(isa, prog.bytes);
  assert(dis.ok && dis.items.length === prog.bytes.length / 2, `Toy-16 disassemble failed: ${JSON.stringify(dis.errors)}`);

  // Spot-check single instruction round-trips
  for (const item of dis.items) {
    const reasm = Codec.assembleLine(isa, item.asm);
    assert(reasm.ok, `Toy-16 re-assemble failed for "${item.asm}": ${reasm.error}`);
    assertEqual(reasm.hex.replace(/\s+/g, ''), item.rawHex.replace(/\s+/g, ''), `Toy-16 hex mismatch for "${item.asm}"`);
  }
});

test('Hayneko_Arch32S variable-length round-trips including high registers triggering REX prefix', () => {
  const isa = Presets.get('hayneko-arch32s');

  // Low-register instruction (no REX)
  const lowAsm = Codec.assembleLine(isa, 'ADD r1, r2, r3');
  assert(lowAsm.ok, `Hayneko low-reg ADD failed: ${lowAsm.error}`);
  assertEqual(lowAsm.prefixesUsed.length, 0, 'Low-reg ADD should not need REX');

  // High-register instruction triggering automatic REX prefix!
  const highAsm = Codec.assembleLine(isa, 'ADD r20, r18, r3');
  assert(highAsm.ok, `Hayneko high-reg ADD failed: ${highAsm.error}`);
  assert(highAsm.prefixesUsed.length > 0, `Expected auto-REX prefix for r20/r18, got prefixesUsed=${JSON.stringify(highAsm.prefixesUsed)}`);
  assert(highAsm.bytes.length === lowAsm.bytes.length + 1, 'REX prefix should add 1 byte');
  assertEqual(highAsm.bytes[0] & 0xF0, 0xE0, `Expected REX byte 0xE?, got 0x${highAsm.bytes[0].toString(16)}`);

  const highDis = Codec.disassembleBytes(isa, highAsm.bytes);
  assert(highDis.ok && highDis.items.length === 1, `Hayneko high-reg disassemble failed: ${JSON.stringify(highDis.errors)}`);
  assertEqual(highDis.items[0].mnemonic, 'ADD', 'High-reg disassembled mnemonic mismatch');
  assert(highDis.items[0].asm.includes('r20') || highDis.items[0].asm.includes('d4'), `Expected high register r20/d4 in "${highDis.items[0].asm}"`);
  assert(highDis.items[0].asm.includes('r18') || highDis.items[0].asm.includes('d2'), `Expected high register r18/d2 in "${highDis.items[0].asm}"`);

  // Re-assemble the disassembled high-register instruction and check identical bytes!
  const reHigh = Codec.assembleLine(isa, highDis.items[0].asm);
  assert(reHigh.ok, `Hayneko high-reg re-assemble failed for "${highDis.items[0].asm}": ${reHigh.error}`);
  assertEqual(reHigh.hex, highAsm.hex, `Hayneko high-reg round-trip hex mismatch`);

  // Full Hayneko sample program
  const sample = Presets.getSampleAsm('hayneko-arch32s');
  const prog = Codec.assembleProgram(isa, sample);
  assert(prog.ok, `Hayneko sample program failed: ${JSON.stringify(prog.errors)}`);
  assert(prog.bytes.length >= 10, 'Hayneko sample program too short');
  const disProg = Codec.disassembleBytes(isa, prog.bytes);
  assert(disProg.ok && disProg.items.length > 0, `Hayneko sample disassemble failed: ${JSON.stringify(disProg.errors)}`);
});

// ============================================================================
// 6. All 6 Exporters (Fixed & Variable ISAs)
// ============================================================================
console.log('\n=== 6. Multi-Format Exporters ===');

test('Exporters.formats() returns all 6 expected formats', () => {
  const fmts = Exporters.formats();
  assertEqual(fmts.length, 6, 'Expected 6 export formats');
  const ids = fmts.map((f) => f.id);
  for (const expected of ['systemverilog', 'systemrdl', 'sleigh', 'canonical-json', 'hayneko-json', 'markdown']) {
    assert(ids.includes(expected), `Missing exporter format: ${expected}`);
  }
});

for (const presetId of ['rv32-mini', 'hayneko-arch32s']) {
  test(`All 6 exporters produce valid output with expected sections for ${presetId}`, () => {
    const isa = Presets.get(presetId);

    // 1. SystemVerilog (.sv)
    const sv = Exporters.exportFormat(isa, 'systemverilog');
    assert(sv.length > 500, `${presetId} .sv output too short`);
    assertIncludes(sv, 'package ', `${presetId} .sv missing package`);
    assertIncludes(sv, 'endpackage', `${presetId} .sv missing endpackage`);
    assertIncludes(sv, 'DATA_WIDTH', `${presetId} .sv missing DATA_WIDTH`);
    assertIncludes(sv, 'module ', `${presetId} .sv missing decoder module`);
    assertIncludes(sv, 'endmodule', `${presetId} .sv missing endmodule`);
    if (isa.meta.encodingMode === 'fixed') {
      assertIncludes(sv, 'casez', `${presetId} fixed .sv missing casez`);
    } else {
      assertIncludes(sv, 'case', `${presetId} variable .sv missing case`);
    }

    // 2. SystemRDL 2.0 (.rdl)
    const rdl = Exporters.exportFormat(isa, 'systemrdl');
    assert(rdl.length > 300, `${presetId} .rdl output too short`);
    assertIncludes(rdl, 'addrmap ', `${presetId} .rdl missing addrmap`);
    assertIncludes(rdl, 'default regwidth', `${presetId} .rdl missing default regwidth`);
    assertIncludes(rdl, 'reg ', `${presetId} .rdl missing reg block`);
    assertIncludes(rdl, 'external mem', `${presetId} .rdl missing external mem`);

    // 3. Ghidra SLEIGH (.slaspec)
    const sleigh = Exporters.exportFormat(isa, 'sleigh');
    assert(sleigh.length > 300, `${presetId} .slaspec output too short`);
    assert(/define\s+endian\s*=\s*(little|big);/.test(sleigh), `${presetId} .slaspec missing define endian`);
    assert(/define\s+alignment\s*=\s*\d+;/.test(sleigh), `${presetId} .slaspec missing define alignment`);
    assertIncludes(sleigh, 'define space ram', `${presetId} .slaspec missing define space ram`);
    assertIncludes(sleigh, 'define space register', `${presetId} .slaspec missing define space register`);
    assertIncludes(sleigh, 'define register offset=', `${presetId} .slaspec missing define register`);
    assertIncludes(sleigh, 'define token ', `${presetId} .slaspec missing define token`);
    assert(/^:[A-Za-z0-9_]+/m.test(sleigh), `${presetId} .slaspec missing instruction constructors`);

    // 4. Canonical JSON
    const cjson = Exporters.exportFormat(isa, 'canonical-json');
    const cParsed = JSON.parse(cjson);
    assertEqual(cParsed.schemaVersion, '1.0', `${presetId} canonical JSON schemaVersion mismatch`);
    assertEqual(cParsed.instructions.length, isa.instructions.length, `${presetId} canonical JSON instruction count mismatch`);

    // 5. Hayneko JSON
    const hjson = Exporters.exportFormat(isa, 'hayneko-json');
    const hParsed = JSON.parse(hjson);
    assertEqual(HaynekoIO.isHaynekoJSON(hParsed), true, `${presetId} hayneko JSON invalid`);

    // 6. Markdown Spec (.md)
    const md = Exporters.exportFormat(isa, 'markdown');
    assert(md.length > 500, `${presetId} .md output too short`);
    assertIncludes(md, '# ', `${presetId} .md missing title heading`);
    assertIncludes(md, isa.meta.name, `${presetId} .md missing ISA name`);
    assertIncludes(md, '|', `${presetId} .md missing markdown tables`);
  });
}

// ============================================================================
// Summary
// ============================================================================
console.log(`\n========================================`);
console.log(`ISA Studio Verification: ${passed} passed, ${failed} failed`);
console.log(`========================================`);

if (failed > 0) {
  process.exit(1);
}
process.exit(0);
