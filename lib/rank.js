import { companyType, eligible, excludesIndia } from './sources.js';
import { comparePay } from './pay.js';

export const defaults = {
  roleFamilies: ['applied AI', 'backend'], locations: ['Bengaluru', 'remote India'], workplace: 'any',
  employerType: 'balanced', preferYC: true, preferRecentlyFunded: true, fundingWindowDays: 180,
  excludedCompanies: [], roles: '', pay: null
};

const day = 86400000;
// The ready-made role kinds, in the order the interface offers them. `title` also reads the duties in a posting,
// unless its words are too common there and `duties` names the work more closely.
export const readyKinds = {
  'Applied AI': { title: /\b(ai|ml|machine learning|applied scientist|research scientist|llms?|genai|artificial intelligence|nlp|deep learning|generative ai)\b/i },
  'Voice AI': { title: /\b(voice(?! (?:of|over|network|tele))|speech|conversational ai|asr|tts)\b/i,
    duties: /\b(voice[ -](?:ai|agents?|assistants?|bots?|models?|pipelines?|products?|interfaces?|synthesis)|speech|conversational ai|asr|tts)\b/i,
    // It is work inside AI and backend roles, so a title naming one of those does not rule it out.
    inside: true },
  Backend: { title: /\b(back[ -]?end|distributed systems|server[ -]?side|platform|infrastructure|microservices|rest(?:ful)? apis?)\b/i },
  Frontend: { title: /\b(front[ -]?end|ui(?:\/ux)?|web (?:developer|engineer|ui|apps?|applications?)|react(?:\.?js)?(?![ -]native)|angular|vue)\b/i,
    duties: /\b(front[ -]?end|user[ -]interfaces?|ui components?)\b/i },
  'Full stack': { title: /\b(full[ -]?stack|front[ -]?end ?(?:and|&|\/) ?back[ -]?end|back[ -]?end ?(?:and|&|\/) ?front[ -]?end)\b/i },
  Mobile: { title: /\b(mobile(?! robot)|android|(?<!cisco )ios|react[ -]native|flutter)\b/i,
    duties: /\b((?:mobile|android|ios) (?:apps?|applications?|clients?|sdks?|features?|experiences?)|react[ -]native|flutter)\b/i },
  'Data engineering': { title: /\b(data engineer(?:ing)?|data (?:platforms?|infrastructure|pipelines?|warehous(?:es?|ing)|lakes?|lakehouses?)|etl|analytics engineer(?:ing)?|big data)\b/i },
  'DevOps and SRE': { title: /\b(devops|devsecops|sre|(?:site|cloud|database|service) reliability|(?<!\bdata )infrastructure|cloud engineer|(?<!\b(?:data|ml|ai) )platform engineer)\b/i,
    duties: /\b(devops|sres?|site reliability|infrastructure[ -]as[ -]code|terraform|kubernetes clusters?|cloud infrastructure)\b/i,
    // "Senior SRE" is a full title without the word engineer.
    alone: /\bsre\b/i },
  Security: { title: /\b(security|cybersecurity|appsec|infosec|devsecops|secops|iam|threat|penetration)\b/i,
    duties: /\b((?:application|product|cloud|network|information)[ -]security|cybersecurity|security (?:tools?|tooling|platforms?|products?|software|engineering)|threat (?:detection|modell?ing|hunting)|penetration test(?:s|ing)?)\b/i }
};
const ready = new Map(Object.entries(readyKinds).map(([name, kind]) => [name.toLowerCase(), kind]));
const engineering = /\b(engineer|developer|sde|swe|(?:applied|research) scientist|member of technical staff)\b/i;
const specialist = /\b(technical services|technical documentation|it automation|threat|iam|deployment engineer|security|cybersecurity|sales|presales|marketing|solutions?|support|customer (?:success|experience)|compliance|analytics|operations|developer relations|front[ -]?end|mobile|android|ios|react[ -]native|seo|gtm|salesforce|qa|quality assurance|test|testing|devsecops|secops|finops|site reliability|devops|data engineer)\b/i;
const responsibilities = /(?:^|[.!?\n•:]\s*|you(?:'ll| will) |to )\s*[-*]?\s*(?:build|design|develop|implement|maintain|own|scale|deploy|train|ship|create|responsibilities)(?:ing)?\b[^.!?\n]{0,120}/gi;

// The preferred kind a role is for, and whether its title or its duties name it. An engineering title where neither does
// is general and has both empty. Any other role is null.
export function roleFit({ title = '', description = '' }, preferred = defaults.roleFamilies) {
  const asked = preferred.map(term => ({ term, ...ready.get(term.toLowerCase()) }));
  const technical = text => engineering.test(text) || asked.some(kind => kind.alone?.test(text));
  if (!technical(title) || /\b(manager|director|head|recruiter|advocate)\b/i.test(title)) return null;
  const match = (text, part, kinds = asked) => kinds.find(kind =>
    kind.title ? (kind[part] ?? kind.title).test(text) : text.toLowerCase().includes(kind.term.toLowerCase()))?.term;
  // A speciality still counts against a role unless it is the one a ready-made kind asks for.
  const special = text => specialist.test(asked.reduce((rest, kind) => kind.title ? rest.replace(new RegExp(kind.title, 'gi'), '·') : rest, text));
  const [main] = title.split(/,|\s+[-–—|]\s+/);
  const direct = technical(main) && match(main, 'title');
  if (direct && !special(main)) return { kind: direct, by: 'title' };
  if (special(title) && !asked.some(kind => !kind.title && specialist.test(kind.term) && title.toLowerCase().includes(kind.term.toLowerCase()))) return null;
  const named = match(title, 'title');
  if (named) return { kind: named, by: 'title' };
  const other = readyKinds['Applied AI'].title.test(title) || readyKinds.Backend.title.test(title);
  const kind = match((description.match(responsibilities) || []).join(' '), 'duties', other ? asked.filter(kind => kind.inside) : asked);
  return kind ? { kind, by: 'duties' } : other ? null : { kind: '', by: '' };
}
// The ready-made kind whose words a kind of role shares, other than those already chosen. The more specific ones come last.
export function closeKind(kind, chosen) {
  const taken = new Set(chosen.map(name => name.toLowerCase()));
  return Object.entries(readyKinds).findLast(([name, { title, duties }]) => !taken.has(name.toLowerCase()) && (title.test(kind) || duties?.test(kind)))?.[0];
}
export const roleMatch = (job, preferred) => roleFit(job, preferred)?.kind ?? null;

const tools = 'Python Java TypeScript Rust SQL SQLite Redis MongoDB Docker Azure Kafka React PyTorch TensorFlow LangChain Spark Scala FastAPI Flask Django Spring GraphQL gRPC Elasticsearch Cassandra MySQL DynamoDB Snowflake Airflow Databricks BigQuery Pandas NumPy Hadoop Terraform Ansible Linux Prometheus Grafana Datadog Jaeger Splunk RabbitMQ Nginx Git Jenkins Express Next.js Vue.js Rails Ruby PHP Kotlin'.split(' ');
export const skillAliases = {
  ...Object.fromEntries(tools.map(name => [name, []])),
  Go: ['Golang'], PostgreSQL: ['Postgres'], Kubernetes: ['K8s', 'EKS'],
  JavaScript: ['JS'], 'Node.js': ['NodeJS', 'Node JS'], C: [], 'C++': [], 'C#': [],
  LLM: ['LLMs', 'large language model', 'large language models'],
  RAG: ['retrieval augmented generation', 'retrieval-augmented generation'],
  AWS: ['Amazon Web Services'], GCP: ['Google Cloud', 'Google Cloud Platform'],
  OpenTelemetry: ['OTel'], 'CI/CD': ['CI CD'], 'REST API': ['REST APIs', 'RESTful APIs'],
  'distributed systems': [], observability: [], 'event-driven systems': [], 'system design': [],
  'model evaluation': ['LLM evaluation'], retrieval: [], 'AI agents': [], 'fine-tuning': [], 'inference serving': []
};

// Tool names that are also English words, and concepts with many spellings.
const special = {
  go: '(?:golang|(?-i:Go|GO)(?![ -]+(?:to[ -]+market|above|beyond|through|live|for|the|into|to|deep|ahead|getter|big)\\b))',
  javascript: '(?:javascript|(?<!\\.|node )js)',
  c: '(?<!\\.|series |section |class |grade |option )(?-i:C)(?![-&\'’]|\\.\\w)',
  react: '(?-i:React)(?!\\.\\w| (?:quickly|to)\\b)',
  express: '(?-i:Express)(?! (?:your|interest|yourself)\\b)',
  spring: '(?-i:Spring)(?! 20\\d\\d)',
  spark: '(?-i:Spark)(?! (?:joy|innovation|curiosity|change|ideas)\\b)',
  rails: '(?<!safety |guard )(?-i:Rails)',
  'distributed systems': '(?<!globally |geographically )distributed (?:[\\w-]+ )?(?:systems?|computing|architectures?|services|applications)',
  'event-driven systems': 'event[- ](?:driven|sourc(?:ed|ing))',
  'system design': '(?<!distributed |operating )systems? design',
  'model evaluation': '(?:(?:model|llm|agent|ai|rag|retrieval|offline)[ -]eval(?:uation)?s?|evals|evaluation (?:frameworks?|pipelines?|harness(?:es)?|suites?|datasets?)|evaluat(?:e|ed|ing) (?:[\\w-]+ )?(?:models?|LLMs?))',
  retrieval: '(?<!password |data |document |record )retrieval(?![ -]augmented| of\\b)',
  'ai agents': '(?:(?:AI|LLM|autonomous|tool[- ]calling|coding)[ -]agents?|multi[- ]agent|agentic|agent (?:frameworks?|orchestration|workflows?|systems?))',
  'fine-tuning': '(?:fine[- ]?tuning(?! (?:your|the)\\b)|fine[- ]?tuned? (?:[\\w-]+ ){0,2}?(?:models?|LLMs?))',
  'inference serving': '(?:inference (?:serving|services?|frameworks?|engines?|infrastructure|optimi[sz]ation|stack|platform|systems?)|(?:model|LLM) serving|serv(?:e|ed|es|ing) (?:(?:embedding|reranking|ranking|language|ML|AI|LLM|and) ){1,4}models)'
};

function skillPattern(names) {
  const terms = special[names[0].toLowerCase()] ?? names.map(name => RegExp.escape(name)).join('|');
  return new RegExp('(?<!\\w)(?:' + terms + ')(?![\\w+#])', 'i');
}
const patterns = Object.entries(skillAliases).map(([name, aliases]) => [name, skillPattern([name, ...aliases])]);
export const skillPatterns = Object.fromEntries(patterns);
const known = new Set(Object.entries(skillAliases).flatMap(([name, aliases]) => [name, ...aliases]).map(s => s.toLowerCase()));

export function evidenceTexts(resume) {
  return [...resume.work || [], ...resume.projects || []].flatMap(item =>
    [...item.highlights || [], item.description, item.summary, item.position, ...item.keywords || []]).filter(Boolean);
}

// What a resume shows of each skill, and what each posting asked for against it. The search of a long posting is the slow part
// of ranking, so it is done once for each text until the resume changes.
const prepared = new WeakMap();
let last;
function held(resume) {
  if (prepared.has(resume)) return prepared.get(resume);
  const skills = resume.skills?.flatMap(s => s.keywords || []) || [];
  const evidence = evidenceTexts(resume).join('\n'), listed = skills.join('\n');
  const key = JSON.stringify([skills, evidence]);
  // shortcut: postings that have closed stay in the map until this many are held, then all are read again.
  if (last?.key !== key || last.scores.size > 5000) {
    const custom = [...new Set(skills.map(s => s.trim().toLowerCase()))].filter(s => s && !known.has(s));
    last = { key, scores: new Map(), terms: (skills.length || evidence.trim()) && [...patterns, ...custom.map(s => [s, skillPattern([s])])]
      .map(([skill, pattern]) => ({ skill, pattern, worth: pattern.test(evidence) ? 1 : pattern.test(listed) ? 0.5 : 0 })) };
  }
  prepared.set(resume, last);
  return last;
}

function skillScore(description, resume, reasons) {
  const { terms, scores } = held(resume);
  if (!terms) return 0.5;
  let score = scores.get(description);
  if (!score) {
    score = { total: 0, credit: 0, matches: [] };
    for (const { skill, pattern, worth } of terms) {
      if (!pattern.test(description)) continue;
      score.total++;
      score.credit += worth;
      if (worth) score.matches.push(worth === 1 ? skill : skill + ' (skills list)');
    }
    scores.set(description, score);
  }
  const { total, credit, matches } = score;
  if (matches.length) reasons.push('Matching skills: ' + matches.join(', '));
  else if (total) reasons.push('No matching skills found in the resume');
  // Six neutral observations keep short skill lists close to the midpoint.
  return (credit + 3) / (total + 6);
}

function employerScore(job, prefs, age, reasons) {
  let points = 3;
  if (prefs.employerType !== 'balanced') {
    const type = companyType(job), preferred = type === prefs.employerType;
    if (type) points = preferred ? 6 : 0;
    reasons.push(type ? `${preferred ? 'Preferred' : 'Other'} company type: ${type}` : 'Company size unknown');
  }
  if (prefs.preferYC && job.ycBatch) {
    points += 2;
    reasons.push('YC ' + job.ycBatch);
  } else if (!prefs.preferYC || job.ycBatch !== false) points++;
  const days = age(job.funding?.date);
  if (!prefs.preferRecentlyFunded || !(days >= 0) || URL.parse(job.funding?.source)?.protocol !== 'https:') points++;
  else if (days <= prefs.fundingWindowDays) {
    points += 2;
    reasons.push('Recently funded');
  }
  return points;
}

// The points for experience, and whether the posting asks for at least 2 more years than the work history shows.
function experienceScore({ title, description = '' }, work = [], asOf, reasons) {
  const requirement = /\b(\d{1,2})(?:\+|\s*(?:[-–]|\bto\b)\s*\d+)?\s+(?:years?|yrs?)['’]?\s+(?:of\s+)?(?:(?:[\w.+#-]+\s+){0,4}experience|building|developing|designing|working|programming)\b/i;
  const candidate = description.split(/\n|[.!?;]\s+/).filter(line =>
    !/\b(?:we|our (?:team|company)|the company)\s+(?:have|has|bring|brings|offer|offers|with)\s+(?:(?:over|more than|nearly)\s+)?\d/i.test(line));
  const required = Number(requirement.exec(candidate.join('\n'))?.[1]);
  const role = title?.replace(/member of technical staff/i, '');
  const level = /\b(staff|principal|head|lead)\b/i.exec(role)?.[1] || /\b(senior|sr)\b/i.exec(role)?.[1];
  if (!required && !level) return [7.5, false];
  const today = +new Date(asOf);
  const periods = work.map(({ startDate, endDate }) => [
    Date.parse(startDate), !endDate || /present|current|now/i.test(endDate) ? today : Math.min(today, Date.parse(endDate))
  ]).filter(([start, end]) => end > start).sort((a,b) => a[0] - b[0]);
  if (!periods.length) return [7.5, false];
  let last = -Infinity, duration = 0;
  for (const [start, end] of periods) {
    duration += Math.max(0, end - Math.max(start, last));
    last = Math.max(last, end);
  }
  const years = duration / (365.25 * day);
  if (!required) {
    const target = /^(senior|sr)$/i.test(level) ? 4 : 7;
    reasons.push('Seniority inferred from title: ' + level);
    return [Math.max(0, Math.min(15, 7.5 + 2 * (years - target))), false];
  }
  reasons.push(`${years.toFixed(1)} years of work history for ${required} years requested`);
  return [years >= required ? 15 : Math.max(0, 15 - 3 * (required - years)), required - years >= 2];
}

export function rank(job, resume, preferences, asOf) {
  const prefs = { ...defaults, ...preferences };
  const { title = '', location = '', description = '', workplace = 'unknown' } = job;
  if (prefs.excludedCompanies.some(c => c.toLowerCase() === job.company?.toLowerCase())) return null;
  if (job.eligibility === 'incompatible') return null;
  if (!job.eligibility && (excludesIndia(description) || excludesIndia(title) ||
      (location && !eligible({ location, workplaceType: workplace }) && !/^remote$/i.test(location)))) return null;
  const age = date => (new Date(asOf) - Date.parse(date)) / day;
  const reasons = [];
  const lower = title.toLowerCase();
  const fit = roleFit(job, prefs.roleFamilies), family = fit && fit.kind;
  const terms = prefs.roles.toLowerCase().split(',').map(s => s.trim()).filter(Boolean);
  const term = terms.find(s => lower.includes(s));
  const unrelated = title && family === null;
  let role = family ? 30 : title ? 18 : 15;
  if (terms.length && title) role = term ? Math.min(30, role + 6) : role - 3;
  if (unrelated) role = 0;
  reasons.push(unrelated ? 'Outside preferred roles' : family ? 'Role matches ' + family : 'No direct role match');
  if (term) reasons.push('Title matches ' + term);
  const preferred = prefs.locations.some(place => {
    if (/^remote india$/i.test(place)) return workplace === 'remote' && job.eligibility === 'confirmed';
    if (/^bengaluru$/i.test(place)) return /bangalore|bengaluru/i.test(location);
    return location.toLowerCase().includes(place.toLowerCase());
  });
  let geography = !location || job.eligibility === 'uncertain' || !prefs.locations.length ? 6 : preferred ? 12 : 3;
  if (prefs.workplace !== 'any') geography = geography / 2 + (workplace === 'unknown' ? 3 : workplace === prefs.workplace ? 6 : 0);
  reasons.push(job.eligibility === 'uncertain' ? 'Verify India eligibility' : preferred ? 'Preferred location' : location || 'Location unknown');
  const days = age(job.date);
  const payFit = comparePay(job.pay, prefs.pay), low = payFit?.place === 'below';
  const skills = 25 * skillScore(description, resume, reasons);
  const [experience, senior] = experienceScore(job, resume.work, asOf, reasons);
  const components = {
    role,
    skills,
    experience, geography, employer: employerScore(job, prefs, age, reasons),
    freshness: days >= 0 ? Math.max(0, 8 * (1 - days / 60)) : 4,
    ...low && { pay: -10 }
  };
  if (low) reasons.push(payFit.about ? 'Converted pay below your range' : 'Pay below your range');
  // Pay counts after the cap, or a role outside the profile would lose nothing.
  const { pay = 0, ...rest } = components;
  const score = Math.max(0, Math.min(unrelated ? 39 : 100, Math.round(Object.values(rest).reduce((a,b) => a + b))) + pay);
  // 'title' or 'duties' for a focused role, '' for a general one and null for one outside the profile.
  const focus = fit && (term ? 'title' : fit.by);
  return { score, components, reasons, focus, senior, payFit, band: score >= 75 ? 'strong' : score >= 55 ? 'possible' : 'stretch' };
}
