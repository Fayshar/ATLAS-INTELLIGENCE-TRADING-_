// Extracted shared types and bounded ring/buffer constants for AtlasRuntime

import type express from 'express';
import type { PaperFillRecord } from '../../domain/paperTradingEngine.ts';
import type { AuthenticatedPrincipal } from '../../lib/serverAuth.ts';

export type AuthedRequest = express.Request & { principal?: AuthenticatedPrincipal };

export const DEFAULT_SEEDED_FILLS: PaperFillRecord[] = [];

export const MAX_IDEMPOTENCY_ENTRIES = 500;
export const MAX_AUDIT_LEDGER = 250;
export const MAX_EVENT_LOG = 400;
export const MAX_AUTH_HISTORY = 40;
export const MAX_DECISIONS_HISTORY = 120;
export const MAX_EXECUTION_EVENTS = 200;
export const MAX_PROCESSED_EVENT_IDS = 1500;

export interface WsTicketRecord {
  ticket: string;
  principal: AuthenticatedPrincipal;
  expiresAtMs: number;
}

export interface AtlasRuntimeOptions {
  rootDir: string;
  stateFilePath?: string;
}
