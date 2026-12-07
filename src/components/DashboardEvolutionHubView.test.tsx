import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../contexts/AuthContext.tsx';
import { DashboardEvolutionHubView } from './DashboardEvolutionHubView.tsx';
import { CognitiveIntelligencePanel } from './CognitiveIntelligencePanel.tsx';
import { AlgorithmsCrosswalkPanel } from './AlgorithmsCrosswalkPanel.tsx';
import { PnLForensicsEngine } from '../../ATLAS/divisions/analytical_intelligence/PnLForensicsEngine.tsx';
import { INITIAL_ASSETS } from '../data/mockMarketData.ts';

describe('CIDE-04 Dashboard Evolution UI Components', () => {
  it('renders DashboardEvolutionHubView with all 100 dashboard entries and zero mock scoreboards', () => {
    const html = renderToStaticMarkup(
      <AuthProvider>
        <DashboardEvolutionHubView
          onSelectDashboard={vi.fn()}
          assets={INITIAL_ASSETS}
          selectedAsset={INITIAL_ASSETS[0]}
        />
      </AuthProvider>
    );

    expect(html).toContain('Unified 100-Dashboard Telemetry Registry');
    expect(html).toContain('DASH-001');
    expect(html).toContain('DASH-100');
    expect(html).toContain('PF01');
    expect(html).toContain('PF16');
    expect(html).not.toContain('INNOVATION SCORE');
  });

  it('renders CognitiveIntelligencePanel cleanly in initial UNCALIBRATED state without throwing', () => {
    const html = renderToStaticMarkup(
      <AuthProvider>
        <CognitiveIntelligencePanel assets={INITIAL_ASSETS} selectedAsset={INITIAL_ASSETS[0]} />
      </AuthProvider>
    );

    expect(html).toContain('Bayesian Concept Posteriors');
    expect(html).toContain('UNCALIBRATED');
    expect(html).toContain('Run Learning Cycle');
  });

  it('renders AlgorithmsCrosswalkPanel with 18 directories and unified kernel header', () => {
    const html = renderToStaticMarkup(<AlgorithmsCrosswalkPanel />);

    expect(html).toContain('18-Directory Algorithms Crosswalk');
    expect(html).toContain('algorithms/validation');
    expect(html).toContain('CIDE-03-UNIFIED-V1');
  });

  it('renders PnLForensicsEngine with focusedCode expanded and PF01-PF16 quick selector strip', () => {
    const html = renderToStaticMarkup(
      <AuthProvider>
        <PnLForensicsEngine assets={INITIAL_ASSETS} focusedCode="PF07" />
      </AuthProvider>
    );

    expect(html).toContain('Modular PF01 to PF16 Quick Selector');
    expect(html).toContain('Stop Geometry');
  });
});
