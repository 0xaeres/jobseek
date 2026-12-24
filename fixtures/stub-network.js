// Loaded with node --import. Replaces every board and YC request, so tests never reach the network.
import { setTimeout as sleep } from 'node:timers/promises';
import { company, page, posting, postingPage } from './yc.js';

const asks = `About the role
You will build and run backend services for our payments product, with a small team in Bengaluru.
What we look for:
3+ years of backend experience
Strong Python and Go
Experience with observability and PostgreSQL
Comfort with Node.js
<img src=x onerror="window.injected=1">`;

// The full posting of the YC role. YC_POSTING=broken fails it, and YC_POSTING=pause asks for an hour's pause.
// It names no skill the summary lacks, so reading it does not move the role in a list.
const fullPosting = `About the role
<p>You will own the APIs that our first customers build on, and the Node.js services behind them.</p>
<ul><li>Design and run backend services</li><li>Talk to customers about what to build next</li></ul>
<p>We are a team of five in Bengaluru, and we ship to customers every week.</p>`;

const role = (board, title, extra = {}) => ({ title, jobUrl: `https://jobs.ashbyhq.com/${board}/${encodeURIComponent(title)}`,
  location: 'Bengaluru, India', publishedAt: new Date(Date.now() - 3 * 86400000).toISOString(), descriptionPlain: asks, ...extra });

const boards = Object.fromEntries(['sarvam', 'atlan', 'ema', 'kong', 'harvey'].map(board => [board, [
  role(board, 'Backend Engineer'), role(board, 'AI Engineer', { workplaceType: 'Hybrid' }), role(board, 'Senior Backend Engineer'),
  role(board, 'Platform Engineer', { publishedAt: undefined, descriptionPlain: asks.replace('3+', '9+') }), role(board, 'Sales Engineer')]]));
boards.small = [role('small', 'Backend Engineer')];
boards.bulk = Array.from({ length: 300 }, (_, i) => role('bulk', `Backend Engineer ${i + 1}` + (i % 9 ? '' : ', Payments Reconciliation, Ledger Infrastructure and Distributed Settlement Systems'),
  { publishedAt: i % 7 ? undefined : '2026-10-01' }));
// Roles that name mobile work in the title or the duties, and general titles that name no kind at all.
const plain = asks.replace('backend services for our payments product', 'our payments product').replace('backend experience', 'experience');
const general = ['Software Engineer II', 'Founding Engineer', 'Product Engineer'].map(title => role('mixed', title, { descriptionPlain: plain }));
boards.mixed = [role('mixed', 'Android Engineer'), role('mixed', 'iOS Engineer', { publishedAt: undefined, descriptionPlain: asks.replace('3+', '7+') }),
  role('mixed', 'Software Engineer, Payments', { descriptionPlain: plain + '\nBuild our mobile apps.' }), ...general];
boards.general = general;
// For a mobile search: one role of each group, and boards where the focused or every role asks for far more years.
const far = plain.replace('3+', '15+');
const senior = [role('senior', 'iOS Engineer', { descriptionPlain: far }), role('senior', 'Product Engineer', { descriptionPlain: far })];
boards.senior = senior;
boards.topheavy = [senior[0], general[1]];
boards.ladder = [role('ladder', 'Android Engineer', { descriptionPlain: plain }), general[1], ...senior];
boards.many = [role('many', 'Android Engineer'), ...Array.from({ length: 300 }, (_, i) => role('many', `Software Engineer ${i + 1}`, { descriptionPlain: plain }))];

globalThis.fetch = async input => {
  const url = String(input);
  if (url.endsWith('/hiring.json')) return Response.json([company('nimbus-ai')]);
  if (url.startsWith('https://www.ycombinator.com/')) {
    await sleep(Number(process.env.YC_DELAY ?? 0));
    if (url.includes('/jobs/')) {
      if (process.env.YC_POSTING === 'broken') return new Response('', { status: 500 });
      if (process.env.YC_POSTING === 'pause') return new Response('', { status: 429, headers: { 'retry-after': '3600' } });
      return new Response(postingPage(fullPosting));
    }
    return new Response(page([posting('nimbus-ai', { title: 'Founding Backend Engineer', salaryRange: process.env.YC_PAY ?? '' })]));
  }
  const jobs = boards[url.split('/').at(-1)];
  if (!jobs) throw new Error('Blocked in tests: ' + url);
  return Response.json({ jobs });
};
