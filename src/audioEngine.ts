import type { StoredTrack } from './persistence'
function writeString(view: DataView, offset: number, value: string) {
  for (let i=0;i<value.length;i++) view.setUint8(offset+i, value.charCodeAt(i))
}
export async function exportWav(tracks: StoredTrack[], master = 1, tone = 100, echo = 0): Promise<Blob> {
  const hasSolo = tracks.some(t => t.solo);
  const active = tracks.filter(t => !t.muted && (!hasSolo || t.solo) && t.blob.size);
  if (!active.length) throw new Error('Aucune piste audio à exporter.');
  const decoded: {track:StoredTrack; buffer:AudioBuffer}[] = [];
  const ctx = new AudioContext();
  try {
    for (const track of active) {
      const buffer = await ctx.decodeAudioData(await track.blob.arrayBuffer());
      decoded.push({track,buffer});
    }
  } finally { await ctx.close(); }
  const sampleRate = Math.max(44100, ...decoded.map(x => x.buffer.sampleRate));
  const echoAmount = Math.max(0, Math.min(100, echo)) / 100;
  const dryDuration = Math.max(...decoded.map(x => x.track.offset + x.buffer.duration));
  const duration = dryDuration + (echoAmount > 0 ? 3 : 0);
  if (!Number.isFinite(duration) || duration <= 0) throw new Error('Durée du mixage invalide.');
  const frames = Math.ceil(duration * sampleRate);
  const channels = 2;
  const dataBytes = frames * channels * 2;
  if (!Number.isSafeInteger(frames) || dataBytes > 0xffffffff - 36) {
    throw new Error('Ce mixage est trop volumineux pour un fichier WAV standard. Réduis la durée du projet.');
  }
  const output = new OfflineAudioContext(channels, frames, sampleRate);
  for (const {track,buffer} of decoded) {
    const source = output.createBufferSource();
    source.buffer = buffer;
    const filter = output.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 300 + Math.max(0,Math.min(100,tone)) * 197;
    const gain = output.createGain();
    gain.gain.value = Math.max(0,Math.min(1,track.volume/100))*Math.max(0,Math.min(1,master));
    const delay = output.createDelay(1.5);
    delay.delayTime.value = 0.28;
    const wet = output.createGain();
    wet.gain.value = echoAmount * 0.65;
    const feedback = output.createGain();
    feedback.gain.value = echoAmount * 0.48;
    source.connect(filter);
    filter.connect(gain);
    gain.connect(output.destination);
    gain.connect(delay);
    delay.connect(wet);
    wet.connect(output.destination);
    delay.connect(feedback);
    feedback.connect(delay);
    source.start(Math.max(0,track.offset));
  }
  const rendered = await output.startRendering();
  const wav = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(wav);
  writeString(view,0,'RIFF'); view.setUint32(4,36+dataBytes,true); writeString(view,8,'WAVE');
  writeString(view,12,'fmt '); view.setUint32(16,16,true); view.setUint16(20,1,true);
  view.setUint16(22,channels,true); view.setUint32(24,sampleRate,true);
  view.setUint32(28,sampleRate*channels*2,true); view.setUint16(32,channels*2,true);
  view.setUint16(34,16,true); writeString(view,36,'data'); view.setUint32(40,dataBytes,true);
  const renderedChannels = Array.from(
    {length:channels},
    (_,channel)=>rendered.getChannelData(Math.min(channel,rendered.numberOfChannels-1))
  );
  let p=44;
  for (let i=0;i<frames;i++) for (let channel=0;channel<channels;channel++) {
    const sample = Math.max(-1,Math.min(1,renderedChannels[channel][i] || 0));
    view.setInt16(p, sample < 0 ? sample*32768 : sample*32767, true); p+=2;
  }
  return new Blob([wav],{type:'audio/wav'});
}
