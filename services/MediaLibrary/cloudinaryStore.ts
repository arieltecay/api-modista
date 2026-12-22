import cloudinary from '../../config/cloudinaryConfig.js';
import { MEDIA_FOLDER, type ImageStore } from './types.js';

interface CloudinaryResource {
  public_id: string;
  secure_url: string;
  width: number;
  height: number;
  created_at: string;
}

interface CloudinarySearchResult {
  resources: CloudinaryResource[];
  next_cursor?: string;
}

/** La cuenta usa carpetas dinámicas: se busca por `asset_folder`, de la más nueva a la más vieja. */
export const cloudinaryStore: ImageStore = {
  list: async ({ limit, cursor }) => {
    const search = cloudinary.search
      .expression(`asset_folder:${MEDIA_FOLDER} AND resource_type:image`)
      .sort_by('created_at', 'desc')
      .max_results(limit);
    const result = (await (cursor ? search.next_cursor(cursor) : search).execute()) as CloudinarySearchResult;

    return {
      images: result.resources.map((resource) => ({
        publicId: resource.public_id,
        url: resource.secure_url,
        width: resource.width,
        height: resource.height,
        createdAt: resource.created_at,
      })),
      nextCursor: result.next_cursor ?? null,
    };
  },

  remove: async (publicId) => {
    const { result } = (await cloudinary.uploader.destroy(publicId, { invalidate: true })) as { result: string };
    return result === 'ok' ? 'deleted' : 'not_found';
  },
};
