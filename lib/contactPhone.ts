// Inquiry-phone links (Ahmed 2026-12-18: «هاتف الاستعلام: يقدر يفتح
// واتساب بجوار الرقم»). The number itself lives in CMS settings
// (contact_phone) and is never hardcoded; these helpers only derive the
// international form used by tel: and wa.me links from whatever the CMS
// holds, so editing the number in the CMS updates both links.

const ARABIC_INDIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';

/**
 * Normalize an Egyptian mobile number to international digits without
 * '+' (e.g. '01556316528' -> '201556316528'). Accepts local form
 * (01xxxxxxxxx), bare national form (1xxxxxxxxx), and international
 * forms (+20…, 0020…, 20…), with spaces/dashes/parentheses and
 * Arabic-Indic digits. Returns null for empty or non-mobile input so
 * callers fall back to plain text.
 */
export function egyptianMobileInternational(
  raw?: string | null
): string | null {
  if (!raw) return null;
  let value = raw.trim();
  if (!value) return null;
  value = value.replace(/[٠-٩]/g, (digit) =>
    String(ARABIC_INDIC_DIGITS.indexOf(digit))
  );
  const hasPlus = value.startsWith('+');
  const digits = value.replace(/\D/g, '');
  if (!digits) return null;

  let national: string;
  if (hasPlus || digits.startsWith('0020')) {
    const intl = digits.startsWith('0020') ? digits.slice(2) : digits;
    if (!intl.startsWith('20')) return null;
    national = intl.slice(2);
  } else if (digits.startsWith('20') && digits.length === 12) {
    national = digits.slice(2);
  } else if (digits.startsWith('0')) {
    national = digits.slice(1);
  } else {
    national = digits;
  }

  // Egyptian mobiles: 10 national digits, 1[0125]xxxxxxxx.
  if (!/^1[0125]\d{8}$/.test(national)) return null;
  return `20${national}`;
}

/** tel: link for the CMS inquiry number, or null when not a mobile. */
export function contactPhoneTelLink(raw?: string | null): string | null {
  const intl = egyptianMobileInternational(raw);
  return intl ? `tel:+${intl}` : null;
}

/**
 * schema.org `telephone` value for the CMS inquiry number
 * (e.g. '+201556316528'), or null when the CMS holds no real mobile —
 * structured data must omit the field entirely then, never publish a
 * placeholder. Same placeholder guard the footer applies.
 */
export function contactPhoneStructuredData(
  raw?: string | null
): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.includes('XXXX') || trimmed.includes('3123456')) {
    return null;
  }
  const intl = egyptianMobileInternational(trimmed);
  return intl ? `+${intl}` : null;
}

/** WhatsApp chat link for the CMS inquiry number, or null. */
export function contactPhoneWhatsAppLink(
  raw?: string | null
): string | null {
  const intl = egyptianMobileInternational(raw);
  return intl ? `https://wa.me/${intl}` : null;
}
