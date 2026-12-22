const $ = (s) => document.querySelector(s);
const el = (tag, { dataset, ...props } = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); Object.assign(e.dataset, dataset); e.append(...kids); return e; };
const formEl = $('#form'), statusEl = $('#status'), preview = $('#preview');
// #/resume is the master and #/resume/<slug> is one application's copy.
const wanted = () => /^#\/resume\/([a-z0-9-]+)/.exec(location.hash)?.[1] ?? '';
let slug, endpoint, released = false, opening = 0, visit = 0, elsewhere = Promise.resolve();
const CONFIRM = 'Replace your base resume?';
let resume = {}, loaded = false, unsaved = false, timer, version = 0, chain = Promise.resolve();

const setStatus = (text, bad) => { statusEl.textContent = text; statusEl.className = bad ? 'bad' : ''; };
function refreshPreview() {
  // Setting src would add a step to the Back button.
  preview.contentWindow.location.replace('/preview' + (slug ? '?variant=' + slug : ''));
  $('#empty').hidden = !!(Object.values(resume.basics ?? {}).some(v => typeof v === 'string' ? v : Object.keys(v ?? {}).length) || ['work','projects','education','awards','skills'].some(k => resume[k]?.length));
}
const clean = (k, v) => (Array.isArray(v) && v.every((s) => typeof s === 'string') ? v.filter(Boolean) : v);
const msg = async (r) => (await r.json().catch(() => ({}))).error || `HTTP ${r.status}`;

// Autosave: debounced; saves run one at a time; a failure keeps the form as is and retries.
function schedule(ms = 300) {
  if (!loaded) return;
  version++;
  unsaved = true;
  setStatus('Editing…');
  clearTimeout(timer);
  timer = setTimeout(save, ms);
}
const payload = () => { resume.basics ??= {}; resume.basics.name ??= ''; return JSON.stringify(slug ? { resume } : resume, clean); };
const put = (opts) => fetch(slug ? endpoint + '/documents' : endpoint, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: payload(), ...opts });
function save() {
  chain = chain.then(async () => {
    const v = version;
    try {
      const r = await put();
      if (!r.ok) throw new Error(await msg(r));
      if (v === version) { unsaved = false; setStatus('Saved'); }
      refreshPreview();
    } catch (e) {
      setStatus(`Save failed: ${e.message}`, true);
      clearTimeout(timer);
      timer = setTimeout(save, 5000);
    }
  });
}

// Leaving with unsaved edits: warn, and try to flush (keepalive bodies are capped at 64 KB).
addEventListener('beforeunload', (e) => { if (unsaved) { e.preventDefault(); e.returnValue = ''; } });
addEventListener('pagehide', () => { if (unsaved && loaded && payload().length < 60000) put({ keepalive: true }); });

const swap = (arr, i, d) => { [arr[i], arr[i + d]] = [arr[i + d], arr[i]]; };
// After a re-render, focus the first existing, enabled element matching one of the selectors.
const changed = (...sels) => {
  render();
  schedule();
  for (const s of sels) { const e = formEl.querySelector(s); if (e && !e.disabled) return e.focus(); }
};
const aria = (scope, label) => `${scope ? `[data-id="${scope}"] ` : ''}[aria-label="${label}"]`;
const btn = (text, onclick, label, disabled) => el('button', { type: 'button', textContent: text, onclick, disabled: !!disabled, ...(label && { ariaLabel: label }) });

// type: 'area' = textarea, 'list' = comma separated array of strings
function field(obj, key, label, type) {
  const input = el(type === 'area' ? 'textarea' : 'input', { value: type === 'list' ? (obj[key] ?? []).join(', ') : obj[key] ?? '' });
  if (type === 'area') input.rows = 3;
  input.oninput = () => {
    const v = input.value;
    if (v.trim() === '') delete obj[key];
    else obj[key] = type === 'list' ? v.split(',').map((s) => s.trim()).filter(Boolean) : v;
    if (obj === resume.basics || obj === resume.basics.location) {
      const b = resume.basics;
      $('.identity h3').textContent = b.name || 'Personal details';
      $('.identity p').textContent = b.label || '';
      $('.identity small').textContent = [b.email, b.phone, b.location.city].filter(Boolean).join(' · ');
    }
    schedule();
  };
  return el('label', {}, el('span', { textContent: label }), input);
}

