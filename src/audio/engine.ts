import { createPrng, nextFloat } from '../sim/prng.ts';
import type { SimEvent } from '../sim/state.ts';

export interface AudioEngine {
  /** Call from a user gesture; browsers keep audio suspended until then. */
  start(): void;
  /** Voice the events of one sim tick. Reads only. */
  handle(events: readonly SimEvent[]): void;
}

/**
 * Everything is synthesised (PLAN.md section 6): a low drone, tape hiss, distant traffic,
 * and footsteps on stone into a short stone-room echo. Noise comes from the seeded PRNG.
 */
export function createAudio(seed: number): AudioEngine {
  let ctx: AudioContext | null = null;
  let noise: AudioBuffer | null = null;
  let room: GainNode | null = null;

  function build(ac: AudioContext): void {
    const rng = createPrng(seed ^ 0xa0d10);
    noise = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
    const samples = noise.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = nextFloat(rng) * 2 - 1;

    const master = ac.createGain();
    master.gain.value = 0.8;
    const limiter = ac.createDynamicsCompressor();
    master.connect(limiter).connect(ac.destination);

    // Stone-room echo: two feedback delays, darkened on each pass.
    room = ac.createGain();
    room.gain.value = 1;
    for (const [seconds, feedback] of [
      [0.113, 0.42],
      [0.187, 0.36],
    ] as const) {
      const delay = ac.createDelay(0.5);
      delay.delayTime.value = seconds;
      const damp = ac.createBiquadFilter();
      damp.type = 'lowpass';
      damp.frequency.value = 1400;
      const fb = ac.createGain();
      fb.gain.value = feedback;
      const wet = ac.createGain();
      wet.gain.value = 0.35;
      room.connect(delay).connect(damp).connect(fb).connect(delay);
      damp.connect(wet).connect(master);
    }
    room.connect(master);

    const lfo = (hz: number, depth: number, param: AudioParam): void => {
      const osc = ac.createOscillator();
      osc.frequency.value = hz;
      const amount = ac.createGain();
      amount.gain.value = depth;
      osc.connect(amount).connect(param);
      osc.start();
    };

    // Drone: A1 with a sub octave. Two saws a few cents apart beat slowly; a third voice
    // a semitone up drifts in and out underneath, so the bed never settles.
    const droneFilter = ac.createBiquadFilter();
    droneFilter.type = 'lowpass';
    droneFilter.frequency.value = 150;
    droneFilter.Q.value = 2;
    lfo(0.07, 50, droneFilter.frequency);
    const drone = ac.createGain();
    drone.gain.value = 0;
    drone.gain.linearRampToValueAtTime(0.5, ac.currentTime + 4);
    droneFilter.connect(drone).connect(master);
    for (const [hz, type, level] of [
      [55, 'sawtooth', 0.3],
      [55.4, 'sawtooth', 0.3],
      [27.5, 'sine', 0.55],
    ] as const) {
      const osc = ac.createOscillator();
      osc.type = type;
      osc.frequency.value = hz;
      const g = ac.createGain();
      g.gain.value = level;
      osc.connect(g).connect(droneFilter);
      osc.start();
    }
    const unease = ac.createOscillator();
    unease.type = 'triangle';
    unease.frequency.value = 58.27;
    const uneaseGain = ac.createGain();
    uneaseGain.gain.value = 0.1;
    lfo(0.043, 0.1, uneaseGain.gain);
    unease.connect(uneaseGain).connect(droneFilter);
    unease.start();

    const bed = (filterType: BiquadFilterType, hz: number, level: number): GainNode => {
      const src = ac.createBufferSource();
      src.buffer = noise;
      src.loop = true;
      const filter = ac.createBiquadFilter();
      filter.type = filterType;
      filter.frequency.value = hz;
      const g = ac.createGain();
      g.gain.value = level;
      src.connect(filter).connect(g).connect(master);
      src.start();
      return g;
    };
    // Tape hiss, and traffic somewhere above that swells and recedes.
    bed('highpass', 5000, 0.012);
    const traffic = bed('lowpass', 110, 0.3);
    lfo(0.031, 0.18, traffic.gain);
  }

  function footstep(ac: AudioContext, variant: number): void {
    if (!noise || !room) return;
    const t = ac.currentTime;
    // Scuff: a short band of noise. The variant shifts its colour so steps do not repeat.
    const src = ac.createBufferSource();
    src.buffer = noise;
    const band = ac.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 700 + variant * 160;
    band.Q.value = 1.2;
    const scuff = ac.createGain();
    scuff.gain.setValueAtTime(0.5, t);
    scuff.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
    src.connect(band).connect(scuff).connect(room);
    src.start(t, variant * 0.37, 0.12);
    // Heel: a low thump.
    const heel = ac.createOscillator();
    heel.frequency.setValueAtTime(95 + variant * 6, t);
    heel.frequency.exponentialRampToValueAtTime(48, t + 0.07);
    const thump = ac.createGain();
    thump.gain.setValueAtTime(0.4, t);
    thump.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
    heel.connect(thump).connect(room);
    heel.start(t);
    heel.stop(t + 0.12);
  }

  return {
    start() {
      if (!ctx) {
        try {
          ctx = new AudioContext();
          build(ctx);
        } catch (err) {
          console.error('audio unavailable', err);
          return;
        }
      }
      if (ctx.state === 'suspended') void ctx.resume();
    },
    handle(events) {
      if (!ctx || ctx.state !== 'running') return;
      for (const e of events) if (e.type === 'footstep') footstep(ctx, e.variant);
    },
  };
}
