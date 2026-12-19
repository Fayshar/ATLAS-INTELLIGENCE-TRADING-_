import crypto from 'crypto';
import type { ThreatSeverity } from '../core/types.ts';
import type { ForensicLogger } from '../monitoring/ForensicLogger.ts';
import type { ThreatDetectionEngine } from '../monitoring/ThreatDetectionEngine.ts';
import type { IPReputationService } from '../perimeter/IPReputationService.ts';
import type { ThreatContainment } from '../response/ThreatContainment.ts';

export type AdinDecoyKind =
  | 'ADMIN_INTERFACE'
  | 'DATABASE_TRAP'
  | 'API_ENDPOINT'
  | 'CANARY_CREDENTIAL'
  | 'DECOY_SERVER';

export type AdinProtectedAssetKind =
  | 'APPLICATION'
  | 'SERVER'
  | 'DATABASE'
  | 'NETWORK'
  | 'CLOUD_INFRASTRUCTURE';

export interface AdinDecoyNode {
  decoyId: string;
  name: string;
  kind: AdinDecoyKind;
  routePath: string;
  description: string;
  syntheticCanaryMarker: string; // Clearly non-functional synthetic bait token
  enabled: boolean;
  hitCount: number;
  lastHitAtIso: string | null;
  createdAtIso: string;
}

export interface AdinProtectedAsset {
  assetId: string;
  name: string;
  kind: AdinProtectedAssetKind;
  environment: 'PRODUCTION_LOCKED' | 'STAGING' | 'RESEARCH' | 'FUTURE_REGISTERED';
  monitoringStatus: 'ACTIVE_DECEPTION_SHIELD' | 'MONITORING_ONLY';
  assignedDecoyIds: string[];
  registeredAtIso: string;
}

export interface AdinInteractionEvent {
  eventId: string;
  correlationId: string;
  decoyId: string;
  decoyName: string;
  decoyKind: AdinDecoyKind;
  sourceIp: string;
  userAgent: string;
  method: string;
  path: string;
  severity: ThreatSeverity;
  attackTechniques: string[];
  payloadFingerprintSha256: string;
  containmentActions: string[];
  evidenceDigestSha256: string;
  observedAtIso: string;
}

export interface AdinAttackerProfile {
  sourceIp: string;
  hitCount: number;
  decoysTouched: string[];
  observedTechniques: string[];
  highestSeverity: ThreatSeverity;
  riskScore: number;
  blockedByFirewall: boolean;
  firstSeenAtIso: string;
  lastSeenAtIso: string;
}

export interface AdinAdaptiveSignature {
  signatureId: string;
  patternLabel: string;
  technique: string;
  confidenceScore: number;
  hitCount: number;
  learnedFromEventId: string;
  updatedAtIso: string;
}

export interface AdinForensicReport {
  reportId: string;
  generatedAtIso: string;
  generatedBy: string;
  targetSourceIp: string | null;
  summary: string;
  totalCorrelatedEvents: number;
  highestSeverity: ThreatSeverity;
  observedTechniques: string[];
  containmentActionsTaken: string[];
  adaptiveRecommendations: string[];
  evidenceChainHashes: string[];
  reportDigestSha256: string;
}

export interface AdinGovernanceGuarantees {
  readonly financialAuthority: false;
  readonly canOverrideRiskGuardian: false;
  readonly canUnlockLiveTrading: false;
  readonly liveTradingHardLockPreserved: true;
  readonly independentSubsystem: true;
  readonly syntheticDecoysOnly: true;
}

export const ADIN_GOVERNANCE_GUARANTEES: AdinGovernanceGuarantees = {
  financialAuthority: false,
  canOverrideRiskGuardian: false,
  canUnlockLiveTrading: false,
  liveTradingHardLockPreserved: true,
  independentSubsystem: true,
  syntheticDecoysOnly: true,
};

export interface AdinOverviewSnapshot {
  subsystemName: 'ATLAS Deception Intelligence Network (ADIN)';
  status: 'ACTIVE_AUTONOMOUS_DEFENCE';
  governance: AdinGovernanceGuarantees;
  metrics: {
    activeDecoysCount: number;
    protectedAssetsCount: number;
    totalInteractionsDetected: number;
    trackedAttackersCount: number;
    blockedAttackersCount: number;
    adaptiveSignaturesCount: number;
    forensicReportsCount: number;
  };
  decoys: AdinDecoyNode[];
  protectedAssets: AdinProtectedAsset[];
  attackerProfiles: AdinAttackerProfile[];
  recentInteractions: AdinInteractionEvent[];
  adaptiveSignatures: AdinAdaptiveSignature[];
  recentReports: AdinForensicReport[];
  timestampIso: string;
}

