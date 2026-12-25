// Finds the owner's own offerings and answers by plain word matching. Results are the
// owner's words, unchanged, so the assistant can quote them.

import { priceText } from "./business.js";

const STOP = new Set("a an and are at be can do does for from have how i in is it me my of on or the to we what when where which who with you your".split(" "));

/**
 * Lower-case words of a text, without accents, punctuation or common little words.
 *
 * :param text: Any text.
 * :return: The words.
 */
export function words(text) {
  return String(text ?? "")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().split(/[^a-z0-9]+/)
    .filter((w) => w && !STOP.has(w));
}

const stemOf = (w) => (w.length > 3 ? w.replace(/s$/, "") : w);

/**
 * Whether a searched word is among some words: the same word, its plural or singular
 * ("keys" finds "key"), or, for words of 4 letters or more, the start of a longer word
 * ("vega" finds "vegan"). Short words must match whole, so "car" does not find "card".
 *
 * :param word: One word from words().
 * :param candidates: Words from words().
 * :return: True when it matches.
 */
export function matches(word, candidates) {
  const stem = stemOf(word);
  return candidates.some((c) => c === word || stemOf(c) === stem || (word.length >= 4 && c.startsWith(word)));
}

/**
 * Every tag used on the shop's offerings, most used first.
 *
 * :param business: A checked business.
 * :return: The tags.
 */
export function allTags(business) {
  const counts = new Map();
  for (const item of business.offerings ?? []) for (const tag of item.tags ?? []) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([tag]) => tag);
}

/**
 * Search the offerings.
 *
 * :param business: A checked business.
 * :param query: Words to look for in the name, description and tags; empty for all.
 * :param tag: Only items with this tag.
 * :param maxPrice: Only items at or under this price.
 * :return: {ok, count, items: [{name, description, price, tags}], tags}
 */
export function searchOfferings(business, { query = "", tag = "", maxPrice } = {}) {
  const wanted = words(query);
  const found = [];
  (business.offerings ?? []).forEach((item, index) => {
    if (tag && !(item.tags ?? []).includes(tag)) return;
    if (maxPrice !== undefined && (item.price === undefined || item.price > maxPrice)) return;
    const haystack = [...words(item.name), ...words(item.description), ...(item.tags ?? []).flatMap((t) => t.split("-"))];
    const score = wanted.filter((w) => matches(w, haystack)).length;
    if (wanted.length && score === 0) return;
    found.push({ index, score, item });
  });
  found.sort((a, b) => b.score - a.score || a.index - b.index);
  return {
    ok: true,
    count: found.length,
    items: found.map(({ item }) => ({
      name: item.name,
      ...(item.description ? { description: item.description } : {}),
      ...(item.price !== undefined ? { price: priceText(business, item) } : {}),
      tags: item.tags ?? [],
    })),
    tags: allTags(business),
  };
}

/**
 * The owner's answers that best fit a question.
 *
 * :param business: A checked business.
 * :param question: The visitor's question; empty for every answer.
 * :param limit: How many to return.
 * :return: {ok, answers: [{question, answer}], all_questions}
 */
export function findAnswers(business, question = "", limit = 3) {
  const faqs = business.faqs ?? [];
  const wanted = words(question);
  let picked = faqs.map((f, index) => ({ f, index, score: 0 }));
  if (wanted.length) {
    picked = picked
      .map((p) => {
        const haystack = [...words(p.f.q), ...words(p.f.a)];
        const inQuestion = wanted.filter((w) => matches(w, words(p.f.q))).length;
        return { ...p, score: inQuestion * 2 + wanted.filter((w) => matches(w, haystack)).length };
      })
      .filter((p) => p.score > 0)
      .sort((a, b) => b.score - a.score || a.index - b.index)
      .slice(0, limit);
  }
  return {
    ok: true,
    answers: picked.map(({ f }) => ({ question: f.q, answer: f.a })),
    all_questions: faqs.map((f) => f.q),
  };
}
