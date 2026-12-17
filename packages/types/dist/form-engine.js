// ── Declarative Form Engine ────────────────────────────────
//
// Pure, serializable form-definition spec + condition evaluator.
// No React, no I/O, no app dependencies — imported by BOTH the web
// renderer and the API validator. Keep it that way.
//
// A `FormDefinition` is authored as data (see FIRST_TIME_VISITOR_FORM)
// and keyed by `FormType`. The engine is intentionally minimal-but-real:
// only what the first-timer form needs today, but cleanly generalizable.
// ── Field types ────────────────────────────────────────────
export const FormFieldType = {
    Text: 'text',
    Tel: 'tel',
    Email: 'email',
    Date: 'date',
    Number: 'number',
    Select: 'select',
    Radio: 'radio',
    Checkbox: 'checkbox',
    Textarea: 'textarea',
};
// ── Evaluator ──────────────────────────────────────────────
function isCombinator(cond) {
    return cond.op === 'and' || cond.op === 'or';
}
/**
 * Compute whole years elapsed from an ISO-ish date string to `now`.
 * Returns `null` when the value is not a parseable date.
 */
export function ageInYears(value, now) {
    if (typeof value !== 'string' && !(value instanceof Date))
        return null;
    const dob = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(dob.getTime()))
        return null;
    let age = now.getFullYear() - dob.getFullYear();
    const monthDelta = now.getMonth() - dob.getMonth();
    if (monthDelta < 0 || (monthDelta === 0 && now.getDate() < dob.getDate())) {
        age -= 1;
    }
    return age;
}
/**
 * Pure evaluation of a `visibleWhen` condition against a flat bag of
 * field values. No React, no I/O. `now` is injectable for testability;
 * defaults to the current date.
 */
