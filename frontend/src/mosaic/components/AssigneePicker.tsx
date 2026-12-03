import { useEffect, useId, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { apiErrorMessage, listEligibleAssignees } from '../../api/mosaic';
import type { EligibleAssignee } from '../../api/mosaicTypes';
import { TextInput } from '../ui/Field';
import { cn } from '../utils/cn';

const SEARCH_DELAY_MS = 200;

type Status = 'idle' | 'loading' | 'error';

/**
 * Pick who a task should be reassigned to from the people who may actually take it, instead of
 * typing an email from memory. Suggestions are fetched as the admin types (name or email, any
 * part) and are limited server-side to eligible role holders, so a typo can never be submitted.
 *
 * `selected` is only set by choosing a suggestion; editing the text again clears it.
 */
export function AssigneePicker({
  taskId,
  selected,
  onSelect,
  label = 'Assignee',
  required,
}: {
  taskId: string;
  selected: EligibleAssignee | null;
  onSelect: (assignee: EligibleAssignee | null) => void;
  label?: string;
  required?: boolean;
}) {
  const listId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const timer = useRef<number | undefined>(undefined);
  /** Only the latest request may update the list; slower, older ones are dropped. */
  const requestId = useRef(0);

  const [text, setText] = useState(selected?.email ?? '');
  const [options, setOptions] = useState<EligibleAssignee[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [status, setStatus] = useState<Status>('idle');
  const [error, setError] = useState('');
  const [searched, setSearched] = useState(false);

  useEffect(
    () => () => {
      window.clearTimeout(timer.current);
      requestId.current += 1;
    },
    [],
  );

  const search = (query: string, delay: number) => {
    window.clearTimeout(timer.current);
    const mine = ++requestId.current;
    setStatus('loading');
    setError('');
    timer.current = window.setTimeout(async () => {
      try {
        const found = await listEligibleAssignees(taskId, query.trim());
        if (mine !== requestId.current) return;
        setOptions(found);
        setActive(0);
        setSearched(true);
        setStatus('idle');
      } catch (err) {
        if (mine !== requestId.current) return;
        setOptions([]);
        setError(apiErrorMessage(err, 'Could not load people'));
        setStatus('error');
      }
    }, delay);
  };

  const choose = (person: EligibleAssignee) => {
    window.clearTimeout(timer.current);
    requestId.current += 1;
    onSelect(person);
    setText(person.email);
    setOpen(false);
    setStatus('idle');
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) {
        setOpen(true);
        if (!searched) search(text, 0);
        return;
      }
      if (!options.length) return;
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActive((index) => (index + step + options.length) % options.length);
    } else if (event.key === 'Enter') {
      if (open && options[active]) {
        event.preventDefault();
        choose(options[active]);
      }
    } else if (event.key === 'Escape' && open) {
      event.preventDefault();
      setOpen(false);
    }
  };

  const showList = open && !selected;
  const optionId = (index: number) => `${listId}-opt-${index}`;

  return (
    <div
      ref={rootRef}
      onBlur={(event) => {
        if (!rootRef.current?.contains(event.relatedTarget as Node | null)) setOpen(false);
      }}
    >
      <TextInput
        label={label}
        required={required}
        value={text}
        placeholder="Start typing a name or email"
        autoComplete="off"
        spellCheck={false}
        role="combobox"
        aria-expanded={showList}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={showList && options[active] ? optionId(active) : undefined}
        onChange={(event) => {
          setText(event.target.value);
          if (selected) onSelect(null);
          setOpen(true);
          search(event.target.value, SEARCH_DELAY_MS);
        }}
        onFocus={() => {
          if (selected) return;
          setOpen(true);
          if (!searched) search(text, 0);
        }}
        onKeyDown={onKeyDown}
        hint={
          selected
            ? `Assigning to ${selected.name || selected.email}.`
            : 'Choose from the people who can take this task.'
        }
      />

      {showList && (
        <ul
          id={listId}
          role="listbox"
          aria-label={`${label} suggestions`}
          className="-mt-1 mb-1 max-h-56 overflow-auto rounded-xl border border-line-strong bg-surface py-1 shadow-e2"
        >
          {status === 'loading' && !options.length && (
            <li className="px-3 py-2 text-[12.5px] text-fg-subtle" role="presentation">
              Searching…
            </li>
          )}
          {status === 'error' && (
            <li className="px-3 py-2 text-[12.5px] text-danger" role="presentation">
              {error}
            </li>
          )}
          {status === 'idle' && searched && options.length === 0 && (
            <li className="px-3 py-2 text-[12.5px] text-fg-subtle" role="presentation">
              {text.trim()
                ? 'No matching person can take this task.'
                : 'No one else can take this task.'}
            </li>
          )}
          {options.map((person, index) => (
            <li
              key={person.id}
              id={optionId(index)}
              role="option"
              aria-selected={index === active}
              // mousedown, not click: the input must not lose focus before the choice registers.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => choose(person)}
              onMouseEnter={() => setActive(index)}
              className={cn(
                'cursor-pointer px-3 py-2',
                index === active ? 'bg-brand-soft' : 'hover:bg-raised',
              )}
            >
              <div className="truncate text-[13px] font-medium text-fg">
                {person.name || person.email}
              </div>
              {person.name && (
                <div className="truncate text-[11.5px] text-fg-subtle">{person.email}</div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
