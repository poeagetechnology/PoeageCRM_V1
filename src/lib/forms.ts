/** For number inputs: an empty box saves as 0, never NaN. */
export const numberField = { setValueAs: (value: unknown) => (value === '' || value == null ? 0 : Number(value) || 0) }
