import { EditorStep } from "@/components/editor/steps";

/**
 * One step of the site editor. The site lives in the layout above, which also
 * knows the step from the URL, so this page reads no params of its own.
 */
export default function StepPage() {
  return <EditorStep />;
}
