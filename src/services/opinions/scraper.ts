import { OPINION_SOURCE_MAP } from '../../data/opinionsArchivePack';
import {
  appendCacheBust,
  DESKTOP_NATIVE_UA,
  isSafeRemoteHttpUrl,
  mapWithConcurrency,
  nativeFetchText,
  normalizeSourceUrlKey,
  normalizeTitleKey,
  upgradeToHttpsIfKnownDomain,
} from './http';
import {
  cleanSingleLine,
  isYear2025OrLater,
  isYear2026OrLater,
  isYicaiStrictCommentMeta,
  LIFEWEEK_PRIORITY_COL_RE,
  MAX_PER_SOURCE_ARTICLES,
  parseDateToYmd,
  QIUSHI_STRICT_BYLINE_RE,
  stripYicaiNavNoise,
  stripZjxcBottomAndTopicNoise,
  YICAI_CHANNEL_EXACT_RE,
  YICAI_NON_COMMENT_CHANNEL_RE,
} from './interceptor';
import {
  buildArticleRecord,
  cleanLifeweekCandidateTitle,
  cleanZjxcTitle,
  dedupArticlesDualKey,
  extractAnchorLinks,
  extractDenoisedFromJinaMarkdown,
  extractDenoisedParagraphs,
  extractZjxcShtmlLinks,
  normalizeYicaiRows,
  parseXinhuaRollingJson,
  stableArticleId,
} from './parser';
import type {
  DiscoveredLink,
  LifeweekApiCandidate,
  NativeScrapeAllResult,
  NativeScrapeChannelStatus,
  OpinionArticle,
  OpinionSourceId,
  QiushiScrapeResult,
  ScrapeAllOpinionsOptions,
  YicaiRowCandidate,
} from './types';

export const NATIVE_SCRAPE_SOURCES: OpinionSourceId[] = [
  'qiushi',
  'zjxc',
  'liaowang',
  'yicai',
];

