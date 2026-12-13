'use strict';

const { createHmac } = require('node:crypto');

const periods = new Set([7, 30, 90, 180, 365]);
const schema = [
  'CREATE TABLE IF NOT EXISTS site_page_views (visit_day CHAR(10) NOT NULL, page_id BIGINT NOT NULL, total BIGINT NOT NULL, PRIMARY KEY(visit_day,page_id))',
  'CREATE TABLE IF NOT EXISTS site_active_readers (visit_day CHAR(10) NOT NULL, reader_hash CHAR(64) NOT NULL, PRIMARY KEY(visit_day,reader_hash))',
  'CREATE TABLE IF NOT EXISTS site_search_totals (visit_day CHAR(10) NOT NULL, term VARCHAR(160) NOT NULL, total BIGINT NOT NULL, empty_total BIGINT NOT NULL, PRIMARY KEY(visit_day,term))',
  'CREATE TABLE IF NOT EXISTS site_publications (page_id BIGINT NOT NULL PRIMARY KEY, publication_day CHAR(10) NOT NULL)',
];

async function ensureStatisticsSchema(pool) {
  for (const sql of schema) await pool.query(sql);
}

function normalizeSearchTerm(term) {
  if (term.length > 200) return '';
  let normalized = '';
  let spacePending = false;
  for (const character of term.normalize('NFC').toLowerCase()) {
    if (!character.trim()) {
      spacePending = normalized.length > 0;
      continue;
    }
    if (character !== '_' && character !== '-' && !/[\p{L}\p{M}]/u.test(character)) return '';
    normalized += (spacePending ? ' ' : '') + character;
    if (normalized.length > 80) return '';
    spacePending = false;
  }
  return normalized;
}

