import { Request, Response, NextFunction } from 'express';
import mongoose, { isValidObjectId } from 'mongoose';
import Inscription from '../../models/Inscription.js';
import Turno from '../../models/Turno.js';
import Course from '../../models/Course.js';
import { logError, logger } from '../../services/logger.js';
import { readAttemptId, recordEnrollmentResult } from '../../services/EnrollmentLogs/index.js';
import type { EnrollmentEndpoint } from '../../services/EnrollmentLogs/types.js';
import type { EnrollmentOutcome } from './types.js';
import { sendDepositEmail } from '../../services/emailServices.js';
import { sendWhatsAppTemplate } from '../../services/whatsapp-official-service.js';
import { CreateInscriptionBody, CreateLandingInscriptionBody, ExportInscriptionsQuery, GetInscriptionsQuery, UpdateDepositBody, UpdatePaymentStatusBody } from './types.js';
import { resolveCourseIdentifier } from '../courses/helper.js';
import { getEffectiveStartDate } from '../../utils/dateUtils.js';
import { createInscription as createInscriptionService } from '../../services/inscriptions/inscriptionService.js';
import { tryConfirmCouponUse } from '../../services/Coupons/index.js';
import { fireMetaEvent, buildEventId } from '../../services/meta-capi-helpers/index.js';
import { getGeoLocationFromIp } from '../../services/geolocation/index.js';
import { isHoneypotTriggered, respondFakeSuccess } from './honeypot.js';
import { getClientIpAddress } from '../../utils/clientIpAddress.js';
import { META_MARKETING_CONSENT_VERSION, isMetaMarketingConsentGranted } from '../../utils/metaMarketingConsent.js';
import { hasCurrentMetaMarketingConsent } from '../../services/privacy/marketingConsent.js';
import { enrollmentMarketingConsent } from '../../services/inscriptions/enrollmentConsent.js';
import { hasFiscalPaymentLock, invoiceStatusesByInscription, issueManualInvoice } from '../../services/invoicing/manual.js';

// --- Helpers ---
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const getHeaderString = (header: string | string[] | undefined): string | undefined => {
  if (Array.isArray(header)) return header[0];
  return header;
};

/** Logs the enrollment.result line for this request (see services/EnrollmentLogs). */
const recordEnrollment = (
  endpoint: EnrollmentEndpoint,
  startedAt: number,
  body: unknown,
  outcome: EnrollmentOutcome,
): Promise<void> =>
  recordEnrollmentResult({
    endpoint,
    ...outcome,
    durationMs: Date.now() - startedAt,
    attemptId: readAttemptId((body as { enrollmentAttemptId?: unknown } | undefined)?.enrollmentAttemptId),
    inscriptionId: outcome.inscriptionId ? String(outcome.inscriptionId) : undefined,
  });

/** Failures carry their message only when it is a fixed business text (statusCode set); otherwise only the class. */
const failureOutcome = (error: unknown, statusCode: number, stage: string): EnrollmentOutcome => {
  const isBusinessError = error instanceof Error && Boolean((error as { statusCode?: unknown }).statusCode);
  return {
    status: statusCode,
    stage,
    reason: isBusinessError ? (error as Error).message : undefined,
    errorName: error instanceof Error ? error.name : 'UnknownError',
  };
};

// --- Controlador ---

// @desc    Crear una nueva inscripción
// @route   POST /api/inscriptions
// @access  Public
export const createInscription = async (req: Request<{}, {}, CreateInscriptionBody>, res: Response) => {
  let stage = 'consent';
  const startedAt = Date.now();
  try {
    if (isHoneypotTriggered(req.body)) {
      await recordEnrollment('course', startedAt, req.body, { status: 201, stage: 'honeypot' });
      return respondFakeSuccess(res);
    }

    const consentVersion = getHeaderString(req.headers['x-meta-consent-version']);
    const consentSessionId = req.body.sessionId || getHeaderString(req.headers['x-session-id']);
    const consentRequested = isMetaMarketingConsentGranted(
      req.headers['x-meta-consent'],
      consentVersion,
    );
    const metaMarketingConsent = await enrollmentMarketingConsent(consentRequested, () =>
      hasCurrentMetaMarketingConsent(consentSessionId, consentVersion));
    const clientIpAddress = metaMarketingConsent ? getClientIpAddress(req) : undefined;
    const clientUserAgent = metaMarketingConsent ? req.headers['user-agent'] || '' : undefined;
    const eventSourceUrl = metaMarketingConsent
      ? req.body.eventSourceUrl || getHeaderString(req.headers['referer']) || getHeaderString(req.headers['referrer']) || ''
      : undefined;

    stage = 'create';
    const result = await createInscriptionService({
      ...req.body,
      metaMarketingConsent,
      metaMarketingConsentAt: metaMarketingConsent ? new Date() : undefined,
      metaMarketingConsentVersion: metaMarketingConsent ? META_MARKETING_CONSENT_VERSION : undefined,
      sessionId: metaMarketingConsent ? consentSessionId : undefined,
      metaFbc: metaMarketingConsent ? req.body.metaFbc : undefined,
      metaFbp: metaMarketingConsent ? req.body.metaFbp : undefined,
      marketingSource: metaMarketingConsent ? req.body.marketingSource : 'organic',
      utmParams: metaMarketingConsent ? req.body.utmParams : undefined,
      clientIpAddress,
      clientUserAgent,
      eventSourceUrl
    });
    await recordEnrollment('course', startedAt, req.body, { status: 201, stage: 'done', inscriptionId: (result.data as { _id?: unknown } | null)?._id });
    res.status(201).json(result);
  } catch (error: any) {
    const statusCode = error.statusCode || 500;
    const message = error.message || 'Error del servidor';
    await recordEnrollment('course', startedAt, req.body, failureOutcome(error, statusCode, stage));
    
    if (statusCode === 409) {
      return res.status(409).json({ success: false, message });
    }
    
    res.status(statusCode).json({ success: false, message, error: message });
  }
};

