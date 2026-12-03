type CompanyCardProps = {
  initials: string;
  company: string;
  category: string;
  note: string;
  fitLabel: string;
  reason: string;
  tags: string[];
  featured?: boolean;
};

export function CompanyCard({
  initials,
  company,
  category,
  note,
  fitLabel,
  reason,
  tags,
  featured = false
}: CompanyCardProps) {
  return (
    <article className={`group flex h-full flex-col rounded-xl border p-4 transition duration-300 hover:-translate-y-0.5 hover:border-neutral-300 hover:shadow-[0_16px_38px_-30px_rgba(35,32,28,.25)] ${featured ? "border-neutral-300 bg-[#f7f6f3]" : "border-neutral-200 bg-white"}`}>
      <div className="flex items-center justify-between">
        <span className="grid size-10 place-items-center rounded-xl border border-neutral-200/80 bg-white font-display text-sm font-semibold text-neutral-700">{initials}</span>
        <span className="rounded-full border border-neutral-200 bg-white px-2.5 py-1 text-[10px] font-medium text-neutral-600">
          {fitLabel}
        </span>
      </div>
      <p className="mt-5 text-[10px] font-medium uppercase tracking-[.12em] text-neutral-400">{category}</p>
      <h3 className="mt-1.5 font-display text-[15px] font-semibold tracking-[-.025em]">{company}</h3>
      <p className="mt-2 text-xs leading-[1.65] text-neutral-500">{note}</p>
      <div className="mt-4 rounded-lg border border-neutral-200/80 bg-white/80 px-3 py-2.5">
        <p className="text-[9px] font-semibold uppercase tracking-[.12em] text-neutral-400">Why it may fit</p>
        <p className="mt-1 text-[11px] leading-[1.55] text-neutral-600">{reason}</p>
      </div>
      <div className="mt-auto flex flex-wrap gap-1.5 pt-4">
        {tags.map((tag) => (
          <span key={tag} className="rounded-md bg-neutral-100 px-2 py-1 text-[9px] font-medium text-neutral-600">{tag}</span>
        ))}
      </div>
    </article>
  );
}
