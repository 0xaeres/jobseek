# Jobseek

Run locally with Node 24. Install dependencies and the PDF browser once.

```sh
npm ci
npx playwright install chromium
npm start
```

The start and test commands build the shadcn UI automatically. Run `npm run build` after editing files in `ui/` during development.

Open [Jobseek](http://127.0.0.1:3000). Run `npm test` to test this app independently of other projects in the folder.

## Your first application

1. Select **Import CV** or drop a PDF or DOCX (up to 10 MB) into the setup box. The browser extracts text locally. Review the text and choose a signed-in provider before selecting **Build resume**. Check the preview against your original before saving. PDFs must be unlocked, have selectable text and contain at most 20 pages. Scans need OCR first. Multi-column layouts and embedded links may need correction. Choose **Start from scratch** for manual entry without AI. Your profile is the contact section of the master resume. Use the pencil button to edit it. The master editor keeps text and JSON under **Other imports**.
2. Choose **Ask builder** to revise text in existing sections. Add employers, dates, contact details and new entries manually. Use **New resume** for a blank file or a copy. Expand each section to edit it. All documents use one A4 format. The appearance button switches between light and dark and remembers your choice in this browser.
3. **New application** always starts from the master, even inside a saved application. Paste a public job URL or use the description field if the page is blocked or rendered by JavaScript. Pasted text takes precedence. Link extraction uses the first 16,000 characters.
4. Check each proposed edit and the two drafts. Answer any follow-up and choose **Revise** to request a fresh proposal. Each generation or revision calls the chosen CLI once. New numbers and acronyms can trigger warnings. These checks cannot establish truth. Cross-check the letter and email if you reject a resume edit.
5. Save the application and reopen it from the top menu. Each copy has its own resume, posting, cover letter and outreach. Select **Cover letter** for its PDF. Select **Outreach** to edit a founder email and review it before sending.

## Open a prefilled Gmail message

In a saved application, open **Outreach**. Enter one verified work address and edit the message or use **Draft for founder**. Choose **Open in Gmail** to open a compose tab with the recipient, subject and body filled in. This works without Google Cloud setup. Check the sending account and click **Send** in Gmail. To include the tailored PDF, use **Download resume PDF** and attach it in Gmail.

The compose link contains the email text and address, which may appear in browser history. Jobseek cannot see whether you sent the message. If Gmail drops the draft during sign-in, sign in first and open it again from Jobseek.

## Optional direct sending with an attached PDF

1. In a saved application, open **Outreach**, expand **Optional direct sending** and choose **Gmail API settings**. In a [Google Cloud project](https://console.cloud.google.com/apis/library/gmail.googleapis.com), enable the Gmail API.
2. Configure [Google Auth Platform](https://console.cloud.google.com/auth/overview) with your app name and support email. For a personal account choose External, add yourself as a test user, and include the Gmail send scope in Data Access. Create a [Desktop app OAuth client](https://console.cloud.google.com/auth/clients) and download its JSON. See [Google’s setup guide](https://developers.google.com/workspace/gmail/api/quickstart/nodejs).
3. Choose the file in Jobseek, continue to Google, then sign in with your sending account in a browser on this computer. Keep Jobseek running. Return to the dialog to check the connected address. The app requests identity, email and [gmail.send](https://developers.google.com/workspace/gmail/api/auth/scopes). It has no inbox access.
4. Open a saved application and choose **Outreach**. Enter one verified work address. Add a first name and one concrete product detail for **Draft for founder**, or write the message yourself. The writer receives the job text, selected resume experience, projects, name, role, location and personalization notes. The writer does not receive the recipient field. Opening Gmail passes the address and draft to Google.
5. Check every claim and the recipient’s contact preferences. **Review email** shows the sender, recipient, subject, body and the exact attached PDF of the saved application resume. Only **Send with Gmail** submits the message. Review expires after five minutes or a change to the application. If delivery is uncertain, check Gmail Sent before trying again. The application retains the most recent Gmail acceptance receipt.

Keep the downloaded JSON private. Jobseek stores the client and refresh token in an owner-only plaintext file at `~/.config/jobseek/gmail.json`. **Disconnect Gmail** removes the local token and requests revocation at Google. It retains client settings for reuse. External projects in [Testing mode](https://developers.google.com/identity/protocols/oauth2#expiration) may require sign-in again after seven days. Disconnect and reconnect if authorization expires.

## Local data and AI

Use a signed-in Claude Code or Codex CLI on the server's PATH. The server can use `CLAUDE_BIN`, `CODEX_BIN`, and `JOBSEEK_MODEL` (Claude defaults to Sonnet). Claude text import can retry once on malformed output. No model runs while typing or searching.

Local storage does not mean offline AI. The selected provider processes the submitted text. The builder omits standard contact fields from basics but retains your name, experience, instructions and relevant job materials. Import sends the full pasted text. Use one tab per document to avoid competing autosaves.

Files live under `data/` or `JOBSEEK_DATA`. Back up this directory for complete applications. Download JSON exports only the active resume. Keep the server on loopback.

## Finding roles in India

**Find jobs** reads public [Ashby job boards](https://developers.ashbyhq.com/docs/public-job-posting-api). Edit up to ten board names and comma-separated title terms. A board name is the first path component after jobs.ashbyhq.com. Clear the terms to see all roles. Listings cache for 15 minutes. Optional hourly refresh runs while the tab is open. Sleeping devices and browser throttling can delay it.

The starter list covers Sarvam, ElevenLabs and Deepgram. Explicit India locations and selected cities qualify. Remote APAC, Asia and worldwide matches carry a verification note. Check the posting for residency and employment restrictions. A location match cannot guarantee work authorization.

## Outreach strategy

Apply through the specified channel. When direct contact is welcome, pick one relevant person. Approach a founder who owns hiring on a small team or the manager identified for the role on a larger one. Refer to a concrete product problem, connect it to one project or result you can defend, and ask one easy question. Skip generic compliments and guessed addresses.

A [University of Houston research summary](https://www.bauer.uh.edu/news/2021/being-direct/) reports an 8.9% relative increase in hiring probability associated with direct messaging in an online labor market. This study does not establish an advantage for cold emails to AI founders in India. [Ashby's hiring data](https://www.ashbyhq.com/talent-trends-report/reports/inbound) shows direct applications accounted for 43–52% of hires across its study period. Treat outreach as a supplement. Track interviews from comparable applications with and without a message to evaluate it for your own search.

The builder uses [YC's guidance on showing technologies in context](https://www.ycombinator.com/blog/advice-for-job-seekers-on-resumes-and-standing-out) and [MIT's guidance on tailored cover letters](https://capd.mit.edu/resources/how-to-write-an-effective-cover-letter/). The word limits are editorial choices for this app.

## How to review a resume

Open **Ask builder** and choose **Review resume** with a blank focus, or name a role, project or concern. The builder prioritizes a few bullets per request. The same guidance applies when tailoring to a job. Each review or revision uses one CLI invocation.

The review follows Kiriti Badam's [discussion of project depth](https://www.youtube.com/watch?v=QSWCHXccCC4&t=459s) and [resume walkthrough](https://www.youtube.com/watch?v=QSWCHXccCC4&t=565s) with Aish Reganti. Look for an outcome, evidence of its size or significance, and the candidate's own contribution. Explain an important design choice or comparison. Keep system scale separate from improvements you delivered. Use an observable qualitative result when you lack a measurement.

Open a finding to see the supporting phrases from the original bullet. Missing quotes mean the reviewer could not point to evidence there. Answer the follow-up and choose **Revise** to request an updated proposal. Follow-up answers travel with the current review. Only accepted changes persist.

Each bullet can be accepted separately. The app leaves edits with detected changes in figures, units, attribution or technical terms unchecked for verification. It may flag true information you just supplied. These checks compare text, cannot validate causality, and may miss unsupported claims. Check the letter and outreach separately. An accepted emphasis appears in the preview and PDF while the exact bullet remains unchanged.