// @desc    Crear una nueva inscripción desde Landing Page (Simplificada)
// @route   POST /api/inscriptions/landing
// @access  Public
export const createLandingInscription = async (req: Request<{}, {}, CreateLandingInscriptionBody>, res: Response) => {
  let stage = 'consent';
  const startedAt = Date.now();
  try {
    if (isHoneypotTriggered(req.body)) {
      await recordEnrollment('landing', startedAt, req.body, { status: 201, stage: 'honeypot' });
      return respondFakeSuccess(res);
    }

    const { fullName, ...rest } = req.body;
    const consentVersion = getHeaderString(req.headers['x-meta-consent-version']);
    const consentSessionId = req.body.sessionId || getHeaderString(req.headers['x-session-id']);
    const consentRequested = isMetaMarketingConsentGranted(
      req.headers['x-meta-consent'],
      consentVersion,
    );
    const metaMarketingConsent = await enrollmentMarketingConsent(consentRequested, () =>
      hasCurrentMetaMarketingConsent(consentSessionId, consentVersion));
    const clientIpAddress = metaMarketingConsent ? getClientIpAddress(req) : undefined;
    const clientUserAgent = metaMarketingConsent ? req.headers['user-agent'] || '' : undefined;
    const eventSourceUrl = metaMarketingConsent
      ? req.body.eventSourceUrl || getHeaderString(req.headers['referer']) || getHeaderString(req.headers['referrer']) || ''
      : undefined;
    
    stage = 'payload';
    // Split inteligente del nombre
    const nameParts = fullName.trim().split(/\s+/);
    const nombre = nameParts[0] || 'Sin Nombre';
    const apellido = nameParts.length > 1 ? nameParts.slice(1).join(' ') : ' ';

    const inscriptionData = {
      ...rest,
      metaMarketingConsent,
      metaMarketingConsentAt: metaMarketingConsent ? new Date() : undefined,
      metaMarketingConsentVersion: metaMarketingConsent ? META_MARKETING_CONSENT_VERSION : undefined,
      sessionId: metaMarketingConsent ? consentSessionId : undefined,
      metaFbc: metaMarketingConsent ? req.body.metaFbc : undefined,
      metaFbp: metaMarketingConsent ? req.body.metaFbp : undefined,
      marketingSource: metaMarketingConsent ? req.body.marketingSource : 'organic',
      utmParams: metaMarketingConsent ? req.body.utmParams : undefined,
      nombre,
      apellido,
      sourceType: 'landing' as const,
      clientIpAddress,
      clientUserAgent,
      eventSourceUrl
    };

    stage = 'create';
    const result = await createInscriptionService(inscriptionData);
    await recordEnrollment('landing', startedAt, req.body, { status: 201, stage: 'done', inscriptionId: (result.data as { _id?: unknown } | null)?._id });
    res.status(201).json(result);
  } catch (error: any) {
    const statusCode = error.statusCode || 500;
    const message = error.message || 'Error del servidor';
    await recordEnrollment('landing', startedAt, req.body, failureOutcome(error, statusCode, stage));
    
    if (statusCode === 409) {
      return res.status(409).json({ success: false, message });
    }
    
    res.status(statusCode).json({ success: false, message, error: message });
  }
};

