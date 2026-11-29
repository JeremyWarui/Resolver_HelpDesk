import { cn } from '@/lib/utils';
import { tradeLook } from '@/constants/catalogue';
import { TONE } from '@/constants/colors';

const TILE = {
  md: { tile: 'size-5 rounded-sm', icon: 'size-3' },
  lg: { tile: 'size-9 rounded-lg', icon: 'size-4.5' },
} as const;

/** A trade's icon on its tint, with its name beside it when `name` is given. `lg` is a dashboard tile's. */
export function TradeBadge({ code, name, size = 'md', className }: { code: string | null | undefined; name?: string; size?: keyof typeof TILE; className?: string }) {
  const { icon: Icon, tone } = tradeLook(code);
  return (
    <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-text-body', className)}>
      <span className={cn('inline-flex shrink-0 items-center justify-center', TILE[size].tile, TONE[tone].tile)}>
        <Icon className={TILE[size].icon} aria-hidden />
      </span>
      {name}
    </span>
  );
}
