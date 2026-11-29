import { registerSW } from 'virtual:pwa-register';
import '../ui/base.css';
import { createAudio } from '../audio/engine.ts';
import { levelByName } from '../gen/crypt.ts';
import { attachPointer } from '../input/pointer.ts';
import { createView, type Snapshot, type TimedEvent, type View } from '../render/renderer.ts';
import { TICK_SECONDS } from '../sim/constants.ts';
import { createState, hashState, isActive, type Command, type LoggedCommand, type Outcome, type SimState } from '../sim/state.ts';
import { step } from '../sim/step.ts';
import { createHud } from '../ui/hud.ts';
import { parseDebugParams } from './params.ts';

/** Read-only hooks for tests and the console. */
interface DebugHook {
  readonly tick: number;
  readonly player: { x: number; y: number; moving: boolean; health: number; faith: number; water: number; bell: number; action: string };
  readonly enemies: readonly { id: number; kind: string; mode: string; hp: number; x: number; y: number }[];
  readonly outcome: Outcome;
  readonly hash: string;
  readonly log: readonly LoggedCommand[];
  readonly drawCalls: number;
  readonly triangles: View['triangles'];
  /** Where a grid point at a height falls on the page, in CSS pixels. */
  project(x: number, y: number, height: number): { x: number; y: number };
}

declare global {
  interface Window {
    tenebrae?: DebugHook;
  }
}

function snapshot(state: SimState): Snapshot {
  const { x, y, fx, fy, walked, moving, action, actionTick, riteTarget } = state.player;
  return {
    player: { x, y, fx, fy, walked, moving, action, actionTick, riteTarget },
    enemies: state.enemies.map((e) => ({ id: e.id, kind: e.kind, x: e.x, y: e.y, fx: e.fx, fy: e.fy, walked: e.walked, mode: e.mode, timer: e.timer })),
    vials: state.projectiles.map((q) => ({ ...q })),
  };
}

/** Events older than this many ticks have nothing left to show. */
const EVENT_MEMORY = 30;

