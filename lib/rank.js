import { eligible, excludesIndia } from './sources.js';

export const defaults = {
  roleFamilies: ['applied AI', 'backend'], locations: ['Bengaluru', 'remote India'], workplace: 'any',
  employerType: 'balanced', preferYC: true, preferRecentlyFunded: true, fundingWindowDays: 180,
  excludedCompanies: [], roles: ''
};

const day = 86400000;
const families = {
  'applied ai': /\b(ai|ml|machine learning|applied scientist|research scientist|llms?|genai|artificial intelligence|nlp|deep learning|generative ai)\b/i,
  backend: /\b(back[ -]?end|distributed systems|server[ -]?side|platform|infrastructure|microservices|rest(?:ful)? apis?)\b/i
};
const engineering = /\b(engineer|developer|sde|swe|(?:applied|research) scientist|member of technical staff)\b/i;
const specialist = /\b(technical services|technical documentation|it automation|threat|iam|deployment engineer|security|cybersecurity|sales|presales|marketing|solutions?|support|customer (?:success|experience)|compliance|analytics|operations|developer relations|front[ -]?end|mobile|android|ios|salesforce|qa|quality assurance|test|testing|devsecops|secops|finops|site reliability|devops|data engineer)\b/i;
const responsibilities = /(?:^|[.!?\n•:]\s*|you(?:'ll| will) |to )\s*[-*]?\s*(?:build|design|develop|implement|maintain|own|scale|deploy|train|ship|create|responsibilities)(?:ing)?\b[^.!?\n]{0,120}/gi;

export function roleMatch({ title = '', description = '' }, preferred = defaults.roleFamilies) {
  if (!engineering.test(title) || /\b(manager|director|head|recruiter|advocate)\b/i.test(title)) return null;
  const match = text => preferred.find(term => {
    const key = term.toLowerCase();
    return Object.hasOwn(families, key) ? families[key].test(text) : text.toLowerCase().includes(key);
  });
  const [main] = title.split(/,|\s+[-–—|]\s+/);
  const direct = engineering.test(main) && match(main);
  if (direct && !specialist.test(main)) return direct;
  if (specialist.test(title) && !preferred.some(term => specialist.test(term) && title.toLowerCase().includes(term.toLowerCase()))) return null;
  const family = match(title);
  if (family) return family;
  if (Object.values(families).some(pattern => pattern.test(title))) return null;
  return match((description.match(responsibilities) || []).join(' ')) || '';
}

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

function skillScore(description, resume, reasons) {
  const skills = resume.skills?.flatMap(s => s.keywords || []) || [];
  const evidence = evidenceTexts(resume).join('\n');
  if (!skills.length && !evidence.trim()) return 0.5;
  let total = 0, credit = 0;
  const matches = [];
  const listed = skills.join('\n');
  const custom = [...new Set(skills.map(s => s.trim().toLowerCase()))].filter(s => s && !known.has(s));
  for (const [skill, pattern] of [...patterns, ...custom.map(s => [s, skillPattern([s])])]) {
    if (!pattern.test(description)) continue;
    total++;
    if (pattern.test(evidence)) {
      credit++;
      matches.push(skill);
    } else if (pattern.test(listed)) {
      credit += 0.5;
      matches.push(skill + ' (skills list)');
    }
  }
  if (matches.length) reasons.push('Matching skills: ' + matches.join(', '));
  else if (total) reasons.push('No matching skills found in the resume');
  // Six neutral observations keep short skill lists close to the midpoint.
  return (credit + 3) / (total + 6);
}

function employerScore(job, prefs, age, reasons) {
  let points = 3;
  if (prefs.employerType !== 'balanced' && job.employerType) {
    points = prefs.employerType === job.employerType ? 6 : 0;
    reasons.push('Employer type: ' + job.employerType);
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

function experienceScore({ title, description = '' }, work = [], asOf, reasons) {
  const requirement = /\b(\d{1,2})(?:\+|\s*[-–]\s*\d+)?\s+(?:years?|yrs?)['’]?\s+(?:of\s+)?(?:(?:[\w.+#-]+\s+){0,4}experience|building|developing|designing|working|programming)\b/i;
  const candidate = description.split(/\n|[.!?;]\s+/).filter(line =>
    !/\b(?:we|our (?:team|company)|the company)\s+(?:have|has|bring|brings|offer|offers|with)\s+(?:(?:over|more than|nearly)\s+)?\d/i.test(line));
  const required = Number(requirement.exec(candidate.join('\n'))?.[1]);
  const role = title?.replace(/member of technical staff/i, '');
  const level = /\b(staff|principal|head|lead)\b/i.exec(role)?.[1] || /\b(senior|sr)\b/i.exec(role)?.[1];
  if (!required && !level) return 7.5;
  const today = +new Date(asOf);
  const periods = work.map(({ startDate, endDate }) => [
    Date.parse(startDate), !endDate || /present|current|now/i.test(endDate) ? today : Math.min(today, Date.parse(endDate))
  ]).filter(([start, end]) => end > start).sort((a,b) => a[0] - b[0]);
  if (!periods.length) return 7.5;
  let last = -Infinity, duration = 0;
  for (const [start, end] of periods) {
    duration += Math.max(0, end - Math.max(start, last));
    last = Math.max(last, end);
  }
  const years = duration / (365.25 * day);
  if (!required) {
    const target = /^(senior|sr)$/i.test(level) ? 4 : 7;
    reasons.push('Seniority inferred from title: ' + level);
    return Math.max(0, Math.min(15, 7.5 + 2 * (years - target)));
  }
  reasons.push(`${years.toFixed(1)} years of work history for ${required} years requested`);
  return years >= required ? 15 : Math.max(0, 15 - 3 * (required - years));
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
  const family = roleMatch(job, prefs.roleFamilies);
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
  const components = {
    role,
    skills: 25 * skillScore(description, resume, reasons),
    experience: experienceScore(job, resume.work, asOf, reasons), geography, employer: employerScore(job, prefs, age, reasons),
    freshness: days >= 0 ? Math.max(0, 8 * (1 - days / 60)) : 4
  };
  const score = Math.min(unrelated ? 39 : 100, Math.round(Object.values(components).reduce((a,b) => a + b)));
  return { score, components, reasons, band: score >= 75 ? 'strong' : score >= 55 ? 'possible' : 'stretch' };
}
