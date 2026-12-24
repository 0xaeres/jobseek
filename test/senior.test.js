import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rank } from '../lib/rank.js';
import { today } from '../ui/next.js';

const now = '2026-12-24T00:00:00Z';
const listing = { title: 'Backend Engineer', location: 'Pune', eligibility: 'confirmed' };
// Three years of work, to the day: 1095.75 days.
const work = [{ startDate: '2020-01-01T00:00:00Z', endDate: '2022-12-31T18:00:00Z' }];
const ask = (description, resume = { work }, extra) => rank({ ...listing, description, ...extra }, resume, {}, now);
const senior = (...given) => ask(...given).senior;

test('A role is senior when it asks for 2 or more years beyond the resume', () => {
  assert.equal(senior('5+ years of experience'), true);
  assert.equal(senior('4+ years of experience'), false);
  assert.equal(senior('1+ years of experience'), false);
  // Shown as "3.0 years", but the unrounded 3.04 leaves less than 2.
  const longer = { work: [{ startDate: '2020-01-01', endDate: '2023-01-15' }] };
  assert.equal(senior('5 years of experience', longer), false);
  const shorter = { work: [{ startDate: '2020-01-01', endDate: '2022-12-30' }] };
  assert.equal(senior('5 years of experience', shorter), true);
});

test('A title, silence or a resume without dated work makes no role senior', () => {
  assert.equal(senior('', { work }, { title: 'Staff Backend Engineer' }), false);
  assert.equal(senior('We build things'), false);
  for (const resume of [{}, { work: [] }, { work: [{ position: 'Engineer' }] }, { work: [{ startDate: 'soon' }] }])
    assert.equal(senior('15+ years of experience', resume), false);
});

test('The resume in use decides', () => {
  const long = { work: [{ startDate: '2016-01-01' }] };
  assert.equal(senior('8+ years of experience'), true);
  assert.equal(senior('8+ years of experience', long), false);
});

test('A range written with "to" asks for its lower number, and other scores stay', () => {
  for (const text of ['5 to 8 years of experience', '5 TO 8 yrs experience', '5-8 years of experience', '5 – 8 years of experience', '5+ years of experience', '5 years of experience'])
    assert.deepEqual([ask(text).components.experience, senior(text)], [9, true], text);
  assert.equal(senior('3 to 8 years building APIs'), false);
  // "to" without a number on both sides is no range.
  assert.equal(ask('Up to 8 years of experience').components.experience, 0);
});

const role = (id, extra) => ({ id, company: id, title: 'Engineer', url: 'https://a.example/' + id, status: 'open', inProfile: true, focus: 'title', senior: false, ...extra });
const show = roles => today({ prefs: { chosen: true }, roles }, new Date(now));
const picks = roles => show(roles).best.map(job => job.id);

test('Today suggests a senior role only when no focused or general role is left', () => {
  const old = role('old', { senior: true }), oldGeneral = role('old-general', { senior: true, focus: '' });
  assert.deepEqual(picks([old, oldGeneral, role('general', { focus: '' }), role('focused')]), ['focused', 'general']);
  assert.deepEqual(picks([old, role('general', { focus: '' })]), ['general']);
  assert.deepEqual(picks([oldGeneral, old]), ['old', 'old-general']);
  assert.deepEqual(picks([oldGeneral]), ['old-general']);
  const [step] = show([old]).steps;
  assert.deepEqual([step.kind, step.title], ['read', 'Read a senior role, at Old']);
  assert.match(step.why, /at least 2 more years than your resume shows/);
});

test('A saved senior role still gets its application step', () => {
  const { steps, best } = show([role('old', { senior: true, saved: true })]);
  assert.deepEqual(steps.map(step => step.href), ['applications/new/old']);
  assert.deepEqual(best, []);
});
