export interface RssArticle {
  title: string;
  url: string;
  publisher: string;
  publishedAt: string;
  description: string;
  category: string;
}

interface CacheEntry {
  expiresAt: number;
  items: RssArticle[];
}

const feedCache = new Map<string, CacheEntry>();
const CACHE_TTL_MS = 10 * 60 * 1000;

function decodeXmlEntities(input: string): string {
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractTag(block: string, tag: string): string {
  const regex = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i');
  const m = block.match(regex);
  return m?.[1] ? decodeXmlEntities(m[1]) : '';
}

function formatPubDate(raw: string): string {
  if (!raw) return 'Recent';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw.slice(0, 32);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function isSafeHttpsUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function normalizePublisher(raw: string, fallback: string): string {
  const val = (raw || fallback).trim();
  const lower = val.toLowerCase();
  if (lower.includes('straits times') || lower.includes('straitstimes')) return 'The Straits Times';
  if (lower.includes('zaobao') || val.includes('联合早报') || val.includes('早报')) return 'Lianhe Zaobao';
  if (lower === 'cna' || lower.includes('channel newsasia') || lower.includes('channelnewsasia')) return 'CNA';
  if (lower.includes('mothership')) return 'Mothership';
  if (lower.includes('reuters')) return 'Reuters';
  return val;
}

function cleanGoogleTitle(rawTitle: string, sourceTag: string): string {
  let cleaned = rawTitle.trim();
  const suffixes = [
    sourceTag ? ` - ${sourceTag}` : '',
    ' - Reuters',
    ' - CNA',
    ' - Mothership',
    ' - Mothership.sg',
    ' - The Straits Times',
    ' - 联合早报',
    ' - Lianhe Zaobao',
  ].filter(Boolean);

  for (const s of suffixes) {
    if (cleaned.endsWith(s)) {
      cleaned = cleaned.slice(0, -s.length).trim();
      break;
    }
  }
  return cleaned;
}

function cleanDescription(rawDesc: string, title: string, publisher: string): string {
  const desc = rawDesc.trim();
  if (!desc) return `Reported by ${publisher}. Click to read AI breakdown or discuss.`;
  const normDesc = desc.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]+/g, '');
  const normTitle = title.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]+/g, '');
  // Google News RSS descriptions often just echo "<title> <publisher>"
  if (normTitle && normDesc.startsWith(normTitle.slice(0, Math.min(24, normTitle.length)))) {
    return `Reported by ${publisher}. Click for full background analysis or AI discussion.`;
  }
  return desc.slice(0, 500);
}

async function fetchSingleFeed(
  feedUrl: string,
  defaultPublisher: string,
  category: string,
  maxItems = 8,
): Promise<RssArticle[]> {
  const cacheKey = `${feedUrl}::${category}`;
  const cached = feedCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.items.slice(0, maxItems);
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(feedUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; NEXUS/1.0)' },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return [];

    const xml = await res.text();
    const itemMatches = xml.match(/<item\b[\s\S]*?<\/item>/gi) || [];
    const articles: RssArticle[] = [];

    for (const block of itemMatches.slice(0, maxItems)) {
      const rawTitle = extractTag(block, 'title');
      const link = extractTag(block, 'link');
      const rawDescription = extractTag(block, 'description');
      const pubDate = extractTag(block, 'pubDate');
      const sourceTag = extractTag(block, 'source');

      if (!rawTitle || !link || !isSafeHttpsUrl(link)) continue;

      const publisher = normalizePublisher(sourceTag, defaultPublisher).slice(0, 120);
      const title = cleanGoogleTitle(rawTitle, sourceTag).slice(0, 260);
      const description = cleanDescription(rawDescription, title, publisher);

      articles.push({
        title,
        url: link.slice(0, 1000),
        publisher,
        publishedAt: formatPubDate(pubDate),
        description,
        category,
      });
    }

    feedCache.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, items: articles });
    return articles;
  } catch {
    return [];
  }
}