async function scrapeQiushi(
  scannedCatalogs: string[] = [],
  ts = Date.now(),
  knownUrlKeys?: Set<string>
): Promise<QiushiScrapeResult> {
  const baseEntries = [
    'https://www.qstheory.cn/',
    'https://www.qstheory.cn/qs/mulu.htm',
    'https://www.qstheory.cn/dukan/qs/index.htm',
    'https://www.qstheory.cn/yaowen/index.htm',
    'https://www.qstheory.cn/qswp/index.htm',
  ];

  const issueCatalogUrls: string[] = [];
  const issueCatalogKeySet = new Set<string>();
  const annualCatalogUrls: string[] = [];
  const annualCatalogKeySet = new Set<string>();
  const directHomeLinks: DiscoveredLink[] = [];
  const catalogArticleLinks: DiscoveredLink[] = [];
  const seenUrls = new Set<string>();
  const seenTitles = new Set<string>();

  const pushCandidate = (target: DiscoveredLink[], lk: DiscoveredLink) => {
    const uKey = normalizeSourceUrlKey(lk.url);
    if (issueCatalogKeySet.has(uKey) || annualCatalogKeySet.has(uKey)) return;
    const tKey = normalizeTitleKey(lk.title);
    if (seenUrls.has(uKey) || (tKey && seenTitles.has(tKey))) return;
    seenUrls.add(uKey);
    if (tKey) seenTitles.add(tKey);
    target.push(lk);
  };

  const addIssueCatalog = (absUrl: string, anchorText: string) => {
    if (!isSafeRemoteHttpUrl(absUrl)) return;
    if (!isYear2025OrLater(undefined, absUrl, anchorText)) return;
    const k = normalizeSourceUrlKey(absUrl);
    if (!issueCatalogKeySet.has(k)) {
      issueCatalogKeySet.add(k);
      issueCatalogUrls.push(absUrl);
    }
  };

  const htmlPages = await Promise.allSettled(
    baseEntries.map(async (listUrl) => ({
      listUrl,
      html: await nativeFetchText(appendCacheBust(listUrl, ts), {
        referer: 'https://www.qstheory.cn/',
        origin: 'https://www.qstheory.cn',
        userAgent: DESKTOP_NATIVE_UA,
        timeoutMs: 11000,
      }),
    }))
  );

  for (const res of htmlPages) {
    if (res.status !== 'fulfilled') continue;
    const { listUrl, html } = res.value;

    const issueAnchorRe = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
    let im: RegExpExecArray | null;
    while ((im = issueAnchorRe.exec(html))) {
      const rawHref = im[1];
      const anchorText = cleanSingleLine(im[2].replace(/<[^>]+>/g, ''));
      const isLegacyCatalog = /dukan\/qs\/\d{4}-\d{2}\/\d{2}\/c_\d+\.htm/i.test(rawHref);
      const isCurrentIssueCatalog =
        /^\s*(?:《求是》)?\s*202[56]\s*年第\s*\d+\s*期\s*$/.test(anchorText) &&
        /\/\d{8}\/[a-f0-9]+\/c\.html$/i.test(rawHref);
      const isAnnualCatalog =
        /mulu\.htm/i.test(listUrl) &&
        /^202[56]年$/.test(anchorText) &&
        /\/\d{8}\/[a-f0-9]+\/c\.html$/i.test(rawHref);

      if (!isLegacyCatalog && !isCurrentIssueCatalog && !isAnnualCatalog) continue;
      try {
        const abs = upgradeToHttpsIfKnownDomain(new URL(rawHref, listUrl).href);
        if (isAnnualCatalog) {
          if (isSafeRemoteHttpUrl(abs)) {
            const ak = normalizeSourceUrlKey(abs);
            if (!annualCatalogKeySet.has(ak)) {
              annualCatalogKeySet.add(ak);
              annualCatalogUrls.push(abs);
            }
          }
        } else {
          addIssueCatalog(abs, anchorText);
        }
      } catch {}
    }

    if (!/mulu\.htm/i.test(listUrl)) {
      const links = extractAnchorLinks(html, listUrl, {
        matchRe: /dukan|yaowen|qswp|qslgxd|c_\d+\.htm|\/c\.html|\d{4}[-/]\d{2}.*\.htm/i,
        excludeRe: /\/202[0-4]|index\.htm|qs\.htm|mulu\.htm|\/(?:sp|video|photo|tupian)\b/i,
        preferRe: /本刊编辑部|本刊评论员|《求是》杂志编辑部|《求是》杂志评论员|求是网评|社论|dukan\/qs/i,
      });
      for (const lk of links) {
        pushCandidate(directHomeLinks, lk);
      }
    }
  }

  if (annualCatalogUrls.length > 0) {
    const annualPages = await Promise.allSettled(
      annualCatalogUrls.slice(0, 2).map(async (aUrl) => ({
        aUrl,
        html: await nativeFetchText(appendCacheBust(aUrl, ts), {
          referer: 'https://www.qstheory.cn/qs/mulu.htm',
          origin: 'https://www.qstheory.cn',
          userAgent: DESKTOP_NATIVE_UA,
          timeoutMs: 11000,
        }),
      }))
    );
    for (const ar of annualPages) {
      if (ar.status !== 'fulfilled') continue;
      const { aUrl, html } = ar.value;
      const issueRe = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
      let am: RegExpExecArray | null;
      while ((am = issueRe.exec(html))) {
        const rawHref = am[1];
        const anchorText = cleanSingleLine(am[2].replace(/<[^>]+>/g, ''));
        const isIssue =
          /dukan\/qs\/\d{4}-\d{2}\/\d{2}\/c_\d+\.htm/i.test(rawHref) ||
          (/202[56]年第\s*\d+\s*期/.test(anchorText) &&
            /\/\d{8}\/[a-f0-9]+\/c\.html$/i.test(rawHref));
        if (!isIssue) continue;
        try {
          const abs = upgradeToHttpsIfKnownDomain(new URL(rawHref, aUrl).href);
          addIssueCatalog(abs, anchorText);
        } catch {}
      }
    }
  }

  issueCatalogUrls.sort((a, b) => {
    const da = parseDateToYmd(a) || '';
    const db = parseDateToYmd(b) || '';
    return db.localeCompare(da);
  });

  const scannedSet = new Set(scannedCatalogs.map((k) => k.toLowerCase()));
  const targetIssues: string[] = [];
  let didResetCatalogs = false;

  if (issueCatalogUrls.length > 0) {
    const latestCatalog = issueCatalogUrls[0];
    targetIssues.push(latestCatalog);

    const pastCatalogs = issueCatalogUrls.slice(1);
    const unscannedPast = pastCatalogs.filter(
      (u) => !scannedSet.has(normalizeSourceUrlKey(u).toLowerCase())
    );

    if (unscannedPast.length === 0 && pastCatalogs.length > 0) {
      didResetCatalogs = true;
      targetIssues.push(...pastCatalogs.slice(0, 4));
    } else {
      targetIssues.push(...unscannedPast.slice(0, 4));
    }
  }

  const issueResults = await Promise.allSettled(
    targetIssues.map(async (issueUrl) => ({
      issueUrl,
      html: await nativeFetchText(appendCacheBust(issueUrl, ts), {
        referer: 'https://www.qstheory.cn/dukan/qs/qs.htm',
        origin: 'https://www.qstheory.cn',
        userAgent: DESKTOP_NATIVE_UA,
        timeoutMs: 11000,
      }),
    }))
  );

  const succeededCatalogKeys: string[] = [];
  for (const ir of issueResults) {
    if (ir.status !== 'fulfilled') continue;
    const { issueUrl, html } = ir.value;
    succeededCatalogKeys.push(normalizeSourceUrlKey(issueUrl).toLowerCase());
    const links = extractAnchorLinks(html, issueUrl, {
      matchRe: /c_\d+\.htm|\/c\.html|dukan\/qs/i,
      excludeRe: /\/202[0-4]|index\.htm|qs\.htm/i,
      preferRe: /《求是》杂志编辑部|《求是》杂志评论员|本刊编辑部|本刊评论员|社论|评论/i,
    });
    for (const lk of links) {
      pushCandidate(catalogArticleLinks, lk);
    }
  }

  const scoreQiushiLink = (lk: DiscoveredLink) => {
    let s = 0;
    if (QIUSHI_STRICT_BYLINE_RE.test(lk.title)) s += 8;
    if (/评论|社论|评论员|编辑部/.test(lk.title)) s += 4;
    if (/dukan\/qs/.test(lk.url)) s += 2;
    if (/yaowen|qswp|qslgxd/.test(lk.url)) s += 1;
    return s;
  };
  catalogArticleLinks.sort((a, b) => scoreQiushiLink(b) - scoreQiushiLink(a));
  directHomeLinks.sort((a, b) => scoreQiushiLink(b) - scoreQiushiLink(a));

  const collectedLinks = [...catalogArticleLinks, ...directHomeLinks];
  const freshLinks = knownUrlKeys?.size
    ? collectedLinks.filter((lk) => !knownUrlKeys.has(normalizeSourceUrlKey(lk.url)))
    : collectedLinks;

  const picked = freshLinks.slice(0, 50);
  const articles = await mapWithConcurrency(picked, 5, async (lk) => {
    try {
      const html = await nativeFetchText(lk.url, {
        referer: 'https://www.qstheory.cn/',
        userAgent: DESKTOP_NATIVE_UA,
        timeoutMs: 11000,
      });
      const parsed = extractDenoisedParagraphs(html, 'qiushi');
      const finalTitle = lk.title || parsed.extractedTitle || '《求是》评论';
      const finalDate = parsed.extractedDate || lk.publishedAt;
      if (!isYear2025OrLater(finalDate, lk.url, finalTitle)) {
        return null;
      }
      if (parsed.paragraphs.length < 2) return null;

      const bodyHead800 = (parsed.rawBodyHead || parsed.paragraphs.join(' ')).slice(0, 800);
      const signatureHaystack = `${finalTitle} ${bodyHead800}`;
      const bylineMatch = signatureHaystack.match(QIUSHI_STRICT_BYLINE_RE);
      if (!bylineMatch) {
        return null;
      }

      return buildArticleRecord({
        sourceId: 'qiushi',
        title: finalTitle,
        url: lk.url,
        publishedAt: finalDate,
        column: bylineMatch[0],
        author: bylineMatch[0],
        paragraphs: parsed.paragraphs,
        cleanHtml: parsed.cleanHtml,
      });
    } catch {
      return null;
    }
  });

  return {
    articles: dedupArticlesDualKey(
      articles.filter((a): a is OpinionArticle => Boolean(a))
    ).slice(0, MAX_PER_SOURCE_ARTICLES),
    scannedCatalogKeys: succeededCatalogKeys,
    didResetCatalogs,
  };
}

