#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

import { buildDAGFromJiraIssues } from '../../../../src/engine/dag.ts';
import { runMonteCarloSimulation, runIntervention } from '../../../../src/engine/simulator.ts';
import { getChronosSyntheticGraph } from '../../../../src/twg/syntheticSeeder.ts';
import * as indexExports from '../../../../src/index.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '../../../..');

let passCount = 0;
let failCount = 0;

function pass(section, msg) {
  passCount += 1;
  console.log(`[PASS] [${section}] ${msg}`);
}

function fail(section, msg) {
  failCount += 1;
  console.error(`[FAIL] [${section}] ${msg}`);
}

function assertCheck(section, condition, okMsg, errMsg) {
  if (condition) {
    pass(section, okMsg);
  } else {
    fail(section, errMsg ?? okMsg);
  }
}

function walkFiles(dir, predicate, results = []) {
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, predicate, results);
    } else if (predicate(full)) {
      results.push(full);
    }
  }
  return results;
}

// ---------------------------------------------------------------------------
// Minimal deterministic manifest.yml reader (zero external YAML dependencies)
// ---------------------------------------------------------------------------
function parseManifest(manifestText) {
  const lines = manifestText.replace(/\r\n/g, '\n').split('\n');
  const modules = new Set();
  const actionInputs = new Map();
  const conversationStarters = [];
  const functions = [];
  const scopes = [];
  const keysByModule = new Map();
  const namesByModule = new Map();

  let topSection = '';
  let currentModule = '';
  let currentItemKey = '';
  let inStarters = false;
  let inActionInputs = false;
  let inScopes = false;
  let inPromptBlock = false;
  let promptIndent = 0;

  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i];
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      if (inPromptBlock && raw.trim() === '') continue;
      if (!trimmed) continue;
    }

    const indent = raw.search(/\S/);

    if (inPromptBlock) {
      if (indent > promptIndent) continue;
      inPromptBlock = false;
    }

    if (indent === 0) {
      topSection = trimmed.replace(/:.*/, '');
      currentModule = '';
      currentItemKey = '';
      inStarters = false;
      inActionInputs = false;
      inScopes = false;
      continue;
    }

    if (topSection === 'modules') {
      if (indent === 2 && trimmed.endsWith(':')) {
        currentModule = trimmed.slice(0, -1);
        modules.add(currentModule);
        currentItemKey = '';
        inStarters = false;
        inActionInputs = false;
        continue;
      }

      if (indent === 4 && trimmed.startsWith('- key:')) {
        currentItemKey = trimmed.slice('- key:'.length).trim();
        inStarters = false;
        inActionInputs = false;
        if (!keysByModule.has(currentModule)) keysByModule.set(currentModule, []);
        keysByModule.get(currentModule).push(currentItemKey);
        if (currentModule === 'action' && !actionInputs.has(currentItemKey)) {
          actionInputs.set(currentItemKey, []);
        }
        continue;
      }

      if (indent === 6) {
        inStarters = trimmed === 'conversationStarters:';
        inActionInputs = currentModule === 'action' && trimmed === 'inputs:';

        if (trimmed.startsWith('name:')) {
          const val = trimmed.slice('name:'.length).trim().replace(/^["']|["']$/g, '');
          if (!namesByModule.has(currentModule)) namesByModule.set(currentModule, []);
          namesByModule.get(currentModule).push({ key: currentItemKey, name: val });
        }
        if (currentModule === 'function' && trimmed.startsWith('handler:')) {
          const handler = trimmed.slice('handler:'.length).trim();
          functions.push({ key: currentItemKey, handler });
        }
        if (/^(prompt|description):\s*[>|]-?\s*$/.test(trimmed)) {
          inPromptBlock = true;
          promptIndent = indent;
        }
        continue;
      }

      if (inStarters && indent === 8 && trimmed.startsWith('- ')) {
        conversationStarters.push(trimmed.slice(2).trim().replace(/^["']|["']$/g, ''));
        continue;
      }

      if (inActionInputs && indent === 8 && trimmed.endsWith(':')) {
        actionInputs.get(currentItemKey).push(trimmed.slice(0, -1));
        continue;
      }
    }

    if (topSection === 'permissions') {
      if (indent === 2 && trimmed === 'scopes:') {
        inScopes = true;
        continue;
      }
      if (inScopes && indent === 4 && trimmed.startsWith('- ')) {
        scopes.push(trimmed.slice(2).trim());
      }
    }
  }

  return {
    modules,
    actionInputs,
    conversationStarters,
    functions,
    scopes,
    keysByModule,
    namesByModule,
  };
}

// ===========================================================================
// A. Forge Manifest, Codegeist 2026 Constitution & Skills
// ===========================================================================
function verifySectionA() {
  const manifestPath = path.join(repoRoot, 'manifest.yml');
  assertCheck('A', fs.existsSync(manifestPath), 'manifest.yml exists', 'manifest.yml not found');
  if (!fs.existsSync(manifestPath)) return;

  const manifestText = fs.readFileSync(manifestPath, 'utf8');
  const parsed = parseManifest(manifestText);

  for (const mod of ['jira:projectPage', 'rovo:agent', 'rovo:skill', 'rovo:mcp', 'action', 'webtrigger', 'function']) {
    assertCheck('A', parsed.modules.has(mod), `manifest contains module '${mod}'`, `manifest missing module '${mod}'`);
  }

  const actionKeys = parsed.keysByModule.get('action') ?? [];
  for (const requiredAction of ['simulate-delay-impact', 'analyze-critical-path', 'seed-demo-scenario']) {
    assertCheck(
      'A',
      actionKeys.includes(requiredAction),
      `manifest defines required action '${requiredAction}'`,
      `manifest missing required action '${requiredAction}'`
    );
  }

  const expectedScopes = ['read:jira-work', 'write:jira-work', 'read:jira-user', 'storage:app'];
  const actualScopes = [...parsed.scopes].sort();
  assertCheck(
    'A',
    JSON.stringify(actualScopes) === JSON.stringify([...expectedScopes].sort()),
    `permissions.scopes matches least-privilege set (${expectedScopes.join(', ')})`,
    `permissions.scopes mismatch: got [${actualScopes.join(', ')}]`
  );

  for (const fn of parsed.functions) {
    const [modName, exportName] = fn.handler.split('.');
    const exists = modName === 'index' && typeof indexExports[exportName] === 'function';
    assertCheck(
      'A',
      exists,
      `handler '${fn.handler}' exported by src/index.ts`,
      `handler '${fn.handler}' (function '${fn.key}') is NOT exported by src/index.ts`
    );
  }

  for (const [actionKey, inputs] of parsed.actionInputs.entries()) {
    assertCheck(
      'A',
      inputs.length <= 10,
      `action '${actionKey}' input count ${inputs.length} <= 10`,
      `action '${actionKey}' exceeds Forge limit of 10 inputs (${inputs.length})`
    );
  }

  assertCheck(
    'A',
    parsed.conversationStarters.length > 0 && parsed.conversationStarters.every((s) => s.length <= 85),
    `all ${parsed.conversationStarters.length} conversationStarters <= 85 chars`,
    `conversationStarters empty or exceeds 85 chars`
  );

  for (const mod of ['rovo:agent', 'rovo:mcp']) {
    for (const entry of parsed.namesByModule.get(mod) ?? []) {
      assertCheck(
        'A',
        entry.name.length > 0 && entry.name.length <= 30,
        `${mod} '${entry.key}' name '${entry.name}' (${entry.name.length} chars) <= 30`,
        `${mod} '${entry.key}' name exceeds 30 chars (${entry.name.length})`
      );
    }
  }

  assertCheck('A', !manifestText.includes('$'), 'manifest.yml contains zero "$" characters', 'manifest.yml contains forbidden "$"');
  assertCheck(
    'A',
    !/\b(TODO|FIXME)\b/.test(manifestText),
    'manifest.yml contains zero TODO/FIXME markers',
    'manifest.yml contains TODO/FIXME marker'
  );

  const skillFiles = [
    ...walkFiles(path.join(repoRoot, 'skills'), (p) => path.basename(p) === 'SKILL.md'),
    ...walkFiles(path.join(repoRoot, '.agents', 'skills'), (p) => path.basename(p) === 'SKILL.md'),
  ];
  assertCheck('A', skillFiles.length >= 5, `found ${skillFiles.length} workspace SKILL.md files`, 'expected workspace SKILL.md files missing');

  for (const skillFile of skillFiles) {
    const rel = path.relative(repoRoot, skillFile);
    const content = fs.readFileSync(skillFile, 'utf8').replace(/\r\n/g, '\n');
    const fmMatch = content.match(/^---\n([\s\S]*?)\n---/);
    const hasName = Boolean(fmMatch && /^name:\s*\S+/m.test(fmMatch[1]));
    const hasDesc = Boolean(fmMatch && /^description:\s*\S+/m.test(fmMatch[1]));
    assertCheck('A', hasName && hasDesc, `${rel} has valid YAML frontmatter (name + description)`, `${rel} missing valid YAML frontmatter`);
  }
}

// ===========================================================================
// B. Causal DAG & Monte Carlo Edge Cases
// ===========================================================================
function verifySectionB() {
  const emptyGraph = buildDAGFromJiraIssues('EMPTY', []);
  const oneIssueGraph = buildDAGFromJiraIssues('ONE', [
    {
      id: '1',
      key: 'ONE-1',
      fields: { summary: 'Single deliverable', status: { name: 'To Do' }, customfield_10016: 3 },
    },
  ]);
  const allDoneGraph = buildDAGFromJiraIssues('DONE', [
    { id: '1', key: 'DONE-1', fields: { summary: 'A', status: { name: 'Done' }, customfield_10016: 5 } },
    { id: '2', key: 'DONE-2', fields: { summary: 'B', status: { name: 'Done' }, customfield_10016: 3 } },
  ]);
  const oneGoalGraph = buildDAGFromJiraIssues(
    'GOAL',
    [
      {
        id: '1',
        key: 'GOAL-1',
        fields: { summary: 'Ship release candidate', status: { name: 'In Progress' }, customfield_10016: 5 },
      },
    ],
    [
      {
        id: 'twg-goal-1',
        name: 'Launch GA',
        targetDate: '2026-12-31',
        ownerTeam: 'Core',
        linkedIssueKeys: ['GOAL-1'],
        status: 'On Track',
      },
    ]
  );
  const malformedGraph = buildDAGFromJiraIssues('WRD', [
    {
      id: '1',
      key: 'WRD-1',
      fields: {
        summary: 'Malformed task',
        status: { name: 'Blocked' },
        customfield_10016: -5,
        duedate: 'invalid',
        resolutiondate: 'invalid',
        labels: ['estimate:0d', 'pert:10-5-2', 'lag:NaN', 'risk:9-0'],
      },
    },
    {
      id: '2',
      key: 'WRD-2',
      fields: {
        summary: 'Linked follower',
        status: { name: 'In Progress' },
        timetracking: { remainingEstimateSeconds: -100, timeSpentSeconds: -50 },
        issuelinks: [{ type: { name: 'Blocks', outward: 'blocks' }, outwardIssue: { key: 'WRD-1' } }],
      },
    },
  ]);
  const chronosGraph = getChronosSyntheticGraph('CHRON');

  assertCheck(
    'B',
    malformedGraph.nodes[0]?.optimisticDays === undefined,
    'inverted pert:10-5-2 safely ignored on malformed graph',
    'inverted pert:10-5-2 was not ignored'
  );
  assertCheck('B', chronosGraph.nodes.length === 18, 'Chronos synthetic graph has 18 nodes', `expected 18 nodes, got ${chronosGraph.nodes.length}`);

  const scenarios = [
    ['0-issue', emptyGraph],
    ['1-issue', oneIssueGraph],
    ['2-issue all-Done', allDoneGraph],
    ['1-goal TWG', oneGoalGraph],
    ['malformed', malformedGraph],
    ['18-node Chronos', chronosGraph],
  ];

  const protoOverride = JSON.parse('{"__proto__":{"polluted":true,"deltaDays":999}}');

  for (const [label, graph] of scenarios) {
    const sim1 = runMonteCarloSimulation(graph, { iterations: 150, seed: 42 });
    const sim2 = runMonteCarloSimulation(graph, { iterations: 150, seed: 42 });

    const finite =
      Number.isFinite(sim1.p50Days) &&
      Number.isFinite(sim1.p85Days) &&
      Number.isFinite(sim1.p95Days) &&
      Number.isFinite(sim1.cvar95Days);
    const monotonic =
      sim1.p50Days >= 0 &&
      sim1.p50Days <= sim1.p85Days &&
      sim1.p85Days <= sim1.p95Days &&
      sim1.p95Days <= sim1.cvar95Days;
    const deterministic =
      sim1.p50Days === sim2.p50Days &&
      sim1.p85Days === sim2.p85Days &&
      sim1.p95Days === sim2.p95Days &&
      sim1.cvar95Days === sim2.cvar95Days;

    const epochsOk =
      Array.isArray(sim1.timeMachineEpochs) &&
      sim1.timeMachineEpochs.length > 0 &&
      sim1.timeMachineEpochs.every(
        (ep) =>
          ep.completedCount >= 0 &&
          ep.inProgressCount >= 0 &&
          ep.blockedCount >= 0 &&
          ep.todoCount >= 0 &&
          ep.completedCount + ep.inProgressCount + ep.blockedCount + ep.todoCount === graph.nodes.length
      );

    const iv = runIntervention(graph, graph.nodes[0]?.key ?? 'MISSING-1', Number.NaN, {
      iterations: 150,
      addDeveloper: true,
      decoupleBlockingEdges: true,
      trimScope: true,
      nodeOverrides: protoOverride,
      assigneeOverrides: {
        Unassigned: {
          assignee: 'Unassigned',
          unavailableDays: Number.POSITIVE_INFINITY,
          reassignBottleneck: true,
          serializeParallelWork: true,
          pairOnTopBlocker: true,
        },
      },
    });
    const ivOk =
      Number.isFinite(iv.p50Days) &&
      Number.isFinite(iv.p85Days) &&
      Number.isFinite(iv.p95Days) &&
      Object.prototype.polluted === undefined;

    assertCheck(
      'B',
      finite && monotonic && deterministic && epochsOk && ivOk,
      `${label}: sim=${sim1.p50Days}/${sim1.p85Days}/${sim1.p95Days}/${sim1.cvar95Days}d, epochs=${sim1.timeMachineEpochs.length}, intervention finite & safe`,
      `${label}: failed (finite=${finite}, monotonic=${monotonic}, deterministic=${deterministic}, epochsOk=${epochsOk}, ivOk=${ivOk})`
    );
  }
}

// ===========================================================================
// C. Security, Custom UI Bridge & Documentation Sync
// ===========================================================================
function verifySectionC() {
  const prodFiles = [
    ...walkFiles(path.join(repoRoot, 'src'), (p) => /\.(ts|tsx|js|mjs)$/.test(p) && !p.includes(`${path.sep}__tests__${path.sep}`)),
    ...walkFiles(path.join(repoRoot, 'static', 'ui', 'src'), (p) => /\.(ts|tsx|js|mjs)$/.test(p)),
  ];

  const badPatterns = [
    { label: 'GitHub PAT', re: /ghp_[A-Za-z0-9]{20,}/ },
    { label: 'Slack token', re: /xox[baprs]-[A-Za-z0-9-]{10,}/ },
    { label: 'Atlassian API token', re: /ATATT3x[A-Za-z0-9_-]{10,}/ },
    { label: 'Google API key', re: /AIzaSy[A-Za-z0-9_-]{20,}/ },
    { label: 'Private key header', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
    { label: 'TODO/FIXME marker', re: /\b(TODO|FIXME)\b/ },
  ];

  const hygieneHits = [];
  for (const filePath of prodFiles) {
    const text = fs.readFileSync(filePath, 'utf8');
    for (const pat of badPatterns) {
      if (pat.re.test(text)) {
        hygieneHits.push(`${path.relative(repoRoot, filePath)} (${pat.label})`);
      }
    }
  }
  assertCheck(
    'C',
    hygieneHits.length === 0,
    `scanned ${prodFiles.length} production source files: zero secret/placeholder hits`,
    `hygiene hits found: ${hygieneHits.join('; ')}`
  );

  const serverPath = path.join(repoRoot, 'src', 'mcp', 'server.ts');
  const serverText = fs.readFileSync(serverPath, 'utf8');
  const hasWildcardCors = /Access-Control-Allow-Origin['"]?\s*:\s*\[\s*['"]\*['"]\s*\]/.test(serverText);
  const hasTimingSafe = serverText.includes('timingSafeEqual');
  const hasWriteConfirm = serverText.includes('x-pwm-confirm-write');
  assertCheck(
    'C',
    !hasWildcardCors && hasTimingSafe && hasWriteConfirm,
    'src/mcp/server.ts enforces strict CORS, timingSafeEqual bearer auth, and x-pwm-confirm-write',
    `src/mcp/server.ts security check failed (wildcardCors=${hasWildcardCors}, timingSafeEqual=${hasTimingSafe}, confirmWrite=${hasWriteConfirm})`
  );

  const cockpitPath = path.join(repoRoot, 'static', 'ui', 'src', 'cockpit.ts');
  const cockpitText = fs.readFileSync(cockpitPath, 'utf8');
  const importsBridge = /from\s+['"]@forge\/bridge['"]/.test(cockpitText);
  const usesLegacyBridge = cockpitText.includes('window.__bridge');
  assertCheck(
    'C',
    importsBridge && !usesLegacyBridge,
    'static/ui/src/cockpit.ts imports @forge/bridge directly without window.__bridge',
    `cockpit.ts bridge check failed (importsBridge=${importsBridge}, usesLegacyBridge=${usesLegacyBridge})`
  );

  const bundlePath = path.join(repoRoot, 'static', 'ui', 'build', 'app.js');
  let bundleCompiled = false;
  let bundleErr = '';
  if (fs.existsSync(bundlePath)) {
    try {
      const code = fs.readFileSync(bundlePath, 'utf8');
      new vm.Script(code, { filename: 'static/ui/build/app.js' });
      bundleCompiled = true;
    } catch (err) {
      bundleErr = err instanceof Error ? err.message : String(err);
    }
  } else {
    bundleErr = 'file not found';
  }
  assertCheck(
    'C',
    bundleCompiled,
    'static/ui/build/app.js compiles cleanly in vm.Script',
    `static/ui/build/app.js validation failed: ${bundleErr}`
  );

  const testFilePath = path.join(repoRoot, 'src', 'engine', '__tests__', 'engine.test.ts');
  const testText = fs.readFileSync(testFilePath, 'utf8');
  const actualTestCount = (testText.match(/\bit\s*\(/g) ?? []).length;

  const readmePath = path.join(repoRoot, 'README.md');
  const readmeText = fs.readFileSync(readmePath, 'utf8');
  const readmeCountMatches = [...readmeText.matchAll(/\b(\d+)\s+(?:unit\/regression\s+)?tests\b/g)].map((m) => Number(m[1]));
  const countsSynced = readmeCountMatches.length > 0 && readmeCountMatches.every((n) => n === actualTestCount);
  assertCheck(
    'C',
    countsSynced,
    `README.md test counts ([${readmeCountMatches.join(', ')}]) match engine.test.ts (${actualTestCount} tests)`,
    `README.md test count mismatch: README has [${readmeCountMatches.join(', ')}], engine.test.ts has ${actualTestCount}`
  );
}

console.log('=== Rovo-World-Model Self-Verification Probe ===');
verifySectionA();
verifySectionB();
verifySectionC();
console.log(`=== Summary: ${passCount} passed, ${failCount} failed ===`);

if (failCount > 0) {
  process.exitCode = 1;
}
