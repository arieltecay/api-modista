const UPLOAD_MARKER = '/image/upload/';
/** Segmento de transformación (`f_auto,q_auto`, `c_fill,g_auto`, `ar_0.8`) o de versión (`v123`). */
const NON_ID_SEGMENT = /^(v\d+|[a-z]{1,3}_[^/]*)$/;

/** Public id de una URL de Cloudinary, sin transformaciones, versión ni extensión. `null` si no es de Cloudinary. */
export const publicIdFromUrl = (url: string): string | null => {
  const start = url.indexOf(UPLOAD_MARKER);
  if (!url.includes('res.cloudinary.com') || start === -1) return null;

  const segments = url.slice(start + UPLOAD_MARKER.length).split(/[?#]/, 1)[0].split('/');
  while (segments.length > 1 && NON_ID_SEGMENT.test(segments[0])) segments.shift();

  const path = segments.join('/').replace(/\.[a-z0-9]+$/i, '');
  if (!path) return null;
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
};
