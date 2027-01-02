import type { MasteringSettings, StoredTrack } from './persistence'
function writeString(view: DataView, offset: number, value: string) {
  for (let i=0;i<value.length;i++) view.setUint8(offset+i, value.charCodeAt(i))
}
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))
export async function exportWav(tracks: StoredTrack[], master = 1, mastering?: MasteringSettings): Promise<Blob> {
  const hasSolo = tracks.some(t => t.solo)
  const active = tracks.filter(t => !t.muted && (!hasSolo || t.solo) && t.blob.size)
  if (!active.length) throw new Error('Aucune piste audio à exporter.')
  const decoded: {track:StoredTrack; buffer:AudioBuffer}[] = []
  const ctx = new AudioContext()
  try {
    for (const track of active) decoded.push({track,buffer:await ctx.decodeAudioData(await track.blob.arrayBuffer())})
  } finally { await ctx.close() }
  const sampleRate = Math.max(44100, ...decoded.map(x => x.buffer.sampleRate))
  const dryDuration = Math.max(...decoded.map(x => x.track.offset + Math.max(0,Math.min(x.buffer.duration,x.track.trimEnd??x.buffer.duration)-Math.max(0,Math.min(x.buffer.duration,x.track.trimStart||0)))))
  const hasTail = decoded.some(x => (x.track.effects?.echo||0)>0 || (x.track.effects?.reverb||0)>0)
  const duration = dryDuration + (hasTail ? 3 : 0)
  if (!Number.isFinite(duration) || duration <= 0) throw new Error('Durée du mixage invalide.')
  const frames = Math.ceil(duration * sampleRate), channels = 2, dataBytes = frames * channels * 2
  if (!Number.isSafeInteger(frames) || dataBytes > 0xffffffff - 36) throw new Error('Ce mixage est trop volumineux pour un fichier WAV standard. Réduis la durée du projet.')
  const output = new OfflineAudioContext(channels, frames, sampleRate)
  const masterBus=output.createGain()
  masterBus.connect(output.destination)
  for (const {track,buffer} of decoded) {
    const fx = {...{tone:100,echo:0,reverb:0,pan:0},...track.effects}
    const source = output.createBufferSource(); source.buffer = buffer
    const filter = output.createBiquadFilter(); filter.type='lowpass'; filter.frequency.value=300+clamp(fx.tone,0,100)*197
    const gain = output.createGain()
    const masterGain=clamp(master,0,1)
    const points=[...(track.volumeAutomation||[])].sort((a,b)=>a.time-b.time)
    const sourceStart=clamp(track.trimStart||0,0,buffer.duration)
    const sourceEnd=clamp(track.trimEnd??buffer.duration,sourceStart,buffer.duration)
    const clipLength=Math.max(0,sourceEnd-sourceStart)
    const start=Math.max(0,track.offset), end=start+clipLength
    const fadeIn=Math.min(Math.max(0,track.fadeIn||0),clipLength)
    const fadeOut=Math.min(Math.max(0,track.fadeOut||0),clipLength)
    const volumeAt=(time:number)=>{
      let value=track.volume
      if(points.length){
        if(time<=points[0].time)value=points[0].value
        else if(time>=points[points.length-1].time)value=points[points.length-1].value
        else{
          const right=points.findIndex(point=>point.time>=time)
          const left=points[right-1],next=points[right]
          const ratio=(time-left.time)/Math.max(.0001,next.time-left.time)
          value=left.value+(next.value-left.value)*ratio
        }
      }
      const local=time-start
      const fadeInGain=fadeIn>0?clamp(local/fadeIn,0,1):1
      const fadeOutGain=fadeOut>0?clamp((clipLength-local)/fadeOut,0,1):1
      return clamp(value/100,0,1)*masterGain*fadeInGain*fadeOutGain
    }
    const automationTimes=[start,end,...(fadeIn>0?[start+fadeIn]:[]),...(fadeOut>0?[end-fadeOut]:[]),...points.map(point=>point.time).filter(time=>time>start&&time<end)]
    const uniqueTimes=[...new Set(automationTimes)].sort((a,b)=>a-b)
    gain.gain.setValueAtTime(volumeAt(start),start)
    for(const at of uniqueTimes.slice(1))gain.gain.linearRampToValueAtTime(volumeAt(at),at)
    const panner = output.createStereoPanner(); panner.pan.value=clamp(fx.pan/100,-1,1)
    const delay = output.createDelay(1.5); delay.delayTime.value=0.28
    const echoWet = output.createGain(); echoWet.gain.value=clamp(fx.echo,0,100)/100*0.65
    const feedback = output.createGain(); feedback.gain.value=clamp(fx.echo,0,100)/100*0.48
    const convolver = output.createConvolver()
    const impulseLength=Math.floor(sampleRate*1.8), impulse=output.createBuffer(2,impulseLength,sampleRate)
    for(let c=0;c<2;c++){const data=impulse.getChannelData(c);for(let i=0;i<impulseLength;i++)data[i]=(Math.random()*2-1)*Math.pow(1-i/impulseLength,2.4)}
    convolver.buffer=impulse
    const reverbWet=output.createGain(); reverbWet.gain.value=clamp(fx.reverb,0,100)/100*0.55
    source.connect(filter);filter.connect(gain);gain.connect(panner);panner.connect(masterBus)
    panner.connect(delay);delay.connect(echoWet);echoWet.connect(masterBus);delay.connect(feedback);feedback.connect(delay)
    panner.connect(convolver);convolver.connect(reverbWet);reverbWet.connect(masterBus)
    if(clipLength>0)source.start(Math.max(0,track.offset),sourceStart,clipLength)
  }
  if(mastering){
    const highpass=output.createBiquadFilter();highpass.type='highpass';highpass.frequency.value=28
    const bass=output.createBiquadFilter();bass.type='lowshelf';bass.frequency.value=120;bass.gain.value=clamp(mastering.bass,-6,6)
    const presence=output.createBiquadFilter();presence.type='peaking';presence.frequency.value=3200;presence.Q.value=0.8;presence.gain.value=clamp(mastering.presence,-6,6)
    const compressor=output.createDynamicsCompressor(), intensity=clamp(mastering.intensity,0,100)/100
    compressor.threshold.value=-12-12*intensity;compressor.knee.value=6;compressor.ratio.value=2+intensity*6;compressor.attack.value=0.003;compressor.release.value=0.18
    const limiter=output.createDynamicsCompressor();limiter.threshold.value=-1.2;limiter.knee.value=0;limiter.ratio.value=20;limiter.attack.value=0.001;limiter.release.value=0.08
    masterBus.disconnect();masterBus.connect(highpass);highpass.connect(bass);bass.connect(presence);presence.connect(compressor);compressor.connect(limiter);limiter.connect(output.destination)
  }
  const rendered=await output.startRendering(), wav=new ArrayBuffer(44+dataBytes), view=new DataView(wav)
  writeString(view,0,'RIFF');view.setUint32(4,36+dataBytes,true);writeString(view,8,'WAVE')
  writeString(view,12,'fmt ');view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,channels,true)
  view.setUint32(24,sampleRate,true);view.setUint32(28,sampleRate*channels*2,true);view.setUint16(32,channels*2,true);view.setUint16(34,16,true)
  writeString(view,36,'data');view.setUint32(40,dataBytes,true)
  const renderedChannels=Array.from({length:channels},(_,c)=>rendered.getChannelData(c))
  let p=44
  for(let i=0;i<frames;i++)for(let c=0;c<channels;c++){const sample=clamp(renderedChannels[c][i]||0,-1,1);view.setInt16(p,sample<0?sample*32768:sample*32767,true);p+=2}
  return new Blob([wav],{type:'audio/wav'})
}


