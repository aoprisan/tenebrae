import { registerSW } from 'virtual:pwa-register';
import '../ui/base.css';
import { createAudio } from '../audio/engine.ts';
import { cryptLevel } from '../gen/crypt.ts';
import { attachPointer } from '../input/pointer.ts';
import { createView, type Pose, type View } from '../render/renderer.ts';
import { TICK_SECONDS } from '../sim/constants.ts';
import { createState, hashState, step, type Command, type LoggedCommand, type SimState } from '../sim/state.ts';
import { parseDebugParams } from './params.ts';

/** Read-only hooks for tests and the console. */
interface DebugHook {
  readonly tick: number;
  readonly player: { x: number; y: number; moving: boolean };
  readonly hash: string;
  readonly log: readonly LoggedCommand[];
  readonly drawCalls: number;
  readonly triangles: { level: number; actor: number };
}

declare global {
  interface Window {
    tenebrae?: DebugHook;
  }
}

function pose(state: SimState): Pose {
  const { x, y, fx, fy, walked, moving } = state.player;
  return { x, y, fx, fy, walked, moving };
}

function boot(): void {
  const params = parseDebugParams(location.search);
  const canvas = document.querySelector<HTMLCanvasElement>('#view');
  if (!canvas) throw new Error('missing #view canvas');

  // M1 has one level; ?level= starts to matter with M4.
  const level = cryptLevel();
  const state = createState(level, params.seed);
  const log: LoggedCommand[] = [];
  let pending: Command | null = null;
  let prev = pose(state);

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

  const tick = (): void => {
    const commands: Command[] = [];
    if (pending) {
      commands.push(pending);
      log.push({ tick: state.tick, command: pending });
      pending = null;
    }
    prev = pose(state);
    audio.handle(step(state, level, commands));
  };

  const draw = (alpha: number, dt: number): void => {
    view.frame({ prev, curr: pose(state), alpha, time: (state.tick - 1 + alpha) * TICK_SECONDS, visible: state.visible, dt });
  };

  const resize = (): void => view.resize(window.innerWidth, window.innerHeight);
  resize();

  window.tenebrae = {
    get tick() {
      return state.tick;
    },
    get player() {
      return { x: state.player.x, y: state.player.y, moving: state.player.moving };
    },
    get hash() {
      return hashState(state);
    },
    log,
    get drawCalls() {
      return view.drawCalls;
    },
    triangles: view.triangles,
  };

  const ready = (): void => {
    document.documentElement.dataset.ready = '1';
    document.documentElement.dataset.seed = String(params.seed);
  };

  if (params.freeze !== null) {
    // Visual tests: advance to the tick, hold one frame, take no input.
    while (state.tick < params.freeze) tick();
    const hold = (): void => draw(1, 0);
    window.addEventListener('resize', () => {
      resize();
      hold();
    });
    hold();
    ready();
    return;
  }

  // Only the latest tap per tick matters; a drag would otherwise flood the log.
  attachPointer(canvas, view.pick, (c) => (pending = c), audio.start);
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
