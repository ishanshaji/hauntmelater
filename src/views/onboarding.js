// First-run onboarding threshold view and controller.
// Lazily loaded only when !settings.onboarded.

export function onboardingView({ brandHtml, gentle, reducedMotion }) {
  return `<main class="onboard">
    <img class="onboard-art" src="/art/threshold.jpg" alt="" fetchpriority="high">
    <div class="onboard-content">
      ${brandHtml}
      <h1 id="ob-title">You said you’d do it later…</h1>
      <p>Every reminder becomes a ghost. As the deadline gets closer, the haunting gets stronger.</p>
      <div class="ob-actions">
        <button class="btn primary" data-action="ob-start">Enter the house <span aria-hidden="true">→</span></button>
        ${'Notification' in window ? '<button class="btn ghosty" data-action="ob-notify">Allow notifications &amp; enter</button>' : ''}
        <label class="row"><span>Gentle mode <span class="dim">(no flicker or sound)</span></span>
          <input class="switch" type="checkbox" role="switch" id="ob-gentle"
            ${gentle ? 'checked' : ''} ${reducedMotion ? 'disabled' : ''}></label>
      </div>
    </div>
  </main>`;
}

export function createOnboardingController(ctx) {
  function handleAction(action) {
    if (action !== 'ob-start' && action !== 'ob-notify') return false;
    const gentleChoice = document.getElementById('ob-gentle');
    const settings = ctx.getSettings();
    if (gentleChoice && !gentleChoice.disabled) settings.gentleMode = gentleChoice.checked;
    settings.onboarded = true;
    ctx.persistSettings();
    ctx.rescheduleTick();
    const go = () => ctx.enterApp();
    if (action === 'ob-notify') ctx.askNotify().then(go);
    else go();
    return true;
  }

  return {
    render: () => onboardingView({
      brandHtml: ctx.brand(),
      gentle: ctx.gentle(),
      reducedMotion: ctx.isReducedMotion(),
    }),
    handleAction,
  };
}