async function scrapeZjxc(
  zjxcPage = 2,
  ts = Date.now(),
  knownUrlKeys?: Set<string>
): Promise<OpinionArticle[]> {
  const histPage = Math.min(30, Math.max(2, Math.floor(zjxcPage)));
  const listUrls = [
    'https://zjnews.zjol.com.cn/zjxc/',
    `https://zjnews.zjol.com.cn/zjxc/index_${histPage - 1}.shtml`,
  ];

  const pageResults = await Promise.allSettled(
    listUrls.map(async (listUrl) => ({
      listUrl,
      html: await nativeFetchText(appendCacheBust(listUrl, ts), {
        referer: 'https://zjnews.zjol.com.cn/zjxc/',
        origin: 'https://zjnews.zjol.com.cn',
        userAgent: DESKTOP_NATIVE_UA,
        timeoutMs: 11000,
      }),
    }))
  );

  const collectedLinks: DiscoveredLink[] = [];
  const seenKeys = new Set<string>();
  const seenTitles = new Set<string>();

  for (const res of pageResults) {
    if (res.status !== 'fulfilled') continue;
    const { listUrl, html } = res.value;
    const columnHtml = stripZjxcBottomAndTopicNoise(html);
    const links = extractZjxcShtmlLinks(columnHtml, listUrl);
    for (const lk of links) {
      const key = normalizeSourceUrlKey(lk.url);
      const tKey = normalizeTitleKey(lk.title);
      if (seenKeys.has(key) || (tKey && seenTitles.has(tKey))) continue;
      seenKeys.add(key);
      if (tKey) seenTitles.add(tKey);
      collectedLinks.push(lk);
    }
  }

  const freshLinks = knownUrlKeys?.size
    ? collectedLinks.filter((lk) => !knownUrlKeys.has(normalizeSourceUrlKey(lk.url)))
    : collectedLinks;

  const picked = freshLinks.slice(0, 45);
  const articles = await mapWithConcurrency(picked, 5, async (lk) => {
    try {
      const html = await nativeFetchText(lk.url, {
        referer: 'https://zjnews.zjol.com.cn/zjxc/',
        origin: 'https://zjnews.zjol.com.cn',
        userAgent: DESKTOP_NATIVE_UA,
        timeoutMs: 11000,
      });
      const parsed = extractDenoisedParagraphs(html, 'zjxc');
      const finalDate = parsed.extractedDate || lk.publishedAt;
      const finalTitle = cleanZjxcTitle(lk.title || parsed.extractedTitle || '浙江宣传评论');
      if (!isYear2025OrLater(finalDate, lk.url, finalTitle)) {
        return null;
      }
      if (parsed.paragraphs.length < 2) return null;
      return buildArticleRecord({
        sourceId: 'zjxc',
        title: finalTitle,
        url: lk.url,
        publishedAt: finalDate,
        author: parsed.extractedAuthor || '浙江宣传',
        paragraphs: parsed.paragraphs,
        cleanHtml: parsed.cleanHtml,
      });
    } catch {
      return null;
    }
  });

  return dedupArticlesDualKey(
    articles.filter((a): a is OpinionArticle => Boolean(a))
  ).slice(0, MAX_PER_SOURCE_ARTICLES);
}

async function fetchLifeweekArticleDetailViaJina(
  id: string,
  hint?: Partial<LifeweekApiCandidate>
): Promise<OpinionArticle | null> {
  const canonicalUrl = `https://www.lifeweek.com.cn/article/${id}`;
  try {
    const jinaMd = await nativeFetchText(`https://r.jina.ai/${canonicalUrl}`, {
      accept: 'text/plain, text/markdown, */*',
      userAgent: DESKTOP_NATIVE_UA,
      timeoutMs: 22000,
    });
    const extracted = extractDenoisedFromJinaMarkdown(jinaMd, 'lifeweek');
    const finalTitle =
      hint?.title || extracted.extractedTitle || extracted.paragraphs[0]?.slice(0, 48) || '';
    const pubDate = extracted.extractedDate || hint?.publishedAt;
    if (!isYear2026OrLater(pubDate, canonicalUrl, finalTitle)) {
      return null;
    }
    if (extracted.paragraphs.length >= 2 && finalTitle) {
      return buildArticleRecord({
        id: `lw-${id}`,
        sourceId: 'lifeweek',
        title: finalTitle,
        url: canonicalUrl,
        publishedAt: pubDate,
        column: hint?.tagName || '卷首语 · 专栏',
        author: extracted.extractedAuthor || hint?.author || '三联生活周刊',
        summary: hint?.summary,
        paragraphs: extracted.paragraphs,
        cleanHtml: extracted.cleanHtml,
      });
    }
  } catch {}
  return null;
}

export async function scrapeLifeweekJinaFallback(
  knownUrlKeys?: Set<string>
): Promise<OpinionArticle[]> {
  let rawText = '';
  try {
    rawText = await nativeFetchText('https://r.jina.ai/https://www.lifeweek.com.cn/column', {
      accept: 'text/plain, text/markdown, */*',
      userAgent: DESKTOP_NATIVE_UA,
      timeoutMs: 22000,
    });
  } catch {
    return [];
  }
  if (!rawText) return [];

  const candMap = new Map<string, LifeweekApiCandidate>();

  const upsertCand = (
    id: string,
    url: string,
    title: string,
    contextSnippet: string
  ) => {
    const cleanTitle = cleanLifeweekCandidateTitle(title);
    const hasPriority = LIFEWEEK_PRIORITY_COL_RE.test(`${cleanTitle} ${contextSnippet}`);
    const dateHint = parseDateToYmd(contextSnippet) || undefined;
    if (!isYear2026OrLater(dateHint, url, cleanTitle || contextSnippet)) return;

    const prev = candMap.get(id);
    const priority = hasPriority ? 3 : 1;
    if (!prev) {
      candMap.set(id, {
        id,
        url: `https://www.lifeweek.com.cn/article/${id}`,
        ...(cleanTitle.length >= 4 && cleanTitle.length <= 120 ? { title: cleanTitle } : {}),
        ...(dateHint ? { publishedAt: dateHint } : {}),
        ...(hasPriority ? { tagName: contextSnippet.match(LIFEWEEK_PRIORITY_COL_RE)?.[0] } : {}),
        priority,
      });
    } else {
      if ((!prev.title || prev.title.length < 6) && cleanTitle.length >= 6 && cleanTitle.length <= 120) {
        prev.title = cleanTitle;
      }
      if ((priority || 1) > (prev.priority || 1)) {
        prev.priority = priority;
        prev.tagName = contextSnippet.match(LIFEWEEK_PRIORITY_COL_RE)?.[0] || prev.tagName;
      }
      if (!prev.publishedAt && dateHint) {
        prev.publishedAt = dateHint;
      }
    }
  };

  const mdLinkRe =
    /\[([^\]]{2,260})\]\((https?:\/\/(?:www\.)?lifeweek\.com\.cn\/article\/(\d+)(?:[^)\s]*))\)/gi;
  let mm: RegExpExecArray | null;
  while ((mm = mdLinkRe.exec(rawText))) {
    const idx = mm.index;
    const snippet = rawText.slice(Math.max(0, idx - 120), Math.min(rawText.length, idx + mm[0].length + 120));
    upsertCand(mm[3], mm[2], mm[1], snippet);
  }

  const urlRe = /https?:\/\/www\.lifeweek\.com\.cn\/article\/(\d+)/gi;
  let um: RegExpExecArray | null;
  while ((um = urlRe.exec(rawText))) {
    const idx = um.index;
    const snippet = rawText.slice(Math.max(0, idx - 140), Math.min(rawText.length, idx + 140));
    upsertCand(um[1], um[0], '', snippet);
  }

  const candidates = Array.from(candMap.values()).sort(
    (a, b) => (b.priority || 1) - (a.priority || 1)
  );
  const freshCandidates = knownUrlKeys?.size
    ? candidates.filter((c) => !knownUrlKeys.has(normalizeSourceUrlKey(c.url)))
    : candidates;

  const picked = freshCandidates.slice(0, 12);
  const results = await mapWithConcurrency(picked, 4, (cand) =>
    fetchLifeweekArticleDetailViaJina(cand.id, cand)
  );

  return dedupArticlesDualKey(
    results.filter((a): a is OpinionArticle => Boolean(a))
  ).slice(0, MAX_PER_SOURCE_ARTICLES);
}

