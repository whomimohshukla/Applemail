import { useCallback, useEffect, useState } from "react";
import { HomePage } from "./pages/HomePage.js";
import { SettingsPage } from "./pages/SettingsPage.js";
import { AuthPage } from "./pages/AuthPage.js";
import { ResearchPage } from "./pages/ResearchPage.js";
import { CompaniesPage } from "./pages/CompaniesPage.js";
import { request } from "./lib/api.js";
import type { User } from "./types/user.js";

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [pathname, setPathname] = useState(window.location.pathname);
  const [search, setSearch] = useState(window.location.search);
  const [locationState, setLocationState] = useState<any>({});

  function navigate(path: string, state?: any) {
    const url = new URL(path, window.location.origin);
    window.history.pushState(state || {}, "", `${url.pathname}${url.search}`);
    setPathname(url.pathname);
    setSearch(url.search);
    setLocationState(state || {});
  }

  useEffect(() => {
    const updatePathname = () => {
      setPathname(window.location.pathname);
      setSearch(window.location.search);
      setLocationState(window.history.state || {});
    };
    window.addEventListener("popstate", updatePathname);
    return () => window.removeEventListener("popstate", updatePathname);
  }, []);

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
      navigate("/");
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
      navigate("/");
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "Could not delete your account.");
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <main className="grid min-h-screen place-items-center" aria-label="Loading AppleMail">
        <span className="size-7 animate-spin rounded-full border-2 border-neutral-200 border-t-neutral-700" />
      </main>
    );
  }

  if (!user) {
    if (pathname === "/login" || pathname === "/signup") {
      return (
        <AuthPage
          mode={pathname === "/signup" ? "signup" : "login"}
          error={error}
          onAuthenticated={(authenticatedUser) => {
            setUser(authenticatedUser);
            setName(authenticatedUser.name);
            setError("");
            navigate("/workspace");
          }}
        />
      );
    }

    return (
      <HomePage />
    );
  }

  if (pathname === "/settings") {
    return (
      <SettingsPage
        user={user}
        name={name}
        busy={busy}
        message={message}
        error={error}
        onNameChange={setName}
        onSave={saveProfile}
        onSignOut={signOut}
        onDelete={() => void deleteAccount()}
        navigate={navigate}
      />
    );
  }

  if (pathname === "/companies" || pathname === "/contacts" || pathname.startsWith("/campaigns")) {
    return <CompaniesPage key={`${pathname}${search}`} navigate={navigate} />;
  }

  return (
    <ResearchPage
      user={user}
      onOpenCompanies={() => navigate("/companies")}
      onOpenCompany={(leadId) => navigate(leadId ? `/companies?lead=${encodeURIComponent(leadId)}` : "/companies")}
    />
  );
}
