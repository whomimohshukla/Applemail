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
    <article className="group rounded-xl border border-neutral-200 bg-white p-6 transition duration-300 hover:-translate-y-1 hover:border-neutral-300 hover:shadow-[0_18px_48px_-38px_rgba(0,0,0,.24)]">
      <span className="inline-flex size-8 items-center justify-center rounded-lg bg-neutral-100 font-display text-xs font-semibold text-neutral-600">{number}</span>
      <h3 className="mt-6 font-display text-lg font-semibold tracking-[-.035em]">{title}</h3>
      <p className="mt-2 text-sm leading-6 text-neutral-600">{description}</p>
      <p className="mt-4 border-t border-neutral-100 pt-4 text-xs leading-5 text-neutral-500">{detail}</p>
      <div className="mt-5 flex size-8 items-center justify-center rounded-lg border border-neutral-200 text-neutral-500 transition group-hover:border-neutral-700 group-hover:bg-neutral-700 group-hover:text-white"><ArrowUpRight /></div>
    </article>
  );
}
