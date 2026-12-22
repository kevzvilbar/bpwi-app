export type EscalationContact = { id: string; full_name: string | null; job_title: string | null; phone_number: string | null };

/**
 * Department heads and managers who are not on the shift roster but must be reachable.
 * Always shown (they are not filtered by the search box or the standby toggle).
 */
export default function EscalationContacts({ contacts }: { contacts: EscalationContact[] }) {
  if (contacts.length === 0) return null;
  return (
    <section className="card x-2d67e0" aria-label="Management escalation contacts">
      <div className="x-fc25ff">
        <strong className="u-font-size-14px">Management escalation</strong>
        <span className="x-c87c7a">Not on the shift roster · reachable any time</span>
      </div>
      <div className="x-e959b3">
        {contacts.map((c) => (
          <div
            key={c.id}
            className="x-403679"
          >
            <div>
              <div className="u-39a008d">{c.full_name || 'Unnamed'}</div>
              <div className="x-c87c7a">{c.job_title || 'Department Head'}</div>
            </div>
            {c.phone_number ? (
              <div className="x-301a5d">
                <a
                  href={`tel:${c.phone_number}`}
                  className="btn btn-primary x-67595e"
                >
                  Call {c.phone_number}
                </a>
                <a href={`sms:${c.phone_number}`} className="btn u-e074833">
                  SMS
                </a>
              </div>
            ) : (
              <div className="u-567f4b5">No phone number on file.</div>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
