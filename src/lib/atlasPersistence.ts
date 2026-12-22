import {
  collection,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  onSnapshot,
  query,
  where,
  orderBy,
  limit,
  serverTimestamp,
  Unsubscribe,
} from 'firebase/firestore';
import { User } from 'firebase/auth';
import { db, handleFirestoreError, logFirestoreListenerError, OperationType } from './firebase';
import { Order, AuditRecord, SystemIncident, Strategy } from '../types/atlas';

export type OperatorRole = 'OWNER' | 'TRADER' | 'RISK_OFFICER' | 'QUANT_ANALYST';

export interface FeatureFlagsMap {
  CIRCUIT_BREAKER_ENFORCED: boolean;
  AI_ASSISTED_EXECUTION: boolean;
  HFT_LOW_LATENCY_GATEWAY: boolean;
  DARK_POOL_ROUTING: boolean;
  LEDGER_REALTIME_RECONCILIATION: boolean;
  TIMESCALEDB_AUTO_COMPACTION: boolean;
}

export const DEFAULT_FEATURE_FLAGS: FeatureFlagsMap = {
  CIRCUIT_BREAKER_ENFORCED: true,
  AI_ASSISTED_EXECUTION: true,
  HFT_LOW_LATENCY_GATEWAY: true,
  DARK_POOL_ROUTING: false,
  LEDGER_REALTIME_RECONCILIATION: true,
  TIMESCALEDB_AUTO_COMPACTION: true,
};

function sanitizeId(rawId: string): string {
  const cleaned = rawId.replace(/[^a-zA-Z0-9_\-]/g, '-').slice(0, 128);
  return cleaned || `id-${Date.now()}`;
}

function truncateStr(val: string, maxLen: number): string {
  return val.length > maxLen ? val.slice(0, maxLen) : val;
}

export async function ensureUserProfile(user: User): Promise<OperatorRole> {
  const uid = sanitizeId(user.uid);
  const profilePath = `users/${uid}`;
  const privatePath = `users/${uid}/private/profile`;

  let assignedRole: OperatorRole = 'TRADER';
  try {
    const profileRef = doc(db, 'users', uid);
    let isAssignedAdmin = false;
    if (user.emailVerified) {
      if (user.email === 'fayshar0092@gmail.com') {
        isAssignedAdmin = true;
      } else {
        try {
          const adminSnap = await getDoc(doc(db, 'admins', uid));
          isAssignedAdmin = adminSnap.exists();
        } catch {
          isAssignedAdmin = false;
        }
      }
    }
    assignedRole = isAssignedAdmin ? 'OWNER' : 'TRADER';

    const snap = await getDoc(profileRef);
    if (!snap.exists()) {
      await setDoc(profileRef, {
        uid,
        displayName: truncateStr(user.displayName || 'ATLAS Operator', 100),
        role: assignedRole,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const existingRole = snap.data()?.role as OperatorRole | undefined;
      return existingRole ?? assignedRole;
    }

    if (user.email) {
      const privateRef = doc(db, 'users', uid, 'private', 'profile');
      const privSnap = await getDoc(privateRef);
      if (!privSnap.exists()) {
        await setDoc(privateRef, {
          uid,
          email: truncateStr(user.email, 254),
          updatedAt: serverTimestamp(),
        });
      }
    }

    return assignedRole;
  } catch (err) {
    const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
    const code = (err as { code?: string } | null)?.code;
    if (
      msg.includes('client is offline') ||
      msg.includes('network-request-failed') ||
      code === 'unavailable'
    ) {
      console.warn('Firestore temporarily unreachable during profile sync; continuing with verified session role.');
      return assignedRole;
    }
    handleFirestoreError(err, OperationType.WRITE, `${profilePath} | ${privatePath}`);
  }
}

export function subscribeToOrders(
  userId: string,
  onData: (orders: Order[]) => void
): Unsubscribe {
  const uid = sanitizeId(userId);
  const path = `users/${uid}/orders`;
  const q = query(collection(db, 'users', uid, 'orders'), orderBy('createdAt', 'desc'), limit(50));

  return onSnapshot(
    q,
    (snapshot) => {
      const rows: Order[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: String(data.id),
          symbol: String(data.symbol),
          side: data.side as 'BUY' | 'SELL',
          type: data.type as Order['type'],
          quantity: Number(data.quantity),
          price: Number(data.price),
          executedPrice: data.executedPrice !== undefined ? Number(data.executedPrice) : undefined,
          notional: Number(data.notional),
          status: data.status as Order['status'],
          executionMode: data.executionMode as Order['executionMode'],
          venue: String(data.venue),
          timestamp: String(data.timestamp),
          feeBps: Number(data.feeBps),
        };
      });
      onData(rows);
    },
    (error) => {
      logFirestoreListenerError(error, OperationType.LIST, path);
    }
  );
}

