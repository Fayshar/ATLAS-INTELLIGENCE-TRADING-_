import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { APPLIED_ECONOMICS_DOMAINS } from './catalog.mjs';

export function parseCliArgs(argv) {
  let root = path.resolve(process.cwd(), 'ATLAS', 'ATLAS-ADVANCED-APPLIED-ECONOMICS');
  let format = 'text';
  let subcommand = null;
  let target = null;
  let dryRun = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--root') {
      if (!argv[i + 1] || argv[i + 1].startsWith('--')) {
        throw new CliUsageError('--root requires a directory path');
      }
      root = path.resolve(process.cwd(), argv[++i]);
    } else if (arg === '--format') {
      const val = argv[++i];
      if (val !== 'text' && val !== 'json') {
        throw new CliUsageError(`--format must be 'text' or 'json' (got '${val ?? ''}')`);
      }
      format = val;
    } else if (arg === '--target') {
      if (!argv[i + 1] || argv[i + 1].startsWith('--')) {
        throw new CliUsageError('--target requires a value');
      }
      target = argv[++i];
    } else if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg.startsWith('--')) {
      throw new CliUsageError(`Unknown flag: ${arg}`);
    } else if (!subcommand) {
      subcommand = arg;
    } else {
      throw new CliUsageError(`Unexpected positional argument: ${arg}`);
    }
  }

  return { root, format, subcommand, target, dryRun };
}

export class CliUsageError extends Error {
  constructor(message) {
    super(message);
    this.name = 'CliUsageError';
  }
}

export function parseScalar(raw) {
  const s = raw.trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1);
  }
  if (s === 'true') return true;
  if (s === 'false') return false;
  if (s === 'null' || s === '~') return null;
  if (s === '[]') return [];
  if (s === '{}') return {};
  if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
  return s;
}

/**
 * Deterministic indentation-based YAML subset parser covering mappings, sequences, scalars, and comments.
 */
export function parseSimpleYaml(text) {
  const lines = text.split(/\r?\n/);
  const tokens = [];
  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i];
    const withoutComment = rawLine.replace(/\s+#.*$/, '');
    if (!withoutComment.trim() || withoutComment.trim().startsWith('#')) continue;
    const indent = withoutComment.match(/^ */)[0].length;
    tokens.push({ lineNo: i + 1, indent, content: withoutComment.trim() });
  }
  if (tokens.length === 0) return {};

  let idx = 0;
  function parseBlock(minIndent) {
    const first = tokens[idx];
    if (!first || first.indent < minIndent) return {};
    if (first.content.startsWith('- ')) {
      const arr = [];
      while (idx < tokens.length && tokens[idx].indent === first.indent && tokens[idx].content.startsWith('- ')) {
        const rest = tokens[idx].content.slice(2).trim();
        const itemIndent = tokens[idx].indent;
        idx += 1;
        if (!rest) {
          arr.push(parseBlock(itemIndent + 1));
        } else if (rest.includes(': ') || rest.endsWith(':')) {
          const obj = {};
          const colonIdx = rest.indexOf(':');
          const k = rest.slice(0, colonIdx).trim();
          const vRaw = rest.slice(colonIdx + 1).trim();
          if (vRaw === '') {
            obj[k] = parseBlock(itemIndent + 2);
          } else {
            obj[k] = parseScalar(vRaw);
          }
          while (idx < tokens.length && tokens[idx].indent > itemIndent && !tokens[idx].content.startsWith('- ')) {
            const sub = tokens[idx];
            const cIdx = sub.content.indexOf(':');
            if (cIdx === -1) {
              idx += 1;
              continue;
            }
            const sk = sub.content.slice(0, cIdx).trim();
            const sv = sub.content.slice(cIdx + 1).trim();
            idx += 1;
            obj[sk] = sv === '' ? parseBlock(sub.indent + 1) : parseScalar(sv);
          }
          arr.push(obj);
        } else {
          arr.push(parseScalar(rest));
        }
      }
      return arr;
    }

    const obj = {};
    while (idx < tokens.length && tokens[idx].indent === first.indent && !tokens[idx].content.startsWith('- ')) {
      const cur = tokens[idx];
      const colonIdx = cur.content.indexOf(':');
      if (colonIdx === -1) {
        throw new Error(`Invalid YAML mapping at line ${cur.lineNo}: '${cur.content}'`);
      }
      const key = cur.content.slice(0, colonIdx).trim();
      const valRaw = cur.content.slice(colonIdx + 1).trim();
      idx += 1;
      if (valRaw === '') {
        if (idx < tokens.length && tokens[idx].indent > cur.indent) {
          obj[key] = parseBlock(tokens[idx].indent);
        } else if (idx < tokens.length && tokens[idx].indent === cur.indent && tokens[idx].content.startsWith('- ')) {
          obj[key] = parseBlock(tokens[idx].indent);
        } else {
          obj[key] = {};
        }
      } else {
        obj[key] = parseScalar(valRaw);
      }
    }
    return obj;
  }

  return parseBlock(tokens[0].indent);
}

function readJsonSafe(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8');
  return JSON.parse(raw);
}

function readYamlSafe(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8');
  return parseSimpleYaml(raw);
}

