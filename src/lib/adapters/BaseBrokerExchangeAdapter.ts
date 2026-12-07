import crypto from 'crypto';
import {
  type ApprovedBrokerProviderId,
  brokerConfigManager,
} from '../brokerConfigUtility.ts';
import {
  type ExecutionOrderState12,
  isTerminalOrderState,
} from '../../domain/orderLifecycleFsm.ts';
import type {
  AdapterAuthOptions,
  AdapterAuthResult,
  AdapterCredentialsHandle,
  AdapterDescriptor,
  BatchReconcileOrdersResult,
  BrokerAccountSnapshot,
  BrokerSymbolMappingResult,
  ExternalOrderCancelResult,
  ExternalOrderSubmissionInput,
  ExternalOrderSubmissionResult,
  NormalizedOrderStatusPoll,
  NormalizedPollingStatus,
  OrderStatusPollInput,
} from './types.ts';

/**
 * Abstract base class for all ATLAS Broker & Exchange Adapters.
 * Enforces:
 * 1. Unified authentication & credential resolution (process.env or AES-256-GCM Sandbox Vault)
 * 2. Live trading safety lock (ATLAS_LIVE_TRADING_ENABLED !== 'true' rejects LIVE orders locally)
 * 3. Symbol normalization & validation
 * 4. Real-time status polling mapped deterministically to ATLAS's 12-state Order FSM
 * 5. Automatic secret redaction across all outputs and error surfaces
 */
export abstract class BaseBrokerExchangeAdapter {
  public abstract readonly descriptor: AdapterDescriptor;

  public get providerId(): ApprovedBrokerProviderId {
    return this.descriptor.providerId;
  }

  public mapSymbol(atlasSymbol: string): BrokerSymbolMappingResult {
    const sym = atlasSymbol.trim().toUpperCase();
    const matched = this.descriptor.symbolTable[sym];
    if (matched) {
      return {
        supported: true,
        providerId: this.providerId,
        atlasSymbol: sym,
        brokerSymbol: matched.brokerSymbol,
        assetClass: matched.assetClass,
      };
    }

    return {
      supported: false,
      providerId: this.providerId,
      atlasSymbol: sym,
      brokerSymbol: sym,
      assetClass: 'UNSUPPORTED',
      reason: `Instrument ${sym} is not supported on ${this.providerId}. Supported examples: ${Object.keys(
        this.descriptor.symbolTable
      ).join(', ')}.`,
    };
  }

  public async authenticate(options: AdapterAuthOptions = {}): Promise<AdapterAuthResult> {
    const startedAt = performance.now();
    const creds = brokerConfigManager.resolveCredentials(this.providerId);
    const environmentMode = creds.isSandboxOrPaper ? 'PAPER_SANDBOX' : 'LIVE';
    const authenticatedAtIso = new Date().toISOString();

    const probe = await brokerConfigManager.validateProviderConnection(this.providerId, {
      forceFresh: options.forceFresh ?? true,
      allowPublicPingWhenUnconfigured: options.allowPublicPingWhenUnconfigured ?? true,
    });

    const extraCheck = creds.configured
      ? await this.verifySessionHandshake(creds).catch((err) => ({
          ok: probe.verifiedForRouting,
          detail: brokerConfigManager.redactSecretsFromText(err),
        }))
      : { ok: false, detail: probe.reason };

    const authenticated =
      probe.configured &&
      probe.verifiedForRouting &&
      (extraCheck ? extraCheck.ok : true);

    const detail = extraCheck?.detail || probe.reason;

    return brokerConfigManager.redactSensitivePayload({
      authenticated,
      providerId: this.providerId,
      displayName: this.descriptor.displayName,
      venueCategory: this.descriptor.venueCategory,
      authStrategy: this.descriptor.authStrategy,
      environmentMode,
      connectionStatus: probe.connectionStatus,
      verifiedForRouting: authenticated,
      accountHint: probe.maskedCredentialHint ?? creds.maskedHint,
      capabilities: {
        supportsMarket: true,
        supportsLimit: true,
        supportsCancel: this.providerId !== 'DERIV',
        supportsOrderStatusPolling: this.descriptor.supportsOrderStatusPolling,
        supportsPostOnly: this.descriptor.supportsPostOnly,
        supportsStreaming: this.providerId === 'DERIV' || this.descriptor.venueCategory === 'CRYPTO',
      },
      authenticatedAtIso,
      latencyMs:
        probe.latencyMs ?? Number((performance.now() - startedAt).toFixed(1)),
      detail: brokerConfigManager.redactSecretsFromText(detail),
    });
  }

