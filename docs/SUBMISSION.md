# Haunt Me Later: Kiroween 2026 submission kit

Everything needed for the Devpost form, in one place. Copy the sections into Devpost, fill in every `[CONFIRM]` line and every `[LINK]` placeholder, then work through the checklist at the end.

- **Category:** Costume Contest
- **Deadline:** December 4, 2026, 2:00 pm PT (no extensions, no late entries)
- **Live app:** `[LINK: Netlify URL]`
- **Code:** `[LINK: public GitHub repo URL]`
- **Video:** `[LINK: public YouTube URL]`

---

## 1. Devpost project description

### Tagline

*Reminders are easy to ignore. Ghosts aren't.*

### The problem

Every reminder notification looks the same: a grey banner with a sound you stopped hearing years ago. People swipe them away without reading them, then snooze the same task five times. Red "overdue" text on a to-do list is just as easy to skim past. The reminder never changes how it feels, however late you are.

Haunt Me Later is for students juggling assignments, bills and medicine, and for anyone who chronically snoozes reminders.

### The solution

In Haunt Me Later every task is a ghost. As the deadline gets closer, and every time you snooze, the ghost escalates through four stages: **Calm → Restless → Furious → Overdue**. You can see it (the ghost floats, drifts, shivers, then takes over the screen) and you can hear it (each stage has its own sound, louder the angrier the ghost is). Finishing the task **Exorcises** the ghost and leaves a tombstone in the **Graveyard**, with an epitaph that remembers how many times you snoozed.

The ghosts nag and tease. They never shame the user, and every scare has a way out: Snooze, Exorcise, Hide for 5 minutes, Skip on mini games, and Undo for destructive actions.

### Features

- **Summon a ghost.** Title, due date and time, type and an optional note. Each type has its own illustrated ghost: Phantom Scholar (Study), Plague Doctor (Health), Debt Wraith (Money) and Wandering Spirit (Other).
- **Escalation you can see.** The app recomputes every ghost's stage every 30 seconds. The motion grows with the Haunt Level: slow float, drift, shiver and flicker, then a full-screen Overdue overlay.
- **Escalation you can hear.** Restless plays a high hit, Furious plays a ghost moan, and Overdue plays a bass hit followed by the moan. Volume rises with the ghost's anger and follows a Master Volume slider. Each stage plays at most once per due time, and the Overdue cue replays every 5 minutes (at most 3 times) while the overlay is on screen.
- **System notifications.** When a ghost turns Furious or Overdue, the app shows a notification with a line for that ghost type. Clicking it focuses the app and opens that reminder.
- **Snooze ("Haunt me later").** +10 min, +1 hour or Tomorrow 9:00. Each snooze adds anger, and the card shows "Snoozed 3× — it remembers". Snoozing is the only action that makes a ghost angrier.
- **Overdue overlay.** Exorcise, Haunt me later, Bargain, or **Hide for 5 minutes**. Hiding never changes the reminder, so you can go and finish the task in peace.
- **Banish mini game.** A 3×3 grid where a ghost appears every 800 ms for 15 seconds. Tap it or press its number key (1–9). Win by landing `5 + 2 × Haunt Level` hits.
  - **Ritual mode:** when it is on, you play a round before a ghost is exorcised.
  - **Bargain:** once per reminder, win a round on the Overdue overlay to push the deadline 10 minutes without a snooze being counted. If you lose: "The ghost refuses your bargain."