function bullets(item, id) {
  const arr = item.highlights;
  const at = (n, dir) => aria(id, `Move bullet ${n} ${dir}`);
  return el('div', { className: 'bullets' }, ...arr.map((text, i) => {
    const n = i + 1;
    const input = el('textarea', { value: text, rows: 2, ariaLabel: `Bullet ${n}` });
    input.oninput = () => { arr[i] = input.value; schedule(); };
    return el('div', { className: 'row' }, input,
      btn('↑', () => { swap(arr, i, -1); changed(at(n - 1, 'up'), at(n - 1, 'down')); }, `Move bullet ${n} up`, i === 0),
      btn('↓', () => { swap(arr, i, 1); changed(at(n + 1, 'down'), at(n + 1, 'up')); }, `Move bullet ${n} down`, i === arr.length - 1),
      btn('×', () => { arr.splice(i, 1); changed(aria(id, `Remove bullet ${n}`), aria(id, `Remove bullet ${n - 1}`), `[data-id="${id}"] [data-add]`); }, `Remove bullet ${n}`));
  }), el('button', { type: 'button', textContent: 'Add bullet', dataset: { add: 1 }, onclick: () => { arr.push(''); changed(`[data-id="${id}"] .bullets .row:last-of-type textarea`); } }));
}

function entries(parent, key, singular, fields, withBullets) {
  const arr = parent[key] ?? [];
  const w = singular.toLowerCase();
  const name = (n, what) => `${what === 'Remove' ? 'Remove' : 'Move'} ${w} ${n}${what === 'Remove' ? '' : ` ${what}`}`;
  const sel = (n, what) => aria('', name(n, what));
  return [...arr.map((item, i) => {
    const n = i + 1, id = `${key}${i}`;
    return el('fieldset', { dataset: { id } },
      el('legend', { textContent: `${singular} ${n}` }),
      el('div', { className: 'row ctl' },
        btn('Move up', () => { swap(arr, i, -1); changed(sel(n - 1, 'up'), sel(n - 1, 'down')); }, name(n, 'up'), i === 0),
        btn('Move down', () => { swap(arr, i, 1); changed(sel(n + 1, 'down'), sel(n + 1, 'up')); }, name(n, 'down'), i === arr.length - 1),
        btn('Remove', () => { arr.splice(i, 1); changed(sel(n, 'Remove'), sel(n - 1, 'Remove'), `[data-add="${key}"]`); }, name(n, 'Remove'))),
      ...fields.map(([k, label, type]) => field(item, k, label, type)),
      ...(withBullets ? [bullets(item, id)] : []));
  }),
  el('button', { type: 'button', textContent: `Add ${w}`, dataset: { add: key }, onclick: () => { (parent[key] ??= []).push({}); changed(`[data-id="${key}${arr.length - 1}"] input, [data-id="${key}${arr.length - 1}"] textarea`); } })];
}

const section = (title, ...kids) => [title, kids];
const DATES = [['startDate', 'Start'], ['endDate', 'End']];

// Imported data may be malformed: coerce shapes so the form never throws.
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const strs = (v) => (Array.isArray(v) ? v.map(String) : typeof v === 'string' && v ? [v] : []);
function normalize() {
  resume = obj(resume);
  const b = (resume.basics = obj(resume.basics));
  b.name ??= '';
  b.location = obj(b.location);
  b.profiles = (Array.isArray(b.profiles) ? b.profiles : []).map(obj);
  for (const k of ['work', 'projects', 'education', 'awards', 'skills']) {
    resume[k] = (Array.isArray(resume[k]) ? resume[k] : []).map(obj);
    for (const item of resume[k]) { if (k === 'work' || k === 'projects') item.highlights = strs(item.highlights); if (k === 'projects' || k === 'skills') item.keywords = strs(item.keywords); }
  }
}

function render(initial = false) {
  $('#load-error').hidden = true;
  formEl.hidden = false;
  normalize();
  const b = resume.basics, loc = b.location;
  const setup = initial && !slug && !String(b.name ?? "").trim();
  document.body.classList.toggle('onboarding', setup);
  $('#setup').hidden = !setup;
  if (setup) {
    studio.setup(b, async details => {
      const { r, data } = await post('/api/profile', JSON.stringify(details));
      if (!r.ok) throw new Error(data.error || 'Could not save profile.');
      resume = data;
      render();
      refreshPreview();
      setStatus('Saved');
      $('#form textarea').focus();
    });
    return;
  }
  studio.edit(Object.fromEntries([
    section('Basics', field(b, 'name', 'Name'), field(b, 'label', 'Title'), field(b, 'email', 'Email'), field(b, 'phone', 'Phone'), field(b, 'url', 'Website'),
      field(loc, 'city', 'City'), field(loc, 'region', 'Region'), ...entries(b, 'profiles', 'Profile', [['network', 'Network'], ['username', 'Username'], ['url', 'URL']])),
    section('Summary', field(b, 'summary', 'Professional summary', 'area')),
    section('Work', ...entries(resume, 'work', 'Work', [['name', 'Company'], ['position', 'Position'], ['location', 'Location'], ...DATES, ['summary', 'Role summary', 'area']], true)),
    section('Projects', ...entries(resume, 'projects', 'Project', [['name', 'Name'], ['description', 'Description', 'area'], ['url', 'URL'], ...DATES, ['keywords', 'Keywords', 'list']], true)),
    section('Education', ...entries(resume, 'education', 'Education', [['institution', 'Institution'], ['studyType', 'Degree'], ['area', 'Field of study'], ...DATES, ['score', 'Score']])),
    section('Awards', ...entries(resume, 'awards', 'Award', [['title', 'Title'], ['awarder', 'Awarder'], ['date', 'Date'], ['summary', 'Summary', 'area']])),
    section('Skills', ...entries(resume, 'skills', 'Skill', [['name', 'Name'], ['keywords', 'Keywords', 'list']]))]), b);
}