  public async fetchAccountSnapshot(): Promise<BrokerAccountSnapshot> {
    const creds = brokerConfigManager.resolveCredentials(this.providerId);
    if (!creds.configured) {
      throw new Error(`${this.providerId} credentials are not configured in server process.env or Sandbox Vault.`);
    }
    const startedAt = performance.now();
    const snapshot = await this.doFetchAccountSnapshot(creds, startedAt);
    return brokerConfigManager.redactSensitivePayload(snapshot);
  }

  public async submitOrder(
    input: Omit<ExternalOrderSubmissionInput, 'providerId'> & { providerId?: ApprovedBrokerProviderId }
  ): Promise<ExternalOrderSubmissionResult> {
    const startedAt = performance.now();
    const creds = brokerConfigManager.resolveCredentials(this.providerId);
    const environmentMode = creds.isSandboxOrPaper ? 'PAPER_SANDBOX' : 'LIVE';
    const mapping = this.mapSymbol(input.atlasSymbol);

    if (!creds.configured) {
      return this.buildRejectedSubmission(
        input.clientOrderId,
        mapping.brokerSymbol,
        environmentMode,
        startedAt,
        `${this.providerId} credentials missing in server process.env.`
      );
    }

    if (!mapping.supported) {
      return this.buildRejectedSubmission(
        input.clientOrderId,
        mapping.brokerSymbol,
        environmentMode,
        startedAt,
        mapping.reason ?? `Symbol ${input.atlasSymbol} unsupported on ${this.providerId}.`
      );
    }

    if (!Number.isFinite(input.quantity) || input.quantity <= 0) {
      return this.buildRejectedSubmission(
        input.clientOrderId,
        mapping.brokerSymbol,
        environmentMode,
        startedAt,
        `Invalid order quantity (${String(input.quantity)}) for ${mapping.brokerSymbol}.`
      );
    }

    if (input.orderType === 'LIMIT' && (!Number.isFinite(input.limitPrice) || (input.limitPrice ?? 0) <= 0)) {
      return this.buildRejectedSubmission(
        input.clientOrderId,
        mapping.brokerSymbol,
        environmentMode,
        startedAt,
        `LIMIT order on ${mapping.brokerSymbol} requires a positive finite limitPrice.`
      );
    }

    if (!creds.isSandboxOrPaper && process.env.ATLAS_LIVE_TRADING_ENABLED !== 'true') {
      return {
        accepted: false,
        providerId: this.providerId,
        environmentMode,
        externalOrderId: null,
        clientOrderId: input.clientOrderId,
        brokerSymbol: mapping.brokerSymbol,
        status: 'REJECTED',
        fsmState: 'REJECTED',
        filledQuantity: 0,
        executedPrice: null,
        latencyMs: Number((performance.now() - startedAt).toFixed(1)),
        reason:
          'LIVE_TRADING_DISABLED: Live real-money order-submission path is disabled (ATLAS_LIVE_TRADING_ENABLED !== "true"). Only Paper Simulation and Sandbox/Testnet routing are permitted.',
        diagnosticPayload: { liveLockActive: true },
      };
    }

    try {
      const result = await this.doSubmitOrder(
        creds,
        {
          ...input,
          providerId: this.providerId,
        },
        mapping,
        startedAt
      );
      const fsmState: ExecutionOrderState12 =
        result.fsmState ??
        (result.status === 'FILLED'
          ? 'FILLED'
          : result.status === 'PARTIALLY_FILLED'
          ? 'PARTIALLY_FILLED'
          : result.accepted
          ? 'ACKNOWLEDGED'
          : 'REJECTED');
      return brokerConfigManager.redactSensitivePayload({
        ...result,
        fsmState,
      });
    } catch (err) {
      const isTimeout = this.isTimeoutOrAbortError(err);
      return brokerConfigManager.redactSensitivePayload({
        accepted: false,
        providerId: this.providerId,
        environmentMode,
        externalOrderId: null,
        clientOrderId: input.clientOrderId,
        brokerSymbol: mapping.brokerSymbol,
        status: 'REJECTED',
        fsmState: isTimeout ? 'UNKNOWN' : 'REJECTED',
        uncertain: isTimeout,
        filledQuantity: 0,
        executedPrice: null,
        latencyMs: Number((performance.now() - startedAt).toFixed(1)),
        reason: brokerConfigManager.redactSecretsFromText(
          isTimeout
            ? `ORDER_STATE_UNCERTAIN: ${this.providerId} request timed out; zero blind retries permitted — poll order status before resubmitting.`
            : err
        ),
        diagnosticPayload: isTimeout ? { uncertainTimeout: true } : {},
      });
    }
  }

