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
} from 'three';
import { flicker } from '../gen/noise.ts';
import { LANTERN_RADIUS, STRIDE } from '../sim/constants.ts';
import type { Level } from '../sim/level.ts';
import { buildPriest, LANTERN_DROP, LANTERN_PIVOT } from './actor.ts';
import { buildLevelGeometry } from './level-mesh.ts';
import { createPostMaterial, createSightTexture, createTextureArray, createWorldMaterial, MAX_LIGHTS, paletteVec } from './materials.ts';
import { PALETTE } from './palette.ts';

/** The short side of the offscreen target, in pixels (PLAN.md section 5). */
const SHORT_SIDE = 270;
/** World metres to target pixels. A tile is a 42x21 px diamond. */
const PIXELS_PER_METRE = 30;
const CAMERA_DISTANCE = 40;
const YAW = Math.PI / 4;
const PITCH = Math.PI / 6;

/** What the renderer reads of the player for one sim state. */
export interface Pose {
  x: number;
  y: number;
  fx: number;
  fy: number;
  walked: number;
  moving: boolean;
}

export interface FrameInput {
  /** The last two sim states; the frame shows `prev` blended towards `curr` by `alpha`. */
  prev: Pose;
  curr: Pose;
  alpha: number;
  /** Sim time in seconds, including the fraction of the current tick. */
  time: number;
  /** Line-of-sight grid from the sim. */
  visible: Uint8Array;
  /** Real seconds since the last frame, for cosmetic easing. 0 snaps everything (frozen frames). */
  dt: number;
}

export interface View {
  resize(width: number, height: number): void;
  frame(input: FrameInput): void;
  /** Ground point under a client-space pixel, in grid coordinates. */
  pick(clientX: number, clientY: number): { x: number; y: number };
  /** Draw calls in the last frame, both passes. */
  readonly drawCalls: number;
  readonly triangles: { level: number; actor: number };
}

export interface ViewOptions {
  seed: number;
  nopost: boolean;
}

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
  const levelGeometry = buildLevelGeometry(level);
  const levelMesh = new Mesh(levelGeometry, world);
  levelMesh.frustumCulled = false;
  scene.add(levelMesh);

  const priest = buildPriest();
  const body = new Mesh(priest.body, world);
  const lantern = new Mesh(priest.lantern, world);
  lantern.position.set(...LANTERN_PIVOT);
  body.add(lantern);
  body.frustumCulled = lantern.frustumCulled = false;
  scene.add(body);

  const post = createPostMaterial(options.nopost);
  post.uniforms.tScene.value = target.texture;
  const postScene = new Scene();
  const quad = new Mesh(new PlaneGeometry(2, 2), post);
  quad.frustumCulled = false;
  postScene.add(quad);

  const lanternColor = paletteVec('candle');
  const flame = new Vector3();

  // Cosmetic state only: none of this feeds back into the sim.
  let heading: number | null = null;
  let stride = 0;
  let drawCalls = 0;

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

    frame({ prev, curr, alpha, time, visible, dt }) {
      const x = prev.x + (curr.x - prev.x) * alpha;
      const z = prev.y + (curr.y - prev.y) * alpha;
      const walked = prev.walked + (curr.walked - prev.walked) * alpha;
      const ease = (rate: number): number => (dt > 0 ? 1 - Math.exp(-rate * dt) : 1);

      // Sight eases in and out so shadows sweep rather than pop from tile to tile.
      const k = ease(14);
      for (let i = 0; i < sightEase.length; i++) {
        const e = (sightEase[i] ?? 0) + ((visible[i] ?? 0) - (sightEase[i] ?? 0)) * k;
        sightEase[i] = e;
        sightBytes[i] = Math.round(e * 255);
      }
      sight.needsUpdate = true;

      // The priest: turn towards the heading, bob and sway with each stride.
      const want = Math.atan2(curr.fx, curr.fy);
      if (heading === null) heading = want;
      const turn = Math.atan2(Math.sin(want - heading), Math.cos(want - heading));
      heading += turn * ease(12);
      stride += ((curr.moving ? 1 : 0) - stride) * ease(8);
      const phase = (walked / STRIDE) * Math.PI;
      body.position.set(x, Math.abs(Math.sin(phase)) * 0.045 * stride, z);
      body.rotation.set(0, heading, Math.sin(phase) * 0.05 * stride);
      // The lantern swings with the walk and never quite hangs still.
      lantern.rotation.x = Math.sin(phase) * 0.3 * stride + Math.sin(time * 1.3) * 0.04;
      lantern.rotation.z = Math.sin(time * 0.9 + 1) * 0.03;
      body.updateMatrixWorld(true);
      flame.set(0, -LANTERN_DROP, 0).applyMatrix4(lantern.matrixWorld);

      const glow = flicker(options.seed, time);
      world.uniforms.uLantern.value.set(flame.x, flame.y, flame.z, LANTERN_RADIUS * (0.9 + 0.1 * glow));
      world.uniforms.uLanternColor.value.copy(lanternColor).multiplyScalar(2.4 * glow);
      level.lights.slice(0, MAX_LIGHTS).forEach((light, i) => {
        const power = 0.9 * flicker(options.seed + 97 * (light.id + 1), time);
        world.uniforms.uLights.value[i]?.set(light.x, light.height, light.y, power);
      });

      // Follow the player, snapped to whole target pixels so static geometry does not shimmer.
      focus.set(x, 0.8, z);
      const sx = Math.round(focus.dot(right) * PIXELS_PER_METRE) / PIXELS_PER_METRE;
      const sy = Math.round(focus.dot(up) * PIXELS_PER_METRE) / PIXELS_PER_METRE;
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

    pick(clientX, clientY) {
      const rect = canvas.getBoundingClientRect();
      const nx = ((clientX - rect.left) / rect.width) * 2 - 1;
      const ny = 1 - ((clientY - rect.top) / rect.height) * 2;
      const origin = camera.position.clone().addScaledVector(right, nx * camera.right).addScaledVector(up, ny * camera.top);
      const t = -origin.y / forward.y;
      return { x: origin.x + forward.x * t, y: origin.z + forward.z * t };
    },

    get drawCalls() {
      return drawCalls;
    },
    triangles: { level: levelGeometry.getAttribute('position').count / 3, actor: priest.triangles },
  };
}
