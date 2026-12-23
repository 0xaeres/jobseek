import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applicationStep, today } from '../ui/next.js';
import { missing } from '../ui/resume.js';

const now = new Date(2026, 11, 23, 12);
const app = extra => ({ slug: 'a', title: 'Engineer', company: 'Acme', status: 'draft', progress: { letter: true, letterClaims: 0, emailClaims: 0 }, ...extra });
const kind = extra => applicationStep(app(extra), now).kind;

test('An application names the first thing still missing', () => {
  assert.equal(kind({ progress: undefined }), 'letter');
  assert.equal(kind({ progress: { letter: true, letterClaims: 1, emailClaims: 2 } }), 'claims');
  assert.match(applicationStep(app({ progress: { letter: true, emailClaims: 2 } }), now).href, /outreach$/);
  assert.equal(kind(), 'apply');
  assert.equal(kind({ followUpAt: '2026-12-20' }), 'apply');
  assert.equal(kind({ followUpAt: '2026-12-20', progress: { letter: true, sent: true } }), 'followUp');
  assert.equal(kind({ status: 'applied' }), 'date');
  assert.equal(kind({ status: 'applied', followUpAt: '2026-12-30' }), 'wait');
  assert.equal(kind({ status: 'applied', followUpAt: '2026-12-23' }), 'followUp');
  assert.equal(kind({ status: 'interviewing', followUpAt: '2026-12-30' }), 'prepare');
  assert.equal(kind({ status: 'rejected', followUpAt: '2026-12-01' }), 'closed');
});

test('Today puts unsaved and due work before new roles, and never offers a role twice', () => {
  const role = extra => ({ id: '1', company: 'acme', title: 'Engineer', url: 'https://a.example/1', status: 'open', inProfile: true, focus: 'title', ...extra });
  const prefs = { chosen: true };
  const list = given => today({ prefs, ...given }, now).steps.map(step => step.kind);
  assert.deepEqual(list({ roles: [role(), role({ id: '2', url: 'https://a.example/2', saved: true })], draft: { title: 'X' },
    apps: [app(), app({ slug: 'b', status: 'applied', followUpAt: '2026-12-20' })] }), ['review', 'followUp', 'apply', 'tailor', 'read']);
  assert.deepEqual(list({ roles: [role({ saved: true })], apps: [app({ jobUrl: 'https://a.example/1', status: 'applied', followUpAt: '2026-12-30' })] }), ['search']);
  assert.deepEqual(today({ prefs: { chosen: false } }, now).steps.map(step => step.kind), ['preferences']);
});

test('Today puts this profile first, then saved roles of others, and general roles last', () => {
  const role = (id, extra) => ({ id, company: id, title: 'Engineer', url: 'https://a.example/' + id, status: 'open', inProfile: true, focus: 'title', ...extra });
  const general = role('general', { focus: '' }), other = role('other', { saved: true, inProfile: false, focus: null });
  const show = roles => today({ prefs: { chosen: true }, roles }, now);
  const hrefs = roles => show(roles).steps.map(step => step.href);
  // The server lists by score, so a general role can come first.
  const roles = [general, other, role('focused', { focus: 'duties' }), role('saved', { saved: true }), role('saved-general', { saved: true, focus: '' })];
  assert.deepEqual(hrefs(roles), ['applications/new/saved', 'applications/new/saved-general', 'jobs/focused', 'applications/new/other']);
  assert.deepEqual(show(roles).best.map(job => job.id), ['focused', 'general']);
  assert.deepEqual(hrefs([general, other]), ['applications/new/other', 'jobs/general']);
  assert.match(show([general]).steps[0].title, /^Read a role with a general title, at General$/);
  assert.match(show([general]).steps[0].why, /does not name the kind of role you want/);
});

test('The resume guide names one missing part at a time and then stops', () => {
  assert.equal(missing({}).path, 'basics.email');
  assert.equal(missing({ basics: { email: 'a@b.example' } }).path, 'work.add');
  assert.equal(missing({ basics: { email: 'a@b.example', summary: 'x' }, projects: [{}], skills: [{}] }), undefined);
});
