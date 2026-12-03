import assert from 'node:assert/strict';
import test from 'node:test';
import {
  collectIntakeIssues,
  firstStepWithIssue,
  issuesForSteps,
  issuesFromApiData,
  stepForIssueKey,
} from './intakeIssues.ts';
import type { CaseIntakePayload, FormDefinition } from '../../api/mosaicTypes';

const emptyForm: CaseIntakePayload = {
  title: '',
  groupDivision: '',
  projectType: '',
  platform: '',
  financialBasis: '',
  gate1: { r1a: '', r1b: '', r2: '' },
  formData: {},
  attachments: [],
};

const keys = (issues: { key: string }[]) => issues.map((issue) => issue.key);

test('an empty form lists every missing field at once, not just the first', () => {
  const issues = collectIntakeIssues(emptyForm, null);
  assert.deepEqual(
    keys(issues).filter((key) => !key.startsWith('gate1.')),
    ['title', 'groupDivision', 'projectType', 'platform', 'financialBasis'],
  );
  assert.deepEqual(keys(issues).filter((key) => key.startsWith('gate1.')), ['gate1.r1a', 'gate1.r1b', 'gate1.r2']);
  assert.equal(issues.find((issue) => issue.key === 'projectType')?.message, 'Select a project type.');
});

test('fields from the form definition are flagged by their own id and label, whatever they are called', () => {
  const formDef = {
    version: 3,
    fields: [
      { fieldId: 'businessOwner', label: 'Business owner', type: 'text', required: true },
      { fieldId: 'budgetCode', label: 'Budget code', type: 'text', required: true, minLength: 6 },
      { fieldId: 'region', label: 'Region', type: 'select', required: true, options: ['North'] },
      { fieldId: 'notes', label: 'Notes', type: 'textarea', required: false },
    ],
    documentCategories: [],
  } as unknown as FormDefinition;

  const form = { ...emptyForm, formData: { budgetCode: 'abc' } };
  const issues = collectIntakeIssues(form, formDef).filter((issue) => issue.key.startsWith('formData.'));
  assert.deepEqual(
    issues.map((issue) => [issue.key, issue.message]),
    [
      ['formData.businessOwner', 'Business owner is required.'],
      ['formData.budgetCode', 'Budget code needs at least 6 characters.'],
      ['formData.region', 'Region is required.'],
    ],
  );

  // Renaming the field in the definition changes the key and message with no code change.
  const renamed = {
    ...formDef,
    fields: [{ fieldId: 'accountable', label: 'Accountable executive', type: 'text', required: true }],
  } as unknown as FormDefinition;
  assert.deepEqual(
    collectIntakeIssues(emptyForm, renamed)
      .filter((issue) => issue.key.startsWith('formData.'))
      .map((issue) => issue.key),
    ['formData.accountable'],
  );
});

test('required evidence is flagged per category by its id', () => {
  const formDef = {
    version: 1,
    fields: [],
    documentCategories: [{ categoryId: 'regulatoryEvidence', label: 'Regulatory evidence', required: true }],
  } as unknown as FormDefinition;
  const issues = collectIntakeIssues(emptyForm, formDef).filter((issue) => issue.key.startsWith('evidence.'));
  assert.deepEqual(issues, [
    { key: 'evidence.regulatoryEvidence', message: 'Upload the required evidence: Regulatory evidence.' },
  ]);
});

test('issues are sorted by step and can be filtered to the steps being left', () => {
  const issues = collectIntakeIssues(emptyForm, null);
  assert.equal(firstStepWithIssue(issues), 'basics');
  assert.ok(issuesForSteps(issues, ['gate1']).every((issue) => stepForIssueKey(issue.key) === 'gate1'));
  assert.equal(firstStepWithIssue([]), null);
});

test('the server issues are read as they come, with no field list on this side', () => {
  const parsed = issuesFromApiData({
    error: 'Missing required fields',
    issues: [
      { field: 'evidence.riskEvidence', message: 'Upload the required evidence: Risk evidence.' },
      { field: 'formData.anything', message: 'Anything is required.' },
      { field: 'title', message: 'Enter a title.' },
      { nonsense: true },
    ],
  });
  assert.deepEqual(keys(parsed || []), ['title', 'formData.anything', 'evidence.riskEvidence']);
  assert.equal(issuesFromApiData({ error: 'Failed' }), null);
  assert.equal(issuesFromApiData(undefined), null);
});
