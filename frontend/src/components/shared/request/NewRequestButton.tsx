import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';

/** The page header's way into the request sheet. */
export function NewRequestButton({ onClick }: { onClick: () => void }) {
  return <Button className="h-10 px-4.5" onClick={onClick}><Plus />New request</Button>;
}
