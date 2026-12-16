import { Request, Response as ExpressResponse } from 'express';
import Inscription from '../../models/Inscription.js';
import Turno from '../../models/Turno.js';
import Course from '../../models/Course.js';
import { logError } from '../../services/logger.js';
import { GetInscriptionsQuery, ExportInscriptionsQuery } from './types.js';
import mongoose from 'mongoose';
import { sendEmail } from '../../services/emailServices.js';
import { releaseSeat } from '../../services/Coupons/reservation.js';

/**
 * @desc    Obtener inscripciones exclusivas de un taller presencial
 * @route   GET /api/workshop-inscriptions/:workshopId
 * @access  Private (Admin)
 */
export const getWorkshopInscriptions = async (req: Request<{ workshopId: string }, {}, {}, GetInscriptionsQuery>, res: ExpressResponse) => {
  const { workshopId } = req.params;
  const { page = '1', limit = '10', search, sortBy, sortOrder, paymentStatusFilter = 'all', turnoFilter } = req.query;

  try {
    // Buscar el curso para obtener tanto el _id como el uuid
    let course = null;
    if (mongoose.Types.ObjectId.isValid(workshopId)) {
      course = await Course.findById(workshopId);
    }
    if (!course) {
      course = await Course.findOne({ uuid: workshopId });
    }

    // Crear un filtro que busque por cualquiera de los dos IDs posibles (UUID o ObjectId)
    const idFilter = course 
      ? { $in: [course.uuid, (course._id as any).toString()] }
      : workshopId;

    let queryFilter: any = { courseId: idFilter };

    if (search) {
      const searchRegex = { $regex: search, $options: 'i' };
      queryFilter.$or = [
        { nombre: searchRegex },
        { apellido: searchRegex },
        { email: searchRegex }
      ];
    }

    if (paymentStatusFilter !== 'all') {
      queryFilter.paymentStatus = paymentStatusFilter;
    }

    if (turnoFilter && turnoFilter !== 'all' && mongoose.Types.ObjectId.isValid(turnoFilter)) {
      queryFilter.turnoId = turnoFilter;
    }

    const sortOptions: { [key: string]: 1 | -1 } = {};
    if (sortBy) {
      // Mapeo de campos de frontend a backend si es necesario
      const sortKey = sortBy === 'horario' ? 'turnoId' : sortBy;
      sortOptions[sortKey] = sortOrder === 'asc' ? 1 : -1;
    } else {
      sortOptions.fechaInscripcion = -1;
    }

    const options = {
      page: parseInt(page, 10),
      limit: parseInt(limit, 10),
      sort: sortOptions,
      populate: 'turnoId'
    };

    const result = await (Inscription as any).paginate(queryFilter, options);

    res.status(200).json({
      data: result.docs,
      total: result.totalDocs,
      totalPages: result.totalPages,
      currentPage: result.page,
    });
  } catch (error) {
    logError('getWorkshopInscriptions', error instanceof Error ? error : new Error(String(error)));
    res.status(500).json({ message: 'Error al obtener las inscripciones del taller.' });
  }
};

/**
 * @desc    Exportar inscripciones de un taller a Excel
 * @route   GET /api/workshop-inscriptions/:workshopId/export
 * @access  Private (Admin)
 */
