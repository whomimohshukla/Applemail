/**
 * WhatsApp deep links from a phone number taken from a pasted post.
 *
 * `wa.me` needs the full international number (country code, digits only).
 * Opening that https link with Linking surfaces the WhatsApp app on a phone
 * when it is installed (universal link / app link) and falls back to the
 * browser — WhatsApp Web — when it is not, so no platform branching is needed.
 */
export function whatsappDigits(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const trimmed = phone.trim();
  if (!trimmed) return null;

  let digits = trimmed.replace(/\D/g, "");
  if (!digits) return null;

  const explicitInternational =
    trimmed.startsWith("+") || trimmed.startsWith("(+") || digits.startsWith("00");
  if (digits.startsWith("00")) digits = digits.slice(2);

  // +91 with a trunk zero pasted in ("+91 09876543210") is 13 digits; drop the 0.
  if (digits.startsWith("91") && digits.length === 13 && digits[2] === "0") {
    digits = `91${digits.slice(3)}`;
  }

  if (explicitInternational) {
    return digits.length >= 10 && digits.length <= 15 ? digits : null;
  }

  // Indian numbers are often pasted with a trunk 0 and no country code.
  if (digits.length === 11 && digits.startsWith("0")) {
    const national = digits.slice(1);
    return /^[6-9]\d{9}$/.test(national) ? `91${national}` : null;
  }

  if (digits.length === 10) {
    // A bare 10-digit number has no country code. Indian mobiles start 6-9,
    // so only those are safe to route as +91; anything else is left for the
    // user to complete so we never message the wrong country's number.
    return /^[6-9]\d{9}$/.test(digits) ? `91${digits}` : null;
  }

  // 11+ digits with no explicit marker already carries a country code.
  if (digits.length >= 11 && digits.length <= 15) return digits;

  return null;
}

export function whatsappUrl(phone: string | null | undefined): string | null {
  const digits = whatsappDigits(phone);
  return digits ? `https://wa.me/${digits}` : null;
}
