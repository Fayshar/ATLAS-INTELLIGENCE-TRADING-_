import fs from 'fs';
import path from 'path';
import { resolveStateFilePath } from '../../lib/durableServerStore.ts';

export type LedgerArchiveRecordKind =
  | 'DECISION'
  | 'FILL'
  | 'DAILY_EQUITY_SNAPSHOT'
  | 'EXCURSION'
  | 'EVENT'
  | 'AUFLCGE_JOURNAL'
  | 'RECONCILIATION_SNAPSHOT';

export interface LedgerArchiveRecord {
  archiveSchemaVersion: '1.0';
  kind: LedgerArchiveRecordKind;
  recordedAtUtc: string;
  recordedAtEat: string;
  payload: Record<string, unknown>;
}

export function resolveLedgerArchivePath(stateFilePath?: string): string {
  const baseStateFile = resolveStateFilePath(stateFilePath);
  const baseDir = path.dirname(path.resolve(baseStateFile));
  const target = path.resolve(baseDir, 'ledger-archive.jsonl');
  if (!target.startsWith(baseDir + path.sep) && target !== path.join(baseDir, 'ledger-archive.jsonl')) {
    throw new Error('Unsafe ledger archive path resolution');
  }
  return target;
}

export function appendLedgerArchiveRecord(
  record: Omit<LedgerArchiveRecord, 'archiveSchemaVersion'>,
  stateFilePath?: string
): void {
  try {
    const archivePath = resolveLedgerArchivePath(stateFilePath);
    const dir = path.dirname(archivePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const line: LedgerArchiveRecord = {
      archiveSchemaVersion: '1.0',
      ...record,
    };
    fs.appendFileSync(archivePath, `${JSON.stringify(line)}\n`, {
      encoding: 'utf8',
      mode: 0o600,
    });
  } catch (err) {
    console.warn('Failed to append ledger archive record:', err);
  }
}

export function readLedgerArchiveSummary(stateFilePath?: string): {
  archivePath: string;
  exists: boolean;
  totalRecords: number;
  countsByKind: Record<LedgerArchiveRecordKind, number>;
  recentRecords: LedgerArchiveRecord[];
} {
  const archivePath = resolveLedgerArchivePath(stateFilePath);
  const countsByKind: Record<LedgerArchiveRecordKind, number> = {
    DECISION: 0,
    FILL: 0,
    DAILY_EQUITY_SNAPSHOT: 0,
    EXCURSION: 0,
    EVENT: 0,
    AUFLCGE_JOURNAL: 0,
    RECONCILIATION_SNAPSHOT: 0,
  };
  if (!fs.existsSync(archivePath)) {
    return {
      archivePath,
      exists: false,
      totalRecords: 0,
      countsByKind,
      recentRecords: [],
    };
  }
  try {
    const raw = fs.readFileSync(archivePath, 'utf8');
    const lines = raw.split('\n').filter((l) => l.trim().length > 0);
    const parsed: LedgerArchiveRecord[] = [];
    for (const line of lines) {
      try {
        const rec = JSON.parse(line) as LedgerArchiveRecord;
        if (rec && rec.kind in countsByKind) {
          countsByKind[rec.kind] += 1;
        }
        parsed.push(rec);
      } catch {
        // Ignore malformed tail line
      }
    }
    return {
      archivePath,
      exists: true,
      totalRecords: parsed.length,
      countsByKind,
      recentRecords: parsed.slice(-50).reverse(),
    };
  } catch {
    return {
      archivePath,
      exists: true,
      totalRecords: 0,
      countsByKind,
      recentRecords: [],
    };
  }
}
