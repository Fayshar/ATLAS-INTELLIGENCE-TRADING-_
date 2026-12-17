import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { FirewallDecision, PolicyDocument, PolicyManifestSnapshot } from './types.ts';

const REQUIRED_POLICY_FILES = [
  'default-deny.yaml',
  'network-policies.yaml',
  'api-policies.yaml',
  'agent-policies.yaml',
  'database-policies.yaml',
  'trading-policies.yaml',
  'administrative-policies.yaml',
] as const;

function parseScalar(raw: string): unknown {
  const trimmed = raw.trim();
  if (trimmed === 'true') return true;
  if (trimmed === 'false') return false;
  if (trimmed === 'null') return null;
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) return Number(trimmed);
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

/**
 * Deterministic zero-dependency YAML subset parser for USF policies.
 * Fails strictly on invalid syntax so corrupted or tampered policy files never silently default to ALLOW.
 */
export function parsePolicyYamlStrict(content: string, fileName: string): Record<string, unknown> {
  if (!content || !content.trim()) {
    throw new Error(`EMPTY_POLICY_FILE:${fileName}`);
  }
  if (content.includes('\t')) {
    throw new Error(`INVALID_YAML_TAB_INDENT:${fileName}`);
  }

  const root: Record<string, unknown> = {};
  const stack: Array<{ indent: number; container: Record<string, unknown> | unknown[] }> = [
    { indent: -1, container: root },
  ];

  const lines = content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const rawLine = lines[i];
    const withoutComment = rawLine.replace(/\s+#.*$/, '');
    if (!withoutComment.trim() || withoutComment.trim().startsWith('#')) {
      continue;
    }

    const indentMatch = withoutComment.match(/^(\s*)/);
    const indent = indentMatch ? indentMatch[1].length : 0;
    const trimmed = withoutComment.trim();

    while (stack.length > 1 && indent <= stack[stack.length - 1].indent) {
      stack.pop();
    }
    const parent = stack[stack.length - 1].container;

    if (trimmed.startsWith('- ')) {
      if (!Array.isArray(parent)) {
        throw new Error(`YAML_ARRAY_ITEM_WITHOUT_LIST:${fileName}:line_${i + 1}`);
      }
      const itemVal = trimmed.slice(2).trim();
      parent.push(parseScalar(itemVal));
      continue;
    }

    const colonIdx = trimmed.indexOf(':');
    if (colonIdx <= 0) {
      throw new Error(`YAML_SYNTAX_ERROR:${fileName}:line_${i + 1}`);
    }
    if (Array.isArray(parent)) {
      throw new Error(`YAML_MAP_KEY_INSIDE_ARRAY:${fileName}:line_${i + 1}`);
    }

    const key = trimmed.slice(0, colonIdx).trim();
    if (!/^[A-Za-z0-9_.-]+$/.test(key)) {
      throw new Error(`YAML_INVALID_KEY:${fileName}:line_${i + 1}`);
    }
    const rest = trimmed.slice(colonIdx + 1).trim();

    if (rest.length > 0) {
      parent[key] = parseScalar(rest);
      continue;
    }

    // Look ahead to determine whether nested container is an array or object
    let nextTrimmed = '';
    for (let j = i + 1; j < lines.length; j += 1) {
      const candidate = lines[j].replace(/\s+#.*$/, '').trim();
      if (candidate && !candidate.startsWith('#')) {
        nextTrimmed = candidate;
        break;
      }
    }
    const childContainer: Record<string, unknown> | unknown[] = nextTrimmed.startsWith('- ')
      ? []
      : {};
    parent[key] = childContainer;
    stack.push({ indent, container: childContainer });
  }

  return root;
}

export function canonicalizeObject(val: unknown): unknown {
  if (Array.isArray(val)) return val.map(canonicalizeObject);
  if (val && typeof val === 'object') {
    const obj = val as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const k of Object.keys(obj).sort()) {
      sorted[k] = canonicalizeObject(obj[k]);
    }
    return sorted;
  }
  return val;
}

export class PolicyVersionManager {
  private readonly policyDir: string;
  private snapshot: PolicyManifestSnapshot;
  private expectedManifestHash: string | null = null;
  private externalTampered = false;

