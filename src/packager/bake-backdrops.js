// PenguinMod Desktop (section 351): bitmap backdrops fitted to the stage (stretch, cover; section 356: also by whole numbers) are resampled
// once here, with the editor's resampler, to the size they are drawn at, so the game keeps only that copy and
// needs no resampling code. Not baked: vector backdrops, pixel art (drawn sharp at run time), backdrops at their
// own size, and ones already at that size. Sharpness: the drawn size times a factor that brings the stage up to
// the chosen limit (4K: 3840×2160, Full HD: 1920×1080, or the stage itself), never more pixels than the original
// has, and when growing at most the drawn size. Parts past the stage (cover, whole numbers) are cut away and the
// backdrop becomes a plain stretch: the same scale, since what is left is exactly the stage.
import {pmResamplePixels} from 'scratch-render/src/pm-resample.js';
import pmIsPixelArt from 'scratch-render/src/pm-pixel-art.js';
import pmFitScale from 'scratch-render/src/pm-backdrop-fit.js';
import sha256 from './sha256';

const LIMITS = {
  '4k': [3840, 2160],
  'fhd': [1920, 1080],
  'stage': null
};

export const decodeImage = async bytes => {
  const bitmap = await createImageBitmap(new Blob([bytes]));
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const context = canvas.getContext('2d');
  context.drawImage(bitmap, 0, 0);
  bitmap.close();
  return context.getImageData(0, 0, canvas.width, canvas.height);
};

const encode = async (pixels, width, height, type) => {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.getContext('2d').putImageData(new ImageData(pixels, width, height), 0, 0);
  const blob = await new Promise(resolve => canvas.toBlob(resolve, type, 0.95));
  return new Uint8Array(await blob.arrayBuffer());
};

/**
 * @param {JSZip} zip - the project, changed in place
 * @param {number} stageWidth - the game's stage size
 * @param {number} stageHeight - the game's stage size
 * @param {string} limit - '4k', 'fhd' or 'stage'
 * @returns {Promise<boolean>} whether anything changed
 */
export const bakeBackdrops = async (zip, stageWidth, stageHeight, limit) => {
  const projectFile = zip.file('project.json');
  if (!projectFile) return false;
  const project = JSON.parse(await projectFile.async('string'));
  const stage = (project.targets || []).find(target => target.isStage);
  if (!stage) return false;
  const cap = LIMITS[limit] === undefined ? LIMITS['4k'] : LIMITS[limit];
  const k = cap ? Math.max(1, Math.min(cap[0] / stageWidth, cap[1] / stageHeight)) : 1;
  let changed = false;
  const replaced = [];
  for (const costume of stage.costumes) {
    const fit = costume.pmFit;
    if (fit !== 'stretch' && fit !== 'cover') continue;
    if (costume.dataFormat !== 'png' && costume.dataFormat !== 'jpg') continue;
    const file = zip.file(costume.md5ext || `${costume.assetId}.${costume.dataFormat}`);
    if (!file) continue;
    let image;
    try {
      image = await decodeImage(await file.async('uint8array'));
    } catch (e) {
      continue;
    }
    const res = costume.bitmapResolution || 1;
    const sw = image.width;
    const sh = image.height;
    if (pmIsPixelArt(image.data, sw, sh, res)) continue;
    // stage units, as the editor fits them
    const uw = sw / res;
    const uh = sh / res;
    const [sx, sy] = pmFitScale(fit, costume.pmFitWhole === true, uw, uh, stageWidth, stageHeight);
    // only what shows on the stage
    const cw = Math.min(sw, stageWidth / sx * res);
    const ch = Math.min(sh, stageHeight / sy * res);
    const cut = cw < sw - 0.01 || ch < sh - 0.01; // not rounding errors
    const crop = cut ? [(sw - cw) / 2, (sh - ch) / 2, cw, ch] : [0, 0, sw, sh];
    const drawnW = crop[2] / res * sx;
    const drawnH = crop[3] / res * sy;
    const tw = Math.max(1, Math.round(Math.min(drawnW * k, Math.max(crop[2], drawnW))));
    const th = Math.max(1, Math.round(Math.min(drawnH * k, Math.max(crop[3], drawnH))));
    if (!cut && Math.abs(tw - sw) <= 1 && Math.abs(th - sh) <= 1) continue;
    const result = pmResamplePixels({data: image.data, sw, sh, dw: tw, dh: th, pixelArt: false, crop});
    const type = costume.dataFormat === 'jpg' ? 'image/jpeg' : 'image/png';
    const bytes = await encode(result.data, tw, th, type);
    const assetId = (await sha256(bytes)).slice(0, 32);
    const md5ext = `${assetId}.${costume.dataFormat}`;
    zip.file(md5ext, bytes);
    replaced.push(costume.md5ext || costume.assetId + "." + costume.dataFormat);
    costume.assetId = assetId;
    costume.md5ext = md5ext;
    // bitmaps always load at resolution 2 (resolution 1 is doubled on load)
    costume.bitmapResolution = 2;
    costume.rotationCenterX = tw / 2;
    costume.rotationCenterY = th / 2;
    costume.pmFit = 'stretch';
    delete costume.pmFitWhole;
    changed = true;
  }
  if (!changed) return false;
  // the original images, unless something else still uses them
  const used = new Set();
  for (const target of project.targets) {
    for (const asset of [...(target.costumes || []), ...(target.sounds || [])]) {
      used.add(asset.md5ext || asset.assetId + "." + asset.dataFormat);
    }
  }
  for (const name of replaced) if (!used.has(name)) zip.remove(name);
  zip.file('project.json', JSON.stringify(project));
  return changed;
};
