export const acceptsRecoveryCronSecret = (authorization: string | undefined, recoverySecret: string | undefined, vercelSecret: string | undefined): boolean =>
  Boolean((recoverySecret && authorization === `Bearer ${recoverySecret}`) || (vercelSecret && authorization === `Bearer ${vercelSecret}`));