function openCopy(id) {
  // The form still shows the previous copy until this one arrives.
  loaded = false;
  formEl.inert = true;
  slug = id;
  endpoint = id ? '/api/variants/' + id : '/api/resume';
  $('#cv-btn').hidden = $('#advanced').hidden = !!id;
  $('#back').hidden = !id;
  $('#back').href = '#/applications/' + id + '/resume';
  $('#pdf').href = (id ? endpoint : '/api') + '/export.pdf';
  $('#json').href = (id ? endpoint : '/api') + '/export.json';
  listCopies();
  return load();
}

async function load() {
  const at = ++opening;
  clearTimeout(timer);
  try {
    const r = await fetch(endpoint);
    if (!r.ok) throw new Error(await msg(r));
    const data = await r.json();
    if (at !== opening) return;
    resume = slug ? data.resume : data;
    $('#heading').textContent = slug ? [data.meta.company, data.meta.title].filter(Boolean).join(' · ') : 'Master resume';
  } catch (e) {
    if (at !== opening) return;
    document.body.classList.remove("loading");
    loaded = false;
    formEl.hidden = true;
    $('#load-error').hidden = false;
    return setStatus(`Load failed: ${e.message}`, true);
  }
  document.body.classList.remove("loading");
  loaded = true;
  unsaved = false;
  formEl.inert = released;
  render(true);
  setStatus('');
  refreshPreview();
}

async function flush() {
  if (unsaved) { clearTimeout(timer); save(); }
  await chain;
  if (unsaved) throw new Error('The resume editor has changes that could not be saved. Open it and try again.');
}

// The editor owns a resume while it is on screen. Leaving saves its edits and closes it to typing;
// `work` may then write the same resume, and coming back waits for it and reads the file again.
function releaseEditor(work) {
  visit++;
  released = formEl.inert = true;
  for (const dialog of document.querySelectorAll('#import-dlg[open], #cv-dialog[open], #create[open]')) dialog.close();
  const done = elsewhere.catch(() => {}).then(flush).then(work);
  elsewhere = done;
  return done;
}
async function openEditor(id) {
  if (id === slug && !released) return;
  const at = ++visit;
  await elsewhere.catch(() => {});
  if (at !== visit) return;
  released = false;
  try { await flush(); }
  catch {
    // Unsaved text stays on screen, whichever copy was asked for.
    formEl.inert = released;
    if (at === visit && id !== slug) location.replace('#/resume' + (slug && '/' + slug));
    return;
  }
  if (at === visit) await openCopy(id);
}

const post = async (url, body) => {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body });
  return { r, data: await r.json().catch(() => ({})) };
};

$('#upload-btn').onclick = () => $('#upload').click();
$('#upload').onchange = async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (slug || !file || !confirm(CONFIRM)) return;
  clearTimeout(timer);
  await chain;
  clearTimeout(timer);
  try {
    const { r, data } = await post('/api/import-json', await file.text());
    if (!r.ok || !data.ok) throw new Error(data.error || `HTTP ${r.status}`);
    await load();
  } catch (err) {
    if (unsaved) schedule();
    setStatus(`Upload failed: ${err.message}`, true);
  }
};

const dlg = $('#import-dlg'), importErr = $('#import-err'), importGo = $('#import-go');
$('#import-btn').onclick = () => { $('#import-provider').value = localStorage.provider || 'claude'; importErr.textContent = ''; dlg.showModal(); };
$('#import-cancel').onclick = () => dlg.close();
$('#import-form').onsubmit = async (e) => {
  e.preventDefault();
  if (slug) return;
  const at = opening;
  importGo.disabled = true;
  importErr.textContent = '';
  try {
    const { r, data } = await post('/api/import-text', JSON.stringify({ text: $('#import-text').value, provider: $('#import-provider').value === 'codex' ? 'codex' : undefined }));
    if (!r.ok) throw new Error(data.error || `HTTP ${r.status}`);
    if (!data.resume || typeof data.resume !== 'object' || Array.isArray(data.resume)) throw new Error('Unexpected response');
    if (at !== opening || released || !confirm(CONFIRM)) return;
    resume = data.resume;
    loaded = true;
    render();
    schedule();
    dlg.close();
  } catch (err) { importErr.textContent = err.message; }
  finally { importGo.disabled = false; }
};

for (const a of document.querySelectorAll('.actions a')) a.addEventListener('click', async (e) => {
  if (!unsaved || a.dataset.go) return;
  e.preventDefault();
  clearTimeout(timer);
  save();
  await chain;
  if (!unsaved) { a.dataset.go = 1; a.click(); delete a.dataset.go; }
});
