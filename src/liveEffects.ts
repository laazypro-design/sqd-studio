export type TrackEffectNodes = {
  source: MediaElementAudioSourceNode
  filter: BiquadFilterNode
  delay: DelayNode
  wet: GainNode
  feedback: GainNode
}
export function connectTrackEffects(element: HTMLAudioElement, context: AudioContext): TrackEffectNodes {
  const source = context.createMediaElementSource(element)
  const filter = context.createBiquadFilter()
  filter.type = 'lowpass'
  filter.frequency.value = 20000
  const delay = context.createDelay(1.5)
  delay.delayTime.value = 0.28
  const wet = context.createGain()
  wet.gain.value = 0
  const feedback = context.createGain()
  feedback.gain.value = 0
  source.connect(filter)
  filter.connect(context.destination)
  filter.connect(delay)
  delay.connect(wet)
  wet.connect(context.destination)
  delay.connect(feedback)
  feedback.connect(delay)
  return { source, filter, delay, wet, feedback }
}
export function updateTrackEffects(nodes: TrackEffectNodes, tone: number, echo: number) {
  const now = nodes.filter.context.currentTime
  const amount = Math.max(0, Math.min(100, echo)) / 100
  nodes.filter.frequency.setTargetAtTime(300 + Math.max(0, Math.min(100, tone)) * 197, now, 0.03)
  nodes.wet.gain.setTargetAtTime(amount * 0.65, now, 0.03)
  nodes.feedback.gain.setTargetAtTime(amount * 0.48, now, 0.03)
}
