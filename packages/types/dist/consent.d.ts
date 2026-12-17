/**
 * Consent taxonomy. Phase 3 tracks three independent acceptances:
 *   - terms    — Terms & Conditions
 *   - privacy  — Privacy Notice
 *   - marketing — Optional marketing comms
 *
 * Version per type is supplied via env (CONSENT_VERSION_TERMS,
 * CONSENT_VERSION_PRIVACY, CONSENT_VERSION_MARKETING) so an admin can bump
 * the prompt by changing a wrangler secret rather than running SQL.
 */
export declare const ConsentType: {
    readonly Terms: "terms";
    readonly Privacy: "privacy";
    readonly Marketing: "marketing";
};
export type ConsentType = (typeof ConsentType)[keyof typeof ConsentType];
export declare const CONSENT_TYPES: readonly ConsentType[];
export declare const CONSENT_TYPE_LABEL: Record<ConsentType, string>;
export declare const CONSENT_TYPE_DESCRIPTION: Record<ConsentType, string>;
/**
 * Whether a consent type is required to use the app. Terms + Privacy are
 * required (block the app until accepted); Marketing is optional.
 */
export declare const CONSENT_TYPE_REQUIRED: Record<ConsentType, boolean>;
export interface ConsentStatus {
    consentType: ConsentType;
    currentVersion: string;
    acceptedVersion: string | null;
    granted: boolean | null;
    grantedAt: string | null;
    required: boolean;
    needsAccept: boolean;
}
export interface ListMyConsentResponse {
    statuses: ConsentStatus[];
}
export interface RecordConsentRequest {
    consentType: ConsentType;
    granted: boolean;
}
//# sourceMappingURL=consent.d.ts.map