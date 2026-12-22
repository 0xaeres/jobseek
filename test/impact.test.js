import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { withFake } from '../fixtures/fake-helper.js';
import { assess, checkClaim, editableFields } from '../lib/impact.js';
import { build } from '../lib/builder.js';
import { render } from '../lib/render.js';

const team = 'We built a support agent with RAG.';
const measured = 'Cut latency from 80 ms to 20 ms by caching retrieval results.';
const resume = {
  basics: { name:'Candidate' },
  work: [{name:'Support',highlights:[team,measured]}],
  projects: [{name:'Search',highlights:['Measured 40% recall on 50 labeled queries.']}]
};
const suggestion = {
  field:'work.0.highlights.0', outcome:'', measure:'', contribution:'', text:'',
  reason:'Clarify personal ownership.', emphasis:''
};

test('general review takes no instruction, asks one question and passes answers separately', async () => withFake('reply', async dir => {
  const reply = {requirements:[],edits:[{...suggestion, contribution:team, measure:'40%'}],
    question:'Which component did you build?', company:'',title:'',letter:'',outreach:''};
  writeFileSync(join(dir,'reply.json'), JSON.stringify(reply));
  const first = await build({resume,provider:'claude'});
  assert.equal(first.edits.length,0);
  assert.deepEqual(first.feedback[0].evidence,{outcome:'',measure:'',contribution:''});
  assert.equal(first.question,reply.question);
  assert.equal(readFileSync(join(dir,'calls'),'utf8'),'x');
  const answers = [{question:first.question, answer:'I implemented query rewriting.'}];
  await build({resume,provider:'claude',answers});
  const prompt = readFileSync(join(dir,'prompt'),'utf8');
  assert.match(prompt,/XYZ/);
  assert.ok(prompt.includes(JSON.stringify(answers)));
  assert.equal(readFileSync(join(dir,'calls'),'utf8'),'xx');
}));

test('quotes stay with their source bullet and one change cannot erase adjacent bullets', () => {
  const item = {...suggestion, field:'work.0.highlights.1', outcome:'Cut latency', measure:'80 ms to 20 ms',
    contribution:'caching retrieval results', text:'Reduced latency from 80 ms to 20 ms by caching retrieval results.', emphasis:'80 ms to 20 ms'};
  const result = assess(editableFields(resume), [item, item, {...item,field:'work.0.highlights'}, {...item,field:'work.0.name'}]);
  assert.equal(result.edits.length,1);
  assert.equal(result.edits[0].before, measured);
  assert.equal(result.edits[0].warning,'');
  assert.equal(result.edits[0].bold,item.emphasis);
  assert.equal(result.feedback[0].evidence.contribution,item.contribution);
  assert.deepEqual(resume.work[0].highlights,[team,measured]);
});

test('flags borrowed metrics, substring matches, changed units, reversed comparisons and inflated ownership', () => {
  const {edits} = assess(editableFields(resume), [{...suggestion, text:'Led the team and improved recall by 40%.'}]);
  assert.match(edits[0].warning,/40%/);
  assert.match(edits[0].warning,/ownership/);
  assert.match(checkClaim('Measured 80%','Measured 8%'),/8%/);
  assert.match(checkClaim('Took 12 seconds','Took 12 ms'),/12ms/);
  assert.match(checkClaim(measured,'Cut latency from 20 ms to 80 ms'),/reordered/);
  assert.match(checkClaim(team,'Built a support agent.'),/ownership/);
  assert.match(checkClaim('Deployed a service','Deployed a service using Kubernetes'),/Kubernetes/);
  assert.equal(checkClaim('Built an index for support staff.','Built a search index for support staff.'),'');
});

test('bold emphasis is escaped and expires when its exact line changes', () => {
  const line = 'Cut <latency> by 40%';
  const entry = {highlights:[line], emphasis:[{line,phrase:'<latency>'}]};
  assert.match(render({work:[entry]}), /<strong>&lt;latency&gt;<\/strong>/);
  entry.highlights[0] = 'Updated <latency>';
  assert.doesNotMatch(render({work:[entry]}), /<strong>/);
});
