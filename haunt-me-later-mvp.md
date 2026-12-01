# 👻 Haunt Me Later: MVP Plan

**Hackathon:** Kiroween 2026 · **Category:** Costume Contest
**Deadline:** Dec 4, 2026, 2:00 pm PT · **Kiro credit request:** by Dec 1, 12:00 pm PT

---

## 1. One-liner

*Reminders are easy to ignore. Ghosts aren't.*
Haunt Me Later is a reminder app where every task is a ghost. The closer the deadline, and the more you snooze, the scarier it gets, until you finish the task and exorcise it.

## 2. The problem

- Normal reminder notifications all look the same, so people swipe them away without thinking.
- Students especially snooze assignments, bills and medicine reminders until it's too late.
- Most apps make urgency *visible* (red text) but never make it *felt*.

**Solution:** turn urgency into an emotion. A ghost that grows and creeps closer as the deadline nears makes procrastination harder to ignore, and banishing it is satisfying.

**Who it's for:** students and anyone who chronically snoozes reminders.

## 3. Core concept

| Real-world thing | In the app |
|---|---|
| Reminder | A ghost |
| Deadline approaching | The ghost escalates (Calm → Restless → Furious → Overdue) |
| Snooze | "Haunt me later": works, but the ghost gets angrier |
| Marking done | Exorcism: a banishing animation |
| Completed tasks | Graveyard: one tombstone per finished task |

## 4. MVP features (must ship)

### F1. Create a reminder ("Summon a ghost")
- Fields: **title** (required, 1–80 chars), **due date and time** (required, in the future), **type** (Study / Health / Money / Other), optional **note**.
- Each type has its own ghost:
  - 📚 Study → **Phantom Scholar**
  - 💊 Health → **Plague Doctor**
  - 💸 Money → **Debt Wraith**
  - 👻 Other → **Wandering Spirit**
- You can edit or delete a reminder while it is active.

### F2. Haunt stages (time-based escalation)
The app recomputes every reminder's stage every 30 seconds and whenever the app is opened.

| Stage | When | Look and feel |
|---|---|---|
| 0 · Calm | More than 24h until due | Small, faint ghost; slow float |
| 1 · Restless | 24h or less | Bigger, more opaque, drifts and sways |
| 2 · Furious | 1h or less | Large, red eyes, card flickers, whisper sound when the app is open |
| 3 · Overdue | Past due | Full-screen haunting overlay until you act (Exorcise or Snooze) |

### F3. Snooze ("Haunt me later")
- Options: **+10 min**, **+1 hour**, **Tomorrow 9:00 am**.
- Each snooze moves the due time and adds **+1 anger**.
- **Haunt level = time stage + anger**, capped at 3. Snoozing pushes the deadline back but the ghost stays scary, so you can't snooze your way to a calm ghost.
- The card shows how many times it was snoozed ("Snoozed 3× — it remembers").

### F4. Notifications
- The app asks for browser notification permission during onboarding.
- It sends a notification when a reminder enters **Furious** and when it becomes **Overdue**, with a creepy line per ghost type (for example, Debt Wraith: *"The bill collector doesn't knock twice…"*).
- **MVP limitation (be honest in the write-up):** notifications fire while the app or installed PWA is open or running. True background push is a stretch goal (see §9).

### F5. Exorcise (complete a task)
- An **Exorcise** button plays a 1–2 second banishing animation: the ghost dissolves into light with a sound.
- The reminder moves to the Graveyard with its completion time and snooze count.

### F6. Graveyard
- A grid of tombstones, one per completed task: title, "Banished on <date>", and an epitaph based on snoozes:
  - 0 snoozes: *"Banished on time. Rest easy."*
  - 1–2 snoozes: *"It lingered, but you prevailed."*
  - 3 or more: *"Snoozed ×N. It almost had you."*
- Simple stats: total banished, banished on time, and longest snooze streak.

