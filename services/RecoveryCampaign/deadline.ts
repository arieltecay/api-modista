/** A timeout means delivery is unknown. The caller must keep the recipient reserved. */
export const withDeadline = async (send: Promise<boolean>, timeoutMs: number): Promise<boolean> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([send, new Promise<boolean>(resolve => { timer = setTimeout(() => resolve(false), timeoutMs); })]);
  } finally {
    if (timer) clearTimeout(timer);
  }
};
