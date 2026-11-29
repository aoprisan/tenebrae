import {
  Color,
  Mesh,
  NearestFilter,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  Vector3,
  WebGLRenderer,
  WebGLRenderTarget,
  type BufferGeometry,
} from 'three';
import { flicker } from '../gen/noise.ts';
import { BELL_RADIUS, BLADE_REACH, LANTERN_RADIUS, RITE_TICKS, STRIDE, TICK_SECONDS, WATER_FLIGHT, WATER_RADIUS } from '../sim/constants.ts';
import type { EnemyKind, Level } from '../sim/level.ts';
import { ENEMY_SPECS, type EnemyMode, type PlayerAction, type SimEvent } from '../sim/state.ts';
import { buildCultist, buildPossessed, buildPriest, buildRing, buildShade, buildVial, LANTERN_DROP, LANTERN_PIVOT } from './actor.ts';
import { buildLevelGeometry, buildPickupGeometry, buildSaltGeometry } from './level-mesh.ts';
import { createPostMaterial, createSightTexture, createTextureArray, createWorldMaterial, MAX_LIGHTS, paletteVec } from './materials.ts';
import { PALETTE, rgb } from './palette.ts';

/** The short side of the offscreen target, in pixels (PLAN.md section 5). */
const SHORT_SIDE = 270;
/** World metres to target pixels. A tile is a 42x21 px diamond. */
const PIXELS_PER_METRE = 30;
const CAMERA_DISTANCE = 40;
const YAW = Math.PI / 4;
const PITCH = Math.PI / 6;

/** What the renderer reads of a body for one sim state. */
export interface Pose {
  x: number;
  y: number;
  fx: number;
  fy: number;
  walked: number;
}

export interface PlayerPose extends Pose {
  moving: boolean;
  action: PlayerAction;
  actionTick: number;
  riteTarget: number;
  sight: boolean;
}

export interface EnemyPose extends Pose {
  id: number;
  kind: EnemyKind;
  mode: EnemyMode;
  timer: number;
}

export interface VialPose {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  age: number;
}

/** A copy of everything the renderer needs from one sim state. */
export interface Snapshot {
  player: PlayerPose;
  enemies: EnemyPose[];
  vials: VialPose[];
  /** Per hidden door: opened. */
  doors: boolean[];
  /** Per pickup: taken. */
  taken: boolean[];
  /** The sim's salt grid (read only) and how many tiles of it are salted. */
  salt: Uint8Array;
  salted: number;
}

/** A sim event stamped with the tick count after the step that raised it. */
export interface TimedEvent {
  tick: number;
  event: SimEvent;
}

export interface FrameInput {
  /** The last two sim states; the frame shows `prev` blended towards `curr` by `alpha`. */
  prev: Snapshot;
  curr: Snapshot;
  alpha: number;
  /** Sim time in seconds, including the fraction of the current tick. */
  time: number;
  /** Line-of-sight grid from the sim. */
  visible: Uint8Array;
  /** Recent events, oldest first. Ones already shown are skipped. */
  events: readonly TimedEvent[];
  /** Real seconds since the last frame, for cosmetic easing. 0 snaps everything (frozen frames). */
  dt: number;
}

export interface View {
  resize(width: number, height: number): void;
  frame(input: FrameInput): void;
  /** Point under a client-space pixel on the horizontal plane at `height`, in grid coordinates. */
  pick(clientX: number, clientY: number, height?: number): { x: number; y: number };
  /** Forget all effects in flight: the run has started again. */
  reset(): void;
  /** Draw calls in the last frame, both passes. */
  readonly drawCalls: number;
  readonly triangles: { level: number; priest: number; possessed: number; cultist: number; shade: number };
}

export interface ViewOptions {
  seed: number;
  nopost: boolean;
}

/** One figure on screen, with the cosmetic state that eases its pose. */
interface Actor {
  mesh: Mesh;
  heading: number | null;
  stride: number;
  lean: number;
  squash: number;
  fall: number;
  /** Sim time of the last blow it took. */
  struck: number;
}

/** A short-lived flat glow: blade arc, splash, bell. */
interface Effect {
  mesh: Mesh;
  start: number;
  life: number;
  from: number;
  to: number;
}

const SHAKE_SECONDS = 0.35;
const FLASH_SECONDS = 0.14;

