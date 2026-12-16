// Shared accessible dialog focus-trap and disclosure helpers (WCAG 2.1.1, 2.1.2, 2.4.3, 4.1.2).

export const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

function isDisabled(el) {
  if (el.disabled) return true;
  if (typeof el.matches === 'function') {
    try {
      if (el.matches(':disabled')) return true;
    } catch { /* ignore unsupported pseudo-class in minimal stubs */ }
  }
  return Boolean(el.closest?.('fieldset[disabled]'));
}

function isHiddenOrInert(el) {
  if (el.hidden || el.inert) return true;
  if (el.closest?.('[hidden], [inert]')) return true;
  const view = el.ownerDocument?.defaultView;
  if (view?.getComputedStyle) {
    const style = view.getComputedStyle(el);
    if (style && (style.display === 'none' || style.visibility === 'hidden')) return true;
  }
  if (typeof el.getClientRects === 'function' && el.getClientRects().length === 0) return true;
  return false;
}

function hasNegativeTabIndex(el) {
  const attr = el.getAttribute?.('tabindex');
  if (attr === null || attr === undefined || attr === '') return false;
  return Number(attr) < 0;
}

function radioGroupKey(el, root) {
  return { scope: el.form || root, name: el.name };
}

/**
 * Returns visible, enabled, tabbable elements inside `root` in DOM order,
 * excluding hidden, inert, or zero-rect elements and collapsing radio groups
 * to their single tabbable representative (WCAG G59).
 *
 * @param {ParentNode | null} root
 * @returns {HTMLElement[]}
 */
export function getFocusableElements(root) {
  if (!root || typeof root.querySelectorAll !== 'function') return [];
  const doc = root.ownerDocument || (typeof document !== 'undefined' ? document : null);
  const active = doc?.activeElement ?? null;
  const candidates = [...root.querySelectorAll(FOCUSABLE_SELECTOR)].filter(
    (el) => !isDisabled(el) && !hasNegativeTabIndex(el) && !isHiddenOrInert(el),
  );

  // Group named radio inputs by (form || root, name) so each group has one tab stop.
  const radioGroups = new Map();
  for (const el of candidates) {
    if (el.tagName?.toUpperCase() !== 'INPUT' || el.type !== 'radio' || !el.name) continue;
    const { scope, name } = radioGroupKey(el, root);
    let byName = radioGroups.get(scope);
    if (!byName) {
      byName = new Map();
      radioGroups.set(scope, byName);
    }
    let group = byName.get(name);
    if (!group) {
      group = [];
      byName.set(name, group);
    }
    group.push(el);
  }

  const chosenRadios = new Set();
  for (const byName of radioGroups.values()) {
    for (const group of byName.values()) {
      const pick = group.find((r) => r.checked) ?? group.find((r) => r === active) ?? group[0];
      if (pick) chosenRadios.add(pick);
    }
  }

  return candidates.filter((el) => {
    if (el.tagName?.toUpperCase() === 'INPUT' && el.type === 'radio' && el.name) {
      return chosenRadios.has(el);
    }
    return true;
  });
}

/**
 * Keeps Tab and Shift+Tab focus cycling inside `root`.
 * Returns `true` if the keydown event was intercepted and handled.
 *
 * @param {KeyboardEvent} event
 * @param {HTMLElement | null} root
 * @returns {boolean}
 */
export function trapFocusKeydown(event, root) {
  if (!event || event.key !== 'Tab' || !root) return false;
  const items = getFocusableElements(root);
  if (!items.length) {
    event.preventDefault();
    return true;
  }
  const first = items[0];
  const last = items[items.length - 1];
  const doc = root.ownerDocument || (typeof document !== 'undefined' ? document : null);
  const active = doc?.activeElement ?? null;
  const inside = typeof root.contains === 'function' ? root.contains(active) : false;

  if (event.shiftKey) {
    if (!inside || active === first || active === root) {
      event.preventDefault();
      last.focus();
      return true;
    }
  } else if (!inside || active === last || active === root) {
    event.preventDefault();
    first.focus();
    return true;
  }
  return false;
}

function resolveControlledPanel(trigger, root) {
  const id = trigger?.getAttribute?.('aria-controls');
  if (!id) return null;
  const doc = trigger.ownerDocument || root?.ownerDocument || (typeof document !== 'undefined' ? document : null);
  let panel = typeof doc?.getElementById === 'function' ? doc.getElementById(id) : null;
  if (!panel && typeof root?.querySelector === 'function') {
    const escaped = typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(id) : id;
    panel = root.querySelector(`#${escaped}`);
  }
  if (panel && root && root !== doc && typeof root.contains === 'function' && !root.contains(panel)) {
    return null;
  }
  return panel;
}