function findLeafBundles(rootDir) {
  const bundles = [];
  const leafRequired = [
    '01_CHARTER.yaml',
    '02_ONTOLOGY.yaml',
    '03_FORMAL_MODEL.md',
    '04_DATA_AND_VINTAGE_CONTRACT.yaml',
    '05_VALIDATION_AND_TESTS.yaml',
    '06_OPERATIONAL_RUNBOOK.md',
    '07_MATURITY_EVIDENCE.json',
  ];

  function walk(dir, depth) {
    if (!fs.existsSync(dir)) return;
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    const hasLeafMarker = entries.some(
      (e) =>
        e.isFile() &&
        (e.name === '01_CHARTER.yaml' || e.name === '07_MATURITY_EVIDENCE.json')
    );
    if (hasLeafMarker && depth >= 2) {
      bundles.push({ dir, files: entries.filter((e) => e.isFile()).map((e) => e.name), leafRequired });
      return;
    }
    for (const e of entries) {
      if (e.isDirectory() && e.name !== 'META') {
        walk(path.join(dir, e.name), depth + 1);
      }
    }
  }
  walk(rootDir, 0);
  return bundles;
}

function parseIsoMs(val) {
  if (typeof val !== 'string' || !val.trim()) return null;
  const ms = Date.parse(val);
  return Number.isFinite(ms) ? ms : null;
}

export function runLint(rootDir) {
  const checks = [];
  const add = (ruleId, passed, detail) => checks.push({ ruleId, passed, detail });

  const metaDir = path.join(rootDir, 'META');
  const requiredRootAndMeta = [
    'README.md',
    'META/MASTER_INDEX.json',
    'META/MASTER_INDEX.yaml',
    'META/ONTOLOGY.yaml',
    'META/GLOSSARY.yaml',
    'META/DAG.json',
    'META/MATURITY_GATES.yaml',
    'META/TOOLING/SPEC.md',
  ];
  const missingMeta = requiredRootAndMeta.filter((rel) => !fs.existsSync(path.join(rootDir, rel)));
  add(
    'LINT-01',
    missingMeta.length === 0,
    missingMeta.length === 0
      ? 'Root README.md and all META control manifests present'
      : `Missing required files: ${missingMeta.join(', ')}`
  );

  const l1Dirs = fs
    .readdirSync(rootDir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && /^\d{2}-/.test(d.name))
    .map((d) => d.name)
    .sort();
  const missingCharterOrBounds = [];
  for (const d of l1Dirs) {
    if (!fs.existsSync(path.join(rootDir, d, '_DOMAIN_CHARTER.yaml'))) {
      missingCharterOrBounds.push(`${d}/_DOMAIN_CHARTER.yaml`);
    }
    if (!fs.existsSync(path.join(rootDir, d, '_DOMAIN_BOUNDARIES.yaml'))) {
      missingCharterOrBounds.push(`${d}/_DOMAIN_BOUNDARIES.yaml`);
    }
    if (!fs.existsSync(path.join(rootDir, d, '_L2_MODULES.yaml'))) {
      missingCharterOrBounds.push(`${d}/_L2_MODULES.yaml`);
    }
  }
  add(
    'LINT-02',
    l1Dirs.length === 16 && missingCharterOrBounds.length === 0,
    l1Dirs.length === 16 && missingCharterOrBounds.length === 0
      ? 'All 16 L1 domains present with _DOMAIN_CHARTER.yaml, _DOMAIN_BOUNDARIES.yaml, and _L2_MODULES.yaml'
      : `L1 domain count=${l1Dirs.length}/16; missing: ${missingCharterOrBounds.join(', ') || 'none'}`
  );

  const l2Ids = new Set();
  let duplicateL2 = [];
  for (const d of l1Dirs) {
    const modPath = path.join(rootDir, d, '_L2_MODULES.yaml');
    if (fs.existsSync(modPath)) {
      try {
        const parsed = readYamlSafe(modPath);
        const mods = Array.isArray(parsed.modules) ? parsed.modules : [];
        for (const m of mods) {
          if (m && typeof m.id === 'string') {
            if (l2Ids.has(m.id)) duplicateL2.push(m.id);
            l2Ids.add(m.id);
          }
        }
      } catch {
        // Caught in LINT-06
      }
    }
  }
  add(
    'LINT-03',
    l2Ids.size === 207 && duplicateL2.length === 0,
    l2Ids.size === 207 && duplicateL2.length === 0
      ? '207 unique L2 modules verified across 16 L1 domains'
      : `L2 module count=${l2Ids.size}/207; duplicates=${duplicateL2.join(', ') || 'none'}`
  );

  const requiredAdrs = ['001', '002', '003', '004', '005', '006', '07'.padStart(3, '0')];
  const missingAdrs = requiredAdrs.filter(
    (num) => !fs.existsSync(path.join(metaDir, 'ADRS', `ADR-${num}.md`))
  );
  const templateFiles = [
    '01_CHARTER.yaml',
    '02_ONTOLOGY.yaml',
    '03_FORMAL_MODEL.md',
    '04_DATA_AND_VINTAGE_CONTRACT.yaml',
    '05_VALIDATION_AND_TESTS.yaml',
    '06_OPERATIONAL_RUNBOOK.md',
    '07_MATURITY_EVIDENCE.json',
  ];
  const missingTpl = templateFiles.filter(
    (f) => !fs.existsSync(path.join(metaDir, 'TOOLING', 'templates', 'leaf-7file', f))
  );
  add(
    'LINT-04',
    missingAdrs.length === 0 && missingTpl.length === 0,
    missingAdrs.length === 0 && missingTpl.length === 0
      ? 'ADRs 001..007 and 7-file leaf template verified'
      : `Missing ADRs=[${missingAdrs.join(',')}] templateFiles=[${missingTpl.join(',')}]`
  );

  const bundles = findLeafBundles(rootDir);
  const incompleteLeaves = [];
  for (const b of bundles) {
    const missing = b.leafRequired.filter((reqFile) => !b.files.includes(reqFile));
    if (missing.length > 0) {
      incompleteLeaves.push(`${path.relative(rootDir, b.dir)} missing [${missing.join(', ')}]`);
    }
  }
  add(
    'LINT-05',
    bundles.length >= 1 && incompleteLeaves.length === 0,
    bundles.length >= 1 && incompleteLeaves.length === 0
      ? `${bundles.length} materialized L5 leaf bundle(s) pass 7-file completeness`
      : bundles.length === 0
      ? 'No materialized L5 7-file leaf bundles found'
      : `Incomplete leaf bundles: ${incompleteLeaves.join('; ')}`
  );

  const parseErrors = [];
  const checkFiles = [
    path.join(metaDir, 'MASTER_INDEX.json'),
    path.join(metaDir, 'DAG.json'),
    path.join(metaDir, 'ONTOLOGY.yaml'),
    path.join(metaDir, 'GLOSSARY.yaml'),
    path.join(metaDir, 'MATURITY_GATES.yaml'),
    ...l1Dirs.flatMap((d) => [
      path.join(rootDir, d, '_DOMAIN_CHARTER.yaml'),
      path.join(rootDir, d, '_DOMAIN_BOUNDARIES.yaml'),
      path.join(rootDir, d, '_L2_MODULES.yaml'),
    ]),
  ];
  for (const f of checkFiles) {
    if (!fs.existsSync(f)) continue;
    try {
      const obj = f.endsWith('.json') ? readJsonSafe(f) : readYamlSafe(f);
      if (!obj || (typeof obj.schema_version !== 'string' && typeof obj.schemaVersion !== 'string')) {
        parseErrors.push(`${path.relative(rootDir, f)} missing schema_version/schemaVersion`);
      }
    } catch (err) {
      parseErrors.push(`${path.relative(rootDir, f)}: ${err.message}`);
    }
  }
  add(
    'LINT-06',
    parseErrors.length === 0,
    parseErrors.length === 0
      ? `All ${checkFiles.length} YAML/JSON manifests parsed with valid schema version`
      : `Manifest errors: ${parseErrors.join('; ')}`
  );

  return {
    tool: 'atlas-lint',
    passed: checks.every((c) => c.passed),
    checks,
  };
}

