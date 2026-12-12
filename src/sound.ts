export const soundTypes = ['Rain', 'Harp', 'Drops', 'Splash', 'Downpour'] as const
type SoundType = typeof soundTypes[number]

// D major pentatonic. Render each string once so a drop only starts one voice.
const strings = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24, 26, 28, 31, 33, 36]

function pluck(ctx: AudioContext, semitones: number) {
  const hz = 146.832 * 2 ** (semitones / 12)
  const rate = ctx.sampleRate
  const decay = .37 * (294 / hz) ** .42
  const buffer = ctx.createBuffer(1, Math.ceil(6 * decay * rate), rate)
  const samples = buffer.getChannelData(0)

  // A pluck near the bridge excites a series of slightly stretched harmonics.
  // The high partials die away first, leaving the warm fundamental ringing.
  for (let n = 1; n <= 15 && n * hz < 11500; n++) {
    const frequency = hz * n * Math.sqrt(1 + .000039 * (n*n - 1))
    const step = 2 * Math.PI * frequency / rate
    const sustain = decay / n ** .91
    const damping = Math.exp(-1 / (sustain * rate))
    let amplitude = Math.sin(.19 * Math.PI * n) / n ** 1.59
    const length = Math.min(samples.length, Math.ceil(8 * sustain * rate))
    for (let i = 0; i < length; i++) {
      samples[i] += Math.sin(i * step) * amplitude
      amplitude *= damping
    }
  }

  let noise = 0
  for (let i = 0; i < samples.length; i++) {
    const t = i / rate
    if (t < .035) {
      noise = .72 * noise + .28 * (Math.random() * 2 - 1)
      samples[i] += .18 * noise * Math.exp(-t * 160)
    }
    samples[i] *= Math.min(1, t / .002, (samples.length-i) / (.025 * rate))
  }
  return buffer
}

// Minnaert resonance and van den Doel's damping model, with radius in metres.
// A bubble approaching the surface can glide up in pitch as it rings out.
function bubble(buffer: AudioBuffer, channel: number, start: number, radius: number, amount: number, rise: number) {
  const rate = buffer.sampleRate
  const samples = buffer.getChannelData(channel)
  const offset = Math.round(start * rate)
  const hz = 3 / radius
  const damping = .13 / radius + .0072 / radius ** 1.5
  const length = Math.min(samples.length - offset, Math.ceil(6 * rate / damping))
  for (let i = 0; i < length; i++) {
    const t = i / rate
    const envelope = Math.exp(-t * damping)
    const phase = 2 * Math.PI * hz * (t + rise * (t - (1 - envelope) / damping))
    samples[offset+i] += amount * Math.sin(phase) * envelope * Math.min(1, t * hz * 2)
  }
}

// Brief, broadband contact with the surface before the cavity closes.
function impact(buffer: AudioBuffer, channel: number, start: number, decay: number, amount: number) {
  const rate = buffer.sampleRate
  const samples = buffer.getChannelData(channel)
  const offset = Math.round(start * rate)
  const length = Math.min(samples.length - offset, Math.ceil(6 * decay * rate))
  const cutoff = 1 - Math.exp(-2 * Math.PI * (900 + 3300 * Math.random()) / rate)
  const bass = 1 - Math.exp(-2 * Math.PI * 430 / rate)
  const falloff = Math.exp(-1 / (rate * decay))
  let patter = 0
  let rush = 0
  for (let i = 0; i < length; i++) {
    patter += cutoff * (Math.random() * 2 - 1 - patter)
    rush += bass * (patter - rush)
    samples[offset+i] += amount * (.78 * patter + 1.5 * rush) * Math.min(1, i / (rate * .0004))
    amount *= falloff
  }
}

function waterHit(ctx: AudioContext, splash: boolean) {
  const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * (splash ? .42 : .19)), ctx.sampleRate)
  const radius = .002 + Math.random() * .0036
  impact(buffer, 0, 0, splash ? .055 : .006, .85)
  bubble(buffer, 0, .004 + 1.6 * radius, radius, splash ? .36 : .77, .12 + .26 * Math.random())
  const count = splash ? 38 : 3
  for (let i = 0; i < count; i++) {
    const delay = .013 + (splash ? .22 : .065) * Math.random() ** 2
    bubble(buffer, 0, delay, .0006 + .0017 * Math.random(), .18 * Math.exp(-delay * 10), .12)
  }
  return buffer
}

