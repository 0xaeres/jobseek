// A number from another assignment, a job ad or a date is not evidence for this bullet.
const metric = /(?<![\p{L}\d])(?:[$€£₹])?\d+(?:[.,]\d+)*(?:\s?(?:[kmb]|million|billion)\b)?\+?(?:\s?(?:%|×|(?:x|ms|s|seconds?|minutes?|hours?|hrs?|days?|weeks?|months?|years?|percent|users?|requests?|queries|jobs?|regions?|engineers?|customers?|teams?|people|developers?|employees?|servers?|[kmgt]b|records?|transactions?|tickets?|devices?|services?|apps?|projects?|clients?|rps|qps)\b))?\+?/giu;
const metrics = text => (text.match(metric) || []).map(s => s.toLowerCase().replace(/\s+/g, '').replace(/percent$/, '%'));
const team = /\b(we|our|team|helped|supported|assisted|contributed|collaborated|partnered)\b/i;
const lead = /\b(led|owned|spearheaded|single-handedly|solely|independently|architected|managed|directed|founded|oversaw|headed|drove|supervised)\b/i;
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

const wording = text => terms(text.toLowerCase()).sort().join(' ');

// A cut removes a whole bullet. It is an edit only while the resume has to get shorter.
const isCut = s => s.cut === true && !s.text.trim();

export function assess(fields, suggestions, cutting = false) {
  const edits = [], feedback = [], seen = new Set();
  for (const suggestion of suggestions.filter(s => !isCut(s))) {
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
    if (source !== text && wording(source) === wording(text)) continue;
    let warning = checkClaim(source, text);
    if (Array.isArray(after)) {
      if (after.some(k => !before.includes(k))) warning = [warning, 'Confirm added skills'].filter(Boolean).join('. ');
      if (before.some(k => !after.includes(k))) warning = [warning, 'Check removed skills'].filter(Boolean).join('. ');
    }
    if (bullet && !source.trim()) warning = [warning, 'Confirm the first example for this entry'].filter(Boolean).join('. ');
    edits.push({ field, label, before, after, warning, reason, bold });
  }
  // Cuts come last, so a rewrite of the same bullet wins.
  const left = {}, taken = new Set(edits.map(e => e.field));
  for (const { field, reason } of cutting ? suggestions.filter(isCut) : []) {
    const entry = /^(?:work|projects)\.\d+\.highlights\./.exec(field)?.[0];
    if (!entry || taken.has(field) || !fields[field]?.before.trim()) continue;
    left[entry] ??= Object.keys(fields).filter(k => k.startsWith(entry) && fields[k].before.trim()).length;
    if (left[entry] < 2) continue;
    left[entry]--;
    taken.add(field);
    const { label, before } = fields[field];
    edits.push({ field, label, before, after: '', warning: '', reason, bold: '', cut: true });
  }
  return { edits, feedback };
}

export function exactEvidence({path, quote}, resume, answers = []) {
  if (typeof path !== 'string' || typeof quote !== 'string' || !quote.trim()) return false;
  if (!/^(?:answers\.\d+\.answer|(?:basics|work|projects|education|skills|awards)(?:\.\w+)+)$/.test(path)) return false;
  const source = path.split('.').reduce((value, key) =>
    value && typeof value === 'object' && Object.hasOwn(value, key) ? value[key] : undefined,
    path.startsWith('answers.') ? {answers} : resume);
  return typeof source === 'string' && source.includes(quote);
}

