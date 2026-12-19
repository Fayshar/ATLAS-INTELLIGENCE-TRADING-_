import type { DeskTab } from '../types/atlas';

export const TAB_TO_SLUG: Record<DeskTab, string> = {
  COMMAND_CENTRE: 'command-centre',
  MARKET_HEATMAP: 'market-heatmap',
  MARKET_OBSERVATORY: 'observatory',
  INSTRUMENT_MASTER: 'instrument-master',
  ARATE_ENGINE: 'arate-engine',
  QUANTITATIVE_RESEARCH: 'quant-research',
  STRATEGY_LAB: 'strategy-lab',
  AI_INTELLIGENCE: 'ai-intelligence',
  RISK_CAPITAL: 'risk-desk',
  EXECUTION_DESK: 'execution-desk',
  BROKER_DASHBOARD: 'brokers-edge',
  CLOUD_AUTONOMY: 'cloud-autonomy',
  PNL_FORENSICS: 'pnl-forensics',
  SMS_MONITOR: 'sms-monitor',
  URA_LEDGER: 'ura-ledger',
  ALERT_CONSOLE: 'alert-console',
  TOPOLOGY: 'topology',
  SAGA_SEQUENCE: 'saga-sequence',
  AUDIT_GOVERNANCE: 'audit-governance',
  SHARED_COLLAB: 'shared-collaboration',
  CODEBASE_DDD: 'architecture-blueprint',
  VERIFICATION_CENTER: 'verify-identity',
  SYSTEM_ADMIN: 'control-plane',
};

const SLUG_TO_TAB: Record<string, DeskTab> = Object.fromEntries(
  Object.entries(TAB_TO_SLUG).map(([tab, slug]) => [slug, tab as DeskTab])
);

const TAB_TITLES: Record<DeskTab, string> = {
  COMMAND_CENTRE: 'Command Centre',
  MARKET_HEATMAP: 'Market Heatmap',
  MARKET_OBSERVATORY: 'Market Observatory',
  INSTRUMENT_MASTER: 'Instrument Master',
  ARATE_ENGINE: 'ARATE Engine',
  QUANTITATIVE_RESEARCH: 'Quantitative Research',
  STRATEGY_LAB: 'Strategy Lab',
  AI_INTELLIGENCE: 'AI Intelligence',
  RISK_CAPITAL: 'Risk Desk & Treasury',
  EXECUTION_DESK: 'Execution Desk',
  BROKER_DASHBOARD: 'Brokers & Edge',
  CLOUD_AUTONOMY: 'Cloud Autonomy',
  PNL_FORENSICS: 'PnL Forensics',
  SMS_MONITOR: 'SMS Monitor',
  URA_LEDGER: 'URA Ledger',
  ALERT_CONSOLE: 'Alert Console',
  TOPOLOGY: 'Architecture Topology',
  SAGA_SEQUENCE: 'Saga Sequence',
  AUDIT_GOVERNANCE: 'Audit & Compliance',
  SHARED_COLLAB: 'Shared Collaboration',
  CODEBASE_DDD: '10-Division Blueprint',
  VERIFICATION_CENTER: 'Verify & ID',
  SYSTEM_ADMIN: 'Control Plane',
};

export interface WorkspaceChord {
  key: string;
  tab: DeskTab;
  label: string;
}

export const WORKSPACE_CHORDS: WorkspaceChord[] = [
  { key: 'c', tab: 'COMMAND_CENTRE', label: 'Command Centre' },
  { key: 'm', tab: 'MARKET_OBSERVATORY', label: 'Market Observatory' },
  { key: 'h', tab: 'MARKET_HEATMAP', label: 'Market Heatmap' },
  { key: 'd', tab: 'INSTRUMENT_MASTER', label: 'Instrument Master' },
  { key: 'a', tab: 'ARATE_ENGINE', label: 'ARATE Engine' },
  { key: 'q', tab: 'QUANTITATIVE_RESEARCH', label: 'Quantitative Research' },
  { key: 's', tab: 'STRATEGY_LAB', label: 'Strategy Lab' },
  { key: 'i', tab: 'AI_INTELLIGENCE', label: 'AI Intelligence' },
  { key: 'r', tab: 'RISK_CAPITAL', label: 'Risk Desk & Treasury' },
  { key: 'e', tab: 'EXECUTION_DESK', label: 'Execution Desk' },
  { key: 'b', tab: 'BROKER_DASHBOARD', label: 'Brokers & Edge' },
  { key: 'f', tab: 'PNL_FORENSICS', label: 'PnL Forensics' },
  { key: 'o', tab: 'ALERT_CONSOLE', label: 'Alert Console' },
  { key: 'v', tab: 'AUDIT_GOVERNANCE', label: 'Audit & Compliance' },
  { key: 'p', tab: 'SYSTEM_ADMIN', label: 'Control Plane' },
];

export function tabToHash(tab: DeskTab): string {
  return `#${TAB_TO_SLUG[tab] ?? 'command-centre'}`;
}

export function parseTabFromHash(hash: string | null | undefined): DeskTab | null {
  if (!hash) return null;
  const cleaned = hash.trim().replace(/^#\/?/, '').split('?')[0].toLowerCase();
  if (!cleaned) return null;
  if (SLUG_TO_TAB[cleaned]) {
    return SLUG_TO_TAB[cleaned];
  }
  const upperCandidate = cleaned.replace(/-/g, '_').toUpperCase();
  if (upperCandidate in TAB_TO_SLUG) {
    return upperCandidate as DeskTab;
  }
  return null;
}

export function resolveChordTab(key: string): DeskTab | null {
  const normalized = key.trim().toLowerCase();
  return WORKSPACE_CHORDS.find((chord) => chord.key === normalized)?.tab ?? null;
}

export function formatWorkspaceDocumentTitle(tab: DeskTab, symbol?: string): string {
  const screenTitle = TAB_TITLES[tab] ?? 'Command Centre';
  return symbol ? `${screenTitle} · ${symbol} — ATLAS` : `${screenTitle} — ATLAS Command Centre`;
}
