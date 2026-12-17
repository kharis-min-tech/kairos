import type { PaginatedResponse } from '@kairos/types';
export declare function successResponse<T>(data: T, message?: string): {
    success: true;
    data: T;
    message: string | undefined;
};
export declare function errorResponse(message: string, code?: string): {
    success: false;
    message: string;
    code: string | undefined;
};
export declare function paginatedResponse<T>(data: T[], total: number, page: number, limit: number): PaginatedResponse<T>;
export declare function parsePagination(params: {
    page?: string;
    limit?: string;
}): {
    page: number;
    limit: number;
    offset: number;
};
//# sourceMappingURL=response.d.ts.map