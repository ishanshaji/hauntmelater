---
inclusion: always
---

# Product: Haunt Me Later

## Purpose

Haunt Me Later is a reminder app where every task is a ghost. As the deadline nears, and each time the user snoozes, the ghost escalates (Calm → Restless → Furious → Overdue). Finishing the task Exorcises the ghost and leaves a tombstone in the Graveyard.

Pitch: *Reminders are easy to ignore. Ghosts aren't.*

The problem: ordinary notifications all look alike, so people swipe them away. The app makes urgency something you feel instead of red text you skim.

## Audience

- Students juggling assignments, bills and medicine.
- Anyone who chronically snoozes reminders.
- Hackathon judges (Kiroween 2026, Costume Contest category) who need to see escalation within a few minutes. Demo time travel in Settings exists for them.

## Scope

- Local-first PWA. All data lives in `localStorage` under `hml.*` keys. No accounts, sync, server push, AI text or text-to-speech.
- Baseline: MVP features F1–F8 in `haunt-me-later-mvp.md`.
- Refinement: `.kiro/specs/haunt-me-later-refinement/` (requirements, design, tasks). Build in priority order: P0, then P1 in the listed order, then P2 only if time remains.
- Be honest about limits: sounds and notifications play only while the app is open, and the OS chooses the sound of system notifications. Calendar export covers alerts while the app is closed.

## Tone: spooky, never cruel

- The ghosts nag, tease and grow louder. They never shame, insult or threaten the user.
- Copy is short, playful and gothic: "Snoozed 3× — it remembers", "The ghost refuses your bargain.", "This ghost has moved on."
- Every scare has a way out: Snooze, Exorcise, Hide for 5 minutes, Skip on mini games, Undo for destructive actions.
- Gentle_Mode keeps the theme while removing flicker, jump scares and horror sounds. It turns on automatically when the OS requests reduced motion.
- Snoozing is the only action that adds anger. Editing, rescheduling in the calendar and hiding the overlay never punish the user.
- Domain names used in the UI and code: Summon (create), Exorcise (complete), Graveyard (done list), Tombstone, Grimoire (pages), Board columns Summoned / Haunting / Banished, Haunted Arcade (mini games).
