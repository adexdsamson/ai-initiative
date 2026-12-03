import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Info } from 'lucide-react';
import {
  apiErrorMessage,
  completeTask,
  getActiveRubric,
  reassignTask,
  resolveRework,
  sendBackTask,
} from '../../api/mosaic';
import type { CaseTask, EffortScores, EligibleAssignee, MosaicCase, ValueScores } from '../../api/mosaicTypes';
import { Button } from '../ui/Button';
import { TextArea, TextInput, TextSelect } from '../ui/Field';
import { Panel, PanelHeader } from '../ui/Panel';
import { SlaChip } from '../ui/SlaChip';
import { AttachmentRow } from './AttachmentRow';
import { AssigneePicker } from './AssigneePicker';
import { Switch } from '../ui/Switch';
import { annualValueProblem, parseAnnualValue } from './annualValue';
import { formatRequesterName } from '../../utils/userDisplay';
import {
  EFFORT_KEYS,
  VALUE_KEYS,
  initialEffortScores,
  initialValueScores,
  unscoredDimensions,
} from './scoreEntry';

const FINANCIAL_BASIS_CATEGORY_ID = 'financialBasis';
const FINANCIAL_BASIS_CATEGORY = 'Financial basis';

const SEND_BACK_SECTIONS = [
  'intake.justification',
  'gate1.r1a',
  'gate1.r1b',
  'gate1.r2',
  'scores.financial',
  'scores.effort.estimatedEffort',
  'scores.effort.deliveryComplexity',
  'scores.value.customerImpact',
  'scores.value.strategicAlignment',
  'scores.value.riskCompliance',
  'scores.value.processEfficiency',
  'scores.value.reachBreadth',
] as const;

const SECTION_LABELS: Record<(typeof SEND_BACK_SECTIONS)[number], string> = {
  'intake.justification': 'Business justification',
  'gate1.r1a': 'Gate 1 — R1(a) regulatory claim',
  'gate1.r1b': 'Gate 1 — R1(b) operational risk claim',
  'gate1.r2': 'Gate 1 — R2 strategic claim',
  'scores.financial': 'Financial score',
  'scores.effort.estimatedEffort': 'Estimated effort',
  'scores.effort.deliveryComplexity': 'Delivery complexity',
  'scores.value.customerImpact': 'Customer / user impact',
  'scores.value.strategicAlignment': 'Strategic alignment',
  'scores.value.riskCompliance': 'Risk / compliance impact',
  'scores.value.processEfficiency': 'Process efficiency & TAT',
  'scores.value.reachBreadth': 'Reach / usage breadth',
};

const CIO_REWORK_SECTIONS = SEND_BACK_SECTIONS.filter((s) => s.startsWith('scores.'));

/** Previous step each send-back returns to. Validators cannot pick a section. */
const SEND_BACK_SECTION_BY_TASK: Partial<
  Record<CaseTask['type'], (typeof SEND_BACK_SECTIONS)[number] | 'scores.effort'>
> = {
  GATE1_REGULATORY: 'gate1.r1a',
  GATE1_RISK: 'gate1.r1b',
  GATE1_STRATEGY: 'gate1.r2',
  SOLUTION_CLEARANCE: 'intake.justification',
  FINANCIAL_VALIDATION: 'scores.financial',
  EFFORT_VALIDATION: 'scores.effort',
};

function sectionLabel(section: string): string {
  return SECTION_LABELS[section as keyof typeof SECTION_LABELS] || section;
}

const SEND_BACK_TASK_TYPES = new Set([
  'SOLUTION_CLEARANCE',
  'GATE1_REGULATORY',
  'GATE1_RISK',
  'GATE1_STRATEGY',
  'FINANCIAL_VALIDATION',
  'EFFORT_VALIDATION',
]);

type PanelMode = 'complete' | 'redirect' | 'send-back' | 'reassign';

const MAX_SOLUTION_REFERENCE = 120;

