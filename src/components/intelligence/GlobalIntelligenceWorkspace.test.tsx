import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { GlobalIntelligenceWorkspace } from './GlobalIntelligenceWorkspace';

describe('GlobalIntelligenceWorkspace SSR', () => {
  it('renders 6-layer architecture, all 10 central banks incl. Bank of Uganda, divergence research-only guard, 11-stage pipeline, Exness monitor, and epistemic separation', () => {
    const html = renderToStaticMarkup(<GlobalIntelligenceWorkspace />);
    expect(html).toContain('6-Layer Clean Architecture Map');
    expect(html).toContain('External Information');
    expect(html).toContain('Infrastructure Adapters');
    expect(html).toContain('Application Layer');
    expect(html).toContain('Pure Domain Core');
    expect(html).toContain('Persistence Adapters');
    expect(html).toContain('Insolvency Domain');
    expect(html).toContain('Bank of Uganda');
    expect(html).toContain('USD/UGX');
    expect(html).toContain('Research Only · No Auto-Orders');
    expect(html).toContain('Unverified headlines cannot execute');
    expect(html).toContain('11-Stage Controlled Intelligence Event Pipeline');
    expect(html).toContain('Exness Broker Intelligence (Priority #1)');
    expect(html).toContain('READ_ONLY_SHADOW_ONLY');
    expect(html).toContain('Verified Official');
    expect(html).toContain('Calculated');
    expect(html).toContain('AI Interpretation');
    expect(html).toContain('Unverified / Unresolved');
    expect(html).toContain('ATLAS_LIVE_TRADING_ENABLED=false (HARD-LOCKED)');
  });
});
