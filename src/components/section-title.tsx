import { cn } from "@/lib/utils";

export function SectionTitle({
  eyebrow,
  title,
  description,
  align = "center",
  className,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  align?: "left" | "center";
  className?: string;
}) {
  return (
    <div className={cn("max-w-3xl", align === "center" ? "mx-auto text-center" : "text-left", className)}>
      {eyebrow && <p className="mb-3 text-xs font-bold uppercase tracking-[0.2em] text-primary">{eyebrow}</p>}
      <h2 className="text-balance text-3xl font-bold tracking-[-0.025em] text-foreground md:text-4xl lg:text-[2.75rem] lg:leading-[1.12]">{title}</h2>
      {description && <p className={cn("mt-4 text-pretty text-base leading-7 text-muted-foreground md:text-lg", align === "center" && "mx-auto max-w-2xl")}>{description}</p>}
    </div>
  );
}
