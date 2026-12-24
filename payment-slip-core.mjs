export const PAYMENT_SLIP_MODE = 'payment-slip';
export const PAYMENT_SLIP_STATUSES = Object.freeze(['found', 'missing', 'unclear', 'not_slip']);

export function normalizeSlipReference(value) {
    if (typeof value !== 'string') return '';
    const text = value.normalize('NFKC').trim().replace(/[๐-๙]/g, digit => String(digit.charCodeAt(0) - 0x0e50));
    return /^[A-Za-z0-9][A-Za-z0-9 .:_/-]{3,78}[A-Za-z0-9]$/.test(text) ? text : '';
}
