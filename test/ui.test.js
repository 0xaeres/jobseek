import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyEdits, joinEmail, outdated, place, splitEmail, wordDiff } from '../ui/edits.js';
import { blocks } from '../ui/posting.js';
import { assign, filled, hint, keyOf, rewrite, tidy } from '../ui/resume.js';
import { age, companyName, companySlug, followUp, httpsUrl, inDays, sentence, whereabouts } from '../ui/text.js';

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

test('Kept edits change only their field, carry bold text and refuse to undo newer wording', () => {
  const resume = { basics: { name: 'A' }, work: [{ name: 'Acme', highlights: ['Old line', 'Other'], emphasis: [{ line: 'Old line', phrase: 'Old' }] }, { name: 'New Co' }], skills: [{ name: 'Tools', keywords: ['Go'] }] };
  const edits = [{ field: 'work.0.highlights.0', before: 'Old line', after: 'New line', bold: 'New' }, { field: 'work.1.highlights.0', before: '', after: 'First' },
    { field: 'skills.0.keywords', before: ['Go'], after: ['Go', 'SQL'] }];
  const next = applyEdits(resume, edits);
  assert.deepEqual(next.work, [{ name: 'Acme', highlights: ['New line', 'Other'], emphasis: [{ line: 'New line', phrase: 'New' }] }, { name: 'New Co', highlights: ['First'] }]);
  assert.deepEqual(next.skills[0].keywords, ['Go', 'SQL']);
  assert.equal(resume.work[0].highlights[0], 'Old line');
  assert.deepEqual(outdated(resume, edits), []);
  assert.deepEqual(outdated(next, edits).map(e => e.field), edits.map(e => e.field));
  assert.equal(place('work.0.highlights.1', resume), 'Acme, bullet 2');
  assert.equal(place('answers.0.answer', resume), 'Your answer');
  assert.equal(place('work.7.highlights.0', resume), 'work, bullet 1');
});

test('A word comparison keeps unchanged words and marks the rest', () => {
  assert.deepEqual(wordDiff('Cut deploy time to 12 minutes', 'Reduced deploy time from 40 to 12 minutes'),
    [['gone', 'Cut'], ['new', 'Reduced'], ['same', ' deploy time'], ['new', ' from 40'], ['same', ' to 12 minutes']]);
  assert.deepEqual(wordDiff('', 'New'), [['new', 'New']]);
  assert.deepEqual(wordDiff('Same', 'Same'), [['same', 'Same']]);
});

test('An email keeps its subject, blank lines and spaces while typing', () => {
  assert.deepEqual(splitEmail('Subject: Hello \n\n\nHi'), { subject: 'Hello ', body: '\nHi' });
  assert.deepEqual(splitEmail('No subject here'), { subject: '', body: 'No subject here' });
  assert.deepEqual(splitEmail(undefined), { subject: '', body: '' });
  for (const email of [{ subject: 'A: b', body: 'Hi\n\nBye ' }, { subject: '', body: 'x' }, { subject: 'Only', body: '' }]) assert.deepEqual(splitEmail(joinEmail(email)), email);
  assert.equal(joinEmail({ subject: '', body: '' }), '');
});

test('A flagged edit says which of its new terms the resume already uses', async () => {
  const { elsewhere } = await import('../ui/edits.js');
  const resume = { work: [{ highlights: ['Built a Solana platform.', 'Wrote Go services with C++ parts.'] }] };
  assert.deepEqual(elsewhere('Check terminology (Solana, Rust, C++)', resume), ['Solana', 'C++']);
  assert.deepEqual(elsewhere('Check terminology (Sol)', resume), []);
  assert.deepEqual(elsewhere('Confirm new figures or units (9)', resume), []);
});

test('A location reads once and without office codes', () => {
  assert.equal(whereabouts('Bengaluru, KA, India / Bengaluru, Karnataka, India'), 'Bengaluru, Karnataka, India');
  assert.equal(whereabouts('IN-Bangalore-MSO'), 'Bangalore, India');
  assert.equal(whereabouts('IN-Pune'), 'Pune, India');
  assert.equal(whereabouts('Bangalore; Bengaluru, India'), 'Bengaluru, India');
  assert.equal(whereabouts('Noida , Uttar Pradesh , India'), 'Noida, Uttar Pradesh, India');
  assert.equal(whereabouts('Delhi, Delhi'), 'Delhi');
  assert.equal(whereabouts('tamil nadu'), 'Tamil Nadu');
  // Different places all stay.
  assert.equal(whereabouts('Remote, India; Remote, Israel'), 'Remote, India / Remote, Israel');
  assert.equal(whereabouts('Hyderabad/Bangalore'), 'Hyderabad / Bangalore');
  assert.equal(whereabouts('Remote - India'), 'Remote - India');
  assert.equal(whereabouts('Remote; Remote, India'), 'Remote / Remote, India');
  assert.equal(whereabouts(''), '');
  assert.equal(whereabouts(undefined), '');
});

