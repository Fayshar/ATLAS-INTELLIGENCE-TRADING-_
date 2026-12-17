import { spawnSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it } from 'vitest';

const REPO_ROOT = process.cwd();
const SPEC_ROOT = path.join(REPO_ROOT, 'ATLAS', 'ATLAS-ADVANCED-APPLIED-ECONOMICS');
const BIN_DIR = path.join(REPO_ROOT, 'bin');

function runCli(binName: string, args: string[]) {
  return spawnSync(process.execPath, [path.join(BIN_DIR, binName), ...args], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  });
}

function makeTempSpecCopy(): string {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-spec-test-'));
  fs.cpSync(SPEC_ROOT, tmpDir, { recursive: true });
  return tmpDir;
}

const createdTemps: string[] = [];
afterEach(() => {
  while (createdTemps.length > 0) {
    const dir = createdTemps.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('ATLAS Applied Economics CLI suite (/bin/atlas-*)', () => {
  it('passes all 5 CLIs with exit code 0 on the materialized ATLAS-ADVANCED-APPLIED-ECONOMICS root', () => {
    for (const [bin, extra] of [
      ['atlas-lint', ['--format', 'json']],
      ['atlas-xref', ['--format', 'json']],
      ['atlas-schema', ['--format', 'json']],
      ['atlas-gen', ['verify', '--format', 'json']],
      ['atlas-validate', ['run', '--format', 'json']],
    ] as const) {
      const res = runCli(bin, [...extra]);
      expect(res.status, `${bin} stderr=${res.stderr} stdout=${res.stdout}`).toBe(0);
      const parsed = JSON.parse(res.stdout);
      expect(parsed.passed).toBe(true);
    }
  });

  it('returns exit code 2 for invalid CLI arguments or missing root', () => {
    const badFormat = runCli('atlas-validate', ['run', '--format', 'xml']);
    expect(badFormat.status).toBe(2);

    const missingRoot = runCli('atlas-lint', ['--root', '/tmp/does-not-exist-atlas-xyz']);
    expect(missingRoot.status).toBe(2);

    const badSubcmd = runCli('atlas-gen', ['unknown-cmd']);
    expect(badSubcmd.status).toBe(2);
  });

  it('fails XREF-01 with exit code 1 when a cycle is introduced in META/DAG.json', () => {
    const tmp = makeTempSpecCopy();
    createdTemps.push(tmp);
    const dagPath = path.join(tmp, 'META', 'DAG.json');
    const dag = JSON.parse(fs.readFileSync(dagPath, 'utf8'));
    dag.edges.push({ from: '15-DEPLOYMENT-MONITORING', to: '00-ECONOMIC-FOUNDATIONS' });
    fs.writeFileSync(dagPath, JSON.stringify(dag, null, 2));

    const res = runCli('atlas-xref', ['--root', tmp, '--format', 'json']);
    expect(res.status).toBe(1);
    const out = JSON.parse(res.stdout);
    expect(out.checks.find((c: { ruleId: string }) => c.ruleId === 'XREF-01')?.passed).toBe(false);
  });

  it('fails SCHM-02 and SCHM-04 with exit code 1 on lookahead leakage and feature parity mismatch', () => {
    const tmp = makeTempSpecCopy();
    createdTemps.push(tmp);
    const leafDir = path.join(
      tmp,
      '00-ECONOMIC-FOUNDATIONS',
      'EF-01-ECONOMIC-THEORY',
      'EF-01-01-ONTOLOGY-OF-ECONOMIC-ENTITIES'
    );

    const ontPath = path.join(leafDir, '02_ONTOLOGY.yaml');
    const ontText = fs.readFileSync(ontPath, 'utf8').replace(
      'publication_t: "2026-12-01T08:30:00Z"',
      'publication_t: "2026-12-05T08:30:00Z"'
    );
    fs.writeFileSync(ontPath, ontText);

    const dataPath = path.join(leafDir, '04_DATA_AND_VINTAGE_CONTRACT.yaml');
    const dataText = fs.readFileSync(dataPath, 'utf8').replace(
      /online_transform_digest: ".*"/,
      'online_transform_digest: "sha256:tampered_mismatch"'
    );
    fs.writeFileSync(dataPath, dataText);

    const res = runCli('atlas-schema', ['--root', tmp, '--format', 'json']);
    expect(res.status).toBe(1);
    const out = JSON.parse(res.stdout);
    expect(out.checks.find((c: { ruleId: string }) => c.ruleId === 'SCHM-02')?.passed).toBe(false);
    expect(out.checks.find((c: { ruleId: string }) => c.ruleId === 'SCHM-04')?.passed).toBe(false);
  });

  it('fails VAL-04 with exit code 1 if M4 external sign-off is self-signed', () => {
    const tmp = makeTempSpecCopy();
    createdTemps.push(tmp);
    const evPath = path.join(
      tmp,
      '00-ECONOMIC-FOUNDATIONS',
      'EF-01-ECONOMIC-THEORY',
      'EF-01-01-ONTOLOGY-OF-ECONOMIC-ENTITIES',
      '07_MATURITY_EVIDENCE.json'
    );
    const ev = JSON.parse(fs.readFileSync(evPath, 'utf8'));
    ev.externalSignOff.reviewerId = ev.externalSignOff.authorId;
    fs.writeFileSync(evPath, JSON.stringify(ev, null, 2));

    const res = runCli('atlas-validate', ['run', '--root', tmp, '--format', 'json']);
    expect(res.status).toBe(1);
    const out = JSON.parse(res.stdout);
    expect(out.checks.find((c: { ruleId: string }) => c.ruleId === 'VAL-04')?.passed).toBe(false);
  });

  it('fails LINT-02/03 when an L1 domain directory is removed, and supports atlas-gen scaffold', () => {
    const tmp = makeTempSpecCopy();
    createdTemps.push(tmp);

    const scaffoldRes = runCli('atlas-gen', [
      'scaffold',
      '--root',
      tmp,
      '--target',
      '01-DATA-AND-MEASUREMENT/DM-01-PRICE-INDEXES/DM-01-01-CORE-CPI',
      '--format',
      'json',
    ]);
    expect(scaffoldRes.status).toBe(0);
    const scaffoldOut = JSON.parse(scaffoldRes.stdout);
    expect(scaffoldOut.passed).toBe(true);
    expect(
      fs.existsSync(
        path.join(tmp, '01-DATA-AND-MEASUREMENT', 'DM-01-PRICE-INDEXES', 'DM-01-01-CORE-CPI', '01_CHARTER.yaml')
      )
    ).toBe(true);

    fs.rmSync(path.join(tmp, '15-DEPLOYMENT-MONITORING'), { recursive: true, force: true });
    const lintRes = runCli('atlas-lint', ['--root', tmp, '--format', 'json']);
    expect(lintRes.status).toBe(1);
    const lintOut = JSON.parse(lintRes.stdout);
    expect(lintOut.checks.find((c: { ruleId: string }) => c.ruleId === 'LINT-02')?.passed).toBe(false);
    expect(lintOut.checks.find((c: { ruleId: string }) => c.ruleId === 'LINT-03')?.passed).toBe(false);
  });
});
