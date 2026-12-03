import { useMemo, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { PriorityTerm, PriorityTermSource, PriorityTermTransform } from '../../../../api/mosaicTypes';
import { Button } from '../../../ui/Button';
import { Chip } from '../../../ui/Chip';
import { TextInput, TextSelect } from '../../../ui/Field';
import { cn } from '../../../utils/cn';
import { describeFormula, termKey, weightTotal, type FormulaSource } from '../constants';

const TRANSFORMS: Array<{ id: PriorityTermTransform; label: string }> = [
  { id: 'direct', label: 'as scored' },
  { id: 'inverse', label: 'inverted' },
];

/**
 * Composes a weighted-sum formula: pick which scores contribute, whether each is
 * inverted, and how much weight it carries. Weights are shown as both a slider
 * and a number so coarse and exact edits are equally cheap.
 */
export function WeightedFormulaBuilder({
  terms,
  onChange,
  sources,
  scoreMax = 5,
  onResetToDefault,
}: {
  terms: PriorityTerm[];
  onChange: (next: PriorityTerm[]) => void;
  sources: FormulaSource[];
  scoreMax?: number;
  onResetToDefault?: () => void;
}) {
  const [sample, setSample] = useState<Record<PriorityTermSource, number>>({
    value: 3.5,
    effort: 3,
    financial: 5,
  });

  const total = weightTotal(terms);
  const balanced = Math.abs(total - 1) < 0.005;

  const addable = useMemo(() => {
    const usedKeys = new Set(terms.map((term) => termKey(term.source, term.transform)));
    const candidates: PriorityTerm[] = [];
    sources.forEach((source) => {
      TRANSFORMS.forEach(({ id: transform }) => {
        const key = termKey(source.id, transform);
        if (usedKeys.has(key)) return;
        candidates.push({
          key,
          label: transform === 'inverse' ? `${source.label} (inverse)` : source.label,
          source: source.id,
          transform,
          weight: 0,
        });
      });
    });
    return candidates;
  }, [sources, terms]);

  const preview = terms.reduce((sum, term) => {
    const raw = sample[term.source] ?? 0;
    const contribution = term.transform === 'inverse' ? scoreMax - raw : raw;
    return sum + contribution * (Number(term.weight) || 0);
  }, 0);

  const updateTerm = (index: number, patch: Partial<PriorityTerm>) => {
    onChange(
      terms.map((term, i) => {
        if (i !== index) return term;
        const next = { ...term, ...patch };
        return { ...next, key: termKey(next.source, next.transform) };
      }),
    );
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-line bg-sunken px-4 py-3.5">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <span className="font-mono text-[10.5px] font-semibold uppercase tracking-wide text-fg-subtle">
            Priority score =
          </span>
          <Chip tone={balanced ? 'success' : 'warn'} mono>
            weights total {total.toFixed(2)}
          </Chip>
        </div>
        <p className="font-mono text-[12.5px] leading-relaxed text-fg">
          {describeFormula(terms, sources, scoreMax)}
        </p>
        {!balanced && (
          <p className="mt-2 text-[12px] text-warn">
            Weights should total 1.00 so scores stay on the same 0–{scoreMax} scale as the bands
            below.
          </p>
        )}
      </div>

      <div className="space-y-2">
        {terms.map((term, index) => {
          const source = sources.find((s) => s.id === term.source);
          return (
            <div
              key={`${term.key}-${index}`}
              className="rounded-xl border border-line bg-surface p-3"
            >
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,0.9fr)_auto]">
                <TextSelect
                  aria-label="Score input"
                  value={term.source}
                  onChange={(e) =>
                    updateTerm(index, { source: e.target.value as PriorityTermSource })
                  }
                >
                  {sources.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.label}
                    </option>
                  ))}
                </TextSelect>
                <TextSelect
                  aria-label="Direction"
                  value={term.transform}
                  onChange={(e) =>
                    updateTerm(index, { transform: e.target.value as PriorityTermTransform })
                  }
                >
                  {TRANSFORMS.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.label}
                    </option>
                  ))}
                </TextSelect>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={`Remove ${source?.label || term.source}`}
                  className="self-start text-danger hover:bg-danger/10 hover:text-danger sm:mt-0"
                  onClick={() => onChange(terms.filter((_, i) => i !== index))}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>

              <div className="mt-3 flex items-center gap-3">
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={term.weight}
                  aria-label={`${source?.label || term.source} weight`}
                  onChange={(e) => updateTerm(index, { weight: Number(e.target.value) })}
                  className="h-1.5 min-w-0 flex-1 cursor-pointer appearance-none rounded-full bg-raised accent-brand"
                />
                <div className="w-[84px] shrink-0">
                  <TextInput
                    aria-label={`${source?.label || term.source} weight value`}
                    type="number"
                    step="0.01"
                    min={0}
                    max={1}
                    mono
                    value={term.weight}
                    onChange={(e) => updateTerm(index, { weight: Number(e.target.value) })}
                  />
                </div>
              </div>

              <p className="mt-1 text-[12px] text-fg-muted">
                {term.transform === 'inverse'
                  ? `Lower ${source?.label.toLowerCase() || 'scores'} raise priority.`
                  : source?.description}
              </p>
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {addable.length > 0 && (
          <TextSelect
            aria-label="Add a term"
            value=""
            className="max-w-[240px]"
            onChange={(e) => {
              const next = addable.find((term) => term.key === e.target.value);
              if (next) onChange([...terms, next]);
            }}
          >
            <option value="">Add a term…</option>
            {addable.map((term) => (
              <option key={term.key} value={term.key}>
                {term.label}
              </option>
            ))}
          </TextSelect>
        )}
        {!addable.length && (
          <span className="inline-flex items-center gap-1.5 text-[12px] text-fg-subtle">
            <Plus className="h-3.5 w-3.5" />
            All available score inputs are in use.
          </span>
        )}
        {onResetToDefault && (
          <Button size="sm" variant="ghost" onClick={onResetToDefault}>
            Reset to default formula
          </Button>
        )}
      </div>

      <div className="rounded-xl border border-line bg-surface px-4 py-3.5">
        <div className="mb-3 font-mono text-[10.5px] font-semibold uppercase tracking-wide text-fg-subtle">
          Try it
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {sources.map((source) => (
            <TextInput
              key={source.id}
              label={source.label}
              type="number"
              step="0.1"
              min={0}
              max={scoreMax}
              mono
              value={sample[source.id]}
              onChange={(e) =>
                setSample((prev) => ({ ...prev, [source.id]: Number(e.target.value) }))
              }
            />
          ))}
          <div className="min-w-0">
            <div className="mb-1.5 text-[13px] font-semibold text-fg-muted">Priority</div>
            <div
              className={cn(
                'flex h-10 items-center rounded-xl border border-line-strong bg-sunken px-3 font-mono text-[15px] font-semibold tnum',
                preview > scoreMax ? 'text-warn' : 'text-fg',
              )}
            >
              {preview.toFixed(2)}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