test('One change to a resume leaves everything else as it was, and blank lines are not saved', () => {
  const resume = { $schema: 'x', basics: { name: 'A', extra: ['', 1] }, work: [{ name: 'Acme', odd: { a: [''] }, highlights: ['One', ''] }, { name: 'Other' }], custom: ['', 'kept'] };
  const next = assign(resume, 'work.0.name', 'Acme Ltd');
  assert.deepEqual(next, { ...resume, work: [{ ...resume.work[0], name: 'Acme Ltd' }, resume.work[1]] });
  assert.equal(next.work[1], resume.work[1]);
  assert.equal(keyOf(next.work[0]), keyOf(resume.work[0]));
  assert.notEqual(keyOf(next.work[1]), keyOf(next.work[0]));
  assert.deepEqual(assign({ basics: { name: 'A' } }, 'basics.location.city', 'Pune'), { basics: { name: 'A', location: { city: 'Pune' } } });
  assert.deepEqual(assign({ basics: { name: 'A', url: 'x' } }, 'basics.url'), { basics: { name: 'A' } });
  assert.deepEqual(filled(next), { ...next, work: [{ ...next.work[0], highlights: ['One'] }, next.work[1]] });
  assert.deepEqual(filled({ basics: { label: 'B' } }), { basics: { label: 'B', name: '' } });
  assert.deepEqual(filled({}), {});
});

test('A malformed resume is made safe to edit, and a sound one is unchanged', () => {
  const sound = { basics: { name: 'A', profiles: [{ network: 'X', note: 3 }] }, work: [{ highlights: ['a'], emphasis: [{ line: 'a', phrase: 'a' }] }], languages: [{ language: 'Hindi' }] };
  assert.deepEqual(tidy(sound), sound);
  assert.deepEqual(tidy({ basics: { name: 'Odd', profiles: 'nope', location: [] }, work: [{ name: 'W', highlights: 'one bullet' }, 'junk'], skills: [{ keywords: 'Go' }], projects: [{ keywords: 5 }], education: null }),
    { basics: { name: 'Odd', profiles: [], location: {} }, work: [{ name: 'W', highlights: ['one bullet'] }, {}], skills: [{ keywords: ['Go'] }], projects: [{ keywords: [] }], education: [] });
  for (const bad of [null, 'x', [1]]) assert.deepEqual(tidy(bad), {});
});

test('Bold print follows an edited bullet while its phrase survives', () => {
  const entry = { highlights: ['Cut time to 12 minutes', 'Other'], emphasis: [{ line: 'Cut time to 12 minutes', phrase: '12 minutes', by: 'x' }] };
  const next = rewrite(entry, 0, 'Reduced time to 12 minutes');
  assert.deepEqual(next, { highlights: ['Reduced time to 12 minutes', 'Other'], emphasis: [{ line: 'Reduced time to 12 minutes', phrase: '12 minutes', by: 'x' }] });
  // Broken for a moment while typing: the mark waits on the last line that had it.
  const broken = rewrite(next, 0, 'Reduced time');
  assert.deepEqual(broken.emphasis, next.emphasis);
  // A twin of the line keeps its own mark.
  assert.equal(rewrite({ ...entry, highlights: [entry.highlights[0], entry.highlights[0]] }, 1, 'Cut it to 12 minutes').emphasis.length, 2);
  assert.deepEqual(rewrite({ highlights: ['a'] }, 0, 'b'), { highlights: ['b'] });
});

test('A bullet gets at most one quiet hint', () => {
  assert.equal(hint('Cut deploy time from 40 to 12 minutes'), '');
  assert.equal(hint('Handles 10k jobs per second'), '');
  assert.match(hint('Reduced deploy time for every team'), /how much/i);
  assert.match(hint('Responsible for the deploy pipeline'), /what changed/i);
  assert.match(hint('Reduced costs 5% ' + 'and more words '.repeat(20)), /two printed lines/);
  assert.equal(hint(''), '');
  assert.equal(hint('Draft'), '');
});