  public async pollOrderStatus(
    input: OrderStatusPollInput
  ): Promise<NormalizedOrderStatusPoll> {
    const startedAt = performance.now();
    const creds = brokerConfigManager.resolveCredentials(this.providerId);
    const environmentMode = creds.isSandboxOrPaper ? 'PAPER_SANDBOX' : 'LIVE';
    const polledAtIso = new Date().toISOString();
    const mapping = input.atlasSymbol
      ? this.mapSymbol(input.atlasSymbol)
      : null;
    const brokerSymbol = mapping ? mapping.brokerSymbol : input.atlasSymbol ?? 'UNKNOWN';

    if (!creds.configured) {
      return {
        found: false,
        reconciledByVenueQuery: false,
        providerId: this.providerId,
        environmentMode,
        externalOrderId: input.externalOrderId,
        clientOrderId: input.clientOrderId ?? null,
        brokerSymbol,
        venueStatus: 'UNCONFIGURED',
        normalizedStatus: 'UNKNOWN',
        fsmState: 'RECONCILIATION_REQUIRED',
        terminal: false,
        orderedQuantity: 0,
        cumulativeFilledQty: 0,
        remainingQty: 0,
        avgFillPrice: null,
        polledAtIso,
        latencyMs: Number((performance.now() - startedAt).toFixed(1)),
        recommendedPollAfterMs: null,
        reason: `${this.providerId} credentials are not configured.`,
        diagnosticPayload: {},
      };
    }

    try {
      const polled = await this.doPollOrderStatus(creds, input, mapping, startedAt);
      return brokerConfigManager.redactSensitivePayload(polled);
    } catch (err) {
      return brokerConfigManager.redactSensitivePayload({
        found: false,
        reconciledByVenueQuery: false,
        providerId: this.providerId,
        environmentMode,
        externalOrderId: input.externalOrderId,
        clientOrderId: input.clientOrderId ?? null,
        brokerSymbol,
        venueStatus: 'POLL_ERROR',
        normalizedStatus: 'UNKNOWN',
        fsmState: 'UNKNOWN',
        terminal: false,
        orderedQuantity: 0,
        cumulativeFilledQty: 0,
        remainingQty: 0,
        avgFillPrice: null,
        polledAtIso,
        latencyMs: Number((performance.now() - startedAt).toFixed(1)),
        recommendedPollAfterMs: 2000,
        reason: brokerConfigManager.redactSecretsFromText(err),
        diagnosticPayload: {},
      });
    }
  }

  public async reconcileWorkingOrders(
    orders: OrderStatusPollInput[]
  ): Promise<BatchReconcileOrdersResult> {
    const polls: NormalizedOrderStatusPoll[] = [];
    for (const order of orders) {
      const poll = await this.pollOrderStatus(order);
      polls.push(poll);
    }
    return {
      providerId: this.providerId,
      polledCount: polls.length,
      terminalCount: polls.filter((p) => p.terminal).length,
      uncertainCount: polls.filter((p) => p.fsmState === 'UNKNOWN' || p.fsmState === 'RECONCILIATION_REQUIRED').length,
      polls,
      reconciledAtIso: new Date().toISOString(),
    };
  }

  public async cancelOrder(input: {
    externalOrderId: string;
    symbol?: string;
  }): Promise<ExternalOrderCancelResult> {
    const startedAt = performance.now();
    const creds = brokerConfigManager.resolveCredentials(this.providerId);
    if (!creds.configured) {
      return {
        canceled: false,
        providerId: this.providerId,
        externalOrderId: input.externalOrderId,
        latencyMs: Number((performance.now() - startedAt).toFixed(1)),
        reason: `${this.providerId} credentials missing in server process.env.`,
      };
    }
    try {
      const result = await this.doCancelOrder(creds, input, startedAt);
      return brokerConfigManager.redactSensitivePayload(result);
    } catch (err) {
      return {
        canceled: false,
        providerId: this.providerId,
        externalOrderId: input.externalOrderId,
        latencyMs: Number((performance.now() - startedAt).toFixed(1)),
        reason: brokerConfigManager.redactSecretsFromText(err),
      };
    }
  }

  // ---------------------------------------------------------------------------
  // Shared Utilities for Concrete Subclasses
  // ---------------------------------------------------------------------------

