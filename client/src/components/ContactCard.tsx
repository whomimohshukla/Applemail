import type { Contact } from '../lib/contacts-api';

interface ContactCardProps {
  contact: Contact;
  onSelect?: (contact: Contact) => void;
  selected?: boolean;
}

export default function ContactCard({ contact, onSelect, selected }: ContactCardProps) {
  return (
    <div
      className={`rounded-xl border p-4 transition duration-300 ${
        selected ? 'border-neutral-800 bg-neutral-50' : 'border-neutral-200 bg-white hover:border-neutral-300 hover:shadow-md'
      }`}
      onClick={() => onSelect?.(contact)}
    >
      <div className="flex items-start justify-between">
        <div className="flex-1">
          <div className="flex items-center gap-2">
            <h3 className="font-semibold text-neutral-900">{contact.fullName}</h3>
            {contact.emailVerified && (
              <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                Verified
              </span>
            )}
          </div>

          {contact.position && (
            <p className="text-sm text-neutral-600 mt-1">{contact.position}</p>
          )}

          <div className="mt-2 space-y-1">
            <p className="text-sm text-neutral-700">
              <span className="font-medium">Email:</span> {contact.email || 'Not found yet'}
            </p>

            {contact.phoneNumber && (
              <p className="text-sm text-neutral-700">
                <span className="font-medium">Phone:</span> {contact.phoneNumber}
              </p>
            )}

            {contact.linkedinUrl && (
              <a
                href={contact.linkedinUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-sm text-neutral-700 underline decoration-neutral-300 underline-offset-4 transition hover:text-neutral-900 hover:decoration-neutral-600"
                onClick={(e) => e.stopPropagation()}
              >
                LinkedIn Profile →
              </a>
            )}
          </div>
        </div>

        <div className="text-right">
          <div className={`text-sm font-semibold ${
            contact.confidence >= 80 ? 'text-neutral-900' : contact.confidence >= 60 ? 'text-neutral-700' : 'text-neutral-500'
          }`}>
            {contact.confidence}% confidence
          </div>
          {contact.companyLead && (
            <p className="text-xs text-neutral-500 mt-1">
              {contact.companyLead.name}
            </p>
          )}
        </div>
      </div>

      {selected && (
        <div className="mt-3 pt-3 border-t border-neutral-200">
          <p className="text-xs text-neutral-700">✓ Selected for campaign</p>
        </div>
      )}
    </div>
  );
}
