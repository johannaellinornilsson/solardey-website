// Cloudflare Pages Function — returns the videos of a YouTube playlist as JSON.
//
// Source 1: the YouTube Data API (playlistItems.list), used when the Pages
//           project has a YOUTUBE_API_KEY secret. It is up to date within
//           minutes of an upload.
// Source 2: the public videos.xml RSS feed, used when there is no key or the
//           API call fails. YouTube's RSS feeds can lag by days or answer 503
//           for long stretches, which is why the API is tried first.
//
// Route:    GET /api/episodes?playlist=PLxxxxxxxx
// Response: { "status": "ok", "source": "api" | "rss", "items": [ { title, link, pubDate }, ... ] }
//           newest first; link is https://www.youtube.com/watch?v=VIDEO_ID
//
// The item shape matches what rss2json used to return, so the page scripts
// (index.html, sv/index.html, podcast.html, connect.html, js/main.js) need no change.

const DEFAULT_PLAYLIST = 'PLt2q5BNHsCB4CUvbBRu5D5ythhycwFcvO';
const MAX_ITEMS = 15;          // what the RSS feed returns
const CACHE_SECONDS = 900;     // 15 min at Cloudflare's edge, per upstream URL

export async function onRequest(context) {
  const url = new URL(context.request.url);
  const playlist = url.searchParams.get('playlist') || DEFAULT_PLAYLIST;

  // Restrict to YouTube-style IDs so this can't be used as an open proxy.
  if (!/^[A-Za-z0-9_-]{10,64}$/.test(playlist)) {
    return json({ status: 'error', items: [] }, 400);
  }

  const key = context.env && context.env.YOUTUBE_API_KEY;
  if (key) {
    const items = await fromApi(playlist, key);
    if (items) return json({ status: 'ok', source: 'api', items });
  }

  const items = await fromRss(playlist);
  if (items) return json({ status: 'ok', source: 'rss', items });
  return json({ status: 'error', items: [] }, 502);
}

// ── YouTube Data API v3 ── playlistItems.list costs 1 quota unit per call
// (10,000 a day by default); the edge cache keeps us far below that.
async function fromApi(playlist, key) {
  const api = 'https://www.googleapis.com/youtube/v3/playlistItems'
    + '?part=snippet,contentDetails&maxResults=50'
    + '&playlistId=' + encodeURIComponent(playlist)
    + '&key=' + encodeURIComponent(key);
  try {
    const res = await fetch(api, { cf: { cacheTtl: CACHE_SECONDS, cacheEverything: true } });
    if (!res.ok) {
      console.log('YouTube API error ' + res.status + ' for ' + playlist);
      return null;
    }
    const data = await res.json();
    const items = (data.items || [])
      .map(it => {
        const vid = it.contentDetails && it.contentDetails.videoId;
        // videoPublishedAt is missing for private, deleted and not-yet-public videos.
        const pub = it.contentDetails && it.contentDetails.videoPublishedAt;
        const title = it.snippet && it.snippet.title;
        if (!vid || !pub || !title) return null;
        return { title, link: 'https://www.youtube.com/watch?v=' + vid, pubDate: pub };
      })
      .filter(Boolean)
      // Pages show items[0] as "latest", so order by publish date, not playlist position.
      .sort((a, b) => new Date(b.pubDate) - new Date(a.pubDate))
      .slice(0, MAX_ITEMS);
    return items;
  } catch (e) {
    console.log('YouTube API request failed: ' + e);
    return null;
  }
}

// ── RSS fallback ──
async function fromRss(playlist) {
  const feedUrl = 'https://www.youtube.com/feeds/videos.xml?playlist_id=' + playlist;
  let xml;
  try {
    const res = await fetch(feedUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; SolardeyBot/1.0)' },
      cf: { cacheTtl: CACHE_SECONDS, cacheEverything: true },
    });
    if (!res.ok) return null;
    xml = await res.text();
  } catch (e) {
    return null;
  }

  const items = [];
  const entryRe = /<entry>([\s\S]*?)<\/entry>/g;
  let m;
  while ((m = entryRe.exec(xml)) !== null) {
    const entry = m[1];
    const vid = (entry.match(/<yt:videoId>([^<]+)<\/yt:videoId>/) || [])[1];
    if (!vid) continue;
    const title = decodeXml((entry.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || '');
    const pub = (entry.match(/<published>([^<]+)<\/published>/) || [])[1] || '';
    items.push({
      title,
      link: 'https://www.youtube.com/watch?v=' + vid,
      pubDate: pub,
    });
  }
  return items;
}

// Decode the handful of XML entities YouTube uses in titles.
// &amp; is decoded last so we never double-decode.
function decodeXml(s) {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'public, max-age=900, s-maxage=900',
    },
  });
}
