# PIP brand guidelines

PIP is a desk companion for people whose attention wanders. The brand has one job: make the next small step feel
calm, obvious and doable. Everything below serves that job. Decision record: ADR-047 in `docs/decisions.md`.

**Style: Functionalist.** Warm, tidy and made to last, like a well-built desk appliance: soft rounded controls, a
round dial for time, small dots that say what a thing is, and nothing on the screen that does not do a job.
**Light palette: Terracotta.** **Dark palette: Station night**, the space station PIP lives in on its own screen.

---

## 1. Principles

1. **One thing at a time.** Each screen has one clear hero (on Today it is the step in focus and its dial). Everything
   else is quieter: smaller, greyer, further down.
2. **Form follows function.** No decoration for its own sake. A colour, a line or a shape is there because it
   carries meaning or helps the eye find something.
3. **Colour is a signal, not wallpaper.** The accent appears only where something is live or needs you: the running
   timer, the main action, today's date, the next alarm. Most of the screen is ink on warm paper.
4. **Built like an object.** Surfaces sit on a calm grid, corners are soft and the same everywhere, controls look
   pressable. The app should feel like a companion device on your desk, not a website.
5. **Kind, never loud.** Copy is short and warm ("Nothing here. That's okay."), errors say what to do next, no
   exclamation marks on system messages, no guilt.
6. **PIP is the playful part.** The robot mascot carries the humour and personality; the layout stays serious so
   the mascot can be the one that's funny.

## 2. Colour

Colours are named by **job**, not by hue, so the same component works in both palettes. In code they are Tailwind
tokens defined in `host/desktop_ui/src/index.css` (`bg-paper`, `text-muted`, `bg-accent`, ...). Never write a hex
value in a component; if a job is missing, add a token here and in `index.css`.

| Token | Job | Terracotta (light) | Station night (dark) |
|---|---|---|---|
| `paper` | Page background | `#f6efe8` | `#14181f` |
| `paper-2` | Sidebar, sunken areas, hover | `#eee4d9` | `#10141a` |
| `surface` | Cards, inputs, menus | `#fffaf5` | `#1b212b` |
| `ink` | Main text, primary buttons, selected nav | `#2e221b` | `#e8e2d0` |
| `ink-2` | Secondary text, ghost buttons | `#4a3a30` | `#c9c3b3` |
| `muted` | Labels, captions, metadata | `#73604f` | `#8a93a3` |
| `line` | Borders and dividers | `#e5d6c7` | `#2c3340` |
| `accent` | The one signal: live timer, main action, today | `#b5502b` | `#ffb000` |
| `accent-hover` | Accent button hover | `#9c4424` | `#ffc233` |
| `on-accent` | Text on an accent fill | `#ffffff` | `#14181f` |
| `accent-soft` | Accent tint behind text (alarm banner, tags) | `#f6ddd0` | `#3a2f12` |
| `accent-line` | Border of an accent-soft panel | `#ecc3ae` | `#5c4a17` |
| `accent-ink` | Accent-coloured text | `#8a3517` | `#ffcf66` |
| `ok` | Done, linked, success | `#44723c` | `#5fc28a` |
| `ok-soft` / `ok-line` | Success banner fill / border | `#e3eedd` / `#c3d8ba` | `#15301f` / `#24553a` |
| `danger` | Errors, delete, recording | `#9b1c2c` | `#ff8a80` |
| `danger-soft` / `danger-line` | Error banner fill / border | `#f7dfe2` / `#e8b9c0` | `#3a1a1c` / `#6b2a2e` |
| `event` | Calendar events (not tasks) | `#48619c` | `#8fa3e0` |
| `event-soft` / `event-line` | Event fill / dashed border | `#e6eaf3` / `#9eadd0` | `#1f2840` / `#3a4a78` |
| `highlight` | Search matches in transcripts | `#f5e3a3` | `#4a3d10` |

**Contrast** (WCAG 2.1, checked for every text pair the app uses): body text 13:1 and up; `muted` on any
background ≥ 4.8:1; `on-accent` on `accent` 5.1:1 (light) / 9.7:1 (dark); `ok`, `danger`, `event` and
`accent-ink` on their soft fills ≥ 4.7:1. Keep it that way: a new pair must reach 4.5:1 for text under 18 px.

