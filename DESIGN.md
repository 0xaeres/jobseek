---
name: Jobseek
description: One lit colour field behind clear glass, and one white button that is the next step.
colors:
  accent: "#ffffff"
  hover: "#dfe2f5"
  on-accent: "#15172b"
  good: "#7fe8dc"
  caution: "#ffd08a"
  caution-wash: "rgb(60 34 8 / 46%)"
  bad: "#ffbab2"
  night: "#0d1020"
  peak: "#4431ab"
  glow: "#0f666e"
  ink: "#f4f5fb"
  muted: "#d3d7ef"
  faint: "#a9b0d8"
  surface: "rgb(196 204 255 / 8%)"
  edge: "rgb(255 255 255 / 15%)"
  raised: "rgb(255 255 255 / 7%)"
  tint: "rgb(255 255 255 / 6%)"
  wash: "rgb(255 255 255 / 14%)"
  well: "rgb(8 10 28 / 34%)"
  float: "rgb(31 32 66 / 90%)"
  line: "rgb(255 255 255 / 12%)"
  control: "rgb(255 255 255 / 22%)"
  scrim: "rgb(6 7 20 / 62%)"
  sheet: "#ffffff"
typography:
  display:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
    fontSize: "2.875rem"
    fontWeight: 600
    lineHeight: 1.08
    letterSpacing: "-0.03em"
  headline:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
    fontSize: "1.875rem"
    fontWeight: 600
    lineHeight: 1.25
    letterSpacing: "-0.025em"
  page-title:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
    fontSize: "1.375rem"
    fontWeight: 600
    letterSpacing: "-0.025em"
  title:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
    fontSize: "1.0625rem"
    fontWeight: 600
    lineHeight: 1.375
  body:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 500
  caption:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
    fontSize: "0.75rem"
    fontWeight: 500
rounded:
  sm: "7px"
  md: "9px"
  lg: "11px"
  control-lg: "14px"
  menu: "15px"
  xl: "20px"
  full: "9999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "24px"
  2xl: "32px"
components:
  button-primary:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.on-accent}"
    typography: "{typography.label}"
    rounded: "{rounded.lg}"
    padding: "0 14px"
    height: "36px"
  button-primary-hover:
    backgroundColor: "{colors.hover}"
  button-primary-large:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.on-accent}"
    typography: "{typography.body}"
    rounded: "{rounded.control-lg}"
    padding: "0 22px"
    height: "48px"
  button-outline:
    backgroundColor: "{colors.tint}"
    textColor: "{colors.ink}"
    typography: "{typography.label}"
    rounded: "{rounded.lg}"
    padding: "0 14px"
    height: "36px"
  button-outline-hover:
    backgroundColor: "{colors.wash}"
  panel:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.xl}"
    padding: "20px 24px"
  panel-nested:
    backgroundColor: "{colors.well}"
    rounded: "{rounded.xl}"
  menu:
    backgroundColor: "{colors.float}"
    textColor: "{colors.ink}"
    rounded: "{rounded.menu}"
    padding: "4px"
  input:
    backgroundColor: "{colors.well}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.lg}"
    padding: "4px 12px"
    height: "36px"
  badge:
    backgroundColor: "{colors.wash}"
    textColor: "{colors.accent}"
    typography: "{typography.caption}"
    rounded: "{rounded.full}"
    padding: "0 10px"
    height: "24px"
  badge-caution:
    backgroundColor: "{colors.caution-wash}"
    textColor: "{colors.caution}"
  nav-item:
    textColor: "{colors.muted}"
    typography: "{typography.body}"
    rounded: "{rounded.lg}"
    padding: "0 12px"
    height: "40px"
  nav-item-current:
    backgroundColor: "{colors.wash}"
    textColor: "{colors.ink}"
---

# Design System: Jobseek

## Overview

**Creative North Star: "Lit glass"**

Jobseek is a calm desktop tool for half-hour evening sessions. Every screen answers one question first: what should I do next? One still field of colour sits behind everything. Violet light comes from the upper right and teal from the lower left, over a dark blue night. Clear panels rest on it.

The next step is a white button. Nothing else is as bright, so the eye finds it first. Detail is there when asked for, and every action answers with a short message, with Undo where it can be undone.

