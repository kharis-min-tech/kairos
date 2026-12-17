export function successResponse(data, message) {
    return { success: true, data, message };
}
export function errorResponse(message, code) {
    return { success: false, message, code };
}
export function paginatedResponse(data, total, page, limit) {
    return {
        data,
        meta: {
            page,
            limit,
            total,
            totalPages: Math.ceil(total / limit),
        },
    };
}
export function parsePagination(params) {
    const page = Math.max(1, parseInt(params.page ?? '1', 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(params.limit ?? '20', 10) || 20));
    const offset = (page - 1) * limit;
    return { page, limit, offset };
}
//# sourceMappingURL=response.js.map