export function runXref(rootDir) {
  const checks = [];
  const add = (ruleId, passed, detail) => checks.push({ ruleId, passed, detail });

  const dagPath = path.join(rootDir, 'META', 'DAG.json');
  const indexPath = path.join(rootDir, 'META', 'MASTER_INDEX.json');
  const ontPath = path.join(rootDir, 'META', 'ONTOLOGY.yaml');
  const glossaryPath = path.join(rootDir, 'META', 'GLOSSARY.yaml');

  let dag = { nodes: [], edges: [] };
  let masterIndex = { domains: [] };
  let ontology = {};
  let glossary = { terms: {} };
  try {
    dag = readJsonSafe(dagPath);
    masterIndex = readJsonSafe(indexPath);
    ontology = readYamlSafe(ontPath);
    glossary = readYamlSafe(glossaryPath);
  } catch (err) {
    add('XREF-01', false, `Failed loading META graph/index: ${err.message}`);
    return { tool: 'atlas-xref', passed: false, checks };
  }

  // XREF-01: Topological cycle check
  const nodes = Array.isArray(dag.nodes) ? dag.nodes : [];
  const edges = Array.isArray(dag.edges) ? dag.edges : [];
  const inDegree = new Map(nodes.map((n) => [n, 0]));
  const adj = new Map(nodes.map((n) => [n, []]));
  for (const e of edges) {
    if (adj.has(e.from) && inDegree.has(e.to)) {
      adj.get(e.from).push(e.to);
      inDegree.set(e.to, (inDegree.get(e.to) ?? 0) + 1);
    }
  }
  const queue = [];
  for (const [n, deg] of inDegree.entries()) {
    if (deg === 0) queue.push(n);
  }
  let visited = 0;
  while (queue.length > 0) {
    const cur = queue.shift();
    visited += 1;
    for (const nxt of adj.get(cur) ?? []) {
      const nextDeg = (inDegree.get(nxt) ?? 0) - 1;
      inDegree.set(nxt, nextDeg);
      if (nextDeg === 0) queue.push(nxt);
    }
  }
  add(
    'XREF-01',
    nodes.length === 16 && visited === nodes.length,
    visited === nodes.length
      ? `DAG acyclic across all ${nodes.length} L1 domains (${edges.length} directed edges)`
      : `Cycle detected in META/DAG.json (visited ${visited}/${nodes.length})`
  );

  // XREF-02: DAG nodes & edge endpoints exist on disk
  const l1Set = new Set(
    fs
      .readdirSync(rootDir, { withFileTypes: true })
      .filter((d) => d.isDirectory() && /^\d{2}-/.test(d.name))
      .map((d) => d.name)
  );
  const missingNodes = nodes.filter((n) => !l1Set.has(n));
  const invalidEdgeEndpoints = edges.filter((e) => !l1Set.has(e.from) || !l1Set.has(e.to));
  add(
    'XREF-02',
    missingNodes.length === 0 && invalidEdgeEndpoints.length === 0,
    missingNodes.length === 0 && invalidEdgeEndpoints.length === 0
      ? 'All DAG nodes and edge endpoints match L1 directories'
      : `Invalid DAG refs: nodes=[${missingNodes.join(',')}] edges=${invalidEdgeEndpoints.length}`
  );

  // XREF-03: Domain boundaries upstream_domains match DAG incoming edges
  const boundaryMismatches = [];
  for (const d of l1Set) {
    const bPath = path.join(rootDir, d, '_DOMAIN_BOUNDARIES.yaml');
    if (!fs.existsSync(bPath)) continue;
    const b = readYamlSafe(bPath);
    const declaredUpstream = Array.isArray(b.upstream_domains) ? [...b.upstream_domains].sort() : [];
    const dagUpstream = edges
      .filter((e) => e.to === d)
      .map((e) => e.from)
      .sort();
    if (JSON.stringify(declaredUpstream) !== JSON.stringify(dagUpstream)) {
      boundaryMismatches.push(`${d}: boundary=[${declaredUpstream.join(',')}] vs dag=[${dagUpstream.join(',')}]`);
    }
  }
  add(
    'XREF-03',
    boundaryMismatches.length === 0,
    boundaryMismatches.length === 0
      ? 'All 16 domain boundary upstream contracts match META/DAG.json'
      : `Boundary mismatches: ${boundaryMismatches.join('; ')}`
  );

  // XREF-04: Leaf ontology_class & glossary_terms resolve cleanly
  const validGlossary = new Set(Object.keys(glossary.terms ?? {}));
  const bundles = findLeafBundles(rootDir);
  const unresolvedRefs = [];
  for (const b of bundles) {
    const ch = readYamlSafe(path.join(b.dir, '01_CHARTER.yaml'));
    const ont = readYamlSafe(path.join(b.dir, '02_ONTOLOGY.yaml'));
    for (const term of Array.isArray(ch.glossary_terms) ? ch.glossary_terms : []) {
      if (!validGlossary.has(term)) {
        unresolvedRefs.push(`${path.basename(b.dir)} unresolved glossary term '${term}'`);
      }
    }
    if (ont.ontology_class && !validGlossary.has(ont.ontology_class)) {
      unresolvedRefs.push(`${path.basename(b.dir)} unresolved ontology_class '${ont.ontology_class}'`);
    }
    if (!Array.isArray(ontology.existence_modes) || !ontology.existence_modes.includes(ont.existence_mode)) {
      unresolvedRefs.push(`${path.basename(b.dir)} unknown existence_mode '${ont.existence_mode}'`);
    }
  }
  add(
    'XREF-04',
    unresolvedRefs.length === 0,
    unresolvedRefs.length === 0
      ? `All leaf ontology & glossary cross-references resolved across ${bundles.length} bundle(s)`
      : `Unresolved xrefs: ${unresolvedRefs.join('; ')}`
  );

  // XREF-05: Zero orphan L2 module IDs outside META/MASTER_INDEX.json
  const indexL2Ids = new Set(
    (masterIndex.domains ?? []).flatMap((d) => (d.modules ?? []).map((m) => m.id))
  );
  const diskL2Ids = new Set();
  for (const d of l1Set) {
    const mPath = path.join(rootDir, d, '_L2_MODULES.yaml');
    if (fs.existsSync(mPath)) {
      const parsed = readYamlSafe(mPath);
      for (const m of Array.isArray(parsed.modules) ? parsed.modules : []) {
        if (m?.id) diskL2Ids.add(m.id);
      }
    }
  }
  const orphans = [...diskL2Ids].filter((id) => !indexL2Ids.has(id));
  const missingFromDisk = [...indexL2Ids].filter((id) => !diskL2Ids.has(id));
  add(
    'XREF-05',
    orphans.length === 0 && missingFromDisk.length === 0 && indexL2Ids.size === 207,
    orphans.length === 0 && missingFromDisk.length === 0
      ? `Zero orphan L2 modules; all ${indexL2Ids.size} modules synced between MASTER_INDEX.json and domains`
      : `Orphans=[${orphans.join(',')}] missingFromDisk=[${missingFromDisk.join(',')}]`
  );

  return {
    tool: 'atlas-xref',
    passed: checks.every((c) => c.passed),
    checks,
  };
}

