import { SiteHeader } from "../components/SiteHeader.js";
import type { User } from "../types/user.js";

function providerName(provider: string) {
  if (provider === "google") return "Google";
  if (provider === "linkedin") return "LinkedIn";
  return "Email";
}

export function SettingsPage({
  user,
  name,
  busy,
  message,
  error,
  onNameChange,
  onSave,
  onSignOut,
  onDelete
}: {
  user: User;
  name: string;
  busy: boolean;
  message: string;
  error: string;
  onNameChange: (name: string) => void;
  onSave: (event: React.FormEvent<HTMLFormElement>) => void;
  onSignOut: () => void;
  onDelete: () => void;
}) {
  return (
    <main className="min-h-screen bg-[#faf9f7] text-neutral-800">
      <SiteHeader signedIn />
      <section className="mx-auto grid w-full max-w-6xl flex-1 grid-cols-[220px_minmax(0,650px)] justify-center gap-16 px-6 py-16 max-md:grid-cols-1 max-md:gap-8 max-md:py-10">
        <aside className="max-md:rounded-xl max-md:border max-md:border-neutral-200 max-md:bg-white max-md:p-5">
          <p className="mb-3 font-mono text-[10px] font-medium tracking-[.16em] text-neutral-500">WORKSPACE / ACCOUNT</p>
          <h1 className="mb-2 font-display text-4xl font-semibold tracking-[-.06em]">Settings</h1>
          <p className="mb-8 text-sm leading-6 text-neutral-500 max-md:mb-0">Manage your profile and account access.</p>
        </aside>
        <div className="grid content-start gap-4">
          <section className="rounded-xl border border-neutral-200 bg-white p-7 shadow-[0_2px_8px_-6px_rgba(0,0,0,.12)] max-sm:p-5">
            <div className="mb-6 flex items-start justify-between">
              <div>
                <h2 className="font-display text-lg font-semibold tracking-tight">Personal details</h2>
                <p className="mt-1 text-sm leading-6 text-neutral-500">Your name is shown across your AppleMail workspace.</p>
              </div>
              <div className="grid size-10 place-items-center rounded-xl border border-neutral-200 bg-[#f5f4f1] font-display text-sm font-semibold text-neutral-600">
                {(user.name[0] ?? "A").toUpperCase()}
              </div>
            </div>
            <form onSubmit={onSave}>
              <label className="mb-2 mt-4 block text-xs font-medium" htmlFor="name">Name</label>
              <input className="h-11 w-full rounded-lg border border-neutral-200 px-3 text-sm outline-none transition focus:border-neutral-500 focus:ring-4 focus:ring-neutral-500/10" id="name" value={name} onChange={(event) => onNameChange(event.target.value)} maxLength={80} required />
              <label className="mb-2 mt-5 block text-xs font-medium" htmlFor="email">Email</label>
              <input className="h-11 w-full rounded-lg border border-neutral-200 bg-neutral-50 px-3 text-sm text-neutral-500 outline-none" id="email" value={user.email} readOnly aria-describedby="email-note" />
              <p id="email-note" className="mt-2 text-xs text-neutral-500">Your sign-in email comes from your identity provider.</p>
              <div className="mt-6 flex justify-end">
                <button className="rounded-lg bg-neutral-700 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-neutral-800 disabled:cursor-not-allowed disabled:opacity-40" disabled={busy || name.trim() === user.name}>
                  {busy ? "Saving..." : "Save changes"}
                </button>
              </div>
            </form>
          </section>

          <section className="rounded-xl border border-neutral-200 bg-white p-7 shadow-[0_2px_8px_-6px_rgba(0,0,0,.12)] max-sm:p-5">
            <h2 className="font-display text-lg font-semibold tracking-tight">Sign-in method</h2>
            <p className="mb-5 mt-1 text-sm leading-6 text-neutral-500">Your account is connected with {user.providers.map(providerName).join(" and ")}.</p>
            <div className="flex min-h-11 items-center gap-3 rounded-lg border border-neutral-200 bg-[#faf9f7] px-3 text-sm">
              <span className="grid size-6 place-items-center rounded-full bg-white text-xs text-neutral-700 shadow-sm">✓</span>
              <span>{user.providers.map(providerName).join(" · ")}</span>
              <span className="ml-auto text-xs text-neutral-500">Connected</span>
            </div>
            <button className="mt-5 rounded-lg border border-neutral-200 px-4 py-2.5 text-sm font-medium transition hover:bg-neutral-50 disabled:opacity-40" onClick={onSignOut} disabled={busy}>Sign out</button>
          </section>

          <section className="rounded-xl border border-neutral-200 bg-white p-7 shadow-[0_2px_8px_-6px_rgba(0,0,0,.12)] max-sm:p-5">
            <h2 className="font-display text-lg font-semibold tracking-tight">Delete account</h2>
            <p className="mb-5 mt-1 text-sm leading-6 text-neutral-500">Permanently remove your account and its connected sign-in records.</p>
            <button className="rounded-lg border border-neutral-300 px-4 py-2.5 text-sm font-medium transition hover:bg-neutral-100 disabled:opacity-40" onClick={onDelete} disabled={busy}>Delete account</button>
          </section>
          {message && <p className="rounded-lg bg-neutral-100 px-4 py-3 text-sm" role="status">{message}</p>}
          {error && <p className="rounded-lg border border-neutral-200 px-4 py-3 text-sm" role="alert">{error}</p>}
        </div>
      </section>
    </main>
  );
}
