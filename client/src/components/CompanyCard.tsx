type CompanyCardProps = {
  initials: string;
  company: string;
  category: string;
  note: string;
  score: string;
  tags: string[];
  featured?: boolean;
};

export function CompanyCard({
  initials,
  company,
  category,
  note,
  score,
  tags,
  featured = false
}: CompanyCardProps) {
  return (
    <article className={`group rounded-2xl border p-4 transition duration-300 hover:-translate-y-1 hover:shadow-lg ${featured ? "border-neutral-300 bg-neutral-100 shadow-[0_15px_35px_-25px_rgba(0,0,0,.15)]" : "border-neutral-200 bg-white"}`}>
      <div className="flex items-start justify-between">
        <span className="grid size-10 place-items-center rounded-xl bg-white text-sm font-semibold text-neutral-800">{initials}</span>
        <span className="inline-flex items-center gap-1 rounded-full bg-white px-2 py-1 text-[10px] text-neutral-600">
          <span className="font-semibold">{score}</span> fit
        </span>
      </div>
      <p className="mt-4 text-[10px] text-neutral-500">{category}</p>
      <h3 className="mt-1 font-display text-base font-semibold tracking-tight">{company}</h3>
      <p className="mt-2 min-h-10 text-xs leading-5 text-neutral-500">{note}</p>
      <div className="mt-4 flex flex-wrap gap-1.5">
        {tags.map((tag) => (
          <span key={tag} className="rounded-full bg-white px-2 py-1 text-[9px] text-neutral-600">{tag}</span>
        ))}
      </div>
    </article>
  );
}
