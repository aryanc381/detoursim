import { SiteEditor } from "@/components/site-editor";
import { blankPlan } from "@/lib/sample";

export default function NewSitePage() {
  return <SiteEditor initialName="New site" initialPlan={blankPlan()} />;
}