// @desc    Obtener todas las inscripciones con paginación
// @route   GET /api/inscriptions
// @access  Private (Protected by JWT + Admin role)
export const getInscriptions = async (req: Request<{}, {}, {}, GetInscriptionsQuery>, res: Response) => {
  const { page = '1', limit = '10', search, sortBy, sortOrder, paymentStatusFilter = 'all', courseFilter, turnoFilter, excludeWorkshops = 'false' } = req.query;
  // Validar filtro de paymentStatus
  const validFilters = ['all', 'paid', 'pending'];
  if (!validFilters.includes(paymentStatusFilter)) {
    return res.status(400).json({ message: 'Filtro de estado de pago inválido. Use: all, paid, o pending.' });
  }

  try {
    let queryFilter: any = {};
    if (search) {
      const searchRegex = { $regex: search, $options: 'i' };
      queryFilter = {
        $or: [
          { nombre: searchRegex },
          { apellido: searchRegex },
          { email: searchRegex }
        ]
      };
    }

    // Agregar filtro por paymentStatus
    if (paymentStatusFilter !== 'all') {
      queryFilter.paymentStatus = paymentStatusFilter;
    }

    // Agregar filtro por curso
    if (courseFilter) {
      // Primero, busca los IDs de los cursos que coinciden con el título
      const courses = await Course.find({ title: { $regex: courseFilter, $options: 'i' } }).select('uuid');
      const courseIds = courses.map(c => c.uuid).filter(Boolean);

      // Si no se encuentran cursos, no hay inscripciones que mostrar
      if (courseIds.length === 0) {
        return res.status(200).json({
          data: [],
          total: 0,
          totalPages: 0,
          currentPage: 1,
        });
      }
      
      // Usa los IDs encontrados para filtrar las inscripciones
      queryFilter.courseId = { ...(queryFilter.courseId || {}), $in: courseIds };
    }

    // Filtro por Turno (ID específico)
    if (turnoFilter) {
      queryFilter.turnoId = turnoFilter;
    }

    // CONDICIONAL: Solo excluir talleres si se solicita explícitamente
    if (excludeWorkshops === 'true') {
      const workshopCourses = await Course.find({ isPresencial: true }).select('uuid');
      const workshopCourseIds = workshopCourses.map(c => c.uuid).filter(Boolean);

      if (workshopCourseIds.length > 0) {
        // Combina el filtro $nin con los filtros existentes en courseId
        queryFilter.courseId = { ...(queryFilter.courseId || {}), $nin: workshopCourseIds };
      }
    }

    const sortOptions: { [key: string]: 1 | -1 } = {};
    if (sortBy) {
      sortOptions[sortBy] = sortOrder === 'asc' ? 1 : -1;
    } else {
      sortOptions.fechaInscripcion = -1;
    }

    const options = {
      page: parseInt(page, 10),
      limit: parseInt(limit, 10),
      sort: sortOptions
    };

    // Asumimos que el modelo Inscription tiene el método paginate de mongoose-paginate-v2
    const result = await (Inscription as any).paginate(queryFilter, {
      ...options,
      populate: 'turnoId'
    });

    const invoiceStatuses = await invoiceStatusesByInscription(result.docs.map((doc: { _id: unknown }) => String(doc._id)));
    res.status(200).json({
      data: result.docs.map((doc: { _id: unknown; toJSON: () => object }) => ({ ...doc.toJSON(), invoiceStatus: invoiceStatuses.get(String(doc._id)) ?? null })),
      total: result.totalDocs,
      totalPages: result.totalPages,
      currentPage: result.page,
    });
  } catch (error) {
    logError('getInscriptions', error instanceof Error ? error : new Error(String(error)));
    res.status(500).json({ message: 'Error al obtener las inscripciones.' });
  }
};


// @desc    Exportar inscripciones a XLS
// @route   GET /api/inscriptions/export
// @access  Private (JWT + Admin role)
export const exportInscriptions = async (req: Request<{}, {}, {}, ExportInscriptionsQuery>, res: Response) => {
  const { paymentStatusFilter = 'all', search, courseFilter, turnoFilter, excludeWorkshops = 'false' } = req.query;

  // Validar filtro de paymentStatus
  const validFilters = ['all', 'paid', 'pending'];
  if (!validFilters.includes(paymentStatusFilter)) {
    return res.status(400).json({ message: 'Filtro de estado de pago inválido. Use: all, paid, o pending.' });
  }

  try {
    let queryFilter: any = {};

    // Aplicar filtro de búsqueda igual que en getInscriptions
    if (search) {
      const searchRegex = { $regex: search, $options: 'i' };
      queryFilter = {
        $or: [
          { nombre: searchRegex },
          { apellido: searchRegex },
          { email: searchRegex }
        ]
      };
    }

    // Aplicar filtro por curso (soporta título con regex o UUID exacto)
    if (courseFilter) {
      // Si el filtro parece un UUID (contiene guiones), filtrar por courseId exacto
      if (courseFilter.includes('-')) {
        queryFilter.courseId = courseFilter;
      } else {
        // De lo contrario, filtrar por título con regex
        queryFilter.courseTitle = { $regex: courseFilter, $options: 'i' };
      }
    }

    // Aplicar filtro por paymentStatus igual que en getInscriptions
    if (paymentStatusFilter !== 'all') {
      queryFilter.paymentStatus = paymentStatusFilter;
    }

    // CONDICIONAL: Solo excluir talleres si se solicita explícitamente
    if (excludeWorkshops === 'true') {
      const workshopCourses = await Course.find({ isPresencial: true }).select('uuid');
      const workshopCourseIds = workshopCourses.map(c => c.uuid).filter(Boolean);

      if (workshopCourseIds.length > 0) {
        queryFilter.courseId = { $nin: workshopCourseIds };
      }
    }

    // Filtro por Turno (ID específico)
    if (turnoFilter) {
      queryFilter.turnoId = turnoFilter;
    }

    const inscriptions = await Inscription.find(queryFilter).sort({ fechaInscripcion: -1 });

    // Se carga acá y no al arrancar: solo la usa este export.
    const { default: ExcelJS } = await import('exceljs');
    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet('Inscripciones');

    // Definir las columnas y cabeceras
    worksheet.columns = [
      { header: 'Nombre', key: 'nombre', width: 20 },
      { header: 'Apellido', key: 'apellido', width: 20 },
      { header: 'Email', key: 'email', width: 30 },
      { header: 'Celular', key: 'celular', width: 15 },
      { header: 'Curso', key: 'courseTitle', width: 30 },
      { header: 'Precio', key: 'coursePrice', width: 10 },
      { header: 'Estado de Pago', key: 'paymentStatus', width: 15 },
      { header: 'Fecha de Inscripción', key: 'fechaInscripcion', width: 20 },
    ];

    // Estilizar la fila de cabeceras
    worksheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    worksheet.getRow(1).fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF203040' },
    };

    // Añadir los datos
    inscriptions.forEach(inscription => {
      worksheet.addRow({
        ...inscription.toObject(),
        paymentStatus: inscription.paymentStatus === 'paid' ? 'Pagado' : 'Pendiente',
        fechaInscripcion: inscription.fechaInscripcion.toLocaleDateString('es-AR'),
      });
    });

    // Configurar la respuesta para la descarga del archivo
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="inscripciones.xlsx"');

    // Escribir el buffer en la respuesta
    await workbook.xlsx.write(res);
    res.end();

  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Error desconocido al exportar';
    res.status(500).json({ success: false, message: 'Error al exportar los datos', error: errorMessage });
  }
};

