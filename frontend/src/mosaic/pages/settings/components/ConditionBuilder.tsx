import { useMemo } from 'react';
import { Plus, X } from 'lucide-react';
import type { FieldCondition } from '../../../../api/mosaicTypes';
import { Button } from '../../../ui/Button';
import { TextInput, TextSelect } from '../../../ui/Field';
import { cn } from '../../../utils/cn';
import {
  OPERATOR_OPTIONS,
  conditionValueList,
  describeCondition,
  operatorOptionFor,
  type ConditionField,
  type OperatorOption,
} from '../constants';

/**
 * Sentence-shaped condition editor: field, operator, then a value input matched
 * to the chosen operator. Shared by anything that stores a `FieldCondition`
 * (currently evidence-category `requiredWhen`).
 */
export function ConditionBuilder({
  value,
  onChange,
  fields,
  prefix = 'Required when',
  emptyLabel = 'Always optional unless marked always required.',
}: {
  value?: FieldCondition;
  onChange: (next: FieldCondition | undefined) => void;
  fields: ConditionField[];
  prefix?: string;
  emptyLabel?: string;
}) {
  const groups = useMemo(() => {
    const map = new Map<string, ConditionField[]>();
    fields.forEach((field) => {
      if (!map.has(field.group)) map.set(field.group, []);
      map.get(field.group)!.push(field);
    });
    return [...map.entries()];
  }, [fields]);

  const active = Boolean(value?.operator);
  const field = fields.find((f) => f.path === value?.field);
  const operator = active ? operatorOptionFor(value?.operator, value?.value) : undefined;

  const availableOperators = (field?.operatorIds || Object.keys(OPERATOR_OPTIONS))
    .map((id) => OPERATOR_OPTIONS[id])
    .filter(Boolean);

  const applyOperator = (next: OperatorOption, forField = field) => {
    if (next.valueMode === 'none') {
      onChange({ field: forField?.path || '', operator: next.operator, value: next.fixedValue });
      return;
    }
    if (next.valueMode === 'list') {
      onChange({ field: forField?.path || '', operator: next.operator, value: [] });
      return;
    }
    onChange({ field: forField?.path || '', operator: next.operator, value: '' });
  };

  if (!active) {
    return (
      <div className="rounded-xl border border-dashed border-line-strong bg-sunken px-4 py-4">
        <p className="text-[12.5px] text-fg-muted">{emptyLabel}</p>
        <Button
          size="sm"
          variant="soft"
          className="mt-3"
          icon={<Plus className="h-3.5 w-3.5" />}
          onClick={() => {
            const first = fields[0];
            if (!first) return;
            const firstOperator = OPERATOR_OPTIONS[first.operatorIds[0]] || OPERATOR_OPTIONS.eq;
            applyOperator(firstOperator, first);
          }}
        >
          Add a condition
        </Button>
      </div>
    );
  }

  const list = conditionValueList(value?.value);

  return (
    <div className="rounded-xl border border-line bg-sunken p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <span className="font-mono text-[10.5px] font-semibold uppercase tracking-wide text-fg-subtle">
          {prefix}
        </span>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => onChange(undefined)}
          className="text-danger hover:bg-danger/10 hover:text-danger"
          icon={<X className="h-3.5 w-3.5" />}
        >
          Remove
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1.2fr)]">
        <TextSelect
          aria-label="Condition field"
          value={value?.field || ''}
          onChange={(e) => {
            const nextField = fields.find((f) => f.path === e.target.value);
            if (!nextField) return;
            const keep = nextField.operatorIds.includes(operator?.id || '')
              ? operator
              : OPERATOR_OPTIONS[nextField.operatorIds[0]];
            applyOperator(keep || OPERATOR_OPTIONS.eq, nextField);
          }}
        >
          {/* A stored path can outlive the intake field it referenced. */}
          {value?.field && !field && (
            <option value={value.field}>{`${value.field} (no longer available)`}</option>
          )}
          {groups.map(([group, items]) => (
            <optgroup key={group} label={group}>
              {items.map((item) => (
                <option key={item.path} value={item.path}>
                  {item.label}
                </option>
              ))}
            </optgroup>
          ))}
        </TextSelect>

        <TextSelect
          aria-label="Condition operator"
          value={operator?.id || 'eq'}
          onChange={(e) => applyOperator(OPERATOR_OPTIONS[e.target.value] || OPERATOR_OPTIONS.eq)}
        >
          {availableOperators.map((option) => (
            <option key={option.id} value={option.id}>
              {option.label}
            </option>
          ))}
        </TextSelect>

        {operator?.valueMode === 'none' ? (
          <div className="flex h-10 items-center rounded-xl border border-dashed border-line px-3 text-[12.5px] text-fg-subtle">
            No value needed
          </div>
        ) : operator?.valueMode === 'number' ? (
          <TextInput
            aria-label="Condition value"
            type="number"
            mono
            value={typeof value?.value === 'number' || typeof value?.value === 'string' ? value.value : ''}
            onChange={(e) => onChange({ ...value!, value: e.target.value })}
          />
        ) : field?.options?.length && operator?.valueMode === 'single' ? (
          <TextSelect
            aria-label="Condition value"
            value={String(value?.value ?? '')}
            onChange={(e) => onChange({ ...value!, value: e.target.value })}
          >
            <option value="">Select a value</option>
            {field.options.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </TextSelect>
        ) : operator?.valueMode === 'single' ? (
          <TextInput
            aria-label="Condition value"
            value={String(value?.value ?? '')}
            onChange={(e) => onChange({ ...value!, value: e.target.value })}
          />
        ) : (
          <MultiValuePicker
            options={field?.options}
            selected={list}
            onChange={(next) => onChange({ ...value!, value: next })}
          />
        )}
      </div>

      <p className="mt-3 text-[12px] text-fg-muted">
        {describeCondition(value, fields) || 'Finish the condition to activate it.'}
      </p>
    </div>
  );
}

function MultiValuePicker({
  options,
  selected,
  onChange,
}: {
  options?: string[];
  selected: string[];
  onChange: (next: string[]) => void;
}) {
  if (options?.length) {
    return (
      <div className="flex flex-wrap gap-1.5 rounded-xl border border-line-strong bg-surface p-2">
        {options.map((option) => {
          const on = selected.includes(option);
          return (
            <button
              key={option}
              type="button"
              aria-pressed={on}
              onClick={() =>
                onChange(on ? selected.filter((s) => s !== option) : [...selected, option])
              }
              className={cn(
                'rounded-full border px-2.5 py-1 text-[11.5px] font-medium transition-colors',
                on
                  ? 'border-brand/30 bg-brand-soft text-brand-ink'
                  : 'border-line text-fg-muted hover:bg-raised hover:text-fg',
              )}
            >
              {option}
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <TextInput
      aria-label="Condition values"
      placeholder="Comma-separated values"
      value={selected.join(', ')}
      onChange={(e) =>
        onChange(e.target.value.split(',').map((s) => s.trim()).filter(Boolean))
      }
    />
  );
}
