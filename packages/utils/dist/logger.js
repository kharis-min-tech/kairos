import { AsyncLocalStorage } from 'node:async_hooks';
const LEVELS = { debug: 0, info: 1, warn: 2, error: 3 };
const contextStorage = new AsyncLocalStorage();
/**
 * Run `fn` with the given log context attached to every logger call within it
 * (and any async work it spawns). The Hono logging middleware uses this at
 * request entry; tests can use it directly to assert correlated output.
 */
export function withLoggerContext(ctx, fn) {
    return contextStorage.run(ctx, fn);
}
/**
 * Mutate the current request's context — useful when downstream code learns
 * something new (e.g. resolved branchId after auth) and wants subsequent log
 * lines in the same request to carry it. No-op outside a withLoggerContext
 * scope so module-level code doesn't crash.
 */
export function patchLoggerContext(patch) {
    const current = contextStorage.getStore();
    if (current)
        Object.assign(current, patch);
}
/**
 * Read the current context (mostly for tests / middleware that needs to read
 * back what's tracked).
 */
export function getLoggerContext() {
    return contextStorage.getStore();
}
function resolveLevel() {
    // Node path picks up the env var; Workers path falls through to 'info'.
    if (typeof process !== 'undefined' && process.env && process.env['LOG_LEVEL']) {
        return process.env['LOG_LEVEL'];
    }
    return 'info';
}
function shouldLog(level) {
    return LEVELS[level] >= LEVELS[resolveLevel()];
}
function emit(level, msg, fields) {
    if (!shouldLog(level))
        return;
    const ctx = contextStorage.getStore();
    const payload = {
        ts: new Date().toISOString(),
        level,
        msg,
        ...(ctx ?? {}),
        ...(fields ?? {}),
    };
    // Always stringify — Workers Logs and downstream Logpush both expect text;
    // Axiom parses the JSON line into columns automatically.
    const out = JSON.stringify(payload);
    if (level === 'error')
        console.error(out);
    else if (level === 'warn')
        console.warn(out);
    else if (level === 'debug')
        console.debug(out);
    else
        console.info(out);
}
export const logger = {
    debug(msg, fields) {
        emit('debug', msg, fields);
    },
    info(msg, fields) {
        emit('info', msg, fields);
    },
    warn(msg, fields) {
        emit('warn', msg, fields);
    },
    error(msg, fields) {
        emit('error', msg, fields);
    },
};
//# sourceMappingURL=logger.js.map