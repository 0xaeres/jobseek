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

import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const postings = Array.from({length:6},(_,i)=>({company:'Company '+i,title:'Engineer',jobText:'Posting '+i+' '.repeat(1)+'builds a search service for teams that need answers from their own documents quickly.'}));

test('Evaluation resumes 36 calls, hides version labels and runs six postings at once', async () => {
  const {evaluate} = await import('../eval/writing.mjs');
  const dir = mkdtempSync(join(tmpdir(),'writing-'));
  let calls = 0, active = 0, peak = 0;
  async function wait() {
    calls++;
    peak = Math.max(peak,++active);
    await new Promise(resolve=>setImmediate(resolve));
    active--;
  }
  const sent = [];
  // Only the new build has a second read.
  const writers = [async input => { await wait(); sent.push(input.jobText); return {letter:'plain',outreach:'plain email'}; },
    async () => { await wait(); return {letter:'specific',outreach:'specific email',unsupported:[{document:'letter',text:'specific'}],unchecked:[]}; }];
  const counts = {claude:0,codex:0};
  const judge = async (provider,prompt) => {
    await wait();
    counts[provider]++;
    const data = JSON.parse(prompt.split('\n').at(-1));
    assert.deepEqual(Object.keys(data).sort(),['A','B','posting','resume']);
    assert.ok(!prompt.includes('private@example.org') && !prompt.includes('unsupported'));
    for (const point of ['understanding of the product beyond repeating the posting','believable, specific reason this person wants this role',
      'one coherent picture','sounds? like a person','true to the resume'])
      assert.match(prompt,new RegExp(point));
    const choice = data.A.letter === 'specific' ? 'A':'B';
    return {letter:choice,email:choice};
  };
  const resume = {basics:{name:'Candidate',email:'private@example.org'}};
  const run = () => evaluate({writers,judge,dir,postings,resume});
  assert.equal((await run()).keep,true);
  assert.equal((await run()).letters,6);
  assert.equal(calls,36);
  assert.deepEqual(counts,{claude:12,codex:12});
  assert.equal(peak,6);
  // The writer sees the company and role with the posting, as the app sends them.
  assert.ok(sent.includes('Company 0\nEngineer\n'+postings[0].jobText));
  const pair = readFileSync(join(dir,'posting-1.md'),'utf8');
  for (const part of ['Company 0','plain email','specific email','## Old letter','## New email','Unsupported by the second read','- letter: specific'])
    assert.ok(pair.includes(part),part);
  assert.equal(readdirSync(dir).filter(f=>f.endsWith('.md')).length,6);
});

test('Evaluation reads six postings from a file', async () => {
  const {readPostings} = await import('../eval/writing.mjs');
  const file = join(mkdtempSync(join(tmpdir(),'postings-')),'postings.json');
  const write = value => writeFileSync(file,JSON.stringify(value));
  write(postings);
  assert.deepEqual(readPostings(file),postings);
  for (const bad of [{},postings.slice(1),[...postings,postings[0]],Array(6).fill(postings[0]),
    [...postings.slice(1),{company:'x',title:'y',jobText:'short'}],[...postings.slice(1),{title:'y',jobText:postings[0].jobText+' z'}]]) {
    write(bad);
    assert.throws(()=>readPostings(file),/six/,JSON.stringify(bad).slice(0,80));
  }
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

test('The cache version follows every lib file of both builds and the evaluation itself', async () => {
  const {version} = await import('../eval/writing.mjs');
  const roots = [0,1].map(() => mkdtempSync(join(tmpdir(),'root-')));
  for (const root of roots) {
    mkdirSync(join(root,'lib'));
    mkdirSync(join(root,'eval'));
    for (const file of ['lib/builder.js','lib/impact.js','eval/writing.mjs']) writeFileSync(join(root,file),file);
  }
  const self = join(roots[1],'eval/writing.mjs');
  let last = version(roots,self);
  assert.equal(version(roots,self),last);
  for (const file of [join(roots[0],'lib/impact.js'),join(roots[1],'lib/impact.js'),self]) {
    writeFileSync(file,'changed '+file);
    assert.notEqual(version(roots,self),last,file);
    last = version(roots,self);
  }
});
