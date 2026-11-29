import {
  ClampToEdgeWrapping,
  DataArrayTexture,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  NearestFilter,
  NoColorSpace,
  RedFormat,
  RepeatWrapping,
  RGBAFormat,
  ShaderMaterial,
  UnsignedByteType,
  Vector2,
  Vector3,
  Vector4,
  type Texture,
} from 'three';
import { generateTexture, TEXTURE_KINDS, TEXTURE_SIZE } from '../gen/textures.ts';
import { ASTRAL_ROWS, buildDitherLut, buildLumaLut, LUT_SIZE, MORTAL_ROWS } from './lut.ts';
import { rgb, type PaletteName } from './palette.ts';

export const MAX_LIGHTS = 4;

export function paletteVec(name: PaletteName): Vector3 {
  const [r, g, b] = rgb(name);
  return new Vector3(r / 255, g / 255, b / 255);
}

/** Every generated texture as one layer of an array texture, so the level stays one draw call. */
export function createTextureArray(seed: number): DataArrayTexture {
  const S = TEXTURE_SIZE;
  const data = new Uint8Array(S * S * 4 * TEXTURE_KINDS.length);
  TEXTURE_KINDS.forEach((kind, i) => data.set(generateTexture(kind, seed), i * S * S * 4));
  const tex = new DataArrayTexture(data, S, S, TEXTURE_KINDS.length);
  tex.format = RGBAFormat;
  tex.type = UnsignedByteType;
  tex.colorSpace = NoColorSpace;
  tex.wrapS = tex.wrapT = RepeatWrapping;
  tex.magFilter = NearestFilter;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

/** The sim's line-of-sight grid as a texture; linear filtering softens the shadow edge. */
export function createSightTexture(width: number, height: number): DataTexture {
  const tex = new DataTexture(new Uint8Array(width * height), width, height, RedFormat, UnsignedByteType);
  tex.colorSpace = NoColorSpace;
  tex.wrapS = tex.wrapT = ClampToEdgeWrapping;
  tex.magFilter = tex.minFilter = LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

const WORLD_VERT = /* glsl */ `
attribute float layer;
attribute vec3 tint;
attribute float glow;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec2 vUv;
varying float vLayer;
varying vec3 vTint;
varying float vGlow;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  vNormal = mat3(modelMatrix) * normal;
  vUv = uv;
  vLayer = layer;
  vTint = tint;
  vGlow = glow;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

// Darkness is the default: a fragment is black unless a light reaches it AND the sim says
// the player has line of sight to it.
const WORLD_FRAG = /* glsl */ `
uniform sampler2DArray uAtlas;
uniform sampler2D uSight;
uniform vec2 uGrid;
uniform vec4 uLantern;      // xyz position, w radius
uniform vec3 uLanternColor; // premultiplied by power
uniform vec4 uLights[${MAX_LIGHTS}];  // xyz position, w power
uniform vec3 uLightColor;
uniform float uLightRadius;
uniform vec3 uFlashColor;
uniform float uFlash;       // 0..1, set per mesh: a struck body blanches for a moment
uniform float uAura;        // 0..1, set per mesh: what second sight shows riding a host
uniform float uAstral;      // 0..1, second sight opening
varying vec3 vWorld;
varying vec3 vNormal;
varying vec2 vUv;
varying float vLayer;
varying vec3 vTint;
varying float vGlow;

float reach(vec3 p, float radius, vec3 n) {
  vec3 l = p - vWorld;
  float d = length(l);
  float a = clamp(1.0 - d / radius, 0.0, 1.0);
  float facing = max(dot(n, l / max(d, 1e-3)), 0.0) * 0.5 + 0.5;
  return pow(a, 1.25) * facing;
}

void main() {
  // Astral geometry exists only while second sight is open.
  if (vGlow > 1.5 && uAstral < 0.5) discard;
  vec3 n = normalize(vNormal);
  // Vertical faces take the sight of the open tile they look onto.
  float sight = texture(uSight, (vWorld.xz + n.xz * 0.5) / uGrid).r;
  sight = smoothstep(0.2, 0.75, sight);
  vec3 albedo = texture(uAtlas, vec3(vUv, vLayer)).rgb * vTint;
  vec3 light = uLanternColor * reach(uLantern.xyz, uLantern.w, n);
  for (int i = 0; i < ${MAX_LIGHTS}; i++) {
    light += uLightColor * uLights[i].w * reach(uLights[i].xyz, uLightRadius, n);
  }
  vec3 col = mix(albedo * light, vTint, min(vGlow, 1.0));
  // The possessed show in second sight whether or not the lantern reaches them.
  col = mix(col, vec3(0.62, 0.6, 0.8), uAura * uAstral * 0.85);
  col = mix(col, uFlashColor, uFlash) * sight;
  gl_FragColor = vec4(col, 1.0);
}`;

export interface WorldUniforms {
  uAtlas: { value: Texture };
  uSight: { value: Texture };
  uGrid: { value: Vector2 };
  uLantern: { value: Vector4 };
  uLanternColor: { value: Vector3 };
  uLights: { value: Vector4[] };
  uLightColor: { value: Vector3 };
  uLightRadius: { value: number };
  uFlashColor: { value: Vector3 };
  uFlash: { value: number };
  uAura: { value: number };
  uAstral: { value: number };
}

export function createWorldMaterial(atlas: Texture, sight: Texture, gridW: number, gridH: number): ShaderMaterial & { uniforms: WorldUniforms } {
  const uniforms: WorldUniforms = {
    uAtlas: { value: atlas },
    uSight: { value: sight },
    uGrid: { value: new Vector2(gridW, gridH) },
    uLantern: { value: new Vector4(0, 1, 0, 6) },
    uLanternColor: { value: new Vector3(1, 1, 1) },
    uLights: { value: Array.from({ length: MAX_LIGHTS }, () => new Vector4(0, -100, 0, 0)) },
    uLightColor: { value: paletteVec('candle') },
    uLightRadius: { value: 3.2 },
    uFlashColor: { value: paletteVec('bone') },
    uFlash: { value: 0 },
    uAura: { value: 0 },
    uAstral: { value: 0 },
  };
  // The spread is a shallow copy: the material shares these uniform objects, so writes through `uniforms` reach it.
  const material = new ShaderMaterial({ vertexShader: WORLD_VERT, fragmentShader: WORLD_FRAG, uniforms: { ...uniforms } });
  return material as ShaderMaterial & { uniforms: WorldUniforms };
}

function lutTexture(data: Uint8Array): DataTexture {
  const tex = new DataTexture(data, LUT_SIZE * LUT_SIZE, LUT_SIZE, RGBAFormat, UnsignedByteType);
  tex.colorSpace = NoColorSpace;
  tex.magFilter = tex.minFilter = NearestFilter;
  tex.needsUpdate = true;
  return tex;
}

const POST_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

// One fullscreen pass (PLAN.md section 5): grain, 4x4 Bayer dither, palette lookup, vignette.
// The vignette is itself dithered to coal, so only palette colours leave this shader.
// Second sight swaps the lookup to the astral rows, pixel by pixel as it opens, and bends
// the image with a slow distortion.
const POST_FRAG = /* glsl */ `
uniform sampler2D tScene;
uniform sampler2D tLutA;
uniform sampler2D tLutB;
uniform sampler2D tAstralA;
uniform sampler2D tAstralB;
uniform float uAstral;
uniform float uTime;
uniform vec3 uCoal;
uniform float uFrame;
uniform float uGrain;
uniform bool uRaw;
varying vec2 vUv;

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

float bayer(vec2 p) {
  const float m[16] = float[16](0.0, 8.0, 2.0, 10.0, 12.0, 4.0, 14.0, 6.0, 3.0, 11.0, 1.0, 9.0, 15.0, 7.0, 13.0, 5.0);
  ivec2 i = ivec2(mod(p, 4.0));
  return (m[i.x + i.y * 4] + 0.5) / 16.0;
}

void main() {
  vec2 bend = vec2(sin(vUv.y * 17.0 + uTime * 0.7), cos(vUv.x * 13.0 + uTime * 0.9)) * 0.007 * uAstral;
  vec3 c = texture2D(tScene, vUv + bend).rgb;
  if (uRaw) {
    gl_FragColor = vec4(c, 1.0);
    return;
  }
  vec2 px = floor(gl_FragCoord.xy);
  float lum = dot(c, vec3(0.3, 0.59, 0.11));
  c += (hash(px + uFrame * 17.0) - 0.5) * uGrain * (0.25 + lum);
  c = clamp(c, 0.0, 1.0);

  const float N = ${LUT_SIZE}.0;
  vec3 cell = floor(c * (N - 1.0) + 0.5);
  vec2 uv = vec2((cell.b * N + cell.r + 0.5) / (N * N), (cell.g + 0.5) / N);
  // As the sight opens, more and more pixels take the astral rows.
  bool astral = uAstral > hash(px * 0.37 + 3.1);
  vec4 first = astral ? texture2D(tAstralA, uv) : texture2D(tLutA, uv);
  vec3 second = astral ? texture2D(tAstralB, uv).rgb : texture2D(tLutB, uv).rgb;
  vec3 col = first.a > bayer(px) ? second : first.rgb;

  float edge = smoothstep(0.8, 1.45, length((vUv - 0.5) * 2.0));
  if (edge * 0.9 > bayer(px + 2.0)) col = uCoal;
  gl_FragColor = vec4(col, 1.0);
}`;

export interface PostUniforms {
  tScene: { value: Texture | null };
  tLutA: { value: Texture };
  tLutB: { value: Texture };
  tAstralA: { value: Texture };
  tAstralB: { value: Texture };
  uAstral: { value: number };
  uTime: { value: number };
  uCoal: { value: Vector3 };
  uFrame: { value: number };
  uGrain: { value: number };
  uRaw: { value: boolean };
}

export function createPostMaterial(raw: boolean): ShaderMaterial & { uniforms: PostUniforms } {
  const lut = buildDitherLut(MORTAL_ROWS);
  const astral = buildLumaLut(ASTRAL_ROWS);
  const uniforms: PostUniforms = {
    tScene: { value: null },
    tLutA: { value: lutTexture(lut.a) },
    tLutB: { value: lutTexture(lut.b) },
    tAstralA: { value: lutTexture(astral.a) },
    tAstralB: { value: lutTexture(astral.b) },
    uAstral: { value: 0 },
    uTime: { value: 0 },
    uCoal: { value: paletteVec('coal') },
    uFrame: { value: 0 },
    uGrain: { value: 0.07 },
    uRaw: { value: raw },
  };
  const material = new ShaderMaterial({
    vertexShader: POST_VERT,
    fragmentShader: POST_FRAG,
    uniforms: { ...uniforms },
    depthTest: false,
    depthWrite: false,
  });
  return material as ShaderMaterial & { uniforms: PostUniforms };
}
