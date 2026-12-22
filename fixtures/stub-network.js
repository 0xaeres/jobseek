// Loaded with node --import. Replaces every board and YC request, so tests never reach the network.
import { setTimeout as sleep } from 'node:timers/promises';
import { company, page, posting } from './yc.js';

const asks = `About the role
You will build and run backend services for our payments product, with a small team in Bengaluru.
What we look for:
3+ years of backend experience
Strong Python and Go
Experience with observability and PostgreSQL
Comfort with Node.js
<img src=x onerror="window.injected=1">`;

const role = (board, title, extra = {}) => ({ title, jobUrl: `https://jobs.ashbyhq.com/${board}/${encodeURIComponent(title)}`,
  location: 'Bengaluru, India', publishedAt: new Date(Date.now() - 3 * 86400000).toISOString(), descriptionPlain: asks, ...extra });

const boards = Object.fromEntries(['sarvam', 'atlan', 'ema', 'kong', 'harvey'].map(board => [board, [
  role(board, 'Backend Engineer'), role(board, 'AI Engineer', { workplaceType: 'Hybrid' }), role(board, 'Senior Backend Engineer'),
  role(board, 'Platform Engineer', { publishedAt: undefined, descriptionPlain: asks.replace('3+', '9+') }), role(board, 'Sales Engineer')]]));
boards.small = [role('small', 'Backend Engineer')];
boards.bulk = Array.from({ length: 300 }, (_, i) => role('bulk', `Backend Engineer ${i + 1}` + (i % 9 ? '' : ', Payments Reconciliation, Ledger Infrastructure and Distributed Settlement Systems'),
  { publishedAt: i % 7 ? undefined : '2026-10-01' }));

globalThis.fetch = async input => {
  const url = String(input);
  if (url.endsWith('/hiring.json')) return Response.json([company('nimbus-ai')]);
  if (url.startsWith('https://www.ycombinator.com/')) {
    await sleep(Number(process.env.YC_DELAY ?? 0));
    return new Response(page([posting('nimbus-ai', { title: 'Founding Backend Engineer' })]));
  }
  const jobs = boards[url.split('/').at(-1)];
  if (!jobs) throw new Error('Blocked in tests: ' + url);
  return Response.json({ jobs });
};
