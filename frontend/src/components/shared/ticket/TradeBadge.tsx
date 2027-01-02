import { tradeLook } from '@/constants/catalogue';
import { TONE } from '@/constants/colors';
import { cn } from '@/lib/utils';

/** A section's icon on its tint, with its name. */
export function TradeBadge({ code, name }: { code: string; name: string }) {
  const { icon: Icon, tone } = tradeLook(code);
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <span className={cn('inline-flex size-5 shrink-0 items-center justify-center rounded-sm', TONE[tone].tile)}><Icon className="size-3" aria-hidden /></span>
      {name}
    </span>
  );
}
