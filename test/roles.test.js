import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rank, readyKinds, roleFit } from '../lib/rank.js';

const now = '2026-12-22T00:00:00Z';
const by = (kind, title, description = '') => roleFit({ title, description }, [kind])?.by;
// Titles that name the kind, then titles that only look like it.
const table = {
  'Applied AI': [['Applied AI Engineer', 'ML Engineer', 'Software Engineer, GenAI', 'Research Scientist'],
    ['Sales Engineer, AI', 'AI Product Manager', 'Maintenance Engineer', 'Software Engineer II']],
  'Voice AI': [['Voice AI Engineer', 'Speech Engineer', 'Conversational AI Developer', 'Software Engineer, Text-to-Speech', 'ASR Engineer'],
    ['Staff Engineer, Telephony', 'Voice Network Engineer', 'Senior Voice Telecommunications Engineer', 'Voice AI Sales Engineer', 'Software Engineer, Invoices', 'AI Engineer']],
  Backend: [['Backend Engineer', 'Back-end Developer', 'Platform Engineer', 'Software Engineer, Distributed Systems'],
    ['Backend Security Engineer', 'Frontend Engineer', 'Lead Developer, Portworx Backup']],
  Frontend: [['Frontend Engineer', 'Senior Front-End Developer', 'UI Engineer', 'React Developer', 'Web Developer', 'Software Engineer, Frontend'],
    ['Senior React Native Engineer', 'Frontend Support Engineer', 'Build Engineer', 'Senior Software Engineer - Fullstack', 'Backend Engineer', 'Engineering Manager, Frontend']],
  'Full stack': [['Full Stack Engineer', 'Senior Software Engineer - Fullstack', 'Full-stack Developer', 'Frontend/Backend Engineer'],
    ['Frontend Engineer', 'Backend Engineer', 'Member of Technical Staff - FlashArray', 'Full Stack Support Engineer']],
  Mobile: [['Senior React Native Engineer', 'iOS Engineer', 'Android Developer', 'Mobile Engineer', 'Flutter Developer', 'Mobile Engineer, Android'],
    ['Autonomous Mobile Robots Engineer', 'Mobile QA Engineer', 'Cisco IOS Network Engineer', 'React Developer', 'Automobile Software Engineer']],
  'Data engineering': [['Data Engineer', 'Senior Data Engineer II', 'Data Platform Engineer', 'Analytics Engineer', 'ETL Developer'],
    ['Database Engineer', 'Data Center Engineer', 'Data Scientist', 'Data Solutions Engineer', 'Analytics Manager']],
  'DevOps and SRE': [['Site Reliability Engineer', 'DevOps Engineer', 'Senior SRE', 'Cloud Infrastructure Engineer', 'Platform Engineer'],
    ['Reliability Test Engineer', 'DevOps Manager', 'Backend Engineer', 'Data Platform Engineer', 'Cloud Security Engineer', 'Operations Engineer']],
  Security: [['Security Engineer', 'Software Engineer, Security', 'Application Security Engineer', 'Engineer, IAM', 'DevSecOps Engineer'],
    ['Security Sales Engineer', 'Security Compliance Engineer', 'Frontend Engineer, Security', 'Software Engineer II', 'Head of Security']]
};

test('Each ready-made kind matches its own titles and leaves near misses out', () => {
  assert.deepEqual(Object.keys(readyKinds), Object.keys(table));
  for (const [kind, [matches, misses]] of Object.entries(table)) {
    for (const title of matches) for (const name of [kind, kind.toLowerCase()]) assert.equal(by(name, title), 'title', `${name}: ${title}`);
    for (const title of misses) assert.notEqual(by(kind, title), 'title', `${kind}: ${title}`);
  }
});