- **Calendar.** A Monday-first month grid with every ghost on its due day, colored by Haunt Level. Busy days show 3 ghosts and a "+N more" link. Selecting an empty day opens Summon for that day, and **Show banished** adds dimmed tombstones.
- **Grimoire workspace.** Notes and checklists next to your reminders. Pages with spooky emoji icons and headings, text, to-dos and dividers. Markdown shortcuts (`# `, `## `, `[] `, `---`) work, and blocks move with Alt+ArrowUp and Alt+ArrowDown. Pages save automatically.
- **Graveyard.** One tombstone per finished task, with epitaphs and stats. Each tombstone can be **Resurrected** or deleted.
- **Undo.** Exorcising, deleting a reminder, deleting a tombstone and deleting a page all show an Undo toast for 8 seconds.
- **Gentle mode.** Keeps the ghosts, art and copy but removes flicker, jump scares and horror sounds; a soft chime replaces each sound cue and mini games get double time. It turns on automatically when the OS asks for reduced motion.
- **Accessible by default.** All text keeps at least 4.5:1 contrast, even over the artwork. Nothing flashes more than 3 times per second. Every action works from the keyboard, and toasts are announced to screen readers.
- **Installable PWA.** Works from 360px phones to desktop, with a bottom navigation bar on phones. It installs to the home screen and the app shell works offline.
- **Your data stays yours.** Everything lives in `localStorage` on your device. Old data migrates safely. If saving ever fails, a banner offers a one-click backup export.
- **Demo time travel** in Settings (+10 min, +1 hour, +12 hours, +1 day, Reset) lets judges watch a ghost go from Calm to Overdue in a few seconds.
- **Haunted Board.** A kanban view with Summoned, Haunting and Banished (last 7 days) columns. Drag cards, or use the keyboard-friendly **Move to** menu. Dropping on Banished runs a normal Exorcise, so Ritual mode and Undo still apply.
- **Typing exorcism.** A second Ritual game: type the ghost's name before the countdown ends (10 seconds plus half a second per character, doubled in Gentle mode). Case and extra spaces are forgiven, and the correct part lights up as you type. Settings → **Ritual game** picks Banish or Typing exorcism. Bargains always use Banish.
- **Ambience that follows the anger.** The optional background loop grows louder with your angriest ghost and fades over 2 seconds when that changes. Gentle mode stops it.
- **A tidier home list.** Ghosts are grouped into Overdue, Today, Tomorrow, This week and Later. Search by title or note, filter by type, and clear filters in one tap.
- **Faster summoning.** Quick due buttons (In 1 hour, Tonight 8 pm, Tomorrow 9 am, Next Monday 9 am), the `n` key to open Summon, and **Pick a time** in the snooze menu for any future moment. Picking a time still counts as a snooze.
- **Recurring ghosts.** Daily, weekly or monthly. Exorcise one and the next rises on its own, calm and with zero snoozes.
- **Backup and restore.** Export everything to one JSON file. Import checks the file, then asks whether to **Merge** (keep your copies, add the rest) or **Replace** (swap everything).
- **Add to calendar.** Export any active ghost as an `.ics` file with an alarm at the due time (repeating ghosts repeat there too), so your calendar app warns you while the app is closed. Settings points this out next to Notifications.
- **Nested pages.** Grimoire pages can live inside other pages, with a collapsible page tree, a breadcrumb on every page, and **Move under** to re-parent a page. Moves that would put a page inside itself are refused.
- **Haunted Arcade.** Settings → **Haunted Arcade** lists every mini game with a **Play** button and your best so far: top score for Banish, fastest typing for Typing exorcism, fewest turns for Memory match. Practice rounds never change a reminder.
- **Memory match.** Eight face-down cards, two of each ghost. A matching pair stays face up, a wrong pair turns back after 1 second, and finding all four pairs records your turn count. Works with Tab and Enter as well as taps. It lives in the Arcade and is not a Ritual game.
- **Ghost_Blocks.** On a Grimoire to-do, **Summon as ghost** opens Summon with the to-do's text as the title. Once saved, the to-do becomes a Ghost_Block showing the ghost, a live countdown and its haunt level, updated with the home view. Exorcise the ghost and the block is checked off as **Banished**. Delete the reminder and the block says "This ghost has moved on."

### How it works

- Vite 5 and vanilla JavaScript ES modules, with no framework and no runtime dependencies.
- All decisions are pure functions that take the current time (`now`) and a random `seed` as parameters: time stage, haunt level, snooze, sound and ambience planning, calendar grid, board columns, due groups and search, quick presets, recurrence, backup merge and replace, iCalendar text, overlay hiding, mini-game scoring and the Memory deal, Arcade best scores, page blocks, Ghost_Block state and the page tree, and data migration. The DOM, storage, audio and notifications are thin layers around them. Because of this split, the core is covered by unit tests and fast-check property tests, and the time-travel control works by shifting `now`.
- Sounds are planned in `src/sound.js` (which clip, how loud, at most once per stage) and played by `src/audio.js`. Browsers block audio until the first tap or key press, so the app shows "Tap anywhere to let the ghosts speak" and then plays only the latest cue that is still relevant.
- Hash routing (`#/calendar`, `#/board`, `#/pages`, ...) and one view module per screen.
- Deployed as a static site on Netlify (`npm run build`, publish `dist`), with a service worker for offline use.

