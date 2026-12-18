// Phone camera photos are often 4–8 MB; the server takes up to 5 MB. Big photos are shrunk in the browser
// (longest side 1600 px, JPEG) before they are sent. PDFs and small files are sent as they are.
const LIMIT = 1.5 * 1024 * 1024;
const MAX_SIDE = 1600;

export async function shrinkImage(file) {
  if (!file || !/^image\/(jpeg|png|webp|heic|heif)$/i.test(file.type) || file.size <= LIMIT) return file;
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
    const w = Math.round(bmp.width * k), h = Math.round(bmp.height * k);
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);   // PNG transparency → white, not black
    ctx.drawImage(bmp, 0, 0, w, h);
    bmp.close?.();
    const blob = await new Promise((res) => canvas.toBlob(res, 'image/jpeg', 0.85));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], (file.name || 'photo').replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' });
  } catch {
    return file;   // the browser could not read it: send as is (the server explains if it is too big)
  }
}