// @desc    Actualizar estado de pago de una inscripción
// @route   PATCH /api/inscriptions/:id/payment-status
// @access  Private (JWT + Admin role)
export const updatePaymentStatus = async (req: Request<{ id: string }, {}, UpdatePaymentStatusBody>, res: Response) => {
  const { id } = req.params;
  const { paymentStatus, amount } = req.body;

  if (!['pending', 'paid'].includes(paymentStatus)) {
    return res.status(400).json({ message: 'Estado de pago inválido.' });
  }
  if (paymentStatus === 'paid' && amount !== undefined && (!Number.isFinite(amount) || amount <= 0 || Math.abs(amount * 100 - Math.round(amount * 100)) > 0.000001)) {
    return res.status(400).json({ message: 'Ingresá un importe recibido válido.' });
  }

  try {
    let inscription = await Inscription.findById(id);

    if (!inscription) {
      return res.status(404).json({ message: 'Inscripción no encontrada.' });
    }

    // Solo actuar si hay un cambio de estado
    const wasAlreadyPaid = inscription.paymentStatus === 'paid';
    if (paymentStatus === 'paid' && wasAlreadyPaid && amount !== undefined) {
      return res.status(409).json({ message: 'El pago ya fue confirmado. Actualizá la lista antes de continuar.' });
    }
    if (paymentStatus === 'pending' && await hasFiscalPaymentLock(id, inscription.paymentStatus, inscription.paymentSource)) {
      return res.status(409).json({ message: 'Este pago confirmado no puede volver a pendiente desde esta pantalla; revisá el pago y su comprobante fiscal.' });
    }
    if (paymentStatus === 'paid' && !wasAlreadyPaid) {
      let reservedTurnoId: typeof inscription.turnoId;
      if (inscription.turnoId && !inscription.isReserved) {
        const turno = await Turno.findById(inscription.turnoId);
        if (turno) {
          const reserved = await Turno.findOneAndUpdate(
            { _id: inscription.turnoId, $expr: { $lt: ['$cuposInscriptos', '$cupoMaximo'] } },
            { $inc: { cuposInscriptos: 1 } },
          );
          if (!reserved) return res.status(400).json({ success: false, message: 'No se puede confirmar el pago: el turno ya no tiene cupos.' });
          reservedTurnoId = inscription.turnoId;
        }
      }
      const now = new Date();
      const update = amount === undefined
        ? { $set: { paymentStatus: 'paid', paymentDate: now, paymentSource: 'manual', ...(reservedTurnoId ? { isReserved: true } : {}) } }
        : {
            $set: { paymentStatus: 'paid', paymentDate: now, paymentSource: 'manual', depositDate: now, ...(reservedTurnoId ? { isReserved: true } : {}) },
            $inc: { depositAmount: amount },
            $push: { paymentHistory: { amount, date: now, paymentMethod: 'transferencia', notes: 'Pago confirmado por administración' } },
          };
      const expectedState = {
        _id: id,
        paymentStatus: inscription.paymentStatus,
        isReserved: inscription.isReserved ? true : { $ne: true },
        turnoId: inscription.turnoId ?? null,
      };
      let claimed;
      try {
        claimed = await Inscription.findOneAndUpdate(expectedState, update, { new: true });
      } catch (error) {
        if (reservedTurnoId) await Turno.findByIdAndUpdate(reservedTurnoId, { $inc: { cuposInscriptos: -1 } });
        throw error;
      }
      if (!claimed) {
        if (reservedTurnoId) await Turno.findByIdAndUpdate(reservedTurnoId, { $inc: { cuposInscriptos: -1 } });
        return res.status(409).json({ message: 'El pago ya fue confirmado. Actualizá la lista antes de continuar.' });
      }
      inscription = claimed;
    }
    if (inscription.paymentStatus !== paymentStatus || (paymentStatus === 'paid' && !wasAlreadyPaid)) {
        if (paymentStatus === 'paid') {
            // --- Side-effects solo en transición a 'paid' ---
            // Si ya estaba paid (webhook previo) y el admin re-marca, no re-disparar CAPI/WhatsApp.
            if (!wasAlreadyPaid) {

            // --- Meta CAPI: Purchase ---
            // Se dispara cuando el admin marca manualmente la inscripción como 'paid'.
            // Este es el evento ms valioso para el algoritmo de Meta: le indica quién compra.
            if (inscription.metaPurchaseFiredAt) {
              console.log(`[Admin] Purchase ya disparado para ${id}`);
            } else {
              try {
                const geo = getGeoLocationFromIp(inscription.clientIpAddress || '');
                const delivery = await fireMetaEvent({
                  eventName: 'Purchase',
                  marketingConsent: inscription.metaMarketingConsent === true,
                  email: inscription.email,
                  phone: inscription.celular,
                  firstName: inscription.nombre,
                  lastName: inscription.apellido,
                  value: inscription.coursePrice,
                  contentName: inscription.courseTitle,
                  contentIds: [inscription.courseId],
                  contentType: 'product',
                  externalId: inscription.sessionId,
                  eventId: buildEventId('purchase', id),
                  orderId: id,
                  eventTime: Math.floor(Date.now() / 1000),
                  fbc: inscription.metaFbc,
                  fbp: inscription.metaFbp,
                  clientIpAddress: inscription.clientIpAddress,
                  clientUserAgent: inscription.clientUserAgent,
                  city: geo.city,
                  country: geo.country,
                  eventSourceUrl: 'https://modista-app.com/payment/success'
                });
                if (delivery.accepted) {
                  inscription.metaPurchaseFiredAt = new Date();
                  // save happens at the end of function
                }
              } catch (capiError) {
                console.error('[Meta CAPI Purchase Error en updatePaymentStatus]:', capiError);
              }
            }

            // --- NOTIFICACIÓN WHATSAPP (Meta API) ---
            if (inscription.celular) {
              try {
                // Buscamos el curso para obtener el link de acceso pago
                const course = await Course.findOne({ title: inscription.courseTitle });
                const courseLink = course?.coursePaid || 'https://modista-app.com/cursos';

                // Preparamos los componentes para la plantilla con parámetros NOMBRADOS
                // Meta ahora prefiere nombres descriptivos en lugar de {{1}}, {{2}}
                const components = [
                  {
                    type: 'body',
                    parameters: [
                      { 
                        type: 'text', 
                        parameter_name: 'nombre_alumno', 
                        text: `${inscription.nombre} ${inscription.apellido}` 
                      },
                      { 
                        type: 'text', 
                        parameter_name: 'nombre_curso', 
                        text: inscription.courseTitle 
                      },
                      { 
                        type: 'text', 
                        parameter_name: 'enlace_acceso', 
                        text: courseLink 
                      }
                    ]
                  }
                ];
                // Disparar envío asíncrono
                // Usamos 'inscripcion_pago_utilidad' que es la que creaste en español (Categoría Utilidad)
                sendWhatsAppTemplate(inscription.celular, 'inscripcion_pago_utilidad', components, 'es_AR')
                  .then(success => {
                    if (!success) {
                      console.warn(`[WhatsApp Automation] No se pudo enviar 'inscripcion_pago_utilidad'. Posiblemente aún no esté aprobada o error de idioma.`);
                    }
                  })
                  .catch(err => console.error('[WhatsApp Automation Error]:', err));

              } catch (wsError) {
                console.error('Error preparando notificación WhatsApp:', wsError);
              }
            }
            } // cierra !wasAlreadyPaid
        }
        else if (paymentStatus === 'pending' && inscription.paymentStatus === 'paid') {

        // Liberar cupo si vuelve a pendiente
        if (inscription.turnoId && inscription.isReserved) {
          await Turno.findByIdAndUpdate(inscription.turnoId, { $inc: { cuposInscriptos: -1 } });
          inscription.isReserved = false;
        }
      }
    }

    inscription.paymentStatus = paymentStatus;
    inscription.paymentDate = paymentStatus === 'paid' ? inscription.paymentDate ?? new Date() : undefined;
    // Marcamos como 'manual' SOLO en transición a 'paid' (no en paid→pending, ni cuando ya estaba paid).
    // Si ya estaba paid y se vuelve a marcar paid, no re-marcamos (mantiene el source original).
    if (paymentStatus === 'paid' && !wasAlreadyPaid) {
      inscription.paymentSource = 'manual';
    }
    await inscription.save();
    // Un pago marcado a mano también consume el cupón (idempotente).
    if (inscription.paymentStatus === 'paid') await tryConfirmCouponUse(id);
    const invoice = paymentStatus === 'paid' && !wasAlreadyPaid && amount !== undefined && inscription.paymentSource === 'manual'
      ? await issueManualInvoice(id)
      : undefined;

    res.status(200).json({
      success: true,
      data: inscription,
      invoice,
      transitioned: paymentStatus === 'paid' && !wasAlreadyPaid,
      message: `Estado actualizado a ${paymentStatus}`
    });
  } catch (error) {
    logError('updatePaymentStatus', error instanceof Error ? error : new Error(String(error)));
    res.status(500).json({ message: 'Error al actualizar estado de pago.' });
  }
};

