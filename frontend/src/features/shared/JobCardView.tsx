import { PageBody } from '@/components/layout/PageHeader';
import { LoadFailed, SkeletonRows } from '@/components/shared/feedback/EmptyState';
import { JobCard } from '@/components/shared/ticket/JobCard';
import { useCardJobs } from '@/hooks/tickets/useCards';

/** One job card on a page of its own, for the person who sent it. */
export default function JobCardView({ cardNo, onOpen }: { cardNo: string; onOpen: (id: number, list: number[]) => void }) {
  const { jobs, loading, failed, retry } = useCardJobs(cardNo, true);
  if (loading) return <SkeletonRows label="Loading the job card…" />;
  if (failed) return <LoadFailed title="Could not load the job card" retry={retry} />;
  if (jobs.length === 0) return <LoadFailed title="Job card not found" body="It may not exist, or it was raised by someone else." />;
  return <PageBody><JobCard no={cardNo} jobs={jobs} startsOpen onOpen={(t, list) => onOpen(t.id, list)} /></PageBody>;
}