test('A general title is general for every kind, and a specialist one is left out unless asked for', () => {
  for (const kind of Object.keys(table)) {
    for (const title of ['Software Engineer II', 'Founding Engineer', 'Product Engineer', 'Member of Technical Staff - FlashArray', 'Staff Engineer, Telephony',
      'Lead Developer, Portworx Backup', 'Forward Deployed Research Engineer']) assert.equal(by(kind, title), '', `${kind}: ${title}`);
    for (const title of ['Sales Engineer', 'Engineering Manager', 'Recruiter']) assert.equal(by(kind, title), undefined, `${kind}: ${title}`);
  }
  for (const title of ['Site Reliability Engineer', 'Senior SRE', 'iOS Engineer', 'Data Engineer', 'Security Engineer', 'Frontend Engineer'])
    assert.equal(roleFit({ title }, ['applied AI', 'backend']), null, title);
});

test('Duties name a kind when the title does not', () => {
  const duties = { 'Applied AI': 'Build machine learning models', 'Voice AI': 'Build voice agents for clinics', Backend: 'Design backend services', Frontend: 'Build user interfaces',
    'Full stack': 'Ship features across frontend and backend', Mobile: 'Build our iOS and Android apps', 'Data engineering': 'Maintain data pipelines',
    'DevOps and SRE': 'Maintain our Kubernetes clusters', Security: 'Build threat detection' };
  assert.deepEqual(Object.keys(duties), Object.keys(readyKinds));
  for (const [kind, text] of Object.entries(duties)) assert.equal(by(kind, 'Software Engineer II', text), 'duties', kind);
  for (const [kind, text] of [['Mobile', 'Build a mobile-first company'], ['Security', 'Design systems with scale, security and speed in mind'],
    ['Voice AI', 'Build a product that gives patients a voice'], ['Frontend', 'Design systems that scale'], ['Backend', 'We are a backend company']])
    assert.equal(by(kind, 'Software Engineer II', text), '', `${kind}: ${text}`);
  // Voice AI is work inside AI and backend roles, so their titles do not rule it out.
  assert.equal(by('Voice AI', 'AI Engineer', 'Build voice agents'), 'duties');
  assert.equal(by('Voice AI', 'AI Engineer', 'Build ranking models'), undefined);
  assert.equal(by('Frontend', 'AI Engineer', 'Build user interfaces'), undefined);
});

test('Kinds of your own still match their words', () => {
  assert.equal(by('agentic ai', 'Agentic AI Engineer'), 'title');
  assert.equal(by('voice agents', 'Software Engineer', 'Build voice agents'), 'duties');
  assert.equal(by('salesforce', 'Salesforce Developer'), 'title');
  assert.equal(by('Compiler', 'Compiler Engineer'), 'title');
});

test('A ranked role says what makes it focused, and its score does not depend on that', () => {
  const role = (title, prefs, description = '') => rank({ title, description, eligibility: 'confirmed', location: 'Pune' }, {}, { roleFamilies: ['backend'], ...prefs }, now);
  assert.equal(role('Backend Engineer').focus, 'title');
  assert.equal(role('Software Engineer', {}, 'Build backend services').focus, 'duties');
  assert.equal(role('Founding Engineer').focus, '');
  assert.equal(role('Founding Engineer', { roles: 'founding, staff' }).focus, 'title');
  assert.equal(role('Frontend Engineer').focus, null);
  assert.equal(role('Frontend Engineer', { roles: 'frontend' }).focus, null);
  assert.deepEqual([role('Backend Engineer').components.role, role('Software Engineer', {}, 'Build backend services').components.role, role('Founding Engineer').components.role], [30, 30, 18]);
});

test('SEO, go-to-market and React Native titles are not matched by duties that mention AI', () => {
  for (const title of ['SEO Engineer', 'GTM Engineer', 'React Native Developer'])
    assert.equal(roleFit({ title, description: 'You will build AI tools.' }, ['applied AI', 'backend']), null);
  assert.equal(by('Mobile', 'React Native Developer'), 'title');
});
