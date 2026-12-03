import type { SendingWindow } from './types.js';

export const RECOVERY_SENDING_WINDOW: SendingWindow = { startHour: 9, endHour: 20, timeZone: 'America/Argentina/Buenos_Aires' };

/** Recovery messages only go out during local daytime hours, whatever triggers the batch. */
export const isWithinSendingWindow = (date: Date, window: SendingWindow = RECOVERY_SENDING_WINDOW): boolean => {
  const hour = Number(new Intl.DateTimeFormat('en-US', { timeZone: window.timeZone, hour: 'numeric', hourCycle: 'h23' }).format(date));
  return hour >= window.startHour && hour < window.endHour;
};
