import { useEffect, useMemo, useState } from "react";
import { SiteHeader } from "../components/SiteHeader.js";
import { request } from "../lib/api.js";
import type { CompanyLead, CompanyLeadStatus, EvidenceSource } from "../types/research.js";

type StatusFilter = "ALL" | CompanyLeadStatus;
const statuses: CompanyLeadStatus[] = ["NEW", "WATCHING", "CONTACTED", "DISMISSED"];
const statusNames: Record<CompanyLeadStatus, string> = {
  NEW: "New",
  WATCHING: "Watching",
  CONTACTED: "Contacted",
  DISMISSED: "Dismissed"
};
const knownStatuses = new Set<string>(statuses);

function isStatus(value: string): value is CompanyLeadStatus {
  return knownStatuses.has(value);
}

function isStatusFilter(value: string): value is StatusFilter {
  return value === "ALL" || isStatus(value);
}

function statusStyle(status: CompanyLeadStatus) {
  if (status === "WATCHING") return "border-sky-200 bg-sky-50 text-sky-800";
  if (status === "CONTACTED") return "border-violet-200 bg-violet-50 text-violet-800";
  if (status === "DISMISSED") return "border-neutral-200 bg-neutral-100 text-neutral-500";
  return "border-emerald-200 bg-emerald-50 text-emerald-800";
}

function companyHost(website: string) {
  try {
    return new URL(website).hostname.replace(/^www\./, "");
  } catch {
    return website;
  }
}

function formatSeenDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Unknown" : date.toLocaleDateString();
}

function CompanyDetails({ lead, compact = false }: { lead: CompanyLead; compact?: boolean }) {
  const evidence = lead.evidence ?? [];
  return (
    <div className={`space-y-2 text-xs ${compact ? "mt-3 border-t border-neutral-100 pt-3" : ""}`}>
      {lead.description && <p className="leading-5 text-neutral-600">{lead.description}</p>}
      {lead.fitReason && (
        <p className="leading-5 text-neutral-600">
          <span className="font-semibold text-neutral-700">Why it may fit: </span>
          {lead.fitReason}
        </p>
      )}
      <p className="text-[11px] text-neutral-400">
        Found in {lead.timesFound} {lead.timesFound === 1 ? "search" : "searches"} · First seen {formatSeenDate(lead.firstSeenAt)} · Last seen {formatSeenDate(lead.lastSeenAt)}
      </p>
      {evidence.length > 0 && (
        <ul className="grid grid-cols-1 gap-1">
          {evidence.map((source: EvidenceSource) => (
            <li key={source.url}>
              <a className="font-medium text-neutral-700 underline decoration-neutral-300 underline-offset-4 hover:text-neutral-950" href={source.url} target="_blank" rel="noreferrer">
                {source.title}
              </a>
              <p className="mt-0.5 leading-4 text-neutral-500">{source.content}</p>
            </li>
          ))}
        </ul>
      )}
      {evidence.length === 0 && <p className="text-neutral-400">No source links were saved for this company.</p>}
    </div>
  );
}

