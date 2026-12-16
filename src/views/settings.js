// Settings_View, Backup Import, Haunted Arcade launcher, and controller.
// Lazily loaded via settingsLoader in src/main.js.

import '../styles/settings.css';
import { ARCADE_GAMES, bestLabel, recordBest, normalizeBestScores } from '../arcade.js';
import { saveReminders, savePages, saveSettings, defaultSettings, migrate } from '../store.js';
import { sounds } from '../audio.js';
import { STAGE_CLIPS, cueVolume } from '../sound.js';
import { HOUR } from '../logic.js';
import { esc } from './a11y.js';

const MAX_BACKUP_BYTES = 10 * 1024 * 1024; // far above anything localStorage can hold

/** Imported settings over the defaults, with values the app depends on kept in range (1.6). */
function importedSettings(s) {
  const volume = Math.round(Number(s.masterVolume) / 10) * 10;
  return {
    ...defaultSettings,
    ...s,
    masterVolume: Number.isFinite(volume) ? Math.min(100, Math.max(0, volume)) : defaultSettings.masterVolume,
    ritualGame: s.ritualGame === 'typing' ? 'typing' : 'banish',
    bestScores: normalizeBestScores(s.bestScores),
    shortcutsOn: s.shortcutsOn !== false,
    onboarded: true, // the user is already inside the house
  };
}

