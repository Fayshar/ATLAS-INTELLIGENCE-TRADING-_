import express from 'express';
import { MarketTimeframe } from '../../domain/marketInfrastructure.ts';
import { compareCandidateVsChampion, normalizeEnsembleWeights } from '../../domain/quantAnalytics.ts';
import { runVerifiedGeminiSynthesis } from '../../lib/aiProviderService.ts';
import type { AtlasRuntime, AuthedRequest } from '../state/atlasRuntime.ts';
import { buildQuantOverview } from '../services/quantIntelService.ts';
import {
  proposeCandidateModelPromotion,
  stageIsolatedCandidateModel,
} from '../services/cognitiveCalibrationService.ts';
import {
  ALGORITHMS_DOMAIN_CROSSWALK,
  summarizeAlgorithmsCrosswalk,
} from '../../domain/algorithmsCrosswalk.ts';
import { summarizeFormulaRegistry } from '../../domain/formulaRegistry.ts';
import { asyncRoute } from '../middleware/asyncHandler.ts';

export function registerQuantRoutes(app: express.Express, runtime: AtlasRuntime) {
  app.get('/api/quant/overview', (req, res) => {
    const symbol = typeof req.query.symbol === 'string' ? req.query.symbol : 'BTC/USD';
    const rawTf = typeof req.query.timeframe === 'string' ? req.query.timeframe : '15M';
    const timeframe: MarketTimeframe =
      rawTf === '1M' || rawTf === '5M' || rawTf === '15M' || rawTf === '1H' || rawTf === '1D'
        ? rawTf
        : '15M';

    const overview = buildQuantOverview(runtime, symbol, timeframe);
    return res.json({
      success: true,
      ...overview,
    });
  });

  app.post(
    '/api/quant/weights',
    runtime.requirePermission('QUANT_CALIBRATE') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const body = req.body ?? {};
      const normalized = normalizeEnsembleWeights({
        statArb: body.statArb,
        microstructureMm: body.microstructureMm,
        macroTrend: body.macroTrend,
        volSurfaceArb: body.volSurfaceArb,
      });
      runtime.quantIntelState.weights = normalized;

      runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: 'QUANT_WEIGHTS_UPDATED',
        details: `Weights: statArb=${normalized.statArb}, mm=${normalized.microstructureMm}, macro=${normalized.macroTrend}, vol=${normalized.volSurfaceArb}`,
        plane: 'P3_INTELLIGENCE',
      });

      const symbol = typeof body.symbol === 'string' ? body.symbol : 'BTC/USD';
      const overview = buildQuantOverview(runtime, symbol, '15M');
      return res.json({
        success: true,
        weights: runtime.quantIntelState.weights,
        overview,
      });
    }
  );

  app.post(
    '/api/quant/models/:modelId/action',
    runtime.requirePermission('QUANT_CALIBRATE') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const { modelId } = req.params;
      const { action } = req.body ?? {};
      const model = runtime.quantIntelState.models.find((m) => m.modelId === modelId);
      if (!model) {
        return res.status(404).json({ success: false, error: `Unknown modelId: ${modelId}` });
      }

      const nowIso = new Date().toISOString();
      let driftIncident = false;

      if (action === 'PROMOTE_CHAMPION') {
        model.stage = 'CHAMPION';
        model.lastTrainedIso = nowIso;
      } else if (action === 'DEMOTE_SHADOW') {
        model.stage = 'SHADOW';
      } else if (action === 'RECALIBRATE') {
        runtime.quantIntelState.manualDriftSimulationActive = false;
        model.maxPsiDrift = Number(Math.max(0.03, model.maxPsiDrift * 0.55).toFixed(3));
        model.sharpeOos = Number((model.sharpeOos + 0.04).toFixed(2));
        model.lastTrainedIso = nowIso;
        runtime.quantIntelState.featureDrift = runtime.quantIntelState.featureDrift.map((f) => ({
          ...f,
          psi: Number(Math.max(0.03, f.psi * 0.6).toFixed(3)),
          ksStat: Number(Math.max(0.02, f.ksStat * 0.65).toFixed(3)),
          status: 'NOMINAL',
          updatedAt: nowIso,
        }));
      } else if (action === 'SIMULATE_DRIFT_SPIKE') {
        runtime.quantIntelState.manualDriftSimulationActive = true;
        model.maxPsiDrift = 0.274;
        driftIncident = true;
        runtime.quantIntelState.featureDrift = runtime.quantIntelState.featureDrift.map(
          (f, idx) =>
            idx === 2
              ? {
                  ...f,
                  psi: 0.274,
                  ksStat: 0.215,
                  meanShiftSigma: 1.92,
                  status: 'DRIFT_ALERT',
                  updatedAt: nowIso,
                }
              : f
        );
      } else {
        return res
          .status(400)
          .json({ success: false, error: 'Unsupported model registry action.' });
      }

      const auditRecord = runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: `QUANT_MODEL_${String(action)}`,
        details: `Model ${model.modelId} (${model.name}) stage=${model.stage}, PSI=${model.maxPsiDrift}`,
        plane: 'P3_INTELLIGENCE',
      });

      return res.json({
        success: true,
        model,
        models: runtime.quantIntelState.models,
        featureDrift: runtime.quantIntelState.featureDrift,
        driftIncident,
        auditRecord,
        timestamp: nowIso,
      });
    }
  );

  app.post(
    '/api/quant/consensus',
    runtime.requirePermission('AI_SYNTHESIS') as express.RequestHandler,
    asyncRoute(async (req, res) => {
      const body = req.body ?? {};
      const symbol =
        typeof body.symbol === 'string' && body.symbol.trim() ? body.symbol.trim() : 'BTC/USD';
      const overview = buildQuantOverview(runtime, symbol, '15M');
      const sig = overview.selectedSignal;
      const micro = overview.microstructure;

      const verdict = runtime.systemState.killSwitchActive
        ? 'VETOED'
        : Math.abs(sig.expectedEdgeBps) >= 3 && !runtime.systemState.killSwitchActive
        ? sig.directionalBias
        : 'HOLD';

      const avgConfidence = Math.round(
        (sig.regimeConfidencePct +
          (micro.detectedPatterns[0]?.confidencePct ?? 72) +
          (runtime.systemState.killSwitchActive ? 98 : 88) +
          79) /
          4
      );

      const executiveMemo = `[4-AGENT CONSENSUS: ${symbol} -> ${verdict}]
• Market Intelligence: Regime ${sig.regime} (${sig.regimeConfidencePct}% conf), Realized Vol ${sig.realizedVolPct}%.
• Quantitative Engine: Z-Score ${sig.zScore}σ, OU Half-Life ${sig.ouHalfLifeBars} bars, RSI(14) ${sig.rsi14}, Expected Edge ${sig.expectedEdgeBps >= 0 ? '+' : ''}${sig.expectedEdgeBps} bps.
• Pattern Recognition: L2 OFI ${micro.orderFlowImbalancePct >= 0 ? '+' : ''}${micro.orderFlowImbalancePct}%, VPIN ${micro.vpinToxicity} (${micro.toxicityRegime}).
• Risk Guardian: VaR $${runtime.systemState.var99.toLocaleString()} / $${runtime.systemState.varLimit.toLocaleString()}, Kill Switch ${runtime.systemState.killSwitchActive ? 'TRIPPED (VETO)' : 'ARMED (CLEAR)'}.`;

      const sourceSnapshotId = `SNAP-${symbol.replace(/[^A-Z0-9]/gi, '')}-${overview.timeframe}-${sig.price}-${sig.regime}-${overview.serverTime}`;
      const result = await runVerifiedGeminiSynthesis({
        systemInstruction:
          'You are the Chief Investment Officer AI coordinating Market Intelligence, Quantitative Engine, Pattern Recognition, and Risk Guardian for ATLAS Command Centre. Be concise, quantitative, and cite the provided numbers.',
        userPrompt: `Synthesize a crisp 4-bullet institutional consensus thesis (max 120 words) for ${symbol} using: Price=${sig.price}, Regime=${sig.regime}, ZScore=${sig.zScore}, RSI14=${sig.rsi14}, OUHalfLife=${sig.ouHalfLifeBars}, L2_OFI=${micro.orderFlowImbalancePct}%, VPIN=${micro.vpinToxicity}, ExpectedEdge=${sig.expectedEdgeBps}bps, KillSwitch=${runtime.systemState.killSwitchActive}. Verdict=${verdict}.`,
        sourceSnapshotId,
        fallbackText: executiveMemo,
        fallbackModelName: 'quant-consensus-engine',
      });

      const principal = (req as AuthedRequest).principal!;
      const auditRecord = runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: 'AI_CONSENSUS_SYNTHESIS',
        details: `${symbol} Verdict ${verdict}: ${result.executionStatus} (${result.provider}/${result.modelUsed}, ${result.latencyMs}ms)`,
        plane: 'P3_INTELLIGENCE',
      });

      return res.json({
        success: true,
        consensus: {
          id: `CON-${Date.now().toString().slice(-6)}`,
          symbol,
          verdict,
          confidencePct: avgConfidence,
          expectedEdgeBps: sig.expectedEdgeBps,
          regime: sig.regime,
          vpinToxicity: micro.vpinToxicity,
          provider: result.provider,
          model: result.model,
          modelUsed: result.modelUsed,
          executionStatus: result.executionStatus,
          isFallback: result.isFallback,
          fallbackReason: result.fallbackReason,
          latencyMs: result.latencyMs,
          tokenUsage: result.tokenUsage,
          sourceSnapshotId: result.sourceSnapshotId,
          memo: result.text,
          timestamp: result.timestamp,
        },
        auditRecord,
      });
    })
  );

  // CIDE-02: Candidate vs Champion Isolated Sandbox Registry
  app.get('/api/quant/models/candidates', (_req, res) => {
    const candidates = runtime.cognitiveState.candidateModels.map((candidate) => {
      const champion =
        runtime.quantIntelState.models.find((m) => m.modelId === candidate.targetChampionModelId) ??
        runtime.quantIntelState.models[0];
      return {
        candidate,
        comparison: champion ? compareCandidateVsChampion({ candidate, champion }) : null,
      };
    });
    return res.json({
      success: true,
      isolationEnforced: true,
      canAccessExecution: false,
      canMutateRiskPolicy: false,
      champions: runtime.quantIntelState.models,
      candidates,
      serverTime: new Date().toISOString(),
    });
  });

  app.post(
    '/api/quant/models/candidates',
    runtime.requirePermission('QUANT_CALIBRATE') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const body = req.body ?? {};
      const name = typeof body.name === 'string' && body.name.trim() ? body.name.trim() : '';
      if (!name) {
        return res.status(400).json({ success: false, error: 'Candidate model name is required.' });
      }
      const staged = stageIsolatedCandidateModel(
        runtime,
        {
          name,
          architecture: typeof body.architecture === 'string' ? body.architecture : 'Empirical Candidate',
          version: typeof body.version === 'string' ? body.version : 'v0.1-sandbox',
          targetChampionModelId:
            typeof body.targetChampionModelId === 'string' ? body.targetChampionModelId : undefined,
          targetHorizon: typeof body.targetHorizon === 'string' ? body.targetHorizon : undefined,
          observedSampleSize:
            typeof body.observedSampleSize === 'number' ? body.observedSampleSize : undefined,
          candidateSharpeOos:
            typeof body.candidateSharpeOos === 'number' ? body.candidateSharpeOos : undefined,
          candidateEce: typeof body.candidateEce === 'number' ? body.candidateEce : undefined,
          candidateBrier: typeof body.candidateBrier === 'number' ? body.candidateBrier : undefined,
          maxPsiDrift: typeof body.maxPsiDrift === 'number' ? body.maxPsiDrift : undefined,
        },
        principal.email
      );
      return res.status(201).json({
        success: true,
        ...staged,
        serverTime: new Date().toISOString(),
      });
    }
  );

  app.post(
    '/api/quant/models/candidates/:candidateId/propose-promotion',
    runtime.requirePermission('QUANT_CALIBRATE') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const result = proposeCandidateModelPromotion(runtime, req.params.candidateId, principal.email);
      if (!result.ok) {
        return res.status(result.statusCode).json({
          success: false,
          error: result.error,
          blockers: result.blockers ?? [],
        });
      }
      return res.json({
        success: true,
        requiresHumanApproval: true,
        autoDeployed: false,
        ...result,
        serverTime: new Date().toISOString(),
      });
    }
  );

  // CIDE-03: Algorithms Crosswalk & Formula Registry Verification Endpoint
  app.get('/api/research/algorithms-crosswalk', (_req, res) => {
    return res.json({
      success: true,
      kernelVersion: 'CIDE-03-UNIFIED-V1',
      enginesUnified: ['strategyBacktester', 'forensicBacktester', 'qrlResearchEngine'],
      crosswalkSummary: summarizeAlgorithmsCrosswalk(),
      formulaSummary: summarizeFormulaRegistry(),
      crosswalk: ALGORITHMS_DOMAIN_CROSSWALK,
      serverTime: new Date().toISOString(),
    });
  });
}
