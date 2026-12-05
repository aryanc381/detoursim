import { SiteEditor } from "@/components/site-editor";
import { SAMPLE_NAME, SAMPLE_PHOTO, SAMPLE_PLAN } from "@/lib/sample";

export default function SamplePage() {
  return (
    <SiteEditor initialName={SAMPLE_NAME} initialPlan={SAMPLE_PLAN} samplePhoto={SAMPLE_PHOTO} sample />
  );
}