function boot(): void {
  const params = parseDebugParams(location.search);
  const canvas = document.querySelector<HTMLCanvasElement>('#view');
  if (!canvas) throw new Error('missing #view canvas');

  const level = levelByName(params.level);
  let state = createState(level, params.seed);
  let log: LoggedCommand[] = [];
  let pending: Command[] = [];
  let recent: TimedEvent[] = [];
  let prev = snapshot(state);
  // A vial in hand: the next tap on the world throws it. Interface state, not sim state.
  let armed = false;

  let view: View;
  try {
    view = createView(canvas, level, { seed: params.seed, nopost: params.nopost });
  } catch (err) {
    // No WebGL: the page stays coal via CSS.
    console.error('WebGL unavailable', err);
    document.documentElement.dataset.ready = '1';
    return;
  }
  const audio = createAudio(params.seed);

  const queue = (c: Command): void => {
    // Only the latest movement order per tick matters; a drag would otherwise flood the log.
    if (c.type === 'walkTo' || c.type === 'engage') pending = pending.filter((q) => q.type !== 'walkTo' && q.type !== 'engage');
    pending.push(c);
  };

  const tick = (): void => {
    for (const command of pending) log.push({ tick: state.tick, command });
    prev = snapshot(state);
    const events = step(state, level, pending);
    pending = [];
    audio.handle(events, state.player);
    for (const event of events) recent.push({ tick: state.tick, event });
    recent = recent.filter((e) => state.tick - e.tick < EVENT_MEMORY);
  };

  const hud = params.hud
    ? createHud(
        document.body,
        {
          onBlade: () => (armed = false),
          onWater: () => (armed = !armed && state.player.water > 0),
          onBell: () => queue({ type: 'bell' }),
          onAgain: () => {
            state = createState(level, params.seed);
            log = [];
            pending = [];
            recent = [];
            armed = false;
            prev = snapshot(state);
            view.reset();
          },
          onGesture: audio.start,
        },
        params.freeze !== null,
      )
    : null;

  const draw = (alpha: number, dt: number): void => {
    view.frame({ prev, curr: snapshot(state), alpha, time: (state.tick - 1 + alpha) * TICK_SECONDS, visible: state.visible, events: recent, dt });
    hud?.update(state, armed);
  };

  const resize = (): void => view.resize(window.innerWidth, window.innerHeight);
  resize();

  /** What a tap at a client pixel means. */
  const resolve = (clientX: number, clientY: number, dragging: boolean): Command | null => {
    const ground = view.pick(clientX, clientY, 0);
    if (dragging) return { type: 'walkTo', x: ground.x, y: ground.y };
    if (armed) {
      armed = false;
      return { type: 'throw', x: ground.x, y: ground.y };
    }
    // A figure is tall: a tap on its chest lands on the floor well behind its feet. Test both.
    const chest = view.pick(clientX, clientY, 0.9);
    let target = -1;
    let best = 0.75;
    for (const e of state.enemies) {
      if (!isActive(e) || state.visible[Math.floor(e.y) * level.width + Math.floor(e.x)] !== 1) continue;
      const d = Math.min(Math.hypot(e.x - ground.x, e.y - ground.y), Math.hypot(e.x - chest.x, e.y - chest.y));
      if (d < best) {
        best = d;
        target = e.id;
      }
    }
    return target >= 0 ? { type: 'engage', target } : { type: 'walkTo', x: ground.x, y: ground.y };
  };

  window.tenebrae = {
    get tick() {
      return state.tick;
    },
    get player() {
      const { x, y, moving, health, faith, water, bell, action } = state.player;
      return { x, y, moving, health, faith, water, bell, action };
    },
    get enemies() {
      return state.enemies.map(({ id, kind, mode, hp, x, y }) => ({ id, kind, mode, hp, x, y }));
    },
    get outcome() {
      return state.outcome;
    },
    get hash() {
      return hashState(state);
    },
    get log() {
      return log;
    },
    get drawCalls() {
      return view.drawCalls;
    },
    triangles: view.triangles,
    project(x, y, height) {
      // Invert pick by sampling: pick is affine in client coordinates.
      const o = view.pick(0, 0, height);
      const a = view.pick(100, 0, height);
      const b = view.pick(0, 100, height);
      const ax = (a.x - o.x) / 100;
      const ay = (a.y - o.y) / 100;
      const bx = (b.x - o.x) / 100;
      const by = (b.y - o.y) / 100;
      const det = ax * by - bx * ay;
      const dx = x - o.x;
      const dy = y - o.y;
      return { x: (dx * by - bx * dy) / det, y: (ax * dy - dx * ay) / det };
    },
  };

  const ready = (): void => {
    document.documentElement.dataset.ready = '1';
    document.documentElement.dataset.seed = String(params.seed);
  };

  if (params.freeze !== null) {
    // Visual tests: advance to the tick, hold one frame, take no input.
    const all: TimedEvent[] = [];
    while (state.tick < params.freeze) {
      tick();
      all.push(...recent.filter((e) => e.tick === state.tick));
    }
    recent = all.filter((e) => state.tick - e.tick < EVENT_MEMORY);
    const hold = (): void => draw(1, 0);
    window.addEventListener('resize', () => {
      resize();
      hold();
    });
    hold();
    ready();
    return;
  }

  attachPointer(canvas, resolve, queue, audio.start);
  window.addEventListener('resize', resize);

  let last = performance.now();
  let acc = 0;
  let first = true;
  const loop = (now: number): void => {
    const dt = Math.min(0.25, (now - last) / 1000);
    last = now;
    acc += dt;
    while (acc >= TICK_SECONDS) {
      tick();
      acc -= TICK_SECONDS;
    }
    draw(acc / TICK_SECONDS, first ? 0 : dt);
    if (first) {
      first = false;
      ready();
    }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}

registerSW({ immediate: true });
boot();
