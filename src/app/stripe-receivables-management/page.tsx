import { SolutionPage, solutionMetadata } from "@/components/marketing/solution-page";

const slug = "stripe-receivables-management";
export const metadata = solutionMetadata(slug);

export default function Page() {
  return <SolutionPage slug={slug} />;
}