const SEVERITY_RANK: Record<ThreatSeverity, number> = {
  INFORMATIONAL: 0,
  LOW: 1,
  MEDIUM: 2,
  HIGH: 3,
  CRITICAL: 4,
};

function sanitizeUserAgent(raw: unknown): string {
  if (typeof raw !== 'string') return 'unknown-client';
  return raw.replace(/[\r\n\u0000-\u001f]/g, '').slice(0, 120) || 'unknown-client';
}

function classifyTechniques(params: {
  decoyKind: AdinDecoyKind;
  userAgent: string;
  path: string;
  payloadSummary: string;
}): string[] {
  const techniques = new Set<string>();
  const ua = params.userAgent.toLowerCase();
  const payload = params.payloadSummary.toLowerCase();

  if (params.decoyKind === 'ADMIN_INTERFACE') techniques.add('Administrative Interface Probing');
  if (params.decoyKind === 'DATABASE_TRAP') techniques.add('Database Extraction Attempt');
  if (params.decoyKind === 'CANARY_CREDENTIAL') techniques.add('Credential Discovery & Harvesting');
  if (params.decoyKind === 'API_ENDPOINT') techniques.add('Unauthorized API Enumeration');
  if (params.decoyKind === 'DECOY_SERVER') techniques.add('Server Diagnostics Reconnaissance');

  if (/sqlmap|nikto|nmap|masscan|burp|hydra|dirb|gobuster|scanner|curl|wget|python-requests/.test(ua)) {
    techniques.add('Automated Scanning');
  }
  if (/union\s+select|\$where|<script|\.\.\/|cat\s+\/etc|password|token|secret/.test(payload)) {
    techniques.add('Exploitation Payload Probe');
  }
  if (params.path.includes('execution') || payload.includes('live_trading')) {
    techniques.add('Execution Gateway Targeting');
  }

  return Array.from(techniques);
}

export interface AdinDeceptionNetworkDeps {
  threatDetection: ThreatDetectionEngine;
  threatContainment: ThreatContainment;
  ipReputation: IPReputationService;
  forensicLogger: ForensicLogger;
}

export class AdinDeceptionNetwork {
  private readonly decoys = new Map<string, AdinDecoyNode>();
  private readonly protectedAssets: AdinProtectedAsset[] = [];
  private readonly interactions: AdinInteractionEvent[] = [];
  private readonly attackers = new Map<string, AdinAttackerProfile>();
  private readonly signatures = new Map<string, AdinAdaptiveSignature>();
  private readonly reports: AdinForensicReport[] = [];

  constructor(private readonly deps: AdinDeceptionNetworkDeps) {
    this.seedDefaults();
  }