export async function persistOrder(userId: string, order: Order, idempotencyKey?: string): Promise<void> {
  const uid = sanitizeId(userId);
  const orderId = sanitizeId(order.id);
  const path = `users/${uid}/orders/${orderId}`;

  try {
    const payload: Record<string, unknown> = {
      id: orderId,
      ownerId: uid,
      symbol: truncateStr(order.symbol, 32),
      side: order.side,
      type: order.type,
      quantity: Number(order.quantity),
      price: Number(order.price),
      notional: Number(order.notional),
      status: order.status,
      executionMode: order.executionMode,
      venue: truncateStr(order.venue, 64),
      feeBps: Number(order.feeBps),
      timestamp: truncateStr(order.timestamp, 64),
      createdAt: serverTimestamp(),
    };
    if (order.executedPrice !== undefined) {
      payload.executedPrice = Number(order.executedPrice);
    }
    if (idempotencyKey) {
      payload.idempotencyKey = truncateStr(idempotencyKey, 128);
    }
    await setDoc(doc(db, 'users', uid, 'orders', orderId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateOrderStatus(
  userId: string,
  orderId: string,
  status: Order['status'],
  executedPrice?: number
): Promise<void> {
  const uid = sanitizeId(userId);
  const cleanOrderId = sanitizeId(orderId);
  const path = `users/${uid}/orders/${cleanOrderId}`;

  try {
    const ref = doc(db, 'users', uid, 'orders', cleanOrderId);
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    const existingStatus = snap.data()?.status as Order['status'] | undefined;
    if (
      existingStatus === status ||
      existingStatus === 'FILLED' ||
      existingStatus === 'CANCELED' ||
      existingStatus === 'REJECTED'
    ) {
      return;
    }
    const patch: Record<string, unknown> = { status };
    if (executedPrice !== undefined && Number.isFinite(executedPrice) && executedPrice > 0) {
      patch.executedPrice = Number(executedPrice);
    }
    await updateDoc(ref, patch);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export function subscribeToRiskState(
  userId: string,
  onData: (state: {
    killSwitchActive: boolean;
    dailyPnL: number;
    var99Limit?: number;
    leverageCap?: number;
    dailyLossLimit?: number;
    singleTicketLimit?: number;
    maxConcentrationPct?: number;
  } | null) => void
): Unsubscribe {
  const uid = sanitizeId(userId);
  const path = `users/${uid}/risk_state/current`;
  return onSnapshot(
    doc(db, 'users', uid, 'risk_state', 'current'),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      const d = snap.data();
      onData({
        killSwitchActive: Boolean(d.killSwitchActive),
        dailyPnL: Number(d.dailyPnL),
        var99Limit: d.var99Limit !== undefined ? Number(d.var99Limit) : undefined,
        leverageCap: d.leverageCap !== undefined ? Number(d.leverageCap) : undefined,
        dailyLossLimit: d.dailyLossLimit !== undefined ? Number(d.dailyLossLimit) : undefined,
        singleTicketLimit:
          d.singleTicketLimit !== undefined ? Number(d.singleTicketLimit) : undefined,
        maxConcentrationPct:
          d.maxConcentrationPct !== undefined ? Number(d.maxConcentrationPct) : undefined,
      });
    },
    (error) => {
      logFirestoreListenerError(error, OperationType.GET, path);
    }
  );
}

export async function persistRiskState(
  userId: string,
  state: {
    killSwitchActive: boolean;
    dailyPnL: number;
    var99Limit?: number;
    leverageCap?: number;
    dailyLossLimit?: number;
    singleTicketLimit?: number;
    maxConcentrationPct?: number;
    reason?: string;
  }
): Promise<void> {
  const uid = sanitizeId(userId);
  const path = `users/${uid}/risk_state/current`;

  try {
    const ref = doc(db, 'users', uid, 'risk_state', 'current');
    const snap = await getDoc(ref);
    const var99Limit = Math.min(5_000_000, Math.max(1000, Number(state.var99Limit ?? 75000)));
    const leverageCap = Math.min(20, Math.max(0.5, Number(state.leverageCap ?? 10)));
    const dailyLossLimit = Math.min(
      5_000_000,
      Math.max(1000, Number(state.dailyLossLimit ?? 50000))
    );
    const singleTicketLimit = Math.min(
      25_000_000,
      Math.max(10000, Number(state.singleTicketLimit ?? 2500000))
    );
    const maxConcentrationPct = Math.min(
      100,
      Math.max(5, Number(state.maxConcentrationPct ?? 45))
    );
    const basePayload = {
      ownerId: uid,
      killSwitchActive: state.killSwitchActive,
      dailyPnL: Number(state.dailyPnL.toFixed(2)),
      var99Limit,
      leverageCap,
      dailyLossLimit,
      singleTicketLimit,
      maxConcentrationPct,
      reason: truncateStr(state.reason || 'Operator state sync', 256),
      updatedAt: serverTimestamp(),
    };
    if (!snap.exists()) {
      await setDoc(ref, basePayload);
    } else {
      await updateDoc(ref, {
        killSwitchActive: basePayload.killSwitchActive,
        dailyPnL: basePayload.dailyPnL,
        var99Limit: basePayload.var99Limit,
        leverageCap: basePayload.leverageCap,
        dailyLossLimit: basePayload.dailyLossLimit,
        singleTicketLimit: basePayload.singleTicketLimit,
        maxConcentrationPct: basePayload.maxConcentrationPct,
        reason: basePayload.reason,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export function subscribeToAuditLogs(
  userId: string,
  onData: (logs: AuditRecord[]) => void
): Unsubscribe {
  const uid = sanitizeId(userId);
  const path = `users/${uid}/audit_logs`;
  const q = query(collection(db, 'users', uid, 'audit_logs'), orderBy('createdAt', 'desc'), limit(50));

  return onSnapshot(
    q,
    (snap) => {
      const rows: AuditRecord[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: String(data.id),
          timestamp: String(data.timestamp),
          actor: String(data.actor),
          action: String(data.action),
          details: String(data.details),
          plane: data.plane as AuditRecord['plane'],
          hash: String(data.hash),
        };
      });
      onData(rows);
    },
    (error) => {
      logFirestoreListenerError(error, OperationType.LIST, path);
    }
  );
}

export async function persistAuditLog(userId: string, record: AuditRecord): Promise<void> {
  const uid = sanitizeId(userId);
  const auditId = sanitizeId(record.id);
  const path = `users/${uid}/audit_logs/${auditId}`;

  try {
    await setDoc(doc(db, 'users', uid, 'audit_logs', auditId), {
      id: auditId,
      ownerId: uid,
      actor: truncateStr(record.actor, 100),
      action: truncateStr(record.action, 80),
      details: truncateStr(record.details, 500),
      plane: truncateStr(record.plane, 40),
      hash: truncateStr(record.hash, 128),
      timestamp: truncateStr(record.timestamp, 64),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export function subscribeToIncidents(
  userId: string,
  onData: (incidents: SystemIncident[]) => void
): Unsubscribe {
  const uid = sanitizeId(userId);
  const path = `users/${uid}/incidents`;
  const q = query(collection(db, 'users', uid, 'incidents'), orderBy('createdAt', 'desc'), limit(40));

  return onSnapshot(
    q,
    (snap) => {
      const rows: SystemIncident[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: String(data.id),
          plane: data.plane as SystemIncident['plane'],
          severity: data.severity as SystemIncident['severity'],
          title: String(data.title),
          message: String(data.message),
          timestamp: String(data.timestamp),
          resolved: Boolean(data.resolved),
          acknowledged: Boolean(data.acknowledged),
        };
      });
      onData(rows);
    },
    (error) => {
      logFirestoreListenerError(error, OperationType.LIST, path);
    }
  );
}

export async function persistIncident(userId: string, inc: SystemIncident): Promise<void> {
  const uid = sanitizeId(userId);
  const incId = sanitizeId(inc.id);
  const path = `users/${uid}/incidents/${incId}`;

  try {
    await setDoc(doc(db, 'users', uid, 'incidents', incId), {
      id: incId,
      ownerId: uid,
      plane: truncateStr(inc.plane, 40),
      severity: inc.severity,
      title: truncateStr(inc.title, 140),
      message: truncateStr(inc.message, 500),
      resolved: inc.resolved,
      acknowledged: inc.acknowledged,
      timestamp: truncateStr(inc.timestamp, 64),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateIncidentStatus(
  userId: string,
  incidentId: string,
  patch: { acknowledged?: boolean; resolved?: boolean }
): Promise<void> {
  const uid = sanitizeId(userId);
  const incId = sanitizeId(incidentId);
  const path = `users/${uid}/incidents/${incId}`;

  try {
    const ref = doc(db, 'users', uid, 'incidents', incId);
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    await updateDoc(ref, {
      ...patch,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export function subscribeToStrategies(
  userId: string,
  onData: (overrides: Record<string, { stage: Strategy['stage']; status: Strategy['status'] }>) => void
): Unsubscribe {
  const uid = sanitizeId(userId);
  const path = `users/${uid}/strategies`;
  const q = query(collection(db, 'users', uid, 'strategies'), limit(30));

  return onSnapshot(
    q,
    (snap) => {
      const map: Record<string, { stage: Strategy['stage']; status: Strategy['status'] }> = {};
      snap.docs.forEach((d) => {
        const data = d.data();
        map[String(data.id)] = {
          stage: data.stage as Strategy['stage'],
          status: data.status as Strategy['status'],
        };
      });
      onData(map);
    },
    (error) => {
      logFirestoreListenerError(error, OperationType.LIST, path);
    }
  );
}

export async function persistStrategyState(userId: string, strat: Strategy): Promise<void> {
  const uid = sanitizeId(userId);
  const stratId = sanitizeId(strat.id);
  const path = `users/${uid}/strategies/${stratId}`;

  try {
    const ref = doc(db, 'users', uid, 'strategies', stratId);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        id: stratId,
        ownerId: uid,
        name: truncateStr(strat.name, 120),
        stage: strat.stage,
        status: strat.status,
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        stage: strat.stage,
        status: strat.status,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export function subscribeToFeatureFlags(
  userId: string,
  onData: (flags: FeatureFlagsMap | null) => void
): Unsubscribe {
  const uid = sanitizeId(userId);
  const path = `users/${uid}/feature_flags/current`;

  return onSnapshot(
    doc(db, 'users', uid, 'feature_flags', 'current'),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      const d = snap.data();
      onData({
        CIRCUIT_BREAKER_ENFORCED: Boolean(d.CIRCUIT_BREAKER_ENFORCED),
        AI_ASSISTED_EXECUTION: Boolean(d.AI_ASSISTED_EXECUTION),
        HFT_LOW_LATENCY_GATEWAY: Boolean(d.HFT_LOW_LATENCY_GATEWAY),
        DARK_POOL_ROUTING: Boolean(d.DARK_POOL_ROUTING),
        LEDGER_REALTIME_RECONCILIATION: Boolean(d.LEDGER_REALTIME_RECONCILIATION),
        TIMESCALEDB_AUTO_COMPACTION: Boolean(d.TIMESCALEDB_AUTO_COMPACTION),
      });
    },
    (error) => {
      logFirestoreListenerError(error, OperationType.GET, path);
    }
  );
}

export async function persistFeatureFlags(
  userId: string,
  flags: FeatureFlagsMap
): Promise<void> {
  const uid = sanitizeId(userId);
  const path = `users/${uid}/feature_flags/current`;

  try {
    const ref = doc(db, 'users', uid, 'feature_flags', 'current');
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        ownerId: uid,
        ...flags,
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        ...flags,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export interface AtlasCloudTelemetryPoint {
  id: string;
  orgId: string;
  plane: string;
  metricName: string;
  value: number;
  recordedAtIso: string;
}

export interface AtlasCloudSignalRecord {
  id: string;
  orgId: string;
  symbol: string;
  direction: 'BUY' | 'SELL' | 'NEUTRAL';
  confidence: number;
}

export async function persistAtlasCloudTelemetry(
  userId: string,
  orgId: string,
  metric: {
    id: string;
    plane: string;
    metricName: string;
    value: number;
  }
): Promise<void> {
  const uid = sanitizeId(userId);
  const telemetryId = sanitizeId(metric.id);
  const safeOrgId = sanitizeId(orgId || 'ORG-ATLAS-DEFAULT');
  const path = `users/${uid}/telemetry/${telemetryId}`;
  const numericValue = Number(metric.value);
  if (!Number.isFinite(numericValue)) return;

  try {
    await setDoc(doc(db, 'users', uid, 'telemetry', telemetryId), {
      id: telemetryId,
      orgId: safeOrgId,
      ownerId: uid,
      plane: truncateStr(metric.plane || 'P2_CONTROL_PLANE', 40),
      metricName: truncateStr(metric.metricName || 'autonomy_cycle_heartbeat', 80),
      value: numericValue,
      recordedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function persistAtlasMcdeSignal(
  userId: string,
  orgId: string,
  signal: AtlasCloudSignalRecord
): Promise<void> {
  const uid = sanitizeId(userId);
  const signalId = sanitizeId(signal.id);
  const safeOrgId = sanitizeId(orgId || 'ORG-ATLAS-DEFAULT');
  const path = `users/${uid}/signals/${signalId}`;
  const clampedConfidence = Math.max(0, Math.min(100, Number(signal.confidence) || 0));

  try {
    await setDoc(doc(db, 'users', uid, 'signals', signalId), {
      id: signalId,
      orgId: safeOrgId,
      ownerId: uid,
      symbol: truncateStr(signal.symbol || 'BTC/USD', 32),
      direction:
        signal.direction === 'BUY' || signal.direction === 'SELL' ? signal.direction : 'NEUTRAL',
      confidence: Number(clampedConfidence.toFixed(2)),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export function subscribeToAtlasCloudTelemetry(
  userId: string,
  onData: (rows: AtlasCloudTelemetryPoint[]) => void
): Unsubscribe {
  const uid = sanitizeId(userId);
  const path = `users/${uid}/telemetry`;
  const q = query(
    collection(db, 'users', uid, 'telemetry'),
    orderBy('recordedAt', 'desc'),
    limit(30)
  );

  return onSnapshot(
    q,
    (snap) => {
      const rows: AtlasCloudTelemetryPoint[] = snap.docs
        .map((d) => {
          const data = d.data();
          const ts = data.recordedAt as { toDate?: () => Date } | undefined;
          const recordedAtIso =
            ts && typeof ts.toDate === 'function'
              ? ts.toDate().toISOString()
              : new Date().toISOString();
          return {
            id: String(data.id ?? d.id),
            orgId: String(data.orgId ?? 'ORG-ATLAS-DEFAULT'),
            plane: String(data.plane ?? 'P2_CONTROL_PLANE'),
            metricName: String(data.metricName ?? 'metric'),
            value: Number(data.value ?? 0),
            recordedAtIso,
          };
        })
        .sort((a, b) => b.recordedAtIso.localeCompare(a.recordedAtIso));
      onData(rows);
    },
    (error) => {
      logFirestoreListenerError(error, OperationType.LIST, path);
    }
  );
}

export interface AtlasL1CopilotFirestoreRecord {
  id: string;
  ownerId: string;
  symbol: string;
  side: 'BUY' | 'SELL';
  entryType: 'MARKET' | 'LIMIT';
  strategyId: string;
  proposedEntryPrice: number;
  stopPrice: number;
  stopDistanceAtrMultiple: number;
  takeProfitPrice: number;
  quantity: number;
  notionalUsd: number;
  frictionCostRatio: number;
  expectedGainR: number;
  compositeRankScore: number;
  dossierId: string;
  provenanceHash: string;
  status:
    | 'PENDING_OPERATOR_SIGNOFF'
    | 'APPROVED_EXECUTED'
    | 'REJECTED_BY_OPERATOR'
    | 'EXPIRED'
    | 'VETOED_RISK';
  decisionNote?: string;
  orderId?: string;
  authorizationId?: string;
  executionStatus?: string;
  updatedAtIso: string;
}

export async function persistL1CopilotProposal(
  userId: string,
  proposal: {
    proposalId: string;
    symbol: string;
    side: 'BUY' | 'SELL';
    entryType: 'MARKET' | 'LIMIT';
    strategyId: string;
    proposedEntryPrice: number;
    stopPrice: number;
    stopDistanceAtrMultiple: number;
    takeProfitPrice: number;
    quantity: number;
    notionalUsd: number;
    frictionCostRatio: number;
    expectedGainR: number;
    compositeRankScore: number;
    dossierId: string;
    provenanceHash: string;
    status: AtlasL1CopilotFirestoreRecord['status'];
    decisionNote?: string | null;
    orderId?: string | null;
    authorizationId?: string | null;
    executionStatus?: string | null;
  }
): Promise<void> {
  const uid = sanitizeId(userId);
  const propId = sanitizeId(proposal.proposalId);
  const path = `users/${uid}/copilot_proposals/${propId}`;

  const boundedAtrMult = Math.max(1.2, Number(proposal.stopDistanceAtrMultiple) || 1.2);
  const boundedFriction = Math.max(0, Math.min(0.1, Number(proposal.frictionCostRatio) || 0));

  try {
    const ref = doc(db, 'users', uid, 'copilot_proposals', propId);
    const snap = await getDoc(ref);

    const optionalFields: Record<string, unknown> = {};
    if (proposal.decisionNote && proposal.decisionNote.trim()) {
      optionalFields.decisionNote = truncateStr(proposal.decisionNote.trim(), 240);
    }
    if (proposal.orderId && proposal.orderId.trim()) {
      optionalFields.orderId = truncateStr(proposal.orderId.trim(), 128);
    }
    if (proposal.authorizationId && proposal.authorizationId.trim()) {
      optionalFields.authorizationId = truncateStr(proposal.authorizationId.trim(), 128);
    }
    if (proposal.executionStatus && proposal.executionStatus.trim()) {
      optionalFields.executionStatus = truncateStr(proposal.executionStatus.trim(), 40);
    }

    if (!snap.exists()) {
      await setDoc(ref, {
        id: propId,
        ownerId: uid,
        symbol: truncateStr(proposal.symbol, 32),
        side: proposal.side,
        entryType: proposal.entryType,
        strategyId: truncateStr(proposal.strategyId, 80),
        proposedEntryPrice: Math.max(1e-6, Number(proposal.proposedEntryPrice) || 1),
        stopPrice: Math.max(1e-6, Number(proposal.stopPrice) || 1),
        stopDistanceAtrMultiple: Number(boundedAtrMult.toFixed(3)),
        takeProfitPrice: Math.max(1e-6, Number(proposal.takeProfitPrice) || 1),
        quantity: Math.max(1e-6, Number(proposal.quantity) || 1),
        notionalUsd: Math.max(0.01, Number(proposal.notionalUsd) || 1),
        frictionCostRatio: Number(boundedFriction.toFixed(4)),
        expectedGainR: Math.max(0, Number(proposal.expectedGainR) || 0),
        compositeRankScore: Number(proposal.compositeRankScore) || 0,
        dossierId: truncateStr(proposal.dossierId || 'DOSSIER-L1', 128),
        provenanceHash: truncateStr(proposal.provenanceHash || 'HASH-L1', 128),
        status: proposal.status,
        ...optionalFields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return;
    }

    const existingData = snap.data();
    const existingStatus = String(existingData?.status ?? '');
    if (
      existingStatus === 'APPROVED_EXECUTED' ||
      existingStatus === 'REJECTED_BY_OPERATOR' ||
      existingStatus === 'EXPIRED' ||
      existingStatus === 'VETOED_RISK'
    ) {
      return;
    }
    if (existingStatus === proposal.status && existingData?.orderId === proposal.orderId) {
      return;
    }

    await updateDoc(ref, {
      entryType: proposal.entryType,
      quantity: Math.max(1e-6, Number(proposal.quantity) || 1),
      notionalUsd: Math.max(0.01, Number(proposal.notionalUsd) || 1),
      stopPrice: Math.max(1e-6, Number(proposal.stopPrice) || 1),
      stopDistanceAtrMultiple: Number(boundedAtrMult.toFixed(3)),
      takeProfitPrice: Math.max(1e-6, Number(proposal.takeProfitPrice) || 1),
      frictionCostRatio: Number(boundedFriction.toFixed(4)),
      expectedGainR: Math.max(0, Number(proposal.expectedGainR) || 0),
      compositeRankScore: Number(proposal.compositeRankScore) || 0,
      status: proposal.status,
      ...optionalFields,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export function subscribeToL1CopilotProposals(
  userId: string,
  onData: (rows: AtlasL1CopilotFirestoreRecord[]) => void
): Unsubscribe {
  const uid = sanitizeId(userId);
  const path = `users/${uid}/copilot_proposals`;
  const q = query(
    collection(db, 'users', uid, 'copilot_proposals'),
    orderBy('updatedAt', 'desc'),
    limit(30)
  );

  return onSnapshot(
    q,
    (snap) => {
      const rows: AtlasL1CopilotFirestoreRecord[] = snap.docs
        .map((d) => {
          const data = d.data();
          const ts = data.updatedAt as { toDate?: () => Date } | undefined;
          const updatedAtIso =
            ts && typeof ts.toDate === 'function'
              ? ts.toDate().toISOString()
              : new Date().toISOString();
          return {
            id: String(data.id ?? d.id),
            ownerId: String(data.ownerId ?? uid),
            symbol: String(data.symbol ?? ''),
            side: (data.side === 'SELL' ? 'SELL' : 'BUY') as 'BUY' | 'SELL',
            entryType: (data.entryType === 'MARKET' ? 'MARKET' : 'LIMIT') as 'MARKET' | 'LIMIT',
            strategyId: String(data.strategyId ?? ''),
            proposedEntryPrice: Number(data.proposedEntryPrice ?? 0),
            stopPrice: Number(data.stopPrice ?? 0),
            stopDistanceAtrMultiple: Number(data.stopDistanceAtrMultiple ?? 1.2),
            takeProfitPrice: Number(data.takeProfitPrice ?? 0),
            quantity: Number(data.quantity ?? 0),
            notionalUsd: Number(data.notionalUsd ?? 0),
            frictionCostRatio: Number(data.frictionCostRatio ?? 0),
            expectedGainR: Number(data.expectedGainR ?? 0),
            compositeRankScore: Number(data.compositeRankScore ?? 0),
            dossierId: String(data.dossierId ?? ''),
            provenanceHash: String(data.provenanceHash ?? ''),
            status: (data.status ?? 'PENDING_OPERATOR_SIGNOFF') as AtlasL1CopilotFirestoreRecord['status'],
            decisionNote: data.decisionNote ? String(data.decisionNote) : undefined,
            orderId: data.orderId ? String(data.orderId) : undefined,
            authorizationId: data.authorizationId ? String(data.authorizationId) : undefined,
            executionStatus: data.executionStatus ? String(data.executionStatus) : undefined,
            updatedAtIso,
          };
        })
        .sort((a, b) => b.updatedAtIso.localeCompare(a.updatedAtIso));
      onData(rows);
    },
    (error) => {
      logFirestoreListenerError(error, OperationType.LIST, path);
    }
  );
}

export interface PersistedAtlasNotification {
  id: string;
  category: 'TRADE' | 'INCIDENT' | 'RISK' | 'AI' | 'APP';
  severity: 'CRITICAL' | 'WARNING' | 'INFO' | 'SUCCESS';
  title: string;
  message: string;
  timestampIso: string;
  read: boolean;
  targetTab?: string;
  symbol?: string;
  incidentId?: string;
  orderId?: string;
}

export interface PersistedNotificationPrefs {
  browserPushEnabled: boolean;
  audioChimeEnabled: boolean;
  toastEnabled: boolean;
  categories: {
    TRADE: boolean;
    INCIDENT: boolean;
    RISK: boolean;
    AI: boolean;
    APP: boolean;
  };
}

export function subscribeToNotifications(
  userId: string,
  onData: (items: PersistedAtlasNotification[]) => void
): Unsubscribe {
  const uid = sanitizeId(userId);
  const path = `users/${uid}/notifications`;
  const q = query(
    collection(db, 'users', uid, 'notifications'),
    orderBy('createdAt', 'desc'),
    limit(50)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const items: PersistedAtlasNotification[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: String(data.id ?? d.id),
          category: (data.category ?? 'APP') as PersistedAtlasNotification['category'],
          severity: (data.severity ?? 'INFO') as PersistedAtlasNotification['severity'],
          title: String(data.title ?? 'Notification'),
          message: String(data.message ?? ''),
          timestampIso: String(data.timestampIso ?? new Date().toISOString()),
          read: Boolean(data.read),
          targetTab: data.targetTab ? String(data.targetTab) : undefined,
          symbol: data.symbol ? String(data.symbol) : undefined,
          incidentId: data.incidentId ? String(data.incidentId) : undefined,
          orderId: data.orderId ? String(data.orderId) : undefined,
        };
      });
      onData(items);
    },
    (error) => {
      logFirestoreListenerError(error, OperationType.LIST, path);
    }
  );
}

const VALID_NOTIFICATION_CATEGORIES = new Set<PersistedAtlasNotification['category']>([
  'TRADE',
  'INCIDENT',
  'RISK',
  'AI',
  'APP',
]);
const VALID_NOTIFICATION_SEVERITIES = new Set<PersistedAtlasNotification['severity']>([
  'CRITICAL',
  'WARNING',
  'INFO',
  'SUCCESS',
]);

export async function persistNotification(
  userId: string,
  item: PersistedAtlasNotification
): Promise<void> {
  const uid = sanitizeId(userId);
  const notifId = sanitizeId(item.id);
  const path = `users/${uid}/notifications/${notifId}`;

  try {
    const category = VALID_NOTIFICATION_CATEGORIES.has(item.category) ? item.category : 'APP';
    const severity = VALID_NOTIFICATION_SEVERITIES.has(item.severity) ? item.severity : 'INFO';
    const title = truncateStr(String(item.title ?? '').trim() || 'ATLAS Notification', 140);
    const message = truncateStr(
      String(item.message ?? '').trim() || 'Operational event recorded.',
      500
    );
    const rawTs = String(item.timestampIso ?? '').trim();
    const timestampIso = truncateStr(rawTs || new Date().toISOString(), 64);

    const payload: Record<string, unknown> = {
      id: notifId,
      ownerId: uid,
      category,
      severity,
      title,
      message,
      read: Boolean(item.read),
      timestampIso,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (typeof item.targetTab === 'string' && item.targetTab.trim()) {
      payload.targetTab = truncateStr(item.targetTab.trim(), 48);
    }
    if (typeof item.symbol === 'string' && item.symbol.trim()) {
      payload.symbol = truncateStr(item.symbol.trim(), 32);
    }
    if (typeof item.incidentId === 'string' && item.incidentId.trim()) {
      payload.incidentId = truncateStr(item.incidentId.trim(), 128);
    }
    if (typeof item.orderId === 'string' && item.orderId.trim()) {
      payload.orderId = truncateStr(item.orderId.trim(), 128);
    }

    await setDoc(doc(db, 'users', uid, 'notifications', notifId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function markNotificationReadInFirestore(
  userId: string,
  notifId: string,
  read: boolean
): Promise<void> {
  const uid = sanitizeId(userId);
  const id = sanitizeId(notifId);
  const path = `users/${uid}/notifications/${id}`;

  try {
    await updateDoc(doc(db, 'users', uid, 'notifications', id), {
      read: Boolean(read),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    const code = (err as { code?: string } | null)?.code;
    const message = err instanceof Error ? err.message : String(err);
    if (code === 'not-found' || message.includes('No document to update')) {
      return;
    }
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export function subscribeToNotificationPrefs(
  userId: string,
  onData: (prefs: PersistedNotificationPrefs | null) => void
): Unsubscribe {
  const uid = sanitizeId(userId);
  const path = `users/${uid}/notification_prefs/current`;
  return onSnapshot(
    doc(db, 'users', uid, 'notification_prefs', 'current'),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      const data = snap.data();
      onData({
        browserPushEnabled: Boolean(data.browserPushEnabled),
        audioChimeEnabled: Boolean(data.audioChimeEnabled),
        toastEnabled: Boolean(data.toastEnabled),
        categories: {
          TRADE: data.catTrade !== false,
          INCIDENT: data.catIncident !== false,
          RISK: data.catRisk !== false,
          AI: data.catAi !== false,
          APP: data.catApp !== false,
        },
      });
    },
    (error) => {
      logFirestoreListenerError(error, OperationType.GET, path);
    }
  );
}

export async function persistNotificationPrefs(
  userId: string,
  prefs: PersistedNotificationPrefs
): Promise<void> {
  const uid = sanitizeId(userId);
  const path = `users/${uid}/notification_prefs/current`;
  try {
    await setDoc(doc(db, 'users', uid, 'notification_prefs', 'current'), {
      ownerId: uid,
      browserPushEnabled: Boolean(prefs.browserPushEnabled),
      audioChimeEnabled: Boolean(prefs.audioChimeEnabled),
      toastEnabled: Boolean(prefs.toastEnabled),
      catTrade: Boolean(prefs.categories.TRADE),
      catIncident: Boolean(prefs.categories.INCIDENT),
      catRisk: Boolean(prefs.categories.RISK),
      catAi: Boolean(prefs.categories.AI),
      catApp: Boolean(prefs.categories.APP),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}


