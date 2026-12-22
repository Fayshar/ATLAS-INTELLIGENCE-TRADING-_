import { describe, expect, it } from 'vitest';
import {
  GENE_BOUNDS,
  createDefaultEvolutionConfig,
  crossoverGenes,
  mutateGenes,
  normalizeGenes,
  runDnaEvolutionGeneration,
} from './probabilisticDnaEvolution.ts';

describe('Probabilistic DNA Evolution Engine (Pure Domain)', () => {
  it('keeps mutated and crossed alleles strictly inside safe bounds and maintains R:R >= 1.1', () => {
    const rng = {
      vals: [0.1, 0.9, 0.3, 0.7, 0.5, 0.2, 0.8],
      idx: 0,
      next() {
        const v = this.vals[this.idx % this.vals.length];
        this.idx += 1;
        return v;
      },
      gaussian() {
        return (this.next() - 0.5) * 8; // extreme mutation kick
      },
    };

    const a = normalizeGenes({
      lookbackDays: 999,
      stopLossBps: 5,
      takeProfitBps: 10,
      maxLeverage: 50,
      kellyMultiplier: 5,
    });
    expect(a.lookbackDays).toBe(GENE_BOUNDS.lookbackDays.max);
    expect(a.stopLossBps).toBe(GENE_BOUNDS.stopLossBps.min);
    expect(a.takeProfitBps).toBeGreaterThanOrEqual(Math.round(a.stopLossBps * 1.1));
    expect(a.maxLeverage).toBe(GENE_BOUNDS.maxLeverage.max);
    expect(a.kellyMultiplier).toBe(GENE_BOUNDS.kellyMultiplier.max);

    const b = mutateGenes(a, 0.85, rng);
    const c = crossoverGenes(a, b, rng);
    expect(c.lookbackDays).toBeGreaterThanOrEqual(GENE_BOUNDS.lookbackDays.min);
    expect(c.lookbackDays).toBeLessThanOrEqual(GENE_BOUNDS.lookbackDays.max);
    expect(c.maxLeverage).toBeGreaterThanOrEqual(GENE_BOUNDS.maxLeverage.min);
    expect(c.kellyMultiplier).toBeLessThanOrEqual(GENE_BOUNDS.kellyMultiplier.max);
  });

  it('produces reproducible generations, tracks lineage, increases cumulative K, and enforces shadow-only locks', () => {
    const cfg = createDefaultEvolutionConfig({
      asset: 'BTC/USD',
      strategyType: 'MOMENTUM',
      populationSize: 6,
      mutationRate: 0.4,
      seed: 4242,
    });

    const gen0 = runDnaEvolutionGeneration({
      prevState: null,
      configOverrides: cfg,
      nowIso: '2026-12-22T00:00:00.000Z',
    });
    const gen0Repeat = runDnaEvolutionGeneration({
      prevState: null,
      configOverrides: cfg,
      nowIso: '2026-12-22T00:00:00.000Z',
    });

    expect(gen0.generations).toHaveLength(1);
    expect(gen0.cumulativeTrialsK).toBe(6);
    expect(gen0.shadowOnlyLocked).toBe(true);
    expect(gen0.liveTradingLocked).toBe(true);
    expect(gen0.champion?.fingerprintSha256).toBe(gen0Repeat.champion?.fingerprintSha256);
    expect(gen0.champion?.governanceLock.scope).toBe('SHADOW_RESEARCH_ONLY');
    expect(gen0.champion?.governanceLock.livePromotionBlocked).toBe(true);

    // Advance generation 1 and verify K grows + SR*0 hurdle >= gen0 + lineage exists
    const gen1 = runDnaEvolutionGeneration({
      prevState: gen0,
      nowIso: '2026-12-22T00:01:00.000Z',
    });

    expect(gen1.generations).toHaveLength(2);
    expect(gen1.cumulativeTrialsK).toBe(12);
    const g1Genomes = gen1.generations[1].genomes;
    expect(g1Genomes.every((g) => g.parentIds.length >= 1)).toBe(true);
    expect(g1Genomes.every((g) => g.gates.length === 6)).toBe(true);
    expect(gen1.generations[1].srStar0Benchmark).toBeGreaterThanOrEqual(
      gen0.generations[0].srStar0Benchmark
    );
  });

  it('flags G6_CAUSAL_ALIGNMENT as FAIL when live causal scorecard is degraded or costRatio >= 0.35', () => {
    const state = runDnaEvolutionGeneration({
      prevState: null,
      configOverrides: { populationSize: 4, seed: 77 },
      causalContext: {
        status: 'DEGRADED',
        bestEce: 0.12,
        maxPsi: 0.31,
        costRatio: 0.42,
        closedFillsCount: 45,
        requiredOosSample: 30,
      },
    });

    for (const g of state.generations[0].genomes) {
      const causalGate = g.gates.find((x) => x.gateId === 'G6_CAUSAL_ALIGNMENT');
      expect(causalGate?.status).toBe('FAIL');
      expect(g.allHardGatesPassed).toBe(false);
      expect(g.verdict).toBe('REJECTED_GATE');
    }
  });
});