### Honest limits

- Sounds and notifications only fire while the app (or installed PWA) is open. There is no background push.
- The operating system chooses the sound of system notifications. The haunted sounds play inside the app.
- For alerts while the app is closed, **Add to calendar** exports an `.ics` file and your calendar app raises the alarm.
- There are no accounts and no sync. Data is per browser; Export and Import move it between devices by hand.

### Built with

Kiro, JavaScript, Vite, Vitest, fast-check, Web Audio, Notifications API, Service Worker, Netlify.

### Third-party and pre-existing material

- Libraries: Vite, Vitest and fast-check (dev dependencies only).
- Audio: four CC0 clips from OpenGameArt.org. The exorcism chime and the Gentle mode chime are synthesized in the browser.
- Illustrations: seven images generated for this project with ImageGen. The prompts are in `CREDITS.md`.
- Fonts: Creepster and Inter (SIL Open Font License) from Google Fonts.
- Everything else was written during the submission period. See `CREDITS.md` and the MIT `LICENSE`.

---

## 2. How Kiro was used

### Spec-driven development

The refinement was built from one spec in `.kiro/specs/haunt-me-later-refinement/`:

- **`requirements.md`:** 24 requirements, each with a user story, a priority (P0 Must-have, P1 Should-have, P2 Stretch) and numbered EARS-style acceptance criteria, for example: "WHEN an Active_Reminder enters Time_Stage 1 (Restless), THE Sound_Engine SHALL play `hit-high.mp3`." A glossary pins down terms such as Haunt_Level, Time_Stage, Sound_Cue and Audio_Unlock, so the requirements, the code and the UI use the same names.
- **`design.md`:** the architecture, a module table (which pure module owns which logic), data model changes with migration, and **20 numbered correctness properties**. Each property names the acceptance criterion it validates.
- **`tasks.md`:** tasks in priority order (P0, then P1, then P2) with checkpoints that run `npm test` and `npm run build`. Each task lists the requirement numbers it covers, so finished work can be traced back to the spec.

Kiro then carried out the tasks one at a time. Every task had to leave `npm test` green, and the existing MVP tests in `tests/logic.test.js` had to keep passing.

**How it improved the process:** writing the priorities into the requirements made scope decisions explicit before any code existed. For example, the Calendar view and the sound cues are P0, the kanban Board and recurrence are P1, and the Memory game and Ghost_Blocks are P2, built only after every P0 and P1 task was done. Exact numbers in the acceptance criteria (the volume formula, the 800 ms spawn interval, at most 3 replays per due time) left nothing to guess, and the tests could check those numbers directly.

`[CONFIRM]` Add one concrete moment where the spec changed what Kiro built, or caught a misunderstanding early.

### Spec versus vibe coding

The MVP (features F1–F8 in `haunt-me-later-mvp.md`) came first, built from that plan document with more conversational, vibe-coding style prompting. The refinement then moved to the full spec workflow. Vibe coding was fast for the first look and feel: ghost artwork, animations and copy. The spec was better for features with many interacting rules, such as sound de-duplication, Audio_Unlock, Bargain versus Snooze, and Hide for 5 minutes. There, a missed edge case would make a ghost too loud, too quiet, or angry for the wrong reason.

`[CONFIRM]` Edit this paragraph so it matches how you actually built the MVP.

### Steering docs

`.kiro/steering/` holds three always-included files:

- **`product.md`:** purpose, audience and the tone rule "spooky, never cruel". Every scare needs a way out, and snoozing is the only action that adds anger. This kept generated copy playful instead of shaming.
- **`design-system.md`:** the color tokens, the font rules (Creepster for headings only), the 4.5:1 contrast rule, the 3-flashes-per-second limit, the two off-switches every animation needs (Gentle mode and `prefers-reduced-motion`), and the exact sound rules and volume formulas.
- **`tech.md`:** the stack, the file layout and the **pure-logic rule**: no DOM, `localStorage`, audio, `Date.now()` or `Math.random()` in logic modules, with time passed as `now` and randomness as a `seed`. It also sets the test conventions, including how each property test is tagged.

