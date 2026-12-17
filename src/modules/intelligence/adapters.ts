import {
  getAiVerificationTelemetry,
  isGeminiConfigured,
} from '../../infrastructure/ai/aiProviderService.ts';
import { generateAaciSupervisoryBriefing } from '../../infrastructure/ai/inferenceGateway.ts';
import { runReadinessChecks } from '../../bootstrap/readinessChecks.ts';
import type { AtlasRuntime } from '../../server/state/atlasRuntime.ts';

export function createIntelligenceAdapters(runtime: AtlasRuntime) {
  return {
    isGeminiConfigured,
    getAiTelemetry: getAiVerificationTelemetry,
    generateSupervisoryBriefing: generateAaciSupervisoryBriefing,
    runHealthProbes: () => runReadinessChecks(runtime),
    getAuditChainCount: () => runtime.auditLedger.length,
  };
}