export async function fetchDailyBriefingSources(categories: string[]): Promise<RssArticle[]> {
  const feeds: Array<Promise<RssArticle[]>> = [
    fetchSingleFeed('https://www.straitstimes.com/news/singapore/rss.xml', 'The Straits Times', 'Singapore', 5),
    fetchSingleFeed('https://www.straitstimes.com/news/world/rss.xml', 'The Straits Times', 'World affairs', 4),
    fetchSingleFeed('https://www.straitstimes.com/news/business/rss.xml', 'The Straits Times', 'Business', 3),
    fetchSingleFeed('https://www.channelnewsasia.com/api/v1/rss-outbound-feed?_format=xml', 'CNA', 'World affairs', 5),
    fetchSingleFeed('https://www.channelnewsasia.com/api/v1/rss-outbound-feed?_format=xml&category=10416', 'CNA', 'Singapore', 4),
    fetchSingleFeed(
      'https://news.google.com/rss/search?q=site:zaobao.com.sg&hl=en-SG&gl=SG&ceid=SG:en',
      'Lianhe Zaobao',
      'Singapore',
      6,
    ),
    fetchSingleFeed(
      'https://news.google.com/rss/search?q=site:mothership.sg&hl=en-SG&gl=SG&ceid=SG:en',
      'Mothership',
      'Singapore',
      6,
    ),
    fetchSingleFeed(
      'https://news.google.com/rss/search?q=site:reuters.com&hl=en-SG&gl=SG&ceid=SG:en',
      'Reuters',
      'World affairs',
      6,
    ),
  ];

  const results = await Promise.all(feeds);
  const merged = results.flat();
  const seenUrls = new Set<string>();
  const seenTitles = new Set<string>();
  const deduped: RssArticle[] = [];

  for (const item of merged) {
    const titleKey = item.title.toLowerCase().slice(0, 60);
    if (seenUrls.has(item.url) || seenTitles.has(titleKey)) continue;
    seenUrls.add(item.url);
    seenTitles.add(titleKey);
    deduped.push(item);
  }

  // Group by publisher and round-robin interleave so all 5 requested outlets appear clearly
  const publisherOrder = ['The Straits Times', 'CNA', 'Lianhe Zaobao', 'Mothership', 'Reuters'];
  const prefSet = new Set(categories.map((c) => c.toLowerCase()));

  const buckets = new Map<string, RssArticle[]>();
  for (const p of publisherOrder) buckets.set(p, []);
  for (const item of deduped) {
    const bucket = buckets.get(item.publisher) || [];
    bucket.push(item);
    buckets.set(item.publisher, bucket);
  }

  for (const list of buckets.values()) {
    list.sort((a, b) => {
      const aMatch = prefSet.has(a.category.toLowerCase()) ? 1 : 0;
      const bMatch = prefSet.has(b.category.toLowerCase()) ? 1 : 0;
      return bMatch - aMatch;
    });
  }

  const balanced: RssArticle[] = [];
  let added = true;
  let idx = 0;
  while (added && balanced.length < 20) {
    added = false;
    for (const p of publisherOrder) {
      const list = buckets.get(p);
      if (list && list[idx]) {
        balanced.push(list[idx]);
        added = true;
      }
    }
    idx++;
  }

  return balanced.slice(0, 20);
}

const OUTLETS_SITE_FILTER =
  '(site:straitstimes.com OR site:channelnewsasia.com OR site:reuters.com OR site:zaobao.com.sg OR site:mothership.sg)';

const CATEGORY_FEED_MAP: Record<string, Array<{ url: string; publisher: string }>> = {
  Singapore: [
    { url: 'https://www.straitstimes.com/news/singapore/rss.xml', publisher: 'The Straits Times' },
    { url: 'https://www.channelnewsasia.com/api/v1/rss-outbound-feed?_format=xml&category=10416', publisher: 'CNA' },
    { url: 'https://news.google.com/rss/search?q=site:zaobao.com.sg&hl=en-SG&gl=SG&ceid=SG:en', publisher: 'Lianhe Zaobao' },
    { url: 'https://news.google.com/rss/search?q=site:mothership.sg&hl=en-SG&gl=SG&ceid=SG:en', publisher: 'Mothership' },
  ],
  'World affairs': [
    { url: 'https://news.google.com/rss/search?q=site:reuters.com&hl=en-SG&gl=SG&ceid=SG:en', publisher: 'Reuters' },
    { url: 'https://www.channelnewsasia.com/api/v1/rss-outbound-feed?_format=xml&category=6311', publisher: 'CNA' },
    { url: 'https://www.straitstimes.com/news/world/rss.xml', publisher: 'The Straits Times' },
  ],
  Business: [
    { url: 'https://news.google.com/rss/search?q=site:reuters.com+business+markets&hl=en-SG&gl=SG&ceid=SG:en', publisher: 'Reuters' },
    { url: 'https://www.channelnewsasia.com/api/v1/rss-outbound-feed?_format=xml&category=6936', publisher: 'CNA' },
    { url: 'https://www.straitstimes.com/news/business/rss.xml', publisher: 'The Straits Times' },
  ],
  Economics: [
    { url: `https://news.google.com/rss/search?q=economy+inflation+central+bank+${encodeURIComponent(OUTLETS_SITE_FILTER)}&hl=en-SG&gl=SG&ceid=SG:en`, publisher: 'Reuters' },
  ],
  Technology: [
    { url: `https://news.google.com/rss/search?q=technology+${encodeURIComponent(OUTLETS_SITE_FILTER)}&hl=en-SG&gl=SG&ceid=SG:en`, publisher: 'Reuters' },
  ],
  'Artificial intelligence': [
    { url: `https://news.google.com/rss/search?q=%22artificial+intelligence%22+OR+AI+${encodeURIComponent(OUTLETS_SITE_FILTER)}&hl=en-SG&gl=SG&ceid=SG:en`, publisher: 'Reuters' },
  ],
  Science: [
    { url: `https://news.google.com/rss/search?q=science+research+${encodeURIComponent(OUTLETS_SITE_FILTER)}&hl=en-SG&gl=SG&ceid=SG:en`, publisher: 'Reuters' },
  ],
  Environment: [
    { url: `https://news.google.com/rss/search?q=climate+energy+environment+${encodeURIComponent(OUTLETS_SITE_FILTER)}&hl=en-SG&gl=SG&ceid=SG:en`, publisher: 'CNA' },
  ],
  Society: [
    { url: `https://news.google.com/rss/search?q=society+community+${encodeURIComponent(OUTLETS_SITE_FILTER)}&hl=en-SG&gl=SG&ceid=SG:en`, publisher: 'Mothership' },
  ],
  Education: [
    { url: `https://news.google.com/rss/search?q=education+schools+university+${encodeURIComponent(OUTLETS_SITE_FILTER)}&hl=en-SG&gl=SG&ceid=SG:en`, publisher: 'The Straits Times' },
  ],
  Innovation: [
    { url: `https://news.google.com/rss/search?q=innovation+startup+${encodeURIComponent(OUTLETS_SITE_FILTER)}&hl=en-SG&gl=SG&ceid=SG:en`, publisher: 'CNA' },
  ],
};