The pure-logic rule made the biggest difference. Because Kiro always passed `now` and `seed` explicitly, every new module was testable with fast-check as soon as it was written, and the demo time-travel control came almost for free.

### Agent hooks

`.kiro/hooks/` contains three hooks:

| Hook | Trigger | What it does |
|---|---|---|
| Run tests on save | Save of any file in `src/` or `tests/` | Runs `npm test`, so a broken property shows up right away |
| Accessibility check on UI save | Save of `src/style.css`, `src/main.js`, `src/views/**` or `index.html` | Asks Kiro to check text contrast (4.5:1), reduced-motion handling and flashing against `design-system.md`, and to propose fixes only |
| Update README features | Save of a `requirements.md` | Asks Kiro to bring the README feature list in line with the requirements |

The accessibility hook turned a rule that is easy to forget into an automatic review on every UI change.

`[CONFIRM]` Add one example of a problem a hook caught.

### Property-based testing

The design defines 20 correctness properties, and each one becomes exactly one fast-check test with at least 100 runs, tagged `Feature: haunt-me-later-refinement, Property N`. The generators produce only valid reminders, pages and times instead of filtering. Properties with tests in the repo when this file was written:

- **Property 1:** Migration keeps every MVP field unchanged (`tests/store.test.js`).
- **Properties 2 and 3:** A Replace import gives back exactly what was exported, and merging the same backup twice equals merging it once (`tests/backup.test.js`).
- **Property 4:** The next occurrence of a recurring reminder is always in the future and on the right daily, weekly or monthly step (`tests/recurrence.test.js`).
- **Property 5:** Titles and notes survive the trip into iCalendar text and back (`tests/ics.test.js`).
- **Properties 6, 7 and 8:** Due groups split the active list with nothing lost or doubled, filtering returns a subset and is idempotent, and quick presets are always in the future (`tests/due.test.js`).
- **Properties 9, 10 and 11:** Inserting and then deleting a block is a round trip, moving a block keeps every id, and the page tree never gets a loop or a dangling parent (`tests/pages.test.js`).
- **Property 12:** A Board move keeps the reminder count and changes only one reminder's progress (`tests/board.test.js`).
- **Properties 13 and 14:** The month grid has 42 Monday-first days, and each reminder lands in exactly one day cell (`tests/calendar.test.js`).
- **Properties 15 and 16:** Sound volume stays within 0–1 and never drops as anger rises, and each stage plays at most one cue per due time (`tests/sound.test.js`).
- **Property 17:** Hiding the overlay never changes the reminder (`tests/overlay.test.js`).
- **Properties 18 and 19:** The Banish score is never negative, each hit adds exactly 100, and the same seed gives the same spawn sequence; normalizing a typing incantation twice equals once, and a title always matches itself (`tests/games.test.js`).
- **Property 20:** For every seed, the Memory deck is a shuffle of the 8 cards with each ghost type exactly twice (`tests/games.test.js`).
- **MVP properties** (`tests/logic.test.js`): the time stage never decreases, a snooze adds exactly 1, the haunt level stays within 0–3, a snoozed due time is in the future, and Exorcise loses nothing.

All 20 properties are implemented. In total `npm test` runs 236 tests in 15 files. PBT was turned on for invariants (migration, calendar bucketing, volume bounds), round trips (blocks, backups, iCalendar text), idempotence (sound de-duplication, filters) and determinism (seeded mini games).

`[CONFIRM]` Did a property test catch a bug that unit tests missed? If so, name the counterexample here. If not, say so.

### Other Kiro features (entrant to fill in)

- `[CONFIRM]` **MCP:** which MCP servers you used (for example docs lookup or Netlify deploys) and what they made possible, or "not used".
- `[CONFIRM]` **Kiro powers:** which powers you used and what they bundled, or "not used".
- `[CONFIRM]` **Custom agents:** any custom agents you created or used, in which Kiro app, and their effect on the build, or "not used". The spec tasks were carried out by Kiro's built-in spec task sub-agents. Mention that only if you count it.
- `[CONFIRM]` **Kiro CLI / Web / Crew:** which of these you tried besides the IDE and how they differed, or "IDE only".

---

## 3. Demo video script (2:57)

Record on the live Netlify URL. Show a phone-width window (or a real phone) for the navigation shot and a desktop window for everything else. Before recording:

