// Graveyard_View and controller (Requirement 4).
// Lazily loaded via graveyardLoader in src/main.js.

import '../styles/graveyard.css';
import { epitaph, graveyardStats, formatBanishedDate } from '../logic.js';
import { tombstoneSvg } from '../ghosts.js';
import { resurrectDraft } from '../undo.js';
import { esc } from './a11y.js';

function done(reminders) {
  return reminders
    .filter((r) => r.status === 'done')
    .sort((a, b) => new Date(b.completedAt) - new Date(a.completedAt));
}

export function graveyardView(reminders) {
  const list = done(reminders);
  const s = graveyardStats(reminders);
  return `<section class="scene graveyard-scene" aria-labelledby="view-title">
    <img class="scene-art" src="/art/graveyard.jpg" alt="">
    <div class="scene-copy"><h1 id="view-title" tabindex="-1">Graveyard</h1>
      <p>Where finished reminders rest.</p></div>
  </section>
  <section class="content-section" aria-labelledby="banished-title">
    <div class="section-heading"><h2 id="banished-title">Banished ghosts</h2></div>
    <dl class="stats">
      <div><dt>Banished</dt><dd>${s.banished}</dd></div>
      <div><dt>On time</dt><dd>${s.onTime}</dd></div>
      <div><dt>Longest snooze streak</dt><dd>${s.longestSnooze}</dd></div>
    </dl>
    ${list.length
      ? `<div class="tombs">${list.map((r) => `<article class="tomb">
          ${tombstoneSvg()}<h3>${esc(r.title)}</h3>
          <p class="dim">Banished on ${formatBanishedDate(r.completedAt)}</p>
          <p class="epitaph">${esc(epitaph(r.snoozeCount))}</p>
          <div class="tomb-actions">
            <button class="btn small" data-action="resurrect" data-id="${esc(r.id)}" aria-label="Resurrect ${esc(r.title)}">Resurrect</button>
            <button class="btn small danger" data-action="delete-tomb" data-id="${esc(r.id)}" aria-label="Delete ${esc(r.title)}">Delete</button>
          </div></article>`).join('')}</div>`
      : `<p class="empty">No tombstones yet. Exorcise a ghost and it will rest here.</p>`}
  </section>`;
}

export function createGraveyardController(ctx) {
  const { app } = ctx;

  function handleAction(action, _el, id) {
    switch (action) {
      case 'resurrect': {
        // Opens the Summon form for a NEW reminder pre-filled from the tombstone (4.3).
        const tomb = ctx.getReminders().find((r) => r.id === id && r.status === 'done');
        if (!tomb) return true;
        ctx.openSummonSheet({
          summonDraft: { ...resurrectDraft(tomb, ctx.now()), fromId: tomb.id },
        });
        return true;
      }
      case 'delete-tomb': {
        const tomb = ctx.getReminders().find((r) => r.id === id && r.status === 'done');
        if (!tomb || !confirm(`Delete the tombstone “${tomb.title}” for good?`)) return true;
        ctx.withUndo(`Deleted “${tomb.title}”.`, () => {
          ctx.setReminders(ctx.getReminders().filter((r) => r.id !== id));
          ctx.persist();
        });
        ctx.render();
        app.querySelector('#view-title')?.focus({ preventScroll: true });
        return true;
      }
      default:
        return false;
    }
  }

  return {
    render: () => graveyardView(ctx.getReminders()),
    handleAction,
  };
}
