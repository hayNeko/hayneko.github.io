'use strict';

/* Runs every i486 test file in this directory, one child process per file, and
   aggregates the totals.  Isolation matters: a suite that installs a fake DOM or
   a cached machine must not be able to change what the next suite sees. */

var fs = require('fs');
var path = require('path');
var child = require('child_process');

var dir = __dirname;
var files = fs.readdirSync(dir).filter(function (f) {
  return /\.test\.cjs$/.test(f);
}).sort();

if (!files.length) {
  console.error('no *.test.cjs files in ' + dir);
  process.exit(1);
}

var totals = { passed: 0, failed: 0, suites: 0, files: 0 };
var broken = [];

files.forEach(function (f) {
  var out = child.spawnSync(process.execPath, [path.join(dir, f)], {
    encoding: 'utf8',
    timeout: 600000,
    env: Object.assign({}, process.env, { I486_SUBPROCESS: '1' })
  });
  var text = (out.stdout || '') + (out.stderr || '');
  var summary = null;
  var lines = text.split(/\r?\n/);
  for (var i = lines.length - 1; i >= 0; i--) {
    var m = /^(PASS|FAIL) (\d+) passed, (\d+) failed, (\d+) suites\s*$/.exec(lines[i]);
    if (m) { summary = m; break; }
  }
  if (!summary) {
    broken.push(f);
    console.log('FAIL ' + f + ' (no summary; exit ' + out.status + ')');
    console.log(text.split(/\r?\n/).slice(-8).join('\n'));
    return;
  }
  var passed = Number(summary[2]), failed = Number(summary[3]), suites = Number(summary[4]);
  totals.passed += passed;
  totals.failed += failed;
  totals.suites += suites;
  totals.files++;
  console.log((failed ? 'FAIL ' : 'PASS ') + f +
    '  ' + passed + ' passed, ' + failed + ' failed, ' + suites + ' suites');
  if (failed) {
    text.split(/\r?\n/).forEach(function (line) {
      if (/^\s+FAIL /.test(line) || /^\s{7}\S/.test(line)) console.log('   ' + line.trim());
    });
  }
  var skipped = text.split(/\r?\n/).filter(function (l) { return /^skipped:/.test(l); });
  skipped.forEach(function (l) { console.log('   ' + l); });
});

console.log('');
console.log((totals.failed || broken.length ? 'FAIL ' : 'PASS ') + totals.passed +
  ' passed, ' + totals.failed + ' failed, ' + totals.suites + ' suites, ' + totals.files + ' files');
if (broken.length) console.log('broken files: ' + broken.join(', '));
process.exit(totals.failed || broken.length ? 1 : 0);