function nodeDepth(node) {
  let depth = 0;
  let cur = node;
  while (cur && cur.parentNode) {
    depth += 1;
    cur = cur.parentNode;
  }
  return depth;
}

/**
 * Toggles (or explicitly sets) an `aria-controls` / `aria-expanded` disclosure panel.
 * When closing, collapses any nested expanded disclosures inside the panel.
 *
 * @param {HTMLElement | null} trigger
 * @param {object} [opts]
 * @param {boolean} [opts.open] explicit state; toggles when omitted
 * @param {ParentNode | null} [opts.root] optional lookup root
 * @param {boolean} [opts.restoreFocus=false] focus the trigger when closing
 * @param {(trigger: HTMLElement) => (HTMLElement | null)} [opts.ensurePanel] optional lazy panel mounter
 * @returns {{ open: boolean, trigger: HTMLElement, panel: HTMLElement } | null}
 */
export function toggleDisclosure(trigger, { open, root = null, restoreFocus = false, ensurePanel } = {}) {
  if (!trigger) return null;
  let panel = resolveControlledPanel(trigger, root);
  if (!panel && open !== false && typeof ensurePanel === 'function') {
    panel = ensurePanel(trigger) ?? resolveControlledPanel(trigger, root);
    if (panel) {
      const panelId = panel.id || panel.getAttribute?.('id');
      if (panelId) trigger.setAttribute('aria-controls', panelId);
    }
  }
  if (!panel) return null;
  const nextOpen = typeof open === 'boolean' ? open : Boolean(panel.hidden);
  panel.hidden = !nextOpen;
  trigger.setAttribute('aria-expanded', String(nextOpen));
  if (!nextOpen && typeof panel.querySelectorAll === 'function') {
    panel.querySelectorAll('[aria-expanded="true"][aria-controls]').forEach((nestedTrigger) => {
      const nestedPanel = resolveControlledPanel(nestedTrigger, root || panel);
      if (nestedPanel) nestedPanel.hidden = true;
      nestedTrigger.setAttribute('aria-expanded', 'false');
    });
  }
  if (!nextOpen && restoreFocus) {
    trigger.focus?.({ preventScroll: true });
  }
  return { open: nextOpen, trigger, panel };
}

/**
 * Closes the innermost open disclosure inside `root` on `Escape` and restores focus
 * to its `aria-controls` trigger button.
 *
 * @param {KeyboardEvent} event
 * @param {ParentNode | null} root
 * @param {object} [opts]
 * @param {string} [opts.selector] CSS selector for expanded disclosure triggers
 * @param {(closed: { trigger: HTMLElement, panel: HTMLElement }) => void} [opts.onClose]
 * @returns {boolean} true if an open disclosure was closed
 */
export function closeActiveDisclosureOnEscape(
  event,
  root,
  { selector = '[aria-expanded="true"][aria-controls]', onClose } = {},
) {
  if (!event || event.key !== 'Escape' || !root || typeof root.querySelectorAll !== 'function') {
    return false;
  }
  const doc = root.ownerDocument || (typeof document !== 'undefined' ? document : null);
  const active = doc?.activeElement ?? null;

  const openDisclosures = [...root.querySelectorAll(selector)]
    .map((trigger) => ({ trigger, panel: resolveControlledPanel(trigger, root) }))
    .filter(({ trigger, panel }) => (
      panel
      && !panel.hidden
      && trigger.getAttribute('aria-expanded') === 'true'
      && !trigger.closest?.('[hidden], [inert]')
      && !panel.closest?.('[inert]')
      && !panel.parentNode?.closest?.('[hidden]')
    ));

  if (!openDisclosures.length) return false;

  // 1. If focus is on an expanded trigger itself, close its controlled disclosure first.
  let target = openDisclosures.find(({ trigger }) => trigger === active) ?? null;

  // 2. Else if focus is inside one or more open panels, pick the deepest (innermost) one.
  if (!target && active) {
    const containing = openDisclosures.filter(
      ({ panel }) => typeof panel.contains === 'function' && panel.contains(active),
    );
    if (containing.length) {
      target = containing.reduce((best, cur) => (
        nodeDepth(cur.panel) >= nodeDepth(best.panel) ? cur : best
      ));
    }
  }

  // 3. Fallback: pick the deepest open disclosure within `root`.
  if (!target) {
    target = openDisclosures.reduce((best, cur) => (
      nodeDepth(cur.panel) >= nodeDepth(best.panel) ? cur : best
    ));
  }

  event.preventDefault();
  toggleDisclosure(target.trigger, { open: false, root, restoreFocus: true });
  onClose?.(target);
  return true;
}
