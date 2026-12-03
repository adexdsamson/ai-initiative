import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Download, RefreshCw, Trash2 } from 'lucide-react';
import {
  apiErrorMessage,
  downloadDecisionRecord,
  getCase,
  resumeCase,
  suspendCase,
} from '../../api/mosaic';
import type { CaseRouting, CaseScoring, CaseTask, ScoreAmendment, SubmissionReceipt, FormDefinition, MosaicCase } from '../../api/mosaicTypes';
import { BandBadge, Chip, StatusChip } from '../ui/Chip';
import { Button } from '../ui/Button';
import { EmptyState, Page, PageHeader, Skeleton, Tabs } from '../ui';
import { Alert } from '../ui/Alert';
import { submissionNotice } from './submissionNotice';
import { Panel } from '../ui/Panel';
import { SlaChip } from '../ui/SlaChip';
import { formatNumber, formatScore } from '../../design-system/tokens';
import type { Band, CaseStatus } from '../../design-system/tokens';
import { TaskPanel } from '../components/TaskPanel';
import { EffortRevision } from '../components/EffortRevision';
import { AttachmentRow } from '../components/AttachmentRow';
import { DiscardDraftDialog } from '../components/DiscardDraftDialog';
import { CaseTimeline } from '../components/CaseTimeline';
import { useAuth } from '../../context/AuthContext';
import { canManageMosaicAdmin } from '../roleHome';
import { canActOnTask, isCaseRequester } from '../../utils/taskAccess';
import { formatRequesterName } from '../../utils/userDisplay';
import { getAssignedRoleKeys } from '../../utils/access';
import { EFFORT_VALIDATOR_SCORE_EDIT } from '../effortValidatorScoreEdit';
import { saveBlobAsFile } from '../../utils/downloadFile';

const SCORE_LABELS: Record<string, string> = {
  customerImpact: 'Customer impact',
  strategicAlignment: 'Strategic alignment',
  riskCompliance: 'Risk and compliance',
  processEfficiency: 'Process efficiency',
  reachBreadth: 'Reach and breadth',
  estimatedEffort: 'Estimated effort',
  deliveryComplexity: 'Delivery complexity',
};

function labelForScore(key: string) {
  return SCORE_LABELS[key] || key;
}

/** "VALUE_VALIDATION" -> "value validation" */
function skippedStepLabel(taskType: string) {
  return taskType.replaceAll('_', ' ').toLowerCase();
}

function isOtherChoice(value?: string) {
  const v = String(value || '').trim().toLowerCase();
  return v === 'other' || v === 'others';
}

const SUSPENDABLE: CaseStatus[] = [
  'Resubmission',
  'Solution Clearance',
  'Gate 1 Validation',
  'Gate 2 Assessment',
  'Gate 2 Validation',
  'CIO Review',
  'Approved',
  'Deprioritized',
  'Rejected',
];

const VALUE_SCORE_ROLES = new Set(['BpoEvaluator', 'ValueValidator']);
const EFFORT_SCORE_ROLES = new Set(['EffortEvaluator', 'EffortValidator']);
const FINANCIAL_SCORE_ROLES = new Set(['FinancialValidator']);

function evaluationSections(organization: ReturnType<typeof useAuth>['activeOrganization']) {
  const all = { value: true, effort: true, financial: true };
  if (!organization) return all;
  const roles = getAssignedRoleKeys(organization);
  if (roles.includes('Cio')) return all;
  const value = roles.some((role) => VALUE_SCORE_ROLES.has(role));
  const effort = roles.some((role) => EFFORT_SCORE_ROLES.has(role));
  const financial = roles.some((role) => FINANCIAL_SCORE_ROLES.has(role));
  if (!value && !effort && !financial) return all;
  return { value, effort, financial };
}

