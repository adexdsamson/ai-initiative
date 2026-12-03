import { useEffect, useMemo, useState } from 'react';
import { apiErrorMessage, getActiveRubric, publishRubric } from '../../../api/mosaic';
import type { PriorityTerm } from '../../../api/mosaicTypes';
import { formatMoney } from '../../../design-system/tokens';
import { Button } from '../../ui/Button';
import { Chip } from '../../ui/Chip';
import { TextArea, TextInput } from '../../ui/Field';
import { Modal } from '../../ui/Modal';
import { Panel, PanelHeader } from '../../ui/Panel';
import { SaveBar } from '../../ui/SaveBar';
import { SettingsFlash } from './SettingsLayout';
import { ChangeNoteField } from './components/ChangeNoteField';
import { withChangeNoteBlock } from './components/changeNote';
import { SettingsEntityList, SettingsEntityRow, SettingsIntro } from './components/SettingsList';
import { WeightedFormulaBuilder } from './components/WeightedFormulaBuilder';
import {
  coverageIssues,
  FINANCIAL_COVERAGE,
  overlapMessage,
  topBandIndex,
  withUnlimitedTop,
  PRIORITY_COVERAGE,
  rangeError,
  type Range,
} from './bandRules';
import { describeFormula, weightTotal, type FormulaSource } from './constants';

type Dimension = { key: string; label: string; weight: number; anchors?: string[] };
type FinancialBand = { score: number; rating?: string; label?: string; min: number; max: number; guidance?: string };
type BandRange = { band: string; min: number; max: number; label?: string };

type RubricDraft = {
  name?: string;
  valueDimensions: Dimension[];
  effortDimensions: Dimension[];
  financialBands: FinancialBand[];
  priorityTerms: PriorityTerm[];
  bandRanges: BandRange[];
  version?: number;
};

const SCORE_MAX = 5;
const ANCHOR_MAX = 180;

const FORMULA_SOURCES: FormulaSource[] = [
  { id: 'value', label: 'Value', description: 'Weighted average of the value dimensions.' },
  { id: 'effort', label: 'Effort', description: 'Weighted average of the effort dimensions.' },
  { id: 'financial', label: 'Financial', description: 'Score derived from the estimated annual value.' },
];

const DEFAULT_TERMS: PriorityTerm[] = [
  { key: 'value', label: 'Value', source: 'value', transform: 'direct', weight: 0.5 },
  { key: 'effortInverse', label: 'Effort (inverse)', source: 'effort', transform: 'inverse', weight: 0.2 },
  { key: 'financial', label: 'Financial impact', source: 'financial', transform: 'direct', weight: 0.3 },
];

const DEFAULT_BAND_RANGES: BandRange[] = [
  { band: 'P1', min: 3.75, max: 5.0, label: 'Very High Priority' },
  { band: 'P2', min: 2.5, max: 3.74, label: 'High Priority' },
  { band: 'P3', min: 1.25, max: 2.49, label: 'Medium Priority' },
  { band: 'P4', min: 0.0, max: 1.24, label: 'Low Priority' },
];

type DimensionEdit = { group: 'valueDimensions' | 'effortDimensions'; index: number };

