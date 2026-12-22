/* global exifr */
const pad = (n) => String(n).padStart(2, '0');

/** EXIF "2026:05:01 10:20:30"에는 보통 시간대가 없어 이 기기의 시간대로 본다. */
export function exifDate(raw, offset) {
  const m = /^(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d):(\d\d)/.exec(raw ?? '');
  if (!m) return null;
  const local = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}`;
  const date = new Date(local);
  if (Number.isNaN(date.getTime())) return null;
  if (!/^[+-]\d\d:\d\d$/.test(offset ?? '')) {
    const min = -date.getTimezoneOffset();
    offset = `${min < 0 ? '-' : '+'}${pad(Math.floor(Math.abs(min) / 60))}:${pad(Math.abs(min) % 60)}`;
  }
  return local + offset;
}

export async function readMeta(file) {
  const meta = { takenAt: null, lat: null, lng: null };
  try {
    const tags = await exifr.parse(file, {
      reviveValues: false, tiff: true, exif: ['DateTimeOriginal', 'OffsetTimeOriginal'], gps: false,
    });
    meta.takenAt = exifDate(tags?.DateTimeOriginal, tags?.OffsetTimeOriginal);
  } catch { /* 촬영 정보가 없는 사진 */ }
  try {
    const gps = await exifr.gps(file);
    // 위치가 지워진 사진은 0,0으로 남는 경우가 있다.
    if (Number.isFinite(gps?.latitude) && Number.isFinite(gps?.longitude) && (gps.latitude || gps.longitude)) {
      meta.lat = gps.latitude;
      meta.lng = gps.longitude;
    }
  } catch { /* 위치가 없는 사진 */ }
  return meta;
}

/** 긴 변을 줄여 JPEG로 다시 만든다. 이 과정에서 파일 속 위치 정보도 사라진다. */
export async function shrink(file, max = 1600) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((done) => canvas.toBlob(done, 'image/jpeg', 0.85));
    if (!blob) throw new Error('encode');
    return blob;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export const toBase64 = (blob) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result.split(',')[1]);
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(blob);
});