**Rules**
- At most one accent-filled button per view. Other buttons are ink (primary), outlined or ghost.
- Accent text (`accent-ink`) marks state ("Step done", "Next alarm 07:00"), never whole paragraphs.
- Item kinds have fixed dot colours everywhere: task = `ink` square, reminder = `accent` circle, alarm = `accent`
  ring, calendar event = `event` circle, done = `ok`, parked = hollow `muted` circle.
- Speaker colours in meetings are a separate, categorical set (`lib/meetingFormat.ts`) and are not brand colours.
- The dark palette changes the accent from terracotta to amber on purpose: amber readouts are what PIP's station
  looks like, and amber reads better than terracotta on a dark background.

## 3. Type

- **Family:** the Windows system face, Segoe UI Variable (fallback Segoe UI, system-ui). It is clear at small sizes
  and costs nothing to ship. Numbers that tick or line up (timers, times, counts, sizes) use tabular figures
  (`.tabular`); the big timer uses Cascadia Mono.
- **Scale:** page title 24 px / 800; card title 15 px / 700; body 14 px / 400; label 11–12 px / 600, uppercase with
  wide tracking (`Label`, card labels); timer 30–56 px tabular.
- **Case:** sentence case for titles, buttons and menus. Uppercase only for the small labels.
- Device strings (the 1-bit screen) are a different system: DejaVu bitmap fonts, ASCII + mapped Latin-1 only.

## 4. Shape, space and depth

- **Corners:** cards 14 px (`--radius-card`), controls and rows 10–12 px (`rounded-xl`), buttons are pills
  (`rounded-full`), dots and the timer dial are circles. Never mix square and round corners in one component.
- **Grid:** 4 px base; card padding 20 px; gaps between cards 20 px; rows inside a card 6 px apart.
- **Depth:** flat. A card is a `surface` on `paper` with a 1 px `line` border and at most a 1 px contact shadow.
  Menus and dialogs may use one soft shadow. No gradients, glows or glass.
- **Lines:** 1 px solid for structure, dashed for "not decided yet" (undecided meeting items on the calendar, drop
  zones).

## 5. Signature elements

- **The dial.** Time left in a step is shown as a round dial: an `ink` ring that empties as the step runs, the
  remaining time in the middle, the accent arc while running. It echoes the shrinking time pie on PIP's own screen.
- **Step segments.** A task's steps are a row of short bars: done = `ok`, current = `accent`, still to come = `line`.
- **Kind dots.** See the colour rules above; the dot always sits left of the item text.
- **The PIP mark.** The robot head in `components/PipMark.tsx`: `ink` outline and visor, `surface` face, `accent`
  antenna ball. It flips with the theme and is never recoloured otherwise, stretched or put on a busy background.

## 6. Voice

- Short, plain and warm. Say what happened and what to do: "Couldn't reach Kimi. Your words are parked; try again
  in a minute."
- Encourage without cheering: "Step done", "Nice — one down", not "AMAZING!!!".
- Empty states reassure: "Nothing here. That's okay."
- Never blame the user, never use guilt about unfinished tasks.
- Examples, tests and docs use fictional people and tasks (the repository is public).

## 7. Light and dark

- The app follows Windows (light or dark) by default; Settings → Appearance can pin Light or Dark. The choice is
  kept per PC (`localStorage` key `pip-theme`) and applied before the first paint, so there is no flash.
- Both palettes use the same token names, so components never check the theme. Images or SVGs that must flip use
  `currentColor` or `var(--color-…)`.

## 8. Using it in code

- Tokens: `index.css` → `@theme` (light) and `:root[data-theme="dark"]` (dark). Components use the token classes
  only; arbitrary colours like `text-[#8a3b2e]` are not allowed (grep for `\[#` before committing).
- Building blocks: `components/ui/button.tsx` (variants `primary` ink, `accent`, `outline`, `ghost`, `danger`) and
  `components/ui/primitives.tsx` (`Card`, `CardTitle`, `Badge`, `Input`, `Label`, `Empty`, `KindDot`, `Dial`).
- Not covered by this palette: the PIP device mirror (`RlcdMirror.tsx` draws the real board and screen) and speaker
  colours.

## 9. Don't

- Don't copy another company's look, logo, product names or fonts. Inspiration is fine; imitation is not.
- Don't use the accent for decoration, large backgrounds or more than one main button per view.
- Don't add a new colour inline; add a token with a job.
- Don't use shadows, gradients or blur for "polish".
- Don't draw film or game characters as PIP's friends (ADR-025).