### F7. Gentle mode (accessibility)
- A toggle that keeps the theme but removes flicker, jump scares and sound.
- It switches on automatically when the OS asks for reduced motion (`prefers-reduced-motion`).
- Flicker effects never exceed 3 flashes per second (WCAG 2.3.1).
- All text keeps at least 4.5:1 contrast, even on dark, foggy backgrounds.

### F8. Installable and works on phones
- PWA manifest and service worker, so it can be installed on a home screen and the app shell works offline.
- Responsive from 360px phones to desktop.

## 5. Screens

1. **Onboarding (first visit only):** dark screen, whisper text *"You said you'd do it later…"*, then buttons to allow notifications and to choose Gentle mode.
2. **Haunted House (home):** list of active ghosts sorted by due time; each card shows the ghost, title, countdown, stage and snooze count. A floating **＋ Summon** button.
3. **Summon sheet:** the create/edit form.
4. **Overdue overlay:** full-screen ghost, task title, and two big buttons: **Exorcise** and **Haunt me later**.
5. **Graveyard:** tombstones and stats.
6. **Settings:** Gentle mode, sound on/off, notification permission status, clear all data.

## 6. Data model (stored in `localStorage`)

```json
{
  "id": "uuid",
  "title": "DBMS assignment",
  "note": "Chapter 4 questions",
  "type": "study",
  "dueAt": "2026-12-02T18:00:00.000Z",
  "createdAt": "2026-11-30T10:00:00.000Z",
  "snoozeCount": 2,
  "status": "active",
  "completedAt": null,
  "notifiedStages": [2]
}
```

- `type` is one of `study | health | money | other`.
- `status` is one of `active | done`.
- `notifiedStages` prevents duplicate notifications for the same stage.
- Settings are stored separately: `{ gentleMode, soundOn, onboarded }`.

## 7. Core logic (pure functions that are easy to test)

```
timeStage(dueAt, now):
  msLeft = dueAt - now
  if msLeft < 0          → 3 (Overdue)
  if msLeft <= 1 hour    → 2 (Furious)
  if msLeft <= 24 hours  → 1 (Restless)
  else                   → 0 (Calm)

hauntLevel(reminder, now) = min(3, timeStage(reminder.dueAt, now) + reminder.snoozeCount)
```

Caveat: an Overdue ghost already at level 3 can still be snoozed. Its due time moves forward and its time stage drops, but anger keeps the haunt level up.

```
snooze(reminder, option, now):
  dueAt = now + 10 min | now + 1 hour | tomorrow 09:00 local
  snoozeCount = snoozeCount + 1
  notifiedStages = []   (so new warnings fire for the new due time)
```

## 8. Tech stack

| Part | Choice | Why |
|---|---|---|
| Frontend | Vanilla JS + Vite (or React + Vite) | Fast to build, no backend needed |
| Styling | CSS with custom properties, CSS animations, SVG ghosts | Smooth effects with no heavy libraries |
| Storage | `localStorage` | Works offline, no login, judges can test instantly |
| Notifications | Notification API + service worker | Built into the browser |
| Sound | Short royalty-free or self-recorded clips | Avoids copyright problems |
| Testing | Vitest + fast-check | Unit tests and property-based tests |
| Hosting | Netlify | Free, simple deploys |
| License | MIT | Required open source license |

**Fonts:** "Creepster" for headings only, "Inter" for body text, which keeps text readable.
**Colors:** background `#0b0a10`, fog `#1c1a26`, ghost `#e8e6f0`, ectoplasm green `#7CFFB2`, blood red `#ff3b4a` (warnings only).

## 9. Out of scope (stretch goals, only if time is left)

- Real background push notifications (Netlify scheduled function + Web Push + Supabase).
- AI-written creepy messages for each task.
- Ghost voice whispers through text-to-speech.
- Recurring reminders.
- Accounts and syncing across devices.
- Sharing your graveyard as an image.

## 10. How Kiro is used (for the write-up and the `/.kiro` folder)

