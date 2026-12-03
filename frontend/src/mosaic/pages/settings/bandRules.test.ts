import test from 'node:test';
import assert from 'node:assert/strict';
import {
  coverageIssues,
  NO_UPPER_LIMIT,
  overlapMessage,
  PRIORITY_COVERAGE,
  FINANCIAL_COVERAGE,
  topBandIndex,
  withUnlimitedTop,
} from './bandRules.ts';

type Band = { band: string; min: number; max: number };
const name = (row: Band) => `priority band ${row.band}`;
const full = (): Band[] => [
  { band: 'P1', min: 3.75, max: 5 },
  { band: 'P2', min: 2.5, max: 3.74 },
  { band: 'P3', min: 1.25, max: 2.49 },
  { band: 'P4', min: 0, max: 1.24 },
];
const spec = { ...PRIORITY_COVERAGE, name };

test('bands that cover 0 to 5 with no gap or overlap have no issues', () => {
  assert.deepEqual(coverageIssues(full(), spec), []);
});

test('an overlap is named on the band being edited', () => {
  const rows = full();
  rows[1] = { band: 'P2', min: 2.5, max: 3.9 };
  assert.match(overlapMessage(rows, 1, name) ?? '', /Overlaps priority band P1/);
  assert.match(overlapMessage(rows, 0, name) ?? '', /Overlaps priority band P2/);
  assert.equal(overlapMessage(full(), 1, name), undefined);
});

test('bands that only touch overlap', () => {
  const rows: Band[] = [
    { band: 'P1', min: 3.5, max: 5 },
    { band: 'P2', min: 0, max: 3.5 },
  ];
  assert.ok(overlapMessage(rows, 0, name));
});

test('a gap names both bands and where the next one must start', () => {
  const rows = full();
  rows[1] = { band: 'P2', min: 2.5, max: 3.5 };
  const issues = coverageIssues(rows, spec);
  assert.equal(issues.length, 1);
  assert.deepEqual(issues[0].rows, [1, 0]);
  assert.match(issues[0].message, /priority band P1 must start at 3\.51/);
});

test('the bottom must be 0 and the top must be 5', () => {
  const low = full();
  low[3] = { band: 'P4', min: 0.5, max: 1.24 };
  assert.match(coverageIssues(low, spec)[0].message, /lowest band, so it must start at 0/);
  const high = full();
  high[0] = { band: 'P1', min: 3.75, max: 4.5 };
  assert.match(coverageIssues(high, spec)[0].message, /highest band, so it must end at 5/);
});

test('more than two decimal places is refused for priority bands', () => {
  const rows = full();
  rows[1] = { band: 'P2', min: 2.5, max: 3.745 };
  assert.match(coverageIssues(rows, spec)[0].message, /two decimal places/);
});

test('invalid or overlapping ranges are left to their own messages', () => {
  const rows = full();
  rows[1] = { band: 'P2', min: 3, max: 2 };
  assert.deepEqual(coverageIssues(rows, spec), []);
});

test('naira bands are checked in whole numbers with no upper limit at the top', () => {
  type Fin = { score: number; min: number; max: number };
  const fin = (rows: Fin[]) => coverageIssues(rows, { ...FINANCIAL_COVERAGE, name: (r: Fin) => `band ${r.score}` });
  assert.deepEqual(
    fin([
      { score: 0, min: 0, max: 0 },
      { score: 1, min: 1, max: 1000 },
      { score: 2, min: 1001, max: Number.MAX_SAFE_INTEGER },
    ]),
    [],
  );
  assert.match(
    fin([
      { score: 0, min: 0, max: 0 },
      { score: 1, min: 1, max: 1000 },
      { score: 2, min: 2000, max: Number.MAX_SAFE_INTEGER },
    ])[0].message,
    /band 2 must start at 1001/,
  );
  assert.match(
    fin([
      { score: 0, min: 0, max: 0 },
      { score: 1, min: 1, max: 1000 },
    ])[0].message,
    /highest band/,
  );
});

test('the band with the highest minimum is the top band and gets no upper limit', () => {
  const rows = [
    { score: 0, min: 0, max: 0 },
    { score: 2, min: 1001, max: 5000 },
    { score: 1, min: 1, max: 1000 },
  ];
  assert.equal(topBandIndex(rows), 1);
  const fixed = withUnlimitedTop(rows);
  assert.equal(fixed[1].max, NO_UPPER_LIMIT);
  assert.equal(fixed[0].max, 0);
  assert.equal(rows[1].max, 5000); // the input is not changed
  assert.equal(withUnlimitedTop(fixed), fixed); // already unlimited: same array back
});
