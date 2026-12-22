const library = $('#library'), builder = $('#builder'), search = $('#search');
const value = id => $('#' + id).value.trim();
async function request(path, data, method = 'POST') {
  const r = await fetch(path, data === undefined ? {} : {
    method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(data)
  });
  if (!r.ok) throw new Error(await msg(r));
  return r.json();
}

async function flush() {
  if (unsaved) { clearTimeout(timer); save(); }
  await chain;
  if (unsaved) throw new Error('Save failed. Retry before switching documents.');
}
function go(id) { location.assign(id ? '/?resume=' + encodeURIComponent(id) : '/'); }
request('/api/variants').then(rows => {
  const labels = new Set();
  for (const row of rows) {
    const label = [row.company, row.title].filter(Boolean).join(' · ') || row.slug;
    library.add(new Option(labels.has(label) ? label + ' / ' + row.slug : label, row.slug));
    labels.add(label);
  }
  library.value = slug;
}).catch(e => setStatus(e.message, true));
library.onchange = async () => {
  const next = library.value;
  library.value = slug;
  try { await flush(); go(next); } catch (e) { setStatus(e.message, true); }
};
$('#duplicate').onclick = () => {
  $('#create-form').reset();
  $('#create').showModal();
};
$('#create-form').onsubmit = async e => {
  e.preventDefault();
  const title = value('filename');
  if (!title || !loaded) return;
  try {
    await flush();
    const copy = $('#clone').checked;
    go((await request('/api/variants', { title, company: '', resume: copy ? resume : {} })).slug);
  } catch (e) { $('#create').close(); setStatus(e.message, true); }
};
$('#delete').onclick = async () => {
  if (!slug || !confirm('Delete this resume and its documents permanently?')) return;
  try {
    await flush();
    const r = await fetch(endpoint, { method: 'DELETE' });
    if (!r.ok) throw new Error(await msg(r));
    go('');
  } catch (e) { setStatus(e.message, true); }
};
$('#mobile').onclick = () => {
  $('#mobile').textContent = document.body.classList.toggle('previewing') ? 'Edit' : 'Preview';
};
$('#tabs').hidden = $('#delete').hidden = !slug;
$('#cv-btn').hidden = $('#advanced').hidden = !!slug;
function showWarnings() {
  const flagged = (meta.claims || []).filter(c => c.document === view && c.warning);
  const panel = $('#claim-warnings');
  panel.replaceChildren(...flagged.map(c => el('p',{className:'bad'},c.text + ' — ' + c.warning)));
  if (!flagged.length) return;
  const button = el('button',{},'Confirm flagged claims');
  panel.append(button);
  button.onclick = async () => {
    if (unsaved) return setStatus('Wait for your changes to save.',true);
    if (!confirm('Have you checked every flagged claim in this draft against your records?')) return;
    button.disabled = true;
    try {
      const v = version;
      const r = await put({body:JSON.stringify({...JSON.parse(payload()),confirmClaims:view})});
      if (!r.ok) throw new Error(await msg(r));
      const saved = await request(endpoint);
      if (v === version) {
        meta.claims = saved.meta.claims;
        showWarnings();
      }
    } catch (err) { setStatus(err.message,true); }
    finally { button.disabled = false; }
  };
}
function showDocument(key) {
  view = key;
  showWarnings();
  for (const button of document.querySelectorAll('[data-view]')) button.setAttribute('aria-pressed', button.dataset.view === key);
  formEl.hidden = key !== 'resume';
  $('#writing').hidden = !formEl.hidden;
  $('#document').value = meta[key] || '';
  $('#doc-name').textContent = key === 'letter' ? 'Cover letter' : 'Email draft';
  $('#note').textContent = key === 'letter' ? 'Verify every claim and check the PDF before applying.' : 'Verify the recipient and their contact preferences. Nothing sends automatically.';
  $('#delivery-options').hidden = $('#mail-fields').hidden = $('#compose').hidden = $('#resume-download').hidden = key !== 'outreach';
  $('#mail').hidden = true;
  $('#mail-error').textContent = '';
  if (key === 'outreach') openOutreach();
  $('#json').hidden = key !== 'resume';
  $('#json').href = (slug ? endpoint : '/api') + '/export.json';
  $('#pdf').href = (slug ? endpoint : '/api') + (key === 'letter' ? '/letter.pdf' : '/export.pdf');
  $('#pdf').lastChild.textContent = key === 'letter' ? 'Download letter PDF' : 'Download PDF';
  if (loaded) refreshPreview();
}
for (const b of document.querySelectorAll('[data-view]')) b.onclick = () => showDocument(b.dataset.view);
showDocument('resume');
$('#document').oninput = e => {
  if (view === 'outreach') updateEmail();
  else { meta[view] = e.target.value; schedule(); }
};
$('#copy').onclick = async () => {
  try { await navigator.clipboard.writeText(meta[view] || ''); setStatus('Copied'); }
  catch { $('#document').select(); setStatus('Press Ctrl/Cmd+C to copy'); }
};
for (const b of document.querySelectorAll('[data-close]')) b.onclick = () => b.closest('dialog').close();

