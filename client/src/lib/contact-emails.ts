/** A contact can hold several saved addresses; the primary one is `email`. */
export type EmailCarrier = {
  email?: string | null;
  emails?: string[] | null;
};

/** All saved addresses for a contact, primary first, de-duplicated. */
export function emailsOf(contact: EmailCarrier | null | undefined): string[] {
  if (!contact) return [];
  return [...new Set(
    [contact.email, ...(contact.emails ?? [])]
      .map((value) => value?.trim().toLowerCase())
      .filter((value): value is string => Boolean(value))
  )];
}

/** Addresses other than the one currently receiving email. */
export function otherEmailsOf(contact: EmailCarrier | null | undefined): string[] {
  const primary = contact?.email?.trim().toLowerCase();
  return emailsOf(contact).filter((email) => email !== primary);
}
