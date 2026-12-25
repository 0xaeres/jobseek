const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const dates = (a, b) => [a, b].filter(Boolean).join(' – ');
// Blank bullets and keywords are not printed, as in the preview.
const list = (a) => (Array.isArray(a) ? a.filter(Boolean) : []);
function bullets(entry) {
  if (!list(entry.highlights).length) return '';
  const rows = list(entry.highlights).map(line => {
    const phrase = list(entry.emphasis).find(mark => mark?.line === line)?.phrase;
    if (!phrase || typeof phrase !== 'string' || !line.includes(phrase)) return `<li>${esc(line)}</li>`;
    const start = line.indexOf(phrase);
    return `<li>${esc(line.slice(0, start))}<strong>${esc(phrase)}</strong>${esc(line.slice(start + phrase.length))}</li>`;
  });
  return '<ul>' + rows.join('') + '</ul>';
}
const link = (url, text) => (typeof url === "string" && /^(https?:|mailto:|tel:)/i.test(url) ? `<a href="${esc(url)}">${esc(text)}</a>` : `<span>${esc(text)}</span>`);
const section = (title, body) => (body ? `<div class="section"><div class="section-title">${title}</div>${body}</div>` : '');

const CSS = `
  @page { size: A4; margin: 10mm 12mm; }
  * { margin: 0; padding: 0; box-sizing: border-box; font-variant-ligatures: none; font-feature-settings: "liga" 0, "clig" 0, "dlig" 0; }
  html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { background: white; color: #202125; font: 13.25px/1.17 Arial, "Liberation Sans", sans-serif; }
  .page { margin: auto; overflow-wrap: anywhere; max-width: 210mm; }
  @media screen {
    body { container-type: inline-size; }
    .page { padding: 4.76% 5.71%; }
    @container (width < 794px) {
      .page { zoom: calc(100cqw / 794px); }
    }
  }
  .header, .skill-item, .edu-item, .award-item { break-inside: avoid; }
  .header h1, .section-title { color: #174f85; border-bottom: 1px solid #265c94; padding-bottom: 3px; margin-bottom: 3px; font-weight: 700; }
  .header h1 { font-size: 23px; }
  .header-title { font-size: 15px; color: #505665; }
  .contact-row { font-size: 12.5px; margin-top: 3px; }
  .contact-row > *:not(:last-child)::after { content: " | "; color: #606670; }
  a { color: #145587; }
  .section-title { font-size: 14.5px; text-transform: uppercase; margin: 7px 0 3px; }
  .section-title, .job-header, .project-tech, .project-desc { break-after: avoid; }
  .job, .project { margin-bottom: 4px; }
  .job-header, .edu-header, .award-item { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
  .job-period, .edu-year, .award-date { font-size: 12.5px; white-space: nowrap; }
  .job-heading, .skill-category, .edu-title, .award-title, .project-title { font-weight: bold; }
  .project-tech { font-size: 12.5px; font-style: italic; color: #505665; }
  .project-desc, .project-tech { display: inline; }
  .project-desc:has(+ .project-tech)::after { content: " |"; color: #606670; }
  /* The line above has no block of its own, so the list is what keeps it from ending a page. */
  .project > ul { break-before: avoid; }
  ul { padding-left: 36px; margin-top: 2px; }
  li { margin-bottom: 1px; padding-left: 5px; }
  .award-item { display: inline-flex; gap: 4px; margin-right: 10px; }
  .award-item:not(:last-child)::after { content: " ·"; }
`;

function header(b) {
  const loc = b.location ?? {};
  const where = [loc.city, loc.region, loc.countryCode].filter(Boolean).join(', ');
  const parts = [b.email && link('mailto:' + b.email, b.email), b.phone && link('tel:' + b.phone, b.phone), where && `<span>${esc(where)}</span>`];
  const links = [b.url && link(b.url, b.url), ...list(b.profiles).map(p =>
    typeof p?.url === 'string' && p.url ? link(p.url, p.network || p.url.replace(/^https?:\/\//, '')) : p?.network && `<span>${esc([p.network,p.username].filter(Boolean).join(': '))}</span>`)];
  // One row, so links follow the contact details and wrap only when they must.
  const row = [...parts, ...links].filter(Boolean).join('');
  return `<div class="header"><h1>${esc(b.name)}</h1>${b.label ? `<div class="header-title">${esc(b.label)}</div>` : ''}${row && `<div class="contact-row">${row}</div>`}</div>`;
}

const work = w => {
  const heading = [w.position && esc(w.position), w.name && `<span class="job-company">${esc(w.name)}</span>`, w.location && esc(w.location)].filter(Boolean).join(' | ');
  return `<div class="job"><div class="job-header"><div class="job-heading">${heading}</div><div class="job-period">${esc(dates(w.startDate,w.endDate))}</div></div>${w.summary ? `<div class="summary-text">${esc(w.summary)}</div>` : ''}${bullets(w)}</div>`;
};

const project = p => `<div class="project">
<div class="job-header"><div class="project-title">${p.url ? link(p.url,p.name || p.url) : esc(p.name)}</div><span class="job-period">${esc(dates(p.startDate,p.endDate))}</span></div>
${p.description ? `<div class="project-desc">${esc(p.description)}</div>` : ''}
${list(p.keywords).length ? `<div class="project-tech">${esc(list(p.keywords).join(' | '))}</div>` : ''}${bullets(p)}</div>`;

const edu = e => `<div class="edu-item"><div class="edu-header"><span class="edu-title">${esc([[e.studyType,e.area].filter(Boolean).join(' in '),e.institution,e.score && 'GPA: ' + e.score].filter(Boolean).join(' | '))}</span><div class="edu-year">${esc(dates(e.startDate,e.endDate))}</div></div></div>`;

const award = (a) => `<div class="award-item"><div class="award-body"><span class="award-title">${esc(a.title)}</span>${a.awarder ? `, ${esc(a.awarder)}` : ''}${a.summary ? ` – ${esc(a.summary)}` : ''}</div><div class="award-date">${esc(a.date)}</div></div>`;

const skill = (s) => `<div class="skill-item"><span class="skill-category">${esc(s.name)}${list(s.keywords).length ? ':' : ''}</span> ${esc(list(s.keywords).join(', '))}</div>`;

export function render(resume) {
  const r = resume ?? {};
  const b = r.basics ?? {};
  const body = [
    header(b),
    section('Professional summary', b.summary ? `<div class="summary-text">${esc(b.summary)}</div>` : ''),
    section('Technical skills', list(r.skills).map(skill).join('')),
    section('Professional experience', list(r.work).map(work).join('')),
    section('Projects', list(r.projects).map(project).join('')),
    section('Education', list(r.education).map(edu).join('')),
    section('Awards', list(r.awards).map(award).join('')),
  ].join('\n');
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<title>${esc(b.name)} — CV</title>
<style>${CSS}</style>
</head>
<body>
<div class="page">
${body}
</div>
</body>
</html>`;
}

export function renderLetter(resume, letter) {
  return `<!doctype html><html lang="en"><meta charset="utf-8"><title>Cover letter</title>
    <style>${CSS} article { white-space: pre-wrap; font-size: 14px; line-height: 1.55; margin: 32px 4%; }</style>
    <div class="page">${header(resume.basics ?? {})}<article>${esc(letter)}</article></div></html>`;
}
