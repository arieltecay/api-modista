export interface CreateCarouselSlideDTO {
  title: string;
  subtitle?: string;
  imageUrl: string;
  imagePublicId: string;
  link: string;
  buttonText?: string;
  order?: number;
  isActive?: boolean;
  publishAt?: Date;
  expireAt?: Date;
}

export interface UpdateCarouselSlideDTO extends Partial<CreateCarouselSlideDTO> { }

export interface ReorderSlidesDTO {
  slideId: string;
  order: number;
}[]

/** Lo que devuelve el endpoint público: solo lo que muestra la home. */
export interface ActiveCarouselSlide {
  _id: unknown;
  title: string;
  imageUrl: string;
  link: string;
  buttonText: string;
  order: number;
  subtitle?: string;
}
