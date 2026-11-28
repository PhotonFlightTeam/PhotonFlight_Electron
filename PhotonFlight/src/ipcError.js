// Electron prefixes errors thrown in main with "Error invoking remote method ..."; gRPC adds its
// status code ("10 ABORTED: ...").
export const cleanError = (error) =>
  error.message
    .replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '')
    .replace(/^\d+ [A-Z_]+: /, '');
