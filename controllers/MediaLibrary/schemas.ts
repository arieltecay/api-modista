import { z } from 'zod';
import { MEDIA_FOLDER } from '../../services/MediaLibrary/types.js';

export const listQuery = z.object({
  limit: z.coerce.number().int().min(1).max(60).default(30),
  cursor: z.string().trim().min(1).max(512).optional(),
});

/** Solo se borran imágenes de la carpeta de la biblioteca. */
export const deleteQuery = z.object({
  publicId: z.string().trim().max(300).startsWith(`${MEDIA_FOLDER}/`),
});
