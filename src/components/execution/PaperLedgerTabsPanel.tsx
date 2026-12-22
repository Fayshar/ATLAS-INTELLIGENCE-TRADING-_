import React from 'react';
import { Search, X } from 'lucide-react';
import type { MarketAsset, Order } from '../../types/atlas';
import type { PaperFillRecord, PaperPosition } from '../../domain/paperTradingEngine';
import { formatSignedUsd, formatUsd } from '../../lib/formatters';

export interface PaperLedgerTabsPanelProps {
  assets: MarketAsset[];
  selectedAsset: MarketAsset;
  onSelectAsset: (asset: MarketAsset) => void;
  orders: Order[];
  positions: PaperPosition[];
  workingOrders: Order[];
  fills: PaperFillRecord[];
  activeLedgerTab: 'POSITIONS' | 'WORKING' | 'FILLS';
  setActiveLedgerTab: React.Dispatch<React.SetStateAction<'POSITIONS' | 'WORKING' | 'FILLS'>>;
  ledgerSearch: string;
  setLedgerSearch: React.Dispatch<React.SetStateAction<string>>;
  busySymbol: string | null;
  setBusySymbol: React.Dispatch<React.SetStateAction<string | null>>;
  busyOrderId: string | null;
  setBusyOrderId: React.Dispatch<React.SetStateAction<string | null>>;
  onCancelWorkingOrder: (orderId: string) => Promise<void>;
  onClosePosition: (symbol: string) => Promise<void>;
  onResetPaperAccount: (mode: 'SEEDED' | 'CLEAN') => Promise<void>;
  killSwitchActive: boolean;
}

