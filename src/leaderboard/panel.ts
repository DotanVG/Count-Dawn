import type Phaser from 'phaser';
import { canvasFrame, clipToCanvas, consentRegion, menuBoardAnchor, type Box } from './layout.ts';
import { resultSave } from './client.ts';
import { scoreStats } from './rules.ts';
import { normalizeName } from './nickname.ts';
import { END_SCREEN } from '../ui/endScreenConfig.ts';
import type { RunSummary } from '../types/game.ts';
import { ONLINE_LEADERBOARD } from '../platform/target.ts';
import './panel.css';
import { isCabinetEmbed } from '../game/device.ts';
import { saveStore } from '../platform/saveStore.ts';

function node<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = ''): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag); el.textContent = text; el.className = className; return el;
}
function button(text: string, action: () => void): HTMLButtonElement {
  const el = node('button', text); el.type = 'button'; el.addEventListener('click', action); return el;
}
function motion(root: HTMLElement): void {
  for (const [name, value] of Object.entries({
    enter: END_SCREEN.cardEnterMs, row: END_SCREEN.rowEnterMs, pulse: END_SCREEN.rowPulseMs,
    press: END_SCREEN.punchMs, crossfade: END_SCREEN.crossfadeMs,
  })) root.style.setProperty(`--cd-${name}-ms`, `${value}ms`);
  root.style.setProperty('--cd-press-scale', String(END_SCREEN.buttonPressScale));
}
/** Phaser scale resize, visual-viewport changes, and DOM insertions. Caller removes its own node. */
function observeLayout(scene: Phaser.Scene, layout: (resize: ResizeObserver) => void): () => void {
  let frame = 0, stopped = false;
  let resize: ResizeObserver | undefined;
  const afterFit = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => { if (!stopped && resize) layout(resize); });
  };
  const observer = new MutationObserver(afterFit);
  resize = new ResizeObserver(afterFit);
  scene.scale.on('resize', afterFit);
  window.visualViewport?.addEventListener('resize', afterFit); window.visualViewport?.addEventListener('scroll', afterFit);
  observer.observe(document.body, { childList: true }); layout(resize);
  return () => {
    if (stopped) return;
    stopped = true;
    scene.scale.off('resize', afterFit);
    window.visualViewport?.removeEventListener('resize', afterFit); window.visualViewport?.removeEventListener('scroll', afterFit);
    observer.disconnect(); resize?.disconnect(); cancelAnimationFrame(frame);
  };
}
/** Keep the DOM and Phaser in one consent-safe, letterboxed rectangle. */
export function watchLayout(scene: Phaser.Scene, root: HTMLElement, region: HTMLElement, onLayout?: (area: Box) => void): () => void {
  const layout = (resize: ResizeObserver) => {
    const banner = document.querySelector('.dvc-bar');
    const box = banner instanceof HTMLElement ? banner.getBoundingClientRect() : null;
    const viewport = window.visualViewport;
    const area = consentRegion(viewport?.width ?? window.innerWidth, viewport?.height ?? window.innerHeight, box);
    const offset = viewport?.offsetTop ?? 0; area.top += offset; area.bottom += offset;
    const fitted = clipToCanvas(area, canvasFrame(scene.game.canvas.getBoundingClientRect()));
    region.style.left = `${fitted.left}px`; region.style.top = `${fitted.top}px`;
    region.style.width = `${Math.max(0, fitted.right - fitted.left)}px`; region.style.height = `${Math.max(0, fitted.bottom - fitted.top)}px`;
    root.classList.toggle('cd-compact', fitted.bottom - fitted.top < 500 || fitted.right - fitted.left < 900);
    onLayout?.(fitted); if (banner) resize.observe(banner);
  };
  const unwatch = observeLayout(scene, layout);
  const stop = () => { unwatch(); root.remove(); };
  scene.events.once('shutdown', stop);
  return () => { scene.events.off('shutdown', stop); stop(); };
}
let safeProbe: HTMLElement | null = null;
function safeInsets(): { top: number; left: number } {
  if (!safeProbe?.isConnected) {
    safeProbe = document.createElement('div');
    safeProbe.setAttribute('aria-hidden', 'true');
    safeProbe.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;padding-top:env(safe-area-inset-top);padding-left:env(safe-area-inset-left)';
    document.body.append(safeProbe);
  }
  const style = getComputedStyle(safeProbe);
  return { top: Number.parseFloat(style.paddingTop) || 0, left: Number.parseFloat(style.paddingLeft) || 0 };
}
function clearSafeProbe(): void {
  safeProbe?.remove(); safeProbe = null;
}
function trap(root: HTMLElement, close: () => void) {
  root.addEventListener('keydown', event => {
    event.stopPropagation();
    if (event.key === 'Escape') { event.preventDefault(); close(); }
    if (event.key !== 'Tab') return;
    const items = [...root.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),[tabindex="0"]')];
    const first = items[0], last = items[items.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
  });
}
interface BoardRun { nickname: string; score: number }
interface BoardOptions { run?: BoardRun; onClose?: () => void; besideResult?: boolean }
interface BoardEntry { nickname: string; score: number; nights: number; kills: number; blood: number }
function isEntry(row: unknown): row is BoardEntry {
  if (!row || typeof row !== 'object') return false;
  const value = row as Record<string, unknown>;
  return typeof value.nickname === 'string' && ['score', 'nights', 'kills', 'blood'].every(key =>
    Number.isSafeInteger(value[key]) && Number(value[key]) >= 0);
}
export function openBoard(scene: Phaser.Scene, options: BoardOptions = {}): () => void {
  const focus = document.activeElement;
  const root = node('section', '', `cd-online cd-screen cd-board${options.besideResult ? ' cd-board-beside' : ''}`);
  root.id = 'cd-board'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-label', 'Leaderboard');
  motion(root);
  const region = node('div', '', 'cd-region'), panel = node('div', '', 'cd-board-panel'), header = node('header');
  let active = true, serial = 0, cleanup = () => {};
  const close = () => {
    if (!active) return;
    active = false; serial++; cleanup(); scene.events.off('shutdown', close);
    document.documentElement.removeAttribute('data-cd-board'); options.onClose?.();
    if (focus instanceof HTMLElement && focus.isConnected) focus.focus();
  };
  header.append(node('h1', 'Leaderboard'));
  const tabs = node('nav', '', 'cd-tabs'); tabs.setAttribute('aria-label', 'Leaderboard period'); tabs.setAttribute('role', 'tablist');
  const list = node('ol', '', 'cd-board-list'); list.tabIndex = 0; list.setAttribute('aria-label', 'Ranked scores');
  const status = node('p', '', 'cd-board-status'); status.setAttribute('role', 'status');
  let range: 'all' | 'week' = 'all';
  const all = button('All-time', () => { range = 'all'; void load(); }), week = button('Weekly', () => { range = 'week'; void load(); });
  all.setAttribute('role', 'tab'); week.setAttribute('role', 'tab'); tabs.append(all, week);
  async function load() {
    const attempt = ++serial; status.textContent = 'Loading the hunters…'; list.replaceChildren();
    all.setAttribute('aria-selected', String(range === 'all')); week.setAttribute('aria-selected', String(range === 'week'));
    try {
      const response = await fetch(`/api/leaderboard?range=${range}`, { cache: 'no-store', signal: AbortSignal.timeout(15000) });
      if (!response.ok) throw Error('The leaderboard is unavailable. Try again.');
      const data = await response.json();
      if (!active || serial !== attempt) return;
      if (!Array.isArray(data.entries)) throw Error('The leaderboard returned an invalid response.');
      const entries: BoardEntry[] = data.entries.slice(0, 50).filter(isEntry), run = options.run;
      const ownIndex = run ? entries.findIndex(row => normalizeName(row.nickname) === normalizeName(run.nickname) && row.score === run.score) : -1;
      const indices = entries.slice(0, 5).map((_, index) => index); if (ownIndex >= 5) indices.push(ownIndex);
      for (const [order, index] of indices.entries()) {
        const row = entries[index], own = index === ownIndex;
        const li = node('li', '', own ? 'cd-own-row' : ''); li.style.setProperty('--row-delay', `${order * END_SCREEN.rowStaggerMs}ms`);
        if (index >= 5) li.classList.add('cd-separated-row');
        const rank = node('span', index < 3 ? '' : `#${index + 1}`, 'cd-rank');
        if (index < 3) { rank.classList.add('cd-medal'); rank.style.backgroundPosition = `${-index * 32}px 0`; rank.setAttribute('aria-label', `Rank ${index + 1}`); }
        const nick = node('span', row.nickname, 'cd-name'); nick.dir = 'auto';
        if (own) nick.append(node('span', 'YOU', 'cd-you'));
        li.append(rank, nick, node('strong', row.score.toLocaleString('en-US')),
          node('small', `${row.nights} nights · ${row.kills} kills · ${row.blood} blood`)); list.append(li);
      }
      if (run) status.textContent = ownIndex >= 0 ? 'Saved. Your run is on the board.'
        : entries.some(row => normalizeName(row.nickname) === normalizeName(run.nickname) && row.score > run.score) ? 'Saved. Your best is still higher.'
          : `Outside top 50 · your run ${run.score.toLocaleString('en-US')}`;
      else status.textContent = entries.length ? '' : 'No scores yet. Be the first to survive.';
    } catch (error) { if (active && serial === attempt) status.textContent = error instanceof Error ? error.message : 'Connection lost.'; }
  }
  const refresh = button('Refresh', () => void load()); refresh.className = 'cd-refresh';
  const controls = node('div', '', 'cd-board-controls'); controls.append(refresh, button('Close', close)); header.append(controls);
  const columns = node('div', '', 'cd-board-columns'); columns.setAttribute('aria-hidden', 'true');
  columns.append(node('span', 'Rank'), node('span', 'Score'));
  panel.append(header, tabs, status, columns, list); region.append(panel); root.append(region); document.body.append(root);
  document.documentElement.dataset.cdBoard = 'true';
  cleanup = watchLayout(scene, root, region); scene.events.once('shutdown', close);
  trap(root, close); all.focus(); void load(); return close;
}
export function mountMenuBoard(scene: Phaser.Scene): () => void {
  if (!ONLINE_LEADERBOARD) return () => {};
  let closeBoard: (() => void) | undefined;
  const root = button('Leaderboard', () => { closeBoard?.(); closeBoard = openBoard(scene); });
  root.className = 'cd-online cd-menu-board'; root.id = 'cd-menu-board';
  const place = (resize: ResizeObserver) => {
    resize.observe(scene.game.canvas); resize.observe(root);
    const frame = canvasFrame(scene.game.canvas.getBoundingClientRect());
    if (!frame) return;
    const anchor = menuBoardAnchor(frame, safeInsets(), { width: root.offsetWidth, height: root.offsetHeight });
    root.style.top = `${anchor.top}px`; root.style.left = `${anchor.left}px`;
  };
  document.body.append(root);
  const unwatch = observeLayout(scene, place);
  let closed = false;
  const cleanup = () => {
    if (closed) return;
    closed = true; unwatch(); root.remove(); clearSafeProbe(); closeBoard?.();
  };
  scene.events.once('shutdown', cleanup);
  return () => { scene.events.off('shutdown', cleanup); cleanup(); };
}
export interface ResultOptions {
  ready?: boolean;
  canRestart?: () => boolean;
  onLayout?: (area: Box) => void;
  onBoard?: (open: boolean) => void;
}
export type ResultOverlay = (() => void) & { reveal: (immediate?: boolean) => void };
/** Phaser owns presentation; the existing SaveState still owns every submission. */
export function mountResult(scene: Phaser.Scene, summary: RunSummary, restart: () => void, menu: () => void, options: ResultOptions = {}): ResultOverlay {
  const totals = scoreStats(summary.stats), save = resultSave(summary.scoreRun ?? null, totals);
  let ready = options.ready ?? true, declined = false, active = true;
  let dismissTimer: number | undefined;
  const root = node('section', '', 'cd-online cd-screen cd-result-stage'); root.id = 'cd-result'; root.setAttribute('aria-label', 'Run actions');
  motion(root);
  const region = node('div', '', 'cd-region'), card = node('form', '', 'cd-save-card'); card.id = 'cd-save-card'; card.setAttribute('aria-label', 'Save score');
  const input = node('input'); input.name = 'nickname'; input.maxLength = 32; input.setAttribute('autocomplete', 'nickname'); input.dir = 'auto';
  input.placeholder = 'Nickname';
  input.setAttribute('aria-label', 'Nickname'); input.setAttribute('enterkeyhint', 'done'); input.autocapitalize = 'off'; input.spellcheck = false;
  try { input.value = saveStore.getItem('cd.nickname') ?? ''; } catch { /* private mode */ }
  const label = node('label'); label.append(node('span', 'Nickname', 'cd-hint'), input);
  const status = node('p'); status.setAttribute('role', 'status'); status.id = 'cd-save-status'; input.setAttribute('aria-describedby', status.id);
  const submit = node('button', 'Save'); submit.type = 'submit'; submit.id = 'cd-save';
  const heading = node('div', '', 'cd-save-heading');
  const decline = button('Not now', () => { declined = true; render(); }); decline.className = 'cd-decline';
  decline.replaceChildren(node('span', 'Not now'));
  heading.append(node('h2', 'Save your score'));
  decline.hidden = !ready;
  const fields = node('div', '', 'cd-save-fields'); fields.append(label, submit); card.append(heading, fields, status, decline);
  card.addEventListener('submit', event => { event.preventDefault(); if (ready) save.start(input.value); });
  const corner = node('div', '', 'cd-online cd-corner'); corner.id = 'cd-saving'; corner.setAttribute('role', 'status'); corner.hidden = true;
  let closeBoard: (() => void) | undefined;
  const showBoard = () => {
    if (!active || root.classList.contains('cd-exiting')) return;
    closeBoard?.(); root.classList.add('cd-has-board'); options.onBoard?.(true);
    closeBoard = openBoard(scene, { besideResult: true,
      run: save.phase === 'saved' ? { nickname: save.nickname, score: totals.score } : undefined,
      onClose: () => { closeBoard = undefined; root.classList.remove('cd-has-board'); if (active) options.onBoard?.(false); },
    });
  };
  const nav = node('nav', '', 'cd-actions'); nav.setAttribute('aria-label', 'Run actions');
  const restartButton = button('Restart', () => { if (options.canRestart?.() ?? ready) restart(); }); restartButton.className = 'cd-restart';
  const menuButton = button('Menu', menu), boardButton = button('Leaderboard', showBoard);
  nav.append(restartButton, menuButton);
  if (ONLINE_LEADERBOARD) nav.append(boardButton);
  region.append(card, nav); root.append(region); document.body.append(root, corner);
  const render = () => {
    if (!active || root.classList.contains('cd-exiting')) return;
    const loading = save.phase === 'saving'; corner.hidden = !loading;
    if (loading) corner.replaceChildren(node('span', '', 'cd-spinner'), node('span', 'Saving…'));
    card.hidden = !ONLINE_LEADERBOARD || !summary.scoreRun || !ready || declined || totals.score === 0 || save.phase === 'saved';
    const finished = ready && card.hidden;
    menuButton.hidden = boardButton.hidden = !finished;
    root.dataset.complete = String(finished);
    if (save.phase === 'failed') decline.hidden = false; root.dataset.ready = String(ready);
    input.disabled = loading || save.phase === 'saved';
    submit.disabled = loading || save.phase === 'saved' || (save.phase === 'failed' && !save.result?.retry);
    submit.textContent = loading ? 'Saving…' : save.phase === 'saved' ? 'Saved' : save.result?.retry ? 'Retry' : 'Save';
    status.textContent = save.result?.message ?? ''; card.dataset.message = String(!!status.textContent);
    input.setAttribute('aria-invalid', String(save.phase === 'ready' && !!save.result));

  };
  const unsubscribe = save.subscribe(render); render();
  const unwatch = watchLayout(scene, root, region, options.onLayout);
  root.addEventListener('keydown', event => {
    event.stopPropagation();
    if (event.defaultPrevented || event.repeat || event.target instanceof HTMLInputElement) return;
    if (event.key.toLowerCase() === 'r' && (options.canRestart?.() ?? ready)) { event.preventDefault(); restart(); }
    if (!menuButton.hidden && event.key.toLowerCase() === 'm') { event.preventDefault(); menu(); }
  });
  const cleanup = () => {
    if (!active) return;
    active = false; scene.events.off('shutdown', cleanup); unsubscribe(); unwatch(); corner.remove(); closeBoard?.();
    window.clearTimeout(dismissTimer); root.remove();
    document.documentElement.removeAttribute('data-cd-result');
    document.documentElement.removeAttribute('data-cd-result-cabinet');
  };
  const reveal = (immediate = false) => {
    if (!active) return;
    const firstReveal = !ready;
    ready = true; render();
    if (immediate) { window.clearTimeout(dismissTimer); decline.hidden = false; }
    else if (firstReveal && !card.hidden) dismissTimer = window.setTimeout(() => { decline.hidden = false; }, 2000);
  };
  if (isCabinetEmbed()) document.documentElement.dataset.cdResultCabinet = 'true';
  document.documentElement.dataset.cdResult = 'true'; scene.events.once('shutdown', cleanup);
  return Object.assign(cleanup, { reveal });
}
