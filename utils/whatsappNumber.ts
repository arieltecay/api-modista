/**
 * Número de Argentina para ruteo internacional (54 + código de área + número): solo dígitos y
 * sin el '9' de celular después del '54', que Meta Cloud API no acepta. Ej.: 549381... -> 54381...
 */
export const toWhatsAppNumber = (to: string): string => {
  const digits = to.replace(/\D/g, '');
  return digits.startsWith('549') ? `54${digits.substring(3)}` : digits;
};
