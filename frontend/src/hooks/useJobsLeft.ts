import { toast } from 'sonner';
import { useTechnicians } from '@/hooks/useTechnicians';
import { plural } from '@/utils/format';

/** The unfinished jobs people hold, and the warning shown when they stop being able to work them. */
export function useJobsLeft(enabled = true) {
  const { technicians } = useTechnicians({}, { enabled });
  const held = (people: { id: number }[]) =>
    technicians.filter((t) => people.some((p) => p.id === t.id)).reduce((sum, t) => sum + t.active, 0);
  const warn = (people: { id: number }[]) => {
    const jobs = held(people);
    if (jobs) toast.warning(`${plural(jobs, 'job')} ${jobs === 1 ? 'needs' : 'need'} someone else.`, { description: 'See Needs fixing on the dashboard.' });
  };
  return { held, warn };
}
