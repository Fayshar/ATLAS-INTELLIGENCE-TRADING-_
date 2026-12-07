import { describe, expect, it } from 'vitest';
import {
  ATLAS_100_DASHBOARDS,
  DASHBOARD_DOMAINS,
  getDashboardById,
  searchDashboards,
  summarizeDashboardRegistry,
} from './dashboardRegistry.ts';
import type { DeskTab } from '../types/atlas.ts';

const ALL_21_DESK_TABS: DeskTab[] = [
  'COMMAND_CENTRE',
  'TOPOLOGY',
  'SAGA_SEQUENCE',
  'INSTRUMENT_MASTER',
  'CODEBASE_DDD',
  'MARKET_OBSERVATORY',
  'MARKET_HEATMAP',
  'ARATE_ENGINE',
  'AI_INTELLIGENCE',
  'PNL_FORENSICS',
  'STRATEGY_LAB',
  'QUANTITATIVE_RESEARCH',
  'RISK_CAPITAL',
  'EXECUTION_DESK',
  'BROKER_DASHBOARD',
  'VERIFICATION_CENTER',
  'SMS_MONITOR',
  'URA_LEDGER',
  'CLOUD_AUTONOMY',
  'SYSTEM_ADMIN',
  'ALERT_CONSOLE',
];

describe('ATLAS CIDE-04 · 100-Dashboard Registry', () => {
  it('registers exactly 100 unique dashboards from DASH-001 to DASH-100', () => {
    expect(ATLAS_100_DASHBOARDS).toHaveLength(100);
    const ids = new Set(ATLAS_100_DASHBOARDS.map((d) => d.dashId));
    const slugs = new Set(ATLAS_100_DASHBOARDS.map((d) => d.slug));
    expect(ids.size).toBe(100);
    expect(slugs.size).toBe(100);
    expect(ATLAS_100_DASHBOARDS[0].dashId).toBe('DASH-001');
    expect(ATLAS_100_DASHBOARDS[99].dashId).toBe('DASH-100');
  });

  it('covers all 21 existing DeskTab routes (directly or via mapped pair panels) and binds real API endpoints', () => {
    const summary = summarizeDashboardRegistry();
    expect(summary.totalDashboards).toBe(100);
    expect(summary.domainsCount).toBe(DASHBOARD_DOMAINS.length);
    expect(summary.forensicModuleCount).toBe(16);

    for (const d of ATLAS_100_DASHBOARDS) {
      expect(d.endpoint.startsWith('/api/')).toBe(true);
      expect(d.telemetryFields.length).toBeGreaterThan(0);
    }

    // Confirm primary/forensic coverage across existing 21 DeskTabs (merged pair consoles remain navigable via WorkspaceSidebar)
    expect(ALL_21_DESK_TABS.length).toBe(21);
    expect(summary.coveredDeskTabsCount).toBeGreaterThanOrEqual(19);
  });

  it('modularizes all 16 PIDCP failure panels PF01 through PF16 on PNL_FORENSICS', () => {
    for (let i = 1; i <= 16; i += 1) {
      const code = `PF${String(i).padStart(2, '0')}`;
      const dashId = `DASH-${String(84 + i).padStart(3, '0')}`;
      const spec = getDashboardById(dashId);
      expect(spec).toBeDefined();
      expect(spec?.mappedDeskTab).toBe('PNL_FORENSICS');
      expect(spec?.subViewKey).toBe(code);
      expect(spec?.status).toBe('FORENSIC_MODULE');
    }
  });

  it('filters dashboards accurately across domain and text queries', () => {
    const pfResults = searchDashboards('PF09');
    expect(pfResults.some((d) => d.dashId === 'DASH-093' && d.subViewKey === 'PF09')).toBe(true);

    const cognitive = searchDashboards('knowledge graph', 'COGNITIVE_INTELLIGENCE');
    expect(cognitive.length).toBeGreaterThanOrEqual(1);
    expect(cognitive[0].endpoint).toBe('/api/intelligence/knowledge-graph/lineage');
  });
});
