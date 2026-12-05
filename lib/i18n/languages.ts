// The languages the app is offered in, as AdaTwin does it: English text is
// its own key, and each language maps it to a translation. To add one: list
// it here, put its translations in translations/, and add it to TABLES.

import { HINDI } from "./translations/hindi";
import { MARATHI } from "./translations/marathi";

export const LANGUAGES = [
  { code: "en", label: "English", short: "EN", gemini: "English" },
  { code: "hi", label: "हिन्दी", short: "हिं", gemini: "Hindi, in Devanagari script" },
  { code: "mr", label: "मराठी", short: "मरा", gemini: "Marathi, in Devanagari script" },
] as const;

export type Language = (typeof LANGUAGES)[number]["code"];

export const isLanguage = (value: unknown): value is Language =>
  LANGUAGES.some(({ code }) => code === value);

/** The English text to its translation. */
export type Translations = Record<string, string>;

const TABLES: Record<Language, Translations> = { en: {}, hi: HINDI, mr: MARATHI };

export type Values = Record<string, string | number | boolean | null | undefined>;

/**
 * The text in a language, or the English where there is no translation yet.
 * `{name}` in it is filled from `values`, so a translation can put the values
 * where its grammar wants them.
 */
export function translate(language: Language, text: string, values?: Values): string {
  const template = TABLES[language][text] ?? text;
  if (!values) return template;
  return template.replace(/\{(\w+)\}/g, (match, key: string) =>
    key in values ? (values[key] === false || values[key] == null ? "" : String(values[key])) : match,
  );
}

/** Every language's version of an English text, for spotting it in any of them. */
export const allVersions = (text: string) => LANGUAGES.map(({ code }) => translate(code, text));