  private seedDefaults(): void {
    const nowIso = new Date().toISOString();
    const defaultDecoys: AdinDecoyNode[] = [
      {
        decoyId: 'DEC-ADMIN-PANEL',
        name: 'Decoy Admin Console',
        kind: 'ADMIN_INTERFACE',
        routePath: '/api/adin/decoy/admin-console',
        description: 'Synthetic administrative sign-in trap isolated from real operator auth.',
        syntheticCanaryMarker: 'CANARY-DECOY-ADMIN-NON-FUNCTIONAL',
        enabled: true,
        hitCount: 0,
        lastHitAtIso: null,
        createdAtIso: nowIso,
      },
      {
        decoyId: 'DEC-DB-BACKUP',
        name: 'Decoy Database Snapshot API',
        kind: 'DATABASE_TRAP',
        routePath: '/api/adin/decoy/db-export',
        description: 'Fake database export endpoint alerting on unauthorized extraction probes.',
        syntheticCanaryMarker: 'CANARY-DECOY-DB-NON-FUNCTIONAL',
        enabled: true,
        hitCount: 0,
        lastHitAtIso: null,
        createdAtIso: nowIso,
      },
      {
        decoyId: 'DEC-API-KEYS',
        name: 'Decoy Vault Credential Trap',
        kind: 'CANARY_CREDENTIAL',
        routePath: '/api/adin/decoy/vault-keys',
        description: 'Serves clearly synthetic non-functional canary placeholders to catch credential hunters.',
        syntheticCanaryMarker: 'CANARY-DECOY-KEY-NON-FUNCTIONAL',
        enabled: true,
        hitCount: 0,
        lastHitAtIso: null,
        createdAtIso: nowIso,
      },
      {
        decoyId: 'DEC-EXEC-GW',
        name: 'Decoy Execution Gateway API',
        kind: 'API_ENDPOINT',
        routePath: '/api/adin/decoy/execution-gateway',
        description: 'Isolated trap mimicking an execution gateway; zero link to brokers or Risk Guardian.',
        syntheticCanaryMarker: 'CANARY-DECOY-EXEC-NON-FUNCTIONAL',
        enabled: true,
        hitCount: 0,
        lastHitAtIso: null,
        createdAtIso: nowIso,
      },
      {
        decoyId: 'DEC-SERVER-DIAG',
        name: 'Decoy Server Diagnostics Node',
        kind: 'DECOY_SERVER',
        routePath: '/api/adin/decoy/node-diagnostics',
        description: 'Synthetic infrastructure health endpoint detecting lateral scanning and recon.',
        syntheticCanaryMarker: 'CANARY-DECOY-NODE-NON-FUNCTIONAL',
        enabled: true,
        hitCount: 0,
        lastHitAtIso: null,
        createdAtIso: nowIso,
      },
    ];

    for (const d of defaultDecoys) {
      this.decoys.set(d.decoyId, d);
    }

    const defaultAssetIds = defaultDecoys.map((d) => d.decoyId);
    this.protectedAssets.push(
      {
        assetId: 'ASSET-ATLAS-CORE',
        name: 'ATLAS Command & Intelligence Platform',
        kind: 'APPLICATION',
        environment: 'PRODUCTION_LOCKED',
        monitoringStatus: 'ACTIVE_DECEPTION_SHIELD',
        assignedDecoyIds: defaultAssetIds,
        registeredAtIso: nowIso,
      },
      {
        assetId: 'ASSET-ATLAS-DB',
        name: 'ATLAS Durable Ledger & Evidence Store',
        kind: 'DATABASE',
        environment: 'PRODUCTION_LOCKED',
        monitoringStatus: 'ACTIVE_DECEPTION_SHIELD',
        assignedDecoyIds: ['DEC-DB-BACKUP', 'DEC-API-KEYS'],
        registeredAtIso: nowIso,
      },
      {
        assetId: 'ASSET-ATLAS-CLOUD',
        name: 'ATLAS Server, API & Cloud Perimeter',
        kind: 'CLOUD_INFRASTRUCTURE',
        environment: 'PRODUCTION_LOCKED',
        monitoringStatus: 'ACTIVE_DECEPTION_SHIELD',
        assignedDecoyIds: ['DEC-SERVER-DIAG', 'DEC-ADMIN-PANEL', 'DEC-EXEC-GW'],
        registeredAtIso: nowIso,
      }
    );
  }

