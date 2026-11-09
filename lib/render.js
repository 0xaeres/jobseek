const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const dates = (a, b) => [a, b].filter(Boolean).join(' – ');
const list = (a) => (Array.isArray(a) ? a : []);
const bullets = (hs) => (list(hs).length ? `<ul>${list(hs).map((h) => `<li>${esc(h)}</li>`).join('')}</ul>` : '');
const link = (url, text) => (typeof url === "string" && /^(https?:|mailto:|tel:)/i.test(url) ? `<a href="${esc(url)}">${esc(text)}</a>` : `<span>${esc(text)}</span>`);
const section = (title, body) => (body ? `<div class="section"><div class="section-title">${title}</div>${body}</div>` : '');

const CSS = `
  :root {
    --font-family: "Liberation Serif", 'Times New Roman', Georgia, 'DejaVu Serif', 'Arial Unicode MS', serif;
    --font-size: 10.5px;
    --page-margin: 0.5in;
  }
  @page { size: Letter; margin: var(--page-margin); }
  * { margin: 0; padding: 0; box-sizing: border-box; font-variant-ligatures: none; font-feature-settings: "liga" 0, "clig" 0, "dlig" 0; }
  html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { font-family: var(--font-family); font-size: var(--font-size); line-height: 1.42; color: #000; background: #fff;
    font-variant-ligatures: none; font-feature-settings: "liga" 0, "clig" 0, "dlig" 0; }
  .page { max-width: 8.5in; margin: 0 auto; background: #fff; overflow-wrap: anywhere; }
  .header { text-align: center; margin-bottom: 9px; break-inside: avoid; }
  .header h1 { font-size: 26px; font-weight: 400; letter-spacing: 0.005em; line-height: 1.1; margin-bottom: 2px; }
  .header-title { font-size: 13px; font-weight: 600; letter-spacing: 0.02em; margin-bottom: 4px; line-height: 1.2; }
  .contact-row { font-size: 10px; line-height: 1.5; }
  .contact-row a { color: #000; text-decoration: underline; }
  .contact-row > *:not(:last-child)::after { content: "\\00a0|"; margin-inline: 4px; }
  .section { margin-bottom: 8px; }
  .section-title { font-size: 11px; font-weight: 400; text-transform: uppercase; letter-spacing: 0.04em;
    border-bottom: 0.8px solid #000; padding-bottom: 1px; margin-bottom: 4px; break-after: avoid; page-break-after: avoid; }
  .summary-text { margin-top: 2px; }
  .job { margin-bottom: 7px; }
  .job:last-child { margin-bottom: 0; }
  .job-header { display: flex; justify-content: space-between; align-items: baseline; gap: 10px; }
  .job-company { font-size: 11.5px; font-weight: 700; }
  .job-period { font-size: 10.5px; white-space: nowrap; }
  .job-role { float: left; font-size: 10.5px; font-style: italic; }
  .job-location { font-size: 10.5px; font-style: italic; text-align: right; }
  .job-company, .job-role, .job-location, .project-title, .edu-location { break-after: avoid; page-break-after: avoid; }
  .job ul { clear: both; margin-top: 2px; padding-left: 15px; }
  .job li { margin-bottom: 1.5px; padding-left: 1px; }
  .project { margin-bottom: 5px; }
  .project-title { font-size: 10.5px; font-weight: 700; }
  .project-desc { margin-top: 1px; }
  .project-tech { font-size: 10px; font-style: italic; margin-top: 1px; break-before: avoid; page-break-before: avoid; }
  .project ul { margin-top: 2px; padding-left: 15px; }
  .edu-item, .award-item, .skill-item { margin-bottom: 4px; break-inside: avoid; page-break-inside: avoid; }
  .edu-header, .award-item { display: flex; justify-content: space-between; align-items: baseline; gap: 10px; }
  .edu-title, .award-title, .skill-category { font-weight: 700; }
  .edu-year, .award-date { white-space: nowrap; }
  .award-body { flex: 1; }
`;

function header(b) {
  const loc = b.location ?? {};
  const where = [loc.city, loc.region, loc.countryCode].filter(Boolean).join(', ');
  const parts = [
    b.phone && link(`tel:${b.phone}`, b.phone),
    b.email && link(`mailto:${b.email}`, b.email),
    b.url && link(b.url, b.url),
    ...list(b.profiles).filter((p) => p && typeof p === "object").map((p) => (typeof p.url === "string" && p.url ? link(p.url, p.url.replace(/^https?:\/\//, '')) : p.network && `<span>${esc(`${p.network}${p.username ? ': ' + p.username : ''}`)}</span>`)),
    where && `<span>${esc(where)}</span>`,
  ].filter(Boolean);
  return `<div class="header"><h1>${esc(b.name)}</h1>${b.label ? `<div class="header-title">${esc(b.label)}</div>` : ''}${parts.length ? `<div class="contact-row">${parts.join('')}</div>` : ''}</div>`;
}

const work = (w) => `<div class="job"><div class="job-header"><div class="job-company">${esc(w.name)}</div><div class="job-period">${esc(dates(w.startDate, w.endDate))}</div></div>
<div class="job-role">${esc(w.position)}</div><div class="job-location">${esc(w.location)}</div>${w.summary ? `<div class="summary-text">${esc(w.summary)}</div>` : ''}${bullets(w.highlights)}</div>`;

const project = (p) => `<div class="project"><div class="project-title">${p.url ? link(p.url, p.name ?? p.url) : esc(p.name)}${dates(p.startDate, p.endDate) ? ` <span class="job-period">${esc(dates(p.startDate, p.endDate))}</span>` : ''}</div>${p.description ? `<div class="project-desc">${esc(p.description)}</div>` : ''}${bullets(p.highlights)}${list(p.keywords).length ? `<div class="project-tech">${esc(list(p.keywords).join(', '))}</div>` : ''}</div>`;

const edu = (e) => `<div class="edu-item"><div class="edu-header"><div><span class="edu-title">${esc(e.institution)}</span>${[e.studyType, e.area].filter(Boolean).length ? `, ${esc([e.studyType, e.area].filter(Boolean).join(' in '))}` : ''}${e.score ? ` (${esc(e.score)})` : ''}</div><div class="edu-year">${esc(dates(e.startDate, e.endDate))}</div></div></div>`;

const award = (a) => `<div class="award-item"><div class="award-body"><span class="award-title">${esc(a.title)}</span>${a.awarder ? `, ${esc(a.awarder)}` : ''}${a.summary ? ` – ${esc(a.summary)}` : ''}</div><div class="award-date">${esc(a.date)}</div></div>`;

const skill = (s) => `<div class="skill-item"><span class="skill-category">${esc(s.name)}${list(s.keywords).length ? ':' : ''}</span> ${esc(list(s.keywords).join(', '))}</div>`;

export function render(resume) {
  const r = resume ?? {};
  const b = r.basics ?? {};
  const body = [
    header(b),
    section('Summary', b.summary ? `<div class="summary-text">${esc(b.summary)}</div>` : ''),
    section('Work Experience', list(r.work).map(work).join('')),
    section('Projects', list(r.projects).map(project).join('')),
    section('Education', list(r.education).map(edu).join('')),
    section('Awards', list(r.awards).map(award).join('')),
    section('Skills', list(r.skills).map(skill).join('')),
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
