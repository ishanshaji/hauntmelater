import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const styleCss = readFileSync(resolve(process.cwd(), 'src/style.css'), 'utf8');
const mainJs = readFileSync(resolve(process.cwd(), 'src/main.js'), 'utf8');

describe('Mobile bottom bar scroll-padding and adaptive layout (WCAG 2.2 AA)', () => {
  it('defines --mobile-nav-height fallback on :root and scroll-padding-bottom under max-width: 599.98px', () => {
    expect(styleCss).toContain('--mobile-nav-height: calc(64px + env(safe-area-inset-bottom, 0px));');
    const mobileBlock = styleCss.slice(styleCss.indexOf('@media (max-width: 599.98px)'));
    expect(mobileBlock).toContain('html { scroll-padding-bottom: calc(var(--mobile-nav-height) + 16px); }');
  });

  it('binds .canvas, .sound-banner, and .toast-stack offsets to --mobile-nav-height instead of .undo-region', () => {
    const mobileBlock = styleCss.slice(styleCss.indexOf('@media (max-width: 599.98px)'));
    expect(mobileBlock).toContain('.canvas { grid-row: 2; padding-bottom: calc(var(--mobile-nav-height) + 32px); }');
    expect(mobileBlock).toContain('.sound-banner { bottom: calc(var(--mobile-nav-height) + 16px); }');
    expect(mobileBlock).toContain('.toast-stack { bottom: calc(var(--mobile-nav-height) + 72px); }');
    expect(mobileBlock).not.toContain('.undo-region');
  });

  it('allows .tab labels to wrap without nowrap or ellipsis clipping', () => {
    const baseTab = styleCss.slice(
      styleCss.indexOf('.tab {'),
      styleCss.indexOf('.tab:hover'),
    );
    expect(baseTab).not.toContain('white-space: nowrap');

    const mobileBlock = styleCss.slice(styleCss.indexOf('@media (max-width: 599.98px)'));
    expect(mobileBlock).toContain('white-space: normal;');
    expect(mobileBlock).toContain('overflow-wrap: break-word;');
    expect(mobileBlock).not.toContain('text-overflow: ellipsis');
  });

  it('switches .sidebar nav to a 3-column grid at max-width: 460px with >= 44px touch targets', () => {
    const narrowBlock = styleCss.slice(
      styleCss.indexOf('@media (max-width: 460px)'),
      styleCss.indexOf('@media (max-width: 599.98px) and (max-height: 480px)'),
    );
    expect(narrowBlock).toContain('display: grid;');
    expect(narrowBlock).toContain('grid-template-columns: repeat(3, minmax(0, 1fr));');
    expect(narrowBlock).toMatch(/min-height:\s*(4[4-9]|[5-9]\d)px/);
  });

  it('un-fixes .sidebar to position: static on short viewports (max-width: 599.98px and max-height: 480px)', () => {
    const shortBlock = styleCss.slice(
      styleCss.indexOf('@media (max-width: 599.98px) and (max-height: 480px)'),
    );
    expect(shortBlock).toContain('position: static;');
    expect(shortBlock).toContain('scroll-padding-bottom: 0;');
  });

  it('observes .sidebar height with ResizeObserver in ensureShell and writes --mobile-nav-height', () => {
    expect(mainJs).toContain('new ResizeObserver(');
    expect(mainJs).toContain("'--mobile-nav-height'");
    expect(mainJs).toContain('observeMobileNavHeight(');
  });
});
