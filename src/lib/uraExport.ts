// Infrastructure Layer — Zero-Dependency PDF-1.4 & CSV Export Builder for URA Tax Ledger

import {
  type UraLedgerEntry,
  type UraLedgerSummary,
  serializeUraLedgerCsv,
} from '../domain/uraTaxLedger.ts';

function escapePdfText(input: string): string {
  return input
    .replace(/[^\x20-\x7E]/g, '?')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

/**
 * Builds a valid single-page or multi-line PDF-1.4 document with clean URA tax schedule rows.
 * Zero external runtime dependencies; deterministic ASCII Helvetica text stream.
 */
export function buildUraLedgerPdfBuffer(params: {
  summary: UraLedgerSummary;
  entries: UraLedgerEntry[];
  ownerEmail: string;
}): Buffer {
  const { summary, entries, ownerEmail } = params;
  const lines: string[] = [
    'ATLAS COMMAND CENTRE - UGANDA REVENUE AUTHORITY (URA) TAX LEDGER',
    `Account Owner: ${ownerEmail}  |  Generated EAT (UTC+3): ${summary.generatedAtEatIso}`,
    `Tax Year (EAT): ${summary.taxYearEat}  |  USD/UGX Rate: ${summary.fxUsdUgxRate.toLocaleString('en-US')}`,
    `Entries: ${summary.entryCount}  |  Gross PnL USD: ${summary.totalGrossRealizedPnlUsd.toFixed(2)}  |  Fees USD: ${summary.totalCommissionUsd.toFixed(2)}`,
    `Net Realized PnL USD: ${summary.totalNetRealizedPnlUsd.toFixed(2)}  |  Net Realized PnL UGX: ${summary.totalNetRealizedPnlUgx.toLocaleString('en-US')}`,
    `Estimated Taxable Gain UGX: ${summary.estimatedTaxableGainUgx.toLocaleString('en-US')}`,
    `Ledger SHA-256 Digest: ${summary.digestSha256}`,
    '----------------------------------------------------------------------------------------------------',
    'DATE (EAT)   SYMBOL      SIDE   QTY         NOTIONAL USD   NET USD      NET UGX        VENUE',
    '----------------------------------------------------------------------------------------------------',
  ];

  const maxRows = 38;
  for (const e of entries.slice(0, maxRows)) {
    const row = [
      e.eatDateStr.padEnd(11),
      e.symbol.slice(0, 10).padEnd(11),
      e.side.padEnd(5),
      String(e.quantity).slice(0, 10).padStart(10),
      e.notionalUsd.toFixed(2).padStart(13),
      e.netRealizedPnlUsd.toFixed(2).padStart(10),
      String(e.netRealizedPnlUgx).padStart(13),
      `  ${e.venue.slice(0, 14)}`,
    ].join(' ');
    lines.push(row);
  }
  if (entries.length > maxRows) {
    lines.push(`... (${entries.length - maxRows} additional ledger entries available in CSV export)`);
  }

  const streamOps: string[] = ['BT', '/F1 8.5 Tf', '36 756 Td', '13 TL'];
  lines.forEach((line, idx) => {
    const escaped = escapePdfText(line);
    if (idx === 0) {
      streamOps.push(`(${escaped}) Tj`);
    } else {
      streamOps.push(`T* (${escaped}) Tj`);
    }
  });
  streamOps.push('ET');
  const streamContent = streamOps.join('\n');

  const objects: string[] = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n',
    `4 0 obj\n<< /Length ${Buffer.byteLength(streamContent, 'utf8')} >>\nstream\n${streamContent}\nendstream\nendobj\n`,
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>\nendobj\n',
  ];

  const header = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n';
  let offset = Buffer.byteLength(header, 'latin1');
  const xrefOffsets: number[] = [0];
  let body = '';
  for (const obj of objects) {
    xrefOffsets.push(offset);
    body += obj;
    offset += Buffer.byteLength(obj, 'utf8');
  }

  const xrefStart = offset;
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < xrefOffsets.length; i += 1) {
    xref += `${String(xrefOffsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;

  return Buffer.concat([
    Buffer.from(header, 'latin1'),
    Buffer.from(body, 'utf8'),
    Buffer.from(xref + trailer, 'utf8'),
  ]);
}

export function buildUraLedgerCsvString(entries: UraLedgerEntry[]): string {
  return serializeUraLedgerCsv(entries);
}
