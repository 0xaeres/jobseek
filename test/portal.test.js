import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { withFake } from '../fixtures/fake-helper.js';
import { build } from '../lib/builder.js';
import { discover, eligible } from '../lib/jobs.js';

const resume = JSON.parse(readFileSync('fixtures/resume.json'));
const posting = 'Hiring a backend engineer in Delhi for our small AI startup building deployment infrastructure.';
const reply = {requirements:[],
  title: 'Engineer', company: 'Example', letter: 'Hello team,\n\nI build services.', outreach: 'Subject: Engineering\n\nHi team',
  edits: [{ field: 'basics.summary', text: 'I build services.' },
    { field: 'basics.name', text: 'Wrong' }, { field: '__proto__.bad', text: 'Wrong' },
    { field: 'work.0.highlights.0', text: 'Saved 88% on hosting.' }].map(edit => ({
      ...edit, outcome: '', measure: '', contribution: '', reason: 'Identify your own work.', emphasis: ''
    })), question: ''
};

test('India locations, secondary locations, regional uncertainty, partial board failure', async t => {
  assert.equal(eligible({location:'Indiana'}), undefined);
  assert.equal(eligible({location:'Remote US', isRemote:true}), undefined);
  assert.equal(eligible({location:'Worldwide except India', isRemote:true}), undefined);
  assert.equal(eligible({location:'Remote APAC', isRemote:true, descriptionPlain:'We are not hiring in India.'}), undefined);
  assert.match(eligible({location:'APAC', isRemote:true}), /Verify/);
  assert.equal(eligible({location:'UK',secondaryLocations:[{location:'Pune'}]}), 'Pune');
  const job = { jobUrl:'https://jobs.ashbyhq.com/demo/a', title:'Engineer', location:'India' };
  t.mock.method(globalThis, 'fetch', async url => {
    if (url.endsWith('/bad')) throw Error();
    return Response.json({ jobs: [job, { ...job, jobUrl: job.jobUrl + 'b', isListed: false }, { ...job, title: 'Sales' }] });
  });
  const result = await discover({boards:['ok', 'bad', 'ok'],roles:'engineer'});
  assert.deepEqual(result.failed, ['bad']);
  assert.equal(result.results.length, 1);
});

test('Codex gets a bounded prompt and only known fields come back', async () => withFake('ok', async dir => {
  const old = process.env.CODEX_BIN;
  try {
    const path = join(dir,'codex');
    writeFileSync(join(dir, 'result'), JSON.stringify(reply));
    writeFileSync(path, `#!/bin/sh
cat > "${dir}/input"
cat "${dir}/result"
`, {mode:0o755});
    process.env.CODEX_BIN = path;
    const output = await build({resume,provider:'codex',instruction:'Shorten summary'});
    assert.equal(output.edits.length,2);
    assert.match(output.edits[1].warning,/88%/);
    assert.ok(!readFileSync(join(dir,'input'),'utf8').includes(resume.basics.email));
  } finally { if (old) process.env.CODEX_BIN = old; else delete process.env.CODEX_BIN; }
}));

test('job review, interactive answer, document autosave, exports and independent master', async () => withFake('reply', async dir => {
  const file = join(dir,'resume.json');
  const original = JSON.stringify(resume);
  writeFileSync(file, original);
  writeFileSync(join(dir,'reply.json'), JSON.stringify({...reply, question:'What did you ship?'}));
  const server = spawn('node',['server.js'],{env:{...process.env,PORT:0,JOBSEEK_DATA:dir}});
  let browser;
  try {
    const url = await new Promise(resolve => server.stdout.once('data', d => resolve(String(d).trim().split(' ').pop())));
    const foreign = await fetch(url + '/api/build', {method:'POST',headers:{origin:'https://example.com'}});
    assert.equal(foreign.status,403);
    browser = await chromium.launch();
    const page = await browser.newPage();
    page.setDefaultTimeout(8000);
    await page.goto(url);
    await page.waitForSelector('#form textarea');
    await page.click('#ask');
    await page.getByRole('button',{name:'Review resume'}).click();
    await page.getByText('Your contribution',{exact:true}).waitFor();
    assert.equal(await page.locator('#findings blockquote').innerText(),resume.work[0].highlights[0]);
    assert.equal(await page.locator('#changes input').last().isChecked(), false);
    await page.locator('#builder [data-close]').click();
    assert.equal(readFileSync(file,'utf8'),original);
    await page.click('#new');
    await page.fill('#url','http://127.0.0.1/');
    await page.click('#generate');
    await page.getByText(/Paste the job description instead/).waitFor();
    await page.fill('#posting-text',posting);
    await page.click('#generate');
    await page.fill('#answer','A service.');
    await page.click('#generate');
    await page.waitForFunction(() => !document.querySelector('#accept').disabled);
    assert.match(readFileSync(join(dir,'prompt'),'utf8'), /A service/);
    assert.equal(await page.locator('#changes input:checked').count(),1);
    await page.click('#accept');
    await page.waitForURL('**/?resume=example-engineer');
    await page.waitForSelector('#form textarea');
    assert.equal(await page.getByRole('textbox', {name:'Professional summary'}).inputValue(),'I build services.');
    await page.click('[data-view=letter]');
    await page.fill('#document','My letter <b>draft</b>');
    await page.getByText('Saved',{exact:true}).waitFor();
    const path = url + '/api/variants/example-engineer';
    const state = await (await fetch(path)).json();
    assert.deepEqual(state.resume.work,resume.work);
    assert.equal(state.meta.outreach,reply.outreach);
    assert.equal(state.meta.letter,'My letter <b>draft</b>');
    assert.match(await (await fetch(path + '/letter')).text(), /&lt;b&gt;draft/);
    assert.equal(Buffer.from(await (await fetch(path + '/letter.pdf')).arrayBuffer()).subarray(0,4).toString(),'%PDF');
    assert.equal(readFileSync(file,'utf8'),original);
    await page.click('[data-view=outreach]');
    assert.equal(await page.inputValue('#document'),'Hi team');
    const rewrite = { ...reply.edits[3], text:'Reduced deploy time from 40 to 12 minutes', emphasis:'40 to 12 minutes', measure:'40 to 12 minutes' };
    writeFileSync(join(dir,'reply.json'), JSON.stringify({...reply, edits:[rewrite],letter:'',outreach:''}));
    await page.click('#ask');
    await page.fill('#instruction','Rephrase the summary');
    await page.click('#generate');
    await page.waitForSelector('#accept');
    await page.click('#accept');
    await page.getByText('Saved',{exact:true}).waitFor();
    const edited = (await (await fetch(path)).json()).resume;
    assert.deepEqual(edited.work[0].highlights,[rewrite.text,resume.work[0].highlights[1]]);
    assert.match(await (await fetch(url + '/preview?variant=example-engineer')).text(), /<strong>40 to 12 minutes<\/strong>/);
    assert.equal(readFileSync(file,'utf8'),original);
  } finally { await browser?.close(); server.kill(); }
}));
