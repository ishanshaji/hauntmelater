// Pure Home view template helpers. Returns HTML strings; main.js owns state and events.

import { ghostPortrait } from '../ghosts.js';
import { esc, srOnly } from './a11y.js';

/** Renders the Home ghost type gallery buttons with visible text leading the accessible name. */
export function ghostGallery(types) {
  return Object.entries(types).map(([type, t]) => `<button type="button" class="gallery-card" data-action="new" data-type="${esc(type)}">
        <span class="gallery-art">${ghostPortrait(type, { sizes: '(max-width: 540px) 46vw, (max-width: 775px) 23vw, (max-width: 1320px) 19vw, 295px' })}</span>
        <span class="gallery-caption"><span><small>${esc(t.label)}</small> <strong>${esc(t.ghost)}</strong>${srOnly(', summon ghost')}</span>
          <span class="gallery-arrow" aria-hidden="true">→</span></span>
      </button>`).join('');
}
