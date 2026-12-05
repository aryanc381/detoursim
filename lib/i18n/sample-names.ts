import { type Language, allVersions, translate } from "./languages";

/**
 * The sample's own names. Shown in the page's language; a name the user
 * changed is left alone, since only text that is the sample's, in any
 * language, is swapped.
 */
const SAMPLE_TEXTS = [
  "University Chowk (sample)",
  "Ganeshkhind Road at University Chowk",
  "Shivajinagar",
  "Aundh / Baner",
  "Pashan Road",
  "Senapati Bapat Road",
  "Phase 1: one lane closed, daytime",
  "Phase 1: one lane closed, night",
  "Phase 1: daytime + truck ban",
  "Via University Road",
];

/** A name in a language, if it is one of the sample's; else as it is. */
export function sampleName(text: string, language: Language): string {
  const english = SAMPLE_TEXTS.find((one) => allVersions(one).includes(text));
  return english ? translate(language, english) : text;
}
