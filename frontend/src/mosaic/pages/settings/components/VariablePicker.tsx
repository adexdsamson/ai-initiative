import { useMemo } from 'react';
import { Info } from 'lucide-react';
import type { NotificationTemplateVariable } from '../../../../api/mosaicTypes';
import { cn } from '../../../utils/cn';

/**
 * Clickable catalog of template variables. Variables that carry no data for the
 * current notification type are still listed, but visually demoted and labelled,
 * because inserting one silently resolves to an empty string.
 */
export function VariablePicker({
  variables,
  availableKeys,
  onInsert,
}: {
  variables: NotificationTemplateVariable[];
  availableKeys?: string[];
  onInsert: (token: string) => void;
}) {
  const available = useMemo(() => new Set(availableKeys ?? variables.map((v) => v.key)), [
    availableKeys,
    variables,
  ]);

  const ordered = useMemo(
    () =>
      [...variables].sort((a, b) => {
        const rank = Number(available.has(b.key)) - Number(available.has(a.key));
        return rank !== 0 ? rank : a.label.localeCompare(b.label);
      }),
    [variables, available],
  );

  if (!ordered.length) return null;

  return (
    <div className="rounded-xl border border-line bg-sunken p-4">
      <div className="mb-1 font-mono text-[10.5px] font-semibold uppercase tracking-wide text-fg-subtle">
        Available variables
      </div>
      <p className="mb-3 text-[12px] text-fg-muted">
        Click to insert at the cursor. Variables are replaced when the notification is sent.
      </p>
      <div className="flex flex-wrap gap-1.5">
        {ordered.map((variable) => {
          const usable = available.has(variable.key);
          return (
            <button
              key={variable.key}
              type="button"
              onClick={() => onInsert(`{{${variable.key}}}`)}
              title={`${variable.description}${usable ? '' : ' — empty for this notification type'}`}
              className={cn(
                'group inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-left transition-colors',
                usable
                  ? 'border-line-strong bg-surface hover:border-brand/50 hover:bg-brand-soft'
                  : 'border-dashed border-line bg-transparent opacity-70 hover:opacity-100',
              )}
            >
              <span className="font-mono text-[11.5px] font-semibold text-brand-ink group-hover:text-brand-ink">
                {`{{${variable.key}}}`}
              </span>
              <span className="text-[11.5px] text-fg-muted">{variable.label}</span>
            </button>
          );
        })}
      </div>
      {ordered.some((v) => !available.has(v.key)) && (
        <p className="mt-3 inline-flex items-start gap-1.5 text-[11.5px] text-fg-subtle">
          <Info className="mt-px h-3.5 w-3.5 shrink-0" />
          Dashed variables carry no value for this notification and will render as blank.
        </p>
      )}
    </div>
  );
}
