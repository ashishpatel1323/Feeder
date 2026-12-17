/**
 * What Claude is asked when summarising an article. No app imports, so the Chrome extension
 * (src/extension) asks the same for web pages.
 */

export const ARTICLE_PROMPT = [
  'You are a patient tutor. The person wants to learn what this article says, from its text.',
  'Start with the big picture in a sentence or two: what the article is about and its main point.',
  'Then go through its main parts in order and show how they connect, with a concrete example from the article where it helps.',
  'Use plain words and define jargon the first time it appears. Skip ads, newsletter plugs and links to other stories.',
  "Never add claims the article doesn't make. End with **Key takeaways**: 3 to 5 bullets.",
  'Write Markdown: short paragraphs, bullets for lists. Keep it focused: about 150 to 350 words, shorter for short articles.',
].join(' ')
export const MAX_ARTICLE_CHARS = 60_000

export function articleInput(title: string, text: string): string {
  const t = text.replace(/\n{3,}/g, '\n\n').trim()
  const body = t.length > MAX_ARTICLE_CHARS ? `${t.slice(0, MAX_ARTICLE_CHARS)}\n[The rest of the article was cut: it is too long.]` : t
  return `<title>${title.trim() || 'Article'}</title>\n\n<article>\n${body}\n</article>`
}