- Turn **Sound effects** and **Haunted music** on, set **Master volume** to 70–80, allow notifications, and tap once to unlock audio.
- Turn on **Ritual mode** and set **Ritual game** to **Typing exorcism**.
- Summon four or five filler ghosts spread over Today, Tomorrow and Later, so the home groups and the Board have something in them. Put one filler ghost in **Haunting** on the Board.
- Create one Grimoire page called "Coursework" to nest a page under.

Use only the app's own CC0 sounds and no other music. The pace is brisk: rehearse each shot once.

| Time | Shot | Voice-over / on screen |
|---|---|---|
| 0:00–0:08 | Black screen, the onboarding whisper "You said you'd do it later…", then the title card (`assets/haunt-me-later-cover.png`). | "Reminders are easy to ignore. Ghosts aren't." |
| 0:08–0:15 | A phone lock screen full of identical notifications being swiped away. | "Every reminder looks the same, so we swipe them away. Haunt Me Later is for students and chronic snoozers." |
| 0:15–0:35 | On Home press **`n`**. Type "DBMS assignment", pick Study, tap the **Tomorrow 9 am** quick button, then move the date one day later so the ghost starts Calm. Set **Repeat** to **Weekly**. The Calm Phantom Scholar floats in its due group with a ↻ marker. Type "dbms" in **Search** and tap the Study chip, then clear filters. Narrow to phone width for the **bottom navigation bar** and the URL hash changing. | "Every task is a ghost. Press N, pick a time, and it's summoned. Right now it's calm." |
| 0:35–0:58 | Settings → **Demo time travel**. Press +1 day: **Restless** (high hit). Press +1 hour a few times: **Furious** (ghost moan, shiver), the ambience swells, and a **system notification** arrives with the Phantom Scholar's line. Click it to open the reminder. Flash the **Master volume** slider. | "As the deadline closes in, every stage sounds scarier, and the music follows the angriest ghost." |
| 0:58–1:14 | Press +1 hour: the **Overdue overlay** takes over (bass hit then moan). **Haunt me later → Pick a time**, choose a time 20 minutes ahead, and show "Snoozed 1× — it remembers". Time travel past it, then press **Hide for 5 minutes**: the overlay closes and the card stays Overdue. | "Snoozing is the only thing that makes it angrier. Need a minute to actually work? Hide it. Nothing changes." |
| 1:14–1:28 | Bring the overlay back, press **Bargain**. Play the **Banish mini game** with taps and number keys 1–9. Win, and the deadline moves 10 minutes with no snooze counted. | "Or bargain with it. Win, and it grants ten more minutes. Once." |
| 1:28–1:41 | **Calendar**: ghosts colored by Haunt Level and a "+N more" day. Toggle **Show banished**. Back on the card, press **Add to calendar** and show the `.ics` file opening in the OS calendar. | "The calendar shows the crowded days. Add a ghost to your own calendar, and it finds you even with the app closed." |
| 1:41–1:49 | **Board**: drag a filler ghost from Summoned to Haunting, then move another card with **Move to** from the keyboard. | "The Board shows what's waiting, what's haunting you, and what you've banished this week." |
| 1:49–2:06 | **Pages (Grimoire)**: New page, pick an icon, type `# DBMS plan`, `[] ER diagram`, `---`. Move a block with Alt+ArrowDown. Use **Move under** to put it inside "Coursework"; show the tree and the **breadcrumb**. | "Notes and checklists live right next to the ghosts, nested as deep as you like." |
| 2:06–2:16 | On the "ER diagram" to-do press **Summon as ghost** and save: the block turns into a Ghost_Block with a ghost and a ticking countdown. Cut to Settings → **Haunted Arcade**, press **Play** on **Memory match**, find one pair, then Skip. | "Any to-do can become a ghost. And between hauntings, the Arcade keeps your best scores." |
| 2:16–2:32 | Back on Home press **Exorcise**. Ritual mode starts **Typing exorcism**: type "dbms assignment" as the letters light up, and the ghost dissolves. Next week's DBMS ghost rises at once, calm. Show the **Undo** toast, then the **Graveyard** tombstone and **Resurrect**. | "Speak its name to banish it. Next week's ghost is already waiting. One wrong tap? Undo." |
| 2:32–2:42 | Settings → **Backup**: press **Export**, then **Import** the same file and show the **Merge / Replace** choice (press Cancel). Turn **Gentle mode** on: same ghosts, no flicker, a soft chime instead of the moan. | "Your data stays on your device, and goes where you take it. Gentle mode keeps the theme without the scares." |
| 2:42–2:50 | A quick cut of `.kiro/` (specs, steering, hooks) and `npm test` passing (236 tests). | "Built spec-first with Kiro: steering, hooks and property tests." |
| 2:50–2:57 | Closing card with the live URL. | "Stop snoozing. Start banishing." |

