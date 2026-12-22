import { cloudinaryStore } from './cloudinaryStore.js';
import type { ImageStore, MediaLibraryService } from './types.js';
import { findImagesInUse } from './usage.js';

/** Biblioteca de imágenes del admin. Nunca borra una imagen que algún curso, slide o usuario usa. */
export const createMediaLibraryService = (store: ImageStore = cloudinaryStore): MediaLibraryService => ({
  listImages: async (options) => {
    const [page, inUse] = await Promise.all([store.list(options), findImagesInUse()]);
    return {
      items: page.images.map((image) => ({ ...image, inUse: inUse.has(image.publicId) })),
      nextCursor: page.nextCursor,
    };
  },

  deleteImage: async (publicId) => {
    const inUse = await findImagesInUse();
    if (inUse.has(publicId)) return 'in_use';
    return store.remove(publicId);
  },
});
