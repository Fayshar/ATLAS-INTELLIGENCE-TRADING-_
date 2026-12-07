import express from 'express';
import { sha256Hex } from '../../domain/auditChain.ts';
import type {
  FundamentalEventRiskWindowV1,
  FundamentalRole,
} from '../../domain/contracts.ts';
import {
  buildEventRiskWindowFromMacroEvent,
  evaluateEventRiskWindows,
  type ConsensusSnapshotV1,
} from '../../domain/fundamentalEvents.ts';
import { canRedistributeSourceData } from '../../domain/fundamentalRegistry.ts';
import type { EpistemicStatus } from '../../domain/totalMarketIntelligence.ts';
import { asyncRoute } from '../middleware/asyncHandler.ts';
import type { AtlasRuntime, AuthedRequest } from '../state/atlasRuntime.ts';
import { syncFundamentalDataOnce } from '../workers/fundamentalPollWorker.ts';

export function registerFundamentalRoutes(app: express.Express, runtime: AtlasRuntime) {
  app.get('/api/fundamental/overview', (req, res) => {
    const symbol =
      typeof req.query.symbol === 'string' && req.query.symbol.trim()
        ? req.query.symbol.trim()
        : undefined;
    const asOfUtc =
      typeof req.query.asOfUtc === 'string' && req.query.asOfUtc.trim()
        ? req.query.asOfUtc.trim()
        : undefined;
    const redistributeOnly =
      req.query.redistribute === 'true' || req.query.redistribute === '1';

    const payload = runtime.getFundamentalOverviewPayload({
      symbol,
      asOfUtc,
      redistributeOnly,
    });

    return res.json({
      success: true,
      ...payload,
      serverTime: new Date().toISOString(),
    });
  });

  app.get('/api/fundamental/observations', (req, res) => {
    const canonicalSymbol =
      typeof req.query.symbol === 'string' && req.query.symbol.trim()
        ? req.query.symbol.trim()
        : undefined;
    const seriesId =
      typeof req.query.seriesId === 'string' && req.query.seriesId.trim()
        ? req.query.seriesId.trim()
        : undefined;
    const asOfUtc =
      typeof req.query.asOfUtc === 'string' && req.query.asOfUtc.trim()
        ? req.query.asOfUtc.trim()
        : undefined;
    const includeQuarantined =
      req.query.includeQuarantined === 'true' || req.query.includeQuarantined === '1';
    const redistributeOnly =
      req.query.redistribute === 'true' || req.query.redistribute === '1';

    const observations = asOfUtc
      ? runtime.fundamentalStore.queryAsOfUtc(asOfUtc, {
          canonicalSymbol,
          seriesId,
          redistributeOnly,
        })
      : runtime.fundamentalStore.getObservations({
          canonicalSymbol,
          seriesId,
          includeQuarantined: redistributeOnly ? false : includeQuarantined,
          redistributeOnly,
        });

    return res.json({
      success: true,
      asOfUtc: asOfUtc ?? null,
      redistributeOnly,
      count: observations.length,
      observations,
      serverTime: new Date().toISOString(),
    });
  });

  app.post(
    '/api/fundamental/observations/record',
    runtime.requirePermission('MARKET_QUALITY_CONFIG') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const body = (req.body ?? {}) as Record<string, unknown>;

      const seriesId = typeof body.seriesId === 'string' ? body.seriesId.trim() : '';
      const sourceId = typeof body.sourceId === 'string' ? body.sourceId.trim() : '';
      const canonicalSymbol =
        typeof body.canonicalSymbol === 'string' ? body.canonicalSymbol.trim() : '';
      const originalValue = body.originalValue as number | string | undefined;
      const originalUnit =
        typeof body.originalUnit === 'string' && body.originalUnit.trim()
          ? body.originalUnit.trim()
          : 'UNIT';

      if (
        !seriesId ||
        !sourceId ||
        !canonicalSymbol ||
        (typeof originalValue !== 'number' && typeof originalValue !== 'string')
      ) {
        return res.status(400).json({
          success: false,
          error:
            'seriesId, sourceId, canonicalSymbol, and originalValue (number | string) are required.',
        });
      }

      const sources = runtime.fundamentalStore.getSources();
      const sourceRec = sources.find((s) => s.sourceId === sourceId);
      if (sourceRec && !sourceRec.enabled) {
        return res.status(409).json({
          success: false,
          error: 'FUNDAMENTAL_SOURCE_DISABLED',
          reason: `Source '${sourceId}' is currently disabled: ${sourceRec.suspendedReason || 'suspended'}`,
        });
      }

      const nowIso = new Date().toISOString();
      const occurredAtIso =
        typeof body.occurredAtIso === 'string' && body.occurredAtIso.trim()
          ? body.occurredAtIso.trim()
          : nowIso;
      const publishedAtIso =
        typeof body.publishedAtIso === 'string' && body.publishedAtIso.trim()
          ? body.publishedAtIso.trim()
          : nowIso;
      const retrievedAtIso =
        typeof body.retrievedAtIso === 'string' && body.retrievedAtIso.trim()
          ? body.retrievedAtIso.trim()
          : nowIso;
      const recordedAtIso =
        typeof body.recordedAtIso === 'string' && body.recordedAtIso.trim()
          ? body.recordedAtIso.trim()
          : nowIso;

      const primaryRole: FundamentalRole =
        body.primaryRole === 'CONTEXT' ||
        body.primaryRole === 'CONDITIONING' ||
        body.primaryRole === 'EVENT_RISK' ||
        body.primaryRole === 'PRIOR'
          ? body.primaryRole
          : body.primaryRole === 'BASELINE_MACRO_CONTEXT'
          ? 'CONTEXT'
          : body.primaryRole === 'EVENT_RISK_GATE'
          ? 'EVENT_RISK'
          : body.primaryRole === 'STRUCTURAL_EXCLUSION'
          ? 'PRIOR'
          : 'CONDITIONING';

      const epistemicStatus: EpistemicStatus =
        body.epistemicStatus === 'ESTIMATE' ||
        body.epistemicStatus === 'MODEL_OUTPUT' ||
        body.epistemicStatus === 'INTERPRETATION' ||
        body.epistemicStatus === 'UNVERIFIED_CLAIM' ||
        body.epistemicStatus === 'CURATED_BASELINE'
          ? body.epistemicStatus
          : 'OBSERVED_FACT';

      const result = runtime.fundamentalStore.recordObservation({
        observationId: typeof body.observationId === 'string' ? body.observationId : undefined,
        seriesId,
        sourceId,
        upstreamOriginId:
          typeof body.upstreamOriginId === 'string' && body.upstreamOriginId.trim()
            ? body.upstreamOriginId.trim()
            : sourceRec?.upstreamOriginId ?? `ORIGIN_${sourceId}`,
        provider:
          typeof body.provider === 'string' && body.provider.trim()
            ? body.provider.trim()
            : sourceRec?.provider ?? sourceId,
        sourceRecordId:
          typeof body.sourceRecordId === 'string' && body.sourceRecordId.trim()
            ? body.sourceRecordId.trim()
            : `${sourceId}-${seriesId}-${Date.now()}`,
        instrumentId:
          typeof body.instrumentId === 'string' && body.instrumentId.trim()
            ? body.instrumentId.trim()
            : canonicalSymbol.replace('/', '-'),
        canonicalSymbol,
        primaryRole,
        epistemicStatus,
        isSingleAuthoritativeSource: Boolean(body.isSingleAuthoritativeSource),
        isSyntheticOrCurated:
          typeof body.isSyntheticOrCurated === 'boolean'
            ? body.isSyntheticOrCurated
            : sourceId === 'CURATED_ATLAS',
        originalValue,
        originalUnit,
        currency: typeof body.currency === 'string' ? body.currency : undefined,
        occurredAtIso,
        publishedAtIso,
        retrievedAtIso,
        recordedAtIso,
        revisionNumber:
          typeof body.revisionNumber === 'number' && Number.isFinite(body.revisionNumber)
            ? body.revisionNumber
            : undefined,
        supersedesId: typeof body.supersedesId === 'string' ? body.supersedesId : undefined,
        validUntilIso: typeof body.validUntilIso === 'string' ? body.validUntilIso : undefined,
        note: typeof body.note === 'string' ? body.note : undefined,
      });

      if (!result.duplicateSkipped) {
        if (result.quarantined) {
          runtime.recordEventAndOutbox(
            'FA_OBSERVATION_QUARANTINED',
            'FUNDAMENTAL_OBSERVATION',
            result.observation.observationId,
            {
              observationId: result.observation.observationId,
              sourceId: result.observation.sourceId,
              seriesId: result.observation.seriesId,
              reasons: result.observation.quarantineReasons,
            },
            {
              sourceModule: 'FUNDAMENTAL_ANALYSIS',
              actorId: principal.uid,
              correlationId: result.observation.observationId,
              canonicalSymbol,
              severity: 'WARNING',
            }
          );
        } else {
          runtime.recordEventAndOutbox(
            'FA_OBSERVATION_RECORDED',
            'FUNDAMENTAL_OBSERVATION',
            result.observation.observationId,
            {
              observationId: result.observation.observationId,
              sourceId: result.observation.sourceId,
              seriesId: result.observation.seriesId,
              normalizedValue: result.observation.normalizedValue,
              normalizedUnit: result.observation.normalizedUnit,
            },
            {
              sourceModule: 'FUNDAMENTAL_ANALYSIS',
              actorId: principal.uid,
              correlationId: result.observation.observationId,
              canonicalSymbol,
            }
          );
        }
        if (result.supersededPriorId) {
          runtime.recordEventAndOutbox(
            'FA_OBSERVATION_SUPERSEDED',
            'FUNDAMENTAL_OBSERVATION',
            result.supersededPriorId,
            {
              supersededObservationId: result.supersededPriorId,
              replacingObservationId: result.observation.observationId,
            },
            {
              sourceModule: 'FUNDAMENTAL_ANALYSIS',
              actorId: principal.uid,
              canonicalSymbol,
            }
          );
        }
        runtime.appendServerAudit({
          actor: `${principal.role} (${principal.email})`,
          action: result.quarantined
            ? 'FUNDAMENTAL_OBSERVATION_QUARANTINED'
            : 'FUNDAMENTAL_OBSERVATION_RECORDED',
          details: `${result.observation.observationId} [${sourceId}/${seriesId}] ${canonicalSymbol}=${String(
            result.observation.normalizedValue
          )} ${result.observation.normalizedUnit} (status=${result.observation.status})`,
          plane: 'P3_INTELLIGENCE',
        });
      }

      return res.status(result.quarantined ? 422 : 201).json({
        success: !result.quarantined,
        ...result,
        redistributionPolicy: canRedistributeSourceData(sourceId, sources),
        serverTime: nowIso,
      });
    }
  );

  app.post(
    '/api/fundamental/consensus',
    runtime.requirePermission('MARKET_QUALITY_CONFIG') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const seriesId = typeof body.seriesId === 'string' ? body.seriesId.trim() : '';
      const canonicalSymbol =
        typeof body.canonicalSymbol === 'string' ? body.canonicalSymbol.trim() : '';
      const consensusValue = Number(body.consensusValue);
      const consensusCapturedAtIso =
        typeof body.consensusCapturedAtIso === 'string' ? body.consensusCapturedAtIso.trim() : '';

      if (
        !seriesId ||
        !canonicalSymbol ||
        !Number.isFinite(consensusValue) ||
        !Number.isFinite(Date.parse(consensusCapturedAtIso))
      ) {
        return res.status(400).json({
          success: false,
          error:
            'seriesId, canonicalSymbol, finite consensusValue, and valid consensusCapturedAtIso are required.',
        });
      }

      const sourceId =
        typeof body.sourceId === 'string' && body.sourceId.trim()
          ? body.sourceId.trim()
          : 'CENTRAL_BANK_RSS';
      const consensusId =
        typeof body.consensusId === 'string' && body.consensusId.trim()
          ? body.consensusId.trim()
          : `FCONS-${sha256Hex(`${seriesId}|${canonicalSymbol}|${consensusCapturedAtIso}|${consensusValue}`)
              .slice(0, 10)
              .toUpperCase()}`;

      const snap: ConsensusSnapshotV1 = {
        schemaVersion: '1.0',
        consensusId,
        seriesId,
        instrumentId:
          typeof body.instrumentId === 'string' && body.instrumentId.trim()
            ? body.instrumentId.trim()
            : canonicalSymbol.replace('/', '-'),
        canonicalSymbol,
        consensusValue,
        unit: typeof body.unit === 'string' && body.unit.trim() ? body.unit.trim() : 'PCT',
        consensusCapturedAtIso,
        sourceId,
        upstreamOriginId:
          typeof body.upstreamOriginId === 'string' && body.upstreamOriginId.trim()
            ? body.upstreamOriginId.trim()
            : `ORIGIN_${sourceId}`,
      };

      const stored = runtime.fundamentalStore.recordConsensusSnapshot(snap);
      const surprises = runtime.fundamentalStore.evaluateSurprises({ seriesId, canonicalSymbol });

      runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: 'FUNDAMENTAL_CONSENSUS_RECORDED',
        details: `${snap.consensusId} [${seriesId}/${canonicalSymbol}] consensus=${consensusValue} capturedAt=${consensusCapturedAtIso}`,
        plane: 'P3_INTELLIGENCE',
      });

      return res.status(201).json({
        success: true,
        ...stored,
        surprises,
        serverTime: new Date().toISOString(),
      });
    }
  );

  app.get('/api/fundamental/events', (req, res) => {
    const symbol =
      typeof req.query.symbol === 'string' && req.query.symbol.trim()
        ? req.query.symbol.trim()
        : 'EUR/USD';
    const includeResolvedOrCanceled =
      req.query.includeAll === 'true' || req.query.includeAll === '1';

    const stored = runtime.fundamentalStore.getEventWindows({ includeResolvedOrCanceled });
    const macroMapped = runtime.configuredMacroEvents
      .filter((ev) => !stored.some((w) => w.eventId === ev.eventId))
      .map((ev) => buildEventRiskWindowFromMacroEvent(ev));
    const windows = [...stored, ...macroMapped];

    const evaluation = evaluateEventRiskWindows({
      windows,
      symbol,
      nowIso: new Date().toISOString(),
    });

    return res.json({
      success: true,
      symbol,
      windows,
      evaluation,
      serverTime: new Date().toISOString(),
    });
  });

  app.post(
    '/api/fundamental/events',
    runtime.requirePermission('MARKET_QUALITY_CONFIG') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const title = typeof body.title === 'string' ? body.title.trim() : '';
      const activeStartIso =
        typeof body.activeStartIso === 'string' ? body.activeStartIso.trim() : '';
      const activeEndIso = typeof body.activeEndIso === 'string' ? body.activeEndIso.trim() : '';

      if (
        !title ||
        !Number.isFinite(Date.parse(activeStartIso)) ||
        !Number.isFinite(Date.parse(activeEndIso))
      ) {
        return res.status(400).json({
          success: false,
          error: 'title, activeStartIso, and activeEndIso are required valid ISO timestamps.',
        });
      }

      const actStartMs = Date.parse(activeStartIso);
      const actEndMs = Date.parse(activeEndIso);
      const preEventStartIso =
        typeof body.preEventStartIso === 'string' && Number.isFinite(Date.parse(body.preEventStartIso))
          ? body.preEventStartIso
          : new Date(actStartMs - 45 * 60_000).toISOString();
      const postEventEndIso =
        typeof body.postEventEndIso === 'string' && Number.isFinite(Date.parse(body.postEventEndIso))
          ? body.postEventEndIso
          : new Date(actEndMs + 30 * 60_000).toISOString();

      const eventId =
        typeof body.eventId === 'string' && body.eventId.trim()
          ? body.eventId.trim()
          : `FEVT-${sha256Hex(`${title}|${activeStartIso}`).slice(0, 10).toUpperCase()}`;

      const status: FundamentalEventRiskWindowV1['status'] =
        body.status === 'ACTIVE' ||
        body.status === 'REVISED' ||
        body.status === 'CANCELED' ||
        body.status === 'RESOLVED'
          ? body.status
          : 'SCHEDULED';

      const win: FundamentalEventRiskWindowV1 = {
        schemaVersion: '1.0',
        eventId,
        eventPath: body.eventPath === 'UNSCHEDULED' ? 'UNSCHEDULED' : 'SCHEDULED',
        category:
          body.category === 'CENTRAL_BANK' ||
          body.category === 'INFLATION_EMPLOYMENT' ||
          body.category === 'ENERGY_INVENTORY' ||
          body.category === 'EARNINGS_FILING' ||
          body.category === 'SOVEREIGN_LOCAL' ||
          body.category === 'GEOPOLITICAL'
            ? body.category
            : 'MACRO_SURPRISE',
        title,
        importance:
          body.importance === 'MEDIUM' || body.importance === 'LOW' ? body.importance : 'HIGH',
        affectedInstrumentIds: Array.isArray(body.affectedInstrumentIds)
          ? (body.affectedInstrumentIds as unknown[]).filter(
              (x): x is string => typeof x === 'string' && Boolean(x.trim())
            )
          : ['EUR/USD', 'GOLD', 'BTC/USD'],
        preEventStartIso,
        activeStartIso,
        activeEndIso,
        postEventEndIso,
        status,
        clusterId: typeof body.clusterId === 'string' ? body.clusterId : undefined,
        sourceObservationIds: Array.isArray(body.sourceObservationIds)
          ? (body.sourceObservationIds as unknown[]).filter((x): x is string => typeof x === 'string')
          : [],
      };

      const saved = runtime.fundamentalStore.upsertEventWindow(win);
      const isResolved = status === 'RESOLVED' || status === 'CANCELED';

      runtime.recordEventAndOutbox(
        isResolved ? 'FA_EVENT_WINDOW_RESOLVED' : 'FA_EVENT_WINDOW_TRIGGERED',
        'FUNDAMENTAL_EVENT_WINDOW',
        saved.eventId,
        {
          eventId: saved.eventId,
          title: saved.title,
          status: saved.status,
          importance: saved.importance,
        },
        {
          sourceModule: 'RISK_GUARDIAN',
          actorId: principal.uid,
          severity: isResolved ? 'INFO' : 'WARNING',
        }
      );

      runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: isResolved ? 'FUNDAMENTAL_EVENT_RESOLVED' : 'FUNDAMENTAL_EVENT_UPSERTED',
        details: `${saved.eventId}: ${saved.title} [${saved.status} / ${saved.importance}] (${saved.affectedInstrumentIds.join(', ')})`,
        plane: 'P3_INTELLIGENCE',
      });

      return res.status(201).json({
        success: true,
        window: saved,
        serverTime: new Date().toISOString(),
      });
    }
  );

  app.get('/api/fundamental/sources', (_req, res) => {
    const sources = runtime.fundamentalStore.getSources();
    return res.json({
      success: true,
      sources,
      diagnostics: runtime.fundamentalStore.getDiagnostics(),
      serverTime: new Date().toISOString(),
    });
  });

  app.post(
    '/api/fundamental/sources/:sourceId/status',
    runtime.requirePermission('MAS_POLICY_WRITE') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const sourceId = req.params.sourceId;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const enabled = Boolean(body.enabled);
      const reason = typeof body.reason === 'string' ? body.reason.trim() : undefined;
      const nowIso = new Date().toISOString();

      const updated = runtime.fundamentalStore.setSourceEnabled({
        sourceId,
        enabled,
        reason,
        nowIso,
      });

      if (!updated.ok) {
        return res.status(404).json({
          success: false,
          error: updated.error,
        });
      }

      runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: 'FUNDAMENTAL_SOURCE_STATUS_UPDATED',
        details: `Source ${sourceId} -> ${enabled ? 'ENABLED' : `SUSPENDED (${reason || 'policy'})`}`,
        plane: 'P2_CONTROL_PLANE',
      });

      return res.json({
        success: true,
        source: updated.updated,
        sources: runtime.fundamentalStore.getSources(),
        serverTime: nowIso,
      });
    }
  );

  app.post(
    '/api/fundamental/sync',
    runtime.requirePermission('MARKET_QUALITY_CONFIG') as express.RequestHandler,
    asyncRoute<AuthedRequest>(async (req, res) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const cadenceRaw = typeof body.cadence === 'string' ? body.cadence.toUpperCase() : 'ALL';
      const cadence: 'ALL' | 'FAST_MACRO' | 'SLOW_STRUCTURAL' =
        cadenceRaw === 'FAST_MACRO' || cadenceRaw === 'SLOW_STRUCTURAL' ? cadenceRaw : 'ALL';

      const summary = await syncFundamentalDataOnce(runtime, { cadence });
      return res.json({
        success: true,
        summary,
        diagnostics: runtime.fundamentalStore.getDiagnostics(),
        serverTime: new Date().toISOString(),
      });
    }) as express.RequestHandler
  );
}