function formatTaskWhen(value?: string) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(undefined, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

function taskPersonName(person?: CaseTask['completedBy']) {
  if (!person || typeof person === 'string') return '';
  return formatRequesterName(person, '');
}

export default function CaseDetailPage() {
  const { id = '' } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { activeOrganization, user } = useAuth();
  const [caseDoc, setCaseDoc] = useState<MosaicCase | null>(null);
  const [tasks, setTasks] = useState<CaseTask[]>([]);
  const [formDefinition, setFormDefinition] = useState<FormDefinition | null>(null);
  const [routing, setRouting] = useState<CaseRouting | null>(null);
  const [scoring, setScoring] = useState<CaseScoring | null>(null);
  /** Set once, right after a submission, from the state the intake page navigated with. */
  const [submitted, setSubmitted] = useState<{ caseId: string; receipt: SubmissionReceipt | null } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [holdBusy, setHoldBusy] = useState(false);
  const [holdError, setHoldError] = useState('');
  const [discardOpen, setDiscardOpen] = useState(false);
  const [tab, setTab] = useState('overview');
  const selectedTaskId = searchParams.get('task');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await getCase(id);
      setCaseDoc(data.case);
      setTasks(data.tasks || []);
      setFormDefinition(data.formDefinition);
      setRouting(data.routing ?? null);
      setScoring(data.scoring ?? null);
    } catch (err) {
      setError(apiErrorMessage(err, 'Failed to load case'));
      setCaseDoc(null);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  // Keep the confirmation in local state, then drop it from history so a refresh does not repeat it.
  useEffect(() => {
    const state = location.state as { returnTo?: string; submitted?: { caseId: string; receipt: SubmissionReceipt | null } } | null;
    if (!state?.submitted) return;
    setSubmitted(state.submitted);
    navigate(`${location.pathname}${location.search}`, {
      replace: true,
      state: state.returnTo ? { returnTo: state.returnTo } : null,
    });
  }, [location, navigate]);

  const openTasks = useMemo(() => tasks.filter((t) => t.status === 'Open'), [tasks]);
  const isRequester = isCaseRequester(caseDoc, user?.id);
  const actableOpenTasks = useMemo(
    () =>
      openTasks.filter((task) => canActOnTask(task, caseDoc, activeOrganization, user)),
    [openTasks, caseDoc, activeOrganization, user],
  );
  const caseSuspended = caseDoc?.status === 'Suspended';
  const selectedTask = caseSuspended
    ? null
    : actableOpenTasks.find((t) => t._id === selectedTaskId) || actableOpenTasks[0] || null;
  const showTaskPanel = Boolean(selectedTask);
  const scoreSections = evaluationSections(activeOrganization);
  const allowEffortScoreEdit =
    EFFORT_VALIDATOR_SCORE_EDIT &&
    getAssignedRoleKeys(activeOrganization).includes('EffortValidator');
  const [detailTaskId, setDetailTaskId] = useState<string | null>(null);

  const handleDownloadPdf = async () => {
    if (!caseDoc) return;
    try {
      const blob = await downloadDecisionRecord(caseDoc.caseId);
      saveBlobAsFile(blob, `${caseDoc.caseId}-decision.pdf`);
    } catch (err) {
      setError(apiErrorMessage(err, 'Decision PDF unavailable'));
    }
  };

  if (loading) {
    return (
      <Page>
        <Skeleton className="mb-4 h-24 w-full rounded-2xl" />
        <Skeleton className="h-64 w-full rounded-2xl" />
      </Page>
    );
  }

  if (error || !caseDoc) {
    return (
      <Page>
        <EmptyState
          title="Case unavailable"
          hint={error || 'Not found or you do not have access.'}
          action={
            <Link to="/requests" className="text-[13px] text-brand-ink">
              Back to requests
            </Link>
          }
        />
      </Page>
    );
  }

  const decided = ['Approved', 'Admitted', 'Deprioritized', 'Rejected'].includes(caseDoc.status);
  const isDraft = caseDoc.status === 'Draft';
  const isResubmission = caseDoc.status === 'Resubmission';
  const requesterCanEdit = isCaseRequester(caseDoc, user?.id) && (isDraft || isResubmission);
  const returnTo =
    (location.state as { returnTo?: string } | null)?.returnTo ||
    (selectedTaskId ? '/queue' : decided ? '/portfolio' : '/requests');
  const returnLabel =
    returnTo === '/queue' || returnTo === '/work-queue'
      ? 'Back to work queue'
      : returnTo === '/portfolio'
        ? 'Back to portfolio'
        : returnTo === '/admitted'
          ? 'Back to admitted requests'
          : 'Back to requests';
  const requesterName = formatRequesterName(caseDoc.requester);

  return (
    <Page>
      {requesterCanEdit && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-brand/40 bg-brand-soft px-4 py-3">
          <div>
            <div className="text-[13px] font-semibold text-brand-ink">
              {isResubmission
                ? 'Returned for resubmission'
                : caseDoc.submittedAt
                  ? 'Returned for intake edits'
                  : 'This is still a draft'}
            </div>
            <p className="text-[12.5px] text-fg-muted">
              {isResubmission
                ? caseDoc.resubmission?.returnTo === 'Gate 1 Validation'
                  ? 'Update the intake, then resubmit. It goes back to the Gate 1 reviewer, not Solution Clearance.'
                  : 'Update the intake, then resubmit. Gate 1 reviewers can keep working on their part until you resubmit.'
                : caseDoc.submittedAt
                  ? 'A reviewer sent this case back. Update the intake, then resubmit.'
                  : 'Continue intake to edit fields, attach evidence, and submit.'}
            </p>
          </div>
          <Link
            to={`/intake/${caseDoc._id}`}
            className="inline-flex h-10 items-center rounded-xl border border-brand bg-brand px-4 text-sm font-medium text-brand-fg"
          >
            {isResubmission || caseDoc.submittedAt ? 'Edit & resubmit' : 'Continue / submit'}
          </Link>
        </div>
      )}

      {submitted && submitted.caseId === caseDoc.caseId && (() => {
        const notice = submissionNotice(submitted.caseId, submitted.receipt);
        return (
          <Alert tone={notice.tone} onDismiss={() => setSubmitted(null)}>
            <strong className="font-semibold">{notice.headline}</strong> {notice.detail}
          </Alert>
        );
      })()}

      <PageHeader
        eyebrow={caseDoc.status === 'Draft' ? 'Draft' : caseDoc.caseId}
        title={caseDoc.title || 'Untitled case'}
        subtitle={[
          requesterName !== '—' ? `Requester: ${requesterName}` : null,
          isOtherChoice(caseDoc.groupDivision) ? (caseDoc.groupDivisionOther || 'Other') : caseDoc.groupDivision,
          caseDoc.projectType,
          isOtherChoice(caseDoc.platform) ? (caseDoc.platformOther || 'Others') : caseDoc.platform,
        ]
          .filter(Boolean)
          .join(' · ')}
        action={
          <div className="flex flex-wrap gap-2">
            <Button variant="ghost" size="sm" onClick={() => navigate(returnTo)}>
              {returnLabel}
            </Button>
            {requesterCanEdit && !isResubmission && !caseDoc.submittedAt && (
              <Link
                to={`/intake/${caseDoc._id}`}
                className="inline-flex h-8 items-center gap-2 rounded-lg border border-brand bg-brand px-3 text-[13px] font-medium text-brand-fg"
              >
                Edit draft
              </Link>
            )}
            {requesterCanEdit && !isResubmission && !caseDoc.submittedAt && (
              <Button
                variant="destructive"
                size="sm"
                icon={<Trash2 className="h-4 w-4" />}
                onClick={() => setDiscardOpen(true)}
              >
                Discard draft
              </Button>
            )}
            {isCaseRequester(caseDoc, user?.id) &&
              (caseDoc.status === 'Suspended' || SUSPENDABLE.includes(caseDoc.status as CaseStatus)) && (
                <Button
                  variant={caseDoc.status === 'Suspended' ? 'primary' : 'soft'}
                  size="sm"
                  loading={holdBusy}
                  onClick={async () => {
                    setHoldBusy(true);
                    setHoldError('');
                    try {
                      if (caseDoc.status === 'Suspended') await resumeCase(caseDoc.caseId);
                      else await suspendCase(caseDoc.caseId);
                      await load();
                    } catch (err) {
                      setHoldError(apiErrorMessage(err, 'Could not update this request'));
                    } finally {
                      setHoldBusy(false);
                    }
                  }}
                >
                  {caseDoc.status === 'Suspended' ? 'Resume' : 'Suspend'}
                </Button>
              )}
            <Button variant="ghost" size="sm" icon={<RefreshCw className="h-4 w-4" />} onClick={load}>
              Refresh
            </Button>
            {holdError && <span className="self-center text-[12.5px] text-danger">{holdError}</span>}
            {decided && (
              <Button
                variant="soft"
                size="sm"
                icon={<Download className="h-4 w-4" />}
                onClick={handleDownloadPdf}
              >
                Decision PDF
              </Button>
            )}
          </div>
        }
      />

      <Panel elevation={3} className="mb-4 overflow-hidden">
        <div className="flex flex-wrap items-start justify-between gap-4 px-6 pb-5 pt-5">
          <div className="flex flex-wrap items-center gap-2">
            <StatusChip status={caseDoc.status as CaseStatus} />
            {caseDoc.band && <BandBadge band={caseDoc.band as Band} />}
            {scoring && (
              <span
                title={
                  scoring.version == null
                    ? 'The scoring rubric is fixed when the BPO assessment is completed.'
                    : scoring.isCurrent === false
                      ? 'Scored under an older rubric and kept on it. A newer rubric has been published since; it only applies if the portfolio is reprioritised.'
                      : 'The scoring rubric this request was scored under.'
                }
              >
                <Chip mono tone={scoring.isCurrent === false ? 'warn' : 'neutral'}>
                  {scoring.version == null
                    ? 'Rubric: not scored yet'
                    : `Scored under rubric v${scoring.version}${
                        scoring.isCurrent === false && scoring.activeVersion
                          ? ` (current is v${scoring.activeVersion})`
                          : ''
                      }`}
                </Chip>
              </span>
            )}
            {routing && (
              <span
                title={
                  routing.pinned
                    ? 'The task routing this request was submitted under. Newer routing does not change it.'
                    : 'No task has opened for this request yet, so it follows the current routing.'
                }
              >
                <Chip mono>
                  Routing v{routing.version}
                  {routing.pinned ? '' : ' (current)'}
                </Chip>
              </span>
            )}
            {routing && routing.skippedTaskTypes.length > 0 && (
              <Chip tone="neutral">
                Skipped: {routing.skippedTaskTypes.map(skippedStepLabel).join(', ')}
              </Chip>
            )}
            {caseDoc.redirect?.solutionReference && (
              <Chip tone="info">Existing solution: {caseDoc.redirect.solutionReference}</Chip>
            )}
            {caseDoc.intakeRoute && caseDoc.intakeRoute !== 'standard' && (
              <Chip tone="info">
                Route:{' '}
                {caseDoc.intakeRoute === 'seabaas' ? 'SEABaaS' : 'Digital product'}
              </Chip>
            )}
            {typeof caseDoc.globalRank === 'number' && (
              <span className="font-mono text-[12px] font-semibold text-fg">
                Rank #{caseDoc.globalRank}
              </span>
            )}
            {caseDoc.status === 'Admitted' && caseDoc.admission?.rankAtAdmission && (
              <span className="font-mono text-[12px] font-semibold text-fg">
                Rank at admission #{caseDoc.admission.rankAtAdmission}
              </span>
            )}
          </div>
          <div className="grid grid-cols-3 gap-4">
            <Metric label="Priority" value={fmtScore(caseDoc.priorityScore)} />
            <Metric label="Value" value={fmtScore(caseDoc.valueScore)} />
            <Metric label="Effort" value={fmtScore(caseDoc.effortScore)} />
          </div>
        </div>
        <div className="grid grid-cols-3 gap-3 border-t border-line bg-sunken/60 px-6 py-4">
          {(['r1a', 'r1b', 'r2'] as const).map((key) => (
            <div key={key}>
              <div className="text-[10.5px] font-semibold uppercase tracking-wide text-fg-subtle">
                Gate 1 {key.toUpperCase()}
              </div>
              <div className="mt-1 text-[13px] font-medium text-fg">
                {caseDoc.gate1?.[key] || '—'}
                {caseDoc.gate1Certified?.[key] ? (
                  <span className="ml-2 text-[10.5px] text-success">certified</span>
                ) : null}
                {key === 'r1a' && caseDoc.gate1?.r1a === 'Yes' && caseDoc.gate1?.r1aImplementationDate ? (
                  <div className="mt-1 text-[12px] font-normal text-fg-muted">
                    Implementation: {caseDoc.gate1.r1aImplementationDate}
                  </div>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      </Panel>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className={`min-w-0 ${showTaskPanel ? 'xl:col-span-8' : 'xl:col-span-12'}`}>
          <Panel>
            <Tabs
              value={tab}
              onChange={setTab}
              tabs={[
                { id: 'overview', label: 'Overview' },
                { id: 'timeline', label: 'Timeline' },
                { id: 'scores', label: 'Evaluation' },
                { id: 'tasks', label: 'Tasks', count: tasks.length },
              ]}
            />
            <div className="px-5 py-5">
              {tab === 'overview' && (
                <div className="space-y-4">
                  {caseDoc.redirect?.solutionReference && (
                    <div className="rounded-xl border border-info/30 bg-info-soft px-4 py-3 text-[13px] leading-data text-fg">
                      <div className="mb-1 text-[10.5px] font-semibold uppercase text-fg-subtle">
                        Redirected to an existing solution
                      </div>
                      <div>
                        Solution reference:{' '}
                        <span className="font-mono font-semibold">{caseDoc.redirect.solutionReference}</span>
                      </div>
                      {caseDoc.redirect.reason ? (
                        <div className="mt-1 text-fg-muted">{caseDoc.redirect.reason}</div>
                      ) : null}
                      {caseDoc.redirect.redirectedAt ? (
                        <div className="mt-1 text-[11.5px] text-fg-subtle">
                          Redirected on {new Date(caseDoc.redirect.redirectedAt).toLocaleDateString()}
                        </div>
                      ) : null}
                      <p className="mt-2 text-[12px] text-fg-muted">
                        This request is closed. No further review tasks are opened for it.
                      </p>
                    </div>
                  )}
                  {caseDoc.decisionReason && (
                    <div className="rounded-xl border border-line bg-sunken px-4 py-3 text-[13px] leading-data text-fg-muted">
                      <div className="mb-1 text-[10.5px] font-semibold uppercase text-fg-subtle">
                        Decision reason
                      </div>
                      {caseDoc.decisionReason}
                    </div>
                  )}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="rounded-xl border border-line bg-sunken px-3 py-2">
                      <div className="text-[10.5px] font-medium text-fg-subtle">Requester</div>
                      <div className="mt-1 text-[13px] text-fg">{requesterName}</div>
                    </div>
                    {caseDoc.gate1?.r1a === 'Yes' && caseDoc.gate1?.r1aImplementationDate ? (
                      <div className="rounded-xl border border-line bg-sunken px-3 py-2">
                        <div className="text-[10.5px] font-medium text-fg-subtle">Implementation timeline</div>
                        <div className="mt-1 text-[13px] text-fg">{caseDoc.gate1.r1aImplementationDate}</div>
                      </div>
                    ) : null}
                    {Object.entries(caseDoc.formData || {}).map(([key, value]) => (
                      <div key={key} className="rounded-xl border border-line bg-sunken px-3 py-2">
                        <div className="text-[10.5px] font-medium text-fg-subtle">
                          {formDefinition?.fields?.find((f) => f.fieldId === key)?.label || key}
                        </div>
                        <div className="mt-1 text-[13px] text-fg whitespace-pre-wrap">
                          {String(value ?? '—')}
                        </div>
                      </div>
                    ))}
                  </div>
                  <div>
                    <div className="mb-2 text-[10.5px] font-semibold uppercase text-fg-subtle">
                      Attachments
                    </div>
                    {(caseDoc.attachments || []).length === 0 ? (
                      <p className="text-[13px] text-fg-muted">No attachments</p>
                    ) : (
                      <div className="space-y-2">
                        {(caseDoc.attachments || []).map((a, i) => (
                          <AttachmentRow
                            key={a._id || `${a.storageKey}-${i}`}
                            caseId={caseDoc._id}
                            attachment={a}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                  {caseDoc.financialBasis && (
                    <div>
                      <div className="mb-1 text-[10.5px] font-semibold uppercase text-fg-subtle">
                        Business justification
                      </div>
                      <p className="text-[13px] leading-data text-fg-muted">{caseDoc.financialBasis}</p>
                    </div>
                  )}
                </div>
              )}

              {tab === 'scores' && (
                <div className="space-y-5">
                  {scoreSections.value && (
                    <ScoreBlock
                      title="Value dimensions"
                      certified={caseDoc.valueCertified}
                      provenance="Entered by assessor"
                      entries={Object.entries(caseDoc.valueScores || {})}
                      amendments={(caseDoc.scoreAmendments || []).filter((a) => a.section === 'value')}
                    />
                  )}
                  {scoreSections.effort && (
                    <div>
                      <ScoreBlock
                        title="Effort dimensions"
                        certified={caseDoc.effortCertified}
                        provenance="Entered by assessor"
                        entries={Object.entries(caseDoc.effortScores || {})}
                        amendments={(caseDoc.scoreAmendments || []).filter((a) => a.section === 'effort')}
                      />
                      {allowEffortScoreEdit &&
                        caseDoc.effortCertified &&
                        !isRequester &&
                        (caseDoc.status === 'Gate 2 Validation' || caseDoc.status === 'CIO Review') &&
                        !tasks.some(
                          (task) => task.type === 'EFFORT_VALIDATION' && task.status === 'Open',
                        ) && (
                          <EffortRevision
                            caseId={caseDoc.caseId}
                            inCioReview={caseDoc.status === 'CIO Review'}
                            onRevised={async (taskId) => {
                              await load();
                              setSearchParams({ task: taskId });
                            }}
                          />
                        )}
                    </div>
                  )}
                  {scoreSections.financial && (
                  <div className="rounded-xl border border-line bg-sunken px-4 py-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="text-[10.5px] font-semibold uppercase text-fg-subtle">
                        Financial score
                      </div>
                      {caseDoc.financialScoreAmendment?.amendedScore != null ? (
                        <Chip tone="warn">Amended by Financial Validator</Chip>
                      ) : (
                        <Chip tone="neutral">Band-mapped from NGN</Chip>
                      )}
                      {caseDoc.financialCertified ? (
                        <Chip tone="success">Certified</Chip>
                      ) : caseDoc.financialScore === 0 ? (
                        <Chip tone="neutral">Validation not required</Chip>
                      ) : caseDoc.financialScore != null ? (
                        <Chip tone="warn">Pending financial validation</Chip>
                      ) : null}
                    </div>
                    <div className="mt-1 font-mono text-[15px] font-semibold tnum">
                      {fmtScore(caseDoc.financialScore)}
                    </div>
                    {caseDoc.financialScoreAmendment?.amendedScore != null && (
                      <p className="mt-2 text-[12px] leading-data text-fg">
                        The estimate mapped to a score of{' '}
                        <span className="font-mono font-semibold tnum">
                          {caseDoc.financialScoreAmendment.derivedScore}
                        </span>
                        . The Financial Validator changed it to{' '}
                        <span className="font-mono font-semibold tnum">
                          {caseDoc.financialScoreAmendment.amendedScore}
                        </span>
                        {amendmentWho(
                          caseDoc.financialScoreAmendment.amendedBy,
                          caseDoc.financialScoreAmendment.amendedAt,
                        )}
                        {caseDoc.financialScoreAmendment.reason
                          ? `: ${caseDoc.financialScoreAmendment.reason}`
                          : '.'}
                      </p>
                    )}
                    <p className="mt-2 text-[12px] leading-data text-fg-muted">
                      Not AI-scored. When BPO sets estimated annual value, the system maps it to a
                      0–5 band (e.g. ₦1–₦10M → 1). Finance certifies it, changes it with a reason, or sends it back.
                      {typeof caseDoc.estimatedAnnualValueNgn === 'number' && (
                        <>
                          {' '}
                          Current estimate:{' '}
                          <span className="font-mono tnum text-fg">
                            ₦{formatNumber(caseDoc.estimatedAnnualValueNgn, 0)}
                          </span>
                          .
                        </>
                      )}
                    </p>
                  </div>
                  )}
                  {(scoreSections.value || scoreSections.financial) && caseDoc.bpoAssessmentNarrative && (
                    <div>
                      <div className="mb-1 text-[10.5px] font-semibold uppercase text-fg-subtle">
                        BPO narrative
                      </div>
                      <p className="text-[13px] leading-data text-fg-muted">
                        {caseDoc.bpoAssessmentNarrative}
                      </p>
                    </div>
                  )}
                </div>
              )}

              {tab === 'timeline' && (
                <CaseTimeline
                  caseId={caseDoc._id}
                  refreshKey={`${caseDoc.status}:${caseDoc.updatedAt ?? ''}:${tasks
                    .map((task) => {
                      const holder =
                        typeof task.assignee === 'string' ? task.assignee : task.assignee?._id || '';
                      return `${task._id}:${holder}:${task.status}:${task.assignedAt ?? ''}`;
                    })
                    .join('|')}`}
                />
              )}

              {tab === 'tasks' && (
                <div className="space-y-2">
                  {tasks.length === 0 ? (
                    <EmptyState title="No tasks" hint="Tasks appear after submission." />
                  ) : (
                    tasks.map((task) => {
                      const open = detailTaskId === task._id;
                      const when = formatTaskWhen(task.completedAt);
                      const who = taskPersonName(task.completedBy);
                      const assigneeName = taskPersonName(task.assignee);
                      return (
                        <div
                          key={task._id}
                          className="overflow-hidden rounded-xl border border-line bg-surface"
                        >
                          <button
                            type="button"
                            aria-expanded={open}
                            className="flex w-full flex-wrap items-center justify-between gap-3 px-4 py-3 text-left hover:bg-raised"
                            onClick={() => {
                              setDetailTaskId(open ? null : task._id);
                              if (canActOnTask(task, caseDoc, activeOrganization, user)) {
                                setSearchParams({ task: task._id });
                              }
                            }}
                          >
                            <div>
                              <div className="text-[13px] font-medium tracking-header text-fg">
                                {task.type.replaceAll('_', ' ')}
                              </div>
                              <div className="font-mono text-[10.5px] text-fg-subtle">
                                {task.requiredRoleKey} · {task.status}
                                {task.scopedLabel ? ` · ${task.scopedLabel}` : ''}
                              </div>
                              {assigneeName && (
                                <div className="mt-0.5 text-[12px] text-fg-muted">
                                  Assigned to {assigneeName}
                                </div>
                              )}
                            </div>
                            {task.status === 'Open' && (
                              <SlaChip dueAt={task.dueAt} slaStatus={task.slaStatus} />
                            )}
                          </button>
                          {open && (
                            <dl className="grid gap-3 border-t border-line bg-sunken px-4 py-3 sm:grid-cols-2">
                              <div>
                                <dt className="text-[10.5px] font-semibold uppercase text-fg-subtle">
                                  Assigned to
                                </dt>
                                <dd className="mt-1 text-[12.5px] text-fg">
                                  {assigneeName || 'No named assignee'}
                                </dd>
                              </div>
                              <div>
                                <dt className="text-[10.5px] font-semibold uppercase text-fg-subtle">
                                  Completed by
                                </dt>
                                <dd className="mt-1 text-[12.5px] text-fg">
                                  {who || 'Not completed yet'}
                                </dd>
                              </div>
                              <div>
                                <dt className="text-[10.5px] font-semibold uppercase text-fg-subtle">
                                  When
                                </dt>
                                <dd className="mt-1 text-[12.5px] text-fg">
                                  {when || 'Not completed yet'}
                                </dd>
                              </div>
                              <div className="sm:col-span-2">
                                <dt className="text-[10.5px] font-semibold uppercase text-fg-subtle">
                                  Remark
                                </dt>
                                <dd className="mt-1 text-[12.5px] leading-data text-fg-muted">
                                  {task.reason?.trim() || 'No remark'}
                                </dd>
                              </div>
                            </dl>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              )}

            </div>
          </Panel>
        </div>

        {showTaskPanel && selectedTask ? (
        <div className="min-w-0 space-y-4 xl:col-span-4">
            <TaskPanel
              caseDoc={caseDoc}
              task={selectedTask}
              isAdmin={canManageMosaicAdmin(activeOrganization)}
              allowEffortScoreEdit={allowEffortScoreEdit}
              onDone={async () => {
                await load();
                setSearchParams({});
              }}
            />
        </div>
        ) : null}
      </div>

      <DiscardDraftDialog
        draft={discardOpen ? { _id: caseDoc._id, caseId: caseDoc.caseId, title: caseDoc.title } : null}
        onClose={() => setDiscardOpen(false)}
        onDiscarded={() => {
          setDiscardOpen(false);
          navigate('/requests', { replace: true });
        }}
      />
    </Page>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-[11px] font-medium text-fg-subtle">{label}</div>
      <div className="mt-1.5 font-mono text-[15px] font-semibold leading-data tnum text-fg">
        {value}
      </div>
    </div>
  );
}

/** " (by Name on 24 Nov 2026)" — leaves out whatever is not known. */
function amendmentWho(person?: CaseTask['completedBy'], when?: string, verb = 'by') {
  const name = taskPersonName(person);
  const date = formatTaskWhen(when);
  if (!name && !date) return '';
  return ` (${[name && `${verb} ${name}`, date && `on ${date}`].filter(Boolean).join(' ')})`;
}

/** Reasons that more than one changed dimension gave, with the dimensions they cover. */
function sharedAmendmentReasons(amendments: ScoreAmendment[]) {
  const byReason = new Map<string, string[]>();
  amendments.forEach((a) => {
    if (!a.reason) return;
    byReason.set(a.reason, [...(byReason.get(a.reason) || []), a.key]);
  });
  return [...byReason.entries()]
    .filter(([, keys]) => keys.length > 1)
    .map(([reason, keys]) => ({ reason, keys }));
}

function ScoreBlock({
  title,
  certified,
  provenance,
  entries,
  amendments = [],
}: {
  title: string;
  certified?: boolean;
  provenance?: string | null;
  entries: [string, unknown][];
  /** Scores a validator changed. Shown only for the dimensions that were changed. */
  amendments?: ScoreAmendment[];
}) {
  if (!entries.length) {
    return (
      <div className="rounded-xl border border-line bg-sunken px-4 py-3 text-[13px] text-fg-subtle">
        {title}: not scored yet
      </div>
    );
  }
  // A reason given for several dimensions is shown once, under the list, not on every row.
  const sharedReasons = sharedAmendmentReasons(amendments);
  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <div className="text-[10.5px] font-semibold uppercase tracking-wide text-fg-subtle">
          {title}
        </div>
        {provenance ? <Chip tone="neutral">{provenance}</Chip> : null}
        {certified ? (
          <Chip tone="success">Certified</Chip>
        ) : (
          <Chip tone="warn">Pending validation</Chip>
        )}
      </div>
      <div className="space-y-2.5">
        {entries.map(([key, val]) => {
          const amendment = amendments.find((a) => a.key === key);
          return (
            <div key={key} className="rounded-lg border border-line/70 bg-surface/60 px-3 py-2">
              <div className="flex items-center justify-between gap-3">
                <span className="flex flex-wrap items-center gap-2 text-[12px] text-fg-muted">
                  {labelForScore(key)}
                  {amendment ? <Chip tone="warn">Amended</Chip> : null}
                </span>
                <span className="font-mono text-[11.5px] leading-data tnum text-fg">
                  {typeof val === 'number' ? formatNumber(val, 1) : String(val)}
                </span>
              </div>
              {amendment ? (
                <p className="mt-1.5 text-[12px] leading-data text-fg">
                  Originally{' '}
                  <span className="font-mono font-semibold tnum">
                    {formatNumber(amendment.originalScore, 1)}
                  </span>
                  {amendmentWho(amendment.originalBy, amendment.originalAt, 'entered by')}. Changed to{' '}
                  <span className="font-mono font-semibold tnum">
                    {formatNumber(amendment.amendedScore, 1)}
                  </span>
                  {amendmentWho(amendment.amendedBy, amendment.amendedAt)}
                  {amendment.reason && !sharedReasons.some((r) => r.reason === amendment.reason)
                    ? `: ${amendment.reason}`
                    : '.'}
                </p>
              ) : null}
            </div>
          );
        })}
      </div>
      {sharedReasons.map(({ reason, keys }) => (
        <p key={reason} className="mt-2.5 text-[12px] leading-data text-fg">
          <span className="font-semibold">Reason for changing {keys.map(labelForScore).join(', ')}:</span>{' '}
          {reason}
        </p>
      ))}
    </div>
  );
}

function fmtScore(value?: number) {
  return typeof value === 'number' ? formatScore(value) : '—';
}