let application, base, proposal, turn = 0;
const accept = $('#accept'), generate = $('#generate'), error = $('#error');
$('#provider').value = localStorage.provider || 'claude';
$('#provider').onchange = () => { localStorage.provider = $('#import-provider').value = value('provider'); };
$('#import-provider').value = value('provider');
async function start(isJob, url = '', posting = '') {
  if (!loaded) return setStatus('Load your resume first.', true);
  try {
    await flush();
    application = isJob;
    base = isJob && slug ? await request('/api/resume') : structuredClone(resume);
    proposal = null;
    $('#task').textContent = isJob ? 'New application' : 'Ask the CV builder';
    $('#privacy').textContent = (isJob ? 'Uses your master resume. ' : 'Uses the open resume. ') + 'One request sends relevant text to the selected provider. Review all claims before saving.';
    $('#posting').hidden = !isJob;
    $('#coach').hidden = isJob;
    $('#url').value = url;
    $('#posting-text').value = posting;
    $('#instruction').value = error.textContent = '';
    $('#review').hidden = accept.hidden = true;
    generate.textContent = isJob ? 'Draft application' : 'Review resume';
    accept.textContent = isJob ? 'Save application' : 'Apply selected edits';
    generate.disabled = accept.disabled = false;
    $('#answer').value = '';
    builder.showModal();
    $(isJob ? '#url' : '#instruction').focus();
  } catch (e) { setStatus(e.message, true); }
}
$('#new').onclick = () => start(true);
$('#ask').onclick = () => start(false);
builder.onclose = () => { turn++; };
function display(v) { return Array.isArray(v) ? v.join('\n') : String(v || ''); }
function review(data) {
  proposal = data;
  $('#review').hidden = accept.hidden = false;
  $('#answer-label').hidden = !data.question;
  $('#question').textContent = data.question;
  $('#findings').replaceChildren(...data.feedback.map(({label, source, evidence, reason}, index) => {
    const evidenceList = el('dl');
    for (const [key, name] of [['outcome','Outcome'],['measure','Measure or scale'],['contribution','Your contribution']]) {
      evidenceList.append(el('dt', {}, name), el('dd', {}, evidence[key] || 'No supporting quote'));
    }
    return el('details', { className: 'finding', open: index === 0 }, el('summary', {}, label), el('blockquote', {}, source), evidenceList, el('p', {}, reason));
  }));
  $('#findings').prepend(...data.requirements.map(r=>el('p',{},r.requirement + ' — ' + (r.gap ? 'Gap' : r.quote))));
  $('#selection').textContent = data.edits.length
    ? 'Select changes to keep. Check flagged claims against your own records.'
    : 'No text changes proposed.';
  $('#changes').replaceChildren(...data.edits.map(({ label, before, after, warning, reason, bold }) => {
    const proposed = el('span');
    if (bold) {
      const at = after.indexOf(bold);
      proposed.append(after.slice(0, at), el('b', {}, bold), after.slice(at + bold.length));
    } else proposed.textContent = display(after);
    return el('label', { className: 'change' },
      el('input', { type: 'checkbox', checked: !warning }),
      el('b', {}, label), before && before !== after ? el('del', {}, display(before)) : '',
      proposed, el('small', {}, reason), warning ? el('strong', {}, warning) : '');
  }));
  accept.hidden = !application && !data.edits.length && !(slug && (data.letter || data.outreach));
  $('#drafts').hidden = !application && !slug;
  $('#company').parentElement.hidden = $('#role').parentElement.hidden = !application;
  $('#company').value = data.company;
  $('#role').value = data.title;
  $('#letter').value = data.letter || (!application && meta.letter) || '';
  $('#outreach').value = data.outreach || (!application && meta.outreach) || '';
  generate.textContent = 'Revise';
  $('#review').scrollIntoView({ block: 'start' });
}
$('#request').onsubmit = async e => {
  e.preventDefault();
  const current = ++turn;
  error.textContent = '';
  generate.disabled = accept.disabled = true;
  generate.textContent = 'Drafting…';
  try {
    const answers = [...(proposal?.answers || (!application && meta.answers) || [])];
    if (proposal?.question && value('answer')) answers.push({ question: proposal.question, answer: value('answer') });
    const data = await request('/api/build', {
      provider: value('provider'), resume: base, application,
      instruction: value('instruction'), answers,
      jobUrl: application ? value('url') : '', jobText: application ? value('posting-text') : meta.jobText,
      letter: proposal ? value('letter') : application ? '' : meta.letter,
      outreach: proposal ? value('outreach') : application ? '' : meta.outreach
    });
    if (current === turn) {
      data.generated = ['letter','outreach'].filter(key=>data[key]);
      if (proposal && !application) {
        data.letter ||= value('letter');
        data.outreach ||= value('outreach');
      }
      $('#answer').value = '';
      review(data);
    }
  } catch (err) {
    if (current === turn) { error.textContent = err.message; generate.textContent = 'Try again'; }
  } finally { if (current === turn) generate.disabled = accept.disabled = false; }
};
accept.onclick = async () => {
  const next = structuredClone(base);
  const boxes = $('#changes').querySelectorAll('input');
  const edits = proposal.edits.map(({field,before,after},i)=>({field,before,after,decision:boxes[i].checked ? 'accepted' : 'rejected'}));
  const evidence = {edits,answers:proposal.answers,requirements:proposal.requirements,generated:proposal.generated};
  proposal.edits.forEach(({ field, before, after, bold }, i) => {
    if (!boxes[i].checked) return;
    const keys = field.split('.');
    const last = keys.pop();
    if (keys.at(-1) === 'highlights') {
      const entry = next[keys[0]][keys[1]];
      entry.highlights ??= [];
      const marks = (Array.isArray(entry.emphasis) ? entry.emphasis : []).filter(mark => mark?.line !== before && entry.highlights.includes(mark?.line));
      if (bold) marks.push({ line: after, phrase: bold });
      if (marks.length) entry.emphasis = marks;
      else delete entry.emphasis;
    }
    keys.reduce((o,k) => o[k], next)[last] = after;
  });
  accept.disabled = true;
  try {
    if (application) {
      if (!value('letter')) throw new Error('Add a cover letter or answer the question and choose Revise.');
      const result = await request('/api/variants', {
        ...evidence, resume: next, title: value('role') || 'Application', company: value('company'),
        letter: value('letter'), outreach: value('outreach'), jobText: proposal.jobText, jobUrl: value('url')
      });
      go(result.slug);
    } else {
      resume = next;
      if (slug) Object.assign(meta, { pending:evidence, letter: value('letter'), outreach: value('outreach') });
      render(); showDocument(view); schedule(0); builder.close();
    }
  } catch (err) { error.textContent = err.message; }
  finally { accept.disabled = false; }
};