export default function ScoringSection() {
  const [draft, setDraft] = useState<RubricDraft | null>(null);
  const [baseline, setBaseline] = useState('');
  const [editingDimension, setEditingDimension] = useState<DimensionEdit | null>(null);
  const [editingBand, setEditingBand] = useState<number | null>(null);
  const [editingFinancial, setEditingFinancial] = useState<number | null>(null);
  const [changeNote, setChangeNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    getActiveRubric()
      .then((rubric) => {
        const raw = rubric as unknown as RubricDraft & {
          priorityWeights?: { value?: number; effortInverse?: number; financial?: number };
        };
        const storedTerms = rubric.priorityFormula?.terms;
        const legacy = raw.priorityWeights;

        const next: RubricDraft = {
          name: raw.name,
          version: rubric.version,
          valueDimensions: raw.valueDimensions || [],
          effortDimensions: raw.effortDimensions || [],
          // The top band has no upper limit, so it is set that way here rather than typed.
          financialBands: withUnlimitedTop(raw.financialBands || []),
          bandRanges: raw.bandRanges?.length ? raw.bandRanges : DEFAULT_BAND_RANGES,
          // Older rubrics only carry the flattened weights, so the canonical
          // three-term formula is reconstructed from them.
          priorityTerms: storedTerms?.length
            ? storedTerms
            : legacy
              ? DEFAULT_TERMS.map((term) => ({
                  ...term,
                  weight:
                    term.key === 'effortInverse'
                      ? legacy.effortInverse ?? term.weight
                      : legacy[term.key as 'value' | 'financial'] ?? term.weight,
                }))
              : DEFAULT_TERMS,
        };

        setDraft(next);
        // Compared with what is stored, so a top band that had a limit shows as a change to publish.
        setBaseline(JSON.stringify({ ...next, financialBands: raw.financialBands || [] }));
      })
      .catch((err) => setError(apiErrorMessage(err, 'Failed to load rubric')));
  }, []);

  const dirty = Boolean(draft) && JSON.stringify(draft) !== baseline;

  const publish = async () => {
    if (!draft) return;
    setBusy(true);
    setError('');
    try {
      const saved = (await publishRubric({
        name: draft.name,
        valueDimensions: draft.valueDimensions,
        effortDimensions: draft.effortDimensions,
        financialBands: draft.financialBands,
        priorityFormula: { terms: draft.priorityTerms },
        bandRanges: draft.bandRanges,
        changeNote: changeNote.trim(),
      })) as { version?: number };

      const next = { ...draft, version: saved.version };
      setDraft(next);
      setBaseline(JSON.stringify(next));
      setChangeNote('');
      setMessage(`Published version ${saved.version ?? ''}`.trim());
    } catch (err) {
      setError(apiErrorMessage(err, 'Publish failed'));
    } finally {
      setBusy(false);
    }
  };

  const blocked = useMemo(() => {
    if (!draft) return undefined;
    if (!draft.priorityTerms.length) return 'The priority formula needs at least one term.';
    if (Math.abs(weightTotal(draft.priorityTerms) - 1) > 0.005) {
      return 'Priority formula weights must total 1.00.';
    }
    const dimensionProblem =
      weightsError('Value dimension', draft.valueDimensions) ||
      weightsError('Effort dimension', draft.effortDimensions);
    if (dimensionProblem) return dimensionProblem;
    const priorityProblem = firstBandProblem(draft.bandRanges, priorityBandName, PRIORITY_COVERAGE);
    if (priorityProblem) return priorityProblem;
    const financialProblem = firstBandProblem(draft.financialBands, financialBandName, FINANCIAL_COVERAGE);
    if (financialProblem) return financialProblem;
    return undefined;
  }, [draft]);

  if (!draft) return <p className="text-[13px] text-fg-muted">Loading…</p>;

  const editingDim =
    editingDimension ? draft[editingDimension.group][editingDimension.index] : undefined;
  const editingBandRow = editingBand != null ? draft.bandRanges[editingBand] : undefined;
  const editingFinancialRow =
    editingFinancial != null ? draft.financialBands[editingFinancial] : undefined;

  return (
    <div className="space-y-4">
      <SettingsFlash message={message} error={error} onClear={() => { setMessage(''); setError(''); }} />
      <SettingsIntro>
        How a case turns into a priority score and a band. Publishing creates a new rubric version;
        cases keep the version they were scored on so historical rankings stay reproducible.
      </SettingsIntro>

      <Panel>
        <PanelHeader
          eyebrow={draft.version ? `Rubric v${draft.version}` : undefined}
          title="Priority formula"
          meta={
            <p className="max-w-xl text-[12.5px] font-normal leading-relaxed text-fg-muted">
              Choose which scores drive priority and how much each one counts. Every score is on a
              0–{SCORE_MAX} scale, so weights should total 1.00.
            </p>
          }
        />
        <div className="p-5">
          <WeightedFormulaBuilder
            terms={draft.priorityTerms}
            sources={FORMULA_SOURCES}
            scoreMax={SCORE_MAX}
            onChange={(priorityTerms) => setDraft({ ...draft, priorityTerms })}
            onResetToDefault={() => setDraft({ ...draft, priorityTerms: DEFAULT_TERMS })}
          />
        </div>
      </Panel>

      <DimensionList
        title="Value dimensions"
        description="Averaged into the Value score used by the formula above."
        rows={draft.valueDimensions}
        onEdit={(index) => setEditingDimension({ group: 'valueDimensions', index })}
      />
      <DimensionList
        title="Effort dimensions"
        description="Averaged into the Effort score used by the formula above."
        rows={draft.effortDimensions}
        onEdit={(index) => setEditingDimension({ group: 'effortDimensions', index })}
      />

      <SettingsEntityList
        title="Priority bands"
        description={`Score ranges that map a priority score onto a band. Derived from: ${describeFormula(draft.priorityTerms, FORMULA_SOURCES, SCORE_MAX)}`}
      >
        {draft.bandRanges.map((row, index) => (
          <SettingsEntityRow
            key={row.band}
            title={`${row.band} · ${row.label || 'Unlabelled'}`}
            subtitle={`Priority score ${row.min.toFixed(2)} to ${row.max.toFixed(2)}`}
            onEdit={() => setEditingBand(index)}
          />
        ))}
      </SettingsEntityList>

      <SettingsEntityList
        title="Financial bands"
        description="Estimated annual value in NGN, converted to the 0–5 financial score."
      >
        {draft.financialBands.map((row, index) => (
          <SettingsEntityRow
            key={row.score}
            title={`${row.rating || `Score ${row.score}`} · scores ${row.score}`}
            subtitle={
              row.label ||
              `${formatMoney(row.min, true)} to ${
                row.max >= Number.MAX_SAFE_INTEGER ? 'no upper limit' : formatMoney(row.max, true)
              }`
            }
            badges={<Chip tone="neutral" mono>{`score ${row.score}`}</Chip>}
            onEdit={() => setEditingFinancial(index)}
          />
        ))}
      </SettingsEntityList>

      <ChangeNoteField visible={dirty} value={changeNote} onChange={setChangeNote} />

      <SaveBar
        dirty={dirty}
        busy={busy}
        blocked={withChangeNoteBlock(dirty, changeNote, blocked)}
        onSave={() => void publish()}
        onReset={() => {
          setDraft(JSON.parse(baseline) as RubricDraft);
          setChangeNote('');
        }}
        saveLabel="Publish scoring"
      />

      <Modal
        open={Boolean(editingDim)}
        onClose={() => setEditingDimension(null)}
        title={editingDim?.label || 'Dimension'}
        eyebrow={editingDimension?.group === 'valueDimensions' ? 'Value dimension' : 'Effort dimension'}
        description="Set the weight, and the text scorers see for each score. Publish scoring to update the tooltips on the value and effort task cards."
        footer={
          <Button variant="primary" onClick={() => setEditingDimension(null)}>
            Done
          </Button>
        }
      >
        {editingDim && editingDimension && (
          <div className="space-y-5">
            <TextInput
              label="Weight (0–1)"
              type="number"
              step="0.01"
              min={0}
              max={1}
              mono
              autoFocus
              value={editingDim.weight}
              error={weightsError(
                editingDimension.group === 'valueDimensions' ? 'Value dimension' : 'Effort dimension',
                draft[editingDimension.group],
              )}
              hint="Share of this group's score contributed by the dimension. The group must total 1.00."
              onChange={(e) => {
                const rows = [...draft[editingDimension.group]];
                rows[editingDimension.index] = {
                  ...editingDim,
                  weight: Number(e.target.value),
                };
                setDraft({ ...draft, [editingDimension.group]: rows });
              }}
            />
            {guideAnchors(editingDim.anchors).map((anchor, score) => (
              <TextArea
                key={score}
                label={`Score ${score}`}
                maxLength={ANCHOR_MAX}
                value={anchor}
                hint={`${anchor.length}/${ANCHOR_MAX}`}
                className="min-h-[72px]"
                onChange={(e) => {
                  const anchors = guideAnchors(editingDim.anchors);
                  anchors[score] = e.target.value.slice(0, ANCHOR_MAX);
                  const rows = [...draft[editingDimension.group]];
                  rows[editingDimension.index] = { ...editingDim, anchors };
                  setDraft({ ...draft, [editingDimension.group]: rows });
                }}
              />
            ))}
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(editingBandRow)}
        onClose={() => setEditingBand(null)}
        title={`Band ${editingBandRow?.band ?? ''}`}
        eyebrow="Priority band"
        description="Bands must cover 0 to 5 with no gaps and no overlaps: each band starts 0.01 above the one below it."
        footer={
          <Button variant="primary" onClick={() => setEditingBand(null)}>
            Done
          </Button>
        }
      >
        {editingBandRow && editingBand != null && (
          <div className="space-y-5">
            <TextInput
              label="Label"
              autoFocus
              value={editingBandRow.label || ''}
              onChange={(e) => {
                const bandRanges = [...draft.bandRanges];
                bandRanges[editingBand] = { ...editingBandRow, label: e.target.value };
                setDraft({ ...draft, bandRanges });
              }}
            />
            <div className="grid grid-cols-2 gap-4">
              <TextInput
                label="Minimum score"
                type="number"
                step="0.01"
                mono
                error={bandProblem(draft.bandRanges, editingBand, priorityBandName, PRIORITY_COVERAGE)}
                value={editingBandRow.min}
                onChange={(e) => {
                  const bandRanges = [...draft.bandRanges];
                  bandRanges[editingBand] = { ...editingBandRow, min: Number(e.target.value) };
                  setDraft({ ...draft, bandRanges });
                }}
              />
              <TextInput
                label="Maximum score"
                type="number"
                step="0.01"
                mono
                error={bandProblem(draft.bandRanges, editingBand, priorityBandName, PRIORITY_COVERAGE)}
                value={editingBandRow.max}
                onChange={(e) => {
                  const bandRanges = [...draft.bandRanges];
                  bandRanges[editingBand] = { ...editingBandRow, max: Number(e.target.value) };
                  setDraft({ ...draft, bandRanges });
                }}
              />
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(editingFinancialRow)}
        onClose={() => setEditingFinancial(null)}
        title={editingFinancialRow?.rating || `Financial score ${editingFinancialRow?.score ?? ''}`}
        eyebrow="Financial band"
        description="The NGN range that earns this financial score. Bands start at 0, each starts 1 above the one below, and the highest band has no upper limit."
        footer={
          <Button variant="primary" onClick={() => setEditingFinancial(null)}>
            Done
          </Button>
        }
      >
        {editingFinancialRow && editingFinancial != null && (
          <div className="space-y-5">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <TextInput
                label="Rating"
                autoFocus
                value={editingFinancialRow.rating || ''}
                onChange={(e) => {
                  const financialBands = [...draft.financialBands];
                  financialBands[editingFinancial] = {
                    ...editingFinancialRow,
                    rating: e.target.value,
                  };
                  setDraft({ ...draft, financialBands });
                }}
              />
              <TextInput label="Score" type="number" mono value={editingFinancialRow.score} disabled />
            </div>
            <TextInput
              label="Description"
              value={editingFinancialRow.label || ''}
              onChange={(e) => {
                const financialBands = [...draft.financialBands];
                financialBands[editingFinancial] = {
                  ...editingFinancialRow,
                  label: e.target.value,
                };
                setDraft({ ...draft, financialBands });
              }}
            />
            <div className="grid grid-cols-2 gap-4">
              <TextInput
                label="Minimum (NGN)"
                type="number"
                min={0}
                mono
                error={bandProblem(draft.financialBands, editingFinancial, financialBandName, FINANCIAL_COVERAGE)}
                value={editingFinancialRow.min}
                onChange={(e) => {
                  const financialBands = [...draft.financialBands];
                  financialBands[editingFinancial] = {
                    ...editingFinancialRow,
                    min: Number(e.target.value),
                  };
                  setDraft({ ...draft, financialBands: withUnlimitedTop(financialBands) });
                }}
              />
              {editingFinancial === topBandIndex(draft.financialBands) ? (
                <TextInput
                  label="Maximum (NGN)"
                  mono
                  disabled
                  value="No upper limit"
                  hint="The highest band covers every amount above its minimum."
                  onChange={() => undefined}
                />
              ) : (
                <TextInput
                  label="Maximum (NGN)"
                  type="number"
                  min={0}
                  mono
                  error={bandProblem(draft.financialBands, editingFinancial, financialBandName, FINANCIAL_COVERAGE)}
                  value={editingFinancialRow.max}
                  onChange={(e) => {
                    const financialBands = [...draft.financialBands];
                    financialBands[editingFinancial] = {
                      ...editingFinancialRow,
                      max: Number(e.target.value),
                    };
                    setDraft({ ...draft, financialBands });
                  }}
                />
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

const priorityBandName = (row: BandRange) => `priority band ${row.band}`;
const financialBandName = (row: FinancialBand) => `financial band ${row.rating || `score ${row.score}`}`;

type CoverageRule = Omit<Parameters<typeof coverageIssues>[1], 'name'>;

/** Why the band at `index` cannot be published: a bad range, an overlap, or a gap in the coverage. */
function bandProblem<T extends Range>(
  rows: T[],
  index: number,
  name: (row: T) => string,
  coverage: CoverageRule,
): string | undefined {
  const bad = rangeError(rows[index].min, rows[index].max);
  if (bad) return bad;
  const overlap = overlapMessage(rows, index, name);
  if (overlap) return overlap;
  return coverageIssues(rows, { ...coverage, name }).find((issue) => issue.rows.includes(index))?.message;
}

/** The first problem in a set of bands, worded for the save bar. */
function firstBandProblem<T extends Range>(
  rows: T[],
  name: (row: T) => string,
  coverage: CoverageRule,
): string | undefined {
  for (let i = 0; i < rows.length; i += 1) {
    const problem = bandProblem(rows, i, name, coverage);
    if (problem) return `${name(rows[i])[0].toUpperCase()}${name(rows[i]).slice(1)}: ${problem}`;
  }
  return undefined;
}

/** Weights are two-decimal values; this matches the backend tolerance. */
const WEIGHT_TOLERANCE = 0.005;

function dimensionTotal(rows: Dimension[]): number {
  return rows.reduce((sum, row) => sum + (Number(row.weight) || 0), 0);
}

/**
 * Why a group of dimension weights cannot be published, or undefined when fine.
 * Mirrors the backend: scores are weighted sums, so each group must total 1.00.
 */
function weightsError(name: string, rows: Dimension[]): string | undefined {
  const bad = rows.find((row) => !Number.isFinite(Number(row.weight)) || row.weight < 0 || row.weight > 1);
  if (bad) return `${name} "${bad.label}": weight must be a number from 0 to 1.`;
  const total = dimensionTotal(rows);
  if (Math.abs(total - 1) > WEIGHT_TOLERANCE) {
    return `${name} weights total ${total.toFixed(2)}; they must total 1.00.`;
  }
  return undefined;
}

function guideAnchors(anchors?: string[]) {
  return Array.from({ length: 6 }, (_, score) => anchors?.[score] || '');
}

function DimensionList({
  title,
  description,
  rows,
  onEdit,
}: {
  title: string;
  description: string;
  rows: Dimension[];
  onEdit: (index: number) => void;
}) {
  const total = dimensionTotal(rows);
  const balanced = Math.abs(total - 1) <= WEIGHT_TOLERANCE;

  return (
    <SettingsEntityList
      title={title}
      description={description}
      action={
        <Chip tone={balanced ? 'success' : 'danger'} mono>
          {balanced ? `total ${total.toFixed(2)}` : `total ${total.toFixed(2)} · must be 1.00`}
        </Chip>
      }
    >
      {rows.map((row, index) => (
        <SettingsEntityRow
          key={row.key}
          title={row.label}
          subtitle="Scoring guide for scores 0–5"
          badges={<Chip tone="neutral" mono>{`weight ${Number(row.weight).toFixed(2)}`}</Chip>}
          onEdit={() => onEdit(index)}
        />
      ))}
    </SettingsEntityList>
  );
}
