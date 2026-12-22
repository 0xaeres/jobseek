const library = $('#library');
const value = id => $('#' + id).value.trim();
async function request(path, data, method = 'POST') {
  const r = await fetch(path, data === undefined ? {} : {
    method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(data)
  });
  if (!r.ok) throw new Error(await msg(r));
  return r.json();
}

function go(id) { location.hash = id ? '#/resume/' + id : '#/resume'; }
// The list is read when it is needed, because applications are added and deleted elsewhere.
async function listCopies() {
  try {
    const rows = await request('/api/variants');
    const labels = new Set();
    library.replaceChildren(new Option('Master resume', ''));
    for (const row of rows) {
      const label = [row.company, row.title].filter(Boolean).join(' · ') || row.slug;
      library.add(new Option(labels.has(label) ? label + ' / ' + row.slug : label, row.slug));
      labels.add(label);
    }
    library.value = slug;
  } catch (e) { setStatus(e.message, true); }
}
library.onchange = () => {
  const next = library.value;
  library.value = slug;
  go(next);
};
$('#new').onclick = () => { location.hash = '#/applications/new'; };
$('#ask').onclick = () => { location.hash = slug ? '#/applications/' + slug + '/review' : '#/review'; };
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
$('#mobile').onclick = () => {
  $('#mobile').textContent = document.body.classList.toggle('previewing') ? 'Edit' : 'Preview';
};
for (const b of document.querySelectorAll('[data-close]')) b.onclick = () => b.closest('dialog').close();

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
  $('#cv-provider').value = localStorage.provider || 'claude';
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

openCopy(wanted());
