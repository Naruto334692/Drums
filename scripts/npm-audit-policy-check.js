'use strict';

const fs = require('node:fs');
const path = require('node:path');

const ADVISORY_URL = 'https://github.com/advisories/GHSA-rwwr-mcmf-whxp';
const auditFile = process.argv[2] || '/tmp/npm-audit.json';
const auditStatus = Number(process.argv[3] || 0);

function fail(message) {
  console.error('[npm-audit-policy] FAIL: ' + message);
  process.exitCode = 1;
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    fail('Could not read valid JSON from ' + file + ': ' + error.message);
    return null;
  }
}

const report = readJson(auditFile);
const lock = readJson(path.join(process.cwd(), 'package-lock.json'));
if (!report || !lock) process.exit(1);

const vulnerabilities = report.vulnerabilities || {};
const vulnerabilityNames = Object.keys(vulnerabilities);
const total = report.metadata && report.metadata.vulnerabilities
  ? Number(report.metadata.vulnerabilities.total || 0)
  : vulnerabilityNames.length;

if (report.error) fail('npm audit returned an error: ' + JSON.stringify(report.error));
if (!Number.isInteger(auditStatus) || auditStatus < 0) fail('Invalid npm audit exit status.');
if (auditStatus !== 0 && vulnerabilityNames.length === 0) {
  fail('npm audit exited non-zero without a vulnerability report.');
}

const packages = lock.packages || {};
const installedPlist = packages['node_modules/plist'];
const installedSimplePlist = packages['node_modules/simple-plist'];
const installedBplistParser = packages['node_modules/bplist-parser'];

if (!installedPlist || installedPlist.version !== '3.1.1') {
  fail('Expected the audited plist dependency to be exactly 3.1.1.');
}
if (!installedSimplePlist || installedSimplePlist.version !== '1.3.1') {
  fail('Expected simple-plist 1.3.1; review the parser route before allowing this exception.');
}
if (!installedBplistParser || installedBplistParser.version !== '0.3.1') {
  fail('Expected the separate bplist-parser 0.3.1 binary parser; review before allowing this exception.');
}

const installedNodeForge = packages['node_modules/node-forge'];
if (!installedNodeForge || installedNodeForge.version !== '1.5.0') {
  fail('Expected node-forge 1.5.0; older pinned releases are affected by recent upstream security advisories.');
}

let leafAdvisoryCount = 0;
function advisoryOnlyChain(name, active) {
  const issue = vulnerabilities[name];
  if (!issue || active.has(name) || !Array.isArray(issue.via) || issue.via.length === 0) {
    return false;
  }

  active.add(name);
  let valid = true;
  for (const via of issue.via) {
    if (typeof via === 'string') {
      if (!advisoryOnlyChain(via, active)) {
        valid = false;
        break;
      }
    } else if (via && typeof via === 'object') {
      if (via.url !== ADVISORY_URL || via.name !== 'plist' || via.range !== '<5.0.1') {
        valid = false;
        break;
      }
      leafAdvisoryCount += 1;
    } else {
      valid = false;
      break;
    }
  }
  active.delete(name);
  return valid;
}

if (vulnerabilityNames.length > 0) {
  if (!vulnerabilities.plist) {
    fail('The audit report does not contain the expected plist advisory leaf.');
  } else {
    const plistIssue = vulnerabilities.plist;
    const nodes = Array.isArray(plistIssue.nodes) ? plistIssue.nodes : [];
    if (plistIssue.range !== '<5.0.1' || nodes.length !== 1 || nodes[0] !== 'node_modules/plist') {
      fail('The plist advisory path/range differs from the reviewed lockfile path.');
    }
  }

  for (const name of vulnerabilityNames) {
    if (!advisoryOnlyChain(name, new Set())) {
      fail('Unreviewed npm audit finding or dependency chain: ' + name);
    }
  }

  if (leafAdvisoryCount === 0) {
    fail('The expected GHSA advisory was not present in the audit dependency graph.');
  }
}

// Verify the installed CommonJS package has no binary parser entry point.
try {
  const plist = require('plist');
  if (typeof plist.parse !== 'function' || typeof plist.parseBinary !== 'undefined') {
    fail('Installed plist exports differ from reviewed 3.1.1 XML-only API.');
  }
} catch (error) {
  fail('Could not inspect the installed plist API: ' + error.message);
}

// Verify simple-plist sends binary files to bplist-parser, not plist.parse().
const parseCandidates = [
  path.join(process.cwd(), 'node_modules/simple-plist/dist/parse.js'),
  path.join(process.cwd(), 'node_modules/simple-plist/dist/parse.cjs'),
  path.join(process.cwd(), 'node_modules/simple-plist/src/parse.ts')
];
const simpleParseFile = parseCandidates.find((file) => fs.existsSync(file));
if (!simpleParseFile) {
  fail('Could not locate the installed simple-plist parser implementation.');
} else {
  const source = fs.readFileSync(simpleParseFile, 'utf8');
  if (!source.includes('bplist-parser') || !source.includes('parseBuffer') ||
      !/plist[\w$.]*\.parse\s*\(/.test(source)) {
    fail('simple-plist binary/XML parser routing differs from the reviewed implementation.');
  }
}

if (process.exitCode) process.exit(1);

if (vulnerabilityNames.length === 0 && total === 0) {
  if (auditStatus !== 0) {
    fail('npm audit exit status was non-zero despite an empty report.');
    process.exit(1);
  }
  console.log('npm audit: zero vulnerabilities.');
} else {
  if (auditStatus === 0) {
    fail('npm audit reported findings but exited successfully; review the report.');
    process.exit(1);
  }
  console.log(
    'npm audit: allowed only GHSA-rwwr-mcmf-whxp for plist@3.1.1; ' +
    'the installed package has no parseBinary export and simple-plist routes ' +
    'binary data to bplist-parser@0.3.1. ' +
    'All other advisories and changed dependency paths remain blocking. ' +
    'Audit-reported affected dependency nodes: ' + total + '.'
  );
}
