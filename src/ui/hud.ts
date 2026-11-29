import { BELL_COOLDOWN, FAITH_MAX, HEALTH_MAX } from '../sim/constants.ts';
import type { SimState } from '../sim/state.ts';

export interface HudHandlers {
  /** The blade slot: put away whatever else was in hand. */
  onBlade(): void;
  /** The holy water slot: take a vial in hand, or put it back. */
  onWater(): void;
  /** The salt slot: take the bag in hand, or put it back. */
  onSalt(): void;
  onBell(): void;
  /** The eye: open or close second sight. */
  onSight(): void;
  /** Tapped the notice after dying. */
  onAgain(): void;
  /** Any touch on the HUD; audio needs a user gesture to start. */
  onGesture(): void;
}

/** What is in the player's hand, waiting for a tap on the world. Interface state, not sim state. */
export type Armed = 'none' | 'water' | 'salt';

export interface Hud {
  /** Redraw from the sim. */
  update(state: SimState, armed: Armed): void;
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
  const salt = slot('salt', 'Salt', handlers.onSalt);
  const saltCount = el('span', 'count', salt);
  const bell = slot('bell', 'Bell', handlers.onBell);
  const bellShade = el('span', 'shade', bell);
  const eye = slot('eye', 'Second sight', handlers.onSight);

  const notice = el('button', 'notice', hud);
  const title = el('span', 'title', notice);
  const line = el('span', 'line', notice);
  const again = el('span', 'again', notice);
  // Death starts the room again. A cleared room is only told once; the player may go on.
  let dismissed = false;
  let over: SimState['outcome'] = 'none';
  notice.addEventListener('click', () => {
    if (over === 'dead') handlers.onAgain();
    else dismissed = true;
    last = '';
  });
  notice.hidden = true;

  // Only touch the DOM when something changed.
  let last = '';
  return {
    update(state, armed) {
      const p = state.player;
      if (state.outcome === 'none') dismissed = false;
      over = state.outcome;
      const key = [p.health, p.faith, p.water, p.salt, p.sight, Math.ceil((p.bell / BELL_COOLDOWN) * 28), armed, state.outcome, dismissed].join();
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
      water.classList.toggle('active', armed === 'water');
      saltCount.textContent = String(p.salt);
      salt.classList.toggle('empty', p.salt <= 0);
      salt.classList.toggle('active', armed === 'salt');
      blade.classList.toggle('active', armed === 'none');
      eye.classList.toggle('active', p.sight);
      eye.classList.toggle('empty', !p.sight && p.faith <= 0);
      hud.classList.toggle('astral', p.sight);
      bell.classList.toggle('empty', p.bell > 0);
      bellShade.style.height = `${Math.ceil((p.bell / BELL_COOLDOWN) * 100)}%`;
      notice.hidden = state.outcome === 'none' || (state.outcome === 'cleared' && dismissed);
      if (state.outcome === 'dead') {
        title.textContent = 'You are dead';
        line.textContent = 'The lantern gutters. Something stands over you in the dark.';
        again.textContent = 'Tap to begin again';
      } else if (state.outcome === 'cleared') {
        again.textContent = 'Tap to go on';
        title.textContent = 'The crypt is quiet';
        const freed = state.enemies.filter((e) => e.mode === 'freed').length;
        const hosts = state.enemies.filter((e) => e.kind === 'possessed').length;
        line.textContent = hosts === 0 ? '' : freed === hosts ? 'Every host was freed.' : freed === 0 ? 'No host was saved.' : `${freed} of ${hosts} hosts were freed.`;
      }
    },
  };
}