export function runSchema(rootDir) {
  const checks = [];
  const add = (ruleId, passed, detail) => checks.push({ ruleId, passed, detail });

  let ont;
  let gatesSpec;
  try {
    ont = readYamlSafe(path.join(rootDir, 'META', 'ONTOLOGY.yaml'));
    gatesSpec = readYamlSafe(path.join(rootDir, 'META', 'MATURITY_GATES.yaml'));
  } catch (err) {
    add('SCHM-01', false, `Schema root load failed: ${err.message}`);
    return { tool: 'atlas-schema', passed: false, checks };
  }

  const bundles = findLeafBundles(rootDir);
  const schm1Errors = [];
  const schm2Errors = [];
  const schm3Errors = [];
  const schm4Errors = [];
  const schm5Errors = [];
  const schm6Errors = [];

  const requiredModes = new Set(ont.existence_modes ?? []);
  const requiredStatuses = new Set(ont.epistemic_statuses ?? []);

  for (const b of bundles) {
    const name = path.relative(rootDir, b.dir);
    try {
      const leafOnt = readYamlSafe(path.join(b.dir, '02_ONTOLOGY.yaml'));
      const dataContract = readYamlSafe(path.join(b.dir, '04_DATA_AND_VINTAGE_CONTRACT.yaml'));
      const valTests = readYamlSafe(path.join(b.dir, '05_VALIDATION_AND_TESTS.yaml'));
      const maturity = readJsonSafe(path.join(b.dir, '07_MATURITY_EVIDENCE.json'));

      // SCHM-01: BFO/4D ontology completeness
      if (!requiredModes.has(leafOnt.existence_mode)) {
        schm1Errors.push(`${name}: invalid existence_mode '${leafOnt.existence_mode}'`);
      }
      if (!requiredStatuses.has(leafOnt.epistemic_status)) {
        schm1Errors.push(`${name}: invalid epistemic_status '${leafOnt.epistemic_status}'`);
      }
      if (!leafOnt.counterfactual_grounding?.scmGraphId || !Array.isArray(leafOnt.counterfactual_grounding?.falsificationCriteria)) {
        schm1Errors.push(`${name}: counterfactual_grounding incomplete`);
      }
      if (!leafOnt.institution_interpretation?.jurisdiction || !leafOnt.institution_interpretation?.accountingStandard) {
        schm1Errors.push(`${name}: institution_interpretation incomplete`);
      }

      // SCHM-02: PIT bitemporal causality (08-DI-04) & 4 timestamps
      const ts = leafOnt.timestamps ?? {};
      const obsMs = parseIsoMs(ts.observation_t);
      const pubMs = parseIsoMs(ts.publication_t);
      const decMs = parseIsoMs(ts.decision_t);
      const effMs = parseIsoMs(ts.effective_t);
      if (obsMs === null || pubMs === null || decMs === null || effMs === null) {
        schm2Errors.push(`${name}: missing/invalid 4-timestamp tuple {decision_t, observation_t, publication_t, effective_t}`);
      } else if (obsMs > pubMs || pubMs > decMs) {
        schm2Errors.push(`${name}: PIT causal violation (requires observation_t <= publication_t <= decision_t)`);
      }
      if (dataContract.pit_vintage_contract !== '08-DI-04' || dataContract.pit_safe !== true) {
        schm2Errors.push(`${name}: 08-DI-04 PIT vintage contract missing or pit_safe !== true`);
      }

      // SCHM-03: Schema Registry & Semver (08-DI-07)
      if (
        dataContract.schema_registry_contract !== '08-DI-07' ||
        !/^\d+\.\d+\.\d+$/.test(String(dataContract.schema_semver ?? ''))
      ) {
        schm3Errors.push(`${name}: 08-DI-07 schema_semver invalid`);
      }

      // SCHM-04: Offline === Online Feature Store (08-DI-11)
      if (
        dataContract.feature_store_contract !== '08-DI-11' ||
        !dataContract.offline_transform_digest ||
        dataContract.offline_transform_digest !== dataContract.online_transform_digest ||
        dataContract.lookback_window_bars !== dataContract.offline_lookback_window_bars ||
        Number(dataContract.observed_max_skew_abs) > Number(dataContract.max_allowed_skew_abs)
      ) {
        schm4Errors.push(`${name}: 08-DI-11 offline === online parity violated`);
      }

      // SCHM-05: Reproducibility Envelope (09-MR-06)
      const env = maturity.reproducibilityEnvelope;
      if (
        valTests.reproducibility_contract !== '09-MR-06' ||
        !env ||
        env.moduleCode !== '09-MR-06' ||
        !env.codeCommitOrDigest ||
        !env.datasetVintageDigest ||
        !env.schemaDigest ||
        !Number.isInteger(env.prngSeed) ||
        env.deterministicRuntimeLock !== true
      ) {
        schm5Errors.push(`${name}: 09-MR-06 reproducibility envelope incomplete`);
      }

      // SCHM-06: Multi-Tenancy (12-CC-05 / 14-SG-03) + M1-M4 schema
      const ti = dataContract.tenant_isolation ?? {};
      if (
        !String(dataContract.multi_tenancy_contract ?? '').includes('12-CC-05') ||
        !String(dataContract.multi_tenancy_contract ?? '').includes('14-SG-03') ||
        !String(ti.namespace_prefix ?? '').startsWith('tenant/') ||
        ti.allow_cross_tenant_reads !== false ||
        ti.allow_cross_tenant_writes !== false
      ) {
        schm6Errors.push(`${name}: 12-CC-05 / 14-SG-03 tenant isolation contract invalid`);
      }
      if (!gatesSpec?.gates?.M4) {
        schm6Errors.push('META/MATURITY_GATES.yaml missing M4 gate definition');
      }
      if (maturity.externalSignOff) {
        const ext = maturity.externalSignOff;
        if (
          ext.signedOff &&
          (!ext.reviewerId || !ext.authorId || ext.reviewerId.toLowerCase() === ext.authorId.toLowerCase())
        ) {
          schm6Errors.push(`${name}: M4 external sign-off reviewerId must differ from authorId`);
        }
      }
    } catch (err) {
      schm1Errors.push(`${name}: ${err.message}`);
    }
  }

  add('SCHM-01', schm1Errors.length === 0, schm1Errors.length === 0 ? 'BFO/4D ontology schema valid' : schm1Errors.join('; '));
  add('SCHM-02', schm2Errors.length === 0, schm2Errors.length === 0 ? '08-DI-04 PIT bitemporal causal schema valid' : schm2Errors.join('; '));
  add('SCHM-03', schm3Errors.length === 0, schm3Errors.length === 0 ? '08-DI-07 Schema Registry & Semver valid' : schm3Errors.join('; '));
  add('SCHM-04', schm4Errors.length === 0, schm4Errors.length === 0 ? '08-DI-11 Offline===Online feature store parity valid' : schm4Errors.join('; '));
  add('SCHM-05', schm5Errors.length === 0, schm5Errors.length === 0 ? '09-MR-06 Reproducibility Envelope schema valid' : schm5Errors.join('; '));
  add('SCHM-06', schm6Errors.length === 0, schm6Errors.length === 0 ? '12-CC-05/14-SG-03 Multi-Tenancy & M1-M4 schemas valid' : schm6Errors.join('; '));

  return {
    tool: 'atlas-schema',
    passed: checks.every((c) => c.passed),
    checks,
  };
}

