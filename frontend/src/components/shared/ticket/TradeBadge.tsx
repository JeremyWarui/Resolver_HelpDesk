import { cn } from '@/lib/utils';
import { tradeLook } from '@/constants/catalogue';
import { TONE } from '@/constants/colors';

/** A trade's icon on its tint, with its name beside it when `name` is given. */
export function TradeBadge({ code, name, className }: { code: string | null | undefined; name?: string; className?: string }) {
  const { icon: Icon, tone } = tradeLook(code);
  return (
    <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-text-body', className)}>
      <span className={cn('inline-flex size-5 shrink-0 items-center justify-center rounded-sm', TONE[tone].tile)}>
        <Icon className="size-3" aria-hidden />
      </span>
      {name}
    </span>
  );
}
