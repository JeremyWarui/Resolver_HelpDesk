/** A page's title, with a line under it saying what the page covers. */
export function PageHeader({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <header className="flex shrink-0 flex-col gap-1 border-b border-divider px-5 pb-3.5 pt-4.5">
      <h1 className="text-title font-bold text-text">{title}</h1>
      {subtitle && <p className="text-ui text-text-label">{subtitle}</p>}
    </header>
  );
}
