export function ghostPortrait(type) {
  return `<img class="ghost-portrait" src="/art/${type}.jpg" width="520" height="520" alt="" decoding="async">`;
}

export function tombstoneSvg() {
  return `<svg viewBox="0 0 60 70" aria-hidden="true" class="tomb-svg"><path d="M6 68V26a24 24 0 0 1 48 0v42z" fill="none" stroke="currentColor" stroke-width="2"/><path d="M30 22v22M21 31h18" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg>`;
}
