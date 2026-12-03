import assert from 'node:assert/strict';
import test from 'node:test';
import {
  disputedDimension,
  initialEffortScores,
  initialValueScores,
  unscoredDimensions,
} from './scoreEntry.ts';

test('a fresh assessment starts with every dimension empty, not at 3', () => {
  assert.deepEqual(initialValueScores(undefined, undefined), {});
  assert.deepEqual(initialEffortScores(undefined), {});
});

test('scores the case already holds are kept for revising or approving', () => {
  assert.deepEqual(initialValueScores({ customerImpact: 4, reachBreadth: 0 }, undefined), {
    customerImpact: 4,
    reachBreadth: 0,
  });
  assert.deepEqual(initialEffortScores({ estimatedEffort: 2, deliveryComplexity: 5 }), {
    estimatedEffort: 2,
    deliveryComplexity: 5,
  });
});

test('a proposal fills in only where no score is held', () => {
  const out = initialValueScores({ customerImpact: 1 }, {
    customerImpact: { score: 5 },
    riskCompliance: { score: 2 },
  });
  assert.deepEqual(out, { customerImpact: 1, riskCompliance: 2 });
});

test('a reworked dimension starts empty so it has to be scored again', () => {
  assert.equal(disputedDimension('scores.value.customerImpact'), 'customerImpact');
  assert.equal(disputedDimension('scores.effort.deliveryComplexity'), 'deliveryComplexity');
  assert.equal(disputedDimension('gate1.r1a'), null);
  assert.equal(disputedDimension('scores.financial'), null);
  assert.equal(disputedDimension(undefined), null);
  assert.deepEqual(
    initialValueScores({ customerImpact: 4, riskCompliance: 3 }, undefined, 'scores.value.customerImpact'),
    { riskCompliance: 3 },
  );
  assert.deepEqual(
    initialEffortScores(
      { estimatedEffort: 2, deliveryComplexity: 5 },
      'scores.effort.estimatedEffort',
    ),
    { deliveryComplexity: 5 },
  );
  assert.deepEqual(
    initialEffortScores(
      { estimatedEffort: 2, deliveryComplexity: 5 },
      'scores.effort',
    ),
    {},
  );
});

test('a reopened effort assessment is blocked until the disputed dimension is scored', () => {
  assert.deepEqual(
    unscoredDimensions({
      taskType: 'EFFORT_ASSESSMENT',
      scopedSection: 'scores.effort.estimatedEffort',
      valueScores: {},
      effortScores: { deliveryComplexity: 5 },
    }),
    ['estimatedEffort'],
  );
  assert.deepEqual(
    unscoredDimensions({
      taskType: 'EFFORT_ASSESSMENT',
      scopedSection: 'scores.effort.estimatedEffort',
      valueScores: {},
      effortScores: { estimatedEffort: 2, deliveryComplexity: 5 },
    }),
    [],
  );
});

test('a reopened value validation is blocked until the disputed dimension is scored', () => {
  assert.deepEqual(
    unscoredDimensions({
      taskType: 'VALUE_VALIDATION',
      scopedSection: 'scores.value.customerImpact',
      valueScores: { strategicAlignment: 3, riskCompliance: 3, processEfficiency: 3, reachBreadth: 3 },
      effortScores: {},
    }),
    ['customerImpact'],
  );
});

const base = { valueScores: {}, effortScores: {} };

test('BPO assessment needs all five value dimensions, and 0 counts as scored', () => {
  assert.equal(unscoredDimensions({ ...base, taskType: 'BPO_ASSESSMENT' }).length, 5);
  assert.deepEqual(
    unscoredDimensions({
      taskType: 'BPO_ASSESSMENT',
      valueScores: { customerImpact: 0, strategicAlignment: 3, riskCompliance: 3, processEfficiency: 3 },
      effortScores: {},
    }),
    ['reachBreadth'],
  );
  assert.deepEqual(
    unscoredDimensions({
      taskType: 'BPO_ASSESSMENT',
      valueScores: { customerImpact: 0, strategicAlignment: 0, riskCompliance: 0, processEfficiency: 0, reachBreadth: 0 },
      effortScores: {},
    }),
    [],
  );
});

test('a financial-only rework does not ask for value scores', () => {
  assert.deepEqual(unscoredDimensions({ ...base, taskType: 'BPO_ASSESSMENT', financialOnlyRework: true }), []);
});

test('effort assessment needs both effort dimensions', () => {
  assert.deepEqual(unscoredDimensions({ ...base, taskType: 'EFFORT_ASSESSMENT' }), [
    'estimatedEffort',
    'deliveryComplexity',
  ]);
  assert.deepEqual(
    unscoredDimensions({ taskType: 'EFFORT_ASSESSMENT', valueScores: {}, effortScores: { estimatedEffort: 1, deliveryComplexity: 0 } }),
    [],
  );
});

test('effort validation only asks for scores when the validator may edit them', () => {
  assert.deepEqual(unscoredDimensions({ ...base, taskType: 'EFFORT_VALIDATION' }), []);
  assert.equal(unscoredDimensions({ ...base, taskType: 'EFFORT_VALIDATION', allowEffortScoreEdit: true }).length, 2);
});

test('a value rework needs only the disputed dimension', () => {
  assert.deepEqual(
    unscoredDimensions({ ...base, taskType: 'REWORK', scopedSection: 'scores.value.customerImpact' }),
    ['customerImpact'],
  );
  assert.deepEqual(unscoredDimensions({ ...base, taskType: 'REWORK', scopedSection: 'gate1.r1a' }), []);
});

test('a CIO effort rework needs only the named dimension', () => {
  assert.deepEqual(
    unscoredDimensions({
      taskType: 'REWORK',
      scopedSection: 'scores.effort.estimatedEffort',
      valueScores: {},
      effortScores: { deliveryComplexity: 2 },
    }),
    ['estimatedEffort'],
  );
  assert.deepEqual(
    unscoredDimensions({
      taskType: 'EFFORT_ASSESSMENT',
      scopedSection: 'scores.effort.deliveryComplexity',
      valueScores: {},
      effortScores: { estimatedEffort: 2 },
    }),
    ['deliveryComplexity'],
  );
});

test('an Effort Validator send-back needs both effort scores', () => {
  assert.deepEqual(
    unscoredDimensions({
      taskType: 'EFFORT_ASSESSMENT',
      scopedSection: 'scores.effort',
      valueScores: {},
      effortScores: { deliveryComplexity: 2 },
    }),
    ['estimatedEffort'],
  );
});

test('tasks that do not score are never blocked', () => {
  for (const taskType of ['SOLUTION_CLEARANCE', 'GATE1_RISK', 'FINANCIAL_VALIDATION', 'CIO_DECISION']) {
    assert.deepEqual(unscoredDimensions({ ...base, taskType }), [], taskType);
  }
});