export function createView(canvas: HTMLCanvasElement, level: Level, options: ViewOptions): View {
  const renderer = new WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' });
  renderer.setClearColor(new Color(PALETTE.coal), 1);
  renderer.setPixelRatio(1);
  renderer.info.autoReset = false;

  const target = new WebGLRenderTarget(SHORT_SIDE, SHORT_SIDE, { magFilter: NearestFilter, minFilter: NearestFilter, depthBuffer: true });

  // Orthographic, yaw 45, pitch 30: the 2:1 dimetric view.
  const forward = new Vector3(-Math.cos(PITCH) * Math.sin(YAW), -Math.sin(PITCH), -Math.cos(PITCH) * Math.cos(YAW));
  const right = new Vector3().crossVectors(forward, new Vector3(0, 1, 0)).normalize();
  const up = new Vector3().crossVectors(right, forward).normalize();
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
  const focus = new Vector3();

  const atlas = createTextureArray(options.seed);
  const sight = createSightTexture(level.width, level.height);
  const sightBytes = sight.image.data as Uint8Array;
  const sightEase = new Float32Array(level.width * level.height);
  const world = createWorldMaterial(atlas, sight, level.width, level.height);

  const scene = new Scene();

  /** Every mesh shares one material; the flash uniform is set per mesh just before it draws. */
  function mesh(geometry: BufferGeometry, flash: () => number = () => 0, aura = 0): Mesh {
    const m = new Mesh(geometry, world);
    m.frustumCulled = false;
    m.onBeforeRender = () => {
      world.uniforms.uFlash.value = flash();
      world.uniforms.uAura.value = aura;
      world.uniformsNeedUpdate = true;
    };
    return m;
  }

  // The level is rebuilt when a hidden door opens; salt when salt is poured.
  let doorsBuilt = level.doors.map(() => false);
  const levelMesh = mesh(buildLevelGeometry(level, doorsBuilt));
  scene.add(levelMesh);
  let saltBuilt = 0;
  const saltMesh = mesh(buildSaltGeometry(level, new Uint8Array(0)));
  scene.add(saltMesh);
  const pickupGeometry = { water: buildPickupGeometry('water'), salt: buildPickupGeometry('salt') };
  const pickups = level.pickups.map((item) => {
    const m = mesh(pickupGeometry[item.kind]);
    m.position.set(item.x, 0, item.y);
    scene.add(m);
    return m;
  });

  function actor(geometry: BufferGeometry, aura = 0): Actor {
    const a: Actor = { mesh: mesh(geometry, () => flashOf(a), aura), heading: null, stride: 0, lean: 0, squash: 1, fall: 0, struck: -Infinity };
    // Heading first, then lean and roll about the figure's own axes.
    a.mesh.rotation.order = 'YXZ';
    scene.add(a.mesh);
    return a;
  }

  let now = 0;
  const flashOf = (a: Actor): number => {
    const age = now - a.struck;
    return age >= 0 && age < FLASH_SECONDS ? 1 - age / FLASH_SECONDS : 0;
  };

  const priestParts = buildPriest();
  const priest = actor(priestParts.body);
  const lantern = mesh(priestParts.lantern, () => flashOf(priest));
  lantern.position.set(...LANTERN_PIVOT);
  priest.mesh.add(lantern);

  const figures = { possessed: buildPossessed(), cultist: buildCultist(), shade: buildShade() };
  // Second sight shows which bodies are ridden.
  const figure = (kind: EnemyKind): Actor => actor(figures[kind].body, kind === 'possessed' ? 1 : 0);
  const enemies = level.enemies.map((spawn) => figure(spawn.kind));

  const tint = (name: Parameters<typeof rgb>[0]): [number, number, number] => {
    const [r, g, b] = rgb(name);
    return [r / 255, g / 255, b / 255];
  };
  const rings = {
    slash: buildRing(tint('bone'), 0.72, 0.3),
    splash: buildRing(tint('bone'), 0.8),
    bell: buildRing(tint('candle'), 0.93),
    rite: buildRing(tint('candle'), 0.86),
    rise: buildRing(tint('astralPale'), 0.7, 1, true),
    door: buildRing(tint('astralPale'), 0.9, 1, true),
  };
  let effects: Effect[] = [];
  let shakes: { start: number; power: number }[] = [];
  let shown = 0;

  const riteRing = mesh(rings.rite);
  riteRing.visible = false;
  scene.add(riteRing);
  const vialGeometry = buildVial();
  const vials: Mesh[] = [];

  const post = createPostMaterial(options.nopost);
  post.uniforms.tScene.value = target.texture;
  const postScene = new Scene();
  const quad = new Mesh(new PlaneGeometry(2, 2), post);
  quad.frustumCulled = false;
  postScene.add(quad);

  const lanternColor = paletteVec('candle');
  const flame = new Vector3();
  let ember = 1;
  let astral = 0;
  let drawCalls = 0;

  function spawn(geometry: BufferGeometry, x: number, y: number, z: number, life: number, from: number, to: number, start: number, heading = 0): void {
    const m = mesh(geometry);
    m.position.set(x, y, z);
    m.rotation.y = heading;
    scene.add(m);
    effects.push({ mesh: m, start, life, from, to });
  }

  function show({ tick, event }: TimedEvent, actors: readonly Actor[]): void {
    const at = (tick - 1) * TICK_SECONDS;
    switch (event.type) {
      case 'swing':
        if (event.who === -1) spawn(rings.slash, event.x, 1, event.y, 0.16, BLADE_REACH * 0.8, BLADE_REACH, at, Math.atan2(event.fx, event.fy));
        break;
      case 'hit': {
        const struck = event.who === -1 ? priest : actors[event.who];
        if (struck) struck.struck = at;
        // Kept subtle: a pixel for a blow given, two or three for a blow taken.
        shakes.push({ start: at, power: event.who === -1 ? 2.5 : 1 });
        break;
      }
      case 'splash':
        spawn(rings.splash, event.x, 0.06, event.y, 0.4, 0.3, WATER_RADIUS, at);
        break;
      case 'bell':
        spawn(rings.bell, event.x, 0.9, event.y, 0.6, 0.5, BELL_RADIUS, at);
        break;
      case 'shadeRise':
        spawn(rings.rise, event.x, 0.05, event.y, 0.9, 1.2, 0.2, at);
        break;
      case 'doorFound':
        // The wall that was not a wall goes, with a jolt.
        spawn(rings.door, event.x + 0.5, 0.05, event.y + 0.5, 0.9, 0.3, 3.5, at);
        shakes.push({ start: at, power: 2 });
        break;
      default:
        break;
    }
  }

  return {
    resize(width, height) {
      const scale = SHORT_SIDE / Math.min(width, height);
      const w = Math.max(1, Math.round(width * scale));
      const h = Math.max(1, Math.round(height * scale));
      renderer.setSize(w, h, false);
      target.setSize(w, h);
      camera.left = -w / 2 / PIXELS_PER_METRE;
      camera.right = w / 2 / PIXELS_PER_METRE;
      camera.top = h / 2 / PIXELS_PER_METRE;
      camera.bottom = -h / 2 / PIXELS_PER_METRE;
      camera.updateProjectionMatrix();
    },

    reset() {
      for (const e of effects) scene.remove(e.mesh);
      effects = [];
      shakes = [];
      shown = 0;
      // Shades that rose during the run go with it.
      for (const a of enemies.splice(level.enemies.length)) scene.remove(a.mesh);
      for (const a of [priest, ...enemies]) {
        a.heading = null;
        a.struck = -Infinity;
      }
    },

    frame({ prev, curr, alpha, time, visible, events, dt }) {
      now = time;
      const mix = (a: number, b: number): number => a + (b - a) * alpha;
      const ease = (rate: number): number => (dt > 0 ? 1 - Math.exp(-rate * dt) : 1);

      // Shades rise mid-run: give each new enemy a figure before anything refers to it.
      for (let i = enemies.length; i < curr.enemies.length; i++) enemies.push(figure(curr.enemies[i]?.kind ?? 'shade'));

      for (const e of events) {
        if (e.tick > shown) show(e, enemies);
      }
      shown = Math.max(shown, events[events.length - 1]?.tick ?? 0);

      if (curr.doors.some((open, d) => open !== doorsBuilt[d])) {
        doorsBuilt = curr.doors.slice();
        levelMesh.geometry.dispose();
        levelMesh.geometry = buildLevelGeometry(level, doorsBuilt);
      }
      if (curr.salted !== saltBuilt) {
        saltBuilt = curr.salted;
        saltMesh.geometry.dispose();
        saltMesh.geometry = buildSaltGeometry(level, curr.salt);
      }
      pickups.forEach((m, i) => (m.visible = !curr.taken[i]));

      // Second sight opens and closes over a third of a second.
      astral += ((curr.player.sight ? 1 : 0) - astral) * ease(9);
      world.uniforms.uAstral.value = astral;
      post.uniforms.uAstral.value = astral;
      post.uniforms.uTime.value = time;

      // Sight eases in and out so shadows sweep rather than pop from tile to tile.
      const k = ease(14);
      for (let i = 0; i < sightEase.length; i++) {
        const e = (sightEase[i] ?? 0) + ((visible[i] ?? 0) - (sightEase[i] ?? 0)) * k;
        sightEase[i] = e;
        sightBytes[i] = Math.round(e * 255);
      }
      sight.needsUpdate = true;

      /** Place a figure: turn to its heading, bob with its stride, ease into lean, crouch and fall. */
      const place = (a: Actor, p: Pose, q: Pose, moving: boolean, lean: number, squash: number, fall: number, tremble: number): void => {
        const want = Math.atan2(q.fx, q.fy);
        if (a.heading === null) a.heading = want;
        a.heading += Math.atan2(Math.sin(want - a.heading), Math.cos(want - a.heading)) * ease(12);
        a.stride += ((moving ? 1 : 0) - a.stride) * ease(8);
        a.lean += (lean - a.lean) * ease(14);
        a.squash += (squash - a.squash) * ease(10);
        a.fall += (fall - a.fall) * ease(7);
        const phase = (mix(p.walked, q.walked) / STRIDE) * Math.PI;
        const bob = Math.abs(Math.sin(phase)) * 0.045 * a.stride;
        a.mesh.position.set(mix(p.x, q.x) + tremble, bob + a.fall * 0.14, mix(p.y, q.y));
        a.mesh.rotation.set(a.lean * (1 - a.fall) - (a.fall * Math.PI) / 2, a.heading, Math.sin(phase) * 0.05 * a.stride * (1 - a.fall));
        a.mesh.scale.set(1, a.squash, 1);
      };

      const dead = curr.player.action === 'dead';
      const swinging = curr.player.action === 'swing';
      const praying = curr.player.action === 'rite';
      place(priest, prev.player, curr.player, curr.player.moving, swinging ? 0.3 : praying ? 0.12 : 0, 1, dead ? 1 : 0, 0);
      const phase = (mix(prev.player.walked, curr.player.walked) / STRIDE) * Math.PI;
      // The lantern swings with the walk and never quite hangs still.
      lantern.rotation.x = Math.sin(phase) * 0.3 * priest.stride + Math.sin(time * 1.3) * 0.04;
      lantern.rotation.z = Math.sin(time * 0.9 + 1) * 0.03;

      curr.enemies.forEach((e, i) => {
        const a = enemies[i];
        if (!a) return;
        const spec = ENEMY_SPECS[e.kind];
        let lean = 0;
        let squash = 1;
        let fall = 0;
        let tremble = 0;
        if (e.kind === 'shade') {
          // No feet, no stride: it drifts, gathers before it strikes, and thins to nothing when destroyed.
          lean = e.mode === 'windup' ? -0.3 + 0.8 * Math.max(0, 1 - (e.timer - alpha) / spec.windup) ** 3 : e.mode === 'flinch' ? -0.4 : 0.1;
          squash = e.mode === 'dead' ? 0.02 : e.mode === 'stagger' ? 0.8 : 1 + Math.sin(time * 1.7 + e.id) * 0.04;
          tremble = e.mode === 'stagger' ? Math.sin(time * 37 + e.id) * 0.02 : Math.sin(time * 1.1 + e.id * 2) * 0.03;
          place(a, prev.enemies[i] ?? e, e, false, lean, squash, 0, tremble);
          return;
        }
        switch (e.mode) {
          case 'idle':
            lean = e.kind === 'possessed' ? 0.08 + Math.sin(time * 0.8 + e.id) * 0.05 : 0;
            break;
          case 'chase':
          case 'flee':
            lean = e.kind === 'possessed' ? 0.2 : 0.12;
            break;
          case 'windup':
            // Rear back, then come down as the blow falls.
            lean = -0.4 + 0.9 * Math.max(0, 1 - (e.timer - alpha) / spec.windup) ** 3;
            break;
          case 'recover':
            lean = 0.45 * Math.min(1, e.timer / spec.recover);
            break;
          case 'flinch':
            lean = -0.35;
            break;
          case 'stagger':
            lean = 0.5;
            squash = 0.62;
            tremble = Math.sin(time * 37 + e.id) * 0.012;
            break;
          case 'freed':
            lean = 1.0;
            squash = 0.55;
            break;
          case 'dead':
            fall = 1;
            break;
        }
        place(a, prev.enemies[i] ?? e, e, e.mode === 'chase' || e.mode === 'flee', lean, squash, fall, tremble);
      });

      // The rite: a ring of light closing on the host.
      const host = praying ? curr.enemies[curr.player.riteTarget] : undefined;
      riteRing.visible = host !== undefined;
      if (host) {
        const done = Math.min(1, (curr.player.actionTick + alpha) / RITE_TICKS);
        const r = 1.3 - done * 0.9 + Math.sin(time * 9) * 0.04;
        riteRing.position.set(host.x, 0.05, host.y);
        riteRing.scale.set(r, 1, r);
      }

      curr.vials.forEach((v, i) => {
        let m = vials[i];
        if (!m) {
          m = mesh(vialGeometry);
          vials[i] = m;
          scene.add(m);
        }
        const t = Math.min(1, (v.age + alpha) / WATER_FLIGHT);
        m.position.set(v.x0 + (v.x1 - v.x0) * t, 1.1 * (1 - t) + Math.sin(t * Math.PI) * 1.4, v.y0 + (v.y1 - v.y0) * t);
        m.visible = true;
      });
      for (let i = curr.vials.length; i < vials.length; i++) {
        const m = vials[i];
        if (m) m.visible = false;
      }

      effects = effects.filter((e) => {
        const t = (time - e.start) / e.life;
        if (t >= 1 || t < -1) {
          scene.remove(e.mesh);
          return false;
        }
        const r = e.from + (e.to - e.from) * Math.sqrt(Math.max(0, t));
        e.mesh.visible = t >= 0;
        e.mesh.scale.set(r, 1, r);
        return true;
      });

      priest.mesh.updateMatrixWorld(true);
      flame.set(0, -LANTERN_DROP, 0).applyMatrix4(lantern.matrixWorld);

      // When the priest falls the lantern gutters to an ember: the dark closes in.
      ember += ((dead ? 0.32 : 1) - ember) * ease(1.5);
      const glow = flicker(options.seed, time) * ember;
      world.uniforms.uLantern.value.set(flame.x, Math.max(flame.y, 0.25), flame.z, LANTERN_RADIUS * (0.9 + 0.1 * glow));
      world.uniforms.uLanternColor.value.copy(lanternColor).multiplyScalar(2.4 * glow);
      level.lights.slice(0, MAX_LIGHTS).forEach((light, i) => {
        const power = 0.9 * flicker(options.seed + 97 * (light.id + 1), time);
        world.uniforms.uLights.value[i]?.set(light.x, light.height, light.y, power);
      });

      // Screen shake, in whole pixels, from blows landed within the last third of a second.
      shakes = shakes.filter((s) => time - s.start < SHAKE_SECONDS);
      let shake = 0;
      for (const s of shakes) if (time >= s.start) shake = Math.max(shake, s.power * (1 - (time - s.start) / SHAKE_SECONDS));
      const shakeX = Math.round(Math.sin(time * 97) * shake);
      const shakeY = Math.round(Math.cos(time * 71) * shake);

      // Follow the player, snapped to whole target pixels so static geometry does not shimmer.
      focus.set(mix(prev.player.x, curr.player.x), 0.8, mix(prev.player.y, curr.player.y));
      const sx = (Math.round(focus.dot(right) * PIXELS_PER_METRE) + shakeX) / PIXELS_PER_METRE;
      const sy = (Math.round(focus.dot(up) * PIXELS_PER_METRE) + shakeY) / PIXELS_PER_METRE;
      const sz = focus.dot(forward);
      camera.position
        .set(0, 0, 0)
        .addScaledVector(right, sx)
        .addScaledVector(up, sy)
        .addScaledVector(forward, sz - CAMERA_DISTANCE);
      camera.up.set(0, 1, 0);
      camera.lookAt(focus.copy(camera.position).add(forward));
      camera.updateMatrixWorld();

      // Grain steps at film rate, not display rate.
      post.uniforms.uFrame.value = Math.floor(time * 15);

      renderer.info.reset();
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      renderer.render(postScene, camera);
      drawCalls = renderer.info.render.calls;
    },

    pick(clientX, clientY, height = 0) {
      const rect = canvas.getBoundingClientRect();
      const nx = ((clientX - rect.left) / rect.width) * 2 - 1;
      const ny = 1 - ((clientY - rect.top) / rect.height) * 2;
      const origin = camera.position.clone().addScaledVector(right, nx * camera.right).addScaledVector(up, ny * camera.top);
      const t = (height - origin.y) / forward.y;
      return { x: origin.x + forward.x * t, y: origin.z + forward.z * t };
    },

    get drawCalls() {
      return drawCalls;
    },
    triangles: {
      level: levelMesh.geometry.getAttribute('position').count / 3,
      shade: figures.shade.triangles,
      priest: priestParts.triangles,
      possessed: figures.possessed.triangles,
      cultist: figures.cultist.triangles,
    },
  };
}
