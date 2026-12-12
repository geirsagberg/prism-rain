export const soundTypes = ['Harp', 'Drops', 'Splash', 'Downpour'] as const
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

// A resonating air bubble rises in pitch as it collapses.
function bubble(buffer: AudioBuffer, start: number, hz: number, decay: number, amount: number) {
  const rate = buffer.sampleRate
  const samples = buffer.getChannelData(0)
  const offset = Math.floor(start * rate)
  const length = Math.min(samples.length - offset, Math.ceil(6 * decay * rate))
  for (let i = 0; i < length; i++) {
    const t = i / rate
    const phase = 2 * Math.PI * hz * (1.47 * t - .47 * decay * (1 - Math.exp(-t / decay)))
    samples[offset+i] += amount * Math.sin(phase) * Math.min(1, t * 1200) * Math.exp(-t / decay)
  }
}

function waterHit(ctx: AudioContext, splash: boolean) {
  const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * (splash ? .42 : .19)), ctx.sampleRate)
  const samples = buffer.getChannelData(0)
  let low = 0
  for (let i = 0; i < samples.length; i++) {
    const t = i / ctx.sampleRate
    const noise = Math.random()*2 - 1
    low += .24 * (noise - low)
    samples[i] = (low + .19*noise) * Math.min(1, t*650) * Math.exp(-t / (splash ? .07 : .008))
  }
  if (splash) {
    bubble(buffer, 0, 160 + Math.random()*130, .036, .38)
    for (let i = 0; i < 35; i++) {
      const delay = .25 * Math.random() ** 2
      bubble(buffer, delay, 530 + Math.random()*4200, .004 + Math.random()*.014, .15 * Math.exp(-delay*13))
    }
  } else {
    bubble(buffer, .002, 400 + Math.random()*570, .027, .85)
    bubble(buffer, .019, 1150 + Math.random()*650, .012, .19)
  }
  return buffer
}

export class RainSound {
  private ctx = new AudioContext()
  private level = this.ctx.createGain()
  private send = this.ctx.createGain()
  private patter = this.ctx.createGain()
  private harp = strings.map(note => pluck(this.ctx, note))
  private drops = Array.from({length: 12}, () => waterHit(this.ctx, false))
  private splashes = Array.from({length: 12}, () => waterHit(this.ctx, true))
  private pouring = this.ctx.createGain()

  constructor() {
    const ctx = this.ctx
    this.level.gain.value = 0
    this.level.connect(ctx.destination)
    const verb = ctx.createConvolver()
    const impulse = ctx.createBuffer(2,ctx.sampleRate*2,ctx.sampleRate)
    const noise = ctx.createBuffer(2,ctx.sampleRate*5,ctx.sampleRate)
    for (let i=0;i<2;i++) {
      const ir = impulse.getChannelData(i)
      const bed = noise.getChannelData(i)
      for (let j=0;j<ir.length;j++) ir[j]=(Math.random()*2-1)*(1-j/ir.length)**4
      for (let j=0;j<bed.length;j++) bed[j]=Math.random()*2-1
    }
    verb.buffer = impulse
    this.send.gain.value=.32
    this.send.connect(verb).connect(this.level)
    const air=ctx.createBufferSource()
    air.buffer=noise
    air.loop=true
    const filter=ctx.createBiquadFilter()
    filter.type='lowpass'
    filter.frequency.value=1750
    this.patter.gain.value=0
    air.connect(filter).connect(this.patter).connect(this.level)
    // Blend the wide patter with the lower rush of sustained rainfall.
    const rush = ctx.createBiquadFilter()
    rush.type = 'lowpass'
    rush.frequency.value = 480
    this.pouring.gain.value = 0
    air.connect(rush).connect(this.pouring).connect(this.level)
    air.start()
  }

  volume(amount:number) {
    this.level.gain.setTargetAtTime(amount,this.ctx.currentTime,.035)
  }

  active(enabled:boolean) {
    if (enabled) void this.ctx.resume()
    else void this.ctx.suspend()
  }

  hit(type: SoundType, pan: number, hue: number, height: number, rate: number, age: number) {
    const ctx = this.ctx
    const now = ctx.currentTime
    // Preserve sub-frame spacing when two drops arrive during one display frame.
    const when = now + Math.max(0, 1/60 - age)
    const voice = ctx.createBufferSource()
    const pos = ctx.createStereoPanner()
    pos.pan.value = pan
    const gain = ctx.createGain()
    const density = Math.max(1, rate / 8)
    const strength = (height / 3) ** .17 / Math.sqrt(density)
    if (type === 'Harp') {
      const string = Math.round(7.5 + 3.8 * pan + 8 * (hue - .426))
      voice.buffer = this.harp[Math.max(0, Math.min(strings.length - 1, string))]
      gain.gain.value = .16 * strength
      gain.gain.setTargetAtTime(0, when + .052, .92 / density)
    } else {
      const bank = type === 'Drops' ? this.drops : this.splashes
      voice.buffer = bank[Math.floor(Math.random() * bank.length)]
      voice.playbackRate.value = .86 + Math.random() * .3
      gain.gain.value = strength * (type === 'Drops' ? .21 : type === 'Splash' ? .19 : .085)
    }
    voice.connect(gain).connect(pos)
    pos.connect(this.level)
    pos.connect(this.send)
    voice.start(when)

    const intensity = Math.sqrt(rate / 70)
    const downpour = type === 'Downpour'
    this.bed(this.patter.gain, downpour ? .06 + .09 * intensity : .011 + .014 * rate / 70)
    this.bed(this.pouring.gain, downpour ? .1 + .19 * intensity : 0)
  }

  private bed(gain: AudioParam, amount: number) {
    const now = this.ctx.currentTime
    gain.cancelScheduledValues(now)
    gain.setTargetAtTime(amount, now, .085)
    gain.setTargetAtTime(0, now + .18, .27)
  }
}