`ui/theme.css` is the only place the interface colours are defined. There is no light theme. Resumes and letters stay on white paper.

**Key Characteristics:**
- One still colour field behind every view.
- Clear panels with a hairline edge and 20px corners.
- One white button for the next step.
- Large scores and counts that can be compared by eye.
- Plain English in sentence case.

## Colors

Deep blue, violet and teal light, with white kept for action.

### Primary
- **White** (`accent`): the fill of the next step, and small solid marks on the current choice, such as the selected company initial or the current step number. `on-accent` is the dark text on it. `hover` is its hover fill.
- **White wash** (`wash`): the quieter form of white. It marks the current view, tab, filter or row.

### Secondary
- **Teal** (`good`): met or ready. It is also the focus ring, the text cursor, ticked boxes, link underlines and the line where a dragged row will land.

### Tertiary
- **Amber** (`caution`, on `caution-wash` when it needs a block): something to check or something due.
- **Red** (`bad`): a problem, a failed action, a deal-breaker, removed words or a delete button.

### Neutral
- **Night, violet light and teal light** (`night`, `peak`, `glow`): the field. Never use them as fills for controls or panels.
- **Ink** (`ink`): main text.
- **Muted** (`muted`): second lines, help and quiet icons. It turns lighter by itself on a selected row.
- **Faint** (`faint`): placeholder text only. It is too dim for text on the open field.
- **Glass** (`surface` with `edge`): panels. `raised` and `tint` are small lifts inside them. `well` is a darker inset. `float` is for surfaces above the page.
- **Lines** (`line`, `control`): dividers, and the stronger edge of a field or button.
- **Paper** (`sheet`): the printed resume and letter.

### Named Rules
**The One Meaning Rule.** White means the next step or the selection. Teal means met or ready. Amber means caution. Red means a problem. Never swap them, and never use one for decoration.

**The Brightest Point Rule.** Text must reach 4.5:1 on `peak`, the brightest point of the field. `peak` is also the body background colour under the gradients, because the contrast tests read background colours and cannot see gradients. Never change that to `night`. The tests would pass while real text became hard to read.

**The Lit Row Rule.** Use ink, muted or amber text on a selected row, where `lit` makes muted and amber lighter. Teal and red text fall below 4.5:1 there at the brightest point.

## Typography

**Display Font:** the system sans (San Francisco on a Mac, Segoe UI on Windows)
**Body Font:** the same

**Character:** One familiar family. Size and weight do the work, so the text feels at home on the desktop.

### Hierarchy
- **Display** (600, 46px, 1.08): the next step on Today, and nowhere else. It drops to 36px in a narrow panel.
- **Headline** (600, 30px, 1.25): the name of the role or application being read, and the first-run title.
- **Page title** (600, 22px): the title of every main view, and dialog titles.
- **Title** (600, 17px): panel and group headings.
- **Body** (400, 15px, 1.5): everything read or typed. Postings and letters use 1.6. Postings stay within 68 to 76 characters a line.
- **Label** (500, 13px): buttons, tabs, filters and second lines.
- **Caption** (500, 12px): badges, dates in lists and hints.

Scores are 22px and application counts on Today are 36px. Scores, dates and counts use tabular numerals. Sizes are in rem. Weights are 400, 500 and 600.

### Named Rules
**The Plain Words Rule.** Use sentence case and short sentences. Name the action on the button. An error names the problem and offers a way to recover. Do not put small labels above headings.

**The Bare Score Rule.** In lists a strong match shows only its score, because strong is the normal case. Possible and Stretch are named beside theirs. Screen readers hear the word every time. The reader's own badge may say Strong match in full.

## Layout

The app is for desktop windows only. Design for 1360 by 880, the size it opens at. Do not design phone layouts. The window can shrink to 420 by 560, so narrow layouts exist as a fallback and tests keep them from overflowing.

A floating sidebar, 216px wide, holds Today, Jobs, Applications, Resume and Skill insights, with Settings at the bottom. It sits 16px from the window edge. It becomes icons below 900px and a bottom bar below 640px. On a Mac the field fills the whole window, so the sidebar leaves room for the window buttons and empty space at the top moves the window.