// Scatter the quieter impacts in time and stereo. Pre-render each group so
// even a downpour needs only one extra audio source per visible drop.
function spray(ctx: AudioContext) {
  const tail = 2
  const buffer = ctx.createBuffer(2, Math.ceil(ctx.sampleRate * (tail + .12)), ctx.sampleRate)
  for (let channel = 0; channel < 2; channel++) {
    for (let i = 0; i < 52; i++) {
      // Cluster the first splashes near impact, then thin and soften the spray.
      const progress = Math.random() ** 1.5
      const delay = .002 + tail * progress
      const level = (.18 + .82 * Math.random() ** 2) * (1 - progress) ** 2
      impact(buffer, channel, delay, .003 + Math.random() * .016, level)
      if (Math.random() < .55) {
        const radius = .00052 + .0033 * Math.random() ** 3
        bubble(buffer, channel, delay + .006, radius, .36 * level, .08)
      }
    }
  }
  return buffer
}

function pick(bank: AudioBuffer[]) {
  return bank[Math.floor(Math.random() * bank.length)]
}

export class RainSound {
  private ctx = new AudioContext()
  private level = this.ctx.createGain()
  private send = this.ctx.createGain()
  private harp = strings.map(note => pluck(this.ctx, note))
  private drops = Array.from({length: 32}, () => waterHit(this.ctx, false))
  private splashes = Array.from({length: 12}, () => waterHit(this.ctx, true))
  private sprays = Array.from({length: 12}, () => spray(this.ctx))
  private lastHit = 0
  private overlap = 0

  constructor() {
    const ctx = this.ctx
    this.level.gain.value = 0
    this.level.connect(ctx.destination)
    const verb = ctx.createConvolver()
    const impulse = ctx.createBuffer(2,ctx.sampleRate*2,ctx.sampleRate)
    for (let i=0;i<2;i++) {
      const ir = impulse.getChannelData(i)
      for (let j=0;j<ir.length;j++) ir[j]=(Math.random()*2-1)*(1-j/ir.length)**4
    }
    verb.buffer = impulse
    this.send.gain.value=.32
    this.send.connect(verb).connect(this.level)
  }

  volume(amount:number) {
    this.level.gain.setTargetAtTime(amount,this.ctx.currentTime,.035)
  }

  active(enabled:boolean) {
    if (enabled) void this.ctx.resume()
    else {
      this.overlap = 0
      void this.ctx.suspend()
    }
  }

  hit(type: SoundType, pan: number, hue: number, height: number, rate: number, age: number) {
    const ctx = this.ctx
    // Preserve sub-frame spacing when two drops arrive during one display frame.
    const when = ctx.currentTime + Math.max(0, 1/60 - age)
    // Count recent impacts with a short exponential memory. The first drop
    // after silence sounds the same at every slider setting.
    const previous = this.overlap * Math.exp(-Math.max(0, when - this.lastHit) / .18)
    this.overlap = previous + 1
    this.lastHit = when

    const voice = ctx.createBufferSource()
    const pos = ctx.createStereoPanner()
    pos.pan.value = pan
    const gain = ctx.createGain()
    const energy = (height / 3) ** .17
    const density = Math.max(1, rate / 8)
    if (type === 'Harp') {
      const string = Math.round(7.5 + 3.8 * pan + 8 * (hue - .426))
      voice.buffer = this.harp[Math.max(0, Math.min(strings.length - 1, string))]
      gain.gain.value = .16 * energy / Math.sqrt(density)
      gain.gain.setTargetAtTime(0, when + .052, .92 / density)
    } else {
      const rain = type === 'Rain' || type === 'Downpour'
      // Steady rain keeps about 6 recent impacts at 35 drops/s and 12 at 70,
      // so the rush only joins in across the heavier half of the range.
      const depth = type === 'Downpour' ? 1 : Math.min(1, Math.max(0, previous - 5.5) / 6.5)
      const strength = energy * (.7 + .45 * Math.random())
      voice.buffer = pick(type === 'Splash' ? this.splashes : this.drops)
      voice.playbackRate.value = .87 + Math.random() * .29
      gain.gain.value = rain
        ? .23 * strength / (1 + depth * 5)
        : .21 * strength / Math.sqrt(density)
      if (rain && depth > .02) {
        const sprayVoice = ctx.createBufferSource()
        sprayVoice.buffer = pick(this.sprays)
        sprayVoice.playbackRate.value = .78 + .36 * Math.random()
        const wash = ctx.createGain()
        wash.gain.value = .25 * strength * depth / Math.sqrt(3 + previous)
        sprayVoice.connect(wash).connect(this.level)
        sprayVoice.start(when)
      }
    }
    voice.connect(gain).connect(pos)
    pos.connect(this.level)
    pos.connect(this.send)
    voice.start(when)
  }
}
