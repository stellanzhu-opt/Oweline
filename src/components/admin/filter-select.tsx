"use client";

import { useRouter, useSearchParams } from "next/navigation";

export function FilterSelect({
  name,
  label,
  options,
  current,
  allLabel = "All",
}: {
  name: string;
  label: string;
  options: { value: string; label: string }[];
  current?: string;
  allLabel?: string;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const onChange = (value: string) => {
    const next = new URLSearchParams(searchParams.toString());
    if (value) next.set(name, value);
    else next.delete(name);
    next.delete("page");
    router.push(`/admin?${next.toString()}`);
  };
  return (
    <div className="flex flex-col gap-1">
      <label className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{label}</label>
      <select
        value={current ?? ""}
        onChange={(event) => onChange(event.target.value)}
        className="h-8 rounded-md border border-input bg-background px-2 text-xs"
      >
        <option value="">{allLabel}</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>{option.label}</option>
        ))}
      </select>
    </div>
  );
}