export function CompaniesPage() {
  const [leads, setLeads] = useState<CompanyLead[]>([]);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("ALL");
  const [savingIds, setSavingIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let active = true;
    void request<{ leads: CompanyLead[] }>("/research/leads")
      .then((result) => {
        if (active) setLeads(result.leads);
      })
      .catch((loadError: unknown) => {
        if (active) setError(loadError instanceof Error ? loadError.message : "Could not load your companies.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  const filteredLeads = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return leads.filter((lead) => {
      const matchesStatus = statusFilter === "ALL" || lead.status === statusFilter;
      const matchesQuery = !normalizedQuery || [
        lead.name,
        lead.industry ?? "",
        lead.location ?? "",
        lead.website ?? "",
        lead.description ?? "",
        lead.fitReason ?? ""
      ].some((value) => value.toLowerCase().includes(normalizedQuery));
      return matchesStatus && matchesQuery;
    });
  }, [leads, query, statusFilter]);

  async function changeStatus(lead: CompanyLead, status: CompanyLeadStatus) {
    if (lead.status === status) return;
    setError("");
    setNotice("");
    setSavingIds((current) => new Set(current).add(lead.id));
    try {
      const result = await request<{ lead: CompanyLead }>(`/research/leads/${encodeURIComponent(lead.id)}`, {
        method: "PATCH",
        body: JSON.stringify({ status })
      });
      setLeads((current) => current.map((item) => item.id === lead.id ? result.lead : item));
      setNotice(`${result.lead.name} is now ${statusNames[status].toLowerCase()}.`);
    } catch (statusError) {
      setError(statusError instanceof Error ? statusError.message : "Could not update this company's status.");
    } finally {
      setSavingIds((current) => {
        const updated = new Set(current);
        updated.delete(lead.id);
        return updated;
      });
    }
  }

  function statusControl(lead: CompanyLead) {
    return (
      <select
        aria-label={`Status for ${lead.name}`}
        className="h-9 max-w-36 rounded-lg border border-neutral-200 bg-white px-2 text-xs text-neutral-700 outline-none focus:border-neutral-500 disabled:opacity-50"
        value={lead.status}
        disabled={savingIds.has(lead.id)}
        onChange={(event) => {
          if (isStatus(event.target.value)) void changeStatus(lead, event.target.value);
        }}
      >
        {statuses.map((status) => <option value={status} key={status}>{statusNames[status]}</option>)}
      </select>
    );
  }

  return (
    <main className="min-h-screen bg-[#faf9f7] text-neutral-800">
      <SiteHeader signedIn />
      <section className="mx-auto w-full max-w-7xl px-6 py-10 max-sm:px-4 max-sm:py-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="font-mono text-[10px] font-medium tracking-[.15em] text-neutral-500">YOUR WORKSPACE / DATABASE</p>
            <h1 className="mt-2 font-display text-3xl font-semibold tracking-[-.055em]">Companies</h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-neutral-500">A single, searchable list of companies found in your research. Repeated discoveries update the same company instead of creating duplicates.</p>
          </div>
          <a className="inline-flex min-h-10 items-center justify-center rounded-lg bg-neutral-800 px-4 text-xs font-medium text-white transition hover:bg-neutral-700" href="/workspace">
            Find companies
          </a>
        </div>

        <div className="mt-7 grid grid-cols-4 gap-3 max-sm:grid-cols-2">
          {statuses.map((status) => (
            <button
              key={status}
              className={`rounded-xl border bg-white p-4 text-left transition hover:border-neutral-300 ${statusFilter === status ? "border-neutral-500 ring-2 ring-neutral-500/10" : "border-neutral-200"}`}
              onClick={() => setStatusFilter((current) => current === status ? "ALL" : status)}
            >
              <span className="block text-2xl font-semibold tracking-tight">{leads.filter((lead) => lead.status === status).length}</span>
              <span className="mt-1 block text-xs text-neutral-500">{statusNames[status]}</span>
            </button>
          ))}
        </div>

        {error && <p className="mt-5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800" role="alert">{error}</p>}
        {notice && <p className="mt-5 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900" role="status">{notice}</p>}

        <div className="mt-6 flex flex-wrap items-center gap-3">
          <label className="sr-only" htmlFor="company-search">Search companies</label>
          <input
            id="company-search"
            className="h-10 min-w-48 flex-1 rounded-lg border border-neutral-200 bg-white px-3 text-sm outline-none focus:border-neutral-500 max-sm:min-w-full"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search name, industry, location..."
          />
          <label className="sr-only" htmlFor="company-status-filter">Filter by status</label>
          <select
            id="company-status-filter"
            className="h-10 rounded-lg border border-neutral-200 bg-white px-3 text-sm text-neutral-700 outline-none focus:border-neutral-500"
            value={statusFilter}
            onChange={(event) => {
              if (isStatusFilter(event.target.value)) setStatusFilter(event.target.value);
            }}
          >
            <option value="ALL">All statuses</option>
            {statuses.map((status) => <option value={status} key={status}>{statusNames[status]}</option>)}
          </select>
          <span className="ml-auto text-xs text-neutral-400">{filteredLeads.length} companies</span>
        </div>

        {loading ? (
          <div className="mt-4 rounded-xl border border-neutral-200 bg-white px-6 py-12 text-center" role="status">
            <span className="mx-auto block size-6 animate-spin rounded-full border-2 border-neutral-200 border-t-neutral-800" />
            <p className="mt-3 text-sm text-neutral-500">Loading your company list...</p>
          </div>
        ) : filteredLeads.length === 0 ? (
          <div className="mt-4 rounded-xl border border-dashed border-neutral-300 bg-white p-10 text-center">
            <h2 className="font-display text-xl font-semibold tracking-tight">{leads.length ? "No matching companies" : "Your company list is ready"}</h2>
            <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-neutral-500">
              {leads.length
                ? "Try another search or status filter."
                : "Run a search from the Research page. Evidence-backed matches will be added here and duplicates will update the existing company."}
            </p>
            {!leads.length && <a className="mt-5 inline-flex min-h-10 items-center rounded-lg bg-neutral-800 px-4 text-xs font-medium text-white hover:bg-neutral-700" href="/workspace">Start company research</a>}
          </div>
        ) : (
          <>
            <div className="mt-4 hidden overflow-hidden rounded-xl border border-neutral-200 bg-white lg:block">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[1240px] table-fixed text-left">
                  <thead className="bg-[#f7f6f3] text-[10px] font-medium uppercase tracking-[.1em] text-neutral-500">
                    <tr>
                      <th className="w-[23%] px-4 py-3">Company &amp; overview</th>
                      <th className="w-[12%] px-3 py-3">Industry</th>
                      <th className="w-[13%] px-3 py-3">Location &amp; team</th>
                      <th className="w-[10%] px-3 py-3">Work style</th>
                      <th className="w-[8%] px-3 py-3">Fit score</th>
                      <th className="w-[22%] px-3 py-3">Evidence &amp; discovery</th>
                      <th className="w-[12%] px-3 py-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-100">
                    {filteredLeads.map((lead) => (
                      <tr key={lead.id} className="align-top transition hover:bg-[#fdfdfc]">
                        <td className="px-4 py-4">
                          <p className="truncate text-sm font-semibold text-neutral-800">{lead.name}</p>
                          {lead.website
                            ? <a className="mt-1 block truncate text-xs text-neutral-500 underline decoration-neutral-300 underline-offset-4" href={lead.website} target="_blank" rel="noreferrer">{companyHost(lead.website)}</a>
                            : <p className="mt-1 text-xs text-neutral-400">Website not listed</p>}
                          {lead.description && <p className="mt-2 text-xs leading-5 text-neutral-600">{lead.description}</p>}
                          {lead.fitReason && <p className="mt-2 text-xs leading-5 text-neutral-600"><span className="font-semibold text-neutral-700">Why it may fit: </span>{lead.fitReason}</p>}
                        </td>
                        <td className="px-3 py-4 text-xs leading-5 text-neutral-600">{lead.industry || "Unverified"}</td>
                        <td className="px-3 py-4 text-xs leading-5 text-neutral-600">
                          <p>{lead.location || "Unverified"}</p>
                          <p className="text-neutral-400">{lead.teamSize ? `~${lead.teamSize} people` : "Team size unknown"}</p>
                        </td>
                        <td className="px-3 py-4 text-xs leading-5 text-neutral-600">
                          {lead.remoteFriendly === null ? "Unverified" : lead.remoteFriendly ? "Remote friendly" : "Not listed as remote"}
                        </td>
                        <td className="px-3 py-4">
                          {lead.score === null ? <span className="text-xs text-neutral-400">—</span> : <span className="inline-flex rounded-md border border-neutral-200 px-2 py-1 text-xs font-medium text-neutral-700">{lead.score}/100</span>}
                        </td>
                        <td className="px-3 py-4">
                          <CompanyDetails lead={lead} />
                        </td>
                        <td className="px-3 py-4">
                          <div className="grid justify-items-start gap-2">
                            <span className={`rounded-full border px-2 py-1 text-[10px] font-medium ${statusStyle(lead.status)}`}>{statusNames[lead.status]}</span>
                            {statusControl(lead)}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            <ul className="mt-4 grid min-w-0 grid-cols-1 gap-3 lg:hidden">
              {filteredLeads.map((lead) => (
                <li key={lead.id} className="min-w-0 rounded-xl border border-neutral-200 bg-white p-4 shadow-[0_2px_8px_-6px_rgba(0,0,0,.12)]">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h2 className="break-words text-sm font-semibold text-neutral-800">{lead.name}</h2>
                      {lead.website && <a className="mt-1 block truncate text-xs text-neutral-500 underline decoration-neutral-300 underline-offset-4" href={lead.website} target="_blank" rel="noreferrer">{companyHost(lead.website)}</a>}
                    </div>
                    {lead.score !== null && <span className="shrink-0 rounded-md border border-neutral-200 px-2 py-1 text-xs font-medium">{lead.score}/100</span>}
                  </div>
                  <div className="mt-3 flex flex-wrap gap-1.5 text-[11px] text-neutral-600">
                    <span className="rounded-md bg-[#f3f2ef] px-2 py-1">{lead.industry || "Industry unverified"}</span>
                    <span className="rounded-md bg-[#f3f2ef] px-2 py-1">{lead.location || "Location unverified"}</span>
                    <span className="rounded-md bg-[#f3f2ef] px-2 py-1">{lead.teamSize ? `~${lead.teamSize} people` : "Team size unknown"}</span>
                    <span className="rounded-md bg-[#f3f2ef] px-2 py-1">{lead.remoteFriendly === null ? "Work style unverified" : lead.remoteFriendly ? "Remote friendly" : "Not listed as remote"}</span>
                  </div>
                  <CompanyDetails lead={lead} compact />
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-neutral-100 pt-3">
                    <span className={`rounded-full border px-2 py-1 text-[10px] font-medium ${statusStyle(lead.status)}`}>{statusNames[lead.status]}</span>
                    {statusControl(lead)}
                  </div>
                  <CompanyDetails lead={lead} />
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    </main>
  );
}
