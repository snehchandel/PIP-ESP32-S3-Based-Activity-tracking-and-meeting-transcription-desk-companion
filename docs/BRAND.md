# PIP brand guidelines

PIP is a desk companion for people whose attention wanders. The brand has one job: make the next small step feel
calm, obvious and doable. Everything below serves that job. Decision record: ADR-048 in `docs/decisions.md`
(it replaced the warm Terracotta brand of ADR-047).

**Look:** cool, calm and high-contrast, a productivity tool that gets out of the way.
**Light palette: Zinc + Indigo.** **Dark palette: Zinc night** (the same roles on near-black zinc, a lighter indigo).

---

## 1. Principles

1. **One thing at a time.** Each screen has one focal point. On Today it is the step in focus: the only raised card,
   with the timer ring. Quick capture is deliberately slim so it never competes with it.
2. **Calm by default, colour as a signal.** Neutral zinc greys carry the layout; indigo marks the one main action,
   the running timer and the active place you are in. Green only means done or linked.
3. **Quiet structure.** Light 1 px borders and spacing do the dividing, not heavy lines. Rows show their actions on
   hover, so a list reads as a list first.
4. **Numbers never jump.** Timers, times and counts use tabular figures in a mono face.
5. **Kind, never loud.** Short, warm copy ("Nothing here. That's okay."), errors say what to do next, no exclamation
   marks, no guilt about unfinished tasks.
6. **PIP is the playful part.** The robot carries the humour; the interface stays plain so the mascot can shine.

## 2. Never

- Warm beige, parchment, cream or off-white backgrounds.
- Terracotta, rust, burnt orange or brown accents.
- Serif fonts anywhere in the interface.
- Sharp 0 px corners on cards, buttons or inputs.
- Heavy dark structural lines dividing every section.
- A colour written inline in a component: add a token with a job instead.
- Another company's look, logo, product names or fonts; film or game characters as PIP's friends (ADR-025).

## 3. Colour

Colours are named by **job**, so one component works in both palettes. They are Tailwind tokens in
`host/desktop_ui/src/index.css` (`bg-paper`, `text-muted`, `bg-accent`, ...).

| Token | Job | Zinc + Indigo (light) | Zinc night (dark) |
|---|---|---|---|
| `paper` | App canvas; row hover | `#fafafa` | `#09090b` |
| `paper-2` | Sidebar, quick capture, metadata pills | `#f4f4f5` | `#121214` |
| `surface` | Cards, inputs, menus | `#ffffff` | `#18181b` |
| `ink` | Headings, task title, timer digits; the active sidebar item | `#18181b` | `#fafafa` |
| `ink-2` | Navigation, list items, pill text | `#52525b` | `#d4d4d8` |
| `ink-3` | Text of outlined buttons (Pause) | `#3f3f46` | `#e4e4e7` |
| `muted` | Eyebrows, metadata, placeholders | `#71717a` | `#a1a1aa` |
| `done` | Completed items (with strikethrough and a check) | `#a1a1aa` | `#71717a` |
| `line` | Card outlines and dividers | `#e4e4e7` | `#27272a` |
| `line-strong` | Outlined buttons, parked cards (dashed) | `#d4d4d8` | `#3f3f46` |
| `accent` | Main action, timer ring, focus outline | `#4f46e5` | `#818cf8` |
| `accent-hover` / `on-accent` | Hover of an accent fill / text on it | `#4338ca` / `#ffffff` | `#a5b4fc` / `#09090b` |
| `accent-soft` / `accent-line` / `accent-ink` | Highlights, the play button / their border / accent text | `#eef2ff` / `#c7d2fe` / `#4338ca` | `#1e1b4b` / `#3730a3` / `#a5b4fc` |
| `ok` (+ `-soft`, `-line`) | Done, linked | `#16a34a` | `#4ade80` |
| `danger` (+ `-soft`, `-line`) | Errors, delete, recording | `#b91c1c` | `#f87171` |
| `event` (+ `-soft`, `-line`) | Calendar events (not tasks) | `#0369a1` | `#38bdf8` |
| `highlight` | Search matches in transcripts | `#fef08a` | `#713f12` |

**Contrast** (WCAG 2.1, measured): text on the canvas 17:1; list text 7.7:1; muted text 4.4–4.8:1 (4.4 on the grey
capture bar and sidebar); white on indigo 6.3:1; dark mode everything ≥ 5.9:1 except `done`.
**Accepted below 4.5:1, by the owner's choice (ADR-048):** completed items `done` 2.6:1 (light) / 3.7:1 (dark), and
green status text `ok` 3.3:1 on white (light). They are always paired with a second cue (strikethrough + check
mark, a green dot), so meaning never depends on reading them. Don't use `done` or `ok` for any other text.

