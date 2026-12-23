# Jobseek design

A calm, dark desktop tool for focused half-hour sessions. Every screen answers one question first: what should I do next? Detail is there when asked for.

## Guidance

`ui/next.js` decides the next step from stored data, and is the only place that does. Today shows the first step large and up to four more below it. The same step appears on an application's row and in the card at the top of its Overview. A screen has one filled button, and it is that step. When nothing is needed, the screen says so.

## Structure

One React root (`ui/app.jsx`) owns the window: a 224px rail with Today, Jobs, Applications, Resume and Skill insights, and Settings at the bottom. The rail becomes icons below 900px and a bottom bar below 640px. Views use hash routes. The app always opens Today. Without a named master resume it opens the first-run screen. Cmd or Ctrl+K opens the command menu.

- Jobs: a ranked list beside the reader, each scrolling alone. Below 900px they take turns. New roles wait behind a button, so rows never move under the pointer. General roles wait behind another, so the list holds what the profile asks for.
- Applications: grouped by status, due follow-ups first. One application has a page with a route for each tab: Overview, Resume, Cover letter and Outreach. Each tab shows where its document stands. Outreach opens at its first unfinished step and closed steps say what they hold.
- New application and Ask the builder: one review, a step at a time: your fit and the assistant's question, resume edits, letter, email, save. The bar with Next and Save stays in view and nothing is written before Save is used. A review is kept until it is saved, discarded or the app closes.
- Search profile: the menu beside the title of Today, Jobs and Skill insights names the one on screen. Making one takes one short dialog. Its other settings are in Settings, where a choice explains itself in the text beside it, never in a tooltip.
- Skill insights: grouped by what to do about each gap.
- Resume: the editor beside the printed pages, each scrolling alone. Below 900px they take turns with a switch. A new master starts with CV import instead (`ui/imports.jsx`).

## Who saves what

Each file on disk has one store in `ui/document.js`: the master resume, one per application and one per profile resume. The editor, the application pages and the builder all change a file through its store, which saves one thing at a time, so none can overwrite another. Text is saved 300ms after the last key. A failed save keeps the text, says so on every page that shows the file, tries again every five seconds and warns before the window closes. An import or a review that replaces a file closes it to typing until the result is read.

A late reply never replaces text typed after the request. It is offered beside it.

## Resume editor

Sections follow the printed order. An entry is one row with its title, organisation and dates, and opens in place to its fields. Rows and bullets move by dragging the handle, with Alt and the arrow keys, or from the handle's menu, and each move is announced. Enter adds a bullet and Backspace removes an empty one. Undo covers the whole document, and typing in one field without a pause is one step. A bullet shows at most one quiet hint from fixed rules in `ui/resume.js`. A hint never writes text and there is no score.

The preview (`ui/pages.jsx`) lays out the same HTML as the PDF in columns the size of a printed page, so its breaks and page count match the download. A test compares the two. Only the text inside it is replaced, so it never flickers or loses its place. Clicking a line focuses its field.

## Colour

Near-black neutrals with a trace of green, and one emerald accent, in OKLCH. `ui/theme.css` is the only place colours are defined. There is no light theme. Emerald marks the primary action, the current selection, focus, links and what is met or ready. Amber marks what to check or what is due, red marks problems. The resume stays on white paper. Text contrast is at least 4.5:1, checked in `test/e2e`.

## Type and shape

System sans at 12, 13, 14, 16, 20 and 26px, in rem. Body is 14px. The reader is 15px with a 68ch measure and 1.6 line height. Weights are 400, 500 and 600. Scores, dates and counts use tabular numerals. Sentence case everywhere.

Controls are 36px high with an 8px radius. Cards use 12px, a hairline and no shadow, with 20 to 24px inside and 24px between them. Only floating surfaces have a shadow. A card holds one task or one list, never another card. A badge holds a state or a score, never decoration. Avoid coloured side borders, labels above headings and gradients. Icons are Lucide at 16 to 18px.

Motion lasts 160ms, eases out and only shows a change of state. It stops under reduced motion.

## Components

shadcn-style Base UI components live in `ui/components`, including Card and Badge. Shared states (loading, problem, offline, provider progress) live in `ui/parts.jsx`. An error names the problem and offers the recovery. A provider call names its assistant, shows elapsed time and keeps running when the view changes.

Changed words in a resume edit are struck through or underlined, so colour is never the only sign. An unsupported sentence is marked where it stands, with its reason and actions beside it, or below the text when there is no room (`ui/writing.jsx`). Each claim is confirmed on its own.

## App icon

The J mark in emerald on a near-black tile. macOS lays a glass effect over flat icons, which washes out a pale tile or a dark mark. `public/icon.svg` is the browser icon, `desktop/icon.icns` the installed app and `desktop/icon.png` the Dock icon of a development run.
