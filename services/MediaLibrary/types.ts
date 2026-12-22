/** Carpeta de Cloudinary donde el admin sube imágenes (`middleware/uploadMiddleware.ts`). */
export const MEDIA_FOLDER = 'modista_app';

export interface ListOptions {
  limit: number;
  cursor?: string;
}

/** Una imagen tal como la guarda Cloudinary. */
export interface StoredImage {
  publicId: string;
  url: string;
  width: number;
  height: number;
  createdAt: string;
}

export interface ImagePage {
  images: StoredImage[];
  nextCursor: string | null;
}

/** Acceso a Cloudinary; los tests lo reemplazan para no salir a la red. */
export interface ImageStore {
  list: (options: ListOptions) => Promise<ImagePage>;
  remove: (publicId: string) => Promise<'deleted' | 'not_found'>;
}

export interface MediaImage extends StoredImage {
  /** Lo usa algún curso, slide del carrusel o usuario: no se puede borrar. */
  inUse: boolean;
}

export interface MediaPage {
  items: MediaImage[];
  nextCursor: string | null;
}

export type DeleteOutcome = 'deleted' | 'in_use' | 'not_found';

export interface MediaLibraryService {
  listImages: (options: ListOptions) => Promise<MediaPage>;
  deleteImage: (publicId: string) => Promise<DeleteOutcome>;
}