export function buildMasterIndexObject() {
  const domains = APPLIED_ECONOMICS_DOMAINS.map((d) => ({
    id: d.id,
    code: d.code,
    title: d.title,
    upstreamDomains: d.upstreamDomains,
    l2Count: d.modules.length,
    modules: d.modules,
  }));
  const totalL2 = domains.reduce((s, d) => s + d.l2Count, 0);
  return {
    schemaVersion: '1.0.0',
    specificationId: 'ATLAS-ADVANCED-APPLIED-ECONOMICS',
    totalL1Domains: domains.length,
    totalL2Modules: totalL2,
    domains,
  };
}

export function renderMasterIndexYaml(indexObj) {
  const lines = [
    `schema_version: "${indexObj.schemaVersion}"`,
    `specification_id: "${indexObj.specificationId}"`,
    `total_l1_domains: ${indexObj.totalL1Domains}`,
    `total_l2_modules: ${indexObj.totalL2Modules}`,
    `domains:`,
  ];
  for (const d of indexObj.domains) {
    lines.push(`  - id: "${d.id}"`);
    lines.push(`    code: "${d.code}"`);
    lines.push(`    title: "${d.title}"`);
    lines.push(`    l2_count: ${d.l2Count}`);
  }
  return lines.join('\n') + '\n';
}