export const exportWorkshopInscriptions = async (req: Request<{ workshopId: string }, {}, {}, ExportInscriptionsQuery>, res: ExpressResponse) => {
  const { workshopId } = req.params;
  const { paymentStatusFilter = 'all', search, turnoFilter } = req.query;

  try {
    let queryFilter: any = { courseId: workshopId };

    if (search) {
      const searchRegex = { $regex: search, $options: 'i' };
      queryFilter.$or = [
        { nombre: searchRegex },
        { apellido: searchRegex },
        { email: searchRegex }
      ];
    }

    if (paymentStatusFilter !== 'all') {
      queryFilter.paymentStatus = paymentStatusFilter;
    }

    if (turnoFilter && turnoFilter !== 'all' && mongoose.Types.ObjectId.isValid(turnoFilter)) {
      queryFilter.turnoId = turnoFilter;
    }

    const inscriptions = await Inscription.find(queryFilter).populate('turnoId').sort({ fechaInscripcion: -1 });

    // Se carga acá y no al arrancar: solo la usa este export.
    const { default: ExcelJS } = await import('exceljs');
    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet('Inscripciones Taller');

    worksheet.columns = [
      { header: 'Nombre', key: 'nombre', width: 20 },
      { header: 'Apellido', key: 'apellido', width: 20 },
      { header: 'Email', key: 'email', width: 30 },
      { header: 'Celular', key: 'celular', width: 15 },
      { header: 'Día', key: 'dia', width: 15 },
      { header: 'Horario', key: 'horario', width: 15 },
      { header: 'Precio', key: 'coursePrice', width: 10 },
      { header: 'Total Pagado', key: 'totalPaid', width: 10 },
      { header: 'Estado', key: 'paymentStatus', width: 15 },
      { header: 'Fecha Insc.', key: 'fechaInscripcion', width: 20 },
    ];

    worksheet.getRow(1).font = { bold: true };

    inscriptions.forEach(ins => {
      const turno: any = ins.turnoId;
      worksheet.addRow({
        ...ins.toObject(),
        dia: turno?.diaSemana || 'N/A',
        horario: turno?.horaInicio || 'N/A',
        paymentStatus: ins.paymentStatus === 'paid' ? 'Pagado' : 'Pendiente',
        fechaInscripcion: ins.fechaInscripcion.toLocaleDateString('es-AR'),
      });
    });

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="taller_${workshopId}.xlsx"`);

    await workbook.xlsx.write(res);
    res.end();

  } catch (error) {
    logError('exportWorkshopInscriptions', error instanceof Error ? error : new Error(String(error)));
    res.status(500).json({ message: 'Error al exportar los datos del taller.' });
  }
};

/**
 * @desc    Obtener datos detallados de un taller para la página de detalles
 * @route   GET /api/workshop-inscriptions/:workshopId/details
 * @access  Private (Admin)
 * @returns Datos limpios y organizados: resúmenes, inscriptos agrupados por turno
 */
export const getWorkshopDetails = async (req: Request<{ workshopId: string }>, res: ExpressResponse) => {
  const { workshopId } = req.params;

  try {
    let course = null;
    if (mongoose.Types.ObjectId.isValid(workshopId)) {
      course = await Course.findById(workshopId);
    }
    
    if (!course) {
      course = await Course.findOne({ uuid: workshopId });
    }
    
    const inscriptions = await Inscription.find({
      courseId: workshopId,
      isReserved: true, // Mantenemos la lógica de solo mostrar inscriptos que han asegurado su lugar
    }).populate('turnoId').sort({ fechaInscripcion: -1 });

    if (inscriptions.length === 0) {
      return res.status(200).json({
        workshopTitle: course?.title || 'Taller no encontrado',
        workshopPrice: course?.price || 0,
        summary: { totalPaidCount: 0, partialPaidCount: 0, totalInscriptions: 0 },
        turnoGroups: []
      });
    }

    const workshopTitle = course?.title || inscriptions[0].courseTitle;
    const workshopPrice = course?.price || inscriptions[0].coursePrice;

    const totalPaidCount = inscriptions.filter(
      (insc) => insc.paymentStatus === 'paid'
    ).length;

    const partialPaidCount = inscriptions.filter(
      (insc) => insc.paymentStatus === 'partial'
    ).length;

    const turnoMap = new Map<string, {
      turnoId: string;
      turnoLabel: string;
      capacity: number;
      enrolled: number;
      inscriptions: Array<{
        _id: string;
        nombre: string;
        apellido: string;
        totalPaid: number; // Campo actualizado
        isFullPayment: boolean;
      }>;
    }>();

    for (const insc of inscriptions) {
      const turno: any = insc.turnoId;
      const turnoId = turno?._id?.toString() || 'sin-turno';
      
      if (!turnoMap.has(turnoId)) {
        const turnoData = turno ? {
          turnoLabel: `${turno.diaSemana} ${turno.horaInicio} - ${turno.horaFin}`,
          capacity: turno.cupoMaximo,
          enrolled: turno.cuposInscriptos
        } : {
          turnoLabel: 'Sin turno asignado',
          capacity: 0,
          enrolled: 0
        };

        turnoMap.set(turnoId, {
          turnoId,
          ...turnoData,
          inscriptions: []
        });
      }
      
      turnoMap.get(turnoId)!.inscriptions.push({
        _id: String(insc._id),
        nombre: insc.nombre,
        apellido: insc.apellido,
        totalPaid: insc.totalPaid, // Usamos el virtual
        isFullPayment: insc.paymentStatus === 'paid'
      });
    }

    const turnoGroups = Array.from(turnoMap.values());

    res.status(200).json({
      workshopTitle,
      workshopPrice,
      summary: {
        totalPaidCount,
        partialPaidCount,
        totalInscriptions: inscriptions.length
      },
      turnoGroups
    });
  } catch (error) {
    logError('getWorkshopDetails', error instanceof Error ? error : new Error(String(error)));
    res.status(500).json({ message: 'Error al obtener los detalles del taller.' });
  }
};


/**
 * @desc    Actualizar el turno de una inscripción
 * @route   PUT /api/workshop-inscriptions/:inscriptionId/schedule
 * @access  Private (Admin)
 */
export const updateInscriptionSchedule = async (req: Request<{ inscriptionId: string }, {}, { newTurnoId: string }>, res: ExpressResponse) => {
  const { inscriptionId } = req.params;
  const { newTurnoId } = req.body;

  // Basic validation
  if (!mongoose.Types.ObjectId.isValid(inscriptionId)) {
    return res.status(400).json({ message: 'ID de inscripción inválido.' });
  }
  if (!newTurnoId || !mongoose.Types.ObjectId.isValid(newTurnoId)) {
    return res.status(400).json({ message: 'ID de nuevo turno inválido.' });
  }

  const session = await mongoose.startSession();
  session.startTransaction();

  try {
    // Find the inscription, populating the original turnoId
    const inscription = await Inscription.findById(inscriptionId).populate('turnoId').session(session);

    if (!inscription) {
      await session.abortTransaction();
      session.endSession();
      return res.status(404).json({ message: 'Inscripción no encontrada.' });
    }

    const originalTurno = inscription.turnoId as any;
    const courseId = inscription.courseId; // Assuming courseId is available on Inscription

    // Fetch the new Turno and validate its details
    const newTurno = await Turno.findById(newTurnoId).session(session);

    if (!newTurno) {
      await session.abortTransaction();
      session.endSession();
      return res.status(404).json({ message: 'Nuevo turno no encontrado.' });
    }

    let courseIdForValidation = inscription.courseId;

    // Resolve courseId if it's not a valid ObjectId (likely a UUID) to match Turno's courseId (ObjectId)
    if (courseIdForValidation && !mongoose.Types.ObjectId.isValid(courseIdForValidation)) {
      const course = await Course.findOne({ uuid: courseIdForValidation }).session(session);
      if (course) {
        courseIdForValidation = (course._id as any).toString();
      }
    }

    // Check if the new turno belongs to the same course
    if (newTurno.courseId.toString() !== courseIdForValidation.toString()) {
      await session.abortTransaction();
      session.endSession();
      return res.status(400).json({ message: 'El nuevo turno no pertenece al mismo curso.' });
    }

    // Check if new turno is full
    if (newTurno.cuposInscriptos >= newTurno.cupoMaximo) {
      await session.abortTransaction();
      session.endSession();
      return res.status(400).json({ message: 'El nuevo turno seleccionado ya está lleno.' });
    }

    // Check if user is already enrolled in the new turno for the same course
    const existingEnrollmentInNewTurno = await Inscription.findOne({
      email: inscription.email, // Using email as user identifier
      turnoId: newTurnoId,
      courseId: courseId // Ensure it's for the same course
    }).session(session);

    if (existingEnrollmentInNewTurno) {
      await session.abortTransaction();
      session.endSession();
      return res.status(400).json({ message: 'El usuario ya está inscrito en el nuevo turno seleccionado para este curso.' });
    }

    // If original turno exists and is different from new turno, decrement its enrollment count
    if (originalTurno && originalTurno._id && originalTurno._id.toString() !== newTurnoId.toString()) {
      await Turno.updateOne(
        { _id: originalTurno._id },
        { $inc: { cuposInscriptos: -1 } },
        { session }
      );
    }

    // Increment new turno's enrollment count
    await Turno.updateOne(
      { _id: newTurnoId },
      { $inc: { cuposInscriptos: 1 } },
      { session }
    );

    // Update inscription with new turnoId
    inscription.turnoId = new mongoose.Types.ObjectId(newTurnoId) as any;
    await inscription.save({ session });

    await session.commitTransaction();
    session.endSession();

    res.status(200).json({ message: 'Horario de inscripción actualizado exitosamente.', inscription });

  } catch (error) {
    await session.abortTransaction();
    session.endSession();
    logError('updateInscriptionSchedule', error instanceof Error ? error : new Error(String(error)));
    res.status(500).json({ message: 'Error al actualizar el horario de la inscripción.' });
  }
}


/**
 * @desc    Obtener turnos disponibles para reagendar una inscripción
 * @route   GET /api/workshop-inscriptions/inscription/:inscriptionId/available-turnos
 * @access  Private (Admin)
 */
export const getAvailableTurnosForReschedule = async (req: Request<{ inscriptionId: string }>, res: ExpressResponse) => {
  const { inscriptionId } = req.params;

  try {
    if (!mongoose.Types.ObjectId.isValid(inscriptionId)) {
      return res.status(400).json({ message: 'ID de inscripción inválido.' });
    }

    const inscription = await Inscription.findById(inscriptionId);
    if (!inscription) {
      return res.status(404).json({ message: 'Inscripción no encontrada.' });
    }

    const courseId = inscription.courseId;
    const currentTurnoId = inscription.turnoId ? inscription.turnoId.toString() : null;

    let targetCourseId = courseId;

    if (!courseId || !mongoose.Types.ObjectId.isValid(courseId)) {
      const course = await Course.findOne({ uuid: courseId });

      if (!course) {
        return res.status(400).json({ message: 'ID de curso inválido en la inscripción.' });
      }
      targetCourseId = (course as any)._id.toString();
    }

    // Fetch all active turnos for this course
    const turnos = await Turno.find({
      courseId: targetCourseId,
      isActive: true,
    }).sort({ diaSemana: 1, horaInicio: 1 });

    const availableTurnos = turnos.filter(turno => {
      const isCurrentTurno = currentTurnoId && (turno as any)._id.toString() === currentTurnoId;
      const hasSpace = turno.cuposInscriptos < turno.cupoMaximo;

      if (isCurrentTurno) return true;
      return hasSpace; // Filter only by hasSpace, ignore isBlocked for new options
    });

    res.status(200).json(availableTurnos);

  } catch (error) {
    logError('getAvailableTurnosForReschedule', error instanceof Error ? error : new Error(String(error)));
    res.status(500).json({ message: 'Error al obtener turnos disponibles.' });
  }
};


/**
 * @desc    Eliminar una inscripción de un taller
 * @route   DELETE /api/inscriptions/workshop/:inscriptionId
 * @access  Private (Admin)
 */
export const deleteWorkshopInscription = async (req: Request<{ inscriptionId: string }>, res: ExpressResponse) => {
  const { inscriptionId } = req.params;

  if (!mongoose.Types.ObjectId.isValid(inscriptionId)) {
    return res.status(400).json({ message: 'ID de inscripción inválido.' });
  }

  const session = await mongoose.startSession();
  session.startTransaction();

  try {
    const inscription = await Inscription.findById(inscriptionId).session(session);

    if (!inscription) {
      await session.abortTransaction();
      session.endSession();
      return res.status(404).json({ message: 'Inscripción no encontrada.' });
    }

    const { turnoId } = inscription;

    if (turnoId) {
      const updateResult = await Turno.updateOne(
        { _id: turnoId, cuposInscriptos: { $gt: 0 } },
        { $inc: { cuposInscriptos: -1 } },
        { session }
      );

      if (updateResult.modifiedCount === 0) {
        logError('deleteWorkshopInscription', new Error(`No se pudo decrementar el cupo para el turno ${turnoId}. El cupo podría ser ya 0.`));
      }
    }

    await Inscription.findByIdAndDelete(inscriptionId, { session });

    await session.commitTransaction();
    session.endSession();

    // El lugar que la inscripción tenía en su cupón de descuento también se libera.
    if (inscription.couponId) await releaseSeat(inscription.couponId, inscription._id);

    res.status(200).json({ message: 'Inscripción eliminada y cupo liberado correctamente.' });

  } catch (error) {
    await session.abortTransaction();
    session.endSession();
    logError('deleteWorkshopInscription', error instanceof Error ? error : new Error(String(error)));
    res.status(500).json({ message: 'Error interno del servidor al eliminar la inscripción.' });
  }
};


/**
 * @desc    Actualizar datos personales de una inscripción de taller y reenviar mail de confirmación
 * @route   PATCH /api/workshop-inscriptions/:inscriptionId/personal-data
 * @access  Private (Admin)
 */
export const updateInscriptionPersonalData = async (
  req: Request<{ inscriptionId: string }, {}, { nombre: string; apellido: string; email: string; celular: string }>,
  res: ExpressResponse
) => {
  const { inscriptionId } = req.params;
  const { nombre, apellido, email, celular } = req.body;

  // 1. Validar ObjectId
  if (!mongoose.Types.ObjectId.isValid(inscriptionId)) {
    return res.status(400).json({ message: 'ID de inscripción inválido.' });
  }

  // 2. Validar campos obligatorios
  const trimmedNombre = nombre?.trim();
  const trimmedApellido = apellido?.trim();
  const trimmedEmail = email?.trim().toLowerCase();
  const trimmedCelular = celular?.trim();

  if (!trimmedNombre || !trimmedApellido || !trimmedEmail || !trimmedCelular) {
    return res.status(400).json({ message: 'Todos los campos son obligatorios' });
  }

  // 3. Validar email con la regex del modelo
  const emailRegex = /^\w+([\.-]?\w+)*@\w+([\.-]?\w+)*(\.\w{2,3})+$/;
  if (!emailRegex.test(trimmedEmail)) {
    return res.status(400).json({ message: 'Por favor, introduce un email válido' });
  }

  try {
    // 4. Buscar inscripción con populate de turnoId
    const inscription = await Inscription.findById(inscriptionId).populate('turnoId');

    if (!inscription) {
      return res.status(404).json({ message: 'Inscripción no encontrada.' });
    }

    // 5. Chequear duplicado de email para el mismo curso (excluyendo la inscripción actual)
    const existingInscription = await Inscription.findOne({
      email: trimmedEmail,
      courseId: inscription.courseId,
      _id: { $ne: inscriptionId }
    });

    if (existingInscription) {
      return res.status(409).json({ message: 'Ya existe una inscripción con ese email para este curso.' });
    }

    // 6. Actualizar los 4 campos
    inscription.nombre = trimmedNombre;
    inscription.apellido = trimmedApellido;
    inscription.email = trimmedEmail;
    inscription.celular = trimmedCelular;

    await inscription.save();

    // 7. Construir link de pago (misma prioridad que el flujo original)
    let effectiveLink = '';
    if (inscription.mpPreferenceId) {
      effectiveLink = `https://www.mercadopago.com.ar/checkout/v1/redirect?pref_id=${inscription.mpPreferenceId}`;
    } else {
      // Resolver Course por courseId (soporta UUID u ObjectId)
      let course = null;
      if (mongoose.Types.ObjectId.isValid(inscription.courseId)) {
        course = await Course.findById(inscription.courseId);
      }
      if (!course) {
        course = await Course.findOne({ uuid: inscription.courseId });
      }
      // Con cupón el link estático del curso cobraría el precio de lista: no se usa.
      if (course?.mpPaymentLink && !inscription.couponId) {
        effectiveLink = course.mpPaymentLink;
      }
    }

    // Agregar UTMs
    const trackedPaymentLink = effectiveLink
      ? `${effectiveLink}${effectiveLink.includes('?') ? '&' : '?'}utm_source=email&utm_medium=email&utm_campaign=payment_reminder`
      : '';

    // 8. Disparar mail en fire-and-forget (sin bloquear la respuesta)
    sendEmail({
      to: inscription.email,
      subject: `Confirmacion de tu Inscripcion - ${inscription.courseTitle}`,
      templateName: 'teamplate',
      data: {
        name: `${inscription.nombre} ${inscription.apellido}`,
        courseTitle: inscription.courseTitle,
        price: inscription.coursePrice.toString(),
        paymentLink: trackedPaymentLink,
        year: new Date().getFullYear().toString(),
      },
    }).catch(() => {});

    // 9. Responder 200
    res.status(200).json({
      success: true,
      data: inscription,
      message: 'Datos actualizados y mail de confirmación reenviado'
    });

  } catch (error) {
    logError('updateInscriptionPersonalData', error instanceof Error ? error : new Error(String(error)));
    
    // Manejar error de índice único duplicado (código 11000)
    if (error instanceof Error && 'code' in error && (error as any).code === 11000) {
      return res.status(409).json({ message: 'Ya existe una inscripción con ese email para este curso.' });
    }
    
    res.status(500).json({ message: 'Error al actualizar los datos de la inscripción.' });
  }
};