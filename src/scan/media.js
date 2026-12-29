// Turns the chosen photos and videos into still pictures. Everything stays in the browser.

const FULL_FRAME_DIAGONAL = 43.27;
const PHOTO_LENS = 26;
const VIDEO_LENS = 28;
const PICTURE_SIDE = 1024;
export const VIDEO_FRAMES = 14;

/** The 35 mm equivalent focal length a camera wrote into a JPEG, or null. */
export function lensFromJpeg(buffer) {
  const view = new DataView(buffer);
  if (view.byteLength < 4 || view.getUint16(0) !== 0xFFD8) return null;
  try {
    for (let at = 2; at + 4 < view.byteLength;) {
      const marker = view.getUint16(at);
      if ((marker & 0xFF00) !== 0xFF00 || marker === 0xFFDA) return null;
      if (marker === 0xFFE1 && view.getUint32(at + 4) === 0x45786966) {
        const tiff = at + 10;
        const little = view.getUint16(tiff) === 0x4949;
        const find = (offset, wanted) => {
          const count = view.getUint16(tiff + offset, little);
          for (let i = 0; i < count; i++) {
            const entry = tiff + offset + 2 + i * 12;
            if (view.getUint16(entry, little) === wanted) {
              return view.getUint16(entry + 2, little) === 3 ? view.getUint16(entry + 8, little) : view.getUint32(entry + 8, little);
            }
          }
          return null;
        };
        const details = find(view.getUint32(tiff + 4, little), 0x8769);
        const lens = details && find(details, 0xA405);
        return lens >= 8 && lens <= 200 ? lens : null;
      }
      at += 2 + view.getUint16(at + 2);
    }
  } catch { /* A cut-off header simply has no lens information. */ }
  return null;
}

function toPicture(source, width, height, lens) {
  const scale = Math.min(1, PICTURE_SIDE / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height);
  return { canvas, width: canvas.width, height: canvas.height, focal: lens / FULL_FRAME_DIAGONAL * Math.hypot(canvas.width, canvas.height) };
}

const once = (target, good, ms = 15000) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => finish(reject, new Error('Media timed out')), ms);
  const finish = (settle, value) => {
    clearTimeout(timer);
    target.removeEventListener(good, onGood);
    target.removeEventListener('error', onBad);
    settle(value);
  };
  const onGood = () => finish(resolve);
  const onBad = () => finish(reject, new Error('Media cannot be read'));
  target.addEventListener(good, onGood);
  target.addEventListener('error', onBad);
});

async function readVideo(file) {
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  const url = URL.createObjectURL(file);
  try {
    const ready = once(video, 'loadeddata');
    video.src = url;
    await ready;
    const length = Number.isFinite(video.duration) ? video.duration : 0;
    const count = length < 2 ? 1 : VIDEO_FRAMES;
    const pictures = [];
    for (let i = 0; i < count; i++) {
      const sought = once(video, 'seeked');
      video.currentTime = Math.max(.01, length * (i + .5) / count);
      await sought;
      pictures.push(toPicture(video, video.videoWidth, video.videoHeight, VIDEO_LENS));
    }
    return pictures;
  } finally {
    video.removeAttribute('src');
    URL.revokeObjectURL(url);
  }
}

export async function readFiles(files) {
  const pictures = [];
  for (const file of files) {
    if (file.type.startsWith('video/')) {
      pictures.push(...await readVideo(file));
    } else {
      const lens = lensFromJpeg(await file.slice(0, 262144).arrayBuffer());
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      pictures.push(toPicture(bitmap, bitmap.width, bitmap.height, lens ?? PHOTO_LENS));
      bitmap.close();
    }
  }
  return pictures;
}
