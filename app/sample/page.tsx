import { SiteEditor } from "@/components/site-editor";
import { SAMPLE_NAME, SAMPLE_PLAN } from "@/lib/sample";

export default function SamplePage() {
  return <SiteEditor initialName={SAMPLE_NAME} initialPlan={SAMPLE_PLAN} sample />;
}