function createStatistics({ query, timeZone, secret }) {
  const day = (offset = 0) => {
    const date = new Intl.DateTimeFormat('en-CA', {
      year: 'numeric', month: '2-digit', day: '2-digit', timeZone: timeZone(),
    }).format(new Date());
    const calendar = new Date(date + 'T00:00:00Z');
    calendar.setUTCDate(calendar.getUTCDate() - offset);
    return calendar.toISOString().slice(0, 10);
  };
  let lastPrune = 0;
  async function prune() {
    if (Date.now() - lastPrune < 86400000) return;
    lastPrune = Date.now();
    const cutoff = day(731);
    for (const table of ['site_page_views', 'site_active_readers', 'site_search_totals', 'dashboard_visitors'])
      await query('DELETE FROM ' + table + ' WHERE visit_day<?', [cutoff]);
    await query('DELETE FROM site_publications WHERE publication_day<?', [cutoff]);
    await query('DELETE FROM dashboard_stats WHERE snapshot_day<?', [day(90)]);
  }
  async function viewed(id, accountId, viewer) {
    const today = day();
    await query('INSERT INTO site_page_views (visit_day,page_id,total) VALUES (?,?,1) ON DUPLICATE KEY UPDATE total=total+1', [today, id]);
    if (accountId) {
      const reader = createHmac('sha256', secret).update('statistics-user:' + accountId).digest('hex');
      await query('INSERT IGNORE INTO site_active_readers (visit_day,reader_hash) VALUES (?,?)', [today, reader]);
    }
    if (viewer) {
      const hash = createHmac('sha256', secret).update(viewer).digest('hex');
      await query('INSERT IGNORE INTO dashboard_visitors (visit_day,visitor_hash) VALUES (?,?)', [today, hash]);
    }
    await prune();
  }
  async function searched(term, noResults) {
    await query('INSERT INTO site_search_totals (visit_day,term,total,empty_total) VALUES (?,?,1,?) ON DUPLICATE KEY UPDATE total=total+1,empty_total=empty_total+VALUES(empty_total)',
      [day(), normalizeSearchTerm(term), Number(noResults)]);
  }
  async function published(id, execute = query) {
    await execute('INSERT IGNORE INTO site_publications (page_id,publication_day) VALUES (?,?)', [id, day()]);
  }
  const number = value => Number(value) || 0;
  const total = rows => number(rows[0]?.total);
  async function report(days) {
    if (!periods.has(days)) throw Object.assign(new Error('Invalid reporting period.'), { status: 400 });
    const from = day(days - 1), previous = day(2 * days - 1);
    const step = days <= 30 ? 1 : days <= 90 ? 7 : days <= 180 ? 14 : 30;
    const buckets = [];
    for (let offset = days - 1; offset >= 0; offset -= step)
      buckets.push({ from: day(offset), until: day(Math.max(0, offset - step + 1)) });
    const visitorSeries = step === 1
      ? query('SELECT visit_day AS day,COUNT(*) AS total FROM dashboard_visitors WHERE visit_day>=? GROUP BY visit_day', [from])
      : Promise.all(buckets.map(bucket => query('SELECT COUNT(DISTINCT visitor_hash) AS total FROM dashboard_visitors WHERE visit_day>=? AND visit_day<=?',
        [bucket.from, bucket.until]).then(rows => ({ day: bucket.from, total: total(rows) }))));
    const pageRatings = direction => query(`SELECT p.id,p.titles,p.slug,COUNT(*) AS total,SUM(CASE WHEN r.mood='happy' THEN 1 ELSE 0 END) AS positive
      FROM reactions r JOIN pages p ON p.id=r.page_id WHERE r.created_at>=? AND p.publication_status='published'
      GROUP BY p.id,p.titles,p.slug HAVING COUNT(*)>=5 ORDER BY (1.0*SUM(CASE WHEN r.mood='happy' THEN 1 ELSE 0 END)/COUNT(*)) ${direction},total DESC,p.id LIMIT 100`, [from]);
    const searchTerms = emptyOnly => query(`SELECT term,SUM(total) AS total,SUM(empty_total) AS empty FROM site_search_totals
      WHERE visit_day>=? AND term<>'' GROUP BY term HAVING SUM(total)>=2 ${emptyOnly ? 'AND SUM(empty_total)>0' : ''}
      ORDER BY ${emptyOnly ? 'empty' : 'total'} DESC,term LIMIT 100`, [from]);
    const [users, pages, published, reactions, visitors, before, dailyVisitors, dailyViews, dailyUsers, activeUsers, dailyPublications, rankedPages, workspaces, moods, bestRatings, worstRatings, searches, terms, emptyTerms] = await Promise.all([
      query('SELECT COUNT(*) AS total FROM users'),
      query('SELECT COUNT(*) AS total FROM pages'),
      query("SELECT COUNT(*) AS total FROM pages WHERE publication_status='published'"),
      query('SELECT COUNT(*) AS total FROM reactions'),
      query('SELECT COUNT(DISTINCT visitor_hash) AS total FROM dashboard_visitors WHERE visit_day>=?', [from]),
      query('SELECT COUNT(DISTINCT visitor_hash) AS total FROM dashboard_visitors WHERE visit_day>=? AND visit_day<?', [previous, from]),
      visitorSeries,
      query('SELECT visit_day AS day,SUM(total) AS total FROM site_page_views WHERE visit_day>=? GROUP BY visit_day', [from]),
      query('SELECT DATE(created_at) AS day,COUNT(*) AS total FROM users WHERE created_at>=? GROUP BY DATE(created_at)', [from]),
      query('SELECT COUNT(DISTINCT reader_hash) AS total FROM site_active_readers WHERE visit_day>=?', [from]),
      query('SELECT publication_day AS day,COUNT(*) AS total FROM site_publications WHERE publication_day>=? GROUP BY publication_day', [from]),
      query("SELECT p.id,p.titles,p.slug,SUM(v.total) AS total FROM site_page_views v JOIN pages p ON p.id=v.page_id WHERE v.visit_day>=? AND p.publication_status='published' GROUP BY p.id,p.titles,p.slug ORDER BY total DESC,p.id LIMIT 100", [from]),
      query("SELECT s.name,COUNT(p.id) AS pages,SUM(CASE WHEN p.publication_status='published' THEN 1 ELSE 0 END) AS published,COALESCE(SUM(v.total),0) AS views FROM spaces s LEFT JOIN pages p ON p.space_slug=s.slug LEFT JOIN (SELECT page_id,SUM(total) AS total FROM site_page_views WHERE visit_day>=? GROUP BY page_id) v ON v.page_id=p.id GROUP BY s.slug,s.name ORDER BY s.name", [from]),
      query('SELECT mood,COUNT(*) AS total FROM reactions WHERE created_at>=? GROUP BY mood', [from]),
      pageRatings('DESC'), pageRatings('ASC'),
      query('SELECT SUM(total) AS total FROM site_search_totals WHERE visit_day>=?', [from]),
      searchTerms(false), searchTerms(true),
    ]);
    const asKey = date => date instanceof Date ? date.toISOString().slice(0, 10) : String(date).slice(0, 10);
    const series = [dailyVisitors, dailyViews, dailyUsers, dailyPublications].map(rows => new Map(rows.map(row => [asKey(row.day), number(row.total)])));
    const newUsers = dailyUsers.reduce((sum, row) => sum + number(row.total), 0);
    let cumulative = Math.max(0, total(users) - newUsers);
    const history = [];
    for (let offset = days - 1; offset >= 0; offset -= step) {
      const counts = [0, 0, 0, 0];
      for (let i = offset; i >= Math.max(0, offset - step + 1); i--) {
        const key = day(i);
        series.forEach((entries, index) => { counts[index] += entries.get(key) || 0; });
      }
      cumulative += counts[2];
      history.push({ day: day(offset), visitors: counts[0], views: counts[1], users: cumulative, publications: counts[3] });
    }
    const mapPage = row => ({ id: row.id, title: row.slug, titles: typeof row.titles === 'string' ? JSON.parse(row.titles) : row.titles, total: number(row.total) });
    const rank = rows => rows.map(row => ({ ...mapPage(row), rate: Math.round(100 * number(row.positive) / number(row.total)) }));
    const searchesView = rows => rows.map(row => ({ term: row.term, total: number(row.total), empty: number(row.empty) }));
    return {
      totals: { visitors: total(visitors), users: total(users), pages: total(pages), published: total(published), reactions: total(reactions),
        views: dailyViews.reduce((sum, row) => sum + number(row.total), 0), searches: total(searches), newUsers, activeUsers: total(activeUsers),
        growth: total(before) ? Math.round(1000 * (total(visitors) - total(before)) / total(before)) / 10 : null },
      history, workspaces, moods: Object.fromEntries(moods.map(row => [row.mood, number(row.total)])),
      pages: rankedPages.map(mapPage),
      best: rank(bestRatings), worst: rank(worstRatings),
      searches: searchesView(terms), emptySearches: searchesView(emptyTerms),
    };
  }
  return { viewed, searched, published, report, day };
}

module.exports = { ensureStatisticsSchema, createStatistics };
