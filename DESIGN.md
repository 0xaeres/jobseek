# Jobseek design

A precise, calm desktop tool for focused half-hour sessions. The memorable part is the reader: a posting set like a well-made document, with the reasons for its rank beside it.

## Structure

One React root (`ui/app.jsx`) owns the window: a 208px rail with Jobs, Applications, Resume and Skill insights, and Settings at the bottom. The rail becomes icons below 900px and a bottom bar below 640px. Views use hash routes. The app opens Jobs the first time and the last view after that. Without a profile it opens the first-run screen. Cmd or Ctrl+K opens the command menu.

- Jobs: a ranked list beside the reader, each scrolling alone. Below 900px they take turns. New roles wait behind a button, so rows never move under the pointer.
- Applications: grouped by status, due follow-ups first. One application has a page with a route for each tab: Overview, Resume, Cover letter and Outreach.
- New application and Ask the builder: one review page, in the order summary, requirements and evidence, the assistant's question, resume edits, letter, email. The save bar stays in view and nothing is written before it is used. A review is kept until it is saved, discarded or the app closes.
- Skill insights: grouped by what to do about each gap.
- Resume: the editor beside the printed pages, each scrolling alone. Below 900px they take turns with a switch. A new profile starts with CV import instead (`ui/imports.jsx`).

## Who saves what

Each file on disk has one store in `ui/document.js`: the master resume, and one per application. The editor, the application pages and the builder all change a file through its store, which saves one thing at a time, so none can overwrite another. Text is saved 300ms after the last key. A failed save keeps the text, says so on every page that shows the file, tries again every five seconds and warns before the window closes. An import or a review that replaces a file closes it to typing until the result is read.

A late reply never replaces text typed after the request. It is offered beside it.

## Resume editor

Sections follow the printed order. An entry is one row with its title, organisation and dates, and opens in place to its fields. Rows and bullets move by dragging the handle, with Alt and the arrow keys, or from the handle's menu, and each move is announced. Enter adds a bullet and Backspace removes an empty one. Undo covers the whole document, and typing in one field without a pause is one step. A bullet shows at most one quiet hint from fixed rules in `ui/resume.js`. A hint never writes text and there is no score.

The preview (`ui/pages.jsx`) lays out the same HTML as the PDF in columns the size of a printed page, so its breaks and page count match the download. A test compares the two. Only the text inside it is replaced, so it never flickers or loses its place. Clicking a line focuses its field.

## Colour

Ink and cobalt, in OKLCH. `ui/theme.css` is the only place colours are defined, for light and dark. Cobalt marks primary actions, the current selection, focus and links, and nothing else. Green marks met evidence, amber marks what to check, red marks problems. The resume stays on white paper in both modes. Text contrast is at least 4.5:1, checked in `test/e2e`.

## Type and shape

System sans at 12, 13, 14, 16, 19 and 23px, in rem. Body is 14px. The reader is 15px with a 68ch measure and 1.6 line height. Weights are 400, 500 and 600. Scores, dates and counts use tabular numerals. Sentence case everywhere.

Controls have a 6px radius. Only floating surfaces use 10px and a shadow. Hairlines and spacing separate regions. Avoid cards inside cards, coloured side borders, labels above headings, gradients and groups of badges. Icons are Lucide at 16px.

Motion lasts 160ms, eases out and only shows a change of state. It stops under reduced motion.

## Components

shadcn-style Base UI components live in `ui/components`. Shared states (loading, problem, offline, provider progress) live in `ui/parts.jsx`. An error names the problem and offers the recovery. A provider call names its assistant, shows elapsed time and keeps running when the view changes.

Changed words in a resume edit are struck through or underlined, so colour is never the only sign. An unsupported sentence is marked where it stands, with its reason and actions beside it, or below the text when there is no room (`ui/writing.jsx`). Each claim is confirmed on its own.
