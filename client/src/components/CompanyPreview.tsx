import { CompanyCard } from "./CompanyCard.js";
import { ShieldIcon } from "./Icons.js";
import { LogoMark } from "./Logo.js";
import { ChevronDown } from "lucide-react";

function FilterPreview({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-[10px] text-neutral-400">{label}</p>
      <p className="mt-1 text-xs font-medium">{value}</p>
    </div>
  );
}

export function CompanyPreview() {
  return (
    <div className="animate-float overflow-hidden rounded-[14px] border border-neutral-200 bg-white">
      <div className="flex items-center justify-between border-b border-neutral-100 px-6 py-4 max-sm:px-4">
        <div className="flex items-center gap-3">
          <LogoMark size={36} />
          <div>
            <p className="text-sm font-semibold">Company shortlist</p>
            <p className="mt-0.5 text-[11px] text-neutral-400">Illustrative example · Product preview</p>
          </div>
        </div>
        <div className="flex items-center gap-2 rounded-full border border-neutral-200 px-3 py-1.5 text-[11px] text-neutral-500">
          <span className="size-1.5 rounded-full bg-neutral-600" /> Research brief
        </div>
      </div>
      <div className="grid min-h-[340px] grid-cols-[220px_1fr] max-md:grid-cols-1">
        <aside className="border-r border-neutral-100 bg-neutral-50/70 p-6 max-md:hidden">
          <p className="mb-4 text-[10px] font-semibold tracking-[.16em] text-neutral-400">YOUR SEARCH</p>
          <div className="rounded-xl border border-neutral-200 bg-white p-4 text-xs leading-6 text-neutral-600">
            Find early-stage climate companies in the US with small product teams. Remote-friendly is a plus.
          </div>
          <div className="mt-6 space-y-4">
            <FilterPreview label="Location" value="United States" />
            <FilterPreview label="Team size" value="Early-stage" />
            <FilterPreview label="Priority" value="Remote-friendly" />
          </div>
          <button className="mt-7 w-full rounded-lg bg-neutral-700 py-2.5 text-xs font-medium text-white transition hover:bg-neutral-800">Refine your search</button>
        </aside>
        <div className="p-7 max-sm:p-4">
          <div className="mb-5 flex items-center justify-between">
            <div>
              <p className="text-xs text-neutral-400">Example results</p>
              <p className="mt-1 text-sm font-semibold">Why these companies may fit</p>
            </div>
            <button className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-200 px-3 py-2 text-[11px] text-neutral-600 transition hover:border-neutral-300 hover:bg-neutral-50">Best fit <ChevronDown size={12} /></button>
          </div>
          <div className="grid grid-cols-3 items-stretch gap-3 max-lg:grid-cols-1">
            <CompanyCard initials="N" company="Northstar Energy" category="Climate technology" note="Building software for a cleaner grid." fitLabel="Potential fit" reason="Climate focus and grid software align with this example search." tags={["Grid intelligence", "Series A"]} />
            <CompanyCard initials="F" company="Fieldnote AI" category="Applied AI" note="Making field operations more intelligent." fitLabel="Worth exploring" reason="A small, remote-friendly team working on applied AI." tags={["Applied AI", "Remote"]} featured />
            <CompanyCard initials="C" company="Common Ground" category="Climate data" note="Turning climate data into clear decisions." fitLabel="Related signal" reason="Climate data could connect with the experience in your brief." tags={["Data platform", "Small team"]} />
          </div>
          <div className="mt-4 flex items-start gap-3 rounded-xl bg-neutral-50 px-4 py-3 text-xs leading-5 text-neutral-500">
            <span className="grid size-7 shrink-0 place-items-center rounded-full bg-white text-neutral-700 shadow-sm"><ShieldIcon /></span>
            Each recommendation should show its sources and what is still uncertain. You decide whether to reach out.
          </div>
        </div>
      </div>
    </div>
  );
}
