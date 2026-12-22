import CarouselConfig from '../../models/carousel-config-model.js';
import Course from '../../models/Course.js';
import Testimonial from '../../models/Testimonial.js';
import User from '../../models/User.js';
import { publicIdFromUrl } from './publicId.js';
import { SITE_IMAGE_IDS } from './siteImages.js';

interface ImageReference {
  imageUrl?: string;
  imagePublicId?: string;
}

interface CourseReference extends ImageReference {
  shortDescription?: string;
  longDescription?: string;
}

interface TestimonialReference {
  avatarUrl?: string;
}

const IMAGE_FIELDS = { _id: 0, imageUrl: 1, imagePublicId: 1 } as const;
/** URLs de Cloudinary pegadas en texto (el editor inserta `[img:alt](url)` en la descripción). */
const CLOUDINARY_URL_IN_TEXT = /https?:\/\/res\.cloudinary\.com\/[^\s)"'<>\]]+/g;

const urlsInText = (text: string | undefined): string[] => (text ? text.match(CLOUDINARY_URL_IN_TEXT) ?? [] : []);

/**
 * Public ids que hoy usa la web (`SITE_IMAGE_IDS`), un curso (imagen o descripciones), una slide,
 * un usuario o el avatar de un testimonio.
 * También cuenta la URL: hay cursos viejos que guardaron la imagen sin `imagePublicId`.
 */
export const findImagesInUse = async (): Promise<Set<string>> => {
  const [courses, slides, users, testimonials] = await Promise.all([
    Course.find({}, { ...IMAGE_FIELDS, shortDescription: 1, longDescription: 1 }).lean<CourseReference[]>(),
    CarouselConfig.find({}, IMAGE_FIELDS).lean<ImageReference[]>(),
    User.find({}, IMAGE_FIELDS).lean<ImageReference[]>(),
    Testimonial.find({ avatarUrl: { $nin: [null, ''] } }, { _id: 0, avatarUrl: 1 }).lean<TestimonialReference[]>(),
  ]);

  const inUse = new Set<string>(SITE_IMAGE_IDS);
  const urls: string[] = [];
  for (const { imagePublicId, imageUrl } of [...courses, ...slides, ...users]) {
    if (imagePublicId) inUse.add(imagePublicId);
    if (imageUrl) urls.push(imageUrl);
  }
  for (const course of courses) urls.push(...urlsInText(course.shortDescription), ...urlsInText(course.longDescription));
  for (const { avatarUrl } of testimonials) if (avatarUrl) urls.push(avatarUrl);

  for (const url of urls) {
    const publicId = publicIdFromUrl(url);
    if (publicId) inUse.add(publicId);
  }
  return inUse;
};
