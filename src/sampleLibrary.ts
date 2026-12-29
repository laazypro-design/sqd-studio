export async function createStarterSample(kind: 'kick' | 'snare' | 'hat' | 'bass'): Promise<Blob> {
  const sampleRate = 44100
  const length = sampleRate * (kind === 'bass' ? 2 : 1)
  const offline = new OfflineAudioContext(1, length, sampleRate)
  const output = offline.destination
  if (kind === 'kick' || kind === 'bass') {
    const oscillator = offline.createOscillator()
    const gain = offline.createGain()
    oscillator.type = kind === 'kick' ? 'sine' : 'triangle'
    oscillator.frequency.setValueAtTime(kind === 'kick' ? 130 : 55, 0)
    if (kind === 'kick') oscillator.frequency.exponentialRampToValueAtTime(38, 0.22)
    gain.gain.setValueAtTime(0.9, 0)
    gain.gain.exponentialRampToValueAtTime(0.001, kind === 'kick' ? 0.42 : 1.8)
    oscillator.connect(gain).connect(output)
    oscillator.start(0)
    oscillator.stop(kind === 'kick' ? 0.45 : 1.9)
  } else {
    const buffer = offline.createBuffer(1, length, sampleRate)
    const data = buffer.getChannelData(0)
    for (let i=0;i<length;i++) data[i] = Math.random() * 2 - 1
    const noise = offline.createBufferSource()
    const filter = offline.createBiquadFilter()
    const gain = offline.createGain()
    noise.buffer = buffer
    filter.type = kind === 'hat' ? 'highpass' : 'lowpass'
    filter.frequency.value = kind === 'hat' ? 7000 : 1800
    gain.gain.setValueAtTime(kind === 'hat' ? 0.22 : 0.55, 0)
    gain.gain.exponentialRampToValueAtTime(0.001, kind === 'hat' ? 0.12 : 0.28)
    noise.connect(filter).connect(gain).connect(output)
    noise.start(0)
    noise.stop(kind === 'hat' ? 0.14 : 0.3)
  }
  const rendered = await offline.startRendering()
  const pcm = rendered.getChannelData(0)
  const bytes = new ArrayBuffer(44 + pcm.length * 2)
  const view = new DataView(bytes)
  const write = (offset:number, value:string) => { for(let i=0;i<value.length;i++) view.setUint8(offset+i,value.charCodeAt(i)) }
  write(0,'RIFF'); view.setUint32(4,36+pcm.length*2,true); write(8,'WAVE')
  write(12,'fmt '); view.setUint32(16,16,true); view.setUint16(20,1,true); view.setUint16(22,1,true)
  view.setUint32(24,sampleRate,true); view.setUint32(28,sampleRate*2,true); view.setUint16(32,2,true); view.setUint16(34,16,true)
  write(36,'data'); view.setUint32(40,pcm.length*2,true)
  for(let i=0;i<pcm.length;i++) view.setInt16(44+i*2,Math.max(-1,Math.min(1,pcm[i]))*32767,true)
  return new Blob([bytes],{type:'audio/wav'})
}