Every view sits in one centred container, the `page` class, so titles, panels and cards share the same left and right edges in every view. It is at most 1440px wide. Forms and reviews use 960px. On a wider window the space goes to both sides. The gutter grows with the window from 16 to 24px and is used at the edges of the page and between panels.

Inside it, `cols` is a 12-column grid. A child fills the row until it gets a `col-span`, so narrow windows stack. From 1024px there are at most two columns: halves (6 and 6) for equal things such as Settings cards and the resume editor, 7 and 5 for a task beside its preview, and 8 and 4 for content beside a checklist. In Jobs the list takes 6, 5 and then 4 columns as the window grows. Panels that share a row share its height, and fields that share a row share a line. Panel content has 20 to 24px of space around it. Text keeps its own line length.

- **Today:** the next step in a tall panel with its text and button at the lower left. Up to four more steps and the application counts sit below it. Best matches fill the right side. A tall window gets more rows.
- **Jobs:** a ranked list beside the reader, each scrolling alone. New roles wait behind a button, so rows never move under the pointer. General titles and senior roles wait behind their own buttons.
- **Applications:** grouped by status, due follow-ups first. One application has a tab for Overview, Resume, Cover letter and Outreach, and each tab shows where its document stands.
- **Reviews:** one step at a time. The bar with Next and Save stays in view, and nothing is written before Save.
- **Resume:** the editor beside the printed pages, each scrolling alone. Below 900px they take turns.
- **Printed page:** A4 with margins of 10mm top and bottom and 12mm at the sides. Contact details and links share a line, as do a project's description and technologies. Where an application offers its resume PDF, one amber line says when it runs past one page. It never blocks the download.

### Named Rules
**The Shared Edge Rule.** Every view starts its title at the same left edge, 24px inside the view, in the same 22px size and a header at least 68px high. Use the shared page frame for a new view. Today hides its title because the next step takes its place. An opened application puts a back link above a 30px name at the same edge.

**The One Next Step Rule.** `ui/next.js` is the only place that decides the next step of the search. Today and an application's Overview show the same answer. Give a screen one white button. When nothing is needed, say so and show no button.

## Elevation & Depth

Depth comes from light through clear panels. A panel has a thin white fill, a hairline edge, a faint light along its top and a soft shadow below. Fields and nested groups are darker than their panel, as if set into it.

### Shadow Vocabulary
- **Panel** (`box-shadow: inset 0 1px 0 rgb(255 255 255 / 9%), 0 18px 40px rgb(5 6 20 / 35%)`): every panel on the field.
- **Float** (`box-shadow: 0 24px 60px rgb(5 6 20 / 55%), 0 2px 6px rgb(5 6 20 / 35%)`): menus, dialogs, messages, sticky bars, letter and resume paper in an application, and the button that offers new roles.

### Named Rules
**The Clear Panel Rule.** Panels are clear and have no live blur. Only floating menus and popovers, dialogs, messages and sticky action bars blur what is behind them. Blur costs work on every frame, so this keeps the app cheap to run. The field is smooth, so blur on a panel would add cost and show nothing.

**The Still Field Rule.** The colour field never moves. Do not animate it, make it follow the pointer or give a view its own field. Clear panels depend on it being still.

**The One Pane Rule.** Never stack glass on glass. A panel inside a panel becomes a well: darker, with no visible edge and no shadow. The stylesheet does this for you.

## Shapes

Corners follow size. Panels and dialogs use 20px, menus 15px, large buttons and rows 14px, fields and normal buttons 11px, small buttons 9px. Badges are pills. Radio buttons and step numbers are circles. Edges are 1px. Avoid coloured side borders.

Icons are Lucide outlines, usually 16px, with 18px in the sidebar and 12 to 14px in small marks. A company is shown by its initial in a small rounded square, so a list can be scanned by employer.

The app icon shows the white J mark on the colour field, with violet light from the top right and teal from the bottom left. The light is a little brighter than in the app, so the tile stands out in the Dock. The mark in the sidebar is the same white J.

## Components

Base UI components live in `ui/components`. Shared states live in `ui/parts.jsx`. Use these before making a new one.

