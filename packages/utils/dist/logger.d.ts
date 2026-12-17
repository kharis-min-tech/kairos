/**
 * Per-request fields that get merged into every log entry within the request.
 * Modules can extend their own log calls with ad-hoc fields on top.
 */
export interface LoggerContext {
    requestId?: string;
    method?: string;
    path?: string;
    memberId?: string;
    activeRole?: string;
    branchId?: string;
    fellowshipId?: string;
    departmentId?: string;
    [key: string]: unknown;
}
/**
 * Run `fn` with the given log context attached to every logger call within it
 * (and any async work it spawns). The Hono logging middleware uses this at
 * request entry; tests can use it directly to assert correlated output.
 */
export declare function withLoggerContext<T>(ctx: LoggerContext, fn: () => T): T;
/**
 * Mutate the current request's context — useful when downstream code learns
 * something new (e.g. resolved branchId after auth) and wants subsequent log
 * lines in the same request to carry it. No-op outside a withLoggerContext
 * scope so module-level code doesn't crash.
 */
export declare function patchLoggerContext(patch: Partial<LoggerContext>): void;
/**
 * Read the current context (mostly for tests / middleware that needs to read
 * back what's tracked).
 */
export declare function getLoggerContext(): LoggerContext | undefined;
export declare const logger: {
    debug(msg: string, fields?: Record<string, unknown>): void;
    info(msg: string, fields?: Record<string, unknown>): void;
    warn(msg: string, fields?: Record<string, unknown>): void;
    error(msg: string, fields?: Record<string, unknown>): void;
};
//# sourceMappingURL=logger.d.ts.map