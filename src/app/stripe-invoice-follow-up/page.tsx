import { SolutionPage, solutionMetadata } from "@/components/marketing/solution-page";

const slug = "stripe-invoice-follow-up";
export const metadata = solutionMetadata(slug);

export default function Page() {
  return <SolutionPage slug={slug} />;
}