**Spec (`.kiro/specs/haunt-me-later/`)**
- `requirements.md`: features F1–F8 written as user stories with EARS-style acceptance criteria. For example: *"WHEN a reminder's due time is 1 hour or less away THEN the system SHALL display it at the Furious stage."*
- `design.md`: architecture, data model, stage logic and screens.
- `tasks.md`: build steps that Kiro implements one by one.

**Steering (`.kiro/steering/`)**
- `product.md`: what the app is, who it's for, and the tone (spooky, never cruel).
- `design-system.md`: colors, fonts, animation rules, Gentle mode rules, and the 4.5:1 contrast rule.
- `tech.md`: stack, file structure, "keep logic in pure functions", and test conventions.

**Hooks (`.kiro/hooks/`)**
- On save of any logic file → run unit and property tests.
- On change to a CSS or UI file → check contrast and reduced-motion support.
- On change to `requirements.md` → update the README feature list.

**Property-based tests (fast-check)**
1. As time moves forward, a reminder's time stage never decreases.
2. Snoozing always increases `snoozeCount` by exactly 1.
3. Haunt level is always between 0 and 3.
4. After any snooze, the new due time is later than "now".
5. Exorcising moves the reminder out of the active list and into the Graveyard with nothing lost.

**MCP (optional):** use an MCP server for docs lookup or Netlify deploys, and describe it in the write-up.

## 11. Build timeline

| Day | Goals |
|---|---|
| **Sun Nov 29** | Request Kiro credits. Register on Devpost. Create the repo with an MIT license. Write the steering docs and spec in Kiro. |
| **Mon Nov 30** | Data model, stage and snooze logic, and tests (unit + property). Summon form and home list. |
| **Tue Dec 1** | Ghost SVGs and the 4 stage animations. Overdue overlay. Snooze and Exorcise. *(Kiro credit form closes at noon PT.)* |
| **Wed Dec 2** | Notifications, Graveyard, Gentle mode, sounds, PWA install. |
| **Thu Dec 3** | Polish and fix bugs, test on a phone, deploy to Netlify, record and upload the video, write the Devpost text. |
| **Fri Dec 4** | Final checks and **submit before 2:00 pm PT**. |

## 12. Demo video script (under 3 minutes)

| Time | Shot |
|---|---|
| 0:00–0:15 | Black screen. Whisper: *"You said you'd do it later…"* [Title card](assets/haunt-me-later-cover.png). |
| 0:15–0:35 | The problem: notifications we swipe away without thinking. |
| 0:35–1:00 | Summon a ghost: create a DBMS assignment reminder. |
| 1:00–1:40 | Time-skip demo (a debug button speeds up time): the ghost goes Calm → Restless → Furious, then a notification fires. |
| 1:40–2:05 | Overdue overlay. Hit "Haunt me later" and show it get angrier. |
| 2:05–2:25 | Exorcise it with the banishing animation, then show the Graveyard. |
| 2:25–2:45 | Gentle mode and a quick look at Kiro: spec, steering, hooks, tests. |
| 2:45–2:55 | Closing: *"Stop snoozing. Start banishing."* plus the live link. |

Tip: add a hidden **time-travel** debug control, which makes the demo fast and lets judges test escalation without waiting hours.

## 13. Submission checklist

- [ ] Kiro credits requested (by Dec 1, noon PT)
- [ ] Public GitHub repo with an **MIT LICENSE** that shows in the About section
- [ ] `/.kiro` folder at the repo root with specs, steering and hooks, and **not** listed in `.gitignore`
- [ ] Live Netlify URL that works on desktop and phone
- [ ] Demo video under 3 minutes, **public on YouTube**, no copyrighted music
- [ ] Devpost description covering the problem, features and how it works
- [ ] Kiro usage write-up covering spec, steering, hooks, PBT and MCP
- [ ] Category selected: **Costume Contest**
- [ ] Optional bonuses: a social post that starts with `#KiroweenHackathon26`, and a blog post that mentions Kiroween 2026
- [ ] Submitted before **Dec 4, 2:00 pm PT**
