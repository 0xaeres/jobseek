# Jobseek guide

How each part of Jobseek works, what it sends and what it cannot check. The [README](../README.md) has the short version and the download.

## Your first application

1. Select **Import CV** or drop a PDF or DOCX (up to 10 MB) on the first screen. The browser extracts text locally. Review the text and choose a signed-in provider before selecting **Build resume**. Check the preview against your original before choosing **Save master resume**. PDFs must be unlocked, have selectable text and contain at most 20 pages. Scans need OCR first. Multi-column layouts and embedded links may need correction. Choose **Start from scratch** for manual entry without AI. Your contact details are a section of the master resume. Open **Personal details** in **Resume** to edit it. The menu beside **Download PDF** holds **Import CV**, **Import from text**, **Upload JSON**, **Download JSON** and **New copy**.
2. Choose **Ask the builder** to revise text in existing sections. Add employers, dates, contact details and new entries manually. Use **New copy** for a blank file or a copy. Select a row to edit its fields. Enter adds a bullet, and Alt with the arrow keys moves a bullet or an entry. Cmd or Ctrl+Z undoes any change. The pages beside the editor break exactly where the PDF does. All documents use one A4 format. An application resume should fit one page. The master may be longer.
3. Choose **Tailor application** on a role in **Jobs**, or **New application** and paste a public job URL or the description. Pasted text takes precedence when a page is blocked or rendered by JavaScript. Link extraction uses the first 16,000 characters. A new application starts from the resume of the search profile on screen, which is the master unless you made one for it. The page names the resume before it is sent.
4. Review the draft a step at a time: each requirement with its resume evidence or a gap and one question, then the resume edits, the letter and the email. Choose **Keep** or **Leave out** for each edit. Edits with new figures or terms start left out. Leaving one out checks the letter and email again and marks sentences that relied on it. Answer the question and choose **Revise** for a fresh proposal. Each draft or revision calls the chosen CLI once. A draft with a letter or email calls it a second time, with its simple model, to mark sentences about your work that the resume, your answers and your About me note do not show. Those sentences read "Your resume does not show that this happened." If that second read does not finish, the page tells you to check them yourself. The letter is 170 to 240 words and the email 80 to 120. These checks compare text and cannot establish truth.
5. Choose **Save application**. Nothing is saved before that. An unsaved draft stays until you save it, discard it or close the app. The application page has an overview with a checklist, the resume copy, the cover letter and outreach. When the resume copy needs more than one page, the checklist, the **Resume** tab and the send step say how many lines run past the first page. You can still download it. In the letter and email, rewrite a marked sentence or choose **I can support this**. Editing that sentence marks it again.

## Open a prefilled Gmail message

In a saved application, open **Outreach**. **Research company and contacts** searches the web once and shows each fact and person with its source. It fills in an address only when a page publishes it. You can also enter one verified work address yourself. Edit the message or use **Draft email**. Choose **Open in Gmail** to open a compose tab with the recipient, subject and body filled in. This works without Google Cloud setup. Check the sending account and click **Send** in Gmail. To include the tailored PDF, use **Download resume PDF** and attach it in Gmail.

The compose link contains the email text and address, which may appear in browser history. Jobseek cannot see whether you sent the message. If Gmail drops the draft during sign-in, sign in first and open it again from Jobseek.

## Optional direct sending with an attached PDF