// @desc    Actualizar seña de una inscripción
// @route   PATCH /api/inscriptions/:id/deposit
// @access  Private (JWT + Admin role)
export const updateDeposit = async (req: Request<{ id: string }, {}, UpdateDepositBody>, res: Response) => {
  const { id } = req.params;
  const { depositAmount } = req.body;
  let reservedTurnoId: mongoose.Types.ObjectId | undefined;

  if (depositAmount <= 0) {
    return res.status(400).json({ success: false, message: 'La seña debe ser mayor a cero.' });
  }

  try {
    const inscription = await Inscription.findById(id).populate('turnoId');

    if (!inscription) {
      return res.status(404).json({ success: false, message: 'Inscripción no encontrada.' });
    }

    if (await hasFiscalPaymentLock(id, inscription.paymentStatus, inscription.paymentSource)) {
      return res.status(409).json({ success: false, message: 'No se puede cambiar la seña de un pago confirmado o facturado.' });
    }
    const originalStatus = inscription.paymentStatus;

    if (depositAmount >= inscription.coursePrice) {
      return res.status(400).json({ success: false, message: 'La seña no puede ser igual o mayor al total del curso.' });
    }

    // Si no está reservado, descontar un cupo
    if (!inscription.isReserved && inscription.turnoId) {
      const turno = await Turno.findById(inscription.turnoId);
      if (turno) {
        if (turno.cuposInscriptos >= turno.cupoMaximo) {
          return res.status(400).json({
            success: false,
            message: 'No se puede registrar la seña: El turno ya ha alcanzado su cupo máximo.'
          });
        }
        await Turno.findByIdAndUpdate(inscription.turnoId, { $inc: { cuposInscriptos: 1 } });
        reservedTurnoId = inscription.turnoId;
        inscription.isReserved = true;
      }
    }

    if (!inscription.paymentHistory || inscription.paymentHistory.length === 0) {
      const newPayment = {
        amount: depositAmount,
        date: new Date(),
        paymentMethod: 'Manual', // O un valor por defecto
        notes: 'Pago de seña inicial'
      };
      inscription.paymentHistory = [newPayment];
      inscription.paymentStatus = 'partial';
    }
    // --- FIN SINCRONIZACIÓN ---

    inscription.depositAmount = depositAmount;
    inscription.depositDate = new Date();
    inscription.$where = { paymentStatus: originalStatus };
    await inscription.save();
    reservedTurnoId = undefined;

    // Enviar correo de confirmación de seña
    try {
      await sendDepositEmail(inscription);
    } catch (err) {
      logError('sendDepositEmail', err instanceof Error ? err : new Error(String(err)));
      // No devolvemos error 500 para que la seña quede registrada aunque falle el mail
    }

    res.status(200).json({
      success: true,
      data: inscription,
      message: 'Seña registrada correctamente.'
    });
  } catch (error) {
    if (reservedTurnoId) await Turno.findByIdAndUpdate(reservedTurnoId, { $inc: { cuposInscriptos: -1 } });
    if (error instanceof Error && error.name === 'DocumentNotFoundError') return res.status(409).json({ success: false, message: 'La inscripción cambió. Actualizá la lista.' });
    logError('updateDeposit', error instanceof Error ? error : new Error(String(error)));
    res.status(500).json({ success: false, message: 'Error al actualizar la seña.' });
  }
};