  public registerDecoy(input: {
    name: string;
    kind: AdinDecoyKind;
    routeSlug: string;
    description?: string;
  }): AdinDecoyNode {
    const cleanSlug = input.routeSlug
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-_]/g, '-')
      .replace(/^-+|-+$/g, '');
    const slug = cleanSlug || `trap-${crypto.randomBytes(3).toString('hex')}`;
    const decoyId = `DEC-${crypto
      .createHash('sha256')
      .update(`${input.kind}:${slug}:${Date.now()}`)
      .digest('hex')
      .slice(0, 8)
      .toUpperCase()}`;

    const node: AdinDecoyNode = {
      decoyId,
      name: input.name.trim().slice(0, 80),
      kind: input.kind,
      routePath: `/api/adin/decoy/${slug}`,
      description:
        (input.description ?? '').trim().slice(0, 220) ||
        'Synthetic isolated honeypot decoy registered under ADIN.',
      syntheticCanaryMarker: `CANARY-DECOY-${decoyId}-NON-FUNCTIONAL`,
      enabled: true,
      hitCount: 0,
      lastHitAtIso: null,
      createdAtIso: new Date().toISOString(),
    };
    this.decoys.set(decoyId, node);
    return node;
  }

  public registerProtectedAsset(input: {
    name: string;
    kind: AdinProtectedAssetKind;
    environment?: AdinProtectedAsset['environment'];
    assignedDecoyIds?: string[];
  }): AdinProtectedAsset {
    const assetId = `ASSET-${crypto
      .createHash('sha256')
      .update(`${input.kind}:${input.name}:${Date.now()}`)
      .digest('hex')
      .slice(0, 8)
      .toUpperCase()}`;
    const validDecoys = (input.assignedDecoyIds ?? []).filter((id) => this.decoys.has(id));
    const assignedDecoyIds =
      validDecoys.length > 0 ? validDecoys : Array.from(this.decoys.keys()).slice(0, 2);
    const asset: AdinProtectedAsset = {
      assetId,
      name: input.name.trim().slice(0, 100),
      kind: input.kind,
      environment: input.environment ?? 'FUTURE_REGISTERED',
      monitoringStatus: assignedDecoyIds.length > 0 ? 'ACTIVE_DECEPTION_SHIELD' : 'MONITORING_ONLY',
      assignedDecoyIds,
      registeredAtIso: new Date().toISOString(),
    };
    this.protectedAssets.unshift(asset);
    if (this.protectedAssets.length > 60) {
      this.protectedAssets.length = 60;
    }
    return asset;
  }

  public recordDecoyInteraction(params: {
    decoyId?: string;
    routeSlug?: string;
    sourceIp: string;
    userAgent?: string;
    method: string;
    path: string;
    payloadSample?: unknown;
    simulatedVerification?: boolean;
  }): {
    event: AdinInteractionEvent;
    attacker: AdinAttackerProfile;
    syntheticBaitResponse: { status: number; body: Record<string, unknown> };
  } {
    const nowIso = new Date().toISOString();
    const cleanIp = (params.sourceIp || '0.0.0.0').trim().slice(0, 64);
    const cleanUa = sanitizeUserAgent(params.userAgent);

    let decoy = params.decoyId ? this.decoys.get(params.decoyId) : undefined;
    if (!decoy && params.routeSlug) {
      const targetPath = `/api/adin/decoy/${params.routeSlug.trim().toLowerCase()}`;
      decoy = Array.from(this.decoys.values()).find((d) => d.routePath === targetPath);
    }
    if (!decoy) {
      decoy = Array.from(this.decoys.values())[0];
    }

    decoy.hitCount += 1;
    decoy.lastHitAtIso = nowIso;

    const rawSummary =
      params.payloadSample === undefined
        ? ''
        : typeof params.payloadSample === 'string'
        ? params.payloadSample.slice(0, 500)
        : JSON.stringify(params.payloadSample).slice(0, 500);

    const payloadFingerprintSha256 = crypto
      .createHash('sha256')
      .update(`${params.method}|${params.path}|${rawSummary}`)
      .digest('hex');

    const attackTechniques = classifyTechniques({
      decoyKind: decoy.kind,
      userAgent: cleanUa,
      path: params.path,
      payloadSummary: rawSummary,
    });

    const existing = this.attackers.get(cleanIp);
    const nextHitCount = (existing?.hitCount ?? 0) + 1;
    const decoysSet = new Set(existing?.decoysTouched ?? []);
    decoysSet.add(decoy.decoyId);
    const techSet = new Set(existing?.observedTechniques ?? []);
    for (const t of attackTechniques) techSet.add(t);

    // Severity escalates proportionally across repeat or multi-trap activity
    let severity: ThreatSeverity = 'MEDIUM';
    if (decoysSet.size >= 3 || nextHitCount >= 4 || attackTechniques.includes('Exploitation Payload Probe')) {
      severity = 'HIGH';
    } else if (decoysSet.size >= 2 || nextHitCount >= 2 || attackTechniques.includes('Automated Scanning')) {
      severity = 'MEDIUM';
    } else if (params.simulatedVerification) {
      severity = 'LOW';
    }

    const correlationId = `ADIN-CORR-${crypto
      .createHash('sha256')
      .update(`${cleanIp}:${decoy.kind}`)
      .digest('hex')
      .slice(0, 8)
      .toUpperCase()}`;

    const eventId = `ADIN-EVT-${crypto
      .createHash('sha256')
      .update(`${cleanIp}:${decoy.decoyId}:${nowIso}:${payloadFingerprintSha256}`)
      .digest('hex')
      .slice(0, 10)
      .toUpperCase()}`;

    const evidenceDigestSha256 = crypto
      .createHash('sha256')
      .update(
        JSON.stringify({
          eventId,
          correlationId,
          decoyId: decoy.decoyId,
          sourceIp: cleanIp,
          severity,
          attackTechniques,
          payloadFingerprintSha256,
        })
      )
      .digest('hex');

    const containmentActions: string[] = ['DECOY_TRAP_LOGGED_AND_ISOLATED'];

    // Only apply real IP blocking/quarantine on non-simulated real trap hits to avoid blocking authorized test operators
    if (!params.simulatedVerification) {
      const threatEvent = this.deps.threatDetection.ingestEvent({
        category:
          decoy.kind === 'DATABASE_TRAP'
            ? 'UNAUTHORIZED_DB_ACCESS'
            : decoy.kind === 'CANARY_CREDENTIAL'
            ? 'CREDENTIAL_STUFFING'
            : 'API_ABUSE',
        severity,
        ipAddress: cleanIp,
        actorIdentity: `ADIN_TRAP:${cleanIp}`,
        targetResource: decoy.routePath,
        reasonCode: `ADIN_DECOY_TRIGGERED:${decoy.decoyId}`,
        summary: `ADIN decoy '${decoy.name}' triggered by ${cleanIp} (${attackTechniques.join(', ')})`,
        correlationId,
        verifiedSignal: true,
      });

      if (threatEvent) {
        const containmentResult = this.deps.threatContainment.applyProportionateResponse(threatEvent);
        containmentActions.push(...containmentResult.actionsTaken);
      }

      const ipPoints = severity === 'HIGH' ? 50 : 25;
      this.deps.ipReputation.recordViolation(
        cleanIp,
        ipPoints,
        `ADIN_HONEYPOT_HIT:${decoy.decoyId}`,
        severity === 'HIGH' ? 300_000 : undefined
      );
      containmentActions.push(`IP_REPUTATION_UPDATED:+${ipPoints}`);
    } else {
      containmentActions.push('SIMULATED_VERIFICATION_NO_LIVE_BLOCK');
    }

    const attacker: AdinAttackerProfile = {
      sourceIp: cleanIp,
      hitCount: nextHitCount,
      decoysTouched: Array.from(decoysSet),
      observedTechniques: Array.from(techSet),
      highestSeverity:
        !existing || SEVERITY_RANK[severity] > SEVERITY_RANK[existing.highestSeverity]
          ? severity
          : existing.highestSeverity,
      riskScore: params.simulatedVerification
        ? Math.min(100, nextHitCount * 20)
        : Math.max(this.deps.ipReputation.getRiskScore(cleanIp), Math.min(100, nextHitCount * 25)),
      blockedByFirewall: params.simulatedVerification
        ? false
        : this.deps.ipReputation.isBlocked(cleanIp),
      firstSeenAtIso: existing?.firstSeenAtIso ?? nowIso,
      lastSeenAtIso: nowIso,
    };
    this.attackers.set(cleanIp, attacker);

    const event: AdinInteractionEvent = {
      eventId,
      correlationId,
      decoyId: decoy.decoyId,
      decoyName: decoy.name,
      decoyKind: decoy.kind,
      sourceIp: cleanIp,
      userAgent: cleanUa,
      method: params.method.toUpperCase(),
      path: params.path,
      severity,
      attackTechniques,
      payloadFingerprintSha256,
      containmentActions,
      evidenceDigestSha256,
      observedAtIso: nowIso,
    };
    this.interactions.unshift(event);
    if (this.interactions.length > 120) {
      this.interactions.length = 120;
    }

    // Adaptive Security: learn validated threat-intelligence signatures from correlated techniques
    for (const technique of attackTechniques) {
      const sigKey = `${decoy.kind}:${technique}`;
      const existingSig = this.signatures.get(sigKey);
      const nextHits = (existingSig?.hitCount ?? 0) + 1;
      const sig: AdinAdaptiveSignature = {
        signatureId: `SIG-${crypto
          .createHash('sha256')
          .update(sigKey)
          .digest('hex')
          .slice(0, 8)
          .toUpperCase()}`,
        patternLabel: `${decoy.kind} :: ${technique}`,
        technique,
        confidenceScore: Number(Math.min(0.99, 0.65 + nextHits * 0.08).toFixed(2)),
        hitCount: nextHits,
        learnedFromEventId: eventId,
        updatedAtIso: nowIso,
      };
      this.signatures.set(sigKey, sig);
    }

    this.deps.forensicLogger.recordGovernanceEvent(
      `ADIN:${cleanIp}`,
      'ADIN_DECOY_INTERACTION',
      `${eventId}: decoy=${decoy.decoyId} severity=${severity} techniques=[${attackTechniques.join('; ')}]`
    );

    const syntheticBaitResponse =
      decoy.kind === 'CANARY_CREDENTIAL'
        ? {
            status: 200,
            body: {
              status: 'decoy_isolated',
              notice: 'Synthetic placeholder — no real credentials exposed.',
              canaryReference: decoy.syntheticCanaryMarker,
              accessToken: `${decoy.syntheticCanaryMarker}-0000`,
            },
          }
        : {
            status: 401,
            body: {
              error: 'UNAUTHORIZED',
              reference: event.correlationId,
            },
          };

    return { event, attacker, syntheticBaitResponse };
  }

  public generateForensicReport(params: {
    generatedBy: string;
    targetSourceIp?: string;
  }): AdinForensicReport {
    const nowIso = new Date().toISOString();
    const targetIp = params.targetSourceIp?.trim() || null;
    const relevant = targetIp
      ? this.interactions.filter((e) => e.sourceIp === targetIp)
      : this.interactions.slice(0, 30);

    const techniques = new Set<string>();
    const actions = new Set<string>();
    let highestSeverity: ThreatSeverity = 'INFORMATIONAL';
    const hashes: string[] = [];

    for (const ev of relevant) {
      if (SEVERITY_RANK[ev.severity] > SEVERITY_RANK[highestSeverity]) {
        highestSeverity = ev.severity;
      }
      for (const t of ev.attackTechniques) techniques.add(t);
      for (const a of ev.containmentActions) actions.add(a);
      hashes.push(ev.evidenceDigestSha256);
    }

    const reportDigestSha256 = crypto
      .createHash('sha256')
      .update(
        JSON.stringify({
          targetIp,
          nowIso,
          eventCount: relevant.length,
          hashes,
        })
      )
      .digest('hex');

    const report: AdinForensicReport = {
      reportId: `ADIN-RPT-${reportDigestSha256.slice(0, 8).toUpperCase()}`,
      generatedAtIso: nowIso,
      generatedBy: params.generatedBy,
      targetSourceIp: targetIp,
      summary:
        relevant.length === 0
          ? 'No decoy interactions recorded for the selected scope. Deception traps remain armed.'
          : `Correlated ${relevant.length} decoy event(s) with peak severity ${highestSeverity}. Financial systems, Risk Guardian, and live hard-lock remained completely isolated.`,
      totalCorrelatedEvents: relevant.length,
      highestSeverity,
      observedTechniques: Array.from(techniques),
      containmentActionsTaken: Array.from(actions),
      adaptiveRecommendations: [
        'Retain learned threat-intelligence signatures across registered applications and infrastructure.',
        'Review recurring source addresses before manual release from firewall quarantine.',
        'Keep synthetic canary markers rotated and isolated from real credential stores.',
      ],
      evidenceChainHashes: hashes.slice(0, 20),
      reportDigestSha256,
    };

    this.reports.unshift(report);
    if (this.reports.length > 30) {
      this.reports.length = 30;
    }

    this.deps.forensicLogger.recordGovernanceEvent(
      params.generatedBy,
      'ADIN_FORENSIC_REPORT_GENERATED',
      `${report.reportId}: events=${report.totalCorrelatedEvents} peak=${report.highestSeverity}`
    );

    return report;
  }

  public getOverviewSnapshot(): AdinOverviewSnapshot {
    const attackersList = Array.from(this.attackers.values())
      .map((a) => ({
        ...a,
        blockedByFirewall: this.deps.ipReputation.isBlocked(a.sourceIp),
      }))
      .sort((a, b) => b.riskScore - a.riskScore || b.hitCount - a.hitCount);

    const decoysList = Array.from(this.decoys.values());
    const blockedAttackersCount = attackersList.filter((a) => a.blockedByFirewall).length;

    return {
      subsystemName: 'ATLAS Deception Intelligence Network (ADIN)',
      status: 'ACTIVE_AUTONOMOUS_DEFENCE',
      governance: ADIN_GOVERNANCE_GUARANTEES,
      metrics: {
        activeDecoysCount: decoysList.filter((d) => d.enabled).length,
        protectedAssetsCount: this.protectedAssets.length,
        totalInteractionsDetected: this.interactions.length,
        trackedAttackersCount: attackersList.length,
        blockedAttackersCount,
        adaptiveSignaturesCount: this.signatures.size,
        forensicReportsCount: this.reports.length,
      },
      decoys: decoysList,
      protectedAssets: [...this.protectedAssets],
      attackerProfiles: attackersList.slice(0, 30),
      recentInteractions: this.interactions.slice(0, 30),
      adaptiveSignatures: Array.from(this.signatures.values())
        .sort((a, b) => b.hitCount - a.hitCount)
        .slice(0, 25),
      recentReports: this.reports.slice(0, 15),
      timestampIso: new Date().toISOString(),
    };
  }
}