/** Split an audio file at a time offset and return two independent WAV clips. */
export async function splitAudioBlob(blob: Blob, splitAt: number): Promise<[Blob, Blob]> {
  const context = new AudioContext()
  let decoded: AudioBuffer
  try {
    decoded = await context.decodeAudioData(await blob.arrayBuffer())
  } finally {
    await context.close()
  }
  const point = Math.round(splitAt * decoded.sampleRate)
  if (!Number.isFinite(point) || point < 1 || point >= decoded.length - 1) {
    throw new Error('Place la tête de lecture à l’intérieur du clip pour le couper.')
  }
  const encode = (start: number, end: number) => {
    const frames = end - start
    const channels = decoded.numberOfChannels
    const bytes = frames * channels * 2
    const buffer = new ArrayBuffer(44 + bytes)
    const view = new DataView(buffer)
    writeString(view, 0, 'RIFF'); view.setUint32(4, 36 + bytes, true); writeString(view, 8, 'WAVE')
    writeString(view, 12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true)
    view.setUint16(22, channels, true); view.setUint32(24, decoded.sampleRate, true)
    view.setUint32(28, decoded.sampleRate * channels * 2, true); view.setUint16(32, channels * 2, true)
    view.setUint16(34, 16, true); writeString(view, 36, 'data'); view.setUint32(40, bytes, true)
    let offset = 44
    for (let frame = start; frame < end; frame++) {
      for (let channel = 0; channel < channels; channel++) {
        const sample = clamp(decoded.getChannelData(channel)[frame], -1, 1)
        view.setInt16(offset, sample < 0 ? sample * 32768 : sample * 32767, true)
        offset += 2
      }
    }
    return new Blob([buffer], { type: 'audio/wav' })
  }
  return [encode(0, point), encode(point, decoded.length)]
}
