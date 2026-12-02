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
    return (
      <main className="grid min-h-screen place-items-center" aria-label="Loading AppleMail">
        <span className="size-[25px] animate-spin rounded-full border-2 border-[#e1e2dd] border-t-[#71806d]" />
      </main>
    );
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-[1440px] flex-col px-[7.3%] max-[850px]:px-[5%]">
      <header className="flex h-[82px] items-center justify-between border-b border-[#e8e8e5] max-[500px]:h-[68px]">
        <a className="inline-flex items-center gap-[10px] font-display text-[19px] font-extrabold tracking-[-0.8px]" href="/" aria-label="AppleMail home">
          <span className="grid size-[30px] place-items-center rounded-[10px] bg-[#222421] font-serif text-[20px] font-bold italic text-white">a</span>
          applemail
        </a>
        {user && <span className="text-[13px] text-[#858680]">Your workspace</span>}
      </header>

      {user ? (
        <section className="mx-auto grid w-full flex-1 grid-cols-[220px_minmax(0,650px)] justify-center gap-[8%] py-[58px] max-[850px]:grid-cols-1 max-[850px]:gap-7 max-[850px]:pt-[42px] max-[850px]:pb-[60px]">
          <aside>
            <p className="mb-[21px] text-[10px] font-bold tracking-[1.55px] text-[#888b81]">ACCOUNT</p>
            <h1 className="mb-[10px] font-display text-[36px] font-semibold tracking-[-1.6px]">Settings</h1>
            <p className="mb-[34px] text-[13px] leading-[1.6] text-[#797b75] max-[850px]:mb-[18px]">Manage your profile and account access.</p>
            <div className="my-[5px] flex items-center gap-[11px] rounded-[7px] bg-[#eeeeeb] px-3 py-[11px] text-[13px] font-semibold text-[#252623] max-[850px]:hidden">
              <span className="text-base">◉</span> Profile
            </div>
            <div className="my-[5px] flex items-center gap-[11px] rounded-[7px] px-3 py-[11px] text-[13px] text-[#777971] max-[850px]:hidden">
              <span className="text-base">◇</span> Account
            </div>
          </aside>
          <div className="grid content-start gap-4">
            <section className="rounded-[14px] border border-[#e8e9e5] bg-white p-[25px_27px] max-[500px]:p-[21px_19px]">
              <div className="mb-[18px] flex items-start justify-between">
                <div>
                  <h2 className="mb-1 font-display text-base font-semibold tracking-[-0.3px]">Personal details</h2>
                  <p className="text-[13px] leading-[1.6] text-[#797b75]">Your name is shown across your AppleMail workspace.</p>
                </div>
                <div className="grid size-[38px] place-items-center rounded-full bg-[#e8ede5] font-bold text-[#52654e]">{(user.name[0] ?? "A").toUpperCase()}</div>
              </div>
              <form onSubmit={saveProfile}>
                <label className="mt-4 mb-[7px] block text-xs font-semibold" htmlFor="name">Name</label>
                <input className="h-[42px] w-full rounded-md border border-[#dedfdb] px-3 text-[13px] text-[#292a27] outline-none focus:border-[#80917b] focus:ring-[3px] focus:ring-[#80917b]/[0.12]" id="name" value={name} onChange={(event) => setName(event.target.value)} maxLength={80} required />
                <label className="mt-4 mb-[7px] block text-xs font-semibold" htmlFor="email">Email</label>
                <input className="h-[42px] w-full rounded-md border border-[#dedfdb] bg-[#f7f7f5] px-3 text-[13px] text-[#858780] outline-none" id="email" value={user.email} readOnly aria-describedby="email-note" />
                <p id="email-note" className="mt-[6px] text-[10px] text-[#94968f]">Your sign-in email comes from your identity provider.</p>
                <div className="mt-5 flex justify-end">
                  <button className="inline-flex min-h-11 items-center justify-center rounded-[7px] border border-[#292c27] bg-[#292c27] px-4 text-[13px] font-semibold text-white transition-colors hover:border-[#41463e] hover:bg-[#41463e] disabled:cursor-not-allowed disabled:opacity-50" disabled={busy || name.trim() === user.name}>
                    {busy ? "Saving..." : "Save changes"}
                  </button>
                </div>
              </form>
            </section>

            <section className="rounded-[14px] border border-[#e8e9e5] bg-white p-[25px_27px] max-[500px]:p-[21px_19px]">
              <h2 className="mb-1 font-display text-base font-semibold tracking-[-0.3px]">Sign-in method</h2>
              <p className="mb-5 text-[13px] leading-[1.6] text-[#797b75]">Your account is connected with {user.providers.map((provider) =>
                provider === "google" ? "Google" : "LinkedIn"
              ).join(" and ")}.</p>
              <div className="flex min-h-10 items-center gap-[10px] rounded-md bg-[#f8f8f6] px-[11px] text-xs">
                <span className="font-bold text-[#64825f]">✓</span>
                <span>{user.providers.map((provider) =>
                  provider === "google" ? "Google" : "LinkedIn"
                ).join(" · ")}</span>
                <span className="ml-auto text-[11px] text-[#7d8279]">Connected</span>
              </div>
              <button className="mt-[18px] inline-flex min-h-[38px] items-center justify-center rounded-[7px] border border-[#dedfdb] bg-white px-4 text-[13px] font-semibold transition-colors hover:border-[#bfc2bb] hover:bg-[#f8f8f6] disabled:cursor-not-allowed disabled:opacity-50" onClick={signOut} disabled={busy}>Sign out</button>
            </section>

            <section className="rounded-[14px] border border-[#eee2df] bg-white p-[25px_27px] max-[500px]:p-[21px_19px]">
              <h2 className="mb-1 font-display text-base font-semibold tracking-[-0.3px]">Delete account</h2>
              <p className="mb-5 text-[13px] leading-[1.6] text-[#797b75]">Permanently remove your account and its connected sign-in records.</p>
              <button className="inline-flex min-h-[38px] items-center justify-center rounded-[7px] border border-[#e5c7c2] bg-white px-4 text-[13px] font-semibold text-[#a53d33] transition-colors hover:border-[#d7aaa3] hover:bg-[#fff8f7] disabled:cursor-not-allowed disabled:opacity-50" onClick={deleteAccount} disabled={busy}>Delete account</button>
            </section>
            {message && <p className="rounded-md bg-[#edf5eb] px-[13px] py-[11px] text-xs text-[#42653e]" role="status">{message}</p>}
            {error && <p className="mt-3 rounded-md bg-[#fff0ee] px-[13px] py-[11px] text-xs text-[#9b332b]" role="alert">{error}</p>}
          </div>
        </section>
      ) : (
        <section className="grid flex-1 grid-cols-[minmax(0,1fr)_410px] items-center gap-[11%] px-[5%] pt-[76px] pb-[90px] max-[850px]:grid-cols-1 max-[850px]:gap-[38px] max-[850px]:px-[3%] max-[850px]:pt-[55px] max-[850px]:pb-[60px] max-[500px]:px-0 max-[500px]:pt-[45px] max-[500px]:pb-[55px]">
          <div className="max-w-[570px]">
            <p className="mb-[21px] text-[10px] font-bold tracking-[1.55px] text-[#888b81]">A CLEARER WAY TO FIND YOUR NEXT OPPORTUNITY</p>
            <h1 className="mb-6 font-display text-[clamp(42px,5vw,65px)] font-semibold leading-[1.14] tracking-[-3.2px] max-[500px]:tracking-[-2px]">
              Find the companies<br />worth <span className="text-[#72836d]">knowing.</span>
            </h1>
            <p className="max-w-[420px] text-base leading-[1.7] text-[#73756f] max-[500px]:text-sm">Research-first company discovery, shaped around your experience and what matters to you.</p>
            <div className="mt-[45px] flex items-center gap-3 text-xs text-[#73756f]">
              <span className="h-px w-7 bg-[#abb5a5]" /> Your next thoughtful introduction starts here.
            </div>
          </div>
          <div className="w-full rounded-[14px] border border-[#e8e9e5] bg-white px-[34px] pt-[35px] pb-[27px] shadow-[0_12px_40px_#272c2010] max-[850px]:max-w-[430px] max-[500px]:px-[23px] max-[500px]:pt-7 max-[500px]:pb-[23px]">
            <div className="mb-[25px] grid size-10 place-items-center rounded-xl bg-[#222421] font-serif text-[26px] font-bold italic text-white">a</div>
            <h2 className="mb-2 font-display text-[22px] font-semibold tracking-[-0.6px]">Welcome to AppleMail</h2>
            <p className="mb-[26px] text-[13px] leading-[1.6] text-[#797b75]">Sign in or create an account to continue.</p>
            <a className="mb-[11px] flex min-h-11 w-full items-center justify-center gap-[11px] rounded-[7px] border border-[#dedfdb] bg-white px-4 text-[13px] font-semibold text-[#292a27] transition-colors hover:border-[#bfc2bb] hover:bg-[#f8f8f6]" href={`${api}/auth/google`}>
              <GoogleIcon /> Continue with Google
            </a>
            <a className="flex min-h-11 w-full items-center justify-center gap-[11px] rounded-[7px] border border-[#dedfdb] bg-white px-4 text-[13px] font-semibold text-[#292a27] transition-colors hover:border-[#bfc2bb] hover:bg-[#f8f8f6]" href={`${api}/auth/linkedin`}>
              <LinkedInIcon /> Continue with LinkedIn
            </a>
            <p className="mx-[3px] mt-4 text-center text-[10px] leading-[1.7] text-[#9a9c95]">By continuing, you agree to use AppleMail respectfully and in line with our privacy practices.</p>
            {error && <p className="mt-3 rounded-md bg-[#fff0ee] px-[13px] py-[11px] text-xs text-[#9b332b]" role="alert">{error}</p>}
          </div>
        </section>
      )}
      <footer className="flex min-h-[62px] items-center justify-between border-t border-[#e8e8e5] text-[10px] text-[#969891] max-[500px]:gap-[10px] max-[500px]:text-[9px]">
        <span>© 2026 AppleMail</span><span>Thoughtful outreach begins with good research.</span>
      </footer>
    </main>
  );
}

function GoogleIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true" className="size-[18px]"><path fill="#4285F4" d="M21.6 12.23c0-.72-.06-1.42-.18-2.1H12v3.97h5.38a4.6 4.6 0 0 1-2 3.02v2.52h3.24c1.9-1.75 2.98-4.33 2.98-7.41Z"/><path fill="#34A853" d="M12 22c2.7 0 4.97-.9 6.62-2.36l-3.24-2.52c-.9.6-2.04.95-3.38.95-2.6 0-4.8-1.75-5.58-4.1H3.08v2.6A10 10 0 0 0 12 22Z"/><path fill="#FBBC05" d="M6.42 13.97a6 6 0 0 1 0-3.94v-2.6H3.08a10 10 0 0 0 0 9.14l3.34-2.6Z"/><path fill="#EA4335" d="M12 5.93c1.47 0 2.79.5 3.82 1.52l2.87-2.87C16.96 2.97 14.7 2 12 2a10 10 0 0 0-8.92 5.43l3.34 2.6c.78-2.35 2.98-4.1 5.58-4.1Z"/></svg>;
}

function LinkedInIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true" className="size-[18px] fill-[#0a66c2]"><path d="M20.45 2H3.55C2.69 2 2 2.68 2 3.52v16.96c0 .84.69 1.52 1.55 1.52h16.9c.86 0 1.55-.68 1.55-1.52V3.52c0-.84-.69-1.52-1.55-1.52ZM7.93 18.9H4.96V9.34h2.97v9.56ZM6.45 8.03a1.72 1.72 0 1 1 0-3.44 1.72 1.72 0 0 1 0 3.44Zm12.57 10.87h-2.96v-4.65c0-1.11-.02-2.54-1.55-2.54-1.55 0-1.79 1.2-1.79 2.46v4.73H9.76V9.34h2.84v1.3h.04c.4-.75 1.36-1.55 2.8-1.55 3 0 3.58 1.97 3.58 4.53v5.28Z"/></svg>;
}