export function runGen(rootDir, options = {}) {
  const checks = [];
  const add = (ruleId, passed, detail) => checks.push({ ruleId, passed, detail });
  const dryRun = Boolean(options.dryRun);

  const indexObj = buildMasterIndexObject();
  const tplDir = path.join(rootDir, 'META', 'TOOLING', 'templates', 'leaf-7file');
  const tplExists = fs.existsSync(tplDir);
  add(
    'GEN-01',
    tplExists,
    tplExists ? '7-file leaf template directory ready' : 'Missing META/TOOLING/templates/leaf-7file'
  );

  // Materialize/sync domain directories if requested via subcommand === 'sync' or 'scaffold'
  let generatedFilesCount = 0;
  if (options.materializeDomains && !dryRun) {
    fs.mkdirSync(path.join(rootDir, 'META'), { recursive: true });
    fs.writeFileSync(
      path.join(rootDir, 'META', 'MASTER_INDEX.json'),
      JSON.stringify(indexObj, null, 2) + '\n',
      'utf8'
    );
    fs.writeFileSync(
      path.join(rootDir, 'META', 'MASTER_INDEX.yaml'),
      renderMasterIndexYaml(indexObj),
      'utf8'
    );
    generatedFilesCount += 2;

    for (const d of APPLIED_ECONOMICS_DOMAINS) {
      const domDir = path.join(rootDir, d.id);
      fs.mkdirSync(domDir, { recursive: true });
      const downstream = APPLIED_ECONOMICS_DOMAINS.filter((other) =>
        other.upstreamDomains.includes(d.id)
      ).map((other) => other.id);

      const charterYaml = [
        `schema_version: "1.0.0"`,
        `domain_id: "${d.id}"`,
        `domain_code: "${d.code}"`,
        `title: "${d.title}"`,
        `l2_module_count: ${d.modules.length}`,
        `ontology_standard: "BFO-2020 / 4D-SPATIOTEMPORAL"`,
        `live_trading_locked: true`,
        `risk_guardian_exclusive_capital_authority: true`,
      ].join('\n') + '\n';

      const boundariesYaml = [
        `schema_version: "1.0.0"`,
        `domain_id: "${d.id}"`,
        `upstream_domains:${d.upstreamDomains.length === 0 ? ' []' : ''}`,
        ...d.upstreamDomains.map((u) => `  - "${u}"`),
        `downstream_domains:${downstream.length === 0 ? ' []' : ''}`,
        ...downstream.map((ds) => `  - "${ds}"`),
        `cross_tenant_access_allowed: false`,
      ].join('\n') + '\n';

      const l2Lines = [
        `schema_version: "1.0.0"`,
        `domain_id: "${d.id}"`,
        `module_count: ${d.modules.length}`,
        `modules:`,
      ];
      for (const m of d.modules) {
        l2Lines.push(`  - id: "${m.id}"`);
        l2Lines.push(`    slug: "${m.slug}"`);
        l2Lines.push(`    title: "${m.title}"`);
        l2Lines.push(`    maturity_target: "${m.maturityTarget}"`);
      }

      fs.writeFileSync(path.join(domDir, '_DOMAIN_CHARTER.yaml'), charterYaml, 'utf8');
      fs.writeFileSync(path.join(domDir, '_DOMAIN_BOUNDARIES.yaml'), boundariesYaml, 'utf8');
      fs.writeFileSync(path.join(domDir, '_L2_MODULES.yaml'), l2Lines.join('\n') + '\n', 'utf8');
      generatedFilesCount += 3;
    }
  }

  // Optional leaf scaffold via --target <domain/l2/l5>
  if (options.target && tplExists && !dryRun) {
    const targetDir = path.resolve(rootDir, options.target);
    if (!targetDir.startsWith(rootDir)) {
      throw new CliUsageError('--target must resolve inside specification root');
    }
    const leafId = path.basename(targetDir);
    const vars = {
      LEAF_ID: leafId,
      MODULE_ID: leafId.split('-').slice(0, 2).join('-'),
      DOMAIN_ID: options.target.split('/')[0] || '00-ECONOMIC-FOUNDATIONS',
      TITLE: `Generated Specification Leaf ${leafId}`,
      OWNER_ROLE: 'ECONOMETRIC_ARCHITECT',
      SCOPE: 'Scaffolded 7-file specification leaf adhering to BFO/4D and PIT invariants.',
      DECISION_T: '2026-12-01T09:00:00Z',
      OBSERVATION_T: '2026-12-01T00:00:00Z',
      PUBLICATION_T: '2026-12-01T08:30:00Z',
      EFFECTIVE_T: '2026-12-01T09:00:00Z',
      SCM_GRAPH_ID: `SCM-${leafId}`,
      INTERVENTION_TARGET: 'policy_instrument',
      BASELINE_POLICY: 'BASELINE',
      COUNTERFACTUAL_POLICY: 'SHOCK_TREATMENT',
      JURISDICTION: 'GLOBAL',
      INTERPRETIVE_NOTES: 'Scaffolded under M1-M3 verification; M4 awaits external sign-off.',
      TRANSFORM_DIGEST: `sha256:${leafId.toLowerCase()}_transform_v1`,
      TENANT_ID: 'atlas-core',
      CODE_DIGEST: `sha256:${leafId.toLowerCase()}_code_v1`,
      VINTAGE_DIGEST: `sha256:${leafId.toLowerCase()}_vintage_v1`,
      SCHEMA_DIGEST: `sha256:${leafId.toLowerCase()}_schema_v1`,
      CREATED_AT_ISO: '2026-12-01T09:00:00Z',
    };
    fs.mkdirSync(targetDir, { recursive: true });
    for (const fileName of fs.readdirSync(tplDir)) {
      let body = fs.readFileSync(path.join(tplDir, fileName), 'utf8');
      for (const [k, v] of Object.entries(vars)) {
        body = body.replaceAll(`{{${k}}}`, String(v));
      }
      fs.writeFileSync(path.join(targetDir, fileName), body, 'utf8');
      generatedFilesCount += 1;
    }
  }

  // GEN-02: Verify MASTER_INDEX totals = 16 L1, 207 L2
  let gen2Passed = false;
  let gen2Detail = 'META/MASTER_INDEX.json missing';
  const idxPath = path.join(rootDir, 'META', 'MASTER_INDEX.json');
  if (fs.existsSync(idxPath)) {
    try {
      const idxData = readJsonSafe(idxPath);
      gen2Passed = idxData.totalL1Domains === 16 && idxData.totalL2Modules === 207;
      gen2Detail = `MASTER_INDEX.json verified: ${idxData.totalL1Domains} L1 domains, ${idxData.totalL2Modules} L2 modules`;
    } catch (err) {
      gen2Detail = err.message;
    }
  }
  add('GEN-02', gen2Passed, gen2Detail);

  // GEN-03: Zero unresolved {{PLACEHOLDER}} tokens outside META/TOOLING/templates
  const unresolvedFiles = [];
  function scanPlaceholders(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (full.includes(path.join('META', 'TOOLING'))) continue;
        scanPlaceholders(full);
      } else if (e.isFile() && /\.(md|yaml|yml|json)$/i.test(e.name)) {
        const txt = fs.readFileSync(full, 'utf8');
        if (/\{\{[A-Z0-9_]+\}\}/.test(txt)) {
          unresolvedFiles.push(path.relative(rootDir, full));
        }
      }
    }
  }
  scanPlaceholders(rootDir);
  add(
    'GEN-03',
    unresolvedFiles.length === 0,
    unresolvedFiles.length === 0
      ? 'Zero unresolved template placeholders across materialized specification'
      : `Unresolved placeholders in: ${unresolvedFiles.join(', ')}`
  );

  // GEN-04: Deterministic SHA-256 digest over MASTER_INDEX.json
  const digest = fs.existsSync(idxPath)
    ? crypto.createHash('sha256').update(fs.readFileSync(idxPath)).digest('hex')
    : '';
  add(
    'GEN-04',
    digest.length === 64,
    digest.length === 64
      ? `Deterministic index digest sha256:${digest.slice(0, 16)}... (generatedFiles=${generatedFilesCount})`
      : 'Unable to compute manifest digest'
  );

  return {
    tool: 'atlas-gen',
    passed: checks.every((c) => c.passed),
    digestSha256: digest,
    generatedFilesCount,
    checks,
  };
}

