import { createWorker } from "./app";

export type { ConfigData, HealthData, WorkerEnv } from "./app";

/**
 * Worker entrypoint. This module exports only the handler: the Workers runtime
 * treats every named export of the entry module as a handler binding, so the
 * app and its helpers live in `./app`.
 */
export default createWorker();
