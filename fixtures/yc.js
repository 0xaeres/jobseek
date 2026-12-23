// Shapes copied from the public YC directory and job pages.
export const company = (slug, extra = {}) => ({ name: slug, slug, batch: 'Winter 2021', stage: 'Early',
  all_locations: 'Bengaluru, KA, India', regions: ['India'], ...extra });

export const posting = (slug, extra = {}) => ({ title: 'Backend Engineer',
  url: `/companies/${slug}/jobs/abc-backend-engineer`, location: 'Bengaluru, KA, IN', type: 'Full-time',
  minExperience: '3+ years', visa: 'US citizen/visa only', skills: ['Node.js'], salaryRange: '',
  companyName: slug, companyBatchName: 'W21', ...extra });

export const page = jobPostings => '<div data-page="' +
  JSON.stringify({ component: 'WaasShowJobsPage', props: { jobPostings } })
    .replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;') + '"></div>';
