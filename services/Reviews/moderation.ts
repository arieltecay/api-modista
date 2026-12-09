import type { ReviewFlag } from './types.js';

/** Word starts that are insults in any form (puto, putos, putear…). Checked as prefixes of each word. */
const INSULT_STEMS = ['put', 'mierd', 'pelotud', 'pendej', 'estaf', 'conchud', 'hijueput', 'imbecil', 'idiot', 'estupid', 'mogolic'];

/**
 * Whole words only: as prefixes they would hit sewing words and surnames
 * (forro/forrar, García, vergüenza, cultura, chorrito).
 */
const INSULT_WORDS = new Set([
  'hdp', 'ctm', 'lpm', 'lpqtp', 'lpmqtp', 'boludo', 'boluda', 'boludos', 'boludas', 'garca', 'garcas', 'culo', 'culos',
  'orto', 'choto', 'chota', 'tarado', 'tarada', 'tarados', 'trolo', 'trola', 'sorete', 'chanta', 'chantas', 'ladron',
  'ladrona', 'ladrones', 'chorro', 'chorra', 'chorros', 'basura', 'cagada', 'cagaron', 'verga', 'pija', 'poronga',
]);

/** Digits and symbols used to dodge filters ("p3l0tud0"). */
const LOOKALIKES: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', $: 's' };

/** Lowercase domains only: "curso.Me encantó" (a missing space on a phone) is not a link. */
const LINK = /(https?:\/\/|www\.)|\b[a-z0-9-]{2,}\.(com|net|org|ar|io|info|xyz|ly)\b/;
/** 10+ digits (Argentine mobile with area code); years ("2024-2025") and prices stay below. */
const PHONE = /(?:\d[\s.-]?){10,}/;
/** No `\S+` around the `@`: that form backtracks for seconds on a comment full of `@`. */
const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/;

const words = (text: string): string[] =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[0134578@$]/g, (char) => LOOKALIKES[char] ?? char)
    .split(/[^a-z]+/)
    .filter(Boolean);

const hasInsult = (text: string): boolean =>
  words(text).some((word) => INSULT_WORDS.has(word) || INSULT_STEMS.some((stem) => word.startsWith(stem)));

/**
 * Warnings for the moderator, in a fixed order. They only mark the review in the admin:
 * every review waits for a person to approve it anyway.
 */
export const moderationFlags = (text: string): ReviewFlag[] => {
  const flags: ReviewFlag[] = [];
  if (hasInsult(text)) flags.push('profanity');
  if (LINK.test(text)) flags.push('link');
  if (PHONE.test(text) || EMAIL.test(text)) flags.push('contact');
  return flags;
};