/**
 * @desc    Añadir un nuevo pago a una inscripción (Aditivo)
 * @route   POST /api/inscriptions/:id/payments
 * @access  Private (JWT + Admin role)
 */
export const addPayment = async (req: Request<{ id: string }, {}, { amount: number, paymentMethod?: string, notes?: string }>, res: Response) => {
  const { id } = req.params;
  const { amount, paymentMethod, notes } = req.body;
  let reservedTurnoId: mongoose.Types.ObjectId | undefined;

  if (!amount || amount <= 0) {
    return res.status(400).json({ success: false, message: 'El monto del pago debe ser mayor a cero.' });
  }

  if (!isValidObjectId(id)) {
    return res.status(400).json({ success: false, message: 'ID de inscripción no válido.' });
  }

  try {
    const inscription = await Inscription.findById(id);

    if (!inscription) {
      return res.status(404).json({ success: false, message: 'Inscripción no encontrada.' });
    }

    if (await hasFiscalPaymentLock(id, inscription.paymentStatus, inscription.paymentSource)) {
      return res.status(409).json({ success: false, message: 'No se pueden agregar pagos a una inscripción confirmada o facturada.' });
    }

    // Lógica de cupo (solo se ejecuta con el primer pago)
    if (!inscription.isReserved && inscription.turnoId) {
      const turno = await Turno.findById(inscription.turnoId);
      if (turno) {
        if (turno.cuposInscriptos >= turno.cupoMaximo) {
          return res.status(400).json({
            success: false,
            message: 'No se puede registrar el pago: El turno ya ha alcanzado su cupo máximo.'
          });
        }
        await Turno.findByIdAndUpdate(inscription.turnoId, { $inc: { cuposInscriptos: 1 } });
        reservedTurnoId = inscription.turnoId;
        inscription.isReserved = true;
      }
    }

    // Acción 1: Añadir al historial
    const newPayment = { amount, paymentMethod, notes, date: new Date() };
    inscription.paymentHistory.push(newPayment);

    // Acción 2 (Sincronización): Actualizar depositAmount con el total del historial
    const totalPaid = inscription.paymentHistory.reduce((sum, payment) => sum + payment.amount, 0);
    inscription.depositAmount = totalPaid;

    // Acción 3 (Sincronización): Actualizar fechas
    inscription.depositDate = new Date(); // Actualiza la fecha del último depósito/pago
    
    const wasAlreadyPaid = inscription.paymentStatus === 'paid';

    // Acción 4 (Estado): Actualizar paymentStatus
    if (totalPaid >= inscription.coursePrice) {
      inscription.paymentStatus = 'paid';
      inscription.paymentDate = new Date(); // Marcar la fecha de pago completo
      if (!wasAlreadyPaid) inscription.paymentSource = 'manual';

      // --- Meta CAPI: Purchase (va addPayment) ---
      // Se dispara cuando el total acumulado de pagos parciales alcanza el precio del curso.
      if (!wasAlreadyPaid && !inscription.metaPurchaseFiredAt) {
        try {
            const geo = getGeoLocationFromIp(inscription.clientIpAddress || '');
            const delivery = await fireMetaEvent({
              eventName: 'Purchase',
              marketingConsent: inscription.metaMarketingConsent === true,
              email: inscription.email,
              phone: inscription.celular,
              firstName: inscription.nombre,
              lastName: inscription.apellido,
              value: inscription.coursePrice,
              contentName: inscription.courseTitle,
              contentIds: [inscription.courseId],
              contentType: 'product',
              externalId: inscription.sessionId,
              eventId: buildEventId('purchase', id),
              orderId: id,
              eventTime: Math.floor((inscription.paymentDate || new Date()).getTime() / 1000),
              fbc: inscription.metaFbc,
              fbp: inscription.metaFbp,
              clientIpAddress: inscription.clientIpAddress,
              clientUserAgent: inscription.clientUserAgent,
              city: geo.city,
              country: geo.country,
              eventSourceUrl: 'https://modista-app.com/payment/success'
            });
          if (delivery.accepted) {
            inscription.metaPurchaseFiredAt = new Date();
          }
        } catch (capiError) {
          console.error('[Meta CAPI Purchase Error en addPayment]:', capiError);
        }
      }
    } else {
      inscription.paymentStatus = 'partial';
    }

    inscription.$where = { paymentStatus: wasAlreadyPaid ? 'paid' : { $ne: 'paid' } };
    await inscription.save();
    reservedTurnoId = undefined;
    if (inscription.paymentStatus === 'paid') await tryConfirmCouponUse(id);

    // Enviar email
    try {
      await sendDepositEmail({ ...inscription.toObject(), lastPaymentAmount: newPayment.amount });
    } catch (err) {
      logError('sendDepositEmail after addPayment', err instanceof Error ? err : new Error(String(err)));
    }

    res.status(200).json({
      success: true,
      data: inscription,
      message: 'Pago registrado correctamente.'
    });

  } catch (error) {
    if (reservedTurnoId) await Turno.findByIdAndUpdate(reservedTurnoId, { $inc: { cuposInscriptos: -1 } });
    if (error instanceof Error && error.name === 'DocumentNotFoundError') return res.status(409).json({ success: false, message: 'La inscripción cambió. Actualizá la lista.' });
    logError('addPayment', error instanceof Error ? error : new Error(String(error)));
    res.status(500).json({ success: false, message: 'Error al registrar el pago.' });
  }
};