function formatDueDate(value?: string) {
  const date = value ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) return 'no due date';
  return new Intl.DateTimeFormat(undefined, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function TaskPanel({
  caseDoc,
  task,
  isAdmin,
  allowEffortScoreEdit = false,
  onDone,
}: {
  caseDoc: MosaicCase;
  task: CaseTask;
  isAdmin?: boolean;
  /** True only when the signed-in user holds EffortValidator and the feature flag is on. */
  allowEffortScoreEdit?: boolean;
  onDone: () => void | Promise<void>;
}) {
  const [reason, setReason] = useState('');
  const [scopedSection, setScopedSection] = useState<(typeof SEND_BACK_SECTIONS)[number]>(
    SEND_BACK_SECTIONS[0],
  );
  const [mode, setMode] = useState<PanelMode>('complete');
  // Nothing is pre-set. A dimension is empty until the evaluator picks a score, unless the
  // case already holds one that is being revised or approved.
  // A send-back reopens this task with a scopedSection. That disputed dimension starts empty
  // so it has to be scored again, the same way a first assessment starts empty.
  const [effort, setEffort] = useState<EffortScores>(() =>
    initialEffortScores(caseDoc.effortScores, task.scopedSection),
  );
  const [valueScores, setValueScores] = useState<ValueScores>(() =>
    initialValueScores(caseDoc.valueScores, caseDoc.aiProposals, task.scopedSection),
  );
  // The Financial Validator may change the band-mapped financial score, with a reason.
  const [financialScore, setFinancialScore] = useState<number | undefined>(
    typeof caseDoc.financialScore === 'number' ? caseDoc.financialScore : undefined,
  );
  const financialScoreChanged =
    task.type === 'FINANCIAL_VALIDATION' && financialScore !== caseDoc.financialScore;
  // Per-dimension errors stay hidden until the evaluator tries to submit.
  const [scoresTouched, setScoresTouched] = useState(false);
  const [annualValue, setAnnualValue] = useState(
    caseDoc.estimatedAnnualValueNgn == null ? '' : String(caseDoc.estimatedAnnualValueNgn),
  );
  // The amount error stays hidden until the evaluator types something or tries to submit.
  const [annualTouched, setAnnualTouched] = useState(false);
  const [cioDecision, setCioDecision] = useState<'approve' | 'reject' | 'rework'>('approve');
  const [assignee, setAssignee] = useState<EligibleAssignee | null>(null);
  const [resetSla, setResetSla] = useState(false);
  const [solutionReference, setSolutionReference] = useState('');
  const [referenceError, setReferenceError] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [scoreGuides, setScoreGuides] = useState<Record<string, string[]>>({});

  useEffect(() => {
    const needsGuide =
      task.type === 'EFFORT_ASSESSMENT' ||
      task.type === 'BPO_ASSESSMENT' ||
      task.type === 'VALUE_VALIDATION' ||
      task.type === 'REWORK' ||
      (allowEffortScoreEdit && task.type === 'EFFORT_VALIDATION');
    if (!needsGuide) return;
    let cancelled = false;
    getActiveRubric()
      .then((rubric) => {
        if (cancelled) return;
        const guides: Record<string, string[]> = {};
        const dimensions = [
          ...(Array.isArray(rubric.valueDimensions) ? rubric.valueDimensions : []),
          ...(Array.isArray(rubric.effortDimensions) ? rubric.effortDimensions : []),
        ] as Array<{ key?: string; anchors?: string[] }>;
        for (const dimension of dimensions) {
          if (dimension.key && Array.isArray(dimension.anchors)) {
            guides[dimension.key] = dimension.anchors;
          }
        }
        setScoreGuides(guides);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [task.type, allowEffortScoreEdit]);

  const modes = useMemo(() => {
    const list: PanelMode[] = ['complete'];
    // Solution Clearance can close a request that an existing solution already covers.
    if (task.type === 'SOLUTION_CLEARANCE') list.push('redirect');
    if (SEND_BACK_TASK_TYPES.has(task.type)) list.push('send-back');
    if (isAdmin) list.push('reassign');
    return list;
  }, [task.type, isAdmin]);

  const allAttachments = caseDoc.attachments || [];

  const financialFiles = allAttachments.filter(
    (a) =>
      a.categoryId === FINANCIAL_BASIS_CATEGORY_ID || a.category === FINANCIAL_BASIS_CATEGORY,
  );
  const financialKeys = new Set(
    financialFiles.map((a) => String(a._id || a.storageKey || a.name)),
  );
  const reviewAttachments =
    task.type === 'FINANCIAL_VALIDATION'
      ? allAttachments.filter((a) => !financialKeys.has(String(a._id || a.storageKey || a.name)))
      : allAttachments;
  const sendBackSection = SEND_BACK_SECTION_BY_TASK[task.type];

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    try {
      await fn();
      await onDone();
    } catch (err) {
      setError(apiErrorMessage(err, 'Action failed'));
    } finally {
      setBusy(false);
    }
  };

  const unscored = unscoredDimensions({
    taskType: task.type,
    scopedSection: task.scopedSection,
    financialOnlyRework: task.type === 'BPO_ASSESSMENT' && task.scopedSection === 'scores.financial',
    allowEffortScoreEdit,
    valueScores,
    effortScores: effort,
  });
  const scoreError = (key: string) =>
    scoresTouched && unscored.includes(key) ? 'Select a score from 0 to 5.' : undefined;

  const handleComplete = () =>
    run(async () => {
      if (unscored.length) {
        setScoresTouched(true);
        throw new Error(
          `Score every dimension before submitting. Not scored: ${unscored.map(readableScoreLabel).join(', ')}.`,
        );
      }
      if (task.type === 'CIO_DECISION') {
        const reworkSection = CIO_REWORK_SECTIONS.includes(
          scopedSection as (typeof CIO_REWORK_SECTIONS)[number],
        )
          ? scopedSection
          : CIO_REWORK_SECTIONS[0];
        await completeTask(task._id, {
          decision: cioDecision,
          reason: cioDecision === 'approve' ? '' : reason,
          ...(cioDecision === 'rework' ? { scopedSection: reworkSection } : {}),
        });
        return;
      }
      if (task.type === 'BPO_ASSESSMENT') {
        const annual = parseAnnualValue(annualValue);
        if (annual === null) {
          setAnnualTouched(true);
          throw new Error(annualValueProblem(annualValue));
        }
        const financialOnlyRework = task.scopedSection === 'scores.financial';
        await completeTask(task._id, {
          outcome: 'Approved',
          reason,
          estimatedAnnualValueNgn: annual,
          ...(financialOnlyRework ? {} : { valueScores }),
        });
        return;
      }
      if (task.type === 'EFFORT_ASSESSMENT') {
        await completeTask(task._id, {
          outcome: 'Approved',
          effortScores: effort,
        });
        return;
      }
      if (task.type === 'VALUE_VALIDATION') {
        const changed = valueScoresChanged(valueScores, caseDoc.valueScores);
        if (changed && !reason.trim()) {
          throw new Error('Reason for score change is required');
        }
        await completeTask(task._id, {
          outcome: 'Approved',
          valueScores,
          ...(changed ? { reason } : {}),
        });
        return;
      }
      if (task.type === 'REWORK') {
        const annual = parseAnnualValue(annualValue);
        if (task.scopedSection === 'scores.financial' && annual === null) {
          setAnnualTouched(true);
          throw new Error(annualValueProblem(annualValue));
        }
        await resolveRework(task._id, {
          reason,
          ...(annual === null ? {} : { estimatedAnnualValueNgn: annual }),
          effortScores: effort,
          valueScores,
          score:
            task.scopedSection?.startsWith('scores.effort.')
              ? effort[
                  task.scopedSection.split('.')[2] as keyof EffortScores
                ]
              : task.scopedSection?.startsWith('scores.value.')
                ? valueScores[
                    task.scopedSection.split('.')[2] as keyof ValueScores
                  ]
                : undefined,
        });
        return;
      }
      if (task.type === 'FINANCIAL_VALIDATION') {
        if (financialScoreChanged && !reason.trim()) {
          throw new Error('Reason for score change is required');
        }
        await completeTask(task._id, {
          outcome: 'Approved',
          ...(financialScoreChanged ? { financialScore, reason } : {}),
        });
        return;
      }
      if (task.type === 'EFFORT_VALIDATION' && allowEffortScoreEdit) {
        const changed = effortScoresChanged(effort, caseDoc.effortScores);
        if (changed && !reason.trim()) {
          throw new Error('Reason for score change is required');
        }
        await completeTask(task._id, {
          outcome: 'Approved',
          ...(changed ? { reason, effortScores: effort } : {}),
        });
        return;
      }
      await completeTask(task._id, { outcome: 'Approved', reason: reason || undefined });
    });

  const isReopenedProducer = Boolean(task.scopedSection && task.type !== 'REWORK');
  const financialOnlyRework =
    task.type === 'BPO_ASSESSMENT' && task.scopedSection === 'scores.financial';

  return (
    <Panel elevation={3}>
      <PanelHeader
        eyebrow={task.caseId}
        title={task.type.replaceAll('_', ' ')}
        meta={<SlaChip dueAt={task.dueAt} slaStatus={task.slaStatus} />}
      />
      <div className="space-y-4 px-5 py-4">
        {formatRequesterName(task.assignee, '') && (
          <p className="text-[12.5px] text-fg-muted">
            Assigned to{' '}
            <span className="font-medium text-fg">{formatRequesterName(task.assignee, '')}</span>
          </p>
        )}
        {task.scopedLabel && (
          <div className="rounded-xl border border-warn/30 bg-warn-soft px-3 py-2 text-[12.5px] text-warn">
            Rework: {task.scopedLabel || sectionLabel(task.scopedSection || '')}
            {task.reason ? ` — ${task.reason}` : ''}
          </div>
        )}

        {isReopenedProducer && (
          <p className="text-[12px] leading-data text-fg-muted">
            {financialOnlyRework
              ? 'Update the estimated annual value. The value scores stay as previously entered, and the other approvals stay in place.'
              : task.type === 'EFFORT_ASSESSMENT'
                ? task.scopedSection === 'scores.effort'
                  ? 'Score estimated effort and delivery complexity again. The Effort Validator sent both back. The other approvals stay in place.'
                  : 'Score the returned effort dimension again. The other effort score stays as previously entered, and the other approvals stay in place.'
                : 'This assessment was returned for redo. Complete the form below to resubmit your work.'}
          </p>
        )}

        {error && (
          <div className="rounded-xl border border-danger/30 bg-danger-soft px-3 py-2 text-[12.5px] text-danger">
            {error}
          </div>
        )}

        {modes.length > 1 && (
          <div className="flex gap-1 rounded-xl border border-line bg-sunken p-0.5">
            {modes.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMode(m)}
                className={`flex-1 rounded-[10px] px-3 py-1.5 text-[12px] font-medium ${
                  mode === m ? 'bg-surface text-fg shadow-e1' : 'text-fg-muted'
                }`}
              >
                {m === 'complete'
                  ? task.type === 'REWORK'
                    ? 'Resolve'
                    : task.type === 'CIO_DECISION'
                      ? 'Decide'
                      : task.type === 'BPO_ASSESSMENT' || task.type === 'EFFORT_ASSESSMENT'
                        ? 'Complete'
                        : 'Approve'
                  : m === 'redirect'
                    ? 'Redirect'
                    : m === 'send-back'
                      ? 'Send back'
                      : 'Reassign'}
              </button>
            ))}
          </div>
        )}

        {mode === 'complete' && (
          <>
            {reviewAttachments.length > 0 && (
              <div className="space-y-2">
                <div className="text-[10.5px] font-semibold uppercase text-fg-subtle">
                  Attachments
                </div>
                {reviewAttachments.map((a) => (
                  <AttachmentRow
                    key={a._id || a.storageKey || a.name}
                    caseId={caseDoc._id}
                    attachment={a}
                  />
                ))}
              </div>
            )}

            {task.type === 'CIO_DECISION' && (
              <>
                <TextSelect
                  label="Decision"
                  value={cioDecision}
                  onChange={(e) => {
                    const next = e.target.value as 'approve' | 'reject' | 'rework';
                    setCioDecision(next);
                    if (
                      next === 'rework' &&
                      !CIO_REWORK_SECTIONS.includes(
                        scopedSection as (typeof CIO_REWORK_SECTIONS)[number],
                      )
                    ) {
                      setScopedSection(CIO_REWORK_SECTIONS[0]);
                    }
                  }}
                >
                  <option value="approve">Approve</option>
                  <option value="reject">Reject</option>
                  <option value="rework">Rework</option>
                </TextSelect>
                {cioDecision === 'rework' && (
                  <TextSelect
                    label="Section to rework"
                    value={
                      CIO_REWORK_SECTIONS.includes(
                        scopedSection as (typeof CIO_REWORK_SECTIONS)[number],
                      )
                        ? scopedSection
                        : CIO_REWORK_SECTIONS[0]
                    }
                    onChange={(e) =>
                      setScopedSection(e.target.value as (typeof SEND_BACK_SECTIONS)[number])
                    }
                  >
                    {CIO_REWORK_SECTIONS.map((s) => (
                      <option key={s} value={s}>
                        {sectionLabel(s)}
                      </option>
                    ))}
                  </TextSelect>
                )}
              </>
            )}

            {(task.type === 'BPO_ASSESSMENT' ||
              (task.type === 'REWORK' && task.scopedSection === 'scores.financial')) && (
              <>
                <TextInput
                  label="Estimated annual value (NGN)"
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  required
                  mono
                  value={annualValue}
                  error={annualTouched ? annualValueProblem(annualValue) || undefined : undefined}
                  onChange={(e) => {
                    // Kept exactly as typed so a minus sign is flagged instead of dropped.
                    setAnnualValue(e.target.value);
                    setAnnualTouched(true);
                  }}
                />
              </>
            )}

            {task.type === 'FINANCIAL_VALIDATION' && (
              <div className="space-y-3 rounded-xl border border-line bg-sunken px-3 py-3">
                <div className="text-[10.5px] font-semibold uppercase text-fg-subtle">
                  Financial basis (from assessment)
                </div>
                <p className="text-[12.5px] leading-data text-fg-muted">
                  {caseDoc.financialBasis?.trim() || 'No narrative provided.'}
                </p>
                <div className="text-[11px] text-fg-subtle">
                  Estimated annual value:{' '}
                  <span className="font-mono tnum text-fg">
                    ₦{Number(caseDoc.estimatedAnnualValueNgn || 0).toLocaleString()}
                  </span>
                  {caseDoc.financialScore != null && (
                    <>
                      {' '}
                      · mapped score{' '}
                      <span className="font-mono tnum text-fg">{caseDoc.financialScore}</span>
                    </>
                  )}
                </div>
                <ScoreSelect
                  label="Financial score (0–5)"
                  value={financialScore}
                  onChange={setFinancialScore}
                />
                <p className="text-[11.5px] leading-data text-fg-subtle">
                  The score is mapped from the estimated annual value. Change it only if you
                  disagree with it. A reason is then required.
                </p>
                {financialFiles.map((a) => (
                  <AttachmentRow
                    key={a._id || a.storageKey}
                    caseId={caseDoc._id}
                    attachment={a}
                  />
                ))}
              </div>
            )}

            {((task.type === 'EFFORT_ASSESSMENT' ||
              (allowEffortScoreEdit && task.type === 'EFFORT_VALIDATION') ||
              (task.type === 'REWORK' && task.scopedSection?.startsWith('scores.effort.')))) && (
              <>
                {EFFORT_KEYS.map((key) => (
                  <ScoreSelect
                    key={key}
                    label={`${readableScoreLabel(key)} (0–5)`}
                    anchors={scoreGuides[key]}
                    value={effort[key]}
                    error={scoreError(key)}
                    onChange={(n) => setEffort((p) => ({ ...p, [key]: n }))}
                  />
                ))}
              </>
            )}

            {(task.type === 'BPO_ASSESSMENT' ||
              task.type === 'VALUE_VALIDATION' ||
              (task.type === 'REWORK' && task.scopedSection?.startsWith('scores.value.'))) &&
              VALUE_KEYS.map((key) => (
                <ScoreSelect
                  key={key}
                  label={readableScoreLabel(key)}
                  anchors={scoreGuides[key]}
                  value={valueScores[key]}
                  error={scoreError(key)}
                  disabled={financialOnlyRework}
                  onChange={(n) => setValueScores((p) => ({ ...p, [key]: n }))}
                />
              ))}

            {task.type === 'REWORK' &&
              (task.scopedSection === 'intake.justification' ||
                task.scopedSection?.startsWith('gate1.')) && (
                <div className="rounded-xl border border-line bg-sunken px-3 py-3 text-[12.5px] text-fg-muted">
                  Intake / Gate 1 changes are edited on the intake form.{' '}
                  <Link className="font-medium text-brand-ink underline" to={`/intake/${caseDoc._id}`}>
                    Open intake
                  </Link>
                  , then mark this rework resolved.
                </div>
              )}

            {(task.type !== 'CIO_DECISION' || cioDecision !== 'approve') &&
            (task.type === 'CIO_DECISION' ||
              (task.type === 'VALUE_VALIDATION' &&
                valueScoresChanged(valueScores, caseDoc.valueScores)) ||
              financialScoreChanged ||
              task.type === 'REWORK' ||
              (allowEffortScoreEdit &&
                task.type === 'EFFORT_VALIDATION' &&
                effortScoresChanged(effort, caseDoc.effortScores)) ||
              reasonRequired(task.type)) && (
              <TextArea
                label={
                  task.type === 'GATE1_REGULATORY' ||
                  task.type === 'GATE1_RISK' ||
                  task.type === 'GATE1_STRATEGY'
                    ? 'Comment'
                    : task.type === 'VALUE_VALIDATION' ||
                        financialScoreChanged ||
                        (allowEffortScoreEdit && task.type === 'EFFORT_VALIDATION')
                      ? 'Reason for score change'
                      : 'Reason'
                }
                required={
                  task.type === 'REWORK' ||
                  (task.type === 'CIO_DECISION' && cioDecision !== 'approve') ||
                  task.type === 'VALUE_VALIDATION' ||
                  financialScoreChanged ||
                  (allowEffortScoreEdit && task.type === 'EFFORT_VALIDATION')
                }
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            )}

            <Button variant="primary" block loading={busy} onClick={handleComplete}>
              {completeActionLabel(task.type, { busy, isReopenedProducer, cioDecision })}
            </Button>
          </>
        )}

        {mode === 'redirect' && task.type === 'SOLUTION_CLEARANCE' && (
          <>
            <p className="text-[12.5px] leading-data text-fg-muted">
              Use this when an existing solution already meets the need. The request is closed as
              redirected and no further tasks are opened for it.
            </p>
            <TextInput
              label="Existing solution reference"
              required
              value={solutionReference}
              maxLength={MAX_SOLUTION_REFERENCE}
              error={referenceError || undefined}
              hint="The application, catalogue entry or ticket that already covers this request."
              onChange={(e) => {
                setSolutionReference(e.target.value);
                setReferenceError('');
              }}
            />
            <TextArea
              label="Comment"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
            <Button
              variant="destructive"
              block
              loading={busy}
              onClick={() => {
                if (!solutionReference.trim()) {
                  setReferenceError('Enter the existing solution reference.');
                  return;
                }
                return run(() =>
                  completeTask(task._id, {
                    outcome: 'Redirected',
                    solutionReference: solutionReference.trim(),
                    reason: reason.trim() || undefined,
                  }),
                );
              }}
            >
              Redirect request
            </Button>
          </>
        )}

        {mode === 'send-back' && sendBackSection && (
          <>
            <p className="text-[12.5px] leading-data text-fg-muted">
              This returns the work to the previous step.
            </p>
            <TextArea
              label="Reason"
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
            <Button
              variant="destructive"
              block
              loading={busy}
              onClick={() =>
                run(() => sendBackTask(task._id, { scopedSection: sendBackSection, reason }))
              }
            >
              Send back
            </Button>
          </>
        )}

        {mode === 'reassign' && isAdmin && (
          <>
            <AssigneePicker
              taskId={task._id}
              selected={assignee}
              onSelect={setAssignee}
              label="Assignee"
              required
            />
            <TextArea
              label="Reason"
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
            <Switch
              checked={resetSla}
              onChange={setResetSla}
              label="Restart the SLA clock"
              hint={
                resetSla
                  ? `The new assignee gets a fresh ${task.slaHours}-hour window starting now.`
                  : `Off: the due date stays as it is (${formatDueDate(task.dueAt)}).`
              }
            />
            <Button
              variant="soft"
              block
              loading={busy}
              onClick={() =>
                run(async () => {
                  if (!assignee) throw new Error('Choose who should take this task from the list.');
                  if (!reason.trim()) throw new Error('Enter a reason for the reassignment.');
                  await reassignTask(task._id, {
                    assigneeEmail: assignee.email,
                    reason: reason.trim(),
                    resetSla,
                  });
                  setAssignee(null);
                  setReason('');
                  setResetSla(false);
                })
              }
            >
              Reassign task
            </Button>
          </>
        )}
      </div>
    </Panel>
  );
}