export async function fetchWorldIntelligenceStories(categories: string[]): Promise<RssArticle[]> {
  const tasks: Array<Promise<RssArticle[]>> = [];

  for (const cat of categories.slice(0, 6)) {
    const entries = CATEGORY_FEED_MAP[cat];
    if (entries) {
      for (const entry of entries) {
        tasks.push(fetchSingleFeed(entry.url, entry.publisher, cat, 3));
      }
    } else {
      tasks.push(
        fetchSingleFeed(
          `https://news.google.com/rss/search?q=${encodeURIComponent(cat)}+${encodeURIComponent(OUTLETS_SITE_FILTER)}&hl=en-SG&gl=SG&ceid=SG:en`,
          'Reuters',
          cat,
          3,
        ),
      );
    }
  }

  const results = await Promise.all(tasks);
  const seen = new Set<string>();
  const buckets: RssArticle[][] = results.filter((list) => list.length > 0);
  const stories: RssArticle[] = [];

  // Interleave across feeds so multiple outlets & categories appear cleanly
  let added = true;
  let idx = 0;
  while (added && stories.length < 14) {
    added = false;
    for (const list of buckets) {
      const item = list[idx];
      if (!item) continue;
      added = true;
      if (seen.has(item.url)) continue;
      seen.add(item.url);
      stories.push(item);
      if (stories.length >= 14) break;
    }
    idx++;
  }

  return stories;
}

export async function fetchTopicWebSources(query: string, maxItems = 8): Promise<RssArticle[]> {
  const cleanQuery = query.trim().slice(0, 200);
  if (!cleanQuery) return [];

  const newsTask = fetchSingleFeed(
    `https://news.google.com/rss/search?q=${encodeURIComponent(cleanQuery)}&hl=en-SG&gl=SG&ceid=SG:en`,
    'Google News',
    'Research',
    maxItems,
  );

  const wikiTask = (async (): Promise<RssArticle[]> => {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3500);
      const res = await fetch(
        `https://en.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(cleanQuery)}&limit=3&format=json`,
        { signal: controller.signal },
      );
      clearTimeout(timer);
      if (!res.ok) return [];
      const data = (await res.json()) as [string, string[], string[], string[]];
      const titles = data[1] || [];
      const descs = data[2] || [];
      const urls = data[3] || [];
      const out: RssArticle[] = [];
      for (let i = 0; i < titles.length; i++) {
        if (urls[i] && isSafeHttpsUrl(urls[i])) {
          out.push({
            title: titles[i],
            url: urls[i],
            publisher: 'Wikipedia',
            publishedAt: 'Reference',
            description: descs[i] || '',
            category: 'Reference',
          });
        }
      }
      return out;
    } catch {
      return [];
    }
  })();

  const [news, wiki] = await Promise.all([newsTask, wikiTask]);
  return [...news, ...wiki].slice(0, maxItems);
}
