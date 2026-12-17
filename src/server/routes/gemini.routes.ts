import express from 'express';
import {
  extractStructuredFundamentalEvidence,
  getAiVerificationTelemetry,
  probeGeminiProvider,
  runGeminiCopilotAnalysis,
  runVerifiedGeminiSynthesis,
  type CopilotAnalysisMode,
} from '../../lib/aiProviderService.ts';
import type { GeminiCapability } from '../../domain/intelligenceGatewayPort.ts';
import {
  runArmBenchmarkEvaluation,
  runCollaborativeCapabilityWorkflow,
  sharedGeminiGateway,
} from '../../lib/geminiResearchGateway.ts';
import type { AtlasRuntime, AuthedRequest } from '../state/atlasRuntime.ts';
import { buildQuantOverview } from '../services/quantIntelService.ts';
import { asyncRoute } from '../middleware/asyncHandler.ts';

const ALLOWED_CAPABILITIES: GeminiCapability[] = [
  'MACRO_PROVENANCE_SYNTHESIS',
  'MULTIMODAL_STRUCTURE_AUDIT',
  'HYPOTHESIS_FORMULATION',
  'ADVERSARIAL_CRITIQUE',
  'CIEE_DOSSIER_NARRATIVE',
  'SMS_DRIFT_TRIAGE',
];

