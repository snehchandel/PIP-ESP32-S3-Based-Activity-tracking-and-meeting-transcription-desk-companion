# PIP brand guidelines

PIP is a desk companion for people whose attention wanders. The brand has one job: make the next small step feel
calm, obvious and doable. Everything below serves that job. Decision record: ADR-049 in `docs/decisions.md`
(it replaced ADR-048, which replaced ADR-047).

**Look:** a confident navy sidebar, a clear blue accent and soft pastel cards on a cool near-white canvas: friendly,
organised, never loud. **Dark version: Navy night** (the same roles on deep navy).

---

## 1. Principles

1. **One thing at a time.** Each screen has one focal point. On Today it is the step in focus: the most raised card,
   with the timer ring. Quick capture is a slim pill so it never competes with it.
2. **Colour tells you what a thing is.** Pastel cards say the kind at a glance (task, reminder, alarm, event); blue
   marks the one main action, the running timer and where you are. Green only means done or linked.
3. **Depth, not outlines.** Cards float on a soft shadow; items inside them are soft fills. Lines are rare and faint.
4. **Hover reveals.** Rows show their actions (start, move, park) on hover or keyboard focus, so a list reads as a
   list first, and every row reacts to the pointer.
5. **Numbers never jump.** Timers, times and counts use tabular figures in a mono face.
6. **Kind, never loud.** Short, warm copy ("Nothing here. That's okay."), errors say what to do next, no exclamation
   marks, no guilt about unfinished tasks.
7. **PIP is the playful part.** The robot carries the humour; the interface stays calm so the mascot can shine.

## 2. Never (the avoid-list)

These are the habits generic, AI-made interfaces fall back on. Check every change against them.

**Colour**
1. Warm parchment, cream or stone backgrounds (`#f6efe8`, `#faf8f5`, `#fffdf9`, `#f5f5f4`). Neutrals are cool.
2. Terracotta, rust, burnt orange or brown accents (`#c4572e`, `#d97757`, `#b45309`).
3. Muddy, washed-out grey or brown secondary text. Every text colour passes 4.5:1 on its background (§3).
4. A visible border around every card, input and panel. Use the card shadow and soft fills (§4).
5. Indigo-to-purple gradients, or any decorative gradient, on dark slate. No gradients at all.

**Type**
6. Serif headings anywhere in the interface.
7. A flat type scale. Use the weight ladder (400 body, 500 secondary, 600 labels, 700 titles, 800 the greeting).
8. Proportional digits on timers, times or counters (`.tabular`, `font-mono`).
9. Tiny tracked-out CAPITAL labels over headings and cards. Labels are sentence case (`.meta`).

**Layout**
10. Wireframe grids with lines between every box.
11. Sharp corners (0–2 px) on cards, buttons or inputs.
12. A flat hierarchy where inputs, lists and the main card look the same: the focus card is raised, lists are flat
    cards, capture is a slim pill.
13. Cramped padding: cards have 20–24 px, rows 10–14 px.
14. Equal 3-column bento grids by default. Columns follow priority (Today is the wide one).

**Components**
15. Tags that look like buttons. Tags and metadata are borderless soft fills; buttons are pills with a border or a
    solid fill.
16. A heavy solid block for the active item. The current page is a lighter navy pill in the sidebar, a soft blue
    tile in the tools rail, a soft blue fill in lists and segmented controls.
17. Lists without hover states. Every row reacts on hover and reveals its actions.
18. Emoji as icons or bullets. Icons are Lucide, 16–18 px, 1.75–2 px stroke.

Also never: a colour written inline in a component (add a token with a job), another company's look, logo, product
names or fonts, film or game characters as PIP's friends (ADR-025).

## 3. Colour

Colours are named by **job**, so one component works in both palettes. They are Tailwind tokens in
`host/desktop_ui/src/index.css` (`bg-paper`, `text-muted`, `bg-tint-task`, ...).