### Buttons
- **Shape:** 36px high. The large form is 48px and is for the main action of a view. The small form is 32px.
- **Primary:** white with dark text at 600.
- **Outline:** a faint fill with a visible edge, for every other real choice.
- **Ghost:** no fill until hover, for quiet actions.
- **Destructive:** red text on a faint red fill, for something that cannot be undone. It asks first in a dialog.
- **States:** colour changes over 160ms and the button shrinks to 97% while pressed. Focus is a 2px teal outline with a 2px gap. Disabled is half strength.

### Chips and badges
- **Badge:** holds a state, a score or a count, never decoration. The default is white on a wash, and amber means something to check.
- **Filters and tabs:** sit together in a dark well. The current one has a white wash.
- **Choices:** an edged control with its radio button shown. The chosen one gets a white edge and wash.

### Panels
- **One job:** a panel holds one task or one list.
- **Rows:** divided by hairlines, with a faint fill on hover.
- **Empty panel:** says what belongs there and offers the way to get it.

### Inputs
- **Style:** a dark well with a visible edge. Text is 15px, or 13px in a select.
- **Error:** a red edge, with the reason in words.
- **Help:** a setting explains itself in the text beside it, never only in a tooltip.

### Navigation
- **Sidebar:** one white wash slides between views in 200ms. The current name is also bolder.
- **Assistant work:** shows above the bottom edge of the sidebar while it runs on another screen, and stays until its result is seen.

### Floating surfaces
- **Menus and dialogs:** a nearly solid fill with a 20px blur. They fade and grow from 97% in 140ms.
- **Messages:** one line about the last action, with Undo when there is a way back, and a close button.
- **Sticky bars:** round only at the top and stay at the bottom of the view.

### Loading and errors
- **Loading:** shows grey shapes in the place of the content.
- **Assistant calls:** name the assistant, show the time taken and keep running when the view changes.
- **Offline:** says what still works.
- **Failed save:** keeps the text, says so and tries again every five seconds.

### Resume editor
- **Order:** sections follow the printed page. An entry is one row that opens in place.
- **Moving:** drag the handle, press Alt and an arrow key, or use the handle's menu. Each move is announced.
- **Typing:** Enter adds a bullet and Backspace removes an empty one. Undo covers the whole document. Text saves 300ms after the last key.
- **Hints:** at most one quiet hint for a bullet. It never writes text and there is no score.
- **Preview:** uses the same HTML as the PDF, so page breaks match. Clicking a line focuses its field.

### Marked writing
- **Edits:** removed words are struck through and new words are underlined and bolder, so colour is never the only sign.
- **Claims:** a sentence the resume does not support is underlined in amber where it stands. Its reason and actions sit beside it, or below when there is no room. Each claim is confirmed on its own.

### Keyboard and focus
- **Command menu:** Cmd or Ctrl and K opens it anywhere.
- **Jobs:** j and k or the arrow keys move, Enter opens, s saves, x dismisses, t starts an application, / filters and ? lists the shortcuts.
- **Focus:** always visible. When a control goes away, focus moves to the place that replaced it.

### Motion
- **State:** changes last 90 to 200ms and ease out. Views fade in and rise 6px.
- **Today:** its panels settle once in 420ms, 50ms apart.
- **Reduced motion:** stops all of it. Reduced transparency makes panels and floating surfaces solid.

## Do's and Don'ts

### Do:
- **Do** put the next step on the white button and use outline or ghost for the rest.
- **Do** take every interface colour from `ui/theme.css`.
- **Do** check text at the brightest point of the field, at 4.5:1 or more.
- **Do** use the shared page frame so the title and left edge match.
- **Do** answer every action with a short message, and offer Undo where it can work.
- **Do** pair colour with a word, an icon or a line.
- **Do** test at 1360 by 880 first.

### Don't:
- **Don't** add live blur to a panel, a row or the sidebar.
- **Don't** move the colour field or animate behind text.
- **Don't** put glass on glass.
- **Don't** use teal, amber or red as decoration.
- **Don't** write Strong beside a score in a list.
- **Don't** use the 46px size outside the next step on Today.
- **Don't** let a list move under the pointer. New rows wait behind a button.
- **Don't** let a late reply replace text typed after the request. Offer it beside the text.
