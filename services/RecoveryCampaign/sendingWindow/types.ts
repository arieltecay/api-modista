export interface SendingWindow {
  /** First local hour allowed, inclusive (0-23). */
  startHour: number;
  /** Local hour where sending stops, exclusive (0-23). */
  endHour: number;
  /** IANA time zone the hours are read in. */
  timeZone: string;
}