| Token | Job | Light | Navy night |
|---|---|---|---|
| `paper` | App canvas | `#f5f7fb` | `#0b1020` |
| `paper-2` | Soft fills: items inside cards, empty states, pills, done rows | `#eef1f7` | `#1a2340` |
| `surface` | Cards, inputs, menus, dialogs, the tools rail | `#ffffff` | `#131b30` |
| `ink` | Headings, titles, timer digits | `#1b2240` | `#eef1fa` |
| `ink-2` | Body and list text, pill text | `#3f4766` | `#c3c9de` |
| `ink-3` | Text of outlined buttons | `#2c3452` | `#dde2f0` |
| `muted` | Secondary labels, metadata, placeholders | `#596282` | `#98a1bd` |
| `done` | Completed items (with strikethrough and a check) | `#626b8a` | `#8d96b2` |
| `line` / `line-strong` | Faint dividers, inputs / outlined buttons | `#e3e7f0` / `#cdd3e1` | `#222b45` / `#323d5e` |
| `accent` | Main action, timer ring, focus outline, progress | `#2468e8` | `#5b9cff` |
| `accent-hover` / `on-accent` | Hover of an accent fill / text on it | `#1a55c9` / `#ffffff` | `#7db0ff` / `#0b1020` |
| `accent-soft` / `accent-line` / `accent-ink` | Selected states, the play button / their border / accent text | `#e7f0ff` / `#bcd3fb` / `#1a55c9` | `#15264a` / `#24427a` / `#8ab8ff` |
| `side` / `side-hover` / `side-active` | Sidebar / hover / the current page | `#1c2554` / `#273169` / `#34428c` | `#141c3f` / `#1e2852` / `#2c3a75` |
| `side-ink` / `side-ink-2` / `side-muted` | Sidebar text: current / items / secondary | `#ffffff` / `#cdd3ec` / `#a2abd4` | `#ffffff` / `#c3c9e6` / `#97a1cc` |
| `tint-task` (+ `-ink`, `-sub`) | Task cards: fill, title, secondary | `#c8efd9` `#15402b` `#29603f` | `#143b29` `#cdf3dd` `#93d6b0` |
| `tint-event` | Calendar-event cards | `#cfe6fb` `#12355a` `#285781` | `#13304f` `#d5e9fb` `#9cc7ef` |
| `tint-reminder` | Reminder cards | `#f5d2eb` `#4a183c` `#7f2f6b` | `#3d1836` `#f7d5ed` `#e2a0cf` |
| `tint-alarm` | Alarm cards | `#fbe6b8` `#4a3304` `#76520c` | `#3a2a08` `#fbe8bf` `#e5c27a` |
| `ok` (+ `-soft`, `-line`) | Done, linked | `#167a3e` | `#4ade80` |
| `danger` (+ `-soft`, `-line`) | Errors, delete, recording | `#c22a2a` | `#f87171` |
| `event` (+ `-soft`, `-line`) | Calendar events in the calendar grid | `#1c6cab` | `#5cb8f5` |
| `highlight` | Search matches in transcripts | `#fff1a8` | `#6b4f0c` |

**Contrast** (WCAG 2.1, measured with a script; keep it that way): every text pair passes AA 4.5:1. Light: headings
14.5:1, body text 8–9:1, `muted` 5.3–6.0:1, `done` 4.7:1 on the grey fill, white on blue 5.0:1, sidebar items 9.8:1
and its secondary text 6.5:1, each pastel's title ≥ 9.3:1 and secondary ≥ 5.7:1. Dark: everything ≥ 5.3:1.

**Rules**
- One solid accent button per area: Done / Start / Plan it. Everything else is outlined or ghost.
- Accent text marks state or an action ("Move to today →"), never paragraphs.
- Item kinds keep fixed colours everywhere: task mint, reminder rose, alarm sun, event sky, done grey with a check,
  parked a soft grey card. Small marks (`KindDot`) use the same hue.
- Meeting speaker colours (`lib/meetingFormat.ts`) are categorical, not brand colours.

## 4. Type, shape, space, depth

- **Font:** Figtree (variable, SIL OFL, bundled through `@fontsource-variable/figtree` so it works offline), fallback
  Segoe UI. **Mono:** Cascadia Mono (fallback Consolas) with tabular figures for timers, times, dates and counts.
- **Scale:** greeting 26 px / 800 / −0.02em; card and section titles 16 px / 700; focus step 18 px / 700; body and
  list items 14 px / 400–600 / line-height 1.5; secondary 12–13 px / 500 (`.meta`: 12.5 px / 500 / `muted`,
  sentence case). Section titles carry a count chip ("Today  3").
- **Corners:** cards and panels 12 px (`--radius-card`, `rounded-2xl`); rows, inputs, tool tiles and nav items 8 px
  (`rounded-lg`, `rounded-xl` is remapped to 8 px); buttons, tags and the capture bar fully round.
