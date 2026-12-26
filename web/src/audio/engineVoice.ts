/**
 * Engine, turbo, wind and tunnel-echo sound.
 *
 * Design ref: 02_design.md section 6.11.1. Takes a BaseAudioContext so the
 * same graph can be rendered offline and its spectrum inspected. Like the
 * rest of audio/, it imports neither `three` nor `sim/`.
 */

export interface EngineVoiceState {
  speed: number; // [m/s]
  rpm: number;
  redlineRpm: number;
  gear: number;
  throttle: number; // [0, 1] as applied to the car, not the raw key
  cockpit: boolean; // heard from inside the car
  tunnelDepth: number; // 0 outside .. 1 deep inside
}

// Crank angles [deg] at which the cylinders fire over one 720-degree cycle:
// a 90-degree V6 with three crank pins fires at alternating 90/150 intervals.
const FIRING_ANGLES_DEG = [0, 90, 240, 330, 480, 570];
// Slight cylinder-to-cylinder differences; perfectly equal pulses sound synthetic.
const CYLINDER_STRENGTH = [1.0, 0.93, 1.05, 0.96, 1.02, 0.9];
// Weight added to the two lowest partials (once per cycle and once per
// revolution, ~90/180 Hz at racing revs). The even firing pulses alone leave
// nothing below ~270 Hz, which sounds thin.
const BODY_PARTIALS = [2.2, 2.6];
const PARTIALS = 160; // of the cycle frequency (rpm/120): reaches ~16 kHz at the redline

const SMOOTH_S = 0.03;
const LOAD_ATTACK_S = 0.05;
const LOAD_RELEASE_S = 0.12;
const TURBO_LAG_S = 0.35;

const ENGINE_LEVEL = 0.32;
// How hard the pulses drive the saturation (timbre), and the resulting loudness.
const DRIVE_ON = 0.55;
const DRIVE_OFF = 0.3;
const LEVEL_CLOSED_THROTTLE = 0.3; // relative to full throttle
const COCKPIT_ENGINE_LEVEL = 0.75;
const TURBO_LEVEL = 0.004;
const TURBO_HZ_AT_REDLINE = 5200;
const CRACKLE_LEVEL = 0.22;
const CRACKLE_MIN_RPM = 9000;

const UPSHIFT_CUT_GAIN = 0.15;
const UPSHIFT_CUT_S = 0.045;
const DOWNSHIFT_BLIP_GAIN = 1.5;
const DOWNSHIFT_BLIP_S = 0.09;

const WIND_REF_SPEED = 85; // [m/s] ~306 km/h
const WIND_LEVEL_COCKPIT = 0.05;
const WIND_LEVEL_CHASE = 0.02;

const OUTPUT_LEVEL = 0.75;
const ECHO_LEVEL = 3;
const ECHO_SECONDS = 1.3;

/**
 * One engine cycle as a Fourier series: a train of exhaust pulses at the
 * firing angles. `brightness` is the partial number where the pulses'
 * spectrum starts to roll off.
 */
function createFiringWave(ctx: BaseAudioContext, brightness: number, rolloff: number): PeriodicWave {
  const real = new Float32Array(PARTIALS + 1);
  const imag = new Float32Array(PARTIALS + 1);
  for (let n = 1; n <= PARTIALS; n++) {
    const pulse = 1 / (1 + (n / brightness) ** rolloff);
    FIRING_ANGLES_DEG.forEach((angle, cylinder) => {
      const phase = (2 * Math.PI * n * angle) / 720;
      real[n] += CYLINDER_STRENGTH[cylinder] * pulse * Math.cos(phase);
      imag[n] += CYLINDER_STRENGTH[cylinder] * pulse * Math.sin(phase);
    });
  }
  BODY_PARTIALS.forEach((weight, i) => {
    imag[i + 1] += weight;
  });
  return ctx.createPeriodicWave(real, imag);
}

/** Irregular short pops, looped; heard on a closed throttle at high revs. */
function createCrackleBuffer(ctx: BaseAudioContext): AudioBuffer {
  const seconds = 3;
  const buffer = ctx.createBuffer(1, seconds * ctx.sampleRate, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let t = 0.02; t < seconds - 0.03; t += 0.015 + Math.random() ** 2 * 0.16) {
    const start = Math.floor(t * ctx.sampleRate);
    const strength = 0.3 + 0.7 * Math.random();
    const decay = (0.002 + 0.004 * Math.random()) * ctx.sampleRate;
    const length = Math.floor(decay * 5);
    for (let i = 0; i < length; i++) data[start + i] += strength * (Math.random() * 2 - 1) * Math.exp(-i / decay);
  }
  return buffer;
}