1. In a saved application, open **Outreach**, expand **Optional direct sending** and choose **Gmail settings**. In a [Google Cloud project](https://console.cloud.google.com/apis/library/gmail.googleapis.com), enable the Gmail API.
2. Configure [Google Auth Platform](https://console.cloud.google.com/auth/overview) with your app name and support email. For a personal account choose External, add yourself as a test user, and include the Gmail send scope in Data Access. Create a [Desktop app OAuth client](https://console.cloud.google.com/auth/clients) and download its JSON. See [Google’s setup guide](https://developers.google.com/workspace/gmail/api/quickstart/nodejs).
3. Choose the file in Jobseek, continue to Google, then sign in with your sending account in a browser on this computer. Keep Jobseek running. Return to the dialog to check the connected address. The app requests identity, email and [gmail.send](https://developers.google.com/workspace/gmail/api/auth/scopes). It has no inbox access.
4. Open a saved application and choose **Outreach**. Enter one verified work address. Add a first name and one concrete product detail for **Draft email**, or write the message yourself. The writer receives the job text, selected resume experience, projects, name, role, city, region, country and personalization notes. The writer does not receive the recipient field. The draft then goes to the same assistant once more, with this resume without contact details, your follow-up answers and your About me note, for the second read. The writer receives the note too. Opening Gmail passes the address and draft to Google.
5. Check every claim and the recipient’s contact preferences. **Review and send with PDF** shows the sender, recipient, subject, body and the exact attached PDF of the saved application resume. Only **Send with Gmail** submits the message. Review expires after five minutes or a change to the application. If delivery is uncertain, check Gmail Sent before trying again. The application retains the most recent Gmail acceptance receipt.

Keep the downloaded JSON private. Jobseek stores the client and refresh token in an owner-only plaintext file at `~/.config/jobseek/gmail.json`. **Disconnect Gmail** removes the local token and requests revocation at Google. It retains client settings for reuse. External projects in [Testing mode](https://developers.google.com/identity/protocols/oauth2#expiration) may require sign-in again after seven days. Disconnect and reconnect if authorization expires.

## About me

**Settings** has an **About me** note of up to 2,000 characters, shared by all your search profiles. Write what you work on even when nobody asks, which project you enjoyed most and why, what you want to learn or do more of, and who you like building for. It is kept on this computer and sent to Claude Code or Codex only when the assistant drafts, revises or checks a letter or email, including the resume edits of an application. A review of your master or profile resume does not send it, and neither does job search, research, startup discovery, a fit check, skill insights or import. A fact you state only there is not marked in a letter or email. Each sentence of the note counts on its own, and a sentence about what you want or hope for supports only sentences about your interests, never work you say you did. The note is not evidence for a resume edit. The check reads the note as it is now, so editing or clearing it can mark sentences in saved applications again. Clearing the field and saving removes the note.

## Local data and AI

Use a signed-in Claude Code or Codex CLI on the server's PATH. The server can use `CLAUDE_BIN`, `CODEX_BIN`, and `JOBSEEK_MODEL`, which replaces both Claude models. Letters, emails, the second read and resume edits use Claude Sonnet or GPT-6.2-Sol. Fit checks, imports, research, startup search and next steps use Claude Haiku or GPT-6-Luna. `MODELS` in `lib/claude.js` sets them. Claude text import can retry once on malformed output. No model runs while typing or searching.

Local storage does not mean offline AI. The selected provider processes the submitted text. The builder omits standard contact fields from basics but retains your name, experience, instructions and relevant job materials. Import sends the full pasted text. The resume editor, the builder and the application pages never overwrite each other inside one tab. Use one tab or window per application to avoid competing autosaves.

Files live under `data/` or `JOBSEEK_DATA`. Back up this directory for complete applications. Download JSON exports only the active resume. Keep the server on loopback.

## Finding roles in India

A **search profile** looks for one kind of job, so each list stays short. Switch profiles from the menu beside the title of **Today**, **Jobs** or **Skill insights**, and choose **New profile** there to make one. You can keep eight. Each has its own:

- kinds of role, from the ready-made ones or your own words. The form counts the matching roles already read.
- company type: startup, scale-up, large company or MNC, or no preference. Each option says what it means. The type of a company comes from YC or from a list kept by hand for the starter boards. A company of unknown size is not ranked lower.
- expected pay, a yearly range in one of eight currencies. A role that publishes less is labelled and ranks lower. A role that publishes nothing is not. Published pay is read only from YC. Other currencies are converted with fixed, dated rates, so treat the result as approximate. Expected pay stays on your computer.
- resume, if you want one. **Make a resume for this profile** in **Settings** copies the master, and tells you later when the master has changed.

**Jobs** lists the roles whose title or duties name what the profile wants. General engineering roles wait behind one button. A profile with several kinds of role can be split into one profile each in **Settings**.

**Jobs** ranks roles from public Greenhouse, Lever and Ashby boards and from YC company pages. Change boards, locations and title terms in **Settings**. Boards are read again after 15 minutes and YC pages after a day. The full text of each YC posting is read in the background once, and pauses when YC asks for it. The first run takes a minute or several. Opening or tailoring a role reads its posting first; if it cannot be read, paste the text. Roles that ask for at least two years more than your resume shows wait behind a **Show senior roles** button. Search still finds them, and saved or applied roles are always listed. Turn on **Automatic refresh** in Settings to look for new roles every hour while Jobseek is open. **Find startups** asks the chosen assistant to search the web once and lists companies to check separately from confirmed roles. Press `?` in Jobs for the keyboard shortcuts.

Explicit India locations and selected cities qualify. Remote APAC, Asia and worldwide matches carry a verification note. Check the posting for residency and employment restrictions. A location match cannot guarantee work authorization.

## Outreach strategy

Apply through the specified channel. When direct contact is welcome, pick one relevant person. Approach a founder who owns hiring on a small team or the manager identified for the role on a larger one. Refer to a concrete product problem, connect it to one project or result you can defend, and ask one easy question. Skip generic compliments and guessed addresses.

A [University of Houston research summary](https://www.bauer.uh.edu/news/2021/being-direct/) reports an 8.9% relative increase in hiring probability associated with direct messaging in an online labor market. This study does not establish an advantage for cold emails to AI founders in India. [Ashby's hiring data](https://www.ashbyhq.com/talent-trends-report/reports/inbound) shows direct applications accounted for 43–52% of hires across its study period. Treat outreach as a supplement. Track interviews from comparable applications with and without a message to evaluate it for your own search.

The builder uses [YC's guidance on showing technologies in context](https://www.ycombinator.com/blog/advice-for-job-seekers-on-resumes-and-standing-out) and [MIT's guidance on tailored cover letters](https://capd.mit.edu/resources/how-to-write-an-effective-cover-letter/). Its rules against stock AI phrasing in resume edits, letters and emails are condensed from [No AI Slop](https://github.com/petergyang/no-ai-slop). The word limits are editorial choices for this app.

## How to review a resume

Open **Ask the builder** and choose **Review** with a blank focus, or name a role, project or concern. The builder prioritizes a few bullets per request. The same guidance applies when tailoring to a job. Each review or revision uses one CLI invocation.

The review follows Kiriti Badam's [discussion of project depth](https://www.youtube.com/watch?v=QSWCHXccCC4&t=459s) and [resume walkthrough](https://www.youtube.com/watch?v=QSWCHXccCC4&t=565s) with Aish Reganti. Look for an outcome, evidence of its size or significance, and the candidate's own contribution. Explain an important design choice or comparison. Keep system scale separate from improvements you delivered. Use an observable qualitative result when you lack a measurement.

Open a finding to see the supporting phrases from the original bullet. Missing quotes mean the reviewer could not point to evidence there. Answer the follow-up and choose **Revise** to request an updated proposal. Follow-up answers travel with the current review. Only accepted changes persist.

Each edit can be kept separately. Edits with detected changes in figures, units, attribution or technical terms start left out for verification. It may flag true information you just supplied. These checks compare text, cannot validate causality, and may miss unsupported claims. Check the letter and outreach separately. An accepted emphasis appears in the preview and PDF while the exact bullet remains unchanged.
