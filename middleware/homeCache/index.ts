import { publicCache } from '../publicCache.js';

/**
 * Caché de borde de los 4 GET que la home pide en paralelo (cursos, FAQ, testimonios y carrusel).
 * Con 60 s casi toda visita la encontraba vencida y arrancaba 4 funciones de cero (~1,7 s de CPU cada una).
 * No usar en rutas que respondan 404 por datos del admin: Vercel también cachea los 404.
 */
export const homeCache = publicCache(1800, 300);