$('#auto').checked = localStorage.scan === 'true';
$('#auto').onchange = () => { localStorage.scan = $('#auto').checked; };
let scan = 0;
async function find(saveFilters = false) {
  const id = ++scan;
  const found = $('#found');
  found.textContent = 'Checking public job boards…';
  $('#results').replaceChildren();
  try {
    const prefs = saveFilters
      ? await request('/api/preferences', { boards: value('boards'), roles: value('roles') }, 'PUT')
      : await request('/api/preferences');
    if (id !== scan) return;
    $('#boards').value = prefs.boards.join(', ');
    $('#roles').value = prefs.roles;
    const { results, failed, hidden } = await request('/api/jobs', {});
    if (id !== scan) return;
    found.textContent = results.length + ' matches · ' + hidden + ' outside preferred roles' + (failed.length ? ' · Could not load ' + failed.join(', ') : '');
    $('#jobs').lastChild.textContent = 'Find jobs (' + results.length + ')';
    for (const job of results) $('#results').append(el('div', { className: 'result' },
      el('div', {}, el('a', { href: job.url, target: '_blank', rel: 'noreferrer' }, job.title),
        el('small', {}, [job.company, job.location, job.band, ...job.reasons].join(' · '))),
      btn('Draft', async () => {
        try {
          const full = await request('/api/jobs/' + job.id);
          if (id !== scan || !search.open) return;
          search.close();
          start(true, full.url, [full.company, full.title, full.location, full.description].join('\n').slice(0, 16000));
        } catch (err) { if (id === scan) found.textContent = err.message; }
      })));
  } catch (err) { if (id === scan) found.textContent = err.message; }
}
$('#jobs').onclick = () => { search.showModal(); find(); };
$('#filters').onsubmit = e => {
  e.preventDefault();
  find(true);
};
if ($('#auto').checked) find();
setInterval(() => { if ($('#auto').checked) find(); }, 3600000);

