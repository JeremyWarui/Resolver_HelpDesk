// Raising a job card: one or more jobs, each built in two steps, then the card.
//
// A job is the trade, the facility and the fault (step 1), then where in the
// facility, a description and any photos (step 2). Step 3 is the card: every
// job so far, a way to add another or copy one to another room, the contact
// number once, and submit. Each job becomes its own ticket on the server, so
// it routes, is assigned and is tracked exactly as one raised alone.
//
// Trade and priority are derived server-side: the requester grades nothing
// and routes nothing. The type tiles only narrow the facility list.

import { useState, useMemo, useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useTicketInvalidate } from '@/hooks/tickets/useTicketDetail';
import { toast } from 'sonner';
import {
  ChevronLeft, ChevronRight, Check, Loader2, CheckCircle2, MapPin, Phone,
  Plus, Copy, Pencil, Trash2, Info,
  type LucideIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { AttachmentUploader } from '@/components/shared/ticket/AttachmentUploader';
import { Separator } from '@/components/ui/separator';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { useAuthStore } from '@/stores/authStore';
import { createJobCard, uploadAttachments } from '@/lib/api/tickets';
import { useCatalog, useCampusFacilities } from '@/hooks/useCatalogue';
import type { CatalogItem, CatalogTrade } from '@/lib/api/catalogue';
import type { CreatedJobCard } from '@/types';
import { TradeBadge } from '@/components/shared/ticket/TradeBadge';
import {
  FACILITY_TILES,
  FACILITY_TYPE_CODES,
  type FacilityTypeValue,
} from '@/constants/catalogue';

// ── Types ─────────────────────────────────────────────────────────────────────

/** Pre-fill: opens the wizard on this trade rather than the trade tiles. The
 *  service item is always chosen here, in step 1 — the requester's catalogue
 *  cards name a trade and stop there. */
export interface TicketQuickStart {
  tradeCode?: string;
}

interface TicketCreationWizardProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess?: () => void;
  quickStart?: TicketQuickStart;
}

type Step = 1 | 2 | 3;
type SubStep = 'trade' | 'item';

/** One job on the card, as the requester built it. */
interface DraftJob {
  key: number;
  trade: CatalogTrade;
  item: CatalogItem;
  typeCode: FacilityTypeValue;
  facilityId: number;
  facilityName: string;
  detail: string;
  description: string;
  files: File[];
}

const STEP_LABELS: Record<Step, string> = {
  1: 'Choose service',
  2: 'Provide details',
  3: 'Job card',
};

// ── Sub-components ─────────────────────────────────────────────────────────────

function StepIndicator({ current }: { current: Step }) {
  return (
    <div className="flex items-center gap-2">
      {([1, 2, 3] as Step[]).map((s) => (
        <div key={s} className="flex items-center gap-2">
          <div className={cn(
            'flex items-center justify-center h-7 w-7 rounded-full border-2 text-xs font-semibold transition-all',
            s < current  ? 'border-primary bg-primary text-primary-foreground'
            : s === current ? 'border-primary text-primary bg-primary/10'
            : 'border-muted-foreground/30 text-muted-foreground/50',
          )}>
            {s < current ? <Check className="h-3.5 w-3.5" /> : s}
          </div>
          <span className={cn('text-xs font-medium hidden sm:inline', s === current ? 'text-foreground' : 'text-muted-foreground')}>
            {STEP_LABELS[s]}
          </span>
          {s < 3 && <div className={`h-px w-6 ${s < current ? 'bg-primary' : 'bg-border'}`} />}
        </div>
      ))}
    </div>
  );
}

function OptionCard({ selected, onClick, title }: {
  selected: boolean; onClick: () => void; title: string;
}) {
  return (
    <button type="button" onClick={onClick} className={cn(
      'w-full text-left rounded-lg border p-3 transition-colors',
      selected ? 'border-primary bg-primary/5 ring-1 ring-primary' : 'border-border hover:border-primary/40 hover:bg-muted/40',
    )}>
      <p className="text-sm font-medium truncate">{title}</p>
    </button>
  );
}