**Rules**
- One solid accent button per area: Done / Start / Plan it. Everything else is outlined (`outline`) or ghost.
- Accent text marks state or an action ("Move to today →"), never paragraphs.
- Item kinds keep fixed marks: task = small `ink` square, reminder = `accent` dot, alarm = `accent` ring, event =
  `event` dot, done = green check, parked = a dashed card.
- Meeting speaker colours (`lib/meetingFormat.ts`) are categorical, not brand colours.

## 4. Type, shape, space, depth

- **Font:** the Windows system face, Segoe UI Variable (fallback Segoe UI, system-ui). **Mono:** Cascadia Mono
  (fallback Consolas) with tabular figures for timers, times, dates and counts (`.tabular`, `font-mono`).
- **Scale:** page greeting 24 px / 700 / −0.02em; focus task title 18 px / 600; card titles 15 px / 700; body and
  list items 14 px / 400 / line-height 1.5; **eyebrows** 11 px / 600 / uppercase / 0.06em (`.eyebrow`: "NOW · STEP 2
  OF 5", "TODAY · 3").
- **Corners:** cards and panels 14 px (`--radius-card`, `rounded-2xl`); buttons, inputs, rows and nav items 8 px
  (`rounded-lg`, and `rounded-xl` is remapped to 8 px); badges and pills fully round. Never 0 px.
- **Space:** card padding 20–24 px; 20 px between sections; rows 8 px apart.
- **Depth:** flat cards with a 1 px `line` border. Only the focus card is raised (`shadow-raised`:
  `0 4px 12px` zinc at 5 %; dark: black at 35 %). Menus and dialogs may have one soft shadow. No gradients or blur.

## 5. Components

- **Buttons** (`components/ui/button.tsx`): `primary` = solid accent; `outline` = transparent, `line-strong` border,
  `ink-3` text; `ghost` = text only; `danger` = outlined red. Height 32/40/48 px, 8 px corners.
- **Sidebar** (`AppShell.tsx`): `paper-2` background; the active item is a filled `ink` block with `paper` text
  (the owner chose filled over the soft pill). **Link status sits right under the menu**: a dot and an eyebrow —
  green "LINKED" + "PIP device"/"Simulator", grey "STANDALONE / DISCONNECTED", red "SERVICE OFFLINE"
  (`StatusPill.tsx`). Narrow sidebar: the dot alone.
- **Timer ring** (`Dial`): 2 px `line` track, 4 px accent arc that empties as the step runs (muted while paused), the
  time in mono in the middle, a small eyebrow under it (left / paused / idle).
- **Step bars** (`StepBars`): one short bar per step, done = green, current = accent, to come = `line`. They stay in
  the text column and end before the ring.
- **Metadata pills:** `paper-2` fill, `ink-2` text, 11 px, no border: they are not buttons.
- **Kind marks** (`KindDot`): see §3.

## 6. The Today screen

1. Eyebrow date, the greeting, and on the right the next alarm and the weather as small pills.
2. **Quick capture:** one 40 px row on `paper-2` ("Dump it here…", Review first, Plan it). The planner line only
   shows when something needs saying.
3. **Now focusing:** the raised card. Left: eyebrow "NOW · STEP n OF m", the step (18/600), step bars, the actions
   (running: **Done** solid + **Pause** outlined; paused: **Start/Resume** solid + Done outlined; after a step:
   Start next step + Break), Open Focus, then the task and minutes as pills. Right: the timer ring.
4. **Today · n** (wide column): time, kind mark, title. Hover lights the row (`paper`) and shows the actions:
   **Start focus** (play, accent-soft), move to tomorrow, park. Done rows: green check, `done` text, strikethrough.
5. **Parked · n**: dashed `line-strong` cards; the meeting a tangent came from as a pill; on hover **Move to today →**
   (a parked task resumes with its steps; a thought is planned by Kimi first) and ×.
6. **Tomorrow · n** under Parked. Everything drags between Today, Tomorrow and Parked.

## 7. Light and dark

The app follows Windows by default; **Settings → General → Appearance** pins Light or Dark (`localStorage`
`pip-theme`, applied in `index.html` before the first paint). Both palettes share the token names, so components never
check the theme; SVGs that must flip use `var(--color-…)` (the PIP mark, the meeting graph).

## 8. Voice

Short, plain and warm. Say what happened and what to do ("Couldn't reach Kimi. Your words are parked; try again in a
minute."). Encourage without cheering ("Step done", not "AMAZING!!!"). Empty states reassure. Examples, tests and docs
use fictional people and tasks (the repository is public).

## 9. Not covered

PIP's own 1-bit screen (DejaVu bitmap fonts, ASCII + mapped Latin-1), the device mirror (`RlcdMirror.tsx` draws the
real board) and meeting speaker colours.
