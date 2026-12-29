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
  feedback.gain.value = 0.32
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
  nodes.filter.frequency.setTargetAtTime(300 + tone * 197, nodes.filter.context.currentTime, 0.03)
  nodes.wet.gain.setTargetAtTime(Math.max(0, Math.min(0.65, echo / 100 * 0.65)), nodes.wet.context.currentTime, 0.03)
}
