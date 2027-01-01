import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';

/** The page header's way into the New Ticket form. */
export function NewRequestButton({ onClick }: { onClick: () => void }) {
  return <Button className="h-10 px-4 text-sm" onClick={onClick}><Plus />New Ticket</Button>;
}