const sentences = new Intl.Segmenter('en', {granularity:'sentence'});
const words = text => new Set(terms(text.toLowerCase()));
const technical = /^[a-z]+\.\w|^(?:graphql|grpc|elasticsearch|mongodb|mysql|cassandra|snowflake|airflow|pytorch|tensorflow|langchain|django|flask|fastapi|go|rust|redis|kafka|python|java|javascript|typescript|docker|kubernetes|postgres(?:ql)?|react|sql|aws|azure|ruby|scala|spark|swift|terraform|linux)$/i;
// "go" is mostly a verb, so it names the language only when capitalized and not starting the sentence.
const isTechnical = (t,i) => /^go$/i.test(t) ? t === 'Go' && i > 0 : technical.test(t);
const action = /\b(?:built|shipped|developed|implemented|reduced|cut|created|delivered|scaled|improved|designed|launched|increased|deployed|saved|migrated|supported|processed|maintained|migrated|worked)\b/i;
// An achievement put in front of a question, such as "We scaled to 9 million users, can we chat?"
const achieved = /\b(?:we|our \w+)(?:['’]ve| have| has| also)* (?!need\b)(?:\w+ed|built|cut|grew|ran|led|made|won|took|brought|kept|wrote|sold|drove)\b/i;
const calendar = /^(?:(?:mon|tues|wednes|thurs|fri|satur|sun)day|january|february|march|april|may|june|july|august|september|october|november|december)$/i;
const magnitude = /^(?:dozens|hundreds|thousands|millions|billions|doubled|tripled|quadrupled|halved|tenfold)$/i;
const spelled = /\b(?:two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|fifty)(?= (?:\w+ )?(?:years?|months?|engineers?|developers?|people|users?|customers?|clients?|teams?)\b)/gi;
const common = /^(?:the|and|for|are|was|has|have|our|you|your|with|from|that|this|into|its|their|they|team|company|role)$/i;

// A sentence of the About me note with one of these says what they want, so it never shows work they did.
// shortcut: a fact in the same sentence is lost too, so it is marked for the owner to confirm. Split clauses if that happens often.
const wish = /\b(?:want|would (?:like|love)|['’]d (?:like|love)|love to|hope|hoping|wish|interested in|curious|keen to|plan to|aim to|looking to|drawn to|learn|explore)\b/i;

const numerals = {2:'two',3:'three',4:'four',5:'five',6:'six',7:'seven',8:'eight',9:'nine',10:'ten',11:'eleven',12:'twelve',15:'fifteen',20:'twenty',30:'thirty',50:'fifty'};

function evidence(path, text, name, lines = []) {
  const pattern = name && new RegExp('(?<!\\w)'+RegExp.escape(String(name))+'(?!\\w)','i');
  return {path, pattern, words:words(text.replace(/\b\d+\b/g,n=>numerals[n] ? n+' '+numerals[n] : n)), figures:metrics(text), lines:lines.map(String)};
}

function ordered(source, figures) {
  let index = 0;
  for (const figure of figures) {
    index = source.indexOf(figure,index) + 1;
    if (!index) return false;
  }
  return true;
}

export function splitSentences(text) {
  // Query strings can contain sentence boundaries. Keep offsets for exact confirmation.
  const masked = text.replace(/https?:\/\/\S+/g,url=>url.replace(/[?!.](?=.)/g,'_'))
    .replace(/(?<=[^\n.!?,:])\n(?=[^\n\s•*-])/g,' ');
  return [...sentences.segment(masked)].map(({index,segment}) => text.slice(index,index+segment.length).trim());
}

export function reviewDraft(text, {resume, answers = [], posting = '', findings = [], company = '', title = '', edits = [], confirmed = [], aboutMe = ''}) {
  const {name = '', location = {}} = resume.basics || {};
  const entries = ['work','projects','education','awards'].flatMap(section =>
    (resume[section] || []).map((e,i) => evidence(section+'.'+i,
      [e.name,e.title,e.position,e.institution,e.studyType,e.area,e.score,e.startDate,e.endDate,e.date,e.description,e.summary,...e.highlights || [],...e.keywords || []].join(' '),e.name || e.title,[e.description,e.summary,...e.highlights || []].filter(Boolean))));
  // The candidate's own words: follow-up answers and the About me note. Each sentence of the note stands alone.
  const note = splitSentences(aboutMe).filter(Boolean).map(s=>({...evidence('aboutMe',s),wish:wish.test(s)}));
  const replies = [...answers.map(({answer},i)=>evidence('answers.'+i+'.answer',answer)),...note.filter(n=>!n.wish)];
  const sources = [evidence('posting',posting), ...(findings.facts || findings).map((f,i)=>evidence('findings.'+i,f.fact ?? f))];
  const places = [...posting.matchAll(/(?:\b(?:based in|Location:) )(\p{Lu}\p{Ll}+(?: \p{Lu}\p{Ll}+)*)/gu)]
    .map(m=>m[1]).filter(place=>!technical.test(place));
  const known = words([company,title,name,...places,...Object.values(location || {}),...(resume.work || []).map(e=>e.location)].join(' '));
  const skills = words((resume.skills || []).flatMap(s=>[s.name,...s.keywords || []]).join(' '));
  const rejected = edits.filter(e=>e.decision==='rejected' || e.accepted===false).map(e=>evidence(e.field,String(e.after)));
  // A cut matters when it is kept: its bullet is gone from the resume.
  const cuts = edits.filter(e=>e.cut && e.decision==='accepted').map(e=>evidence(e.field,String(e.before)));
  const links = JSON.stringify(resume).match(/https?:\/\/[^"\s]+/g) || [];
  const signoff = /^(?:best(?: regards)?|regards|sincerely|thanks|thank you|cheers|warm regards)\b[,!]?\s*|^[—-]\s*/i;
  // A draft may shorten "Engineer 2, Search Team" to "Engineer 2".
  const roleNames = [title,title.split(/,|\s[-–—|]\s/)[0]].filter(Boolean);
  const results = [];
  const draft = text.replace(/^Subject:[ \t]*/i,'');
  const cited = JSON.stringify([posting,findings,aboutMe]);
  for (const sentence of splitSentences(draft)) {
    const body = sentence.replace(/https?:\/\/\S+/g,url=>links.includes(url.replace(/[.,)]$/,'')) || cited.includes(url.replace(/[.,)]$/,'')) ? '' : url);
    if (!/\w/.test(body) || /\?$/.test(body) && !/\b(?:I|my)\b/i.test(body) && !achieved.test(body) && body.search(action) !== 0 || ['',name,name.split(' ')[0]].includes(body.replace(signoff,'')) ||
        /^(?:hi|hello|dear|hey)\b[^,.!?\d]{0,60},?$/i.test(body)) continue;
    // The role name can contain a level, such as "Engineer 2".
    const figures = metrics(roleNames.reduce((rest,role)=>rest.replaceAll(role,''),body).replace(/\b\d+[- ]minute (?=call|chat|conversation)/gi,''));
    const tokens = terms(body);
    const counts = body.match(spelled) || [];
    const aboutCompany = /^I (?:saw|noticed|read)\b/i.test(body) && !/\b(?:I|my)\b/i.test(body.slice(1));
    // "A platform handling 5 million jobs is where I want to work" describes the company, then an interest.
    const interest = /\bI (?:want|would like|hope|am (?:drawn|interested|excited))\b|\b(?:draws|interests|attracts|excites) me\b/i.exec(body);
    const aboutWork = interest && !/^(?:as (?:an?|someone)|having|bringing|with|after)\b/i.test(body) && !/\bmy\b/i.test(body) &&
      (body.match(/\bI\b/g) || []).length <= 1 && !action.test(body.slice(interest.index)) && !lead.test(body.slice(interest.index));
    const personal = !aboutCompany && !aboutWork && /\b(?:I|we|my|our|me|mine)\b/i.test(body) || !aboutCompany && !aboutWork && (action.test(tokens[0]) || lead.test(tokens[0]) || /^(?:as (?:an?|someone)|having|bringing)\b/i.test(body));
    const corporate = aboutCompany || aboutWork || !personal && (/\b(?:you|your|the company|the role|the team|the product)\b/i.test(body) ||
      company && body.toLowerCase().startsWith(company.toLowerCase()));
    const named = entries.filter(e=>e.pattern?.test(body));
    const required = tokens.filter((t,i) => lead.test(t) && (personal || !/^independently$/i.test(t)) || magnitude.test(t) || counts.includes(t) ||
      /^lead$/i.test(t) && /\b(?:tech|team|project|the) lead\b(?! time)/i.test(body) || !calendar.test(t) && (!known.has(t.toLowerCase()) &&
      (/[A-Z].*[A-Z]|[a-z][A-Z]|[+#]/.test(t) || isTechnical(t,i) || i && /^[A-Z][a-z]/.test(t)) &&
      (corporate || action.test(body) || !skills.has(t.toLowerCase()))));
    const claimsExperience = required.length && /\b(?:my|bring\w*|experience|expertise|background)\b/i.test(body);
    if (!claimsExperience && !figures.length && !action.test(body) && !lead.test(body) &&
        /^(?:I(?:['’]m| am| would|['’]d)? (?:applying|interested|excited|drawn|eager|looking|want|hope|love|like|welcome|look forward)|thank you|thanks for)/i.test(body)) continue;
    const content = tokens.filter(t=>t.length > 2 && !common.test(t) && !known.has(t.toLowerCase()));
    // Named entries constrain which measurements can travel together.
    let candidates = named.length ? named : entries;
    if (!corporate && named.length === 2) {
      const [a,b] = named;
      const both = {path:a.path+' + '+b.path,words:new Set([...a.words,...b.words])};
      candidates = [{...both,figures:[...a.figures,...b.figures]}, {...both,figures:[...b.figures,...a.figures]}];
    }
    // With no first person, own project or leading action, the sentence may describe the company.
    const neutral = !personal && !named.length && !/^(?:with|\w+ed|ran|wrote|grew|made|kept|won|took|brought|taught|oversaw)\b/i.test(body) && !/\bus\b/i.test(body);
    // A sentence about interest may name what only the note says, wishes included.
    candidates = corporate ? [...sources,...aboutWork ? note : []] : [...candidates,...replies,...neutral ? sources : []];
    if (!corporate && !action.test(body) && !lead.test(body) && !figures.length && tokens.some(t=>skills.has(t.toLowerCase())))
      candidates.push({path:'skills',words:skills,figures:[]});
    const matches = candidates.map(e=>{
      const missing = required.filter(t=>!e.words.has(t.toLowerCase()) && !e.words.has(t.toLowerCase().replace(/s$/,'')));
      const numbers = ordered(e.figures,figures);
      const overlap = content.filter(t=>e.words.has(t.toLowerCase())).length;
      return {path:e.path,missing,numbers,overlap,lines:e.lines || []};
    }).sort((a,b)=>b.numbers-a.numbers || a.missing.length-b.missing.length || b.overlap-a.overlap);
    const best = matches[0];
    const missing = best?.missing || required;
    let warning = '';
    // A sentence about the candidate rests on a cut bullet if that bullet says more of it than anything left does.
    const most = Math.max(1, ...matches.map(m=>m.overlap));
    const gone = !corporate && cuts.some(e=>content.filter(t=>e.words.has(t.toLowerCase())).length > most);
    if (!best || missing.length || !best.numbers || gone || (!best.overlap && !figures.length && (corporate || action.test(body)))) {
      const cutBullet = gone || cuts.some(e=>missing.some(t=>e.words.has(t.toLowerCase())) ||
        !best?.numbers && figures.some(n=>e.figures.includes(n)));
      const rejectedEdit = rejected.some(e=>missing.some(t=>e.words.has(t.toLowerCase())) ||
        !best?.numbers && figures.some(n=>e.figures.includes(n)));
      warning = [rejectedEdit && 'Rejected edit', cutBullet && 'Cut bullet', !best?.numbers && figures.length && 'Check figures, units or order ('+figures.join(', ')+')',
        missing.length && 'Check terminology or ownership ('+missing.join(', ')+')'].filter(Boolean).join('. ') || 'Missing evidence';
    }
    if (!warning && personal && (action.test(body) || lead.test(body)) && !team.test(body)) {
      const shared = line=>content.filter(t=>words(line).has(t.toLowerCase())).length;
      const source = best.lines.flatMap(line=>line.split(/(?<=[.!?])\s+/)).sort((a,b)=>shared(b)-shared(a))[0] || '';
      if (shared(source) > 1 && /\b(?:we|our|team|helped|assisted|contributed|collaborated|partnered)\b/i.test(source)) warning = 'The resume describes this as team work. State your part';
    }
    if (/https?:\/\//.test(body)) warning = 'Link missing from resume';
    const claim = {text:sentence,path:warning ? '' : best.path,warning:confirmed.includes(sentence+'\n'+warning) ? '' : warning};
    if (figures.length && !best?.numbers)
      claim.newFigures = figures.filter(n=>!candidates.some(e=>e.figures.includes(n)));
    results.push(claim);
  }
  return results;
}

const unseen = 'Not in your resume';
export function reviewClaims(resume, docs) {
  return ['letter','outreach'].flatMap(document=>{
    const text = docs[document] || '', confirmed = docs.confirmed?.[document] || [];
    const claims = reviewDraft(text,{...docs,resume,posting:docs.jobText,confirmed});
    // Sentences the second read marked count only while they are still in the text.
    for (const {text:marked} of (docs.unsupported || []).filter(u=>u.document === document && text.includes(u.text))) {
      let covered = claims.filter(c=>c.text.includes(marked) || marked.includes(c.text));
      if (!covered.length) claims.push(...covered = [{text:marked,path:'',warning:''}]);
      for (const claim of covered) {
        if (claim.warning || confirmed.includes(claim.text+'\n'+unseen)) continue;
        Object.assign(claim,{path:'',warning:unseen});
      }
    }
    return claims.map(c=>({...c,document}));
  });
}
