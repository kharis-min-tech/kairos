import type { FormType } from './enums';
export declare const FormFieldType: {
    readonly Text: "text";
    readonly Tel: "tel";
    readonly Email: "email";
    readonly Date: "date";
    readonly Number: "number";
    readonly Select: "select";
    readonly Radio: "radio";
    readonly Checkbox: "checkbox";
    readonly Textarea: "textarea";
};
export type FormFieldType = (typeof FormFieldType)[keyof typeof FormFieldType];
export interface FormFieldOption {
    value: string;
    label: string;
}
/** Compares a single field's value against `value`. */
export interface FormFieldCondition {
    field: string;
    op: 'equals' | 'notEquals' | 'isTruthy' | 'ageUnder';
    /**
     * Comparand. Omitted for `isTruthy`. For `ageUnder` this is the age
     * threshold in years; the field is expected to hold a date string.
     */
    value?: unknown;
}
/** Boolean combinator over nested conditions. */
export interface FormCombinatorCondition {
    op: 'and' | 'or';
    conditions: FormConditionDef[];
}
export type FormConditionDef = FormFieldCondition | FormCombinatorCondition;
export interface FormFieldDef {
    id: string;
    type: FormFieldType;
    label: string;
    required?: boolean;
    placeholder?: string;
    /** For `select` / `radio` (and multi-select via `select`). */
    options?: FormFieldOption[];
    helpText?: string;
    /** Field is rendered/validated only when this condition holds. */
    visibleWhen?: FormConditionDef;
}
/**
 * A named, repeatable array of sub-fields (e.g. "children brought").
 * Submitted as an array of records keyed by the sub-field ids.
 */
export interface RepeatableGroupDef {
    kind: 'repeatable';
    id: string;
    label: string;
    fields: FormFieldDef[];
    min?: number;
    max?: number;
    /** Item label / singular noun, e.g. "Child". */
    itemLabel?: string;
    visibleWhen?: FormConditionDef;
}
/** A flat grouping of fields under a heading. */
export interface FormSectionDef {
    kind: 'section';
    id: string;
    title: string;
    description?: string;
    fields: FormFieldDef[];
    visibleWhen?: FormConditionDef;
}
/** Ordered block within a form: either a section or a repeatable group. */
export type FormBlockDef = FormSectionDef | RepeatableGroupDef;
export interface FormDefinition {
    formType: FormType;
    title: string;
    description?: string;
    blocks: FormBlockDef[];
}
/**
 * Compute whole years elapsed from an ISO-ish date string to `now`.
 * Returns `null` when the value is not a parseable date.
 */
export declare function ageInYears(value: unknown, now: Date): number | null;
/**
 * Pure evaluation of a `visibleWhen` condition against a flat bag of
 * field values. No React, no I/O. `now` is injectable for testability;
 * defaults to the current date.
 */
export declare function evaluateCondition(cond: FormConditionDef, values: Record<string, unknown>, now?: Date): boolean;
export declare const FIRST_TIME_VISITOR_FORM: FormDefinition;
/** Registry of declarative form definitions, keyed by `FormType`. */
export declare const FORM_DEFINITIONS: Partial<Record<FormType, FormDefinition>>;
//# sourceMappingURL=form-engine.d.ts.map