  constructor(policyDir?: string) {
    this.policyDir =
      policyDir ?? path.resolve(process.cwd(), 'src', 'security', 'firewall', 'policies');
    this.snapshot = this.loadAndSealPolicies();
  }

  private loadAndSealPolicies(): PolicyManifestSnapshot {
    const loadedAtIso = new Date().toISOString();
    const policies: Record<string, PolicyDocument> = {};

    try {
      for (const fileName of REQUIRED_POLICY_FILES) {
        const resolved = path.resolve(this.policyDir, fileName);
        if (!resolved.startsWith(path.resolve(this.policyDir) + path.sep)) {
          throw new Error(`POLICY_PATH_ESCAPE:${fileName}`);
        }
        if (!fs.existsSync(resolved)) {
          throw new Error(`MISSING_POLICY_FILE:${fileName}`);
        }
        const raw = fs.readFileSync(resolved, 'utf8');
        const parsed = parsePolicyYamlStrict(raw, fileName);
        const policyId = String(parsed.policyId ?? '');
        const version = String(parsed.version ?? '');
        const defaultDecision = String(parsed.defaultDecision ?? '') as FirewallDecision;
        if (!policyId || !version || defaultDecision !== 'DENY') {
          throw new Error(`INVALID_POLICY_HEADER_OR_NOT_DEFAULT_DENY:${fileName}`);
        }

        const sha256 = crypto
          .createHash('sha256')
          .update(JSON.stringify(canonicalizeObject(parsed)))
          .digest('hex');

        policies[policyId] = {
          policyId,
          fileName,
          version,
          defaultDecision,
          sha256,
          parsed,
        };
      }

      const master = policies['USF-DEFAULT-DENY'];
      if (!master) {
        throw new Error('MISSING_MASTER_DEFAULT_DENY_POLICY');
      }
      if (master.parsed.failClosedOnPolicyError !== true) {
        throw new Error('MASTER_POLICY_MUST_FAIL_CLOSED');
      }

      const manifestHash = crypto
        .createHash('sha256')
        .update(
          REQUIRED_POLICY_FILES.map((f) => {
            const found = Object.values(policies).find((p) => p.fileName === f);
            return `${f}:${found?.sha256 ?? 'missing'}`;
          }).join('|')
        )
        .digest('hex');

      if (!this.expectedManifestHash) {
        this.expectedManifestHash = manifestHash;
      }
      const tampered = this.externalTampered || manifestHash !== this.expectedManifestHash;

      return {
        version: `${master.version}#${manifestHash.slice(0, 12)}`,
        manifestHash,
        loadedAtIso,
        valid: !tampered,
        tampered,
        errorReason: tampered ? 'POLICY_MANIFEST_INTEGRITY_MISMATCH' : undefined,
        policies,
      };
    } catch (err: unknown) {
      return {
        version: 'CORRUPTED_FAIL_CLOSED',
        manifestHash: '0'.repeat(64),
        loadedAtIso,
        valid: false,
        tampered: true,
        errorReason: err instanceof Error ? err.message : 'POLICY_LOAD_FAILED',
        policies: {},
      };
    }
  }

  public reloadAndVerify(): PolicyManifestSnapshot {
    this.snapshot = this.loadAndSealPolicies();
    return this.snapshot;
  }

  public getSnapshot(): PolicyManifestSnapshot {
    return this.snapshot;
  }

  public verifyIntegrityOnDisk(): PolicyManifestSnapshot {
    return this.reloadAndVerify();
  }

  public getPolicy(policyId: string): PolicyDocument | null {
    return this.snapshot.policies[policyId] ?? null;
  }

  public markTamperedForTestOrDetection(reason: string): void {
    this.externalTampered = true;
    this.snapshot = {
      ...this.snapshot,
      valid: false,
      tampered: true,
      errorReason: reason,
    };
  }

  public clearTamperWithHumanApproval(): PolicyManifestSnapshot {
    this.externalTampered = false;
    this.expectedManifestHash = null;
    this.snapshot = this.loadAndSealPolicies();
    return this.snapshot;
  }
}