export function createSettingsController(ctx) {
  const { app } = ctx;
  let importChoice = null; // { value, fileName } while the Merge / Replace dialog is open (1.4)
  let backupStatus = { text: '', error: false }; // last Export / Import message in Settings (1.3)

  /** Show an Export / Import message in the Settings live region without re-rendering (1.3). */
  function setBackupStatus(text, error = false) {
    backupStatus = { text, error };
    const el = app.querySelector('#backup-status');
    if (!el) return;
    el.classList.toggle('err', error);
    el.textContent = '';
    setTimeout(() => { el.textContent = text; }, 50); // clear first so a repeated message is read again
  }

  /** Read the chosen file, validate it, and open the Merge / Replace dialog. Nothing is stored here (1.2, 1.3). */
  async function readBackupFile(input) {
    const file = input.files?.[0];
    input.value = ''; // picking the same file again still fires change
    if (!file) return;
    if (file.size > MAX_BACKUP_BYTES) {
      setBackupStatus('This file is too large to be a Haunt Me Later backup. Nothing changed.', true);
      return;
    }
    let backupMod;
    try {
      backupMod = await ctx.backupLoader.load();
    } catch {
      setBackupStatus("Couldn't load backup tools while offline. Reconnect and try again.", true);
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => setBackupStatus("Couldn't read that file. Nothing changed.", true);
    reader.onload = () => {
      const result = backupMod.validateBackup(String(reader.result ?? ''));
      if (!result.ok) {
        setBackupStatus(`Import failed: ${result.error} Nothing changed.`, true);
        return;
      }
      backupStatus = { text: '', error: false };
      importChoice = { value: result.value, fileName: file.name };
      ctx.renderSheet();
    };
    reader.readAsText(file);
  }

  function focusImport() {
    if (!app.querySelector('.overlay')) app.querySelector('#backup-file')?.focus({ preventScroll: true });
  }

  function cancelImport() {
    importChoice = null;
    ctx.renderSheet();
    focusImport();
    setBackupStatus('Import cancelled. Nothing changed.');
  }

  /** Write the chosen import: Merge keeps stored copies and settings (1.5); Replace swaps everything (1.6). */
  async function applyImport(mode) {
    if (!importChoice) return;
    let backupMod;
    try {
      backupMod = await ctx.backupLoader.load();
    } catch {
      setBackupStatus("Couldn't load backup tools while offline. Reconnect and try again.", true);
      return;
    }
    if (!importChoice) return;
    const incoming = importChoice.value;
    const currentReminders = ctx.getReminders();
    const currentPages = ctx.getPages();
    const before = { reminders: currentReminders.length, pages: currentPages.length };
    importChoice = null;
    ctx.cancelPageSave(); // the writes below cover pages
    ctx.dismissUndo(); // an older Undo would silently revert the import
    let nextReminders;
    let nextPages;
    let nextSettings = ctx.getSettings();
    let message;
    if (mode === 'replace') {
      const next = backupMod.importReplace(incoming);
      nextReminders = migrate(next.reminders).list;
      nextPages = next.pages;
      nextSettings = importedSettings(next.settings);
      ctx.setReminders(nextReminders);
      ctx.setPages(nextPages);
      ctx.setSettings(nextSettings);
      ctx.resetTransientState();
      message = `The backup rises. ${nextReminders.length} ${nextReminders.length === 1 ? 'ghost' : 'ghosts'} restored.`;
    } else {
      const next = backupMod.importMerge(
        { reminders: currentReminders, pages: currentPages },
        { reminders: migrate(incoming.reminders).list, pages: incoming.pages },
      );
      nextReminders = next.reminders;
      nextPages = next.pages;
      ctx.setReminders(nextReminders);
      ctx.setPages(nextPages);
      const added = nextReminders.length - before.reminders + nextPages.length - before.pages;
      message = added ? `${added} new ${added === 1 ? 'spirit creeps' : 'spirits creep'} in. Yours stay put.`
        : 'Every ghost in that file already haunts you.';
    }
    // Save all three, then show the banner once if any write failed (7.6).
    const saved = [saveReminders(nextReminders), savePages(nextPages), mode === 'replace' ? saveSettings(nextSettings) : true];
    ctx.checked(saved.every(Boolean));
    ctx.syncOpenPage();
    ctx.render(); // re-applies Gentle_Mode, sound and volume from the imported settings
    focusImport();
    ctx.showToast(message);
  }

  /** Settings "Test sound": the Time_Stage 3 cue at full haunt and the current Master_Volume (17.7). */
  function testSound() {
    // The engine swaps this for the soft chime while Gentle_Mode is on (17.6).
    sounds.playCue({ clips: [...STAGE_CLIPS[3]], volume: cueVolume(3, 3, ctx.getSettings().masterVolume) });
  }

  /**
   * Haunted_Arcade practice game (23.1). Uses practice thresholds and never touches a reminder.
   * A practice win that beats the stored best is saved to settings.bestScores and announced.
   */
  async function runArcadeGame(game) {
    if (ctx.getGaming() || ctx.getExorcising()) return;
    ctx.setGaming(true);
    let outcome = { result: 'skip', score: 0 };
    let gamesMod;
    try {
      try {
        gamesMod = await ctx.gamesLoader.load();
      } catch {
        ctx.showToast("Couldn't load the mini-game while offline. Reconnect and try again.");
        return;
      }
      if (!ARCADE_GAMES.some((g) => g.id === game)) return;
      const opts = { gentle: ctx.gentle(), sound: ctx.gameSound };
      const play = game === 'typing'
        ? gamesMod.playTyping({ ...opts, practice: true, heading: 'Practice the incantation' })
        : game === 'memory'
          ? gamesMod.playMemory({ ...opts, seed: Date.now(), title: 'Match the ghosts' })
          : gamesMod.playBanish({ ...opts, practice: true, seed: Date.now(), title: 'Banish practice', shortcutsOn: ctx.getSettings().shortcutsOn });
      app.inert = true; // after the dialog took focus, so the Play button is remembered as opener
      outcome = await play;
    } finally {
      app.inert = false;
      ctx.setGaming(false);
    }
    let isNew = false;
    if (outcome.result === 'win') {
      const settings = ctx.getSettings();
      const next = recordBest(settings.bestScores, game, outcome.score);
      isNew = next.isNew;
      if (isNew) {
        ctx.setSettings({ ...settings, bestScores: next.bestScores });
        ctx.persistSettings();
      }
    }
    ctx.settleAfterGame(`#arcade-play-${game}`);
    if (isNew) {
      const unit = ARCADE_GAMES.find((g) => g.id === game).unit;
      ctx.announce(`New best! ${outcome.score} ${game === 'memory' && outcome.score === 1 ? 'turn' : unit}.`);
    }
  }

  function settingsView() {
    const settings = ctx.getSettings();
    const perm = 'Notification' in window ? Notification.permission : 'unsupported';
    return `<div class="settings">
      <h1 id="view-title" tabindex="-1">Settings</h1>
      <section class="setting-group" aria-labelledby="preferences-title">
        <h2 id="preferences-title">Appearance &amp; alerts</h2>
        <div class="setting-panel">
          <label class="row"><span><strong>Gentle mode</strong><br><span class="dim">No flicker or jump scares. Sounds become a soft chime. ${ctx.isReducedMotion() ? 'Your device asks for reduced motion, so it is on.' : ''}</span></span>
            ${ctx.settingSwitch('gentleMode')}</label>
          <label class="row"><span><strong>Sound effects</strong></span>
            ${ctx.settingSwitch('soundOn')}</label>
          <div class="row volume-row">
            <label for="master-volume"><strong>Master volume</strong>
              <output id="master-volume-value" for="master-volume">${settings.masterVolume}%</output></label>
            <input id="master-volume" type="range" min="0" max="100" step="10" value="${settings.masterVolume}" data-volume>
            <button class="btn small" data-action="test-sound">Test sound</button>
          </div>
          <label class="row"><span><strong>Ritual mode</strong><br><span class="dim">Play a quick game before a ghost is exorcised. Win or skip to finish it.</span></span>
            ${ctx.settingSwitch('ritualMode')}</label>
          <div class="row" role="radiogroup" aria-labelledby="ritual-game-label" aria-describedby="ritual-game-hint">
            <span><strong id="ritual-game-label">Ritual game</strong><br><span id="ritual-game-hint" class="dim">Played when Ritual mode is on. Bargains always use Banish.</span></span>
            <span class="choice-group">
              ${[['banish', 'Banish'], ['typing', 'Typing exorcism']].map(([value, label]) => `
                <label class="choice"><input type="radio" name="ritual-game" value="${value}" data-ritual-game
                  ${(settings.ritualGame === 'typing' ? 'typing' : 'banish') === value ? 'checked' : ''}> ${label}</label>`).join('')}
            </span>
          </div>
          <label class="row"><span><strong>Haunted music</strong><br><span class="dim">Looping ambience. Off in Gentle mode.</span></span>
            ${ctx.settingSwitch('musicOn')}</label>
          <label class="row"><span><strong>Single-key shortcuts</strong><br><span class="dim">Press n to summon a ghost, or 1 to 9 in Banish.</span></span>
            ${ctx.settingSwitch('shortcutsOn')}</label>
          <div class="row"><span><strong>Notifications</strong><br><span class="dim">Status: ${perm}. They fire while the app is open.</span><br><span class="dim">Closed the app? Add a ghost to your calendar and it still finds you.</span></span>
            ${perm === 'default' ? '<button class="btn small" data-action="ask-notify">Allow</button>' : ''}</div>
          <label class="row"><span><strong>Keep undo notices open</strong><br><span class="dim">Undo notices stay on screen until you choose Undo, Dismiss, or press Escape.</span></span>
            ${ctx.settingSwitch('keepUndoOpen')}</label>
        </div>
      </section>
      <section class="setting-group" aria-labelledby="arcade-title">
        <h2 id="arcade-title">Haunted Arcade</h2>
        <div class="setting-panel">
          <p class="row arcade-intro dim">Practice games. No ghost is harmed, and no reminder changes.</p>
          ${ARCADE_GAMES.map((g) => `
          <div class="row arcade-row"><span><strong>${esc(g.name)}</strong><br><span class="dim">${esc(g.blurb)}</span><br>
            <span class="arcade-best" id="arcade-best-${g.id}">${esc(bestLabel(g.id, settings.bestScores))}</span></span>
            <button type="button" class="btn small" id="arcade-play-${g.id}" data-action="arcade-play" data-game="${g.id}"
              aria-label="Play ${esc(g.name)}" aria-describedby="arcade-best-${g.id}">Play</button></div>`).join('')}
        </div>
      </section>
      <section class="setting-group" aria-labelledby="data-title">
        <h2 id="data-title">Local data</h2>
        <div class="setting-panel">
          <div class="row"><span><strong>Demo time travel</strong><br><span class="dim">Skip the clock forward to watch ghosts escalate. Offset: ${Math.round(ctx.getTimeOffset() / 60000)} min.</span></span></div>
          <div class="tt">
            <button class="btn small" data-action="tt" data-ms="${10 * 60000}">+10 min</button>
            <button class="btn small" data-action="tt" data-ms="${HOUR}">+1 hour</button>
            <button class="btn small" data-action="tt" data-ms="${12 * HOUR}">+12 hours</button>
            <button class="btn small" data-action="tt" data-ms="${24 * HOUR}">+1 day</button>
            <button class="btn small ghosty" data-action="tt" data-ms="0">Reset</button>
          </div>
          <div class="row backup-row"><span><strong>Backup</strong><br><span class="dim" id="backup-hint">Save every ghost, page and setting to a file, or bring a backup back.</span></span>
            <span class="backup-actions">
              <button class="btn small" data-action="export-backup">Export</button>
              <label class="btn small file-btn">Import<input id="backup-file" class="file-input" type="file"
                accept=".json,application/json" aria-describedby="backup-hint backup-status" data-backup-file></label>
            </span></div>
          <p id="backup-status" class="backup-status${backupStatus.error ? ' err' : ''}" role="status" aria-live="polite">${esc(backupStatus.text)}</p>
          <div class="row"><span><strong>Clear all data</strong><br><span class="dim">Deletes every ghost, tombstone and setting.</span></span>
            <button class="btn small danger" data-action="clear">Clear</button></div>
        </div>
      </section>
    </div>`;
  }

  /** Merge or Replace choice for a validated Backup_File, asked before anything is written (1.4). */
  function importDialog() {
    if (!importChoice) return '';
    const { value, fileName } = importChoice;
    const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
    return `<div class="scrim" data-action="import-cancel"></div>
    <div class="sheet import-dialog" role="dialog" aria-modal="true" aria-labelledby="import-title" aria-describedby="import-desc">
      <h2 id="import-title">Let these ghosts in?</h2>
      <div id="import-desc">
        <p><strong class="import-file">${esc(fileName)}</strong> holds ${count(value.reminders.length, 'reminder', 'reminders')}
          and ${count(value.pages.length, 'page', 'pages')}.</p>
        <p class="dim"><strong>Merge</strong> adds the ones you don't have and keeps your copies and settings.
          <strong>Replace</strong> swaps all your reminders, pages and settings for the file's.</p>
      </div>
      <div class="form-actions">
        <button type="button" class="btn danger" data-action="import-apply" data-mode="replace">Replace</button>
        <button type="button" class="btn ghosty" data-action="import-cancel">Cancel</button>
        <button type="button" class="btn primary" data-action="import-apply" data-mode="merge">Merge</button>
      </div>
    </div>`;
  }

  // Master_Volume slider: apply while dragging, save when released (17.7).
  app.addEventListener('input', (e) => {
    if (!e.target.matches?.('[data-volume]')) return;
    const value = Math.min(100, Math.max(0, Math.round(Number(e.target.value) / 10) * 10));
    if (!Number.isFinite(value)) return;
    ctx.getSettings().masterVolume = value;
    ctx.configureSound();
    ctx.updateAmbience(); // ambience follows the slider immediately (18.1)
    const out = app.querySelector('#master-volume-value');
    if (out) out.textContent = `${value}%`;
  });

  app.addEventListener('change', (e) => {
    if (e.target.matches?.('[data-backup-file]')) {
      readBackupFile(e.target);
      return;
    }
    if (e.target.matches?.('[data-volume]')) {
      ctx.persistSettings();
      return;
    }
    if (e.target.matches?.('[data-ritual-game]')) { // 21.5: Ritual_Mode game choice
      if (!e.target.checked) return;
      ctx.getSettings().ritualGame = e.target.value === 'typing' ? 'typing' : 'banish';
      ctx.persistSettings();
    }
  });

  function handleAction(action, el) {
    switch (action) {
      case 'ask-notify':
        ctx.askNotify().then(() => ctx.render());
        return true;
      case 'test-sound':
        testSound();
        return true;
      case 'arcade-play':
        runArcadeGame(el.dataset.game);
        return true;
      case 'export-backup':
        ctx.exportBackup().then((ok) => {
          if (ok) setBackupStatus('Backup downloaded. Keep it somewhere the ghosts can find it.');
        });
        return true;
      case 'import-apply':
        applyImport(el.dataset.mode === 'replace' ? 'replace' : 'merge');
        return true;
      case 'import-cancel':
        cancelImport();
        return true;
      case 'tt':
        ctx.setTimeOffset(el.dataset.ms === '0' ? 0 : ctx.getTimeOffset() + Number(el.dataset.ms));
        ctx.render();
        ctx.tick();
        ctx.rescheduleTick();
        return true;
      case 'clear':
        if (confirm('Clear all ghosts, tombstones and settings?')) {
          importChoice = null;
          backupStatus = { text: '', error: false };
          ctx.clearAllData();
        }
        return true;
      default:
        return false;
    }
  }

  function reset() {
    importChoice = null;
    backupStatus = { text: '', error: false };
  }

  return {
    render: settingsView,
    renderDialog: importDialog,
    hasImportDialog: () => Boolean(importChoice),
    cancelImport,
    setBackupStatus,
    handleAction,
    reset,
  };
}