/** The one-row icon tile picker for facility types. Generic in the key so
 *  the tiles keep their narrow code type. */
function TileRow<K extends string>({ items, selected, onSelect, columns }: {
  items: { key: K; label: string; Icon: LucideIcon }[];
  selected: string | null;
  onSelect: (key: K) => void;
  columns: string;
}) {
  return (
    <div className={cn('grid gap-2', columns)}>
      {items.map(({ key, label, Icon }) => (
        <button
          key={key}
          type="button"
          onClick={() => onSelect(key)}
          className={cn(
            'flex flex-col items-center gap-1 rounded-md border px-1 py-2.5 text-center transition-colors',
            selected === key ? 'border-primary bg-primary/10' : 'border-border bg-background hover:bg-muted/50',
          )}
        >
          <Icon className={cn('h-5 w-5', selected === key ? 'text-primary' : 'text-muted-foreground')} />
          <span className={cn('text-[10px] leading-tight', selected === key ? 'font-medium text-primary' : 'text-muted-foreground')}>
            {label}
          </span>
        </button>
      ))}
    </div>
  );
}

/** A small uppercase heading over one part of a form, as "Where is it?" was. */
function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
      {children}
    </p>
  );
}

// ── Main component ─────────────────────────────────────────────────────────────

export function TicketCreationWizard({ isOpen, onOpenChange, onSuccess, quickStart }: TicketCreationWizardProps) {
  const storeUser = useAuthStore((s) => s.user);
  const campusId = storeUser?.home_campus_id ?? null;
  const queryClient = useQueryClient();
  const invalidate = useTicketInvalidate();

  // The job being built
  const [step, setStep]                     = useState<Step>(1);
  const [subStep, setSubStep]               = useState<SubStep>(
    quickStart?.tradeCode ? 'item' : 'trade');
  const [trade, setTrade]                   = useState<CatalogTrade | null>(null);
  const [item, setItem]                     = useState<CatalogItem | null>(null);
  const [description, setDescription]       = useState('');
  const [attachments, setAttachments]       = useState<File[]>([]);
  const [typeCode, setTypeCode]             = useState<FacilityTypeValue | null>(null);
  const [facilityId, setFacilityId]         = useState<number | null>(null);
  const [locationDetail, setLocationDetail] = useState('');
  // The card
  const [jobs, setJobs]                     = useState<DraftJob[]>([]);
  const [editing, setEditing]               = useState<number | null>(null);
  const [nextKey, setNextKey]               = useState(1);
  const [contactPhone, setContactPhone]     = useState('');
  const [submitting, setSubmitting]         = useState<false | 'creating' | 'uploading'>(false);
  const [submitted, setSubmitted]           = useState<CreatedJobCard | null>(null);

  // Data — two queries for the whole wizard. Facilities come back once for the
  // campus and are grouped here, so clicking through the tiles costs nothing.
  const { data: trades = [], isLoading: loading } = useCatalog();
  const { data: facilities = [] } = useCampusFacilities(campusId);

  const tile = typeCode ? FACILITY_TILES[typeCode] : null;

  /** The types this campus has something registered under. A type with no
   *  facility here has nothing to raise a ticket against. */
  const tiles = useMemo(() => {
    const withFacilities = new Set(facilities.map((f) => f.facility_type_code));
    return FACILITY_TYPE_CODES
      .filter((code) => withFacilities.has(code))
      .map((code) => ({ key: code, label: FACILITY_TILES[code].label, Icon: FACILITY_TILES[code].Icon }));
  }, [facilities]);

  const choices = useMemo(
    () => facilities.filter((f) => f.facility_type_code === typeCode),
    [facilities, typeCode],
  );

  /** The card's jobs, grouped by facility in the order each first appears. */
  const groups = useMemo(() => {
    const byFacility = new Map<number, { name: string; type: string; rows: { job: DraftJob; index: number }[] }>();
    jobs.forEach((job, index) => {
      const group = byFacility.get(job.facilityId)
        ?? { name: job.facilityName, type: FACILITY_TILES[job.typeCode].label, rows: [] };
      group.rows.push({ job, index });
      byFacility.set(job.facilityId, group);
    });
    return [...byFacility.values()];
  }, [jobs]);

  const tradeCount = useMemo(() => new Set(jobs.map((j) => j.trade.code)).size, [jobs]);

  // ── State sync during render (adjust-during-render pattern) ──────────────────

  const [prevIsOpen, setPrevIsOpen]         = useState(isOpen);
  const [prevQuickTrade, setPrevQuickTrade] = useState(quickStart?.tradeCode);

  // Reset when the dialog opens or the pre-filled trade changes
  if (prevIsOpen !== isOpen || prevQuickTrade !== quickStart?.tradeCode) {
    setPrevIsOpen(isOpen);
    setPrevQuickTrade(quickStart?.tradeCode);
    if (isOpen) {
      setStep(1);
      setSubStep(quickStart?.tradeCode ? 'item' : 'trade');
      setTrade(null); // resolved below, once the catalogue loads
      setItem(null);
      setDescription('');
      setAttachments([]);
      setTypeCode(null);
      setFacilityId(null);
      setLocationDetail('');
      setJobs([]);
      setEditing(null);
      setContactPhone('');
      setSubmitted(null);
    }
  }

  // Invalidate the catalogue cache on open
  useEffect(() => {
    if (isOpen) queryClient.invalidateQueries({ queryKey: ['catalog'] });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, quickStart?.tradeCode]);

  /**
   * Resolve the pre-filled trade as soon as the catalogue can answer for it.
   *
   * Gated on the trade still being unset, never on the catalogue's identity:
   * `useQuery` returns the same array on every render once it is cached, so a
   * reference check fires only on a refetch and leaves the item list empty.
   *
   * `subStep` is the guard against re-resolving: stepping back to the trade
   * tiles clears it, and this must not immediately undo that. `jobs` is the
   * other: once the card has a job, the next one starts from the last trade.
   */
  if (isOpen && !trade && subStep === 'item' && quickStart?.tradeCode && trades.length > 0 && jobs.length === 0) {
    const found = trades.find((t) => t.code === quickStart.tradeCode);
    if (found) setTrade(found);
  }

  // Picking a trade swaps the list under the pressed button; focus moves to
  // the first thing still to choose — the facility, or the fault when the
  // facility came over from the last job.
  const bodyRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (isOpen && step === 1) bodyRef.current?.querySelector<HTMLElement>('[data-options] button')?.focus();
  }, [isOpen, step, subStep, trades.length]);

  function pickType(code: FacilityTypeValue) {
    setTypeCode(code);
    setFacilityId(null);
  }

  const canAdvance = useMemo(() => {
    if (step === 1) return subStep === 'item' && item != null && facilityId != null;
    if (step === 2) return description.trim().length >= 3 && locationDetail.trim().length > 0;
    return jobs.length > 0;
  }, [step, subStep, item, facilityId, description, locationDetail, jobs.length]);

  /** Put the job being built onto the card, or back in its place when edited. */
  function commitJob() {
    if (!trade || !item || !typeCode || facilityId == null) return;
    const job: DraftJob = {
      key: editing != null ? jobs[editing].key : nextKey,
      trade,
      item,
      typeCode,
      facilityId,
      facilityName: facilities.find((f) => f.id === facilityId)?.name ?? `#${facilityId}`,
      detail: locationDetail.trim(),
      description: description.trim(),
      files: attachments,
    };
    if (editing != null) {
      setJobs((all) => all.map((j, i) => (i === editing ? job : j)));
    } else {
      setJobs((all) => [...all, job]);
      setNextKey((k) => k + 1);
    }
    setEditing(null);
    setStep(3);
  }

  /** Load a job from the card into the form. */
  function loadJob(job: DraftJob) {
    setTrade(job.trade);
    setItem(job.item);
    setSubStep('item');
    setTypeCode(job.typeCode);
    setFacilityId(job.facilityId);
    setLocationDetail(job.detail);
    setDescription(job.description);
    setAttachments(job.files);
  }

  function editJob(index: number) {
    loadJob(jobs[index]);
    setEditing(index);
    setStep(2);
  }

  /** The same fault somewhere else in the facility: only the room is asked again. */
  function sameIssueAnotherRoom(index: number) {
    loadJob(jobs[index]);
    setLocationDetail('');
    setAttachments([]);
    setEditing(null);
    setStep(2);
  }

  function removeJob(index: number) {
    const remaining = jobs.filter((_, i) => i !== index);
    setJobs(remaining);
    if (remaining.length === 0) startAnotherJob();
  }

  /** A fresh job that keeps the last trade and facility, since most cards cover one building. */
  function startAnotherJob() {
    setItem(null);
    setLocationDetail('');
    setDescription('');
    setAttachments([]);
    setEditing(null);
    setSubStep(trade ? 'item' : 'trade');
    setStep(1);
  }

  async function handleSubmit() {
    if (jobs.length === 0) return;
    setSubmitting('creating');
    try {
      const result = await createJobCard({
        jobs: jobs.map((j) => ({
          service_item: j.item.id,
          description: j.description,
          location: { facility: j.facilityId, detail: j.detail },
        })),
        ...(contactPhone.trim() ? { contact_phone: contactPhone.trim() } : {}),
      });

      // Attachments go up after the tickets exist — the endpoint is
      // /tickets/<id>/attachments/, so there is no id to post to until now.
      const withFiles = jobs
        .map((j, i) => ({ files: j.files, created: result.jobs[i] }))
        .filter(({ files, created }) => files.length > 0 && created);
      const failed: string[] = [];
      if (withFiles.length > 0) {
        setSubmitting('uploading');
        for (const { files, created } of withFiles) {
          try {
            await uploadAttachments(created.id, files);
          } catch {
            failed.push(created.ticket_no);
          }
        }
      }

      if (failed.length > 0) {
        // The card was created; only some files failed. Reporting a failed
        // submission here would send the user back to raise duplicates.
        toast.warning(
          `Job card ${result.card_no} created, but the attachments on ${failed.join(', ')} ` +
          `could not be uploaded. You can add them from each ticket.`,
        );
      } else {
        toast.success(`Job card ${result.card_no} created`);
      }
      invalidate();
      setSubmitted(result);
      onSuccess?.();
    } catch {
      toast.error('Failed to submit the job card. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  function handleOpenChange(open: boolean) {
    if (!open) setSubmitted(null);
    onOpenChange(open);
  }

  function goBackToTrades() {
    setSubStep('trade');
    setTrade(null);
    setItem(null);
  }

  // ── Render ─────────────────────────────────────────────────────────────────

  const jobNumber = editing != null ? editing + 1 : jobs.length + 1;

  return (
    <Dialog open={isOpen} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-[680px] w-full flex flex-col p-4 sm:p-6 gap-0 max-h-[90dvh]">
        <DialogHeader className="pb-4 border-b flex-shrink-0 pr-10">
          <div className="flex items-center justify-between gap-4">
            <DialogTitle className="text-base font-semibold">New Request</DialogTitle>
            {!submitted && <StepIndicator current={step} />}
          </div>
          <DialogDescription>
            Report maintenance issues — pick the trade, where it is and what is wrong. Add as many jobs as you need to one job card.
          </DialogDescription>
        </DialogHeader>

        <div ref={bodyRef} className="flex-1 min-h-0 overflow-y-auto">
          <div className="py-5 space-y-4">

            {/* Success */}
            {submitted && (
              <div className="flex flex-col items-center justify-center py-12 text-center space-y-3">
                <CheckCircle2 className="h-12 w-12 text-green-500" />
                <h3 className="text-base font-semibold">Request submitted</h3>
                <p className="text-sm text-muted-foreground max-w-sm">
                  Job card <span className="font-medium text-foreground">{submitted.card_no}</span> has
                  {' '}{submitted.jobs.length === 1 ? '1 job' : `${submitted.jobs.length} jobs`}. Each is routed to the
                  maintenance team at your campus and tracked on its own.
                </p>
                <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>Close</Button>
              </div>
            )}

            {/* Which job this is, while the card has others */}
            {!submitted && step !== 3 && jobs.length > 0 && (
              <div className="flex items-center justify-between gap-3 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-xs">
                <span>
                  <span className="font-semibold">{editing != null ? `Editing job ${jobNumber}` : `Adding job ${jobNumber}`}</span>
                  {' · '}{jobs.length === 1 ? '1 job' : `${jobs.length} jobs`} on this card
                </span>
                <Button type="button" variant="link" size="sm" className="h-auto p-0 text-xs" onClick={() => { setEditing(null); setStep(3); }}>
                  View job card
                </Button>
              </div>
            )}

            {/* ── Step 1: trade, then facility, then the fault ── */}
            {!submitted && step === 1 && (
              <div className="space-y-4">

                {/* The chosen trade, with the way back to the others */}
                {subStep === 'item' && trade && (
                  <div className="flex items-center gap-3 rounded-lg border bg-muted/30 px-3 py-2.5">
                    <TradeBadge code={trade.code} />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs text-muted-foreground">Kind of work</p>
                      <p className="text-sm font-semibold truncate">{trade.name}</p>
                    </div>
                    <Button type="button" variant="ghost" size="sm" className="text-xs h-auto py-1" onClick={goBackToTrades}>
                      Change
                    </Button>
                  </div>
                )}

                {/* Trade selection */}
                {subStep === 'trade' && (
                  <>
                    <p className="text-sm text-muted-foreground">What kind of work does this need?</p>
                    {loading ? (
                      <div className="grid gap-2 sm:grid-cols-2">
                        {[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-[72px] w-full rounded-lg" />)}
                      </div>
                    ) : trades.length === 0 ? (
                      <p className="text-sm text-muted-foreground italic">No maintenance trades are available at your campus.</p>
                    ) : (
                      <div className="grid gap-2 sm:grid-cols-2" data-options>
                        {trades.map((t) => (
                          <button
                            key={t.code}
                            type="button"
                            aria-label={t.name}
                            aria-describedby={`tcw-trade-${t.code}`}
                            onClick={() => {
                              if (t.code !== trade?.code) setItem(null);
                              setTrade(t);
                              setSubStep('item');
                            }}
                            className="flex items-center gap-3 rounded-lg border bg-background p-3 text-left transition-colors hover:border-primary/40 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            <TradeBadge code={t.code} />
                            <span className="min-w-0 flex-1">
                              <span className="block text-sm font-semibold">{t.name}</span>
                              <span id={`tcw-trade-${t.code}`} className="block text-xs text-muted-foreground line-clamp-2">
                                {t.items.slice(0, 3).map((i) => i.name).join(', ')}
                                {t.items.length > 3 && '…'}
                              </span>
                            </span>
                            <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                          </button>
                        ))}
                      </div>
                    )}
                  </>
                )}

                {/* Facility — always asked, before the fault */}
                {subStep === 'item' && (
                  <div className="rounded-lg border border-border/70 bg-muted/30 p-4">
                    <div className="mb-3">
                      <SectionLabel>
                        <MapPin className="h-3.5 w-3.5" aria-hidden />
                        Which facility? <span className="text-destructive">*</span>
                      </SectionLabel>
                    </div>

                    <div {...(facilityId == null ? { 'data-options': true } : {})}>
                      <TileRow
                        columns="grid-cols-3 sm:grid-cols-6"
                        selected={typeCode}
                        onSelect={pickType}
                        items={tiles}
                      />
                    </div>

                    {!tile && (
                      <p className="mt-4 text-center text-xs text-muted-foreground">Select a facility type above to continue</p>
                    )}

                    {tile && (
                      <div className="mt-3 border-t border-border/50 pt-3 space-y-1.5">
                        <Label className="text-[11px] uppercase tracking-wide text-muted-foreground">
                          {tile.label} <span className="text-destructive">*</span>
                        </Label>
                        <Select value={facilityId ? String(facilityId) : ''} onValueChange={(v) => setFacilityId(Number(v))}>
                          <SelectTrigger className="h-9 text-sm">
                            <SelectValue placeholder={choices.length === 0 ? 'None listed at your campus' : 'Select one'} />
                          </SelectTrigger>
                          <SelectContent>
                            {choices.map((f) => <SelectItem key={f.id} value={String(f.id)}>{f.name}</SelectItem>)}
                          </SelectContent>
                        </Select>
                      </div>
                    )}
                  </div>
                )}

                {/* Service item selection */}
                {subStep === 'item' && (
                  <div className="space-y-2">
                    <SectionLabel>What is the issue? <span className="text-destructive">*</span></SectionLabel>
                    <p className="text-sm text-muted-foreground">Select the closest match to your problem.</p>
                    {loading ? (
                      <div className="space-y-2">{[1, 2, 3].map((i) => <Skeleton key={i} className="h-14 w-full rounded-lg" />)}</div>
                    ) : (trade?.items ?? []).length === 0 ? (
                      <p className="text-sm text-muted-foreground italic">No services listed under this trade.</p>
                    ) : (
                      <div className="grid gap-2 sm:grid-cols-2" data-options>
                        {(trade?.items ?? []).map((si) => (
                          <OptionCard
                            key={si.id}
                            selected={si.id === item?.id}
                            onClick={() => setItem(si)}
                            title={si.name}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* ── Step 2: where in it, and the details ── */}
            {!submitted && step === 2 && (
              <div className="space-y-5">
                {item && (
                  <div className="flex items-center justify-between gap-2 p-3 rounded-lg border bg-muted/30">
                    <div className="min-w-0">
                      <p className="text-xs text-muted-foreground truncate">
                        {trade?.name ?? 'Service'}
                        {facilityId != null && ` · ${facilities.find((f) => f.id === facilityId)?.name ?? ''}`}
                        {tile && ` (${tile.label})`}
                      </p>
                      <p className="text-sm font-medium truncate">{item.name}</p>
                    </div>
                    <Button variant="ghost" size="sm" className="text-xs h-auto py-1 shrink-0" onClick={() => { setStep(1); setSubStep('item'); }}>
                      Change
                    </Button>
                  </div>
                )}

                <div className="space-y-1.5">
                  <Label htmlFor="tcw-where">
                    Where in it <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    id="tcw-where"
                    // The one thing "Same issue, another room" leaves blank.
                    autoFocus={locationDetail === ''}
                    maxLength={200}
                    placeholder={tile?.hint ?? 'e.g. Floor 2, Room 14'}
                    value={locationDetail}
                    onChange={(e) => setLocationDetail(e.target.value)}
                  />
                  <p className="text-xs text-muted-foreground">Room, floor or spot inside the facility.</p>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="tcw-desc">
                    Description <span className="text-destructive">*</span>
                    <span className="ml-1 text-xs text-muted-foreground">(min. 3 characters)</span>
                  </Label>
                  <Textarea
                    id="tcw-desc"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Describe the fault — what is wrong, and since when…"
                    rows={4}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label>Attachments <span className="text-xs text-muted-foreground">(optional)</span></Label>
                  <AttachmentUploader
                    value={attachments}
                    onChange={setAttachments}
                    maxFiles={5}
                    maxSizeMb={10}
                  />
                </div>
              </div>
            )}

            {/* ── Step 3: the job card ── */}
            {!submitted && step === 3 && (
              <div className="space-y-4">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="text-sm font-semibold">
                    Jobs on this card <span className="font-normal text-muted-foreground">({jobs.length})</span>
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {groups.length === 1 ? '1 facility' : `${groups.length} facilities`}
                    {' · '}{tradeCount === 1 ? '1 trade' : `${tradeCount} trades`}
                  </p>
                </div>

                {groups.map((group) => (
                  <div key={group.name} className="border rounded-lg overflow-hidden">
                    <div className="flex items-baseline gap-2 border-b bg-muted/30 px-3 sm:px-4 py-2">
                      <span className="text-sm font-semibold">{group.name}</span>
                      <span className="text-xs text-muted-foreground">{group.type}</span>
                    </div>
                    <ul className="divide-y">
                      {group.rows.map(({ job, index }) => (
                        <li key={job.key} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 sm:px-4 py-3">
                          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold text-muted-foreground">
                            {index + 1}
                          </span>
                          <div className="min-w-[12rem] flex-1">
                            <p className="text-sm font-medium">
                              {job.item.name}
                              <span className="ml-2 text-xs font-normal text-muted-foreground">{job.trade.name}</span>
                            </p>
                            <p className="text-xs text-muted-foreground break-words">
                              {job.detail} · {job.description}
                              {job.files.length > 0 && ` · ${job.files.length === 1 ? '1 file' : `${job.files.length} files`}`}
                            </p>
                          </div>
                          <div className="ml-auto flex items-center gap-1">
                            <Button type="button" variant="outline" size="sm" className="h-8 gap-1.5 text-xs" onClick={() => sameIssueAnotherRoom(index)}>
                              <Copy className="h-3.5 w-3.5" aria-hidden />
                              Same issue, another room
                            </Button>
                            <Button type="button" variant="ghost" size="icon" className="h-8 w-8" aria-label={`Edit job ${index + 1}`} onClick={() => editJob(index)}>
                              <Pencil className="h-4 w-4" aria-hidden />
                            </Button>
                            <Button type="button" variant="ghost" size="icon" className="h-8 w-8" aria-label={`Remove job ${index + 1}`} onClick={() => removeJob(index)}>
                              <Trash2 className="h-4 w-4" aria-hidden />
                            </Button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}

                <Button
                  type="button"
                  variant="outline"
                  className="w-full border-dashed gap-1.5 text-primary"
                  onClick={startAnotherJob}
                  disabled={!!submitting}
                >
                  <Plus className="h-4 w-4" aria-hidden />
                  Add another job
                </Button>

                <div className="space-y-1.5">
                  <Label htmlFor="tcw-phone" className="flex items-center gap-1.5">
                    <Phone className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
                    Contact number <span className="text-xs text-muted-foreground">(optional)</span>
                  </Label>
                  <Input
                    id="tcw-phone"
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    value={contactPhone}
                    onChange={(e) => setContactPhone(e.target.value)}
                    placeholder="0712 345 678"
                  />
                  <p className="text-xs text-muted-foreground">
                    Just in case a technician needs to call you. Leave it blank to use your own number.
                  </p>
                </div>

                <div className="flex items-start gap-2 rounded-lg border bg-muted/30 px-3 py-2.5 text-xs text-muted-foreground">
                  <Info className="h-4 w-4 shrink-0 mt-px" aria-hidden />
                  <span>
                    You get one job card number. Each job goes to its own technician and is tracked on its own,
                    so a finished job does not wait for the others.
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        {!submitted && (
          <>
            <Separator />
            <div className="pt-4 flex items-center justify-between flex-shrink-0">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  if (step === 1) {
                    if (subStep === 'item' && jobs.length === 0) { goBackToTrades(); return; }
                    if (jobs.length > 0) { setEditing(null); setStep(3); return; }
                    onOpenChange(false);
                  } else if (step === 2) {
                    setStep(1);
                    setSubStep('item');
                  } else {
                    onOpenChange(false);
                  }
                }}
                disabled={!!submitting}
                className="gap-1"
              >
                <ChevronLeft className="h-4 w-4" />
                {step === 3 || (step === 1 && subStep === 'trade' && jobs.length === 0)
                  ? 'Cancel'
                  : step === 1 && jobs.length > 0 ? 'Back to job card' : 'Back'}
              </Button>

              {step === 1 && (
                <Button size="sm" onClick={() => setStep(2)} disabled={!canAdvance} className="gap-1">
                  Next <ChevronRight className="h-4 w-4" />
                </Button>
              )}
              {step === 2 && (
                <Button size="sm" onClick={commitJob} disabled={!canAdvance} className="gap-1">
                  {editing != null ? 'Save job' : 'Add to job card'} <ChevronRight className="h-4 w-4" />
                </Button>
              )}
              {step === 3 && (
                <Button size="sm" onClick={handleSubmit} disabled={!!submitting || !canAdvance} className="gap-1.5">
                  {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                  {submitting === 'uploading'
                    ? 'Uploading attachments…'
                    : submitting
                      ? 'Submitting…'
                      : `Submit job card (${jobs.length === 1 ? '1 job' : `${jobs.length} jobs`})`}
                </Button>
              )}
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
