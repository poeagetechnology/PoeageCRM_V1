/**
 * The properties a request actually sent. A validated DTO instance carries every
 * declared property, so spreading it would overwrite stored values with undefined.
 * Null and empty values are kept: they are deliberate.
 */
export function provided<T extends object>(value: T | null | undefined): Partial<T> {
  return Object.fromEntries(Object.entries(value ?? {}).filter(([, v]) => v !== undefined)) as Partial<T>
}
