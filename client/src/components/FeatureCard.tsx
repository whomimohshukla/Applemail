import { ArrowUpRight } from "./Icons.js";

export function FeatureCard({
  number,
  title,
  description,
  detail
}: {
  number: string;
  title: string;
  description: string;
  detail: string;
}) {
  return (
    <article className="card-glow group relative overflow-hidden p-6 animate-in">
      <div className="flex items-center justify-between">
        <span className="inline-flex size-9 items-center justify-center rounded-xl bg-sky-100 font-mono text-[10px] font-semibold text-sky-700 transition group-hover:bg-indigo-700 group-hover:text-white">
          {number}
        </span>
        <span className="h-px w-12 bg-sky-300 transition-all duration-300 group-hover:w-16" />
      </div>
      <h3 className="mt-7 font-display text-lg font-semibold tracking-[-.035em] text-neutral-900">{title}</h3>
      <p className="mt-2 text-sm leading-6 text-neutral-600">{description}</p>
      <p className="mt-5 border-t border-slate-100 pt-4 text-xs leading-5 text-neutral-500">{detail}</p>
      <div className="mt-5 flex size-8 items-center justify-center rounded-lg bg-slate-50 text-neutral-500 transition group-hover:bg-indigo-700 group-hover:text-white">
        <ArrowUpRight />
      </div>
    </article>
  );
}
