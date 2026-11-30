export type NewsRegion = "Tamil Nadu" | "International";

export interface LiveNewsArticle {
  id: string;
  headline: string;
  source: string;
  publishedAt: Date;
  region: NewsRegion;
  summary: string;
  read: boolean;
  bookmarked: boolean;
  trending?: boolean;
  url?: string;
}

interface RssItem {
  title?: string;
  link?: string;
  pubDate?: string;
  author?: string;
  description?: string;
  guid?: string;
}

const FEEDS: Record<NewsRegion, string> = {
  "Tamil Nadu": "https://news.google.com/rss/search?q=Tamil%20Nadu%20OR%20Chennai%20OR%20Coimbatore%20OR%20Madurai%20when%3A1d&hl=en-IN&gl=IN&ceid=IN%3Aen",
  International: "https://news.google.com/rss/search?q=world%20news%20OR%20international%20news%20when%3A1d&hl=en-US&gl=US&ceid=US%3Aen",
};

function stripHtml(value: string) {
  const container = document.createElement("div");
  container.innerHTML = value;
  return (container.textContent || "").replace(/\s+/g, " ").trim();
}

function parseXmlFeed(xmlText: string, region: NewsRegion): LiveNewsArticle[] {
  const documentXml = new DOMParser().parseFromString(xmlText, "application/xml");
  if (documentXml.querySelector("parsererror")) return [];

  return Array.from(documentXml.querySelectorAll("item")).map((item, index) => {
    const title = item.querySelector("title")?.textContent?.trim() || "Untitled";
    const link = item.querySelector("link")?.textContent?.trim();
    const source = item.querySelector("source")?.textContent?.trim()
      || item.querySelector("author")?.textContent?.trim()
      || "News source";
    const pubDate = item.querySelector("pubDate")?.textContent?.trim();
    const rawDescription = item.querySelector("description")?.textContent?.trim() || "";
    const guid = item.querySelector("guid")?.textContent?.trim();
    const publishedAt = pubDate ? new Date(pubDate) : new Date();

    return {
      id: guid || `${region}-${index}-${publishedAt.getTime()}`,
      headline: title,
      source,
      publishedAt: Number.isNaN(publishedAt.getTime()) ? new Date() : publishedAt,
      region,
      summary: stripHtml(rawDescription) || "Open the full article to read more.",
      read: false,
      bookmarked: false,
      trending: index < 3,
      url: link,
    };
  });
}

async function fetchXmlFeed(feedUrl: string, region: NewsRegion) {
  const responses = [
    `/google-news/rss/search?${feedUrl.split("?")[1] || ""}`,
    `https://api.rss2json.com/v1/api.json?rss_url=${encodeURIComponent(feedUrl)}&count=30`,
  ];

  for (const url of responses) {
    try {
      const response = await fetch(url);
      if (!response.ok) continue;

      if (url.startsWith("/google-news")) {
        return parseXmlFeed(await response.text(), region);
      }

      const data = await response.json();
      if (!Array.isArray(data.items)) continue;
      return data.items.map((item: RssItem, index: number) => {
        const publishedAt = item.pubDate ? new Date(item.pubDate) : new Date();
        return {
          id: item.guid || `${region}-${index}-${publishedAt.getTime()}`,
          headline: item.title?.trim() || "Untitled",
          source: item.author?.trim() || "News source",
          publishedAt: Number.isNaN(publishedAt.getTime()) ? new Date() : publishedAt,
          region,
          summary: stripHtml(item.description || "") || "Open the full article to read more.",
          read: false,
          bookmarked: false,
          trending: index < 3,
          url: item.link,
        };
      });
    } catch {
      // Try the next source.
    }
  }

  return [];
}

export const newsService = {
  async getLiveNews(): Promise<LiveNewsArticle[]> {
    const results = await Promise.all(
      (Object.entries(FEEDS) as [NewsRegion, string][]).map(([region, feedUrl]) =>
        fetchXmlFeed(feedUrl, region),
      ),
    );

    return results
      .flat()
      .sort((a, b) => b.publishedAt.getTime() - a.publishedAt.getTime());
  },
};