function reasonRequired(type: string) {
  return ['GATE1_REGULATORY', 'GATE1_RISK', 'GATE1_STRATEGY'].includes(type);
}

function effortScoresChanged(
  next: EffortScores,
  prior?: EffortScores | null,
) {
  return (
    next.estimatedEffort !== prior?.estimatedEffort ||
    next.deliveryComplexity !== prior?.deliveryComplexity
  );
}

function completeActionLabel(
  type: string,
  opts: { busy: boolean; isReopenedProducer: boolean; cioDecision: string },
) {
  if (type === 'CIO_DECISION') {
    if (opts.cioDecision === 'reject') return 'Reject';
    if (opts.cioDecision === 'rework') return 'Rework';
    return 'Approve';
  }
  if (type === 'REWORK') return 'Resolve rework';
  if (type === 'BPO_ASSESSMENT' || type === 'EFFORT_ASSESSMENT') {
    return opts.isReopenedProducer ? 'Resubmit' : 'Submit';
  }
  return 'Approve';
}

const SCORE_LABELS: Record<string, string> = {
  customerImpact: 'Customer impact',
  strategicAlignment: 'Strategic alignment',
  riskCompliance: 'Risk and compliance',
  processEfficiency: 'Process efficiency',
  reachBreadth: 'Reach and breadth',
  estimatedEffort: 'Estimated effort',
  deliveryComplexity: 'Delivery complexity',
};