  protected async fetchWithTimeout(
    url: string,
    init: RequestInit = {},
    timeoutMs: number = this.descriptor.timeoutMs
  ): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(url, { ...init, signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
  }

  protected computeHmacSha256Hex(secret: string, payload: string): string {
    return crypto.createHmac('sha256', secret).update(payload).digest('hex');
  }

  protected computeHmacSha256Base64(secret: string, payload: string): string {
    return crypto.createHmac('sha256', secret).update(payload).digest('base64');
  }

  protected isTimeoutOrAbortError(err: unknown): boolean {
    if (!(err instanceof Error)) return false;
    const msg = `${err.name} ${err.message}`.toLowerCase();
    return msg.includes('abort') || msg.includes('timed out') || msg.includes('timeout');
  }

  protected mapNormalizedStatusToFsm(
    status: NormalizedPollingStatus
  ): { fsmState: ExecutionOrderState12; terminal: boolean } {
    let fsmState: ExecutionOrderState12;
    switch (status) {
      case 'NEW':
        fsmState = 'SUBMITTED';
        break;
      case 'ACKNOWLEDGED':
        fsmState = 'ACKNOWLEDGED';
        break;
      case 'PARTIALLY_FILLED':
        fsmState = 'PARTIALLY_FILLED';
        break;
      case 'FILLED':
        fsmState = 'FILLED';
        break;
      case 'CANCEL_PENDING':
        fsmState = 'CANCEL_PENDING';
        break;
      case 'CANCELLED':
        fsmState = 'CANCELLED';
        break;
      case 'REJECTED':
        fsmState = 'REJECTED';
        break;
      case 'EXPIRED':
        fsmState = 'EXPIRED';
        break;
      default:
        fsmState = 'UNKNOWN';
        break;
    }
    return {
      fsmState,
      terminal: isTerminalOrderState(fsmState),
    };
  }

  protected sanitizeClientOrderId(raw: string, maxLen: number, alphanumericOnly = false): string {
    const cleaned = alphanumericOnly
      ? raw.replace(/[^A-Za-z0-9]/g, '')
      : raw.replace(/[^A-Za-z0-9_-]/g, '');
    return cleaned.slice(0, maxLen) || `ATLAS${Date.now()}`.slice(0, maxLen);
  }

  protected parseRetryAfterMs(res: Response): number | null {
    if (res.status !== 429) return null;
    const header = res.headers?.get?.('retry-after');
    if (!header) return 2000;
    const sec = Number(header);
    return Number.isFinite(sec) && sec > 0 ? Math.min(30_000, sec * 1000) : 2000;
  }

  protected buildRejectedSubmission(
    clientOrderId: string,
    brokerSymbol: string,
    environmentMode: 'PAPER_SANDBOX' | 'LIVE',
    startedAt: number,
    reason: string,
    diagnosticPayload: Record<string, unknown> = {}
  ): ExternalOrderSubmissionResult {
    return {
      accepted: false,
      providerId: this.providerId,
      environmentMode,
      externalOrderId: null,
      clientOrderId,
      brokerSymbol,
      status: 'REJECTED',
      fsmState: 'REJECTED',
      filledQuantity: 0,
      executedPrice: null,
      latencyMs: Number((performance.now() - startedAt).toFixed(1)),
      reason: brokerConfigManager.redactSecretsFromText(reason),
      diagnosticPayload: brokerConfigManager.redactSensitivePayload(diagnosticPayload),
    };
  }

  // Optional hook for extra session checks (e.g. IBKR gateway tickle)
  protected async verifySessionHandshake(
    _creds: AdapterCredentialsHandle
  ): Promise<{ ok: boolean; detail: string } | null> {
    return null;
  }

  // Abstract provider hooks
  protected abstract doFetchAccountSnapshot(
    creds: AdapterCredentialsHandle,
    startedAt: number
  ): Promise<BrokerAccountSnapshot>;

  protected abstract doSubmitOrder(
    creds: AdapterCredentialsHandle,
    input: ExternalOrderSubmissionInput,
    mapping: BrokerSymbolMappingResult,
    startedAt: number
  ): Promise<ExternalOrderSubmissionResult>;

  protected abstract doPollOrderStatus(
    creds: AdapterCredentialsHandle,
    input: OrderStatusPollInput,
    mapping: BrokerSymbolMappingResult | null,
    startedAt: number
  ): Promise<NormalizedOrderStatusPoll>;

  protected abstract doCancelOrder(
    creds: AdapterCredentialsHandle,
    input: { externalOrderId: string; symbol?: string },
    startedAt: number
  ): Promise<ExternalOrderCancelResult>;
}