/** Stereo decaying noise with a few early wall reflections. */
function createTunnelImpulse(ctx: BaseAudioContext): AudioBuffer {
  const length = Math.floor(ECHO_SECONDS * ctx.sampleRate);
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let channel = 0; channel < 2; channel++) {
    const data = buffer.getChannelData(channel);
    let smoothed = 0;
    for (let i = 0; i < length; i++) {
      const t = i / length;
      // Later reflections lose their highs: a one-pole lowpass that closes over time.
      smoothed += (Math.random() * 2 - 1 - smoothed) * (0.7 - 0.55 * t);
      data[i] = smoothed * Math.exp(-5.5 * t);
    }
    for (const [ms, gain] of [[11, 0.9], [23, 0.6], [37, 0.45]]) {
      data[Math.floor(((ms + channel * 3) / 1000) * ctx.sampleRate)] += gain;
    }
  }
  return buffer;
}

function createSaturationCurve(): Float32Array {
  const curve = new Float32Array(1025);
  for (let i = 0; i < curve.length; i++) curve[i] = Math.tanh(2.2 * ((i / (curve.length - 1)) * 2 - 1));
  return curve;
}

export class EngineVoice {
  private readonly oscillators: OscillatorNode[] = [];
  private readonly onLoadGain: GainNode;
  private readonly offLoadGain: GainNode;
  private readonly tone: BiquadFilterNode;
  private readonly shiftGain: GainNode;
  private readonly levelGain: GainNode;
  private readonly turbo: OscillatorNode;
  private readonly turboGain: GainNode;
  private readonly crackleGain: GainNode;
  private readonly windFilter: BiquadFilterNode;
  private readonly windGain: GainNode;
  private readonly echoGain: GainNode;
  private lastGear: number | null = null;

  /** @param noise a looping white-noise buffer, shared with the other sounds */
  constructor(
    private readonly ctx: BaseAudioContext,
    destination: AudioNode,
    noise: AudioBuffer,
  ) {
    const gain = (value: number, to: AudioNode | AudioParam): GainNode => {
      const node = ctx.createGain();
      node.gain.value = value;
      if (to instanceof AudioParam) node.connect(to);
      else node.connect(to);
      return node;
    };
    const filter = (type: BiquadFilterType, frequency: number, q: number, to: AudioNode, db = 0): BiquadFilterNode => {
      const node = ctx.createBiquadFilter();
      node.type = type;
      node.frequency.value = frequency;
      node.Q.value = q;
      node.gain.value = db;
      node.connect(to);
      return node;
    };
    const loop = (buffer: AudioBuffer, to: AudioNode, rate = 1): void => {
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.playbackRate.value = rate;
      source.connect(to);
      source.start();
    };

    const output = ctx.createDynamicsCompressor();
    output.threshold.value = -8;
    output.ratio.value = 3;
    output.attack.value = 0.004;
    output.release.value = 0.15;
    // The compressor adds its own make-up gain, hence a level well below 1.
    output.connect(gain(OUTPUT_LEVEL, destination));

    // Everything the exhaust emits goes to the listener and, in a tunnel, to the echo.
    const exhaust = gain(1, output);
    const echo = ctx.createConvolver();
    echo.buffer = createTunnelImpulse(ctx);
    echo.connect(output);
    this.echoGain = gain(0, echo);
    exhaust.connect(this.echoGain);

    // Firing pulses -> saturation -> exhaust resonances -> listener tone -> shift cut.
    this.shiftGain = gain(1, exhaust);
    // Loudness is set after the saturation, which would otherwise flatten it.
    this.levelGain = gain(0, this.shiftGain);
    this.tone = filter("lowpass", 6000, 0.5, this.levelGain);
    const resonance = filter("peaking", 280, 0.9, filter("peaking", 640, 1.4, filter("peaking", 1400, 1.8, this.tone, 3), 4), 7);
    const bass = filter("lowshelf", 260, 0.7, resonance, 7);
    const rumbleCut = filter("highpass", 45, 0.7, bass);
    const shaper = ctx.createWaveShaper();
    shaper.curve = createSaturationCurve();
    shaper.oversample = "2x";
    shaper.connect(rumbleCut);
    const flutter = gain(1, shaper);
    this.onLoadGain = gain(0, flutter);
    this.offLoadGain = gain(0, flutter);

    for (const [wave, target] of [
      [createFiringWave(ctx, 22, 1.5), this.onLoadGain],
      [createFiringWave(ctx, 7, 2.2), this.offLoadGain],
    ] as const) {
      const oscillator = ctx.createOscillator();
      oscillator.setPeriodicWave(wave);
      oscillator.connect(target);
      this.oscillators.push(oscillator);
    }

    // Combustion is never perfectly even: slow noise wobbles pitch and level.
    // (The gains look large because so little of the white noise passes 18 Hz.)
    const wobble = filter("lowpass", 18, 0.7, gain(4, flutter.gain));
    const detune = gain(500, this.oscillators[0].detune); // [cents]
    detune.connect(this.oscillators[1].detune);
    wobble.connect(detune);
    loop(noise, wobble, 0.83);
    // Gas roar, riding on the load level.
    const roar = filter("bandpass", 1100, 0.5, this.onLoadGain);
    loop(noise, gain(0.22, roar), 1.07);

    this.turboGain = gain(0, exhaust);
    this.turbo = ctx.createOscillator();
    this.turbo.connect(this.turboGain);

    this.crackleGain = gain(0, filter("bandpass", 900, 0.6, exhaust));
    loop(createCrackleBuffer(ctx), this.crackleGain);

    this.windGain = gain(0, output);
    this.windFilter = filter("bandpass", 400, 0.45, this.windGain);
    loop(noise, this.windFilter, 0.91);

    for (const oscillator of [...this.oscillators, this.turbo]) oscillator.start();
  }

