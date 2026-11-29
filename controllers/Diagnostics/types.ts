import type { z } from 'zod';
import type { enrollmentDiagnosticSchema } from './schemas.js';

export type EnrollmentDiagnostic = z.infer<typeof enrollmentDiagnosticSchema>;
