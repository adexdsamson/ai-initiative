export function caseMatchesQuery(
  query: string,
  title?: string | null,
  caseId?: string | null,
) {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return (title || '').toLowerCase().includes(q) || (caseId || '').toLowerCase().includes(q);
}

export function CaseListSearch({
  value,
  onChange,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  className?: string;
}) {
  return (
    <input
      type="search"
      value={value}
      onChange={(event) => onChange(event.target.value)}
      placeholder="Search by name or ID"
      aria-label="Search by case name or ID"
      className={
        className ||
        'h-8 w-full min-w-[10rem] rounded-lg border border-line bg-surface px-2.5 text-[12px] text-fg outline-none placeholder:text-fg-subtle focus:border-brand sm:w-56'
      }
    />
  );
}