  update(state: EngineVoiceState): void {
    const now = this.ctx.currentTime;
    const throttle = Math.min(1, Math.max(0, state.throttle));
    const revs = Math.min(1, state.rpm / state.redlineRpm);

    for (const oscillator of this.oscillators) {
      oscillator.frequency.setTargetAtTime(state.rpm / 120, now, SMOOTH_S);
    }

    // Louder and brighter with both load and revs.
    const loadTau = throttle > 0.5 ? LOAD_ATTACK_S : LOAD_RELEASE_S;
    const revLevel = 0.35 + 0.65 * revs ** 2;
    this.onLoadGain.gain.setTargetAtTime(DRIVE_ON * throttle, now, loadTau);
    this.offLoadGain.gain.setTargetAtTime(DRIVE_OFF * (1 - 0.7 * throttle), now, loadTau);
    const level = (LEVEL_CLOSED_THROTTLE + (1 - LEVEL_CLOSED_THROTTLE) * throttle) * revLevel * (state.cockpit ? COCKPIT_ENGINE_LEVEL : 1);
    this.levelGain.gain.setTargetAtTime(ENGINE_LEVEL * level, now, loadTau);
    const openTone = 1800 + 5200 * revs * (0.35 + 0.65 * throttle);
    this.tone.frequency.setTargetAtTime(state.cockpit ? openTone * 0.6 : openTone, now, loadTau);

    this.turbo.frequency.setTargetAtTime(TURBO_HZ_AT_REDLINE * (0.45 + 0.55 * revs * (0.6 + 0.4 * throttle)), now, TURBO_LAG_S);
    this.turboGain.gain.setTargetAtTime(TURBO_LEVEL * revs ** 2 * (0.3 + 0.7 * throttle), now, TURBO_LAG_S);

    const overrun = throttle < 0.1 && state.rpm > CRACKLE_MIN_RPM ? 1 : 0;
    this.crackleGain.gain.setTargetAtTime(CRACKLE_LEVEL * overrun, now, overrun ? 0.08 : 0.03);

    if (this.lastGear !== null && state.gear !== this.lastGear) this.playShift(state.gear > this.lastGear, now);
    this.lastGear = state.gear;

    const wind = Math.min(1.2, state.speed / WIND_REF_SPEED);
    this.windGain.gain.setTargetAtTime((state.cockpit ? WIND_LEVEL_COCKPIT : WIND_LEVEL_CHASE) * wind ** 2, now, 0.1);
    this.windFilter.frequency.setTargetAtTime(250 + 900 * wind, now, 0.1);

    this.echoGain.gain.setTargetAtTime(ECHO_LEVEL * state.tunnelDepth, now, 0.08);
  }

  /** Ignition cut on the way up, throttle blip on the way down. */
  private playShift(up: boolean, now: number): void {
    const { gain } = this.shiftGain;
    const hold = up ? UPSHIFT_CUT_S : DOWNSHIFT_BLIP_S;
    gain.cancelScheduledValues(now);
    gain.setTargetAtTime(up ? UPSHIFT_CUT_GAIN : DOWNSHIFT_BLIP_GAIN, now, up ? 0.006 : 0.015);
    gain.setTargetAtTime(1, now + hold, up ? 0.012 : 0.05);
  }
}