export function runValidate(rootDir) {
  const lintRes = runLint(rootDir);
  const xrefRes = runXref(rootDir);
  const schemaRes = runSchema(rootDir);
  const genRes = runGen(rootDir, { dryRun: true });

  const bundles = findLeafBundles(rootDir);
  const m4PassedBundles = [];
  const m4Failures = [];
  for (const b of bundles) {
    const evPath = path.join(b.dir, '07_MATURITY_EVIDENCE.json');
    try {
      const ev = readJsonSafe(evPath);
      const ext = ev.externalSignOff;
      const validM4 =
        ev.m1CharterAndSchemaPassed === true &&
        ev.m2XrefAndPitCausalityPassed === true &&
        ev.m3FeatureParityAndReproPassed === true &&
        Boolean(ext?.signedOff) &&
        Boolean(ext?.reviewerId) &&
        Boolean(ext?.authorId) &&
        ext.reviewerId.toLowerCase() !== ext.authorId.toLowerCase() &&
        Boolean(ext?.reviewerOrganization) &&
        parseIsoMs(ext?.signedAtIso) !== null &&
        String(ext?.artifactDigest ?? '').length >= 8;
      if (validM4) {
        m4PassedBundles.push(ev.bundleId);
      } else {
        m4Failures.push(`${ev.bundleId ?? path.basename(b.dir)} failed M4 external sign-off gate`);
      }
    } catch (err) {
      m4Failures.push(`${path.basename(b.dir)}: ${err.message}`);
    }
  }

  const checks = [
    {
      ruleId: 'VAL-01',
      passed: lintRes.passed,
      detail: `atlas-lint: ${lintRes.checks.filter((c) => c.passed).length}/${lintRes.checks.length} passed`,
    },
    {
      ruleId: 'VAL-02',
      passed: xrefRes.passed,
      detail: `atlas-xref: ${xrefRes.checks.filter((c) => c.passed).length}/${xrefRes.checks.length} passed`,
    },
    {
      ruleId: 'VAL-03',
      passed: schemaRes.passed,
      detail: `atlas-schema: ${schemaRes.checks.filter((c) => c.passed).length}/${schemaRes.checks.length} passed`,
    },
    {
      ruleId: 'VAL-04',
      passed: genRes.passed && m4PassedBundles.length >= 1 && m4Failures.length === 0,
      detail:
        m4Failures.length === 0 && m4PassedBundles.length >= 1
          ? `M1-M4 gates + independent external sign-off passed for [${m4PassedBundles.join(', ')}]; GEN parity ok`
          : `M4/GEN failures: ${m4Failures.join('; ') || 'no M4 leaf passed'}`,
    },
  ];

  return {
    tool: 'atlas-validate',
    passed: checks.every((c) => c.passed),
    checks,
    stages: {
      lint: lintRes,
      xref: xrefRes,
      schema: schemaRes,
      gen: genRes,
    },
    m4CertifiedBundles: m4PassedBundles,
  };
}

export function formatAndExit(result, format) {
  if (format === 'json') {
    process.stdout.write(JSON.stringify(result, null, 2) + '\n');
  } else {
    const status = result.passed ? 'PASS' : 'FAIL';
    process.stdout.write(`[${result.tool}] ${status}\n`);
    for (const chk of result.checks) {
      process.stdout.write(`  ${chk.passed ? 'PASS' : 'FAIL'} ${chk.ruleId}: ${chk.detail}\n`);
    }
  }
  process.exit(result.passed ? 0 : 1);
}
