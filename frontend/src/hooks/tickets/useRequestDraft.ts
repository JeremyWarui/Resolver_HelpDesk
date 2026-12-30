import { useState } from 'react';
import { useCatalog } from '@/hooks/useCatalogue';
import { missing, moveIssue, newTrade, type Gap, type IssueDraft, type TradeDraft } from '@/components/shared/request/draft';
import type { Problem } from '@/components/shared/request/IssuePicker';

/** The request being written: its kinds of work, and what still stops it going. `startCode` is the kind of work it opens on. */
export function useRequestDraft(startCode?: string) {
  const catalog = useCatalog().data ?? [];
  const [trades, setTrades] = useState<TradeDraft[]>([]);
  const [picked, setPicked] = useState<number | null>(null);
  const [gap, setGap] = useState<Gap | null>(null);

  // The kind of work it opens on is added once the catalogue has it.
  const [waitingFor, setWaitingFor] = useState(startCode ?? null);
  const startTrade = waitingFor ? catalog.find((t) => t.code === waitingFor) : undefined;
  if (startTrade) {
    setWaitingFor(null);
    setTrades([newTrade(startTrade.id)]);
    setPicked(startTrade.id);
  }

  /** Every problem, of every kind of work: the issue search reaches across them. */
  const problems: Problem[] = catalog.flatMap((t) =>
    t.items.map((item) => ({ ...item, tradeId: t.id, tradeName: t.name, tradeCode: t.code })));

  /** Any change clears the gap; the next check looks again. */
  const change = (next: TradeDraft[]) => {
    setTrades(next);
    setGap(null);
  };

  const add = (tradeId: number) => {
    change(trades.some((t) => t.tradeId === tradeId) ? trades : [...trades, newTrade(tradeId)]);
    setPicked(tradeId);
  };
  const update = (draft: TradeDraft) => change(trades.map((t) => (t.tradeId === draft.tradeId ? draft : t)));
  const remove = (tradeId: number) => {
    change(trades.filter((t) => t.tradeId !== tradeId));
    if (picked === tradeId) setPicked(null);
  };
  /** Moves an issue to the kind of work its problem belongs to. */
  const move = (from: number, blockKey: number, issue: IssueDraft, to: number) => {
    change(moveIssue(trades, from, blockKey, issue, to));
    setPicked(to);
  };
  const clear = () => {
    change([]);
    setPicked(null);
  };

  /** Whether the request can go. If not, the section with the first gap is opened and shown. */
  const check = (): boolean => {
    const found = missing(trades, (itemId) => problems.find((p) => p.id === itemId)?.asks_description ?? false);
    setGap(found);
    if (!found) return true;
    setPicked(found.tradeId);
    setTrades(trades.map((t) => (t.tradeId === found.tradeId ? { ...t, open: true } : t)));
    return false;
  };

  return {
    catalog, problems, trades, gap,
    /** The kind of work a phone shows; a computer shows them all. */
    shown: picked ?? trades[0]?.tradeId ?? null,
    add, update, remove, move, clear, check,
  };
}

export type RequestDraft = ReturnType<typeof useRequestDraft>;
