import { BELL_COOLDOWN, FAITH_MAX, HEALTH_MAX } from '../sim/constants.ts';
import type { SimState } from '../sim/state.ts';

export interface HudHandlers {
  /** The blade slot: put away whatever else was in hand. */
  onBlade(): void;
  /** The holy water slot: take a vial in hand, or put it back. */
  onWater(): void;
  onBell(): void;
  /** Tapped the end-of-run notice. */
  onAgain(): void;
  /** Any touch on the HUD; audio needs a user gesture to start. */
  onGesture(): void;
}

export interface Hud {
  /** Redraw from the sim. `armed` is true while a vial is in hand, waiting for a target. */
  update(state: SimState, armed: boolean): void;
}

function el(tag: string, className: string, parent: HTMLElement, label?: string): HTMLElement {
  const node = document.createElement(tag);
  node.className = className;
  if (label) node.setAttribute('aria-label', label);
  parent.appendChild(node);
  return node;
}

/**
 * The HUD (PLAN.md section 5, UI): health and faith as two candles that burn down, and
 * tool slots along the bottom edge. Plain DOM, drawn with CSS; it reads the sim and never
 * writes to it.
 */
export function createHud(root: HTMLElement, handlers: HudHandlers, frozen: boolean): Hud {
  const hud = el('div', frozen ? 'hud frozen' : 'hud', root);
  hud.addEventListener('pointerdown', handlers.onGesture);

  const candles = el('div', 'candles', hud);
  const candle = (kind: string, label: string): { wax: HTMLElement; holder: HTMLElement } => {
    const holder = el('div', `candle ${kind}`, candles, label);
    holder.setAttribute('role', 'meter');
    const wax = el('div', 'wax', holder);
    el('div', 'flame', wax);
    return { wax, holder };
  };
  const health = candle('health', 'Health');
  const faith = candle('faith', 'Faith');

  const tools = el('div', 'tools', hud);
  const slot = (kind: string, label: string, onTap: () => void): HTMLElement => {
    const button = el('button', `slot ${kind}`, tools, label);
    el('span', 'icon', button);
    button.addEventListener('click', onTap);
    return button;
  };
  const blade = slot('blade', 'Blessed blade', handlers.onBlade);
  const water = slot('water', 'Holy water', handlers.onWater);
  const waterCount = el('span', 'count', water);
  const bell = slot('bell', 'Bell', handlers.onBell);
  const bellShade = el('span', 'shade', bell);

  const notice = el('button', 'notice', hud);
  const title = el('span', 'title', notice);
  const line = el('span', 'line', notice);
  el('span', 'again', notice).textContent = 'Tap to begin again';
  notice.addEventListener('click', handlers.onAgain);
  notice.hidden = true;

  // Only touch the DOM when something changed.
  let last = '';
  return {
    update(state, armed) {
      const p = state.player;
      const key = [p.health, p.faith, p.water, Math.ceil((p.bell / BELL_COOLDOWN) * 28), armed, state.outcome].join();
      if (key === last) return;
      last = key;
      const burn = (c: { wax: HTMLElement; holder: HTMLElement }, value: number, max: number): void => {
        c.wax.style.height = `${Math.round((value / max) * 100)}%`;
        c.holder.classList.toggle('out', value <= 0);
        c.holder.setAttribute('aria-valuenow', String(value));
      };
      burn(health, p.health, HEALTH_MAX);
      burn(faith, p.faith, FAITH_MAX);
      waterCount.textContent = String(p.water);
      water.classList.toggle('empty', p.water <= 0);
      water.classList.toggle('active', armed);
      blade.classList.toggle('active', !armed);
      bell.classList.toggle('empty', p.bell > 0);
      bellShade.style.height = `${Math.ceil((p.bell / BELL_COOLDOWN) * 100)}%`;
      notice.hidden = state.outcome === 'none';
      if (state.outcome === 'dead') {
        title.textContent = 'You are dead';
        line.textContent = 'The lantern gutters. Something stands over you in the dark.';
      } else if (state.outcome === 'cleared') {
        title.textContent = 'The crypt is quiet';
        const freed = state.enemies.filter((e) => e.mode === 'freed').length;
        const hosts = state.enemies.filter((e) => e.kind === 'possessed').length;
        line.textContent = hosts === 0 ? '' : freed === hosts ? 'Every host was freed.' : freed === 0 ? 'No host was saved.' : `${freed} of ${hosts} hosts were freed.`;
      }
    },
  };
}
