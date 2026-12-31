import { z } from 'zod';

/**
 * The one way an email address enters this system.
 *
 * Email addresses are case-insensitive in practice, and half this codebase
 * already assumed so while the other half did not. `members.email` is a plain
 * `varchar` compared with `=`, so a member stored as `Daniel@kharis.org` could
 * not sign in as `daniel@kharis.org`, could not reset their password (the
 * endpoint returns success either way, to stop email enumeration, so they got
 * silence), and signed in with Microsoft as a SECOND member, because the OAuth
 * path lowercases before it looks anyone up. Signup's duplicate check was
 * case-sensitive too, so both rows were allowed to exist.
 *
 * Normalising at the schema boundary means the service layer can treat a
 * stored address as already lowercase, which is what the Gift Aid and OAuth
 * lookups were doing on faith. Migration 0079 lowercases the existing rows and
 * adds a unique index on `lower(email)` so a case-duplicate cannot be created
 * again even by a path that forgets this helper.
 *
 * Trim and lowercase run BEFORE validation, so " Daniel@Kharis.org " is a
 * valid address rather than a rejected one.
 */
export function emailField(message = 'Invalid email address', max = 100) {
  return z
    .string({ required_error: message, invalid_type_error: message })
    .transform((v) => v.trim().toLowerCase())
    .pipe(z.string().email(message).max(max));
}

/**
 * Same normalisation for the places that take an address outside a Zod schema
 * (a CSV import row, a query string already parsed). Prefer `emailField`.
 */
export function normaliseEmail(value: string): string {
  return value.trim().toLowerCase();
}
