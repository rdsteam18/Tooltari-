(function () {
  'use strict';

  const formats = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
  const maxDimension = 8192;
  const maxPixels = 32_000_000;

  /** Validate canvas dimensions before allocating an output buffer. */
  function checkDimensions(width, height) {
    if (![width, height].every(value => Number.isInteger(value) && value > 0 && value <= maxDimension) ||
      width * height > maxPixels) {
      throw new Error('Choose whole dimensions up to 8,192 px and no more than 32 million pixels total.');
    }
  }

  /** Decode a local image without creating a base64 copy. */
  function loadImage(file) {
    return new Promise((resolve, reject) => {
      if (!file.size || file.size > 24 * 1024 * 1024) {
        reject(new Error('Choose a non-empty image up to 24 MB.'));
        return;
      }
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        try {
          checkDimensions(img.naturalWidth, img.naturalHeight);
          resolve(img);
        } catch (error) {
          reject(error);
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('This image could not be decoded. Try a JPG, PNG or WebP.'));
      };
      img.src = url;
    });
  }

  function makeCanvas(width, height, mimeType) {
    checkDimensions(width, height);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('This browser could not allocate an image canvas.');
    if (mimeType === 'image/jpeg') {
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, width, height);
    }
    return { canvas, context };
  }

  /** Return the actual output MIME or label an unsupported requested format. */
  function encode(canvas, mimeType, quality) {
    return new Promise((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (!blob) {
          reject(new Error('This browser could not save the image.'));
        } else if (blob.type !== mimeType) {
          reject(new Error('The selected format is not supported by this browser. Try PNG or JPG.'));
        } else {
          resolve(blob);
        }
      }, mimeType, quality);
    });
  }

  function result(file, blob, suffix) {
    const basename = file.name.replace(/\.[^/.]+$/, '');
    return { blob, mimeType: blob.type, filename: basename + suffix + '.' + formats[blob.type] };
  }

  async function compressImage(file, quality, onProgress) {
    if (!Number.isFinite(quality) || quality < .1 || quality > 1) {
      throw new Error('Choose compression quality between 10% and 100%.');
    }
    const img = await loadImage(file);
    const type = file.type === 'image/webp' ? file.type : 'image/jpeg';
    const { canvas, context } = makeCanvas(img.naturalWidth, img.naturalHeight, type);
    context.drawImage(img, 0, 0);
    onProgress?.(75, 'Encoding image…');
    const blob = await encode(canvas, type, quality);
    onProgress?.(100, 'Image size checked.');
    return blob.size < file.size
      ? { ...result(file, blob, '_compressed'), keptOriginal: false }
      : { blob: file, mimeType: file.type, filename: file.name, keptOriginal: true };
  }

  async function resizeImage(file, width, height, onProgress) {
    checkDimensions(width, height);
    const img = await loadImage(file);
    const type = formats[file.type] ? file.type : 'image/png';
    const { canvas, context } = makeCanvas(width, height, type);
    context.drawImage(img, 0, 0, width, height);
    onProgress?.(75, 'Encoding resized image…');
    return result(file, await encode(canvas, type, .92), `_resized_${width}x${height}`);
  }

  async function convertImage(file, targetFormat, onProgress) {
    const ext = String(targetFormat).toLowerCase() === 'jpeg' ? 'jpg' : String(targetFormat).toLowerCase();
    const type = Object.keys(formats).find(mime => formats[mime] === ext);
    if (!type) throw new Error('Choose JPG, PNG or WebP.');
    const img = await loadImage(file);
    const { canvas, context } = makeCanvas(img.naturalWidth, img.naturalHeight, type);
    context.drawImage(img, 0, 0);
    onProgress?.(75, 'Encoding converted image…');
    return result(file, await encode(canvas, type, .95), '_converted');
  }

  async function rotateImage(file, angle, onProgress) {
    if (!Number.isFinite(angle) || angle % 90 !== 0) {
      throw new Error('Choose a 90°, 180° or 270° rotation.');
    }
    const img = await loadImage(file);
    const type = formats[file.type] ? file.type : 'image/png';
    const turn = ((angle % 360) + 360) % 360;
    const swap = turn === 90 || turn === 270;
    const width = swap ? img.naturalHeight : img.naturalWidth;
    const height = swap ? img.naturalWidth : img.naturalHeight;
    const { canvas, context } = makeCanvas(width, height, type);
    context.translate(width / 2, height / 2);
    context.rotate(turn * Math.PI / 180);
    context.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
    onProgress?.(75, 'Encoding rotated image…');
    return result(file, await encode(canvas, type, .92), `_rotated_${turn}`);
  }

  window.ToolTariImageEngine = { loadImage, compressImage, resizeImage, convertImage, rotateImage };
})();
