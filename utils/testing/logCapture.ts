import Transport from 'winston-transport';
import { logger } from '../../services/logger.js';

export type CapturedLog = Record<string, unknown> & { level: string; message: string };

class CaptureTransport extends Transport {
  readonly records: CapturedLog[] = [];

  log(info: CapturedLog, callback: () => void) {
    this.records.push(info);
    callback();
  }
}

/** Records everything the shared logger writes until `stop` is called. */
export const captureLogs = () => {
  const transport = new CaptureTransport();
  logger.add(transport);
  return {
    records: transport.records,
    byEvent: (event: string) => transport.records.filter((record) => record.event === event),
    stop: () => {
      logger.remove(transport);
    },
  };
};
