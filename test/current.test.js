import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runDiscovery } from '../lib/discover.js';
import { savePreferences, search } from '../lib/jobs.js';
import { listings, remember } from '../lib/listings.js';

const DAY = 86400000;
function temporaryStore(t, boards) {
  const old = process.env.JOBSEEK_DATA;
  const dir = mkdtempSync(join(tmpdir(), 'jobseek-current-'));
  process.env.JOBSEEK_DATA = dir;
  t.after(() => {
    if (old === undefined) delete process.env.JOBSEEK_DATA;
    else process.env.JOBSEEK_DATA = old;
    rmSync(dir, { recursive: true });
  });
  savePreferences({ roleFamilies: ['backend'], boards });
}
// A role as it is stored, under the address the board gives it.
const stored = (board, extra) => {
  const url = `https://jobs.ashbyhq.com/${board}/1`;
  remember([{ id: createHash('sha256').update(url).digest('hex'), url, source: 'ashby', company: board, title: 'Backend Engineer',
    location: 'Bengaluru, India', eligibility: 'confirmed', description: '', ...extra }]);
};
// Answers the boards and the YC directory, and records which boards were asked for.
function network(t) {
  const asked = [];
  t.mock.method(globalThis, 'fetch', async url => {
    if (url.endsWith('/hiring.json')) return Response.json([]);
    const board = url.split('/').at(-1);
    asked.push(board);
    const job = { title: 'Backend Engineer', location: 'Bengaluru, India', jobUrl: `https://jobs.ashbyhq.com/${board}/1`, descriptionPlain: 'Build APIs' };
    // The same position under a second address, which a search leaves out.
    return Response.json({ jobs: [job, { ...job, jobUrl: job.jobUrl.replace(/1$/, '2') }] });
  });
  return asked;
}

test('A job board role records when it was last read, and one stored without a date is not called open', async t => {
  temporaryStore(t, ['ashby:dated']);
  stored('dated');
  assert.equal(listings()[0].status, 'unknown');
  network(t);
  const before = Date.now();
  const { results } = await search({});
  assert.equal(results[0].status, 'open');
  assert.ok(Date.parse(listings()[0].verifiedAt) >= before);
});

test('A launch a day later reads each searched board once and stores no second copy of a position', async t => {
  temporaryStore(t, ['ashby:daily']);
  stored('daily', { verifiedAt: new Date(Date.now() - 2 * DAY).toISOString() });
  const asked = network(t);
  await Promise.all([search({}), runDiscovery({}, {})]);
  await runDiscovery({}, {});
  assert.deepEqual(asked, ['daily']);
  assert.deepEqual(listings().map(job => job.status), ['open']);
});

test('A role stored without a date is read again when its board is not one of the searched ones', async t => {
  temporaryStore(t, ['ashby:other']);
  stored('found');
  const asked = network(t);
  await runDiscovery({}, {});
  await runDiscovery({}, {});
  assert.deepEqual(asked, ['found']);
  assert.equal(listings().find(job => job.company === 'found').status, 'open');
});