function readableScoreLabel(key: string) {
  if (SCORE_LABELS[key]) return SCORE_LABELS[key];
  const spaced = key.replace(/([A-Z])/g, ' $1').trim();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

function valueScoresChanged(next: ValueScores, prior?: ValueScores | null) {
  const keys: (keyof ValueScores)[] = [
    'customerImpact',
    'strategicAlignment',
    'riskCompliance',
    'processEfficiency',
    'reachBreadth',
  ];
  return keys.some((key) => next[key] !== prior?.[key]);
}

function ScoreSelect({
  label,
  value,
  anchors,
  disabled,
  error,
  onChange,
}: {
  label: string;
  /** Undefined means not scored yet. 0 is a real score. */
  value?: number;
  anchors?: string[];
  disabled?: boolean;
  error?: string;
  onChange: (n: number) => void;
}) {
  const [guideOpen, setGuideOpen] = useState(false);
  const [guideBox, setGuideBox] = useState<{ top: number; left: number; width: number } | null>(null);
  const guideAnchor = useRef<HTMLButtonElement>(null);
  const guide = (anchors || []).filter(Boolean);

  const openGuide = () => {
    const rect = guideAnchor.current?.getBoundingClientRect();
    if (!rect) {
      setGuideOpen(true);
      return;
    }
    const width = Math.min(288, window.innerWidth - 16);
    const height = 220;
    let left = rect.left;
    if (left + width > window.innerWidth - 8) {
      left = Math.max(8, rect.right - width);
    }
    let top = rect.bottom + 6;
    if (top + height > window.innerHeight - 8) {
      top = Math.max(8, rect.top - height - 6);
    }
    setGuideBox({ top, left, width });
    setGuideOpen(true);
  };

  return (
    <div>
      <div className="mb-1.5 flex items-center gap-1.5">
        <span className="text-[13px] font-semibold text-fg-muted">
          {label}
          {!disabled && <span className="ml-0.5 text-danger" aria-hidden="true">*</span>}
        </span>
        {guide.length > 0 && (
          <span
            className="relative inline-flex"
            onMouseEnter={openGuide}
            onMouseLeave={() => setGuideOpen(false)}
          >
            <button
              ref={guideAnchor}
              type="button"
              className="rounded-full p-0.5 text-fg-subtle hover:text-fg"
              aria-label={`Scoring guide for ${label}`}
            >
              <Info className="h-3.5 w-3.5" />
            </button>
            {guideOpen && guideBox && (
              <div
                className="fixed z-30 max-h-[min(16rem,70vh)] overflow-y-auto rounded-xl border border-line bg-surface p-3 shadow-e3"
                style={{ top: guideBox.top, left: guideBox.left, width: guideBox.width }}
              >
                <div className="mb-1.5 text-[10.5px] font-semibold uppercase text-fg-subtle">
                  Scoring guide
                </div>
                <ul className="space-y-1">
                  {guide.map((text, score) => (
                    <li
                      key={score}
                      className={`text-[11.5px] leading-data ${
                        score === value ? 'font-semibold text-fg' : 'text-fg-muted'
                      }`}
                    >
                      <span className="font-mono tnum">{score}</span>
                      <span> — {text}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </span>
        )}
      </div>
      <TextSelect
        value={value === undefined ? '' : String(value)}
        disabled={disabled}
        error={error}
        onChange={(e) => {
          if (e.target.value !== '') onChange(Number(e.target.value));
        }}
      >
        {value === undefined && (
          <option value="" disabled>
            Select a score
          </option>
        )}
        {[0, 1, 2, 3, 4, 5].map((n) => (
          <option key={n} value={n}>
            {n}
          </option>
        ))}
      </TextSelect>
    </div>
  );
}
