/**
 * Crawler names (robots.txt user-agent tokens), grouped by what the crawler is for.
 *
 * The grouping is this package's reading of what each operator has published about its crawlers.
 * Operators add, rename and repurpose crawlers, so check a name against the operator's own page
 * before you depend on it. For a much longer list that is kept up to date, see
 * https://github.com/ai-robots-txt/ai.robots.txt (MIT). No data is copied from that project.
 */

/** Classic search engines. */
export const SEARCH_CRAWLERS = ["Googlebot", "Bingbot", "DuckDuckBot", "Applebot"] as const;

/** Crawlers that build the index behind an AI search or answer product. Blocking them removes you from those answers. */
export const AI_SEARCH_CRAWLERS = ["OAI-SearchBot", "Claude-SearchBot", "PerplexityBot", "DuckAssistBot"] as const;

/** Fetchers that open a page because a person asked an assistant about it. */
export const AI_USER_AGENTS = ["ChatGPT-User", "Claude-User", "Perplexity-User", "MistralAI-User"] as const;

/**
 * Crawlers and control tokens tied to collecting data for model training.
 * `Google-Extended` and `Applebot-Extended` are not crawlers: they are tokens that tell Google and
 * Apple how content their normal crawlers fetched may be used.
 */
export const AI_TRAINING_CRAWLERS = [
  "GPTBot",
  "ClaudeBot",
  "Google-Extended",
  "Applebot-Extended",
  "CCBot",
  "meta-externalagent",
  "Amazonbot",
] as const;

/** Every AI-related name above. */
export const AI_CRAWLERS = [...AI_SEARCH_CRAWLERS, ...AI_USER_AGENTS, ...AI_TRAINING_CRAWLERS] as const;
