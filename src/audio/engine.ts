import { createPrng, nextFloat } from '../sim/prng.ts';
import type { SimEvent } from '../sim/state.ts';

export interface AudioEngine {
  /** Call from a user gesture; browsers keep audio suspended until then. */
  start(): void;
  /** Voice the events of one sim tick, heard from the listener's position. Reads only. */
  handle(events: readonly SimEvent[], listener: { x: number; y: number }): void;
}

/**
 * Everything is synthesised (PLAN.md section 6): a low drone, tape hiss, distant traffic,
 * footsteps on stone, and the sounds of a fight, all into a short stone-room echo.
 * Noise comes from the seeded PRNG.
 */
export function createAudio(seed: number): AudioEngine {
  let ctx: AudioContext | null = null;
  let noise: AudioBuffer | null = null;
  let room: GainNode | null = null;
  // What second sight changes: the pitch of the bed, the brightness of everything, the
  // length of the echo, and a swelling pad.
  const droneVoices: OscillatorNode[] = [];
  const echoes: GainNode[] = [];
  let veil: BiquadFilterNode | null = null;
  let swell: GainNode | null = null;

  function build(ac: AudioContext): void {
    const rng = createPrng(seed ^ 0xa0d10);
    noise = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
    const samples = noise.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = nextFloat(rng) * 2 - 1;

    const master = ac.createGain();
    master.gain.value = 0.8;
    const limiter = ac.createDynamicsCompressor();
    veil = ac.createBiquadFilter();
    veil.type = 'lowpass';
    veil.frequency.value = 18000;
    master.connect(veil).connect(limiter).connect(ac.destination);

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
      echoes.push(fb);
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
      droneVoices.push(osc);
    }
    const unease = ac.createOscillator();
    unease.type = 'triangle';
    unease.frequency.value = 58.27;
    const uneaseGain = ac.createGain();
    uneaseGain.gain.value = 0.1;
    lfo(0.043, 0.1, uneaseGain.gain);
    unease.connect(uneaseGain).connect(droneFilter);
    unease.start();
    droneVoices.push(unease);

    // The reversed feel: a dark pad whose level ramps up and cuts off, over and over, like
    // a reverb tail played backwards. Silent until the sight opens.
    const pad = ac.createBufferSource();
    pad.buffer = noise;
    pad.loop = true;
    const padBand = ac.createBiquadFilter();
    padBand.type = 'bandpass';
    padBand.frequency.value = 420;
    padBand.Q.value = 5;
    const ramp = ac.createGain();
    ramp.gain.value = 0.5;
    const saw = ac.createOscillator();
    saw.type = 'sawtooth';
    saw.frequency.value = 0.45;
    const sawDepth = ac.createGain();
    sawDepth.gain.value = 0.5;
    saw.connect(sawDepth).connect(ramp.gain);
    swell = ac.createGain();
    swell.gain.value = 0;
    pad.connect(padBand).connect(ramp).connect(swell).connect(master);
    pad.start();
    saw.start();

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

  /** A burst of filtered noise: scuffs, whooshes, splashes. */
  function burst(ac: AudioContext, type: BiquadFilterType, from: number, to: number, seconds: number, level: number, q = 1.2): void {
    if (!noise || !room) return;
    const t = ac.currentTime;
    const src = ac.createBufferSource();
    src.buffer = noise;
    const filter = ac.createBiquadFilter();
    filter.type = type;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(from, t);
    filter.frequency.exponentialRampToValueAtTime(to, t + seconds);
    const g = ac.createGain();
    g.gain.setValueAtTime(level, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + seconds);
    src.connect(filter).connect(g).connect(room);
    src.start(t, (from % 17) / 10, seconds + 0.05);
  }

  /** A pitched voice that glides from one frequency to another and dies away. */
  function tone(ac: AudioContext, type: OscillatorType, from: number, to: number, seconds: number, level: number, delay = 0): void {
    if (!room) return;
    const t = ac.currentTime + delay;
    const osc = ac.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(from, t);
    osc.frequency.exponentialRampToValueAtTime(to, t + seconds);
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(level, t + Math.min(0.02, seconds / 4));
    g.gain.exponentialRampToValueAtTime(0.001, t + seconds);
    osc.connect(g).connect(room);
    osc.start(t);
    osc.stop(t + seconds + 0.05);
  }

  /** FM bell (PLAN.md section 6): an inharmonic modulator whose depth decays faster than the note. */
  function bell(ac: AudioContext): void {
    if (!room) return;
    const t = ac.currentTime;
    for (const [hz, level] of [
      [523, 0.5],
      [1046 * 1.003, 0.2],
    ] as const) {
      const carrier = ac.createOscillator();
      carrier.frequency.value = hz;
      const mod = ac.createOscillator();
      mod.frequency.value = hz * 1.41;
      const depth = ac.createGain();
      depth.gain.setValueAtTime(hz * 2.2, t);
      depth.gain.exponentialRampToValueAtTime(1, t + 1.6);
      mod.connect(depth).connect(carrier.frequency);
      const g = ac.createGain();
      g.gain.setValueAtTime(level, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 3);
      carrier.connect(g).connect(room);
      carrier.start(t);
      mod.start(t);
      carrier.stop(t + 3.1);
      mod.stop(t + 3.1);
    }
  }

  /** Second sight (PLAN.md section 6): the bed drops in pitch, the top goes, the tail lengthens. */
  function setSight(ac: AudioContext, on: boolean): void {
    const t = ac.currentTime;
    for (const osc of droneVoices) osc.detune.setTargetAtTime(on ? -700 : 0, t, 0.4);
    veil?.frequency.setTargetAtTime(on ? 1500 : 18000, t, 0.3);
    echoes.forEach((fb, i) => fb.gain.setTargetAtTime(on ? 0.72 : i === 0 ? 0.42 : 0.36, t, 0.3));
    swell?.gain.setTargetAtTime(on ? 0.5 : 0, t, 0.5);
  }

  function voice(ac: AudioContext, e: SimEvent, near: number): void {
    switch (e.type) {
      case 'sight':
        setSight(ac, e.on);
        if (e.on) tone(ac, 'sine', 880, 110, 1.2, 0.2);
        else tone(ac, 'sine', 110, 440, 0.5, 0.12);
        break;
      case 'shadeRise':
        // Cold, from nowhere in particular: it is not softened by distance.
        tone(ac, 'sine', 1244, 1175, 2.2, 0.07);
        tone(ac, 'sine', 1318, 1245, 2.2, 0.07);
        break;
      case 'salt':
        burst(ac, 'highpass', 5000, 3000, 0.12, 0.2);
        break;
      case 'doorFound':
        // Stone that was never there, going.
        burst(ac, 'lowpass', 300, 80, 1.4, 0.7);
        tone(ac, 'sine', 65, 49, 1.6, 0.5);
        break;
      case 'pickup':
        tone(ac, 'sine', 1320, 1320, 0.12, 0.12);
        tone(ac, 'sine', 1760, 1760, 0.2, 0.1, 0.08);
        break;
      case 'footstep':
        footstep(ac, e.variant, e.who === -1 ? 1 : 0.7 * near);
        break;
      case 'swing':
        if (e.who === -1) burst(ac, 'bandpass', 2400, 500, 0.14, 0.35, 2);
        else burst(ac, 'bandpass', 500, 1500, 0.2, 0.25 * near, 2);
        break;
      case 'hit':
        if (e.who === -1) {
          // A blow taken: a heavy body sound and a sour interval over it.
          tone(ac, 'sine', 120, 40, 0.25, 0.8);
          tone(ac, 'sawtooth', 311, 290, 0.3, 0.12);
          tone(ac, 'sawtooth', 330, 300, 0.3, 0.12);
        } else {
          tone(ac, 'sine', 180, 70, 0.12, 0.5);
          burst(ac, 'bandpass', 1800, 900, 0.07, 0.4);
        }
        break;
      case 'alert':
        // Something in the dark draws breath.
        burst(ac, 'bandpass', 300, 900, 0.7, 0.22 * near, 6);
        tone(ac, 'sawtooth', 70, 110, 0.7, 0.1 * near);
        break;
      case 'stagger':
        tone(ac, 'sawtooth', 160, 60, 0.6, 0.16);
        tone(ac, 'sawtooth', 167, 58, 0.6, 0.16);
        break;
      case 'death':
        tone(ac, 'sine', 90, 35, 0.5, 0.7);
        burst(ac, 'lowpass', 600, 120, 0.4, 0.4);
        break;
      case 'riteStart':
        // The office, murmured: a low open fifth held for as long as the rite runs.
        tone(ac, 'triangle', 110, 110, 2, 0.16);
        tone(ac, 'triangle', 165, 165, 2, 0.1);
        break;
      case 'freed':
        // The only consonance in the game.
        tone(ac, 'sine', 220, 220, 2.4, 0.2);
        tone(ac, 'sine', 277.2, 277.2, 2.4, 0.14, 0.12);
        tone(ac, 'sine', 330, 330, 2.6, 0.14, 0.24);
        break;
      case 'riteBroken':
      case 'riteFail':
        tone(ac, 'square', 98, 92, 0.18, 0.12);
        break;
      case 'throw':
        burst(ac, 'bandpass', 900, 2600, 0.2, 0.2, 3);
        break;
      case 'splash':
        burst(ac, 'highpass', 2500, 6000, 0.35, 0.4);
        tone(ac, 'sine', 900, 300, 0.08, 0.2);
        break;
      case 'bell':
        bell(ac);
        break;
      case 'playerDied':
        tone(ac, 'sine', 55, 24, 3, 0.9);
        burst(ac, 'lowpass', 400, 60, 2.5, 0.5);
        break;
      case 'cleared':
        break;
    }
  }

  function footstep(ac: AudioContext, variant: number, level: number): void {
    if (!noise || !room || level <= 0.01) return;
    const t = ac.currentTime;
    // Scuff: a short band of noise. The variant shifts its colour so steps do not repeat.
    const src = ac.createBufferSource();
    src.buffer = noise;
    const band = ac.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 700 + variant * 160;
    band.Q.value = 1.2;
    const scuff = ac.createGain();
    scuff.gain.setValueAtTime(0.5 * level, t);
    scuff.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
    src.connect(band).connect(scuff).connect(room);
    src.start(t, variant * 0.37, 0.12);
    // Heel: a low thump.
    const heel = ac.createOscillator();
    heel.frequency.setValueAtTime(95 + variant * 6, t);
    heel.frequency.exponentialRampToValueAtTime(48, t + 0.07);
    const thump = ac.createGain();
    thump.gain.setValueAtTime(0.4 * level, t);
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
    handle(events, listener) {
      if (!ctx || ctx.state !== 'running') return;
      for (const e of events) {
        // Sounds with a place fade with distance; twelve metres is silence.
        const d = 'x' in e ? Math.hypot(e.x - listener.x, e.y - listener.y) : 0;
        voice(ctx, e, Math.max(0, 1 - d / 12));
      }
    },
  };
}