export function evaluateCondition(cond, values, now = new Date()) {
    if (isCombinator(cond)) {
        if (cond.op === 'and') {
            return cond.conditions.every((c) => evaluateCondition(c, values, now));
        }
        return cond.conditions.some((c) => evaluateCondition(c, values, now));
    }
    const actual = values[cond.field];
    switch (cond.op) {
        case 'equals':
            return actual === cond.value;
        case 'notEquals':
            return actual !== cond.value;
        case 'isTruthy':
            return Boolean(actual);
        case 'ageUnder': {
            const threshold = typeof cond.value === 'number' ? cond.value : Number(cond.value);
            if (Number.isNaN(threshold))
                return false;
            const age = ageInYears(actual, now);
            if (age === null)
                return false;
            return age < threshold;
        }
        default: {
            // Exhaustiveness guard — unknown operators never match.
            return false;
        }
    }
}
// ── First-time-visitor form definition (authored as data) ──
export const FIRST_TIME_VISITOR_FORM = {
    formType: 'first_time_visitor',
    title: 'First-Time Visitor',
    description: 'Welcome! Tell us a little about yourself so we can follow up.',
    blocks: [
        {
            kind: 'section',
            id: 'about-you',
            title: 'About you',
            fields: [
                { id: 'firstName', type: 'text', label: 'First name', required: true },
                { id: 'lastName', type: 'text', label: 'Last name', required: true },
                { id: 'middleName', type: 'text', label: 'Middle name' },
                { id: 'dateOfBirth', type: 'date', label: 'Date of birth', required: true },
                {
                    id: 'gender',
                    type: 'radio',
                    label: 'Gender',
                    options: [
                        { value: 'Male', label: 'Male' },
                        { value: 'Female', label: 'Female' },
                    ],
                },
                {
                    id: 'isUnder16',
                    type: 'radio',
                    label: 'Are you under 16?',
                    helpText: 'We may derive this from your date of birth.',
                    options: [
                        { value: 'Yes', label: 'Yes' },
                        { value: 'No', label: 'No' },
                    ],
                },
            ],
        },
        {
            kind: 'section',
            id: 'contact',
            title: 'Contact details',
            fields: [
                // Contact details are relaxed (not required) for under-16 visitors;
                // guardian details below carry the contact burden in that case.
                {
                    id: 'email',
                    type: 'email',
                    label: 'Email',
                    required: true,
                    visibleWhen: { field: 'isUnder16', op: 'notEquals', value: 'Yes' },
                },
                {
                    id: 'email',
                    type: 'email',
                    label: 'Email',
                    visibleWhen: { field: 'isUnder16', op: 'equals', value: 'Yes' },
                },
                {
                    id: 'phone',
                    type: 'tel',
                    label: 'Phone',
                    required: true,
                    visibleWhen: { field: 'isUnder16', op: 'notEquals', value: 'Yes' },
                },
                {
                    id: 'phone',
                    type: 'tel',
                    label: 'Phone',
                    visibleWhen: { field: 'isUnder16', op: 'equals', value: 'Yes' },
                },
                { id: 'address', type: 'text', label: 'Address' },
                { id: 'city', type: 'text', label: 'City' },
                { id: 'postalCode', type: 'text', label: 'Postal code' },
            ],
        },
        {
            kind: 'section',
            id: 'guardian',
            title: 'Parent / guardian',
            description: 'Required for visitors under 16.',
            // Shown when the visitor self-reports under 16, OR when their date of
            // birth implies they are under 16.
            visibleWhen: {
                op: 'or',
                conditions: [
                    { field: 'isUnder16', op: 'equals', value: 'Yes' },
                    { field: 'dateOfBirth', op: 'ageUnder', value: 16 },
                ],
            },
            fields: [
                // Reuses the member emergency-contact shape (name/phone/relationship).
                { id: 'guardianName', type: 'text', label: 'Guardian name', required: true },
                { id: 'guardianPhone', type: 'tel', label: 'Guardian phone', required: true },
                {
                    id: 'guardianRelationship',
                    type: 'text',
                    label: 'Relationship to you',
                    placeholder: 'e.g. Mother, Father, Carer',
                },
            ],
        },
        {
            kind: 'section',
            id: 'children-with-you',
            title: 'Did you come with children?',
            fields: [
                {
                    id: 'broughtChildren',
                    type: 'checkbox',
                    label: 'I came with one or more children',
                },
            ],
        },
        {
            kind: 'repeatable',
            id: 'children',
            label: 'Children with you',
            itemLabel: 'Child',
            min: 0,
            max: 12,
            visibleWhen: { field: 'broughtChildren', op: 'isTruthy' },
            fields: [
                { id: 'firstName', type: 'text', label: 'First name', required: true },
                { id: 'lastName', type: 'text', label: 'Last name', required: true },
                { id: 'dateOfBirth', type: 'date', label: 'Date of birth' },
                {
                    id: 'gender',
                    type: 'radio',
                    label: 'Gender',
                    options: [
                        { value: 'Male', label: 'Male' },
                        { value: 'Female', label: 'Female' },
                    ],
                },
            ],
        },
        {
            kind: 'section',
            id: 'getting-involved',
            title: 'Getting involved',
            fields: [
                {
                    id: 'interest',
                    type: 'select',
                    label: 'What are you interested in?',
                    helpText: 'Tell us where you would like to plug in.',
                    options: [
                        { value: 'fellowship', label: 'Joining a fellowship' },
                        { value: 'department', label: 'Serving in a department' },
                        { value: 'new_believers', label: 'New Believers programme' },
                        { value: 'just_visiting', label: 'Just visiting for now' },
                    ],
                },
                {
                    id: 'howDidYouHear',
                    type: 'text',
                    label: 'How did you hear about us?',
                    placeholder: 'e.g. A friend, social media, walked past',
                },
                {
                    id: 'invitedBy',
                    type: 'text',
                    label: 'Who invited you?',
                    placeholder: 'Name of the person who invited you',
                },
            ],
        },
    ],
};
/** Registry of declarative form definitions, keyed by `FormType`. */
export const FORM_DEFINITIONS = {
    first_time_visitor: FIRST_TIME_VISITOR_FORM,
};
//# sourceMappingURL=form-engine.js.map