const cvDialog = $('#cv-dialog'), cvNext = $('#cv-next'), cvStatus = $('#cv-status');
let cvDraft, cvRun = 0;
$('#cv-btn').onclick = () => $('#cv-file').click();
$('#cv-cancel').onclick = () => cvDialog.close();
cvDialog.onclose = () => {
  cvRun++;
  cvDraft = null;
  $('#cv-preview').removeAttribute('srcdoc');
  $('#cv-text').value = '';
};
$('#cv-file').onchange = async e => {
  const file = e.target.files[0];
  const multiple = e.target.files.length > 1;
  e.target.value = '';
  if (!file || slug) return;
  const run = ++cvRun;
  $('#cv-error').textContent = '';
  cvNext.hidden = $('#cv-preview').hidden = $('#cv-options').hidden = true;
  $('#cv-provider').value = value('provider');
  cvNext.textContent = 'Build resume';
  cvStatus.textContent = 'Reading ' + file.name + '…';
  cvDialog.showModal();
  try {
    if (multiple) throw new Error('Choose one CV at a time.');
    const { extractCV } = await import('/cv.js');
    const text = await extractCV(file);
    if (run !== cvRun) return;
    $('#cv-text').value = text;
    cvStatus.textContent = file.name;
    cvNext.disabled = cvNext.hidden = $('#cv-options').hidden = false;
  } catch (err) {
    if (run !== cvRun) return;
    cvStatus.textContent = file.name;
    $('#cv-error').textContent = err.message;
  }
};
cvNext.onclick = async () => {
  const run = cvRun;
  cvNext.disabled = true;
  $('#cv-error').textContent = '';
  try {
    if (cvDraft) {
      await flush();
      if (run !== cvRun) return;
      const first = document.body.classList.contains('onboarding');
      const saved = await fetch('/api/import-json', {
        method: 'POST', headers: { 'content-type': 'application/json', ...(first && { 'if-none-match': '*' }) },
        body: JSON.stringify(cvDraft)
      });
      if (!saved.ok) throw new Error(await msg(saved));
      cvDialog.close();
      await load();
      return;
    }
    const text = value('cv-text');
    if (!text) throw new Error('Add the text of your CV.');
    cvStatus.textContent = 'Organizing your experience…';
    $('#cv-options').hidden = true;
    const data = await request('/api/import-text', {text, provider: value('cv-provider')});
    if (run !== cvRun) return;
    if (!data.resume?.basics?.name?.trim()) throw new Error('Check that your name appears at the top of the extracted text and try again.');
    const preview = await fetch('/api/import-preview', { method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify(data.resume) });
    if (!preview.ok) throw new Error(await msg(preview));
    const html = await preview.text();
    if (run !== cvRun) return;
    cvDraft = data.resume;
    $('#cv-preview').srcdoc = html;
    $('#cv-preview').hidden = false;
    const first = document.body.classList.contains('onboarding');
    const partial = ['work','skills','projects','awards','education'].some(k => resume[k]?.length) ||
      Object.values(resume.basics || {}).some(v => typeof v === 'string' ? v.trim() : Object.keys(v || {}).length);
    cvStatus.textContent = first && !partial ? 'Check the details before creating your profile.' : 'Saving replaces your current master resume. Saved job copies stay unchanged.';
    cvNext.textContent = first ? 'Create profile' : 'Replace master resume';
  } catch (err) {
    if (run !== cvRun) return;
    cvStatus.textContent = 'Import incomplete';
    $('#cv-error').textContent = err.message;
    $('#cv-options').hidden = !!cvDraft;
  } finally {
    if (run === cvRun) cvNext.disabled = false;
  }
};
