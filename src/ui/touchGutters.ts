import Phaser from 'phaser';
import { iconPolygons, type IconName } from './touchIcons';
import { gutterLayout } from './touchGutterLayout';
import './touchGutters.css';

type Control = 'move' | 'strike' | 'dash';
const kinds = ['move', 'strike', 'dash'] as const;
const label = { move: 'Move', strike: 'Attack', dash: 'Bat dash' };
const svgNs = 'http://www.w3.org/2000/svg';

export function installTouchGutters(scene: Phaser.Scene, hooks: {
  layout(active: boolean): void;
  move(x: number, y: number): void;
  action(id: number, bit: number): void;
  release(id: number): void;
}) {
  const canvas = scene.game.canvas;
  const root = canvas.parentElement;
  if (!root) return null;
  const controller = new AbortController();
  const event = { signal: controller.signal };
  const viewport = window.visualViewport;
  const probe = document.createElement('div');
  probe.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';
  root.append(probe);
  let holding = new Map<number, HTMLButtonElement>();
  let active = false;
  let paused = false;
  let raf = 0;
  const buttons = kinds.map((kind) => {
    const button = document.createElement('button');
    button.type = 'button';
    if (kind === 'move') button.tabIndex = -1;
    button.className = 'cd-gutter-control';
    button.hidden = true;
    button.dataset.kind = kind;
    button.setAttribute('aria-label', label[kind]);
    const art = document.createElement('span');
    if (kind === 'move') {
      const thumb = document.createElement('i');
      thumb.textContent = 'V';
      art.append(thumb);
    } else {
      const svg = document.createElementNS(svgNs, 'svg');
      svg.setAttribute('viewBox', '-1 -1 2 2');
      svg.setAttribute('aria-hidden', 'true');
      for (const shape of iconPolygons(kind as IconName)) {
        const p = document.createElementNS(svgNs, 'polygon');
        p.setAttribute('points', shape.map(({ x, y }) => x + ',' + y).join(' '));
        svg.append(p);
      }
      art.append(svg);
    }
    button.append(art);
    root.append(button);
    const move = (e: PointerEvent) => {
      const b = button.getBoundingClientRect();
      const travel = b.width * 0.2;
      if (!travel) return;
      const dx = e.clientX - b.left - b.width / 2;
      const dy = e.clientY - b.top - b.height / 2;
      const len = Math.max(travel, Math.hypot(dx, dy));
      const x = dx / len;
      const y = dy / len;
      button.style.setProperty('--thumb-x', x * travel + 'px');
      button.style.setProperty('--thumb-y', y * travel + 'px');
      hooks.move(x, y);
    };
    button.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || [...holding.values()].includes(button)) return;
      e.preventDefault();
      button.setPointerCapture(e.pointerId);
      holding.set(e.pointerId, button);
      delete button.dataset.cue;
      if (kind === 'move') move(e);
      else hooks.action(-e.pointerId - 2, kind === 'strike' ? 1 : 2);
    }, event);
    button.addEventListener('pointermove', (e) => {
      if (kind === 'move' && holding.get(e.pointerId) === button) move(e);
    }, event);
    const release = (e: PointerEvent) => {
      if (holding.get(e.pointerId) === button) releasePointer(e.pointerId, button);
    };
    for (const name of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) button.addEventListener(name, release, event);
    button.addEventListener('click', (e) => {
      // Keyboard activation for the two buttons, without duplicating a pointer press.
      if (e.detail === 0 && kind !== 'move') {
        hooks.action(-1, kind === 'strike' ? 1 : 2);
        hooks.release(-1);
        delete button.dataset.cue;
      }
    }, event);
    return button;
  });

  function releasePointer(id: number, button: HTMLButtonElement): void {
    holding.delete(id);
    if (button.hasPointerCapture(id)) button.releasePointerCapture(id);
    if (button.dataset.kind === 'move') {
      button.style.removeProperty('--thumb-x');
      button.style.removeProperty('--thumb-y');
      hooks.move(0, 0);
    } else hooks.release(-id - 2);
  }
  const releaseAll = () => {
    for (const [id, button] of holding) releasePointer(id, button);
    holding = new Map();
  };
  const fit = () => {
    raf = 0;
    const box = root.getBoundingClientRect();
    const inset = getComputedStyle(probe);
    const x = viewport?.offsetLeft ?? 0;
    const y = viewport?.offsetTop ?? 0;
    const safe = {
      left: Math.max(box.left, x) + (parseFloat(inset.paddingLeft) || 0),
      top: Math.max(box.top, y) + (parseFloat(inset.paddingTop) || 0),
      right: Math.min(box.right, x + (viewport?.width ?? root.clientWidth)) - (parseFloat(inset.paddingRight) || 0),
      bottom: Math.min(box.bottom, y + (viewport?.height ?? root.clientHeight)) - (parseFloat(inset.paddingBottom) || 0),
    };
    const overlaps = [...document.querySelectorAll('#fullscreen-btn, #cabinet-music-hint, [data-dvc="pill"], [data-dv-consent], .dvc-links')]
      .map((node) => node.getBoundingClientRect()).filter((b) => b.width && b.height);
    const board = canvas.getBoundingClientRect();
    const layout = gutterLayout(board, safe, overlaps);
    if (active !== Boolean(layout)) {
      releaseAll();
      active = Boolean(layout);
      hooks.layout(active);
    }
    buttons.forEach((button, i) => {
      button.hidden = !layout || paused;
      if (!layout) return;
      const { x, y, size } = layout[i]!;
      button.style.left = x - box.left + 'px';
      button.style.top = y - box.top + 'px';
      button.style.width = button.style.height = size + 'px';
    });
  };
  const refresh = () => { if (!raf) raf = window.requestAnimationFrame(fit); };
  const observer = new ResizeObserver(refresh);
  observer.observe(root);
  observer.observe(canvas);
  const mutations = new MutationObserver(refresh);
  // Watch external UI additions and the audio hint's hidden state, not live game mutations.
  mutations.observe(document.body, { childList: true });
  const musicHint = document.getElementById('cabinet-music-hint');
  if (musicHint) mutations.observe(musicHint, { attributes: true, attributeFilter: ['hidden'] });
  viewport?.addEventListener('resize', refresh, event);
  viewport?.addEventListener('scroll', refresh, event);
  document.addEventListener('fullscreenchange', refresh, event);
  window.addEventListener('blur', releaseAll, event);
  document.addEventListener('visibilitychange', () => { if (document.hidden) releaseAll(); }, event);
  scene.scale.on('resize', refresh);
  const pause = () => { paused = true; releaseAll(); buttons.forEach((b) => { b.hidden = true; }); };
  const resume = () => { paused = false; refresh(); };
  scene.events.on(Phaser.Scenes.Events.PAUSE, pause);
  scene.events.on(Phaser.Scenes.Events.RESUME, resume);
  scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
    controller.abort();
    releaseAll();
    window.cancelAnimationFrame(raf);
    observer.disconnect();
    mutations.disconnect();
    scene.scale.off('resize', refresh);
    scene.events.off(Phaser.Scenes.Events.PAUSE, pause);
    scene.events.off(Phaser.Scenes.Events.RESUME, resume);
    buttons.forEach((b) => b.remove());
    probe.remove();
  });
  fit();
  return { isActive: () => active, cue: (kind: Control, on: boolean) => {
    buttons[kinds.indexOf(kind)]?.toggleAttribute('data-cue', on);
  } };
}