The total is 2:57, under the 3-minute limit. Judges are not required to watch past 3:00. If a take runs long, cut the Board keyboard move, the Memory match pair and the Backup Import first.

---

## 4. Submission checklist (from §13 of `haunt-me-later-mvp.md`)

Status was checked against the repository when this file was written. Only items that can be verified in the repo are marked done.

| Item | Status | Evidence / what is left |
|---|---|---|
| Kiro credits requested (by Dec 1, noon PT) | ⬜ Not done | Can't be verified from the repo. Tick it if you already requested them. |
| Public GitHub repo with an **MIT LICENSE** that shows in the About section | ⬜ Not done | The MIT `LICENSE` file exists at the repo root, but the folder is not a git repository yet and has no GitHub remote. |
| `/.kiro` folder at the repo root with specs, steering and hooks, **not** in `.gitignore` | ✅ Done | `.kiro/specs/haunt-me-later-refinement/`, `.kiro/steering/` (3 files), `.kiro/hooks/` (3 hooks, each as `.json` and `.kiro.hook`). `.gitignore` lists only `node_modules` and `dist`. |
| All P0, P1 and P2 features built | ✅ Done | P1 features (Board, Typing exorcism, ambience, grouped home list, quick summoning, recurrence, backup, calendar export, nested pages) and P2 features (Memory match, Haunted Arcade in Settings, Ghost_Blocks) are in the README and section 1. |
| `npm test` passes | ✅ Done | 236 tests in 15 files, exit code 0, at the time of this update. Run it again before submitting. |
| Live Netlify URL that works on desktop and phone | ⬜ Not done | `netlify.toml` is ready (`npm run build`, publish `dist`). Deploying and testing on a phone are still to do. |
| Demo video under 3 minutes, **public on YouTube**, no copyrighted music | ⬜ Not done | The 2:57 script in section 3 covers every P0 and P1 feature, plus a short Ghost_Block and Arcade shot, and uses only the CC0 sounds listed in `CREDITS.md`. Recording and upload are still to do. |
| Devpost description covering the problem, features and how it works | ✅ Done (draft) | Section 1 of this file. It still has to be pasted into Devpost. |
| Kiro usage write-up covering spec, steering, hooks, PBT and MCP | 🟨 Partly done | Section 2 covers spec, steering, hooks, vibe coding and PBT. The MCP, powers, custom agents and CLI/Web/Crew lines are `[CONFIRM]`. |
| Category selected: **Costume Contest** | ⬜ Not done | Chosen in the Devpost form. |
| Optional bonuses: social post starting with `#KiroweenHackathon26`, blog post mentioning Kiroween 2026 | ⬜ Not done | Optional. Both must be published during the submission period. |
| Submitted before **Dec 4, 2:00 pm PT** | ⬜ Not done | |

Before the final submit, also run `npm test` and `npm run build`. Both must exit with code 0.

---

## 5. Steps only the entrant can do

1. **Create the public GitHub repository.** Run `git init`, commit everything including `/.kiro`, and push to a new **public** GitHub repo (GitLab and Bitbucket are not accepted). Check that GitHub detects the MIT license in the About section. Make sure `/.kiro` is not ignored.
2. **Deploy to Netlify.** Connect the GitHub repo in Netlify. `netlify.toml` already sets the build command (`npm run build`) and the publish folder (`dist`). Open the live URL on a desktop and on a phone, install it as a PWA, and try demo time travel.
3. **Record and upload the video to YouTube.** Follow section 3, keep it under 3 minutes, set it to **Public**, and paste the link into Devpost.
4. **Submit on Devpost.** At kiroween.devpost.com, paste sections 1 and 2, fill in every `[CONFIRM]` line, add the live, GitHub and YouTube links, select **Costume Contest** (and any bonus categories), and submit before **December 4, 2026, 2:00 pm PT**.
