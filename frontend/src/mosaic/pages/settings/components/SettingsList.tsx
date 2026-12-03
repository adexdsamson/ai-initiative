import type { ReactNode } from 'react';
import { ChevronDown, ChevronUp, Pencil, Plus, Trash2 } from 'lucide-react';
import { Button } from '../../../ui/Button';
import { Chip } from '../../../ui/Chip';
import { Panel, PanelHeader } from '../../../ui/Panel';
import { cn } from '../../../utils/cn';

/**
 * One-line orientation for a settings page. Keeps the "what does this control"
 * explanation out of every individual row.
 */
export function SettingsIntro({ children }: { children: ReactNode }) {
  return <p className="max-w-2xl text-[13px] leading-relaxed text-fg-muted">{children}</p>;
}

export function SettingsEntityList({
  title,
  eyebrow,
  description,
  count,
  onAdd,
  addLabel = 'Add',
  action,
  children,
  empty,
}: {
  title: string;
  eyebrow?: string;
  description?: string;
  count?: number;
  onAdd?: () => void;
  addLabel?: string;
  action?: ReactNode;
  children: ReactNode;
  empty?: ReactNode;
}) {
  const hasChildren = Array.isArray(children)
    ? children.filter(Boolean).length > 0
    : Boolean(children);

  return (
    <Panel>
      <PanelHeader
        eyebrow={eyebrow}
        title={title}
        meta={
          description || count != null ? (
            <div className="space-y-1.5">
              {description && (
                <p className="max-w-xl text-[12.5px] font-normal leading-relaxed text-fg-muted">
                  {description}
                </p>
              )}
              {count != null && (
                <Chip tone="neutral" mono>
                  {count} item{count === 1 ? '' : 's'}
                </Chip>
              )}
            </div>
          ) : undefined
        }
        action={
          action ?? (onAdd ? (
            <Button size="sm" icon={<Plus className="h-3.5 w-3.5" />} onClick={onAdd}>
              {addLabel}
            </Button>
          ) : undefined)
        }
      />
      <div className="divide-y divide-line">
        {hasChildren ? children : (
          <div className="px-5 py-8 text-center text-[13px] text-fg-subtle">
            {empty || 'Nothing here yet.'}
          </div>
        )}
      </div>
    </Panel>
  );
}

/**
 * Collapsed representation of one configurable item: identity and a short
 * summary, with the full editor deferred to a modal.
 */
export function SettingsEntityRow({
  title,
  subtitle,
  badges,
  onEdit,
  onDelete,
  onMoveUp,
  onMoveDown,
  dimmed,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  badges?: ReactNode;
  onEdit?: () => void;
  onDelete?: () => void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
  /** Visually demote rows that are switched off without hiding them. */
  dimmed?: boolean;
}) {
  const reorderable = onMoveUp || onMoveDown;

  return (
    <div className="flex items-start gap-3 px-5 py-3.5 transition-colors hover:bg-raised/60">
      {reorderable && (
        <div className="flex shrink-0 flex-col gap-0.5 pt-0.5">
          <button
            type="button"
            aria-label="Move up"
            disabled={!onMoveUp}
            onClick={onMoveUp}
            className="rounded p-0.5 text-fg-subtle transition-colors hover:bg-raised hover:text-fg disabled:pointer-events-none disabled:opacity-30"
          >
            <ChevronUp className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            aria-label="Move down"
            disabled={!onMoveDown}
            onClick={onMoveDown}
            className="rounded p-0.5 text-fg-subtle transition-colors hover:bg-raised hover:text-fg disabled:pointer-events-none disabled:opacity-30"
          >
            <ChevronDown className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
      <div className={cn('min-w-0 flex-1', dimmed && 'opacity-55')}>
        <div className="truncate text-[13.5px] font-semibold text-fg">{title}</div>
        {subtitle && (
          <div className="mt-0.5 text-[12px] leading-relaxed text-fg-muted">{subtitle}</div>
        )}
        {badges && <div className="mt-2 flex flex-wrap gap-1.5">{badges}</div>}
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {onEdit && (
          <Button size="sm" variant="ghost" icon={<Pencil className="h-3.5 w-3.5" />} onClick={onEdit}>
            Edit
          </Button>
        )}
        {onDelete && (
          <Button
            size="sm"
            variant="ghost"
            aria-label="Remove"
            onClick={onDelete}
            className="text-danger hover:bg-danger/10 hover:text-danger"
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        )}
      </div>
    </div>
  );
}

/**
 * Read-only key/value summary. Used where a page has a handful of related
 * settings that are better reviewed together than edited inline.
 */
export function SettingsSummary({
  items,
  columns = 2,
}: {
  items: Array<{ label: string; value: ReactNode }>;
  columns?: 2 | 3;
}) {
  return (
    <dl
      className={cn(
        'grid grid-cols-1 gap-x-6 gap-y-4',
        columns === 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-2',
      )}
    >
      {items.map((item) => (
        <div key={item.label} className="min-w-0">
          <dt className="mb-1 font-mono text-[10.5px] font-semibold uppercase tracking-wide text-fg-subtle">
            {item.label}
          </dt>
          <dd className="text-[13.5px] text-fg">{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}
