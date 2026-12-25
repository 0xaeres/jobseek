# Jobseek

## Platform
Local web app and Mac desktop app for one tech candidate. Node, browser JavaScript and Playwright. Files are stored locally. A confirmed Gmail send shares the reviewed email and application PDF with Google and the chosen recipient. Explicit AI requests use the user's Claude Code or Codex login and send the relevant text to that provider.

## Workflow
Maintain a master resume by hand or through reviewed AI edits. The editor shows the printed pages beside the text and says when the resume runs past one page. Use one single-column A4 format based on the supplied FDE resume. An application resume should fit one page, and the master may be longer. An application says when its resume runs past one page, and the download is never blocked. A review of an application resume that runs over shortens wordy bullets first, then proposes cuts of the least relevant ones, which the owner chooses one by one. The master and profile resumes never get cuts. Turn a posting into a separate editable resume, cover letter and optional founder or hiring manager message. Ask for missing evidence. Minimize model calls.

## Letters and emails
A letter has 170 to 240 words and an email 80 to 120. Each shows what the candidate noticed about the product, who they are and why they want the role. Opinions and interests may be inferred from what the candidate built. Events, results and reasons for past decisions come only from the candidate. Before the letter and email, the writer thinks in five private notes, which are never shown or saved. Writing for a saved application also sends its saved research facts.

The About me note is the candidate's own words on what they enjoy and want, up to 2,000 characters, shared by all search profiles and kept in `preferences.json`. It is sent to the chosen assistant only when it drafts, revises or checks a letter or email, including the resume edits of that application, and in the second read of those drafts. A review of the master or a profile resume, job search, company research, startup discovery, fit checks, skill insights and import never receive it.

Every draft gets one extra call, the second read, to the chosen assistant's writing model. It receives the resume without contact details, the follow-up answers, the About me note if there is one, the letter and the email. It never receives the posting. Sentences it cannot find in the resume, answers or note are marked "Not in your resume" and block Gmail until they are rewritten or confirmed. If the second read does not finish, the draft is still shown and the page says so.

## Search
A search profile holds one kind of job search: its kinds of role, places, company type, expected pay and optional resume. Today, Jobs and Skill insights follow the profile on screen, so the candidate thinks about one kind of role at a time. Roles that name what the profile wants come first and general ones wait behind a button, as do roles that ask for at least two years more than the resume shows. Saved, applied and dismissed roles, and applications, are shared by all profiles. Expected pay never leaves the computer. Published pay below it lowers the rank, and missing pay costs nothing.

Prioritize AI startups hiring in India, including hybrid, on-site and remote jobs open to India. Judge a role by its full posting, never by a summary alone when the posting can be read. Surface geographic uncertainty. Ranking is local and explained in sentences, never as a hiring probability. The candidate can ask one assistant to check their fit for a role or to look for startups. Companies found that way without a confirmed role are shown apart from jobs. Today always suggests from the newest ranking, while the list in Jobs moves only when the candidate asks. An hourly refresh is available while the app is open, and is off by default.

## Applications
Each saved application has a status and an optional follow-up date. Marking one as applied suggests a follow-up in seven days. Keep outreach in draft until the candidate chooses to send it.

## Skill insights
Compare the resume in use with the stored postings of the search profile and say what to do about each gap: check the wording, add evidence, or learn. Never add a skill to the resume.
