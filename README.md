# 👻 Haunt Me Later

*Reminders are easy to ignore. Ghosts aren't.*

Haunt Me Later is a reminder app where every task is a ghost. As the deadline nears, and each time you snooze, the ghost escalates (Calm → Restless → Furious → Overdue). Finish the task to Exorcise it and leave a tombstone in the Graveyard.

- **Live app:** [hauntmelater.vercel.app](https://hauntmelater.vercel.app)
- **Demo video:** [Watch on YouTube](https://youtu.be/Hcgme7OcuCc)
- **Hackathon:** Kiroween 2026 · **Category:** Costume Contest

![Haunt Me Later home screen: ghosts grouped by due date, escalating from Calm to Restless to Furious](docs/screenshots/03-home-escalation.jpg)

## Screenshots

| | |
|---|---|
| ![Onboarding: "You said you'd do it later…" with a ghost drifting through a Gothic door](docs/screenshots/01-onboarding.jpg) | ![Summon a ghost: title, quick due times and four ghost types](docs/screenshots/02-summon.jpg) |
| **Onboarding** | **Summon a ghost** |
| ![Overdue overlay: the Plague Doctor takes over the screen with Exorcise, Haunt me later, Bargain and Hide for 5 minutes](docs/screenshots/04-overdue.jpg) | ![Graveyard: banished ghosts become tombstones with an epitaph](docs/screenshots/07-graveyard.jpg) |
| **Overdue: the ghost takes over** | **Graveyard** |
| ![Haunted Board: Summoned, Haunting and Banished columns](docs/screenshots/05-board.jpg) | ![Calendar: a month of ghosts colored by haunt level](docs/screenshots/06-calendar.jpg) |
| **Haunted Board** | **Calendar** |

<p align="center"><img src="docs/screenshots/08-phone.jpg" alt="Phone layout with the bottom navigation bar" width="280"><br><b>On a phone</b></p>

## The problem

Ordinary reminder notifications all look alike, so people swipe them away. Students snooze assignments, bills and medicine until it's too late. Most apps make urgency visible with red text. Haunt Me Later makes it something you feel: a ghost that grows louder the longer you put it off.

**Who it's for:** students juggling assignments, bills and medicine, and anyone who chronically snoozes reminders.

## Features

### MVP (F1–F8)

| | Feature | What it does |
|---|---|---|
| F1 | Summon a ghost | Create a reminder with title, due time, type and note. Each type has its own ghost: Phantom Scholar (Study), Plague Doctor (Health), Debt Wraith (Money), Wandering Spirit (Other). Edit or delete while active. |
| F2 | Haunt stages | Calm (more than 24 h), Restless (24 h or less), Furious (1 h or less), Overdue (past due, full-screen overlay). Recomputed every 30 seconds. |
| F3 | Haunt me later | Snooze +10 min, +1 hour or Tomorrow 9 am. Each snooze adds anger: haunt level = time stage + snoozes, capped at 3. "Snoozed 3× — it remembers." |
| F4 | Notifications | A system notification when a ghost turns Furious and when it becomes Overdue, with a line per ghost type. |
| F5 | Exorcise | A banishing animation, then the task moves to the Graveyard. |
| F6 | Graveyard | One tombstone per finished task, an epitaph based on snoozes, and stats. |
| F7 | Gentle mode | Keeps the theme, removes flicker and jump scares. Turns on automatically when the OS requests reduced motion. |
| F8 | Installable PWA | Home-screen install, offline app shell, 360 px phones to desktop. |

### Refinements

- **Safe data:** stored data migrates forward without losing fields; corrupt data is set aside instead of deleted. If saving fails, a banner offers a backup export.
- **Escalating sound:** a cue at each stage (Restless, Furious, Overdue), louder at higher haunt levels, with a Master volume slider and a Test sound button. Gentle mode swaps every cue for a soft chime.
- **Notifications you can click:** clicking a system notification opens the app on that ghost.
- **Hide for 5 minutes:** close the Overdue overlay for a moment without snoozing or adding anger.
- **Undo and Resurrect:** destructive actions show an Undo toast. Tombstones can be resurrected or deleted from the Graveyard.
- **Navigation:** every view has its own URL (`#/calendar`, `#/board`, `#/pages`, ...) and a bottom bar on phones.
- **Calendar:** a month view of your ghosts, colored by haunt level.
- **Grimoire:** pages made of blocks (headings, text, to-dos, dividers) with Markdown-style shortcuts and keyboard reordering.
- **Banish mini game:** tap ghosts on a 3×3 grid (or press keys 1–9). With Ritual mode on, you banish a ghost in the game before it's exorcised. On the Overdue overlay, **Bargain** gives you one chance per ghost to win 10 extra minutes without adding anger. Every game has a Skip button.
- **Ready to deploy:** PNG app icons and a Netlify config.

### More ways to be haunted (P1)

- **Haunted Board:** a kanban view (`#/board`) with three columns: Summoned, Haunting and Banished (the last 7 days). Drag a card, or use its **Move to** menu from the keyboard. Dropping on Banished runs a normal Exorcise, with Ritual mode and Undo.
- **Typing exorcism:** a second Ritual game. Type the ghost's name before the countdown ends (10 seconds plus half a second per character, doubled in Gentle mode). Case and extra spaces don't count against you, and the correct part lights up as you type. Pick **Banish** or **Typing exorcism** under **Ritual game** in Settings. Bargains always use Banish.
- **Ambience that listens:** with **Haunted music** on, the background loop gets louder as your angriest ghost gets angrier, and fades over 2 seconds when it changes. Gentle mode stops it.
- **A tidier home list:** active ghosts are grouped into Overdue, Today, Tomorrow, This week and Later. Search by title or note, or filter by type with the chips. "No ghosts match." comes with a Clear filters button.
- **Faster summoning:** quick due buttons (**In 1 hour**, **Tonight 8 pm**, **Tomorrow 9 am**, **Next Monday 9 am**). Press `n` anywhere outside a text field to open Summon. The snooze menu has **Pick a time** for any future moment (it still counts as a snooze).
- **Recurring ghosts:** set a reminder to repeat daily, weekly or monthly. Exorcise it and the next one rises on its own, calm and with zero snoozes. Cards show a ↻ repeat marker.
- **Backup and restore:** Settings → **Backup** → **Export** downloads all your reminders, pages and settings as one JSON file. **Import** checks the file first, then asks: **Merge** (keep your copies and settings, add the ones you don't have) or **Replace** (swap everything for the backup).
- **Add to calendar:** every active ghost can be exported as an `.ics` file with an alarm at the due time (repeating ghosts repeat there too), so your calendar app can warn you while Haunt Me Later is closed. Settings reminds you of this next to Notifications.
- **Nested pages:** Grimoire pages can live inside other pages. The page list is a tree you can open and close, each page shows a breadcrumb back to the top, and **Move under** re-parents a page (it refuses moves that would loop a page inside itself).

### Stretch goals, also built (P2)

- **Haunted Arcade:** Settings → **Haunted Arcade** lists every mini game with a **Play** button and your best result: top score for Banish, fastest typing for Typing exorcism, fewest turns for Memory match. Practice rounds never touch a reminder.
- **Memory match:** turn over 8 cards to find each ghost's twin. Matching pairs stay face up; a wrong pair turns back after 1 second. No timer, just a turn count, and Tab and Enter work as well as taps. Play it from the Arcade (it is not a Ritual game).
- **Ghost_Blocks:** press **Summon as ghost** (👻) on a Grimoire to-do. The Summon form opens with the to-do's text as the title, and once saved the to-do becomes a Ghost_Block with the ghost, a live countdown and its haunt level. Exorcise the ghost and the block reads **Banished**. Delete the reminder and it says "This ghost has moved on."

## Run it

Requires **Node.js 20 or newer**.

```
npm install
npm run dev      # Vite dev server
npm test         # Vitest unit and property tests (single run)
npm run build    # production build to dist/
```

## Try the escalation (Demo time travel)

You don't have to wait a day to see a ghost get angry. Settings → **Local data** → **Demo time travel** moves the app's clock forward with **+10 min**, **+1 hour**, **+12 hours** and **+1 day**. **Reset** returns to real time. The offset lives in memory only, so reloading the page also resets it.

1. Turn on **Sound effects** in Settings and press **Test sound**. Browsers block audio until your first tap or key press.
2. Summon a ghost due about **30 hours** from now. It starts Calm.
3. Press **+1 day**. About 6 hours remain: the ghost turns **Restless** and you hear a high hit.
4. Press **+1 hour** five times. About 1 hour remains: it turns **Furious**, moans, and sends a notification if you allowed them.
5. Press **+1 hour** once more. It is **Overdue**: the full-screen overlay appears with a bass hit and a moan.
6. On the overlay, try **Haunt me later** (anger rises), **Bargain**, **Hide for 5 minutes** or **Exorcise**.

## Limitations

- Sounds and notifications play only while the app (or installed PWA) is open. There is no server push.
- The operating system chooses the sound of system notifications. The app's own sound cues play inside the app.
- For alerts while the app is closed, use **Add to calendar** (`.ics` export). Your calendar app raises the alarm instead.
- All data stays in your browser's `localStorage`. There are no accounts or sync.

## How Kiro was used

- **Specs:** [`.kiro/specs/haunt-me-later-refinement/`](.kiro/specs/haunt-me-later-refinement/) holds the [requirements](.kiro/specs/haunt-me-later-refinement/requirements.md) (user stories with EARS acceptance criteria, ranked P0/P1/P2), the [design](.kiro/specs/haunt-me-later-refinement/design.md) (modules, data model, numbered correctness properties) and the [tasks](.kiro/specs/haunt-me-later-refinement/tasks.md) that Kiro implemented one by one. The MVP plan is in [`haunt-me-later-mvp.md`](haunt-me-later-mvp.md).
- **Steering:** [`.kiro/steering/`](.kiro/steering/) keeps every change on track:
  - [`product.md`](.kiro/steering/product.md): purpose, audience, and the tone (spooky, never cruel).
  - [`tech.md`](.kiro/steering/tech.md): stack, file layout, the pure-logic rule and test conventions.
  - [`design-system.md`](.kiro/steering/design-system.md): colors, fonts, contrast, flashing, Gentle mode and sound rules.
- **Hooks:** [`.kiro/hooks/`](.kiro/hooks/)
  - [`run-tests-on-save`](.kiro/hooks/run-tests-on-save.json) runs `npm test` when a file in `src/` or `tests/` is saved.
  - [`accessibility-check-on-ui-save`](.kiro/hooks/accessibility-check-on-ui-save.json) checks contrast, reduced motion and flashing when a UI file is saved.
  - [`update-readme-features`](.kiro/hooks/update-readme-features.json) keeps this feature list in line with the requirements.
- **Vibe coding:** smaller polish such as copy, styling and quick fixes came from conversational sessions with Kiro, with the steering rules applied to every change.
- **Property-based testing:** every pure module in `src/` has a test file in [`tests/`](tests/) with Vitest unit tests and fast-check properties that run at least 100 times each. Each property maps to a numbered property in the design, for example "Hiding the overlay is a no-op on the reminder" and "At most one sound cue per time stage". The app reads the time and randomness through explicit `now` and `seed` inputs, so the tests need no mocks.

## License and credits

- Code: MIT, see [`LICENSE`](LICENSE).
- Illustrations, sounds and fonts: see [`CREDITS.md`](CREDITS.md).