async function scrapeLiaowang(page = 1, ts = Date.now()): Promise<OpinionArticle[]> {
  const htmlEntries = [
    'https://lw.news.cn/',
    'https://lw.news.cn/lwp.htm',
    'https://lw.xinhuanet.com/',
    'https://www.news.cn/comments/index.html',
  ];

  const rollingJsonApis = [
    `https://qc.wa.news.cn/nodeart/list?nid=11215499&pgnum=${page}&cnt=20&_t=${ts}`,
    `http://qc.wa.news.cn/nodeart/list?nid=11215499&pgnum=${page}&cnt=20&_t=${ts}`,
    `https://qc.wa.news.cn/nodeart/list?nid=11147664&pgnum=${page}&cnt=20&tp=1&orderby=1&_t=${ts}`,
  ];

  const [htmlSettled, apiSettled] = await Promise.all([
    Promise.allSettled(
      htmlEntries.map((listUrl) =>
        nativeFetchText(appendCacheBust(listUrl, ts), {
          referer: 'https://lw.news.cn/',
          origin: 'https://lw.news.cn',
          userAgent: DESKTOP_NATIVE_UA,
          timeoutMs: 11000,
        }).then((html) => ({ listUrl, html }))
      )
    ),
    Promise.allSettled(
      rollingJsonApis.map((apiUrl) =>
        nativeFetchText(apiUrl, {
          referer: 'https://lw.news.cn/',
          origin: 'https://lw.news.cn',
          accept: 'application/json,text/javascript,*/*',
          userAgent: DESKTOP_NATIVE_UA,
          timeoutMs: 10000,
        })
      )
    ),
  ]);

  const collectedLinks: DiscoveredLink[] = [];
  const seenUrl = new Set<string>();
  const seenTitle = new Set<string>();
  const dynamicNids = new Set<string>();

  const pushLink = (lk: DiscoveredLink) => {
    const uKey = normalizeSourceUrlKey(lk.url);
    const tKey = normalizeTitleKey(lk.title);
    if (seenUrl.has(uKey) || (tKey && seenTitle.has(tKey))) return;
    seenUrl.add(uKey);
    if (tKey) seenTitle.add(tKey);
    collectedLinks.push(lk);
  };

  for (const res of apiSettled) {
    if (res.status !== 'fulfilled') continue;
    parseXinhuaRollingJson(res.value).forEach(pushLink);
  }

  for (const res of htmlSettled) {
    if (res.status !== 'fulfilled') continue;
    const { listUrl, html } = res.value;
    for (const nm of html.matchAll(/nid[=:]["']?(\d{6,10})/gi)) {
      if (nm[1] && nm[1] !== '11215499') dynamicNids.add(nm[1]);
    }
    const links = extractAnchorLinks(html, listUrl, {
      matchRe:
        /lw\.(?:news\.cn|xinhuanet\.com).*\.htm|news\.cn\/(?:comments\/|politics\/)?2026\d{4}\/.*\/c\.html?|news\.cn\/\d{8}\/.*\/c\.html|瞭望评|新华时评/i,
      excludeRe: /\/202[0-5]|index\.html?|lwp\.htm|about|video|photo/i,
      preferRe: /lw\.news\.cn|瞭望评|时评|评论/i,
    });
    links.forEach(pushLink);
  }

  for (const nid of Array.from(dynamicNids).slice(0, 2)) {
    if (collectedLinks.length >= MAX_PER_SOURCE_ARTICLES) break;
    try {
      const raw = await nativeFetchText(
        `https://qc.wa.news.cn/nodeart/list?nid=${nid}&pgnum=${page}&cnt=20&_t=${ts}`,
        {
          referer: 'https://lw.news.cn/',
          accept: 'application/json,text/javascript,*/*',
          userAgent: DESKTOP_NATIVE_UA,
          timeoutMs: 9000,
        }
      );
      parseXinhuaRollingJson(raw).forEach(pushLink);
    } catch {}
  }

  const picked = collectedLinks.slice(0, MAX_PER_SOURCE_ARTICLES);
  const articles = await mapWithConcurrency(picked, 5, async (lk) => {
    try {
      const html = await nativeFetchText(lk.url, {
        referer: 'https://lw.news.cn/',
        userAgent: DESKTOP_NATIVE_UA,
        timeoutMs: 11000,
      });
      const parsed = extractDenoisedParagraphs(html, 'liaowang');
      const finalDate = parsed.extractedDate || lk.publishedAt;
      if (!isYear2026OrLater(finalDate, lk.url, parsed.extractedTitle || lk.title)) {
        return null;
      }
      if (parsed.paragraphs.length < 2) return null;
      const isLw = /lw\.(?:news\.cn|xinhuanet\.com)|瞭望/.test(lk.url + lk.title);
      return buildArticleRecord({
        sourceId: 'liaowang',
        title: lk.title || parsed.extractedTitle || '《瞭望》评论',
        url: lk.url,
        publishedAt: finalDate,
        column: isLw ? '瞭望评' : '新华社评论',
        author: parsed.extractedAuthor || lk.author || '瞭望周刊社',
        paragraphs: parsed.paragraphs,
        cleanHtml: parsed.cleanHtml,
      });
    } catch {
      return null;
    }
  });

  return dedupArticlesDualKey(
    articles.filter((a): a is OpinionArticle => Boolean(a))
  ).slice(0, MAX_PER_SOURCE_ARTICLES);
}

async function scrapeYicai(
  yicaiPage = 2,
  ts = Date.now(),
  knownUrlKeys?: Set<string>
): Promise<OpinionArticle[]> {
  const allRows: YicaiRowCandidate[] = [];
  const seenUrl = new Set<string>();
  const seenTitle = new Set<string>();

  const pushRow = (row: YicaiRowCandidate) => {
    const uKey = normalizeSourceUrlKey(row.url);
    const tKey = normalizeTitleKey(row.title);
    if (seenUrl.has(uKey) || (tKey && seenTitle.has(tKey))) return;
    seenUrl.add(uKey);
    if (tKey) seenTitle.add(tKey);
    allRows.push(row);
  };

  const histPage = Math.max(2, Math.floor(yicaiPage));
  const pagePair = [1, histPage];

  const commentHtmlUrl = appendCacheBust('https://www.yicai.com/news/comment/', ts);
  const cid102Urls = pagePair.map(
    (p) => `https://www.yicai.com/api/ajax/getlistbycid?cid=102&type=1&page=${p}&pagesize=25&_t=${ts}`
  );
  const latestUrls = pagePair.map(
    (p) => `https://www.yicai.com/api/ajax/getlatest?page=${p}&pagesize=40&_t=${ts}`
  );
  const dtUrls = pagePair.map(
    (p) => `https://dt.yicai.com/api/getNewsList?page=${p}&pagesize=30&_t=${ts}`
  );

  const [commentHtmlSettled, cid102Settled, latestSettled, dtSettled] = await Promise.all([
    nativeFetchText(commentHtmlUrl, {
      referer: 'https://www.yicai.com/',
      origin: 'https://www.yicai.com',
      userAgent: DESKTOP_NATIVE_UA,
      timeoutMs: 11000,
    }).then(
      (v) => ({ ok: true as const, value: v }),
      () => ({ ok: false as const, value: '' })
    ),
    Promise.allSettled(
      cid102Urls.map((u) =>
        nativeFetchText(u, {
          referer: 'https://www.yicai.com/news/comment/',
          origin: 'https://www.yicai.com',
          accept: 'application/json,text/plain,*/*',
          userAgent: DESKTOP_NATIVE_UA,
          timeoutMs: 11000,
        })
      )
    ),
    Promise.allSettled(
      latestUrls.map((u) =>
        nativeFetchText(u, {
          referer: 'https://www.yicai.com/',
          origin: 'https://www.yicai.com',
          accept: 'application/json,text/plain,*/*',
          userAgent: DESKTOP_NATIVE_UA,
          timeoutMs: 11000,
        })
      )
    ),
    Promise.allSettled(
      dtUrls.map((u) =>
        nativeFetchText(u, {
          referer: 'https://www.yicai.com/news/comment/',
          origin: 'https://www.yicai.com',
          accept: 'application/json,text/plain,*/*',
          userAgent: DESKTOP_NATIVE_UA,
          timeoutMs: 10000,
        })
      )
    ),
  ]);

  if (commentHtmlSettled.ok && commentHtmlSettled.value) {
    const cleanedListHtml = stripYicaiNavNoise(commentHtmlSettled.value);
    const links = extractAnchorLinks(cleanedListHtml, 'https://www.yicai.com/news/comment/', {
      matchRe: /\/news\/\d+\.html/i,
      excludeRe: /\/202[0-5]/i,
      preferRe: /商业评论|一财社论|编者按|评论员|评论/i,
    });
    links.forEach((lk) => {
      const mId = lk.url.match(/\/news\/(\d+)\.html/i);
      pushRow({
        id: mId?.[1] || stableArticleId('yicai', lk.url),
        title: lk.title,
        publishedAt: lk.publishedAt,
        url: lk.url,
        fromCommentChannelPage: true,
      });
    });
  }

  for (const res of cid102Settled) {
    if (res.status !== 'fulfilled' || !res.value) continue;
    const text = res.value.trim();
    if (!text.startsWith('{') && !text.startsWith('[')) continue;
    try {
      const rows = normalizeYicaiRows(JSON.parse(text), 'https://www.yicai.com');
      rows
        .filter((r) => !YICAI_NON_COMMENT_CHANNEL_RE.test(cleanSingleLine(r.channelName || '')))
        .forEach((r) => pushRow({ ...r, fromCid102: true }));
    } catch {}
  }

  for (const res of latestSettled) {
    if (res.status !== 'fulfilled' || !res.value) continue;
    const text = res.value.trim();
    if (!text.startsWith('{') && !text.startsWith('[')) continue;
    try {
      const rows = normalizeYicaiRows(JSON.parse(text), 'https://www.yicai.com');
      rows
        .filter((r) => isYicaiStrictCommentMeta(r.channelName, `${r.title} ${r.notes || ''}`))
        .forEach(pushRow);
    } catch {}
  }

  for (const res of dtSettled) {
    if (res.status !== 'fulfilled' || !res.value) continue;
    const text = res.value.trim();
    if (!text.startsWith('{') && !text.startsWith('[')) continue;
    try {
      const rows = normalizeYicaiRows(JSON.parse(text), 'https://dt.yicai.com');
      rows
        .filter((r) => isYicaiStrictCommentMeta(r.channelName, `${r.title} ${r.notes || ''}`))
        .forEach(pushRow);
    } catch {}
  }

  if (allRows.length === 0) {
    return [];
  }

  const freshRows = knownUrlKeys?.size
    ? allRows.filter((r) => !knownUrlKeys.has(normalizeSourceUrlKey(r.url)))
    : allRows;

  const picked = freshRows.slice(0, 24);
  const articles = await mapWithConcurrency(picked, 5, async (row) => {
    try {
      const html = await nativeFetchText(row.url, {
        referer: 'https://www.yicai.com/comment/',
        origin: 'https://www.yicai.com',
        userAgent: DESKTOP_NATIVE_UA,
        timeoutMs: 11000,
      });
      const parsed = extractDenoisedParagraphs(html, 'yicai');
      const finalTitle = row.title || parsed.extractedTitle || '第一财经评论';
      const finalDate = parsed.extractedDate || row.publishedAt;
      if (!isYear2025OrLater(finalDate, row.url, finalTitle)) {
        return null;
      }
      if (parsed.paragraphs.length < 2) return null;

      const bodyStart = (parsed.rawBodyHead || parsed.paragraphs.slice(0, 3).join(' ')).slice(0, 600);
      const leafCrumb = (parsed.channelHint || '').replace(/^.*>\s*/, '').trim();
      if (leafCrumb && YICAI_NON_COMMENT_CHANNEL_RE.test(leafCrumb)) {
        return null;
      }
      const passedStrictCheck =
        isYicaiStrictCommentMeta(row.channelName, `${finalTitle} ${row.notes || ''} ${bodyStart}`) ||
        Boolean(leafCrumb && YICAI_CHANNEL_EXACT_RE.test(leafCrumb)) ||
        (parsed.channelHint ? /商业评论|一财评论|评论频道|评论/.test(parsed.channelHint) : false) ||
        Boolean(row.fromCommentChannelPage) ||
        Boolean(row.fromCid102 && !leafCrumb);

      if (!passedStrictCheck) {
        return null;
      }

      return buildArticleRecord({
        id: `yc-${row.id}`,
        sourceId: 'yicai',
        title: finalTitle,
        url: row.url,
        publishedAt: finalDate,
        column:
          row.channelName && YICAI_CHANNEL_EXACT_RE.test(row.channelName)
            ? row.channelName
            : '商业评论 · 评论',
        author: parsed.extractedAuthor || row.author || '第一财经',
        summary: row.notes || undefined,
        paragraphs: parsed.paragraphs,
        cleanHtml: parsed.cleanHtml,
      });
    } catch {
      return null;
    }
  });

  return dedupArticlesDualKey(
    articles.filter((a): a is OpinionArticle => Boolean(a))
  ).slice(0, MAX_PER_SOURCE_ARTICLES);
}

async function scrapeZaobaoServer(
  ts = Date.now(),
  knownUrlKeys?: Set<string>
): Promise<OpinionArticle[]> {
  const seenUrl = new Set<string>();
  const seenTitle = new Set<string>();
  const links: DiscoveredLink[] = [];

  const pushLink = (url: string, title: string, publishedAt?: string) => {
    const cleanTitle = cleanSingleLine(title.replace(/<[^>]+>/g, ''))
      .replace(/^(?:早报)?社论[:：]\s*/, '')
      .trim();
    if (!url || cleanTitle.length < 6 || cleanTitle.length > 120) return;
    if (!isSafeRemoteHttpUrl(url)) return;
    const uKey = normalizeSourceUrlKey(url);
    const tKey = normalizeTitleKey(cleanTitle);
    if (seenUrl.has(uKey) || (tKey && seenTitle.has(tKey))) return;
    seenUrl.add(uKey);
    if (tKey) seenTitle.add(tKey);
    links.push({ url, title: cleanTitle, publishedAt });
  };

  const entryPages = [
    'https://www.zaobao.com/forum/editorial',
    'https://www.zaobao.com/forum',
  ];

  const [htmlPages, apiPages] = await Promise.all([
    Promise.allSettled(
      entryPages.map((entryUrl) =>
        nativeFetchText(appendCacheBust(entryUrl, ts), {
          referer: 'https://www.zaobao.com/',
          userAgent: DESKTOP_NATIVE_UA,
          timeoutMs: 8500,
        })
      )
    ),
    Promise.allSettled(
      [1, 2].map((page) =>
        nativeFetchText(
          `https://www.zaobao.com/_plat/api/v2/articles/forum/editorial?page=${page}&limit=20&_t=${ts}`,
          {
            referer: 'https://www.zaobao.com/forum/editorial',
            accept: 'application/json,text/plain,*/*',
            userAgent: DESKTOP_NATIVE_UA,
            timeoutMs: 8500,
          }
        )
      )
    ),
  ]);

  for (const r of htmlPages) {
    if (r.status !== 'fulfilled' || !r.value) continue;
    const re = /<a\b[^>]*href=["']([^"']*\/forum\/(?:editorial|opinion)\/story[^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
    let m: RegExpExecArray | null;
    while ((m = re.exec(r.value))) {
      try {
        const fullUrl = upgradeToHttpsIfKnownDomain(new URL(m[1], 'https://www.zaobao.com').href);
        const h3Match = m[2].match(/<h3\b[^>]*>([\s\S]*?)<\/h3>/i);
        const rawTitle = h3Match ? h3Match[1] : m[2];
        const dt = parseDateToYmd(fullUrl) || undefined;
        pushLink(fullUrl, rawTitle, dt);
      } catch {}
    }
  }

  for (const r of apiPages) {
    if (r.status !== 'fulfilled' || !r.value) continue;
    try {
      const txt = r.value.trim();
      const jsonText = txt.startsWith('{') ? txt : txt.replace(/^[^(]+\(/, '').replace(/\);?\s*$/, '');
      const parsed = JSON.parse(jsonText) as {
        data?: Array<Record<string, unknown>>;
        articles?: Array<Record<string, unknown>>;
        items?: Array<Record<string, unknown>>;
      };
      const arr = parsed?.data || parsed?.articles || parsed?.items || [];
      if (!Array.isArray(arr)) continue;
      for (const item of arr) {
        const rawPath = String(item.url || item.path || item.link || '').trim();
        if (!rawPath) continue;
        const fullUrl = rawPath.startsWith('http')
          ? upgradeToHttpsIfKnownDomain(rawPath)
          : `https://www.zaobao.com${rawPath.startsWith('/') ? rawPath : `/${rawPath}`}`;
        if (!fullUrl.includes('/story')) continue;
        const dt = parseDateToYmd(String(item.publishedAt || item.date || fullUrl)) || undefined;
        pushLink(fullUrl, String(item.title || ''), dt);
      }
    } catch {}
  }

  const freshLinks = knownUrlKeys?.size
    ? links.filter((lk) => !knownUrlKeys.has(normalizeSourceUrlKey(lk.url)))
    : links;

  const picked = freshLinks.slice(0, 16);
  const articles = await mapWithConcurrency(picked, 4, async (lk) => {
    try {
      const html = await nativeFetchText(lk.url, {
        referer: 'https://www.zaobao.com/forum/editorial',
        userAgent: DESKTOP_NATIVE_UA,
        timeoutMs: 9000,
      });
      const parsed = extractDenoisedParagraphs(html, 'zaobao');
      if (parsed.paragraphs.length < 2) return null;
      const pubDate = parsed.extractedDate || lk.publishedAt || parseDateToYmd(lk.url) || undefined;
      return buildArticleRecord({
        sourceId: 'zaobao',
        title: lk.title || parsed.extractedTitle || '早报社论',
        url: lk.url,
        publishedAt: pubDate,
        column: '早报社论',
        author: parsed.extractedAuthor || '联合早报社论',
        paragraphs: parsed.paragraphs,
        cleanHtml: parsed.cleanHtml,
      });
    } catch {
      return null;
    }
  });

  return dedupArticlesDualKey(articles.filter((a): a is OpinionArticle => Boolean(a))).slice(
    0,
    MAX_PER_SOURCE_ARTICLES
  );
}

async function scrapeLifeweekServer(
  ts = Date.now(),
  knownUrlKeys?: Set<string>
): Promise<OpinionArticle[]> {
  const candMap = new Map<string, LifeweekApiCandidate>();

  const [colHtmlSettled, ...apiResults] = await Promise.all([
    nativeFetchText(appendCacheBust('https://www.lifeweek.com.cn/column', ts), {
      referer: 'https://www.lifeweek.com.cn/',
      userAgent: DESKTOP_NATIVE_UA,
      timeoutMs: 9000,
    }).then(
      (v) => ({ ok: true as const, value: v }),
      () => ({ ok: false as const, value: '' })
    ),
    ...['卷首语', '专栏', '评论'].map((kw) =>
      nativeFetchText(
        `https://www.lifeweek.com.cn/api/article/search?keyword=${encodeURIComponent(kw)}&page=1&size=15&_t=${ts}`,
        {
          referer: 'https://www.lifeweek.com.cn/',
          origin: 'https://www.lifeweek.com.cn',
          accept: 'application/json,text/plain,*/*',
          userAgent: DESKTOP_NATIVE_UA,
          timeoutMs: 8500,
        }
      ).then(
        (v) => ({ ok: true as const, value: v }),
        () => ({ ok: false as const, value: '' })
      )
    ),
  ]);

  if (colHtmlSettled.ok && colHtmlSettled.value) {
    const ssrMatchRe = /id:(\d{5,8}),[^}]{0,400}?title:"([^"\\]{4,120})"/g;
    let sm: RegExpExecArray | null;
    while ((sm = ssrMatchRe.exec(colHtmlSettled.value))) {
      const id = sm[1];
      const title = cleanLifeweekCandidateTitle(sm[2]);
      if (!id || title.length < 4 || candMap.has(id)) continue;
      candMap.set(id, {
        id,
        url: `https://www.lifeweek.com.cn/article/${id}`,
        title,
        priority: LIFEWEEK_PRIORITY_COL_RE.test(title) ? 3 : 2,
      });
    }
    const anchorLinks = extractAnchorLinks(colHtmlSettled.value, 'https://www.lifeweek.com.cn/column', {
      matchRe: /\/article\/\d+/i,
    });
    for (const lk of anchorLinks) {
      const idm = lk.url.match(/\/article\/(\d+)/i);
      if (!idm?.[1] || candMap.has(idm[1])) continue;
      candMap.set(idm[1], {
        id: idm[1],
        url: `https://www.lifeweek.com.cn/article/${idm[1]}`,
        title: cleanLifeweekCandidateTitle(lk.title),
        publishedAt: lk.publishedAt,
      });
    }
  }

  for (const res of apiResults) {
    if (!res.ok || !res.value) continue;
    try {
      const parsed = JSON.parse(res.value.trim()) as {
        model?: { list?: Array<Record<string, unknown>> };
        data?: { list?: Array<Record<string, unknown>> };
        list?: Array<Record<string, unknown>>;
      };
      const list = parsed?.model?.list || parsed?.data?.list || parsed?.list || [];
      if (!Array.isArray(list)) continue;
      for (const r of list) {
        const id = String(r.id || r.articleId || '').trim();
        const title = cleanLifeweekCandidateTitle(String(r.title || ''));
        if (!id || title.length < 4) continue;
        const pubDate = parseDateToYmd(String(r.publishTime || r.publishedAt || '')) || undefined;
        if (!isYear2025OrLater(pubDate, `https://www.lifeweek.com.cn/article/${id}`, title)) continue;
        if (!candMap.has(id)) {
          candMap.set(id, {
            id,
            url: `https://www.lifeweek.com.cn/article/${id}`,
            title,
            tagName: typeof r.tagName === 'string' ? r.tagName : undefined,
            author: typeof r.aritcleAuthors === 'string' ? r.aritcleAuthors : undefined,
            publishedAt: pubDate,
          });
        }
      }
    } catch {}
  }

  const cands = Array.from(candMap.values()).sort((a, b) => (b.priority || 1) - (a.priority || 1));
  const freshCands = knownUrlKeys?.size
    ? cands.filter((c) => !knownUrlKeys.has(normalizeSourceUrlKey(c.url)))
    : cands;

  if (freshCands.length === 0) {
    return scrapeLifeweekJinaFallback(knownUrlKeys);
  }

  const articles = await mapWithConcurrency(freshCands.slice(0, 14), 4, async (cand) => {
    try {
      const raw = await nativeFetchText(`https://www.lifeweek.com.cn/api/article/${cand.id}`, {
        referer: 'https://www.lifeweek.com.cn/',
        origin: 'https://www.lifeweek.com.cn',
        accept: 'application/json,text/plain,*/*',
        userAgent: DESKTOP_NATIVE_UA,
        timeoutMs: 8500,
      });
      const json = JSON.parse(raw.trim()) as {
        model?: {
          title?: string;
          content?: string;
          publishTime?: string | number;
          tagName?: string;
          aritcleAuthors?: string;
        };
      };
      const mod = json?.model;
      if (mod?.content) {
        const parsed = extractDenoisedParagraphs(mod.content, 'lifeweek');
        if (parsed.paragraphs.length >= 2) {
          const pubDate = parseDateToYmd(mod.publishTime) || cand.publishedAt;
          if (!isYear2025OrLater(pubDate, cand.url, mod.title || cand.title)) return null;
          return buildArticleRecord({
            id: `lw-${cand.id}`,
            sourceId: 'lifeweek',
            title: cleanLifeweekCandidateTitle(mod.title || cand.title || '') || '三联生活周刊专栏',
            url: cand.url,
            publishedAt: pubDate,
            column: mod.tagName || cand.tagName || '卷首语 · 专栏',
            author: mod.aritcleAuthors || cand.author || '三联生活周刊',
            paragraphs: parsed.paragraphs,
            cleanHtml: parsed.cleanHtml,
          });
        }
      }
    } catch {}

    try {
      const articleHtml = await nativeFetchText(cand.url, {
        referer: 'https://www.lifeweek.com.cn/column',
        userAgent: DESKTOP_NATIVE_UA,
        timeoutMs: 9000,
      });
      const parsed = extractDenoisedParagraphs(articleHtml, 'lifeweek');
      if (parsed.paragraphs.length >= 2) {
        const pubDate = parsed.extractedDate || cand.publishedAt;
        if (!isYear2025OrLater(pubDate, cand.url, parsed.extractedTitle || cand.title)) return null;
        return buildArticleRecord({
          id: `lw-${cand.id}`,
          sourceId: 'lifeweek',
          title:
            cleanLifeweekCandidateTitle(cand.title || parsed.extractedTitle || '') ||
            '三联生活周刊专栏',
          url: cand.url,
          publishedAt: pubDate,
          column: cand.tagName || '卷首语 · 专栏',
          author: parsed.extractedAuthor || cand.author || '三联生活周刊',
          paragraphs: parsed.paragraphs,
          cleanHtml: parsed.cleanHtml,
        });
      }
    } catch {}

    return null;
  });

  const valid = articles.filter((a): a is OpinionArticle => Boolean(a));
  if (valid.length === 0) {
    return scrapeLifeweekJinaFallback(knownUrlKeys);
  }
  return dedupArticlesDualKey(valid).slice(0, MAX_PER_SOURCE_ARTICLES);
}

/**
 * Concurrently scrapes the 4 domestic outlets (`qiushi`, `zjxc`, `liaowang`, `yicai`) directly
 * on-device via `nativeFetchText`, WITHOUT directly hitting `zaobao.com` or `lifeweek.com.cn`.
 * When `includeCloudOutlets` is true (Node.js server runtime), scrapes all 6 outlets concurrently.
 */
export async function scrapeAllOpinionsConcurrent(
  options: ScrapeAllOpinionsOptions = {}
): Promise<NativeScrapeAllResult> {
  const defaultPage = Math.max(1, options.page ?? 1);
  const getPage = (id: OpinionSourceId) => Math.max(1, options.sourcePages?.[id] ?? defaultPage);
  const zjxcPage = Math.min(30, Math.max(2, options.zjxcPage ?? 2));
  const yicaiPage = Math.max(2, options.yicaiPage ?? 2);
  const scannedQiushiCatalogs = options.scannedQiushiCatalogs || [];
  const knownUrlKeys = options.knownUrlKeys;
  const ts = options.timestamp ?? Date.now();

  let qiushiCatalogMeta: NativeScrapeAllResult['qiushiCatalogMeta'];

  const jobs: Array<{ id: OpinionSourceId; run: () => Promise<OpinionArticle[]> }> = [
    {
      id: 'qiushi',
      run: async () => {
        const res = await scrapeQiushi(scannedQiushiCatalogs, ts, knownUrlKeys);
        qiushiCatalogMeta = {
          scannedCatalogKeys: res.scannedCatalogKeys,
          didResetCatalogs: res.didResetCatalogs,
        };
        return res.articles;
      },
    },
    { id: 'zjxc', run: () => scrapeZjxc(zjxcPage, ts, knownUrlKeys) },
    { id: 'liaowang', run: () => scrapeLiaowang(getPage('liaowang'), ts) },
    { id: 'yicai', run: () => scrapeYicai(yicaiPage, ts, knownUrlKeys) },
    ...(options.includeCloudOutlets
      ? [
          { id: 'zaobao' as OpinionSourceId, run: () => scrapeZaobaoServer(ts, knownUrlKeys) },
          { id: 'lifeweek' as OpinionSourceId, run: () => scrapeLifeweekServer(ts, knownUrlKeys) },
        ]
      : options.includeLifeweekJinaFallback
      ? [{ id: 'lifeweek' as OpinionSourceId, run: () => scrapeLifeweekJinaFallback(knownUrlKeys) }]
      : []),
  ];

  const settled = await Promise.allSettled(
    jobs.map(async (job) => {
      const t0 = Date.now();
      const articles = await job.run();
      return {
        sourceId: job.id,
        articles,
        latencyMs: Date.now() - t0,
      };
    })
  );

  const articles: OpinionArticle[] = [];
  const channelStatuses: NativeScrapeChannelStatus[] = [];

  settled.forEach((res, idx) => {
    const sourceId = jobs[idx].id;
    const sourceName = OPINION_SOURCE_MAP[sourceId].name;
    if (res.status === 'fulfilled') {
      const items = res.value.articles;
      articles.push(...items);
      channelStatuses.push({
        sourceId,
        sourceName,
        ok: items.length > 0,
        fetchedCount: items.length,
        latencyMs: res.value.latencyMs,
      });
    } else {
      channelStatuses.push({
        sourceId,
        sourceName,
        ok: false,
        fetchedCount: 0,
        latencyMs: 0,
      });
    }
  });

  return {
    articles: dedupArticlesDualKey(articles),
    channelStatuses,
    ...(qiushiCatalogMeta ? { qiushiCatalogMeta } : {}),
  };
}

/**
 * Dynamically fetches & denoises a single article's full text on card click.
 * Browser runtime restricts direct fetches away from CORS-blocked `zaobao.com`;
 * server runtime can pass `{ allowDirectCloudOutlets: true }`.
 */
export async function fetchOpinionDetailNative(
  article: OpinionArticle,
  options: { allowDirectCloudOutlets?: boolean } = {}
): Promise<{
  paragraphs: string[];
  cleanHtml: string;
  publishedAt?: string;
  author?: string;
  title?: string;
} | null> {
  if (!article.sourceUrl || !isSafeRemoteHttpUrl(article.sourceUrl)) {
    return null;
  }

  if (article.sourceId === 'zaobao') {
    if (!options.allowDirectCloudOutlets) {
      return null;
    }
    try {
      const html = await nativeFetchText(article.sourceUrl, {
        referer: 'https://www.zaobao.com/forum/editorial',
        userAgent: DESKTOP_NATIVE_UA,
        timeoutMs: 11000,
      });
      const parsed = extractDenoisedParagraphs(html, 'zaobao');
      if (parsed.paragraphs.length >= 2) {
        return {
          paragraphs: parsed.paragraphs,
          cleanHtml: parsed.cleanHtml,
          ...(parsed.extractedDate ? { publishedAt: parsed.extractedDate } : {}),
          ...(parsed.extractedAuthor ? { author: parsed.extractedAuthor } : {}),
          ...(parsed.extractedTitle ? { title: parsed.extractedTitle } : {}),
        };
      }
    } catch {}
    return null;
  }

  if (article.sourceId === 'lifeweek') {
    const idMatch = article.sourceUrl.match(/\/article\/(\d+)/i);
    if (idMatch?.[1]) {
      if (options.allowDirectCloudOutlets) {
        try {
          const raw = await nativeFetchText(
            `https://www.lifeweek.com.cn/api/article/${idMatch[1]}`,
            {
              referer: 'https://www.lifeweek.com.cn/',
              origin: 'https://www.lifeweek.com.cn',
              accept: 'application/json,text/plain,*/*',
              userAgent: DESKTOP_NATIVE_UA,
              timeoutMs: 9000,
            }
          );
          const json = JSON.parse(raw.trim()) as {
            model?: {
              title?: string;
              content?: string;
              publishTime?: string | number;
              aritcleAuthors?: string;
            };
          };
          if (json?.model?.content) {
            const parsed = extractDenoisedParagraphs(json.model.content, 'lifeweek');
            if (parsed.paragraphs.length >= 2) {
              return {
                paragraphs: parsed.paragraphs,
                cleanHtml: parsed.cleanHtml,
                ...(parseDateToYmd(json.model.publishTime)
                  ? { publishedAt: parseDateToYmd(json.model.publishTime)! }
                  : {}),
                ...(json.model.aritcleAuthors ? { author: json.model.aritcleAuthors } : {}),
                ...(json.model.title ? { title: cleanLifeweekCandidateTitle(json.model.title) } : {}),
              };
            }
          }
        } catch {}
      }

      const detail = await fetchLifeweekArticleDetailViaJina(idMatch[1], {
        title: article.title,
        author: article.author,
        publishedAt: article.publishedAt,
      });
      if (detail && detail.paragraphs.length >= 2 && detail.cleanHtml) {
        return {
          paragraphs: detail.paragraphs,
          cleanHtml: detail.cleanHtml,
          publishedAt: detail.publishedAt,
          author: detail.author,
          title: detail.title,
        };
      }
    }
    return null;
  }

  const refererMap: Record<'qiushi' | 'zjxc' | 'liaowang' | 'yicai', string> = {
    qiushi: 'https://www.qstheory.cn/',
    zjxc: 'https://zjnews.zjol.com.cn/zjxc/',
    liaowang: 'https://lw.news.cn/',
    yicai: 'https://www.yicai.com/',
  };

  try {
    const html = await nativeFetchText(article.sourceUrl, {
      referer: refererMap[article.sourceId],
      origin: new URL(refererMap[article.sourceId]).origin,
      userAgent: DESKTOP_NATIVE_UA,
      timeoutMs: 12000,
    });
    const parsed = extractDenoisedParagraphs(html, article.sourceId);
    if (parsed.paragraphs.length >= 2) {
      return {
        paragraphs: parsed.paragraphs,
        cleanHtml: parsed.cleanHtml,
        ...(parsed.extractedDate && isYear2025OrLater(parsed.extractedDate)
          ? { publishedAt: parsed.extractedDate }
          : {}),
        ...(parsed.extractedAuthor ? { author: parsed.extractedAuthor } : {}),
        ...(parsed.extractedTitle ? { title: parsed.extractedTitle } : {}),
      };
    }
  } catch {}

  return null;
}