- **Space:** card padding 20–24 px; 20 px between sections; rows 8 px apart.
- **Depth:** cards have no outline; they float on `shadow-card` (navy at 4–5 %). The focus card uses
  `shadow-raised`. Menus and dialogs use the raised shadow. Dark: black shadows. No gradients, no blur.

## 5. Components

- **Buttons** (`components/ui/button.tsx`): pills. `primary` = solid accent; `outline` = white with a `line-strong`
  border, `ink-3` text; `ghost` = text only; `danger` = outlined red. Height 32/40/48 px.
- **Sidebar** (`AppShell.tsx`): `side` navy. PIP's mark on a white disc, then the views (icon + label,
  `side-ink-2`); the current page is a lighter navy pill (`side-active`, white, 600). **Link status sits right under
  the menu**, below a faint divider: a dot and "Linked · PIP device / Simulator" (green dot), "Standalone /
  Disconnected" (grey), "Service offline" (red) (`StatusPill.tsx`). Shortcuts is an outlined pill at the bottom.
  Narrow window: icons and the dot alone.
- **Tools rail:** a 64 px white strip next to the sidebar, titled "Tools": soft tiles (40 px, 8 px corners, faint
  border, `muted` icon) for PIP device, Settings and the light/dark switch. The current tool's tile is `accent-soft`
  with an `accent-ink` icon.
- **Timer ring** (`Dial`): 2 px `line` track, 4 px accent arc that empties as the step runs (muted while paused), the
  time in mono in the middle, a small sentence-case caption (left / paused / idle).
- **Step bars** (`StepBars`): one short bar per step, done = green, current = accent, to come = `line`.
- **Tags and metadata pills** (`Badge`, pills): borderless soft fills, 12 px, 500–600: they are not buttons.
- **Section titles** (`SectionTitle`): 16 px / 700 title, a grey count chip, an optional note on the right.

## 6. The Today screen

1. The date (`.meta`), the greeting, and on the right the next alarm and the weather as soft pills.
2. **Quick capture:** one 44 px white pill on the card shadow ("Dump it here…", Review first, Plan it); the focus ring
   turns blue. The planner line only shows when something needs saying.
3. **Now focusing:** the raised card. Left: "Now focusing · step n of m", the step (18/700), step bars, the actions
   (running: **Done** solid + **Pause** outlined; paused: **Start/Resume** solid + Done outlined; after a step:
   Start next step + Break), Open Focus, then the task and minutes as pills. Right: the timer ring.
4. **Today  n** (wide column): one pastel card per item: the title (14/600) and a secondary line with the kind's
   icon, time and kind ("10:00 · Reminder"). Hover lifts the card and shows the actions: **Start focus** (play, on a
   white chip), move to tomorrow, park. Done items: grey card, strikethrough, check, "Task, done".
5. **Parked  n** ("safe for later"): soft grey cards with a grip; the meeting a tangent came from as a white pill; on
   hover the card turns white and lifted and shows **Move to today →** (a parked task resumes with its steps; a
   thought is planned by Kimi first) and ×.
6. **Tomorrow  n** under Parked. Everything drags between Today, Tomorrow and Parked.

## 7. Light and dark

The app follows Windows by default; **Settings → General → Appearance** pins Light or Dark, and the moon/sun tile in
the tools rail switches in one click (`localStorage` `pip-theme`, applied in `index.html` before the first paint).
Both palettes share the token names, so components never check the theme; SVGs that must flip use
`var(--color-…)` (the PIP mark, the meeting graph).

**The phone page** (`host/phone/`, plain HTML) uses the same colours as CSS variables, follows the phone's own
light/dark setting, and ships Figtree next to it (`figtree.woff2` + `figtree-OFL.txt`) so it needs no internet.

## 8. Voice

Short, plain and warm. Say what happened and what to do ("Couldn't reach Kimi. Your words are parked; try again in a
minute."). Encourage without cheering ("Step done", not "AMAZING!!!"). Empty states reassure. Examples, tests and docs
use fictional people and tasks (the repository is public).

## 9. Not covered

PIP's own 1-bit screen (DejaVu bitmap fonts, ASCII + mapped Latin-1), the device mirror (`RlcdMirror.tsx` draws the
real board) and meeting speaker colours.
