"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.csvRow = exports.SEARCH_PREFIX_MAX = void 0;
exports.normalizeEmail = normalizeEmail;
exports.normalizePhone = normalizePhone;
exports.normalizeText = normalizeText;
exports.searchPrefixes = searchPrefixes;
exports.normalizeCompany = normalizeCompany;
exports.csvCell = csvCell;
/** Exact-match key for an email: trimmed and lower-cased. No provider-specific rewriting. */
function normalizeEmail(value) {
    const email = (value ?? '').trim().toLowerCase();
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}
/**
 * E.164-style match key. A bare 10-digit number (or one with a leading trunk 0)
 * gets the workspace's default country code.
 */
function normalizePhone(value, defaultCountryCode = '+91') {
    const raw = (value ?? '').trim();
    if (!raw || /[a-z]/i.test(raw))
        return null;
    let digits = raw.replace(/\D/g, '');
    const international = raw.startsWith('+') || digits.startsWith('00');
    if (digits.startsWith('00'))
        digits = digits.slice(2);
    if (!international) {
        if (digits.length === 11 && digits.startsWith('0'))
            digits = digits.slice(1);
        if (digits.length === 10)
            digits = defaultCountryCode.replace(/\D/g, '') + digits;
    }
    return digits.length >= 8 && digits.length <= 15 ? `+${digits}` : null;
}
function normalizeText(value) {
    return (value ?? '')
        .normalize('NFKD')
        .replace(/[̀-ͯ]/g, '')
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim();
}
exports.SEARCH_PREFIX_MAX = 40;
/** Every prefix of the full contact name and full company name (core search semantics). */
function searchPrefixes(...values) {
    const out = new Set();
    for (const value of values) {
        const text = normalizeText(value);
        for (let i = 1; i <= Math.min(text.length, exports.SEARCH_PREFIX_MAX); i++)
            out.add(text.slice(0, i).trimEnd());
    }
    return [...out].filter(Boolean);
}
const COMPANY_SUFFIX = /\b(private|pvt|limited|ltd|llp|llc|inc|incorporated|corp|corporation|company|co|gmbh|plc)\b/g;
function normalizeCompany(value) {
    return normalizeText(value).replace(/[^a-z0-9 ]/g, ' ').replace(COMPANY_SUFFIX, ' ').replace(/\s+/g, ' ').trim();
}
/** Prevents spreadsheet formula injection while keeping phone numbers intact. */
function csvCell(value) {
    let text = value === null || value === undefined ? '' : String(value);
    const looksNumeric = /^[+-]?[\d\s().-]*$/.test(text);
    if (!looksNumeric && /^[=+\-@\t\r]/.test(text))
        text = `'${text}`;
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}
const csvRow = (cells) => cells.map(csvCell).join(',');
exports.csvRow = csvRow;
//# sourceMappingURL=normalize.js.map