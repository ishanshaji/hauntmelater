const PORTRAIT_TYPES = new Set(['study', 'health', 'money', 'other']);
const PORTRAIT_WIDTHS = [128, 256, 520];
const DEFAULT_PORTRAIT_SIZES = '(max-width: 540px) 51px, (max-width: 1030px) 63px, 70px';

const HERO_ASSETS = {
  manor: {
    width: 1500,
    height: 844,
    widths: [480, 900, 1500],
    className: 'scene-art',
    sizes: '(max-width: 540px) calc(100vw - 32px), (max-width: 775px) 82vw, min(1010px, calc((100vw - 224px) * 0.82))',
  },
  graveyard: {
    width: 1400,
    height: 788,
    widths: [480, 900, 1400],
    className: 'scene-art',
    sizes: '(max-width: 540px) calc(100vw - 32px), (max-width: 775px) 82vw, min(1010px, calc((100vw - 224px) * 0.82))',
  },
  threshold: {
    width: 940,
    height: 1175,
    widths: [480, 760, 940],
    className: 'onboard-art',
    sizes: '(max-width: 775px) 100vw, 52vw',
  },
};

function buildSrcset(name, widths, ext) {
  const maxW = widths[widths.length - 1];
  return widths
    .map((w) => (ext === 'jpg' && w === maxW ? `/art/${name}.jpg ${w}w` : `/art/${name}-${w}.${ext} ${w}w`))
    .join(', ');
}

export function ghostPortrait(type, { sizes = DEFAULT_PORTRAIT_SIZES, loading = 'lazy', draggable } = {}) {
  const draggableAttr = draggable === false ? ' draggable="false"' : '';
  if (!PORTRAIT_TYPES.has(type)) {
    return `<img class="ghost-portrait" src="/art/${type}.jpg" width="520" height="520" alt="" loading="${loading}" decoding="async"${draggableAttr}>`;
  }
  const webpSrcset = buildSrcset(type, PORTRAIT_WIDTHS, 'webp');
  const jpgSrcset = buildSrcset(type, PORTRAIT_WIDTHS, 'jpg');
  return `<picture><source type="image/webp" srcset="${webpSrcset}" sizes="${sizes}"><img class="ghost-portrait" src="/art/${type}.jpg" srcset="${jpgSrcset}" sizes="${sizes}" width="520" height="520" alt="" loading="${loading}" decoding="async"${draggableAttr}></picture>`;
}

export function heroArt(name) {
  const asset = HERO_ASSETS[name];
  if (!asset) {
    return `<img class="scene-art" src="/art/${name}.jpg" alt="" decoding="async" fetchpriority="high">`;
  }
  const webpSrcset = buildSrcset(name, asset.widths, 'webp');
  const jpgSrcset = buildSrcset(name, asset.widths, 'jpg');
  return `<picture><source type="image/webp" srcset="${webpSrcset}" sizes="${asset.sizes}"><img class="${asset.className}" src="/art/${name}.jpg" srcset="${jpgSrcset}" sizes="${asset.sizes}" width="${asset.width}" height="${asset.height}" alt="" decoding="async" fetchpriority="high"></picture>`;
}

export function tombstoneSvg() {
  return `<svg viewBox="0 0 60 70" aria-hidden="true" class="tomb-svg"><path d="M6 68V26a24 24 0 0 1 48 0v42z" fill="none" stroke="currentColor" stroke-width="2"/><path d="M30 22v22M21 31h18" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg>`;
}
