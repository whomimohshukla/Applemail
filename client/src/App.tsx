import { useCallback, useEffect, useState } from "react";
import { HomePage } from "./pages/HomePage.js";
import { SettingsPage } from "./pages/SettingsPage.js";
import { AuthPage } from "./pages/AuthPage.js";
import { ResearchPage } from "./pages/ResearchPage.js";
import { CompaniesPage } from "./pages/CompaniesPage.js";
import ContactsPage from "./pages/ContactsPage.js";
import CampaignsPage from "./pages/CampaignsPage.js";
import CampaignCreatePage from "./pages/CampaignCreatePage.js";
import CampaignDetailPage from "./pages/CampaignDetailPage.js";
import { BillingPage } from "./pages/BillingPage.js";
import { request } from "./lib/api.js";
import { Chatbot } from "./components/Chatbot.js";
import { LogoMark, Wordmark } from "./components/Logo.js";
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
  const [locationState, setLocationState] = useState<any>(window.history.state || {});

  function navigate(path: string, state?: any) {
    const url = new URL(path, window.location.origin);
    window.history.pushState(state || {}, "", `${url.pathname}${url.search}`);
    setPathname(url.pathname);
    setSearch(url.search);
    setLocationState(state || {});
    window.scrollTo({ top: 0, behavior: "auto" });
  }

  useEffect(() => {
    const updatePathname = () => {
      setPathname(window.location.pathname);
      setSearch(window.location.search);
      setLocationState(window.history.state || {});
      window.scrollTo({ top: 0, behavior: "auto" });
    };
    window.addEventListener("popstate", updatePathname);
    return () => window.removeEventListener("popstate", updatePathname);
  }, []);

  // Expose a tiny navigation helper so shared components (header, cards) can
  // navigate without a full page reload.
  useEffect(() => {
    (window as unknown as { appNavigate?: (path: string, state?: unknown) => void }).appNavigate = navigate;
  });

  // Smooth, accessible scroll reveals. Content stays visible when motion is
  // reduced or IntersectionObserver is unavailable; otherwise sections marked
  // with `data-reveal` fade/slide in as they enter the viewport.
  useEffect(() => {
    const root = document.documentElement;
    const reveals = () =>
      Array.from(document.querySelectorAll<HTMLElement>("[data-reveal]:not(.is-visible)"));
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (reduceMotion || typeof IntersectionObserver === "undefined") {
      reveals().forEach((element) => element.classList.add("is-visible"));
      return;
    }

    root.classList.add("reveal-enabled");
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          entry.target.classList.add("is-visible");
          observer.unobserve(entry.target);
        });
      },
      { rootMargin: "0px 0px -6% 0px", threshold: 0.06 }
    );

    let frame = 0;
    const scan = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => reveals().forEach((element) => observer.observe(element)));
    };
    scan();

    // Results and campaign cards appear after data loads, so watch for new
    // nodes instead of only scanning the initial render.
    const mutations = new MutationObserver(scan);
    mutations.observe(document.body, { childList: true, subtree: true });

    return () => {
      mutations.disconnect();
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [pathname, search]);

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

  // Signed-in users should never land on the sign-in screens.
  useEffect(() => {
    if (user && (pathname === "/login" || pathname === "/signup")) {
      navigate("/workspace");
    }
  }, [user, pathname]);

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
      <main className="grid min-h-screen place-items-center" aria-label="Loading ApplyEmail">
        <div className="flex flex-col items-center gap-5">
          <div className="flex items-center gap-2.5">
            <LogoMark size={38} />
            <Wordmark className="text-[23px] text-neutral-900" />
          </div>
          <span className="size-4 animate-spin rounded-full border-2 border-[#dbe4c4] border-t-[#708a53]" aria-hidden="true" />
        </div>
      </main>
    );
  }

  function renderPage() {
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
            navigate={navigate}
          />
        );
      }

      return <HomePage navigate={navigate} />;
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

    if (pathname === "/companies") {
      return <CompaniesPage key={`${pathname}${search}`} navigate={navigate} />;
    }

    if (pathname === "/billing") {
      return <BillingPage navigate={navigate} />;
    }

    if (pathname === "/contacts") {
      return <ContactsPage navigate={navigate} />;
    }

    if (pathname === "/campaigns/create") {
      return (
        <CampaignCreatePage
          navigate={navigate}
          locationState={locationState as { contactIds?: string[] } | undefined}
        />
      );
    }

    if (pathname.startsWith("/campaigns/")) {
      const campaignId = decodeURIComponent(pathname.replace("/campaigns/", "").replace(/\/$/, ""));
      return <CampaignDetailPage campaignId={campaignId} navigate={navigate} />;
    }

    if (pathname === "/campaigns") {
      return <CampaignsPage navigate={navigate} />;
    }

    return (
      <ResearchPage
        user={user}
        onOpenCompanies={() => navigate("/companies")}
        onOpenCompany={(leadId) => navigate(leadId ? `/companies?lead=${encodeURIComponent(leadId)}` : "/companies")}
      />
    );
  }

  return (
    <>
      <div key={`${pathname}${search}`} className="page-enter">
        {renderPage()}
      </div>
      <Chatbot signedIn={Boolean(user)} />
    </>
  );
}
