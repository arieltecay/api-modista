import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { isIP } from 'node:net';
import { MongoRateLimitStore } from './mongoRateLimitStore.js';
import { respondEnrollmentLimited } from './enrollmentLimit.js';

/**
 * Rate limiters para endpoints públicos de escritura.
 *
 * Motivación: `POST /api/inscriptions*` crea inscripciones, dispara eventos
 * de Meta CAPI (Lead/InitiateCheckout) y genera preferences de MercadoPago.
 * Sin límite, bots/granjas de clicks ensucian la señal de optimización de Meta
 * (Leads falsos) y generan preferences basura. Con campañas pagas activas,
 * esto quema presupuesto directamente.
 *
 * Nota: `trust proxy` está habilitado en server.js, por lo que la key por IP
 * usa X-Forwarded-For correctamente detrás de Vercel/Cloudflare.
 */

// Inscripciones: un usuario legítimo crea 1-2 inscripciones. 10 en 15 min es generoso.
export const inscriptionLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    // Contadores en Mongo: en serverless cada instancia tiene su propia memoria y el tope real sería mayor.
    store: new MongoRateLimitStore({ prefix: 'inscriptions' }),
    passOnStoreError: true,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        success: false,
        message: 'Demasiados intentos de inscripción. Esperá unos minutos y volvé a intentar.',
    },
    // El primer 429 de cada IP y ventana queda en Axiom como enrollment.result (CGNAT: varias personas comparten IP).
    handler: respondEnrollmentLimited,
});

// Telemetría del funnel: cada sesión genera ~10-15 eventos. 300/15min cubre
// navegación intensiva y frena floods automatizados.
export const telemetryLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 300,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message: 'Demasiadas solicitudes' },
});

// Telemetría de adquisición: visita + eventos + señales de Pixel por sesión (~40 requests);
// 600/15min tolera NAT móvil compartido y frena floods.
export const acquisitionLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 600,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message: 'Demasiadas solicitudes' },
});

// Página pública de la factura: se abre desde el mail (pocas veces por persona); frena el barrido de tokens.
export const invoiceViewLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 60,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message: 'Demasiadas solicitudes' },
});

// Verificación pública de cupones: solo cuentan los intentos fallidos (un cupón válido no gasta intentos);
// el tope frena la enumeración de códigos. Contadores en Mongo para que valga en todas las instancias.
export const couponValidateLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
    store: new MongoRateLimitStore({ prefix: 'coupon-validate' }),
    passOnStoreError: true,
    skipSuccessfulRequests: true,
    requestWasSuccessful: (_req, res) => res.locals.couponValid === true,
    message: { success: false, message: 'Demasiados intentos, esperá unos minutos' },
});

// Reintento de pago: cada llamada puede renovar la reserva de un cupón y crea una preferencia en MercadoPago.
export const paymentRetryLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    standardHeaders: true,
    legacyHeaders: false,
    store: new MongoRateLimitStore({ prefix: 'payment-retry' }),
    passOnStoreError: true,
    message: { success: false, message: 'Demasiados intentos, esperá unos minutos' },
});

// Link de reseña del mail: una persona lo abre y envía pocas veces; el tope frena el barrido de tokens y el spam.
export const reviewTokenLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
    store: new MongoRateLimitStore({ prefix: 'review-token' }),
    passOnStoreError: true,
    message: { success: false, message: 'Demasiados intentos, esperá unos minutos' },
});

// Reseñas aprobadas de un curso: el CDN absorbe casi todo; esto frena a quien lo saltee.
export const reviewListLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 100,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message: 'Demasiadas solicitudes, intentá de nuevo en 15 minutos' },
});

// «¿Mostrar el campo de cupón?»: se pregunta al abrir el formulario de un curso; el tope frena el barrido por scripts.
export const couponAvailabilityLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 60,
    standardHeaders: true,
    legacyHeaders: false,
    store: new MongoRateLimitStore({ prefix: 'coupon-availability' }),
    passOnStoreError: true,
    message: { success: false, message: 'Demasiadas solicitudes, esperá unos minutos' },
});

// Errores de inscripción reportados por el navegador. Llegan por el relay de Cloudflare, así que la IP
// de la persona viaja en `x-client-ip`: sin eso todas compartirían el contador de la IP del relay.
export const diagnosticsLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => {
        const relayed = req.get('x-client-ip');
        return ipKeyGenerator(relayed && isIP(relayed) ? relayed : req.ip || '');
    },
    message: { success: false, message: 'Demasiadas solicitudes' },
});

// `x-client-ip` se puede falsear llamando directo a la API: este tope por instancia, igual para todos,
// acota cuánto puede llegar a Axiom aunque roten la IP.
export const diagnosticsGlobalLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 300,
    standardHeaders: false,
    legacyHeaders: false,
    keyGenerator: () => 'diagnostics-global',
    message: { success: false, message: 'Demasiadas solicitudes' },
});