export const PaperLedgerTabsPanel: React.FC<PaperLedgerTabsPanelProps> = ({
  assets,
  selectedAsset,
  onSelectAsset,
  orders,
  positions,
  workingOrders,
  fills,
  activeLedgerTab,
  setActiveLedgerTab,
  ledgerSearch,
  setLedgerSearch,
  busySymbol,
  setBusySymbol,
  busyOrderId,
  setBusyOrderId,
  onCancelWorkingOrder,
  onClosePosition,
  onResetPaperAccount,
  killSwitchActive,
}) => {
  return (
        <div id="execution-ledger-plane" className="lg:col-span-7 space-y-4">
          <div className="p-4 atlas-glass-panel rounded-xl space-y-3">
            <div className="flex items-center justify-between flex-wrap gap-3 border-b border-slate-300/70 dark:border-slate-700/60 pb-3">
              <div className="atlas-segmented-group rounded-lg text-xs font-mono">
                {([
                  { id: 'POSITIONS', label: `Open Positions (${positions.length})` },
                  { id: 'WORKING', label: `Working Orders (${workingOrders.length})` },
                  { id: 'FILLS', label: `Fills Ledger (${Math.max(fills.length, orders.length)})` },
                ] as const).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveLedgerTab(tab.id)}
                    className={`px-3 py-1 rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      activeLedgerTab === tab.id
                        ? 'bg-blue-500/18 text-blue-200 font-semibold border border-blue-500/35'
                        : 'text-slate-400 hover:text-slate-200 border border-transparent'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2 text-[11px] font-mono">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={ledgerSearch}
                    onChange={(e) => setLedgerSearch(e.target.value)}
                    placeholder="Filter symbol, venue..."
                    aria-label="Filter paper ledger"
                    className="atlas-input pl-8 pr-2.5 py-1 rounded-lg text-slate-100 placeholder:text-slate-500 w-40"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => void onResetPaperAccount('CLEAN')}
                  className="px-2.5 py-1 rounded-lg atlas-glass-subnode text-slate-300 hover:text-slate-100 whitespace-nowrap transition-colors"
                >
                  Clean $10M Cash
                </button>
              </div>
            </div>

            {(() => {
              const lq = ledgerSearch.trim().toLowerCase();
              const filteredPositions = lq
                ? positions.filter((p) => p.symbol.toLowerCase().includes(lq))
                : positions;
              const filteredWorking = lq
                ? workingOrders.filter(
                    (w) =>
                      w.symbol.toLowerCase().includes(lq) ||
                      w.venue.toLowerCase().includes(lq) ||
                      w.id.toLowerCase().includes(lq)
                  )
                : workingOrders;
              const filteredFills = lq
                ? fills.filter(
                    (f) =>
                      f.symbol.toLowerCase().includes(lq) ||
                      f.venue.toLowerCase().includes(lq) ||
                      f.orderId.toLowerCase().includes(lq)
                  )
                : fills;

              return (
                <>
                  {/* Tab 1: Open Paper Positions */}
                  {activeLedgerTab === 'POSITIONS' && (
                    <div className="overflow-x-auto">
                      {filteredPositions.length === 0 ? (
                        <div className="py-10 text-center text-xs font-mono text-slate-400 border-t border-slate-300/70 dark:border-slate-700/60">
                          {lq
                            ? `No open positions matching "${ledgerSearch.trim()}".`
                            : 'No open paper positions. Submit an order on the left or click Reset to restore the seeded book.'}
                        </div>
                      ) : (
                        <table className="w-full text-left text-xs font-mono tabular-nums">
                          <thead>
                            <tr className="text-slate-400 border-b border-slate-300/70 dark:border-slate-700/60">
                              <th className="py-2.5 px-3.5 whitespace-nowrap">Symbol</th>
                              <th className="py-2.5 px-3.5 whitespace-nowrap">Side</th>
                              <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Qty</th>
                              <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Avg Entry</th>
                              <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Mark</th>
                              <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Unrealized P&amp;L</th>
                              <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Weight</th>
                              <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Action</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
                            {filteredPositions.map((pos) => {
                              const isLong = pos.quantity > 0;
                              const isProfit = pos.unrealizedPnlUsd >= 0;
                              return (
                                <tr
                                  key={pos.symbol}
                                  onClick={() => {
                                    const found = assets.find((a) => a.symbol === pos.symbol);
                                    if (found) onSelectAsset(found);
                                  }}
                                  className={`cursor-pointer transition-colors ${
                                    selectedAsset.symbol === pos.symbol
                                      ? 'bg-blue-500/10'
                                      : 'hover:bg-blue-500/5'
                                  }`}
                                >
                                  <td className="py-2.5 px-3.5 font-bold text-slate-100">{pos.symbol}</td>
                                  <td className="py-2.5 px-3.5">
                                    <span
                                      className={`font-bold ${
                                        isLong ? 'text-emerald-400' : 'text-rose-400'
                                      }`}
                                    >
                                      {isLong ? 'LONG' : 'SHORT'}
                                    </span>
                                  </td>
                                  <td className="py-2.5 px-3.5 text-right text-slate-200">
                                    {Math.abs(pos.quantity).toLocaleString()}
                                  </td>
                                  <td className="py-2.5 px-3.5 text-right text-slate-400">
                                    ${pos.avgEntryPrice.toLocaleString(undefined, { maximumFractionDigits: 4 })}
                                  </td>
                                  <td className="py-2.5 px-3.5 text-right text-slate-200">
                                    ${pos.markPrice.toLocaleString(undefined, { maximumFractionDigits: 4 })}
                                  </td>
                                  <td
                                    className={`py-2.5 px-3.5 text-right font-semibold ${
                                      isProfit ? 'text-emerald-400' : 'text-rose-400'
                                    }`}
                                  >
                                    {isProfit ? '+' : '-'}$
                                    {Math.abs(pos.unrealizedPnlUsd).toLocaleString(undefined, {
                                      minimumFractionDigits: 2,
                                      maximumFractionDigits: 2,
                                    })}{' '}
                                    <span className="text-[10px] opacity-80">
                                      ({isProfit ? '+' : ''}
                                      {pos.unrealizedPnlPct.toFixed(2)}%)
                                    </span>
                                  </td>
                                  <td className="py-2.5 px-3.5 text-right text-slate-300">
                                    {pos.concentrationPct.toFixed(1)}%
                                  </td>
                                  <td className="py-2.5 px-3.5 text-right" onClick={(e) => e.stopPropagation()}>
                                    <button
                                      type="button"
                                      disabled={killSwitchActive || busySymbol === pos.symbol}
                                      onClick={async () => {
                                        setBusySymbol(pos.symbol);
                                        try {
                                          await onClosePosition(pos.symbol);
                                        } finally {
                                          setBusySymbol(null);
                                        }
                                      }}
                                      className="px-2 py-1 text-[11px] rounded-md atlas-glass-subnode hover:border-rose-500/50 text-slate-300 hover:text-rose-300 whitespace-nowrap disabled:opacity-40 transition-colors"
                                    >
                                      {busySymbol === pos.symbol ? 'Closing...' : 'Flatten'}
                                    </button>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      )}
                    </div>
                  )}

                  {/* Tab 2: Resting Working Limit Orders */}
                  {activeLedgerTab === 'WORKING' && (
                    <div className="overflow-x-auto">
                      {filteredWorking.length === 0 ? (
                        <div className="py-10 text-center text-xs font-mono text-slate-400 border-t border-slate-300/70 dark:border-slate-700/60">
                          {lq
                            ? `No resting orders matching "${ledgerSearch.trim()}".`
                            : 'No passive working orders resting on book. Use "Passive 0.4%" Limit on the ticket to stage a resting order.'}
                        </div>
                      ) : (
                        <table className="w-full text-left text-xs font-mono tabular-nums">
                          <thead>
                            <tr className="text-slate-400 border-b border-slate-300/70 dark:border-slate-700/60">
                              <th className="py-2.5 px-3.5 whitespace-nowrap">Order ID</th>
                              <th className="py-2.5 px-3.5 whitespace-nowrap">Side · Type</th>
                              <th className="py-2.5 px-3.5 whitespace-nowrap">Symbol</th>
                              <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Filled / Total</th>
                              <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Limit Price</th>
                              <th className="py-2.5 px-3.5 whitespace-nowrap">Venue</th>
                              <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Action</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
                            {filteredWorking.map((wo) => (
                              <tr key={wo.id} className="hover:bg-blue-500/5 transition-colors">
                                <td className="py-2.5 px-3.5 text-slate-400 text-[11px]">{wo.id}</td>
                                <td className="py-2.5 px-3.5">
                                  <span
                                    className={`font-bold ${
                                      wo.side === 'BUY' ? 'text-emerald-400' : 'text-rose-400'
                                    }`}
                                  >
                                    {wo.side}
                                  </span>{' '}
                                  <span className="text-[10px] text-blue-300">
                                    {wo.type}
                                    {wo.slicesTotal
                                      ? ` ${wo.slicesCompleted ?? 0}/${wo.slicesTotal}`
                                      : wo.displayQuantity
                                      ? ` (${wo.displayQuantity})`
                                      : ''}
                                  </span>
                                </td>
                                <td className="py-2.5 px-3.5 font-bold text-slate-200">{wo.symbol}</td>
                                <td className="py-2.5 px-3.5 text-right text-slate-300">
                                  {wo.filledQuantity ?? 0} / {wo.quantity}
                                  {wo.status === 'PARTIALLY_FILLED' && (
                                    <span className="ml-1 text-[10px] text-blue-300">PART</span>
                                  )}
                                </td>
                                <td className="py-2.5 px-3.5 text-right text-blue-300">
                                  ${wo.price.toLocaleString()}
                                </td>
                                <td className="py-2.5 px-3.5 text-slate-400 text-[11px]">{wo.venue}</td>
                                <td className="py-2.5 px-3.5 text-right">
                                  <button
                                    type="button"
                                    disabled={busyOrderId === wo.id}
                                    onClick={async () => {
                                      setBusyOrderId(wo.id);
                                      try {
                                        await onCancelWorkingOrder(wo.id);
                                      } finally {
                                        setBusyOrderId(null);
                                      }
                                    }}
                                    className="px-2 py-1 text-[11px] rounded-md atlas-glass-subnode hover:border-rose-500/50 text-slate-300 hover:text-rose-300 inline-flex items-center gap-1 whitespace-nowrap transition-colors"
                                  >
                                    <X className="w-3 h-3" />
                                    <span>Cancel</span>
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </div>
                  )}

                  {/* Tab 3: Fills & Order Ledger */}
                  {activeLedgerTab === 'FILLS' && (
                    <div className="overflow-x-auto max-h-[340px] overflow-y-auto">
                      {filteredFills.length === 0 ? (
                        <div className="py-10 text-center text-xs font-mono text-slate-400 border-t border-slate-300/70 dark:border-slate-700/60">
                          {lq ? `No fills matching "${ledgerSearch.trim()}".` : 'No paper fills recorded yet.'}
                        </div>
                      ) : (
                        <table className="w-full text-left text-xs font-mono tabular-nums">
                          <thead>
                            <tr className="text-slate-400 border-b border-slate-300/70 dark:border-slate-700/60">
                              <th className="py-2.5 px-3.5 whitespace-nowrap">Order / Fill</th>
                              <th className="py-2.5 px-3.5 whitespace-nowrap">Side</th>
                              <th className="py-2.5 px-3.5 whitespace-nowrap">Symbol</th>
                              <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Qty</th>
                              <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Exec Price</th>
                              <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Fee ($)</th>
                              <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Realized Δ</th>
                              <th className="py-2.5 px-3.5 whitespace-nowrap">Venue</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
                            {filteredFills.map((f) => (
                              <tr key={f.fillId} className="hover:bg-blue-500/5 transition-colors">
                                <td className="py-2.5 px-3.5 text-slate-400 text-[11px]">
                                  {f.orderId} · {f.timestamp}
                                </td>
                                <td className="py-2.5 px-3.5">
                                  <span
                                    className={`font-bold ${
                                      f.side === 'BUY' ? 'text-emerald-400' : 'text-rose-400'
                                    }`}
                                  >
                                    {f.side}
                                  </span>
                                </td>
                                <td className="py-2.5 px-3.5 text-slate-200 font-bold">{f.symbol}</td>
                                <td className="py-2.5 px-3.5 text-right text-slate-300">{f.quantity}</td>
                                <td className="py-2.5 px-3.5 text-right text-slate-200">
                                  ${f.executedPrice.toLocaleString(undefined, { maximumFractionDigits: 4 })}
                                </td>
                                <td className="py-2.5 px-3.5 text-right text-blue-300">
                                  ${f.feeUsd.toFixed(2)}
                                </td>
                                <td
                                  className={`py-2.5 px-3.5 text-right font-semibold ${
                                    f.realizedPnlDeltaUsd > 0
                                      ? 'text-emerald-400'
                                      : f.realizedPnlDeltaUsd < 0
                                      ? 'text-rose-400'
                                      : 'text-slate-500'
                                  }`}
                                >
                                  {f.realizedPnlDeltaUsd === 0
                                    ? '—'
                                    : `${f.realizedPnlDeltaUsd > 0 ? '+' : '-'}$${Math.abs(
                                        f.realizedPnlDeltaUsd
                                      ).toLocaleString()}`}
                                </td>
                                <td className="py-2.5 px-3.5 text-slate-400 text-[11px]">{f.venue}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </div>
                  )}
                </>
              );
            })()}
          </div>
        </div>
  );
};
