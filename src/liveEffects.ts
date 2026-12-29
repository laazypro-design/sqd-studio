import type { TrackEffects } from './persistence'

export type TrackEffectNodes = {
  source: MediaElementAudioSourceNode
  filter: BiquadFilterNode
  panner: StereoPannerNode
  delay: DelayNode
  echoWet: GainNode
  feedback: GainNode
  convolver: ConvolverNode
  reverbWet: GainNode
}

export function connectTrackEffects(element: HTMLAudioElement, context: AudioContext): TrackEffectNodes {
  const source = context.createMediaElementSource(element)
  const filter = context.createBiquadFilter()
  filter.type = 'lowpass'
  filter.frequency.value = 20000
  const panner = context.createStereoPanner()
  const delay = context.createDelay(1.5)
  delay.delayTime.value = 0.28
  const echoWet = context.createGain()
  const feedback = context.createGain()
  const convolver = context.createConvolver()
  const impulseLength = Math.floor(context.sampleRate * 1.8)
  const impulse = context.createBuffer(2, impulseLength, context.sampleRate)
  for (let channel = 0; channel < 2; channel++) {
    const data = impulse.getChannelData(channel)
    for (let i = 0; i < impulseLength; i++) {
      const decay = Math.pow(1 - i / impulseLength, 2.4)
      data[i] = (Math.random() * 2 - 1) * decay
    }
  }
  convolver.buffer = impulse
  const reverbWet = context.createGain()
  source.connect(filter)
  filter.connect(panner)
  panner.connect(context.destination)
  panner.connect(delay)
  delay.connect(echoWet)
  echoWet.connect(context.destination)
  delay.connect(feedback)
  feedback.connect(delay)
  panner.connect(convolver)
  convolver.connect(reverbWet)
  reverbWet.connect(context.destination)
  return { source, filter, panner, delay, echoWet, feedback, convolver, reverbWet }
}

export function updateTrackEffects(nodes: TrackEffectNodes, effects: TrackEffects) {
  const now = nodes.filter.context.currentTime
  const clamp = (value: number) => Math.max(0, Math.min(100, value)) / 100
  const echo = clamp(effects.echo)
  nodes.filter.frequency.setTargetAtTime(300 + clamp(effects.tone) * 19700, now, 0.03)
  nodes.panner.pan.setTargetAtTime(Math.max(-1, Math.min(1, effects.pan / 100)), now, 0.03)
  nodes.echoWet.gain.setTargetAtTime(echo * 0.65, now, 0.03)
  nodes.feedback.gain.setTargetAtTime(echo * 0.48, now, 0.03)
  nodes.reverbWet.gain.setTargetAtTime(clamp(effects.reverb) * 0.55, now, 0.03)
}
