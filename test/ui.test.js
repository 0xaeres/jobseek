import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blocks } from '../ui/posting.js';
import { age, companyName, companySlug, followUp, httpsUrl, inDays, sentence } from '../ui/text.js';

test('A posting becomes headings, paragraphs and lists', () => {
  assert.deepEqual(blocks(`ABOUT ACME

Acme builds payment tools for small shops across India.

WHAT YOU WILL DO

 - Own the ledger service

 - Improve tail latency`), [
    { type: 'heading', text: 'About Acme' },
    { type: 'text', text: 'Acme builds payment tools for small shops across India.' },
    { type: 'heading', text: 'What you will do' },
    { type: 'list', items: ['Own the ledger service', 'Improve tail latency'] }
  ]);
});

test('Lines under a requirements heading are a list even without bullet marks', () => {
  assert.deepEqual(blocks(`As an engineer you will help the platform team grow its services.
What we look for:
5+ years of backend work
Bachelor's Degree
Promote teamwork
About Acme
Acme is a company that builds tools for shops, and it has done so for ten years.`), [
    { type: 'text', text: 'As an engineer you will help the platform team grow its services.' },
    { type: 'heading', text: 'What we look for' },
    { type: 'list', items: ['5+ years of backend work', "Bachelor's Degree", 'Promote teamwork'] },
    { type: 'heading', text: 'About Acme' },
    { type: 'text', text: 'Acme is a company that builds tools for shops, and it has done so for ten years.' }
  ]);
});

test('Empty and markup-like postings stay plain text', () => {
  assert.deepEqual(blocks(''), []);
  assert.deepEqual(blocks('<script>alert(1)</script> is what this long line says.'),
    [{ type: 'text', text: '<script>alert(1)</script> is what this long line says.' }]);
});

test('Company slugs read as names and names map back to slugs', () => {
  assert.equal(companyName('hevodata'), 'Hevo Data');
  assert.equal(companyName('stripe'), 'Stripe');
  assert.equal(companyName('bolna-ai'), 'Bolna AI');
  assert.equal(companyName('Already Named'), 'Already Named');
  assert.equal(companySlug('hevo data'), 'hevodata');
  assert.equal(companySlug('Glean'), 'gleanwork');
  assert.equal(companySlug('Unlisted Co'), 'Unlisted Co');
});

test('Ranking reasons become sentences', () => {
  assert.equal(sentence('Role matches applied ai'), 'The role matches your applied AI focus.');
  assert.equal(sentence('Matching skills: Python, Go (skills list), Redis (skills list)'),
    'Your work shows Python. Your skills list also names Go and Redis, without an example.');
  assert.equal(sentence('6.2 years of work history for 5 years requested'), 'You have 6.2 years of work history. It asks for 5.');
  assert.equal(sentence('Verify India eligibility'), 'Check that it accepts applicants in India.');
  assert.equal(sentence('Something new'), 'Something new.');
});

test('Dates are local, missing dates say so, and overdue follow-ups are in words', () => {
  const now = new Date(2026, 11, 22, 21);
  assert.equal(age('', now), 'Date not given');
  assert.equal(age(new Date(2026, 11, 22, 1).toISOString(), now), 'Today');
  assert.equal(age(new Date(2026, 11, 19, 12).toISOString(), now), '3 days ago');
  assert.equal(inDays(7, now), '2026-12-29');
  assert.deepEqual(followUp('2026-12-22', now), { due: true, text: 'Follow up today' });
  assert.deepEqual(followUp('2026-12-20', now), { due: true, text: 'Follow-up 2 days overdue' });
  assert.deepEqual(followUp('2026-12-29', now), { due: false, text: 'Follow up 29 Dec' });
  assert.equal(followUp(null, now), null);
});

test('Only https links are followed', () => {
  assert.equal(httpsUrl('https://jobs.example.com/1'), 'https://jobs.example.com/1');
  for (const bad of ['http://example.com', 'javascript:alert(1)', '', undefined]) assert.equal(httpsUrl(bad), undefined);
});
