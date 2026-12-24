// PenguinMod Desktop (section 504): decoded audio -> an Ogg Opus file. The encoder is libopus (BSD licence), which is
// part of Chromium, used through WebCodecs; this file only packs what it gives into the Ogg container (RFC 3533, 7845).

const RATE = 48000; // Opus always works at 48 kHz
const CHUNK = 48000;
const MAX_SEGMENTS = 255;
const NO_GRANULE = -1;

const CRC = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let r = i << 24;
  for (let k = 0; k < 8; k++) r = (r << 1) ^ (r & 0x80000000 ? 0x04c11db7 : 0);
  CRC[i] = r >>> 0;
}

const ascii = (text) => Uint8Array.from(text, (c) => c.charCodeAt(0));

const concat = (parts) => {
  const out = new Uint8Array(parts.reduce((n, part) => n + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
};

const page = (flags, granule, sequence, lacing, body) => {
  const header = new Uint8Array(27 + lacing.length);
  const view = new DataView(header.buffer);
  header.set(ascii('OggS'));
  header[5] = flags;
  view.setBigInt64(6, BigInt(granule), true);
  view.setUint32(14, 1, true); // stream number
  view.setUint32(18, sequence, true);
  header[26] = lacing.length;
  header.set(lacing, 27);
  const out = concat([header, ...body]);
  let crc = 0;
  for (let i = 0; i < out.length; i++) crc = ((crc << 8) ^ CRC[(crc >>> 24) ^ out[i]]) >>> 0;
  new DataView(out.buffer).setUint32(22, crc, true);
  return out;
};

/**
 * @param {Uint8Array} head - the OpusHead packet
 * @param {Array.<{data: Uint8Array, samples: number}>} packets - Opus packets and their length at 48 kHz
 * @param {number} end - the position the audio ends at (start delay included): players cut the rest
 * @returns {Uint8Array} the file
 */
export const muxOggOpus = (head, packets, end) => {
  const tags = concat([ascii('OpusTags'), new Uint8Array(8)]); // no maker, no comments
  const pages = [page(2, 0, 0, [head.length], [head]), page(0, 0, 1, [tags.length], [tags])];
  let position = 0;
  let granule = NO_GRANULE;
  let lacing = [];
  let body = [];
  let continued = false;
  const close = (last) => {
    pages.push(page((continued ? 1 : 0) | (last ? 4 : 0), granule, pages.length, lacing, body));
    granule = NO_GRANULE;
    lacing = [];
    body = [];
  };
  packets.forEach(({data, samples}, i) => {
    position += samples;
    // a packet is split into segments of 255 bytes; the one below 255 ends it
    for (let at = 0; at <= data.length; at += 255) {
      if (lacing.length === MAX_SEGMENTS) {
        close(false);
        continued = at > 0;
      }
      const segment = data.subarray(at, at + 255);
      lacing.push(segment.length);
      body.push(segment);
    }
    granule = i === packets.length - 1 ? end : position;
  });
  close(true);
  return concat(pages);
};

/**
 * @returns {boolean} whether this browser has the encoder (Node has not)
 */
export const canEncodeOpus = () => typeof AudioEncoder !== 'undefined' && typeof AudioData !== 'undefined';

/**
 * @param {AudioBuffer} audio - mono or stereo, at 48 kHz
 * @param {number} bitrate - bits per second, on average
 * @returns {Promise.<Uint8Array>} the .ogg file; it decodes to exactly as many samples as went in
 */
export const encodeOggOpus = async (audio, bitrate) => {
  const {length, numberOfChannels} = audio;
  const packets = [];
  let head = null;
  let failed = null;
  const encoder = new AudioEncoder({
    output: (chunk, metadata) => {
      if (!head && metadata && metadata.decoderConfig) head = new Uint8Array(metadata.decoderConfig.description);
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      packets.push({data, samples: Math.round(chunk.duration * RATE / 1e6)});
    },
    error: (e) => {
      failed = e;
    }
  });
  try {
    encoder.configure({
      codec: 'opus',
      sampleRate: RATE,
      numberOfChannels,
      bitrate,
      bitrateMode: 'variable',
      opus: {format: 'opus', application: 'audio', complexity: 10, frameDuration: 20000}
    });
    // The encoder starts late (its start delay), so it needs that much silence after the end to give out everything
    const padded = length + 4800;
    for (let at = 0; at < padded && !failed; at += CHUNK) {
      const n = Math.min(CHUNK, padded - at);
      const data = new Float32Array(n * numberOfChannels);
      for (let c = 0; c < numberOfChannels; c++) {
        data.set(audio.getChannelData(c).subarray(at, at + n), c * n);
      }
      const samples = new AudioData({
        format: 'f32-planar', sampleRate: RATE, numberOfFrames: n, numberOfChannels, timestamp: at / RATE * 1e6, data
      });
      encoder.encode(samples);
      samples.close();
      // a long song is not queued up as a whole
      while (encoder.encodeQueueSize > 8 && !failed) await new Promise((resolve) => setTimeout(resolve, 0));
    }
    if (!failed) await encoder.flush();
  } catch (e) {
    failed = failed || e;
  }
  if (encoder.state !== 'closed') encoder.close();
  if (failed) throw failed;
  if (!head) throw new Error('no Opus header');
  const end = new DataView(head.buffer, head.byteOffset).getUint16(10, true) + length;
  let position = 0;
  const needed = [];
  for (const packet of packets) {
    if (position >= end) break;
    needed.push(packet);
    position += packet.samples;
  }
  if (position < end) throw new Error('the Opus encoder gave out too little');
  return muxOggOpus(head, needed, end);
};
