import { useCallback, useEffect, useState } from "react";

type User = {
  id: string;
  email: string;
  name: string;
  providers: string[];
};

const api = "/api/v1";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${api}${path}`, {
    ...init,
    credentials: "include",
    headers: {
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...init?.headers
    }
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { error?: string } | null;
    throw new Error(body?.error ?? "Something went wrong. Please try again.");
  }
  return response.status === 204 ? undefined as T : response.json() as Promise<T>;
}

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const loadUser = useCallback(async () => {
    try {
      const result = await request<{ user: User }>("/auth/me");
      setUser(result.user);
      setName(result.user.name);
    } catch (loadError) {
      if (loadError instanceof Error && loadError.message !== "Authentication required") {
        setError(loadError.message);
      }
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadUser();
  }, [loadUser]);

  async function saveProfile(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const result = await request<{ user: User }>("/users/me", {
        method: "PATCH",
        body: JSON.stringify({ name })
      });
      setUser((current) => current ? { ...current, ...result.user } : current);
      setMessage("Your name has been updated.");
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Could not update your profile.");
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    setBusy(true);
    try {
      await request("/auth/logout", { method: "POST" });
      setUser(null);
      setName("");
      setMessage("");
      setError("");
    } catch (signOutError) {
      setError(signOutError instanceof Error ? signOutError.message : "Could not sign out.");
    } finally {
      setBusy(false);
    }
  }

  async function deleteAccount() {
    if (!window.confirm("Delete your AppleMail account and all account data? This cannot be undone.")) return;
    setBusy(true);
    setError("");
    try {
      await request("/users/me", { method: "DELETE" });
      setUser(null);
      setName("");
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "Could not delete your account.");
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return <main className="loading" aria-label="Loading AppleMail"><span className="spinner" /></main>;
  }

  return (
    <main className="page">
      <header className="topbar">
        <a className="brand" href="/" aria-label="AppleMail home"><span className="brand-mark">a</span> applemail</a>
        {user && <span className="topbar-label">Your workspace</span>}
      </header>

      {user ? (
        <section className="settings-layout">
          <aside className="settings-intro">
            <p className="eyebrow">ACCOUNT</p>
            <h1>Settings</h1>
            <p className="muted">Manage your profile and account access.</p>
            <div className="side-link active"><span className="nav-icon">◉</span> Profile</div>
            <div className="side-link"><span className="nav-icon">◇</span> Account</div>
          </aside>
          <div className="settings-content">
            <section className="panel">
              <div className="panel-heading">
                <div>
                  <h2>Personal details</h2>
                  <p className="muted">Your name is shown across your AppleMail workspace.</p>
                </div>
                <div className="avatar">{(user.name[0] ?? "A").toUpperCase()}</div>
              </div>
              <form onSubmit={saveProfile}>
                <label htmlFor="name">Name</label>
                <input id="name" value={name} onChange={(event) => setName(event.target.value)} maxLength={80} required />
                <label htmlFor="email">Email</label>
                <input id="email" value={user.email} readOnly aria-describedby="email-note" />
                <p id="email-note" className="field-note">Your sign-in email comes from your identity provider.</p>
                <div className="form-actions">
                  <button className="button primary" disabled={busy || name.trim() === user.name}>
                    {busy ? "Saving..." : "Save changes"}
                  </button>
                </div>
              </form>
            </section>

            <section className="panel">
              <h2>Sign-in method</h2>
              <p className="muted">Your account is connected with {user.providers.map((provider) =>
                provider === "google" ? "Google" : "LinkedIn"
              ).join(" and ")}.</p>
              <div className="connected-provider">
                <span className="provider-dot">✓</span>
                <span>{user.providers.map((provider) =>
                  provider === "google" ? "Google" : "LinkedIn"
                ).join(" · ")}</span>
                <span className="connected-label">Connected</span>
              </div>
              <button className="button secondary signout" onClick={signOut} disabled={busy}>Sign out</button>
            </section>

            <section className="panel danger-panel">
              <h2>Delete account</h2>
              <p className="muted">Permanently remove your account and its connected sign-in records.</p>
              <button className="button danger" onClick={deleteAccount} disabled={busy}>Delete account</button>
            </section>
            {message && <p className="notice success" role="status">{message}</p>}
            {error && <p className="notice error" role="alert">{error}</p>}
          </div>
        </section>
      ) : (
        <section className="welcome">
          <div className="welcome-copy">
            <p className="eyebrow">A CLEARER WAY TO FIND YOUR NEXT OPPORTUNITY</p>
            <h1>Find the companies<br />worth <span>knowing.</span></h1>
            <p className="welcome-description">Research-first company discovery, shaped around your experience and what matters to you.</p>
            <div className="welcome-note"><span className="note-line" /> Your next thoughtful introduction starts here.</div>
          </div>
          <div className="login-card">
            <div className="card-mark">a</div>
            <h2>Welcome to AppleMail</h2>
            <p className="muted login-subtitle">Sign in or create an account to continue.</p>
            <a className="button oauth-button" href={`${api}/auth/google`}>
              <GoogleIcon /> Continue with Google
            </a>
            <a className="button oauth-button" href={`${api}/auth/linkedin`}>
              <LinkedInIcon /> Continue with LinkedIn
            </a>
            <p className="terms">By continuing, you agree to use AppleMail respectfully and in line with our privacy practices.</p>
            {error && <p className="notice error" role="alert">{error}</p>}
          </div>
        </section>
      )}
      <footer className="footer"><span>© 2026 AppleMail</span><span>Thoughtful outreach begins with good research.</span></footer>
    </main>
  );
}

function GoogleIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true" className="provider-icon"><path fill="#4285F4" d="M21.6 12.23c0-.72-.06-1.42-.18-2.1H12v3.97h5.38a4.6 4.6 0 0 1-2 3.02v2.52h3.24c1.9-1.75 2.98-4.33 2.98-7.41Z"/><path fill="#34A853" d="M12 22c2.7 0 4.97-.9 6.62-2.36l-3.24-2.52c-.9.6-2.04.95-3.38.95-2.6 0-4.8-1.75-5.58-4.1H3.08v2.6A10 10 0 0 0 12 22Z"/><path fill="#FBBC05" d="M6.42 13.97a6 6 0 0 1 0-3.94v-2.6H3.08a10 10 0 0 0 0 9.14l3.34-2.6Z"/><path fill="#EA4335" d="M12 5.93c1.47 0 2.79.5 3.82 1.52l2.87-2.87C16.96 2.97 14.7 2 12 2a10 10 0 0 0-8.92 5.43l3.34 2.6c.78-2.35 2.98-4.1 5.58-4.1Z"/></svg>;
}

function LinkedInIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true" className="provider-icon linkedin-icon"><path d="M20.45 2H3.55C2.69 2 2 2.68 2 3.52v16.96c0 .84.69 1.52 1.55 1.52h16.9c.86 0 1.55-.68 1.55-1.52V3.52c0-.84-.69-1.52-1.55-1.52ZM7.93 18.9H4.96V9.34h2.97v9.56ZM6.45 8.03a1.72 1.72 0 1 1 0-3.44 1.72 1.72 0 0 1 0 3.44Zm12.57 10.87h-2.96v-4.65c0-1.11-.02-2.54-1.55-2.54-1.55 0-1.79 1.2-1.79 2.46v4.73H9.76V9.34h2.84v1.3h.04c.4-.75 1.36-1.55 2.8-1.55 3 0 3.58 1.97 3.58 4.53v5.28Z"/></svg>;
}
