import { registerSW } from 'virtual:pwa-register';
import '../ui/base.css';
import { createAudio } from '../audio/engine.ts';
import { levelByName } from '../gen/crypt.ts';
import { attachPointer } from '../input/pointer.ts';
import { createView, type Snapshot, type TimedEvent, type View } from '../render/renderer.ts';
import { TICK_SECONDS } from '../sim/constants.ts';
import { createState, hashState, isActive, type Command, type LoggedCommand, type Outcome, type SimState } from '../sim/state.ts';
import { step } from '../sim/step.ts';
import { createHud, type Armed } from '../ui/hud.ts';
import { parseDebugParams } from './params.ts';

/** Read-only hooks for tests and the console. */
interface DebugHook {
  readonly tick: number;
  readonly player: { x: number; y: number; moving: boolean; health: number; faith: number; water: number; salt: number; bell: number; sight: boolean; action: string };
  readonly doors: readonly boolean[];
  /** Salted tiles, as [x, y] pairs. */
  readonly salted: readonly (readonly [number, number])[];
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
  const { x, y, fx, fy, walked, moving, action, actionTick, riteTarget, sight } = state.player;
  return {
    player: { x, y, fx, fy, walked, moving, action, actionTick, riteTarget, sight },
    doors: state.doors.slice(),
    taken: state.taken.slice(),
    salt: state.salt,
    salted: state.salt.reduce((a, b) => a + b, 0),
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
  // A vial or the salt in hand: the next tap on the world uses it.
  let armed: Armed = 'none';
  let lastSalted = -1;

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
    // Two taps on the eye within one tick would cancel out; keep one.
    if (c.type === 'sight' && pending.some((q) => q.type === 'sight')) return;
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
          onBlade: () => (armed = 'none'),
          onWater: () => (armed = armed !== 'water' && state.player.water > 0 ? 'water' : 'none'),
          onSalt: () => {
            armed = armed !== 'salt' && state.player.salt > 0 ? 'salt' : 'none';
            lastSalted = -1;
          },
          onBell: () => queue({ type: 'bell' }),
          onSight: () => queue({ type: 'sight' }),
          onAgain: () => {
            state = createState(level, params.seed);
            log = [];
            pending = [];
            recent = [];
            armed = 'none';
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
    if (armed === 'salt') {
      // Salt is drawn with the finger: one command per tile it crosses.
      const tx = Math.floor(ground.x);
      const ty = Math.floor(ground.y);
      const tile = ty * level.width + tx;
      if (tile === lastSalted) return null;
      lastSalted = tile;
      if (state.player.salt <= 1) armed = 'none';
      return { type: 'salt', x: tx, y: ty };
    }
    if (dragging) return { type: 'walkTo', x: ground.x, y: ground.y };
    if (armed === 'water') {
      armed = 'none';
      return { type: 'throw', x: ground.x, y: ground.y };
    }
    // A figure is tall: a tap on its chest lands on the floor well behind its feet. Test both.
    const chest = view.pick(clientX, clientY, 0.9);
    let target = -1;
    let best = 0.75;
    for (const e of state.enemies) {
      // What cannot be seen cannot be picked out: the dark hides everyone, and shades need the sight.
      if (!isActive(e) || state.visible[Math.floor(e.y) * level.width + Math.floor(e.x)] !== 1) continue;
      if (e.kind === 'shade' && !state.player.sight) continue;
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
      const { x, y, moving, health, faith, water, salt, bell, sight, action } = state.player;
      return { x, y, moving, health, faith, water, salt, bell, sight, action };
    },
    get doors() {
      return state.doors.slice();
    },
    get salted() {
      const out: [number, number][] = [];
      state.salt.forEach((v, i) => {
        if (v !== 0) out.push([i % level.width, Math.floor(i / level.width)]);
      });
      return out;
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

  // ?sight=1: the run begins with second sight open. It goes in the log like any command.
  if (params.sight) queue({ type: 'sight' });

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
