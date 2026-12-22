// A number from another assignment, a job ad or a date is not evidence for this bullet.
const metric = /(?<![\p{L}\d])(?:[$€£₹])?\d+(?:[.,]\d+)*(?:\s?(?:%|×|x\b|k\b|m\b|b\b|ms\b|seconds?\b|minutes?\b|hours?\b|days?\b|weeks?\b|months?\b|years?\b|million\b|billion\b|percent\b|users?\b|requests?\b|queries\b|jobs?\b|regions?\b))?\+?/giu;
const metrics = text => (text.match(metric) || []).map(s => s.toLowerCase().replace(/\s+/g, '').replace(/percent$/, '%'));
const team = /\b(we|our|team|helped|supported|assisted|contributed|collaborated|partnered)\b/i;
const lead = /\b(led|owned|spearheaded|single-handedly|solely|independently|architected)\b/i;
const terms = text => text.match(/[\p{L}\d][\p{L}\d+#]*(?:[.-][\p{L}\d]+)*/gu) || [];

export function checkClaim(source, proposed) {
  const originalMetrics = metrics(source);
  const known = new Set(originalMetrics);
  const missing = [...new Set(metrics(proposed).filter(n => !known.has(n)))];
  const warnings = [];
  if (missing.length) warnings.push('Confirm new figures or units (' + missing.join(', ') + ')');
  else if (originalMetrics.length && originalMetrics.join('|') !== metrics(proposed).join('|'))
    warnings.push('Check removed or reordered measurements');
  if ((team.test(source) && !team.test(proposed)) || (lead.test(proposed) && !lead.test(source)))
    warnings.push('Confirm personal ownership');
  const original = new Set(terms(source).map(t => t.toLowerCase()));
  const added = terms(proposed).filter((t, index) =>
    (/[A-Z].*[A-Z]|[a-z][A-Z]|[+#]/.test(t) || (index > 0 && /^[A-Z][a-z]/.test(t))) &&
    !original.has(t.toLowerCase()));
  if (added.length) warnings.push('Check terminology (' + [...new Set(added)].join(', ') + ')');
  return warnings.join('. ');
}

export function editableFields(resume) {
  const fields = Object.create(null);
  function add(field, label, before = '', source = before) {
    fields[field] = { label, before, source: String(source) };
  }
  add('basics.label', 'Professional title', resume.basics.label);
  add('basics.summary', 'Professional summary', resume.basics.summary);
  for (const section of ['work', 'projects', 'skills', 'awards']) {
    resume[section]?.forEach((entry, i) => {
      const prefix = section + '.' + i;
      const label = entry.name || entry.title || entry.position || section + ' ' + (i + 1);
      if (section === 'work' || section === 'projects') {
        if (!entry.highlights?.length) add(prefix + '.highlights.0', label + ' · First bullet');
        entry.highlights?.forEach((line, j) => add(prefix + '.highlights.' + j, label + ' · Bullet ' + (j + 1), line));
      }
      if (section !== 'skills') {
        const key = section === 'projects' ? 'description' : 'summary';
        add(prefix + '.' + key, label + ' · ' + key, entry[key]);
      }
      if (section === 'skills' || section === 'projects')
        add(prefix + '.keywords', label + ' · Skills', entry.keywords || [], entry.keywords?.join(' '));
    });
  }
  return fields;
}

export function assess(fields, suggestions) {
  const edits = [], feedback = [], seen = new Set();
  for (const suggestion of suggestions) {
    const { field, text, reason, emphasis } = suggestion;
    if (!Object.hasOwn(fields, field) || seen.has(field)) continue;
    seen.add(field);
    const { label, before, source } = fields[field];
    const bullet = field.includes('.highlights.');
    if (bullet) {
      const evidence = {};
      for (const key of ['outcome','measure','contribution']) {
        const quote = suggestion[key].trim();
        const shared = key === 'contribution' && (/\b(we|our team)\b/i.test(quote) ||
          (/^(we|our team)\b/i.test(source.trim()) && !/\bI\b/.test(source)));
        evidence[key] = quote && !shared && source.includes(quote) ? quote : '';
      }
      feedback.push({ field, label, source, evidence, reason });
    }
    if (!text.trim()) continue;
    const after = field.endsWith('.keywords') ? text.split('\n').map(s => s.trim()).filter(Boolean) : text.trim();
    if (bullet && /[\r\n]/.test(after)) continue;
    const bold = bullet && emphasis && emphasis.length <= 60 && after.includes(emphasis) && emphasis !== after ? emphasis : '';
    if (JSON.stringify(before) === JSON.stringify(after) && !bold) continue;
    let warning = checkClaim(source, text);
    if (Array.isArray(after)) {
      if (after.some(k => !before.includes(k))) warning = [warning, 'Confirm added skills'].filter(Boolean).join('. ');
      if (before.some(k => !after.includes(k))) warning = [warning, 'Check removed skills'].filter(Boolean).join('. ');
    }
    if (bullet && !source.trim()) warning = [warning, 'Confirm the first example for this entry'].filter(Boolean).join('. ');
    edits.push({ field, label, before, after, warning, reason, bold });
  }
  return { edits, feedback };
}
