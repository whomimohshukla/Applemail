import { useEffect, useState } from "react";
import { Glyph } from "../components/Glyph.js";
import { ConfirmDialog } from "../components/ConfirmDialog.js";
import { ArrowLeft, ArrowUpRight, Check, Fingerprint, FlaskConical, KeyRound, Mail, Trash2, UserRound } from "lucide-react";
import { GmailConnectButton } from "../components/GmailConnectButton.js";
import { ContactOutLab } from "../components/ContactOutLab.js";
import { getEmailAccount, getApiKey, getGmailAuthUrl, disconnectEmail, setApiKey } from "../lib/integrations-api.js";
import { GoogleIcon, LinkedInIcon } from "../components/Icons.js";
import { linkAuthUrl, request } from "../lib/api.js";
import { toast } from "../lib/feedback.js";
import type { User } from "../types/user.js";

function providerName(provider: string) {
  if (provider === "google") return "Google";
  if (provider === "linkedin") return "LinkedIn";
  return "Email";
}

function ProviderIcon({ provider }: { provider: string }) {
  if (provider === "google") return <GoogleIcon />;
  if (provider === "linkedin") return <LinkedInIcon />;
  return <Glyph icon={Mail} size={16} />;
}

function initialsOf(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "A";
}

const accountErrorMessages: Record<string, string> = {
  linkedin_already_linked: "That LinkedIn account is already connected to a different ApplyEmail account.",
  google_already_linked: "That Google account is already connected to a different ApplyEmail account.",
  linkedin_signin_failed: "LinkedIn rejected the app credentials. Update LINKEDIN_CLIENT_SECRET in server/.env with the secret from your LinkedIn developer app, then try again.",
  google_signin_failed: "Google could not be connected. Please try again.",
  linkedin_not_configured: "LinkedIn is not configured on this server yet.",
  google_not_configured: "Google is not configured on this server yet.",
  signin_expired: "That connection attempt expired. Please start again."
};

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
  navigate,
  isAdmin = false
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
  isAdmin?: boolean;
}) {
  const [gmailConnected, setGmailConnected] = useState(false);
  const [gmailEmail, setGmailEmail] = useState("");
  const [loadingGmail, setLoadingGmail] = useState(true);
  const [gmailNotice, setGmailNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [gmailOauth, setGmailOauth] = useState<{ clientId: string | null; redirectUri: string } | null>(null);

  const [contactOutKey, setContactOutKey] = useState("");
  const [savingContactOut, setSavingContactOut] = useState(false);
  const [contactOutMessage, setContactOutMessage] = useState("");
  const [contactOutTone, setContactOutTone] = useState<"success" | "warning" | "error">("success");

  const [providersAvailable, setProvidersAvailable] = useState<{ google: boolean; linkedin: boolean } | null>(null);
  const [accountNotice, setAccountNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState("");
  const [disconnectOpen, setDisconnectOpen] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);

  useEffect(() => {
    loadIntegrations();
    void request<{ providers: { google: boolean; linkedin: boolean } }>("/auth/providers")
      .then((result) => setProvidersAvailable(result.providers))
      .catch(() => setProvidersAvailable(null));
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const linked = params.get("linked");
    const err = params.get("error");
    if (linked) {
      setAccountNotice({ tone: "success", text: `${providerName(linked)} is now connected to your account.` });
    } else if (err) {
      setAccountNotice({ tone: "error", text: accountErrorMessages[err] ?? "That sign-in method could not be connected. Please try again." });
    }
    if (linked || err) {
      window.history.replaceState({}, "", "/settings");
    }
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const success = params.get("success");
    const err = params.get("error");
    const reason = params.get("reason");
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
      let text = messages[err] ?? "Gmail could not be connected. Please try again.";
      if (err === "gmail_auth_failed" && reason === "access_denied") {
        text = "Google blocked the sign-in (access_denied). The Google account you chose is not an approved test user for this OAuth client. Add it in Google Cloud → Google Auth Platform → Audience → Test users, in the same project as the client below, or choose an account that is already a tester.";
      }
      setGmailNotice({ tone: "error", text });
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
      setGmailOauth(emailResult.oauth ?? null);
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
    setDisconnectOpen(false);
    setDisconnecting(true);
    try {
      await disconnectEmail();
      setGmailConnected(false);
      setGmailEmail("");
      setGmailNotice({ tone: "success", text: "Gmail disconnected. You can reconnect at any time." });
      toast.success("Gmail disconnected.");
    } catch (error) {
      setGmailNotice({
        tone: "error",
        text: error instanceof Error ? error.message : "Could not disconnect Gmail."
      });
    } finally {
      setDisconnecting(false);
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
        toast.success("ContactOut API key saved.");
        setTimeout(() => setContactOutMessage(""), 3000);
      }
    } catch (error: any) {
      setContactOutTone("error");
      setContactOutMessage(error.message || "Failed to save API key");
      toast.error(error.message || "Failed to save API key");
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
          <div className="mb-5 flex items-center gap-3 rounded-xl border border-neutral-200 bg-[#fbfaf6] px-4 py-3">
            <span className="grid size-12 shrink-0 place-items-center rounded-full bg-neutral-900 text-sm font-semibold text-white ring-2 ring-[#a4b885]/45">
              {initialsOf(user.name)}
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-neutral-900">{user.name}</p>
              <p className="truncate text-xs text-neutral-500">{user.email}</p>
            </div>
          </div>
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
              className="btn-primary btn-sm max-sm:w-full max-sm:justify-center"
              disabled={busy || name.trim() === user.name}
            >
              <Glyph icon={Check} size={14} strokeWidth={2.5} /> Save changes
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
      description: "These providers can sign you into this account.",
      render: (
        <>
          {accountNotice && (
            <div
              className={`alert mb-3 ${accountNotice.tone === "success" ? "alert-success" : "alert-error"}`}
              role={accountNotice.tone === "error" ? "alert" : "status"}
            >
              <p>{accountNotice.text}</p>
              <button type="button" onClick={() => setAccountNotice(null)} className="alert-dismiss">
                Dismiss
              </button>
            </div>
          )}
          <ul className="grid gap-2">
            {user.providers.map((provider) => (
              <li key={provider} className="flex min-h-11 items-center gap-3 rounded-xl border border-neutral-200 bg-[#f8f6f1] px-4 text-sm shadow-sm">
                <span className="grid size-8 place-items-center rounded-full bg-white ring-1 ring-neutral-200"><ProviderIcon provider={provider} /></span>
                <span className="font-medium text-neutral-800">{providerName(provider)}</span>
                <span className="ml-auto inline-flex items-center gap-1 text-[10px] font-semibold text-[#4f5f3c]"><Glyph icon={Check} size={12} strokeWidth={2.8} /> Connected</span>
              </li>
            ))}
          </ul>
          {(["google", "linkedin"] as const).filter((provider) => !user.providers.includes(provider)).map((provider) => (
            providersAvailable?.[provider] === false ? (
              <p key={provider} className="mt-3 rounded-xl border border-dashed border-neutral-300 bg-[#fffdf9] px-4 py-3 text-xs leading-5 text-neutral-500">
                {providerName(provider)} sign-in is not configured on this server yet.
              </p>
            ) : (
              <a
                key={provider}
                href={linkAuthUrl(provider)}
                className="mt-3 flex min-h-11 w-full items-center gap-3 rounded-xl border border-neutral-200 bg-white px-4 text-sm font-medium text-neutral-700 shadow-sm transition hover:border-[#b9c9a1] hover:bg-[#f4f6ee]"
              >
                <span className="grid size-8 place-items-center rounded-full bg-white ring-1 ring-neutral-200"><ProviderIcon provider={provider} /></span>
                Connect {providerName(provider)}
                <ArrowUpRight className="ml-auto size-3.5 text-neutral-400" />
              </a>
            )
          ))}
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
              className={`alert mb-3 ${gmailNotice.tone === "success" ? "alert-success" : "alert-error"}`}
              role={gmailNotice.tone === "error" ? "alert" : "status"}
            >
              <p>{gmailNotice.text}</p>
              <button type="button" onClick={() => setGmailNotice(null)} className="alert-dismiss">
                Dismiss
              </button>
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
                <span className="grid size-8 place-items-center rounded-full bg-[#5f7247] text-white shadow-sm"><Glyph icon={Check} size={15} strokeWidth={2.8} /></span>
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
                  onClick={() => setDisconnectOpen(true)}
                  disabled={disconnecting}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-white px-3.5 py-2 text-[12px] font-medium text-rose-700 shadow-sm transition hover:bg-rose-50 hover:border-rose-300 disabled:opacity-50"
                >
                  {disconnecting ? "Disconnecting…" : "Disconnect"}
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-sm text-neutral-600">No Gmail account connected. Connect one to start sending campaigns.</p>
              <GmailConnectButton />
            </div>
          )}

          {isAdmin && gmailOauth && (
            <div className="mt-4 rounded-xl border border-neutral-200 bg-[#fbfaf6] p-3 text-[10px] leading-5 text-neutral-500">
              <p className="font-semibold uppercase tracking-wide text-neutral-500">OAuth diagnostic</p>
              <p className="mt-1 break-all">Client: <span className="font-mono text-neutral-700">{gmailOauth.clientId ?? "not configured"}</span></p>
              <p className="break-all">Redirect: <span className="font-mono text-neutral-700">{gmailOauth.redirectUri}</span></p>
              {window.location.hostname === "127.0.0.1" && (
                <p className="mt-1 font-medium text-amber-800">
                  You are on 127.0.0.1. Open http://localhost:5173 while connecting Gmail so the OAuth session cookie is preserved.
                </p>
              )}
              <div className="mt-1.5 flex flex-wrap gap-3">
                <a href="https://console.cloud.google.com/auth/audience" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-[#4f5f3c] underline underline-offset-2">
                  Audience / test users <Glyph icon={ArrowUpRight} size={10} />
                </a>
                <a href="https://console.cloud.google.com/auth/clients" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-[#4f5f3c] underline underline-offset-2">
                  OAuth clients <Glyph icon={ArrowUpRight} size={10} />
                </a>
              </div>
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
                Save key
              </button>
            </div>

            {contactOutMessage && (
              <div
                className={`alert mt-2 ${
                  contactOutTone === "success"
                    ? "alert-success"
                    : contactOutTone === "warning"
                      ? "alert-warning"
                      : "alert-error"
                }`}
                role={contactOutTone === "error" ? "alert" : "status"}
              >
                <p>{contactOutMessage}</p>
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
    ...(isAdmin
      ? [{
          icon: (
            <Glyph icon={FlaskConical} size={20} />
          ),
          title: "ContactOut test lab",
          description: "Run each ContactOut endpoint against your saved key and inspect company, profile, people, and email data.",
          render: <ContactOutLab hasSavedKey={Boolean(contactOutKey.trim())} />
        }]
      : []),
    {
      icon: (
        <Glyph icon={Trash2} size={20} />
      ),
      title: "Delete account",
      description: "Permanently remove your account, resume, contacts, campaigns, and connected sign-in records.",
      render: deleteOpen ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50/60 p-4">
          <p className="text-sm font-semibold text-rose-900">This cannot be undone.</p>
          <p className="mt-1 text-xs leading-5 text-rose-900/80">
            Type <span className="font-mono font-semibold">DELETE</span> to permanently remove {user.email} and all of its workspace data.
          </p>
          <label className="mt-3 grid gap-1.5 text-xs font-medium text-rose-900" htmlFor="delete-confirm">
            Confirm deletion
            <input
              id="delete-confirm"
              value={deleteConfirmText}
              onChange={(event) => setDeleteConfirmText(event.target.value)}
              autoComplete="off"
              placeholder="DELETE"
              className="field-input !border-rose-200 focus:!border-rose-400 focus:!ring-rose-200/40"
            />
          </label>
          <div className="mt-4 flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={() => { setDeleteOpen(false); setDeleteConfirmText(""); }}
              disabled={busy}
              className="inline-flex min-h-10 items-center rounded-xl border border-neutral-200 bg-white px-4 text-sm font-medium text-neutral-700 shadow-sm transition hover:bg-neutral-50 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={onDelete}
              disabled={busy || deleteConfirmText !== "DELETE"}
              className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-rose-700 px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-rose-800 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {busy ? "Deleting…" : "Delete account forever"}
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setDeleteOpen(true)}
          disabled={busy}
          className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-rose-200 bg-white px-4 text-sm font-medium text-rose-700 shadow-sm transition hover:bg-rose-50 hover:border-rose-300 disabled:opacity-50"
        >
          Delete account
        </button>
      )
    }
  ];

  return (
    <main className="workspace-ui app-aurora min-h-screen pb-24 text-neutral-900 sm:pb-0">

      <section className="mx-auto w-full max-w-6xl px-6 py-10 max-sm:px-4 max-sm:py-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="eyebrow">Account &amp; integrations</p>
            <h1 className="page-title">Settings</h1>
            <p className="page-subtitle">
              Manage your profile, connect Gmail to send outreach, and add your ContactOut key to discover contacts.
            </p>
          </div>
          <div className="flex w-full items-center gap-2 sm:w-auto">
            <button
              type="button"
              onClick={() => navigate("/workspace")}
              className="btn-ghost btn-sm max-sm:w-full max-sm:justify-center"
            >
              <Glyph icon={ArrowLeft} size={14} /> Workspace
            </button>
          </div>
        </div>

        <nav className="mt-6 flex gap-2 overflow-x-auto pb-1 sm:hidden" aria-label="Settings sections">
          {sections.map((section) => (
            <button
              key={section.title}
              type="button"
              onClick={() => document.getElementById(`settings-${section.title.toLowerCase().replace(/[^a-z]+/g, "-")}`)?.scrollIntoView({ behavior: "smooth", block: "start" })}
              className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-full border border-neutral-200 bg-white px-3.5 text-[13px] font-medium text-neutral-700 shadow-sm transition hover:border-[#a4b885] hover:text-[#4f5f3c]"
            >
              <span className="text-neutral-400">{section.icon}</span>
              {section.title}
            </button>
          ))}
        </nav>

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
                  className="card-dark border-dark animate-in scroll-mt-20 md:scroll-mt-6 p-5 sm:p-6"
                >
                <div className="flex items-start gap-3">
                  <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-neutral-100 text-sm font-bold text-neutral-700 shadow-sm">
                    {section.icon}
                  </span>
                  <div className="min-w-0 flex-1">
                    <h2 className="text-xl font-semibold tracking-[-0.02em] text-neutral-900">{section.title}</h2>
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

      <ConfirmDialog
        open={disconnectOpen}
        tone="danger"
        title="Disconnect Gmail?"
        description="Campaigns and direct sends will stop until you connect a Gmail account again. Emails already sent stay in your Sent history."
        confirmLabel="Disconnect Gmail"
        busy={disconnecting}
        onConfirm={() => void handleDisconnectGmail()}
        onCancel={() => setDisconnectOpen(false)}
      />
    </main>
  );
}
