import test from 'node:test';
import assert from 'node:assert/strict';
import { score, newFigures } from '../eval/writing.mjs';

const ballots = (letter,email) => [false,true,false,true].map(swapped => ({
  swapped,letter:letter === swapped ? 'A':'B',email:email === swapped ? 'A':'B',unsupported:[]}));
test('Blind scoring reverses swapped votes and requires four wins in each category with no unsupported figures', () => {
  const cases = Array.from({length:6},(_,i)=>({votes:ballots(i<4,i>=2),oldUnsupported:[],unsupported:[]}));
  assert.deepEqual(score(cases),{letters:4,emails:4,oldUnsupported:0,unsupported:0,keep:true});
  cases[0].oldUnsupported.push('99%');
  assert.equal(score(cases).oldUnsupported,1);
  assert.equal(score(cases).keep,true);
  cases[0].unsupported.push('99%');
  assert.equal(score(cases).keep,false);
  cases[0].unsupported = [];
  cases[2].votes[0].email = 'A';
  cases[2].votes[1].email = 'B';
  assert.equal(score(cases).keep,false);
});

import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('Evaluation resumes 36 calls, hides version labels and limits concurrency to three', async () => {
  const {evaluate} = await import('../eval/writing.mjs');
  const dir = mkdtempSync(join(tmpdir(),'writing-'));
  let calls = 0, active = 0, peak = 0;
  async function wait() {
    calls++;
    peak = Math.max(peak,++active);
    await new Promise(resolve=>setImmediate(resolve));
    active--;
  }
  const writers = ['plain','specific'].map(letter => async () => {
    await wait();
    return {letter,outreach:letter};
  });
  const counts = {claude:0,codex:0};
  const judge = async (provider,prompt) => {
    await wait();
    counts[provider]++;
    const data = JSON.parse(prompt.split('\n').at(-1));
    assert.deepEqual(Object.keys(data).sort(),['A','B','posting','resume']);
    assert.ok(!prompt.includes('private@example.org'));
    const choice = data.A.letter === 'specific' ? 'A':'B';
    return {letter:choice,email:choice};
  };
  const postings = Array.from({length:6},(_,i)=>'Posting '+i);
  const resume = {basics:{name:'Candidate',email:'private@example.org'}};
  const run = () => evaluate({writers,judge,dir,postings,resume});
  assert.equal((await run()).keep,true);
  assert.equal((await run()).letters,6);
  assert.equal(calls,36);
  assert.deepEqual(counts,{claude:12,codex:12});
  assert.equal(peak,3);
});

test('Both writers count only new figures',()=>{
  const evidence = {work:[{highlights:['From 70 ms to 20 ms, saving 50 ms.']}]};
  for (const letter of ['20 ms','20 ms then 70 ms'])
    assert.deepEqual(newFigures({letter,outreach:'30%'},evidence,''),['30%']);
});

test('Posting numbers support company facts only',()=>{
  const posting = 'Your team supports 500 users.';
  const draft = {letter:posting,outreach:'Supported 500 users at scale.'};
  assert.deepEqual(newFigures(draft,{basics:{}},posting),['500users']);
});
