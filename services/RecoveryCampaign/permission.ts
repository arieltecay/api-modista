export interface ContactPreference {
  optedInAt?: Date | null;
  optedOutAt?: Date | null;
}

export const hasContactPermission = (preference: ContactPreference | null): boolean =>
  Boolean(preference?.optedInAt && (!preference.optedOutAt || preference.optedInAt > preference.optedOutAt));
