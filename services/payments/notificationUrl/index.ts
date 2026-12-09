const WEBHOOK_PATH = '/api/payment/webhook';

/**
 * URL que se manda como `notification_url` en cada preferencia de MercadoPago.
 *
 * `source_news=webhooks` pide solo Webhooks (firmados, con `data.id`). Sin él, MercadoPago también
 * manda el feed IPN (`?id=&topic=`, "MercadoPago Feed v2.0"), que no pasa la verificación de firma,
 * responde 401 y MercadoPago lo reintenta durante horas.
 * Docs: https://www.mercadopago.com.ar/developers/es/docs/your-integrations/notifications/webhooks
 */
export const getNotificationUrl = (): string => {
  const base = (process.env.MP_NOTIFICATION_URL || process.env.VITE_API_URL || 'http://localhost:3001').trim();
  // Sin protocolo, `new URL` tira y rompería la creación de la preferencia (checkout).
  const url = new URL(/^https?:\/\//i.test(base) ? base : `https://${base}`);
  // Normalizar: la env puede traer el path del webhook o slashes finales; el path siempre queda fijo.
  const basePath = url.pathname.replace(/\/+$/, '').replace(/\/api\/payment\/webhook$/, '');
  url.pathname = `${basePath}${WEBHOOK_PATH}`;
  url.searchParams.set('source_news', 'webhooks');
  return url.toString();
};
