/** Hash a plaintext password with argon2id, returning a PHC-formatted string. */
export declare function hashPassword(plaintext: string): Promise<string>;
/** Verify a plaintext password against a stored PHC-formatted argon2id hash. */
export declare function verifyPassword(plaintext: string, stored: string): Promise<boolean>;
/** Generate a random token, returned as a lowercase hex string of length `2 * bytes`. */
export declare function randomTokenHex(bytes: number): string;
//# sourceMappingURL=password.d.ts.map