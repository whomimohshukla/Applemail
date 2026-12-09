import { useEffect, useState } from "react";
import { SiteHeader } from "../components/SiteHeader.js";
import { Glyph } from "../components/Glyph.js";
import { ArrowUpRight, Check, Fingerprint, FlaskConical, KeyRound, Mail, Trash2, UserRound } from "lucide-react";
import { GmailConnectButton } from "../components/GmailConnectButton.js";
import { ContactOutLab } from "../components/ContactOutLab.js";
import { getEmailAccount, getApiKey, getGmailAuthUrl, disconnectEmail, setApiKey } from "../lib/integrations-api.js";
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
  onDelete,
  navigate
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
  navigate: (path: string) => void;
}) {
  const [gmailConnected, setGmailConnected] = useState(false);
  const [gmailEmail, setGmailEmail] = useState("");
  const [loadingGmail, setLoadingGmail] = useState(true);
  const [gmailNotice, setGmailNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  const [contactOutKey, setContactOutKey] = useState("");
  const [savingContactOut, setSavingContactOut] = useState(false);
  const [contactOutMessage, setContactOutMessage] = useState("");
  const [contactOutTone, setContactOutTone] = useState<"success" | "warning" | "error">("success");

  useEffect(() => {
    loadIntegrations();
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const success = params.get("success");
    const err = params.get("error");
    if (success === "gmail_connected") {
      setGmailNotice({ tone: "success", text: "Gmail connected. You can now send outreach from your own account." });
    } else if (err) {
      const messages: Record<string, string> = {
        gmail_auth_failed: "Google sign-in was cancelled or failed. Try connecting again.",
        invalid_code: "Google did not return an authorization code. Try connecting again.",
        session_expired: "Your connection session expired. Start the Gmail connection again.",
        gmail_state_mismatch: "The Gmail connection request expired. Start the connection again.",
        gmail_connection_failed: "We could not finish connecting Gmail. Check the server log and try again."
      };
      setGmailNotice({
        tone: "error",
        text: messages[err] ?? "Gmail could not be connected. Please try again."
      });
    }
    if (success || err) {
      window.history.replaceState({}, "", "/settings");
    }
  }, []);

  useEffect(() => {
    const hash = window.location.hash;
    if (!hash.startsWith("#settings-")) return;
    const timer = window.setTimeout(() => {
      document.querySelector(hash)?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 80);
    return () => window.clearTimeout(timer);
  }, []);

  async function loadIntegrations() {
    try {
      const [emailResult, apiKeyResult] = await Promise.all([
        getEmailAccount(),
        getApiKey()
      ]);

      setGmailConnected(emailResult.connected);
      setGmailEmail(emailResult.account?.email || "");
      setContactOutKey(apiKeyResult.apiKey || "");
    } catch (error) {
      console.error("Failed to load integrations:", error);
    } finally {
      setLoadingGmail(false);
    }
  }

  async function handleReconnectGmail() {
    try {
      setGmailNotice(null);
      const { authUrl } = await getGmailAuthUrl();
      window.location.href = authUrl;
    } catch (error) {
      setGmailNotice({
        tone: "error",
        text: error instanceof Error ? error.message : "Could not start the Gmail connection."
      });
    }
  }

  async function handleDisconnectGmail() {
    if (!confirm("Disconnect Gmail from ApplyEmail?")) return;
    try {
      await disconnectEmail();
      setGmailConnected(false);
      setGmailEmail("");
      setGmailNotice({ tone: "success", text: "Gmail disconnected. You can reconnect at any time." });
    } catch (error) {
      setGmailNotice({
        tone: "error",
        text: error instanceof Error ? error.message : "Could not disconnect Gmail."
      });
    }
  }

  async function handleSaveContactOutKey() {
    if (!contactOutKey.trim()) {
      setContactOutMessage("Please enter an API key");
      return;
    }

    setSavingContactOut(true);
    setContactOutMessage("");

    try {
      const saved = await setApiKey({ apiKey: contactOutKey });
      if (saved.sandbox) {
        setContactOutTone("warning");
        setContactOutMessage(saved.message || "ContactOut reports this is a sandbox/demo key that only returns sample data.");
      } else {
        setContactOutTone("success");
        setContactOutMessage("ContactOut API key saved successfully!");
        setTimeout(() => setContactOutMessage(""), 3000);
      }
    } catch (error: any) {
      setContactOutTone("error");
      setContactOutMessage(error.message || "Failed to save API key");
    } finally {
      setSavingContactOut(false);
    }
  }

  const sections = [
    {
      icon: (
        <Glyph icon={UserRound} size={20} />
      ),
      title: "Personal details",
      description: "Your name is shown across your ApplyEmail workspace.",
      render: (
        <form onSubmit={onSave}>
          <label className="mb-2 block text-xs font-medium text-neutral-600" htmlFor="name">Name</label>
          <input
            id="name"
            value={name}
            onChange={(event) => onNameChange(event.target.value)}
            maxLength={80}
            required
            className="field-input"
          />
          <label className="mb-2 mt-4 block text-xs font-medium text-neutral-600" htmlFor="email">Email</label>
          <input
            id="email"
            value={user.email}
            readOnly
            aria-describedby="email-note"
            className="field-input"
          />
          <p id="email-note" className="mt-2 text-[10px] text-neutral-500">Your sign-in email comes from your identity provider.</p>
          <div className="mt-5 flex justify-end">
            <button
              type="submit"
              className="btn-primary btn-sm"
              disabled={busy || name.trim() === user.name}
            >
              {busy ? "Saving…" : "Save changes"}
            </button>
          </div>
        </form>
      )
    },
    {
      icon: (
        <Glyph icon={Fingerprint} size={20} />
      ),
      title: "Sign-in method",
      description: `Your account is connected with ${user.providers.map(providerName).join(" and ")}.`,
      render: (
        <>
          <div className="flex min-h-11 items-center gap-3 rounded-xl border border-slate-200 bg-[#f8f6f1] px-4 text-sm shadow-sm">
            <span className="grid size-8 place-items-center rounded-full bg-indigo-600 text-white shadow-sm"><Glyph icon={Check} size={15} strokeWidth={2.8} /></span>
            <span className="text-neutral-800">{user.providers.map(providerName).join(" · ")}</span>
            <span className="ml-auto text-[10px] text-neutral-500">Connected</span>
          </div>
          <button
            type="button"
            onClick={onSignOut}
            disabled={busy}
            className="mt-4 inline-flex min-h-10 items-center rounded-xl border border-slate-200 bg-white px-4 text-sm font-medium text-neutral-700 shadow-sm transition hover:bg-neutral-50 disabled:opacity-50"
          >
            Sign out
          </button>
        </>
      )
    },
    {
      icon: (
        <Glyph icon={Mail} size={20} />
      ),
      title: "Gmail integration",
      description: "Connect your Gmail account to send campaign emails.",
      render: (
        <>
          {gmailNotice && (
            <div
              className={`mb-3 rounded-xl border px-4 py-3 text-sm shadow-sm ${
                gmailNotice.tone === "success"
                  ? "border-emerald-100 bg-emerald-50 text-emerald-900"
                  : "border-rose-100 bg-rose-50 text-rose-900"
              }`}
              role="status"
            >
              {gmailNotice.text}
            </div>
          )}

          {loadingGmail ? (
            <div className="flex items-center gap-3 py-3">
              <span className="size-5 animate-spin rounded-full border-2 border-slate-200 border-t-neutral-900" />
              <span className="text-sm text-neutral-600">Loading connection status…</span>
            </div>
          ) : gmailConnected ? (
            <div className="space-y-3">
              <div className="flex min-h-11 items-center gap-3 rounded-xl border border-slate-200 bg-[#f8f6f1] px-4 shadow-sm">
                <span className="grid size-8 place-items-center rounded-full bg-indigo-600 text-white shadow-sm"><Glyph icon={Check} size={15} strokeWidth={2.8} /></span>
                <span className="text-neutral-800">{gmailEmail}</span>
                <span className="ml-auto text-[10px] text-neutral-500">Connected</span>
              </div>
              <p className="text-[10px] text-neutral-500">Your Gmail account is connected and ready to send emails.</p>
              <div className="flex flex-wrap gap-2 mt-3">
                <button
                  type="button"
                  onClick={() => void handleReconnectGmail()}
                  className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-[11px] font-medium text-neutral-700 shadow-sm transition hover:bg-neutral-50 hover:border-slate-300"
                >
                  Reconnect Gmail
                </button>
                <button
                  type="button"
                  onClick={() => void handleDisconnectGmail()}
                  className="rounded-xl border border-rose-200 bg-white px-3.5 py-2 text-[11px] font-medium text-rose-700 shadow-sm transition hover:bg-rose-50 hover:border-rose-300"
                >
                  Disconnect
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-sm text-neutral-600">No Gmail account connected. Connect one to start sending campaigns.</p>
              <GmailConnectButton />
            </div>
          )}
        </>
      )
    },
    {
      icon: (
        <Glyph icon={KeyRound} size={20} />
      ),
      title: "ContactOut API key",
      description: "Add your ContactOut API key to discover contact information from LinkedIn profiles.",
      render: (
        <>
          <div className="space-y-3">
            <div>
              <label className="mb-2 block text-xs font-medium text-neutral-600" htmlFor="contactout-key">API Key</label>
              <input
                id="contactout-key"
                type="password"
                value={contactOutKey}
                onChange={(e) => setContactOutKey(e.target.value)}
                placeholder="Enter your ContactOut API key"
                className="field-input"
              />
            </div>

            <div className="flex flex-wrap items-end justify-between gap-3">
              <a
                href="https://contactout.com/meeting?utm_source=api-access"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-9 items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 text-[11px] font-medium text-neutral-600 shadow-sm transition hover:bg-neutral-50 hover:border-slate-300"
              >
                Get a full-access key <Glyph icon={ArrowUpRight} size={13} />
              </a>
              <button
                type="button"
                onClick={handleSaveContactOutKey}
                disabled={savingContactOut || !contactOutKey.trim()}
                className="btn-primary btn-sm"
              >
                {savingContactOut ? (
                  <span className="size-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
                ) : null}
                {savingContactOut ? "Saving…" : "Save key"}
              </button>
            </div>

            {contactOutMessage && (
              <div
                className={`mt-2 rounded-xl border px-4 py-3 text-sm shadow-sm ${
                  contactOutTone === "success"
                    ? "border-emerald-100 bg-emerald-50 text-emerald-900"
                    : contactOutTone === "warning"
                      ? "border-amber-200 bg-amber-50 text-amber-900"
                      : "border-rose-100 bg-rose-50 text-rose-900"
                }`}
                role={contactOutTone === "error" ? "alert" : "status"}
              >
                {contactOutMessage}
              </div>
            )}

            <div className="mt-3 rounded-xl border border-slate-200 bg-[#f8f6f1] p-3 shadow-sm">
              <p className="text-[10px] text-neutral-600 leading-5">
                <strong>Note:</strong> ContactOut charges per API request. Each contact lookup uses credits from your ContactOut account.
                Sandbox/demo keys only return sample data — use a full-access API key for real emails.
                Check your usage at{" "}
                <a href="https://contactout.com" target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-neutral-900">contactout.com</a>
              </p>
            </div>
          </div>
        </>
      )
    },
    {
      icon: (
        <Glyph icon={FlaskConical} size={20} />
      ),
      title: "ContactOut test lab",
      description: "Run each ContactOut endpoint against your saved key and inspect company, profile, people, and email data.",
      render: <ContactOutLab hasSavedKey={Boolean(contactOutKey.trim())} />
    },
    {
      icon: (
        <Glyph icon={Trash2} size={20} />
      ),
      title: "Delete account",
      description: "Permanently remove your account and its connected sign-in records.",
      render: (
        <button
          type="button"
          onClick={onDelete}
          disabled={busy}
          className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-rose-200 bg-white px-4 text-sm font-medium text-rose-700 shadow-sm transition hover:bg-rose-50 hover:border-rose-300 disabled:opacity-50"
        >
          Delete account
        </button>
      )
    }
  ];

  return (
    <main className="workspace-ui app-aurora min-h-screen text-neutral-900">
      <SiteHeader signedIn />

      <section className="mx-auto w-full max-w-6xl px-6 py-10 max-sm:px-4 max-sm:py-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="eyebrow">Account &amp; integrations</p>
            <h1 className="page-title">Settings</h1>
            <p className="page-subtitle">
              Manage your profile, connect Gmail to send outreach, and add your ContactOut key to discover contacts.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => navigate("/workspace")}
              className="btn-ghost btn-sm"
            >
              Workspace
            </button>
          </div>
        </div>

        <div className="mt-6 grid gap-5 sm:grid-cols-[230px_minmax(0,1fr)]">
          <aside className="sticky top-6 hidden sm:block">
            <div className="space-y-2">
              {sections.map((section) => (
                <button
                  key={section.title}
                  type="button"
                  onClick={() => document.getElementById(`settings-${section.title.toLowerCase().replace(/[^a-z]+/g, "-")}`)?.scrollIntoView({ behavior: "smooth", block: "start" })}
                  className="group flex w-full items-center gap-3 rounded-xl border border-transparent px-3 py-2.5 text-left text-sm font-medium transition hover:border-neutral-200 hover:bg-white"
                >
                  <span className="grid size-8 place-items-center rounded-full bg-neutral-100 text-neutral-600 transition group-hover:bg-[#eef1e4] group-hover:text-[#596f43]">{section.icon}</span>
                  <span className="text-neutral-700 transition group-hover:text-neutral-900">{section.title}</span>
                </button>
              ))}
            </div>
          </aside>

          <div className="grid gap-5">
            {sections.map((section) => (
                <section
                  key={section.title}
                  id={`settings-${section.title.toLowerCase().replace(/[^a-z]+/g, "-")}`}
                  className="card-dark border-dark animate-in scroll-mt-24 p-5 sm:p-6"
                >
                <div className="flex items-start gap-3">
                  <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-neutral-100 text-sm font-bold text-neutral-700 shadow-sm">
                    {section.icon}
                  </span>
                  <div className="min-w-0 flex-1">
                    <h2 className="text-base font-semibold tracking-tight text-neutral-900">{section.title}</h2>
                    <p className="mt-0.5 text-sm leading-6 text-neutral-500">{section.description}</p>
                  </div>
                </div>
                <div className="mt-5">{section.render}</div>
              </section>
            ))}

            {message && (
              <div className="alert alert-info" role="status">
                {message}
              </div>
            )}
            {error && (
              <div className="alert alert-error" role="alert">
                {error}
              </div>
            )}
          </div>
        </div>
      </section>
    </main>
  );
}
