import type { Request, Response } from 'express';
import type { DeleteOutcome, MediaLibraryService } from '../../services/MediaLibrary/types.js';
import { deleteQuery, listQuery } from './schemas.js';

const DELETE_FAILURES: Record<Exclude<DeleteOutcome, 'deleted'>, { status: number; message: string }> = {
  in_use: { status: 409, message: 'La imagen está en uso (cursos, carrusel, testimonios o la web).' },
  not_found: { status: 404, message: 'La imagen ya no existe en Cloudinary.' },
};

export const createMediaLibraryController = (service: MediaLibraryService) => ({
  listImages: async (req: Request, res: Response): Promise<void> => {
    const parsed = listQuery.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ success: false, message: 'Parámetros de página inválidos.' });
      return;
    }
    res.status(200).json(await service.listImages(parsed.data));
  },

  deleteImage: async (req: Request, res: Response): Promise<void> => {
    const parsed = deleteQuery.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ success: false, message: 'Imagen inválida.' });
      return;
    }
    const outcome = await service.deleteImage(parsed.data.publicId);
    if (outcome === 'deleted') {
      res.status(200).json({ success: true });
      return;
    }
    const { status, message } = DELETE_FAILURES[outcome];
    res.status(status).json({ success: false, message });
  },
});
