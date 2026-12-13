import { SolutionPage, solutionMetadata } from "@/components/marketing/solution-page";

const slug = "stripe-payment-reconciliation";
export const metadata = solutionMetadata(slug);

export default function Page() {
  return <SolutionPage slug={slug} />;
}
