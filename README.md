<p align="center"><img src="public/icon.svg" width="88" alt="Jobseek logo"></p>

<h1 align="center">Jobseek</h1>

<p align="center"><strong>Which jobs are worth applying to today?</strong></p>

<p align="center">Jobseek ranks openings against your resume and tells you why each one fits.<br>It works best for tech jobs in India and remote roles open to India.</p>

<p align="center"><a href="https://github.com/0xaeres/jobseek/releases/latest/download/Jobseek-mac-arm64.dmg"><strong>Download Jobseek for Mac</strong></a></p>

<p align="center">Free, for Macs with Apple silicon. Nothing goes to an AI until you ask.<br>The app is not signed with Apple, so you have to <a href="#install">allow it in System Settings</a>.</p>

![The Jobs screen. A ranked list of roles on the left, and the reasons behind one score on the right.](docs/images/jobs.webp)

## How much of your evening goes into deciding where to apply?

You open a remote role and scroll to the bottom to find out whether the company hires in India. The next one asks for three years with a tool you used at your last job. You have the three years. Does your resume say so?

Did you ever finish that other application? Was it last week or the week before that you applied to the Bengaluru startup? Meanwhile, your AI has written a cover letter that says you ran Kafka in production. You didn't.

Jobseek keeps the openings and your applications in one app, and checks what the AI writes against your resume.

## See why a job ranks where it does

Jobseek reads the public Greenhouse, Lever and Ashby boards you choose, along with Y Combinator company pages. It scores each role on your Mac and explains the score in plain English. "You have 5.5 years of work history. It asks for 3." If a skill is in your list but nowhere in your work, it says that too.

<p align="center"><img src="docs/images/reasons.webp" width="560" alt="The reasons behind a score of 81, and the points for role, skills, experience, location, employer and freshness."></p>

You can open the score and see the points for each part. Here the skills got 12 of 25.

The score compares your resume and preferences with the posting. It does not predict whether you will get the job.

## Know who to follow up with

![The Today screen. The next step is a follow-up that is one day overdue, with later steps and best matches around it.](docs/images/today.webp)

Today opens with one thing to do. It might be a follow-up that is a day late, or a letter you have not finished. The steps after it and your best matches are on the same screen. When you mark a job as applied, Jobseek suggests a follow-up date a week later.

## Tailor your resume without adding things you never did

![Two suggested resume edits. The second adds Kafka, so Jobseek has left it out until the user checks it.](docs/images/edits.webp)

Pick a role and Jobseek drafts resume edits, a cover letter and an email. It matches each requirement to a line in your resume, or tells you there is no such line and asks you one question about the gap.

You decide which edits to keep. In the screenshot, the second suggestion adds "Kafka consumers". The original line never mentioned Kafka, so Jobseek left that suggestion out.

![A cover letter with one sentence marked, because the resume does not mention Kafka.](docs/images/letter.webp)

It reads the letter the same way. "I have run Kafka in production for two years" gets marked, because nothing in the resume says so. Rewrite the sentence, or confirm it if it is true. Jobseek can only check what your resume says. You know what you actually did.

Jobseek saves the application only when you tell it to, and it never applies for you.

## Do you need to learn that skill, or explain it better?

![The Skill insights screen. Skills are grouped by whether to reword, add proof or learn.](docs/images/insights.webp)

Once Jobseek has read 20 matching roles from five companies, it compares what they ask for with your resume. Sometimes you already describe the work in different words. Sometimes you list a skill without saying where you used it. Jobseek points out both, and lists the skills your resume does not touch yet. It never adds a skill to your resume.

## Edit your resume beside the printed page

![The resume editor. The fields of one job are on the left and the A4 page is on the right.](docs/images/resume.webp)

You type on the left and see the A4 page on the right. The PDF breaks where the preview does, and Jobseek tells you when you run past one page. If a bullet says what you did but not what came of it, a note under it asks "What changed because of this?"

## Also in the app

- Up to eight search profiles, each with its own kinds of role, expected pay and resume.
- A search for people to contact, with the page each address came from. The email opens in your Gmail and you press Send.

## What stays on your Mac

Your resume and applications are files on your computer. Jobseek has no account, no server of its own and no analytics.

You can browse roles, rank them and write your resume by hand without AI. Drafting, fit checks, CV import and web research use your own signed-in [Claude Code](https://claude.com/claude-code) or [Codex](https://github.com/openai/codex) command line app. When you start one of those, the text it needs goes to that provider. Nothing goes to an AI while you type or filter.

## Install

1. [Download Jobseek](https://github.com/0xaeres/jobseek/releases/latest/download/Jobseek-mac-arm64.dmg), open the file and drag Jobseek to Applications.
2. Open it. macOS will block it, because the app is not signed with a paid Apple developer account.
3. Go to **System Settings**, then **Privacy & Security**, and choose **Open Anyway**. You do this once for each version you download.
4. Import a PDF or DOCX of your CV, or start from scratch. Then say what kind of role you want. The first read of the job boards takes a few minutes.

If you would rather build it than trust a download, the source is all here.

## Run from source

You need Node 24.

```sh
npm ci
npx playwright install chromium
npm start
```

Then open [127.0.0.1:3000](http://127.0.0.1:3000). `npm test` runs the tests, and `npm run desktop:package` builds the Mac app. Every push to `main` publishes a new build.

The [guide](docs/guide.md) covers each feature in detail, including Gmail setup and where files are kept.

## License

You can use Jobseek for free in your own job search, and read or run the source. You may not copy its code into another project, change it, share it or sell it. The terms are in the [PolyForm Strict License](LICENSE.md). Code from other projects, such as the [shadcn/ui components](ui/components/LICENSE), keeps its own license.

The people and companies in the screenshots are made up.