/**
 * @desc    Obtener el historial de pagos de una inscripción (con filtro opcional de fecha)
 * @route   GET /api/inscriptions/:id/payments
 * @access  Private (JWT + Admin role)
 */
export const getPaymentHistory = async (req: Request<{ id: string }, {}, {}, { startDate?: string }>, res: Response) => {
  const { id } = req.params;
  const { startDate } = req.query;

  if (!isValidObjectId(id)) {
    return res.status(400).json({ success: false, message: 'ID de inscripción no válido.' });
  }

  try {
    const inscription = await Inscription.findById(id).select('paymentHistory coursePrice courseId');

    if (!inscription) {
      return res.status(404).json({ success: false, message: 'Inscripción no encontrada.' });
    }

    // Determinar la fecha de inicio
    let start: Date;
    if (startDate) {
      start = new Date(startDate);
    } else {
      start = await getEffectiveStartDate(inscription.courseId);
    }

    let filteredHistory = inscription.paymentHistory;
    
    if (!isNaN(start.getTime())) {
      filteredHistory = filteredHistory.filter(payment => new Date(payment.date) >= start);
    }

    const totalPaid = filteredHistory.reduce((sum, payment) => sum + payment.amount, 0);

    res.status(200).json({
      success: true,
      data: {
        history: filteredHistory,
        totalPaid: totalPaid,
        coursePrice: inscription.coursePrice,
        startDate: start.toISOString().split('T')[0] // Retornamos la fecha usada
      }
    });
  } catch (error) {
    logError('getPaymentHistory', error instanceof Error ? error : new Error(String(error)));
    res.status(500).json({ success: false, message: 'Error al obtener el historial de pagos.' });
  }
};

