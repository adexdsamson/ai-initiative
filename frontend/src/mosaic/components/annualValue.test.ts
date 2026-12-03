import assert from 'node:assert/strict';
import test from 'node:test';
import { annualValueProblem, parseAnnualValue } from './annualValue.ts';

test('a negative amount is refused, not turned into a positive one', () => {
  for (const text of ['-5000', ' -5000', '-0', '−5000', '-5,000', '5000-', '--1']) {
    assert.match(annualValueProblem(text), /cannot be negative/, text);
    assert.equal(parseAnnualValue(text), null, text);
  }
});

test('whole naira amounts are accepted, with or without thousands commas', () => {
  assert.equal(annualValueProblem('0'), '');
  assert.equal(parseAnnualValue('0'), 0);
  assert.equal(parseAnnualValue('5000'), 5000);
  assert.equal(parseAnnualValue(' 250000000 '), 250000000);
  assert.equal(parseAnnualValue('5,000'), 5000);
  assert.equal(parseAnnualValue('1,250,000'), 1250000);
});

test('blank, decimal and malformed amounts are refused', () => {
  assert.equal(annualValueProblem(''), 'Enter the estimated annual value.');
  assert.equal(annualValueProblem('   '), 'Enter the estimated annual value.');
  for (const text of ['12.5', '1e3', '0x10', 'abc', '5 000', '1,2,3', '12,34', '₦5000']) {
    assert.match(annualValueProblem(text), /whole number of naira/, text);
    assert.equal(parseAnnualValue(text), null, text);
  }
});

test('an amount beyond what can be stored exactly is refused', () => {
  assert.match(annualValueProblem('99999999999999999999'), /too large/);
});