export function registerGeminiRoutes(app: express.Express, runtime: AtlasRuntime) {
  app.get(
    '/api/gemini/status',
    runtime.requirePermission('PORTFOLIO_READ') as express.RequestHandler,
    (_req, res) => {
      return res.json({
        success: true,
        ...getAiVerificationTelemetry(),
      });
    }
  );

  app.post(
    '/api/gemini/verify',
    runtime.requirePermission('AI_SYNTHESIS') as express.RequestHandler,
    asyncRoute<AuthedRequest>(async (req, res) => {
      const principal = req.principal!;
      const leadAsset = runtime.marketInfraState.assets[0];
      const sourceSnapshotId = `PROBE-${leadAsset.symbol.replace(/[^A-Z0-9]/gi, '')}-${leadAsset.price}-${Date.now()}`;
      const result = await probeGeminiProvider(sourceSnapshotId);
      const auditRecord = runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: 'AI_PROVIDER_VERIFIED',
        details: `${result.executionStatus} (${result.provider}/${result.modelUsed}, ${result.latencyMs}ms${result.fallbackReason ? `, reason=${result.fallbackReason}` : ''})`,
        plane: 'P3_INTELLIGENCE',
      });
      return res.json({
        success: true,
        verification: result,
        telemetry: getAiVerificationTelemetry(),
        auditRecord,
      });
    })
  );

  app.post(
    '/api/gemini/agent-reasoning',
    runtime.requirePermission('AI_SYNTHESIS') as express.RequestHandler,
    asyncRoute<AuthedRequest>(async (req, res) => {
      const principal = req.principal!;
      const { agentRole, assetSymbol, marketContext, question } = req.body ?? {};
      const targetSymbol =
        typeof assetSymbol === 'string' && assetSymbol.trim() ? assetSymbol.trim() : 'BTC/USD';
      const liveOverview = buildQuantOverview(runtime, targetSymbol, '15M');
      const sig = liveOverview.selectedSignal;
      const micro = liveOverview.microstructure;
      const fundamentalOverview = runtime.getFundamentalOverviewPayload({ symbol: targetSymbol });
      const fundDigest = `FundamentalCompleteness=${fundamentalOverview.fundamentalSection.completenessStatus} | Origins=${fundamentalOverview.fundamentalSection.independentOriginCount} | EventRiskPhase=${fundamentalOverview.eventEvaluation.phase} | ActiveObs=${fundamentalOverview.observations.length}`;
      const liveQuantTelemetry = `Price=${sig.price} | Regime=${sig.regime} (${sig.regimeConfidencePct}%) | Z-Score=${sig.zScore} | RSI14=${sig.rsi14} | OU-HalfLife=${sig.ouHalfLifeBars}b | Hurst=${sig.hurstExponent} | RV=${sig.realizedVolPct}% | L2-OFI=${micro.orderFlowImbalancePct}% | VPIN=${micro.vpinToxicity} (${micro.toxicityRegime}) | CompositeEdge=${sig.expectedEdgeBps}bps (${sig.directionalBias}) | ${fundDigest}`;

      const rolePrompts: Record<string, string> = {
        MARKET_INTEL: `You are the Market Intelligence Agent for ATLAS Institutional Trading System. Analyze global macroeconomic catalysts, liquidity cross-currents, interest rate differentials, active fundamental vintages (${fundDigest}), and multi-asset sentiment for ${targetSymbol}. Live Telemetry: ${liveQuantTelemetry}. Context: ${marketContext || 'Live server stream'}. Provide a concise institutional memo with Key Drivers, Cross-Asset Correlation Read, Event-Risk Posture, and Sentiment Score (-1.0 to +1.0).`,
        QUANT_ENGINE: `You are the Quantitative Engine Agent for ATLAS. Analyze statistical arbitrage, volatility surface dynamics (IV skew, VRP), Ornstein-Uhlenbeck mean-reversion half-life (${sig.ouHalfLifeBars} bars), Z-Score (${sig.zScore}), RSI (${sig.rsi14}), and Hurst (${sig.hurstExponent}) for ${targetSymbol}. Live Telemetry: ${liveQuantTelemetry}. Formulate concrete alpha parameters and expected edge (${sig.expectedEdgeBps} bps).`,
        PATTERN_RECOG: `You are the Pattern Recognition Agent for ATLAS. Analyze L2 orderbook depth imbalance (OFI ${micro.orderFlowImbalancePct}%), VPIN toxicity (${micro.vpinToxicity}), institutional absorption zones (bid wall ${micro.bidWallSize} @ ${micro.bidWallPrice}, ask wall ${micro.askWallSize} @ ${micro.askWallPrice}), and spread (${micro.spreadBps} bps) for ${targetSymbol}. Provide detected microstructure pattern and confidence (0-100%).`,
        RISK_GUARDIAN: `You are the Pre-Trade Risk Guardian Agent for ATLAS. Audit proposed execution for ${targetSymbol} against institutional mandates: VaR 99% ($${runtime.systemState.var99} / $${runtime.systemState.varLimit}), Gross Leverage (${runtime.systemState.leverage}x / ${runtime.systemState.maxAllowedLeverage}x), Kill Switch=${runtime.systemState.killSwitchActive}, EventRiskPhase=${fundamentalOverview.eventEvaluation.phase}, Realized Vol=${sig.realizedVolPct}%, VPIN=${micro.vpinToxicity}. Provide a clear verdict: [APPROVED] or [VETOED] with quantitative limits reasoning.`,
      };

      const rawRole = typeof agentRole === 'string' && agentRole.trim() ? agentRole.trim() : 'MARKET_INTEL';
      const rawQuestion =
        typeof question === 'string' && question.trim()
          ? question.trim()
          : `Run full intelligence synthesis on ${targetSymbol} using live telemetry.`;
      const rawCtx = typeof marketContext === 'string' ? marketContext : '';

      const usfAgentCheck = runtime.usf.agentFirewall.evaluateAgentInvocation({
        agentId: rawRole,
        actorIdentity: `${principal.role}:${principal.email}`,
        operation: 'GEMINI_AGENT_REASONING',
        targetDomain: 'ADVISORY',
        requestedTool: 'HYPOTHESIS_SYNTHESIS_TEXT',
        prompts: [rawQuestion, rawCtx, rawRole],
      });
      if (!usfAgentCheck.allowed) {
        return res.status(403).json({
          success: false,
          error: usfAgentCheck.reasonCode,
          reason: `USF AI Agent Firewall blocked reasoning request (${usfAgentCheck.reasonCode}).`,
          matchedRules: usfAgentCheck.matchedRules,
        });
      }

      const [safeQuestion, safeContext, safeRole] = usfAgentCheck.sanitizedPrompts;
      const sourceSnapshotId = `SNAP-${targetSymbol.replace(/[^A-Z0-9]/gi, '')}-${liveOverview.timeframe}-${sig.price}-${sig.regime}-${liveOverview.serverTime}`;
      const systemInstruction =
        rolePrompts[safeRole] ||
        `You are an institutional trading AI agent in the ATLAS Command Centre. Provide quantitative, disciplined analysis for: ${safeRole}. Telemetry: ${liveQuantTelemetry}.`;
      const userPrompt = safeQuestion || `Run full intelligence synthesis on ${targetSymbol} using live telemetry.`;

      const fallbackResponses: Record<string, string> = {
        MARKET_INTEL: `[INSTITUTIONAL MEMO - ${targetSymbol}]\n• Live Snapshot: Px ${sig.price} · Regime ${sig.regime} (${sig.regimeConfidencePct}% conf) · 24h RV ${sig.realizedVolPct}%.\n• Fundamental & Event-Risk: ${fundamentalOverview.fundamentalSection.completenessStatus} across ${fundamentalOverview.fundamentalSection.independentOriginCount} origin(s) · Event Phase ${fundamentalOverview.eventEvaluation.phase}.\n• Liquidity Matrix: L2 OFI at ${micro.orderFlowImbalancePct >= 0 ? '+' : ''}${micro.orderFlowImbalancePct}% across 8 book levels (${micro.spreadBps} bps spread).\n• Quantitative Bias: ${sig.directionalBias} with ensemble expected edge ${sig.expectedEdgeBps >= 0 ? '+' : ''}${sig.expectedEdgeBps} bps.`,
        QUANT_ENGINE: `[QUANTITATIVE ALPHA SIGNALS - ${targetSymbol}]\n• Ornstein-Uhlenbeck Half-Life: ${sig.ouHalfLifeBars} bars · Rolling Z-Score: ${sig.zScore}σ · Hurst: ${sig.hurstExponent}.\n• Momentum / Oscillator: RSI(14) = ${sig.rsi14} · Annualized Realized Vol = ${sig.realizedVolPct}%.\n• Volatility Surface: 30D Implied vs Realized VRP +${liveOverview.volSurface[2]?.vrpBps ?? 180} bps.\n• Composite Edge: ${sig.expectedEdgeBps >= 0 ? '+' : ''}${sig.expectedEdgeBps} bps (${sig.directionalBias}).`,
        PATTERN_RECOG: `[MICROSTRUCTURE & ORDERBOOK AUDIT - ${targetSymbol}]\n• L2 Depth Skew: OFI ${micro.orderFlowImbalancePct >= 0 ? '+' : ''}${micro.orderFlowImbalancePct}% (${micro.bidDepthTotal} bid vs ${micro.askDepthTotal} ask).\n• Order Flow Toxicity: VPIN ${micro.vpinToxicity} (${micro.toxicityRegime}) · Aggressive buy share ${micro.aggressiveBuySharePct}%.\n• Absorption Levels: Bid wall ${micro.bidWallSize} @ ${micro.bidWallPrice} · Ask wall ${micro.askWallSize} @ ${micro.askWallPrice}.`,
        RISK_GUARDIAN: `[PRE-TRADE RISK GUARDIAN AUDIT: ${runtime.systemState.killSwitchActive || fundamentalOverview.eventEvaluation.blockNewRiskIncreasingEntries ? 'VETOED' : 'APPROVED'}]\n• 99% Parametric VaR: $${runtime.systemState.var99.toLocaleString()} / $${runtime.systemState.varLimit.toLocaleString()} Limit.\n• Gross Leverage: ${runtime.systemState.leverage}x (Hard Cap: ${runtime.systemState.maxAllowedLeverage}x) · Asset RV: ${sig.realizedVolPct}%.\n• Event Risk (RG-04): ${fundamentalOverview.eventEvaluation.phase} · Block New Entries: ${fundamentalOverview.eventEvaluation.blockNewRiskIncreasingEntries}.\n• Toxicity Gate: VPIN ${micro.vpinToxicity} (${micro.toxicityRegime}) · Kill Switch: ${runtime.systemState.killSwitchActive ? 'TRIPPED' : 'ARMED'}.\n• Verdict: [${runtime.systemState.killSwitchActive || fundamentalOverview.eventEvaluation.blockNewRiskIncreasingEntries ? 'VETOED' : 'APPROVED'}]`,
      };

      const result = await runVerifiedGeminiSynthesis({
        systemInstruction: safeContext ? `${systemInstruction} SafeContext=${safeContext}` : systemInstruction,
        userPrompt,
        sourceSnapshotId,
        fallbackText:
          fallbackResponses[safeRole] ||
          `Quantitative consensus synthesis for ${targetSymbol}: ${liveQuantTelemetry}`,
        fallbackModelName: 'quant-deterministic-engine',
      });

      const auditRecord = runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: 'AI_AGENT_SYNTHESIS',
        details: `${agentRole || 'GENERAL'} ${targetSymbol}: ${result.executionStatus} (${result.provider}/${result.modelUsed}, ${result.latencyMs}ms)`,
        plane: 'P3_INTELLIGENCE',
      });

      return res.json({
        success: true,
        agent: agentRole,
        ...result,
        telemetrySnapshot: sig,
        fundamentalContext: {
          completenessStatus: fundamentalOverview.fundamentalSection.completenessStatus,
          independentOriginCount: fundamentalOverview.fundamentalSection.independentOriginCount,
          eventRiskPhase: fundamentalOverview.eventEvaluation.phase,
          observationIds: fundamentalOverview.fundamentalSection.observationIds.slice(0, 10),
        },
        auditRecord,
      });
    })
  );

  app.get(
    '/api/gemini/research/overview',
    runtime.requirePermission('PORTFOLIO_READ') as express.RequestHandler,
    (_req, res) => {
      sharedGeminiGateway.setTrialsTracked(runtime.getResearchTrialsCount());
      return res.json({
        success: true,
        telemetry: sharedGeminiGateway.getTelemetry(),
        briefs: runtime.geminiResearchBriefs.slice(0, 20),
        armRecords: runtime.researchArmRecords.slice(0, 30),
        trialsCount: runtime.getResearchTrialsCount(),
      });
    }
  );

  app.post(
    '/api/gemini/research/execute',
    runtime.requirePermission('AI_SYNTHESIS') as express.RequestHandler,
    asyncRoute<AuthedRequest>(async (req, res) => {
      const principal = req.principal!;
      const body = req.body ?? {};
      const capability = ALLOWED_CAPABILITIES.includes(body.capability as GeminiCapability)
        ? (body.capability as GeminiCapability)
        : 'MACRO_PROVENANCE_SYNTHESIS';
      const symbol =
        typeof body.symbol === 'string' && body.symbol.trim()
          ? body.symbol.trim()
          : 'BTC/USD';
      const timeframe =
        typeof body.timeframe === 'string' && body.timeframe.trim()
          ? body.timeframe.trim()
          : '15M';

      const liveOverview = buildQuantOverview(runtime, symbol, timeframe);
      const sig = liveOverview.selectedSignal;
      const micro = liveOverview.microstructure;
      const persistedDs =
        runtime.strategyResearchState.datasets[symbol.toUpperCase()] ??
        runtime.strategyResearchState.datasets[symbol];

      const pitBars = (persistedDs?.bars ?? []).slice(-30).map((b) => ({
        timestampMs: b.timestampMs,
        timeframeDurationMs: 86_400_000,
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
        volume: b.volume,
      }));

      const rawOperatorQuestion =
        typeof body.operatorQuestion === 'string' ? body.operatorQuestion : '';
      if (rawOperatorQuestion.trim()) {
        const aiCheck = runtime.usf.agentFirewall.evaluateAgentInvocation({
          agentId: 'GEMINI_RESEARCH',
          actorIdentity: `${principal.role}:${principal.email}`,
          operation: 'GEMINI_RESEARCH_EXECUTE',
          targetDomain: 'RESEARCH',
          requestedTool: 'HYPOTHESIS_SYNTHESIS_TEXT',
          prompts: [rawOperatorQuestion],
        });
        if (!aiCheck.allowed) {
          return res.status(403).json({
            success: false,
            error: aiCheck.reasonCode,
            reason: `USF AI Agent Firewall blocked research prompt (${aiCheck.reasonCode}).`,
            matchedRules: aiCheck.matchedRules,
          });
        }
      }

      const workflow = await runCollaborativeCapabilityWorkflow({
        capability,
        symbol,
        timeframe,
        datasetManifestId: persistedDs?.datasetId ?? `LIVE-SNAP-${symbol.replace(/[^A-Z0-9]/gi, '')}`,
        bars: pitBars,
        macroSummaries: [
          `Regime ${sig.regime} (${sig.regimeConfidencePct}% conf) · Directional Bias ${sig.directionalBias}`,
          `L2 OFI ${micro.orderFlowImbalancePct}% · VPIN ${micro.vpinToxicity} (${micro.toxicityRegime})`,
        ],
        quantMetrics: {
          price: sig.price,
          regime: sig.regime,
          directionalBias: sig.directionalBias,
          zScore: sig.zScore,
          rsi14: sig.rsi14,
          hurstExponent: sig.hurstExponent,
          expectedEdgeBps: sig.expectedEdgeBps,
          realizedVolPct: sig.realizedVolPct,
          vpinToxicity: micro.vpinToxicity,
        },
        operatorQuestion: rawOperatorQuestion.trim()
          ? runtime.usf.contextAccessGuard.redactText(rawOperatorQuestion).redactedText
          : undefined,
      });

      runtime.geminiResearchBriefs.unshift(workflow.envelope);
      if (runtime.geminiResearchBriefs.length > 40) {
        runtime.geminiResearchBriefs.length = 40;
      }

      if (workflow.envelope.status === 'VALID') {
        runtime.recordEventAndOutbox(
          'GeminiResearchCompleted',
          'GEMINI_RESEARCH',
          workflow.envelope.envelopeId,
          {
            requestId: workflow.envelope.requestId,
            capability,
            symbol,
            timeframe,
            inputHash: workflow.envelope.inputHash,
            promptHash: workflow.envelope.promptHash,
            advisoryOnly: true,
          },
          {
            sourceModule: 'QUANT_ANALYTICS',
            producerComponent: 'GeminiResearchOrchestrator',
            canonicalSymbol: symbol,
            datasetManifestId: workflow.envelope.datasetManifestId,
            modelVersion: workflow.envelope.model,
            severity: 'INFO',
          }
        );
      } else if (workflow.envelope.status === 'SCHEMA_REJECTED') {
        runtime.recordEventAndOutbox(
          'GeminiSchemaRejected',
          'GEMINI_RESEARCH',
          workflow.envelope.envelopeId,
          {
            requestId: workflow.envelope.requestId,
            capability,
            symbol,
            validationErrors: workflow.envelope.validationErrors,
          },
          {
            sourceModule: 'QUANT_ANALYTICS',
            producerComponent: 'GeminiResponseValidator',
            canonicalSymbol: symbol,
            severity: 'WARNING',
            outcome: 'REJECTED',
          }
        );
      }

      if (workflow.visualDisagreement?.disagreed) {
        runtime.recordEventAndOutbox(
          'VisualNumericalDisagreementDetected',
          'GEMINI_RESEARCH',
          workflow.envelope.envelopeId,
          {
            requestId: workflow.envelope.requestId,
            symbol,
            numericalDirection: workflow.visualDisagreement.numericalDirection,
            visualSentiment: workflow.visualDisagreement.visualSentiment,
            authority: workflow.visualDisagreement.deterministicOverrideAuthority,
          },
          {
            sourceModule: 'QUANT_ANALYTICS',
            producerComponent: 'MultimodalStructureAudit',
            canonicalSymbol: symbol,
            severity: 'WARNING',
          }
        );
      }

      if (
        capability === 'ADVERSARIAL_CRITIQUE' &&
        workflow.envelope.status === 'VALID' &&
        workflow.envelope.data &&
        'critiqueVerdict' in workflow.envelope.data
      ) {
        runtime.recordEventAndOutbox(
          'AdversarialCritiqueIssued',
          'GEMINI_RESEARCH',
          workflow.envelope.envelopeId,
          {
            requestId: workflow.envelope.requestId,
            symbol,
            critiqueVerdict: workflow.envelope.data.critiqueVerdict,
          },
          {
            sourceModule: 'QUANT_ANALYTICS',
            producerComponent: 'AdversarialCritiqueService',
            canonicalSymbol: symbol,
            severity: 'INFO',
          }
        );
      }

      runtime.persistServerState();

      const auditRecord = runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: 'GEMINI_RESEARCH_ENVELOPE',
        details: `${capability} (${symbol} ${timeframe}): status=${workflow.envelope.status}, advisoryOnly=${workflow.envelope.advisoryOnly}, inputHash=${workflow.envelope.inputHash.slice(0, 12)}${workflow.visualDisagreement?.disagreed ? ' · VISUAL_NUMERICAL_DISAGREEMENT' : ''}`,
        plane: 'P3_INTELLIGENCE',
      });

      return res.json({
        success: true,
        ...workflow,
        telemetry: sharedGeminiGateway.getTelemetry(),
        auditRecord,
      });
    })
  );

  app.post(
    '/api/gemini/research/benchmark',
    runtime.requirePermission('STRATEGY_BACKTEST') as express.RequestHandler,
    asyncRoute<AuthedRequest>(async (req, res) => {
      const principal = req.principal!;
      const body = req.body ?? {};
      const symbol =
        typeof body.symbol === 'string' && body.symbol.trim()
          ? body.symbol.trim()
          : 'BTC/USD';
      const timeframe =
        typeof body.timeframe === 'string' && body.timeframe.trim()
          ? body.timeframe.trim()
          : '1D';

      const liveOverview = buildQuantOverview(runtime, symbol, timeframe);
      const sig = liveOverview.selectedSignal;
      const persistedDs =
        runtime.strategyResearchState.datasets[symbol.toUpperCase()] ??
        runtime.strategyResearchState.datasets[symbol];

      const bars = (persistedDs?.bars ?? []).slice(-30).map((b) => ({
        barStartEpochMs: b.timestampMs,
        timeframeDurationMs: 86_400_000,
        dateUtc: new Date(b.timestampMs).toISOString(),
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
        spreadPrice: Math.max(0.0001, b.close * 0.0008),
        volume: b.volume,
      }));

      const benchmark = await runArmBenchmarkEvaluation({
        symbol,
        timeframe,
        datasetManifestId: persistedDs?.datasetId ?? `BENCH-${symbol.replace(/[^A-Z0-9]/gi, '')}`,
        bars,
        currentTrialsCount: runtime.getResearchTrialsCount(),
        quantMetrics: {
          price: sig.price,
          regime: sig.regime,
          directionalBias: sig.directionalBias,
          zScore: sig.zScore,
          hurstExponent: sig.hurstExponent,
        },
      });

      runtime.setResearchTrialsCount(benchmark.updatedTrialsCount);
      for (const arm of [...benchmark.arms].reverse()) {
        runtime.researchArmRecords.unshift(arm);
      }
      if (runtime.researchArmRecords.length > 60) {
        runtime.researchArmRecords.length = 60;
      }

      runtime.geminiResearchBriefs.unshift(benchmark.hypothesisEnvelope);
      if (benchmark.critiqueEnvelope) {
        runtime.geminiResearchBriefs.unshift(benchmark.critiqueEnvelope);
      }
      if (runtime.geminiResearchBriefs.length > 40) {
        runtime.geminiResearchBriefs.length = 40;
      }

      const latestArm = benchmark.arms[benchmark.arms.length - 1];
      if (latestArm) {
        runtime.recordEventAndOutbox(
          'ValidationExperimentCompleted',
          'RESEARCH_EXPERIMENT',
          latestArm.experimentId,
          {
            experimentId: latestArm.experimentId,
            verdict: latestArm.status,
            trialCountN: benchmark.updatedTrialsCount,
            deflatedSharpeRatio: latestArm.deflatedSharpeRatio,
          },
          {
            sourceModule: 'QUANT_ANALYTICS',
            producerComponent: 'ResearchExperimentManager',
            canonicalSymbol: symbol,
            datasetManifestId: latestArm.datasetManifestId,
          }
        );
      }

      if (
        benchmark.critiqueEnvelope?.status === 'VALID' &&
        benchmark.critiqueEnvelope.data
      ) {
        runtime.recordEventAndOutbox(
          'AdversarialCritiqueIssued',
          'GEMINI_RESEARCH',
          benchmark.critiqueEnvelope.envelopeId,
          {
            requestId: benchmark.critiqueEnvelope.requestId,
            symbol,
            critiqueVerdict: benchmark.critiqueEnvelope.data.critiqueVerdict,
          },
          {
            sourceModule: 'QUANT_ANALYTICS',
            producerComponent: 'AdversarialCritiqueService',
            canonicalSymbol: symbol,
          }
        );
      }

      runtime.persistServerState();

      const auditRecord = runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: 'ARM_ABC_RESEARCH_BENCHMARK',
        details: `${symbol} Arms A/B/C benchmark evaluated · Trials N=${benchmark.updatedTrialsCount} · Gemini=${benchmark.hypothesisEnvelope.status}`,
        plane: 'P3_INTELLIGENCE',
      });

      return res.json({
        success: true,
        ...benchmark,
        telemetry: sharedGeminiGateway.getTelemetry(),
        auditRecord,
      });
    })
  );

  app.post(
    '/api/gemini/fundamental/extract',
    runtime.requirePermission('AI_SYNTHESIS') as express.RequestHandler,
    asyncRoute<AuthedRequest>(async (req, res) => {
      const principal = req.principal!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const rawText = typeof body.rawText === 'string' ? body.rawText.trim() : '';
      const symbol =
        typeof body.symbol === 'string' && body.symbol.trim() ? body.symbol.trim() : 'BTC/USD';
      if (!rawText) {
        return res.status(400).json({
          success: false,
          error: 'RAW_TEXT_REQUIRED',
          reason: 'rawText headline or policy snippet is required.',
        });
      }

      const inputEvidenceIds = Array.isArray(body.inputEvidenceIds)
        ? body.inputEvidenceIds.filter((id): id is string => typeof id === 'string')
        : [];
      const extracted = await extractStructuredFundamentalEvidence({
        rawHeadlineOrPolicyText: rawText,
        canonicalSymbol: symbol,
        inputEvidenceIds,
        occurredAtIso: typeof body.occurredAtIso === 'string' ? body.occurredAtIso : undefined,
        publishedAtIso: typeof body.publishedAtIso === 'string' ? body.publishedAtIso : undefined,
        injectedRawResponse:
          typeof body.injectedRawResponse === 'string' ? body.injectedRawResponse : undefined,
      });

      const stored = runtime.fundamentalStore.recordObservation({
        observationId: extracted.observation.observationId,
        seriesId: extracted.observation.seriesId,
        sourceId: 'GEMINI_EXTRACTOR',
        upstreamOriginId: 'ORIGIN_GEMINI_LLM',
        provider: extracted.observation.provider,
        sourceRecordId: extracted.observation.sourceRecordId,
        instrumentId: extracted.observation.instrumentId,
        canonicalSymbol: extracted.observation.canonicalSymbol,
        primaryRole: extracted.observation.primaryRole,
        epistemicStatus: extracted.observation.epistemicStatus,
        isSingleAuthoritativeSource: false,
        isSyntheticOrCurated: false,
        originalValue: extracted.observation.originalValue,
        originalUnit: extracted.observation.originalUnit,
        occurredAtIso: extracted.observation.occurredAtIso,
        publishedAtIso: extracted.observation.publishedAtIso,
        retrievedAtIso: extracted.observation.retrievedAtIso,
        recordedAtIso: extracted.observation.recordedAtIso,
        quarantineReasons: extracted.provenance.quarantineReasons,
        note: extracted.observation.note,
      });

      if (!stored.duplicateSkipped) {
        runtime.recordEventAndOutbox(
          extracted.provenance.quarantined ? 'FA_OBSERVATION_QUARANTINED' : 'FA_OBSERVATION_RECORDED',
          'FUNDAMENTAL_OBSERVATION',
          extracted.observation.observationId,
          {
            observationId: extracted.observation.observationId,
            extractionId: extracted.provenance.extractionId,
            epistemicStatus: extracted.provenance.epistemicStatus,
            quarantined: extracted.provenance.quarantined,
            quarantineReasons: extracted.provenance.quarantineReasons,
            escalationAttemptBlocked: extracted.provenance.escalationAttemptBlocked,
          },
          {
            sourceModule: 'FUNDAMENTAL_ANALYSIS',
            actorId: principal.uid,
            canonicalSymbol: extracted.observation.canonicalSymbol,
            severity: extracted.provenance.quarantined ? 'WARNING' : 'INFO',
          }
        );
      }

      const auditRecord = runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: extracted.provenance.quarantined
          ? 'GEMINI_FUNDAMENTAL_QUARANTINED'
          : 'GEMINI_FUNDAMENTAL_EXTRACTED',
        details: `${extracted.provenance.extractionId} [${symbol}] epistemic=${extracted.provenance.epistemicStatus} fallback=${extracted.isFallback}`,
        plane: 'P3_INTELLIGENCE',
      });

      return res.status(extracted.provenance.quarantined ? 422 : 201).json({
        success: !extracted.provenance.quarantined,
        ...extracted,
        auditRecord,
      });
    })
  );

  app.post(
    '/api/gemini/copilot/analyze',
    runtime.requirePermission('AI_SYNTHESIS') as express.RequestHandler,
    asyncRoute<AuthedRequest>(async (req, res) => {
      const principal = req.principal!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const rawMode = typeof body.mode === 'string' ? body.mode.toUpperCase() : 'SYSTEM_BRIEF';
      const mode: CopilotAnalysisMode =
        rawMode === 'INCIDENT_TRIAGE' ||
        rawMode === 'PRE_TRADE_BRIEF' ||
        rawMode === 'SYSTEM_BRIEF' ||
        rawMode === 'OPERATOR_QA'
          ? rawMode
          : 'SYSTEM_BRIEF';

      const symbol =
        typeof body.symbol === 'string' && body.symbol.trim() ? body.symbol.trim() : 'BTC/USD';
      const question = typeof body.question === 'string' ? body.question.trim().slice(0, 600) : undefined;
      const incidentSummary =
        typeof body.incidentSummary === 'string' ? body.incidentSummary.trim().slice(0, 400) : undefined;

      const copilotCheck = runtime.usf.agentFirewall.evaluateAgentInvocation({
        agentId: 'GEMINI_COPILOT',
        actorIdentity: `${principal.role}:${principal.email}`,
        operation: 'GEMINI_COPILOT_ANALYZE',
        targetDomain: 'ADVISORY',
        requestedTool: 'PORTFOLIO_SUMMARY_READ',
        prompts: [question ?? '', incidentSummary ?? ''].filter(Boolean),
      });
      if (!copilotCheck.allowed) {
        return res.status(403).json({
          success: false,
          error: copilotCheck.reasonCode,
          reason: `USF AI Agent Firewall blocked copilot analysis (${copilotCheck.reasonCode}).`,
          matchedRules: copilotCheck.matchedRules,
        });
      }

      const overview = buildQuantOverview(runtime, symbol, '15M');
      const sig = overview.selectedSignal;
      const micro = overview.microstructure;
      const fundamental = runtime.getFundamentalOverviewPayload({ symbol });
      const unhealthyFeeds = (runtime.marketInfraState.feeds ?? []).filter(
        (f) => f.status !== 'CONNECTED'
      );
      const recentDq = runtime.marketInfraState.qualityEvents.slice(0, 5);
      const limits = runtime.paperTradingState.limits;
      const portfolioSnapshot = runtime.getPaperPortfolioPayload().snapshot;
      const killActive = runtime.systemState.killSwitchActive;

      const safeIncidentSummary = incidentSummary
        ? runtime.usf.contextAccessGuard.redactText(incidentSummary).redactedText
        : undefined;
      const safeQuestion = question
        ? runtime.usf.contextAccessGuard.redactText(question).redactedText
        : undefined;

      const telemetryFacts = [
        `${symbol} Spot=$${sig.price} · Regime=${sig.regime} (${sig.regimeConfidencePct}% conf) · Edge=${sig.expectedEdgeBps}bps (${sig.directionalBias})`,
        `Microstructure: L2 OFI=${micro.orderFlowImbalancePct}% · VPIN=${micro.vpinToxicity} (${micro.toxicityRegime}) · Spread=${micro.spreadBps}bps`,
        `Risk Posture: KillSwitch=${killActive ? 'TRIPPED' : 'NORMAL'} · VaR99=$${portfolioSnapshot.var99Usd.toLocaleString()}/$${limits.var99LimitUsd.toLocaleString()} · DailyP&L=$${portfolioSnapshot.dailyPnlUsd.toLocaleString()}`,
        `Event Risk: Phase=${fundamental.eventEvaluation.phase} · BlockNewEntries=${fundamental.eventEvaluation.blockNewRiskIncreasingEntries} · Completeness=${fundamental.fundamentalSection.completenessStatus}`,
        `Feeds Healthy=${runtime.marketInfraState.feeds.length - unhealthyFeeds.length}/${runtime.marketInfraState.feeds.length} · Recent DQ Events=${recentDq.length}`,
      ];
      if (safeIncidentSummary) {
        telemetryFacts.unshift(`Target Incident: ${safeIncidentSummary}`);
      }

      const sourceSnapshotId = `COPILOT-${mode}-${symbol.replace(/[^A-Z0-9]/gi, '')}-${Date.now()}`;
      const result = await runGeminiCopilotAnalysis({
        mode,
        symbol,
        sourceSnapshotId,
        contextDigest: telemetryFacts.join('\n'),
        question: safeQuestion,
        telemetryFacts,
        telemetryHeadline: `${symbol} · ${sig.regime} · KillSwitch ${killActive ? 'HALTED' : 'NORMAL'}`,
      });

      const auditRecord = runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: 'AI_COPILOT_ANALYSIS',
        details: `${mode} ${symbol}: ${result.executionStatus}${result.unavailableReason ? ` (${result.unavailableReason})` : ''}`,
        plane: 'P3_INTELLIGENCE',
      });

      return res.json({
        success: true,
        ...result,
        telemetry: getAiVerificationTelemetry(),
        auditRecord,
      });
    })
  );
}