/**
 * @desc    Eliminar un pago del historial de una inscripción
 * @route   DELETE /api/inscriptions/:id/payments/:paymentId
 * @access  Private (JWT + Admin role)
 */
export const deletePayment = async (req: Request<{ id: string, paymentId: string }>, res: Response) => {
  const { id, paymentId } = req.params;

  if (!isValidObjectId(id)) {
    return res.status(400).json({ success: false, message: 'ID de inscripción no válido.' });
  }

  try {
    const inscription = await Inscription.findById(id);

    if (!inscription) {
      return res.status(404).json({ success: false, message: 'Inscripción no encontrada.' });
    }

    if (await hasFiscalPaymentLock(id, inscription.paymentStatus, inscription.paymentSource)) {
      return res.status(409).json({ success: false, message: 'No se puede eliminar un pago confirmado o facturado.' });
    }
    const originalStatus = inscription.paymentStatus;
    let turnoToRelease: typeof inscription.turnoId;

    // Filtrar el pago a eliminar
    const originalLength = inscription.paymentHistory.length;
    inscription.paymentHistory = inscription.paymentHistory.filter(p => p._id && p._id.toString() !== paymentId) as any;

    if (inscription.paymentHistory.length === originalLength) {
      return res.status(404).json({ success: false, message: 'Pago no encontrado en el historial.' });
    }

    // Recalcular total y sincronizar campos antiguos
    const totalPaid = inscription.paymentHistory.reduce((sum, p) => sum + p.amount, 0);
    inscription.depositAmount = totalPaid;

    // Actualizar estado de pago
    if (totalPaid <= 0) {
      inscription.paymentStatus = 'pending';
      inscription.paymentDate = undefined;
      inscription.depositDate = undefined;

      // Si no quedan pagos, liberar el cupo del turno
      if (inscription.isReserved && inscription.turnoId) {
        turnoToRelease = inscription.turnoId;
        inscription.isReserved = false;
      }
    } else if (totalPaid >= inscription.coursePrice) {
      inscription.paymentStatus = 'paid';
    } else {
      inscription.paymentStatus = 'partial';
    }

    inscription.$where = { paymentStatus: originalStatus };
    await inscription.save();
    if (turnoToRelease) await Turno.findByIdAndUpdate(turnoToRelease, { $inc: { cuposInscriptos: -1 } });
    if (inscription.paymentStatus === 'paid') await tryConfirmCouponUse(id);

    res.status(200).json({
      success: true,
      data: {
        history: inscription.paymentHistory,
        totalPaid: inscription.totalPaid,
        coursePrice: inscription.coursePrice
      },
      message: 'Pago eliminado correctamente.'
    });

  } catch (error) {
    if (error instanceof Error && error.name === 'DocumentNotFoundError') return res.status(409).json({ success: false, message: 'La inscripción cambió. Actualizá la lista.' });
    logError('deletePayment', error instanceof Error ? error : new Error(String(error)));
    res.status(500).json({ success: false, message: 'Error al eliminar el pago.' });
  }
};

// @desc    Contar todas las inscripciones
// @route   GET /api/inscriptions/count
// @access  Public
export const countInscriptions = async (req: Request, res: Response) => {
  try {
    const { excludeWorkshops = 'false' } = req.query as { excludeWorkshops?: string };

    let excludeFilter: any = {};

    // CONDICIONAL: Solo excluir talleres si se solicita explícitamente
    if (excludeWorkshops === 'true') {
      const workshopCourses = await Course.find({ isPresencial: true }).select('uuid');
      const workshopCourseIds = workshopCourses.map(c => c.uuid).filter(Boolean);

      if (workshopCourseIds.length > 0) {
        excludeFilter.courseId = { $nin: workshopCourseIds };
      }
    }

    const total = await Inscription.countDocuments(excludeFilter);
    const paid = await Inscription.countDocuments({ ...excludeFilter, paymentStatus: 'paid' });
    const pending = await Inscription.countDocuments({ ...excludeFilter, paymentStatus: 'pending' });

    res.status(200).json({
      success: true,
      data: { total, paid, pending },
    });
  } catch (error) {
    logError('countInscriptions', error instanceof Error ? error : new Error(String(error)));
    res.status(500).json({ message: 'Error al contar las inscripciones.' });
  }
};
