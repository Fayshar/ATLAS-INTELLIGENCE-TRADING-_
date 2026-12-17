import { brokersConfig } from '../../../config/brokers.ts';
import { brokerConfigManager } from '../../../lib/brokerConfigUtility.ts';
import {
  selectBestProviderForSymbol,
  submitExternalBrokerOrder,
  type ExternalOrderSubmissionResult,
} from '../../../lib/brokerExecutionAdapters.ts';
import { runAutopilotCycle, type AutopilotCycleResult } from '../../../server/services/autopilotService.ts';
import type { AtlasRuntime } from '../../../server/state/atlasRuntime.ts';

export interface RunAutonomyCycleOutput {
  cycle: AutopilotCycleResult;
  externalDispatch: ExternalOrderSubmissionResult | null;
  externalDispatchSkippedReason: string | null;
}

/**
 * Application Use Case: executes a full autonomous BUY/SELL cycle through Risk Guardian + Paper OMS
 * and optionally dispatches to a verified external broker route when permitted by LiveTradingLock
 * or sandbox auto-dispatch configuration.
 */
export async function runAutonomyCycleUseCase(
  runtime: AtlasRuntime,
  options: {
    targetSymbol?: string;
    forceMaintenance?: boolean;
    dispatchExternal?: boolean;
    nowMs?: number;
  } = {}
): Promise<RunAutonomyCycleOutput> {
  const cycle = runAutopilotCycle(runtime, {
    targetSymbol: options.targetSymbol,
    forceMaintenance: options.forceMaintenance,
    nowMs: options.nowMs,
  });

  if (
    options.dispatchExternal === false ||
    !cycle.orderSubmittedId ||
    !cycle.orderSymbol ||
    !cycle.plannedSide ||
    !cycle.plannedQty
  ) {
    return {
      cycle,
      externalDispatch: null,
      externalDispatchSkippedReason: cycle.skippedReason ?? 'No order emitted this cycle.',
    };
  }

  const route = selectBestProviderForSymbol(cycle.orderSymbol);
  if (!route.providerId) {
    return {
      cycle,
      externalDispatch: null,
      externalDispatchSkippedReason: route.reason,
    };
  }

  const cfg = brokerConfigManager
    .getPublicConfigs()
    .find((c) => c.providerId === route.providerId);
  if (!cfg) {
    return {
      cycle,
      externalDispatch: null,
      externalDispatchSkippedReason: `Provider ${route.providerId} configuration missing.`,
    };
  }

  const isLiveTarget = cfg.environmentMode === 'LIVE';
  if (isLiveTarget && !cycle.liveOrderSubmissionAllowed) {
    return {
      cycle,
      externalDispatch: null,
      externalDispatchSkippedReason: 'LiveTradingLock blocked external LIVE broker dispatch.',
    };
  }
  if (!isLiveTarget && !brokersConfig.allowSandboxAutoDispatch) {
    return {
      cycle,
      externalDispatch: null,
      externalDispatchSkippedReason: 'Sandbox auto-dispatch disabled by brokersConfig.',
    };
  }

  try {
    const externalDispatch = await submitExternalBrokerOrder({
      providerId: route.providerId,
      atlasSymbol: cycle.orderSymbol,
      side: cycle.plannedSide,
      orderType: 'MARKET',
      quantity: cycle.plannedQty,
      clientOrderId: cycle.orderSubmittedId,
    });
    return {
      cycle,
      externalDispatch,
      externalDispatchSkippedReason: null,
    };
  } catch (err) {
    return {
      cycle,
      externalDispatch: null,
      externalDispatchSkippedReason:
        err instanceof Error ? err.message : 'External broker dispatch error',
    };
  }
}
