// store/stats.js - 访问统计。
//
// 为什么有这个文件：需求文档 §6 原本把"访客统计面板"列为决定不做，理由是
// "想看流量去看 nginx 日志"。那条理由在当前架构下不成立——网关是全机共用的，
// todoo.top 下所有子系统的请求混在同一份 access log 里，而且日志只有
// work.html?id=12 这种路径，答不出"哪一条作品被人点开过"。§6 已按它自己的
// 规矩改过（见 FR-11），推翻的只有后台面板那半条：**前台仍然一个数字都不露**。
//
// 三条设计底线：
//   1. 计数发生在服务端出页面时（routes/static.js），**不做前端埋点**——
//      埋点要一个 POST 接口，那会正面违反"前台只读、GET 之外一律 405"。
//   2. 只存按天聚合，不存逐条访问日志（见 db.js 的建表注释）。
//   3. 不存 IP、不存 UA、不种 cookie。独立访客靠当日盐哈希判重，隔日即删。
'use strict';

const crypto = require('node:crypto');
const path = require('node:path');
const { db, SECRET } = require('./db');
const content = require('./content');

// 聚合行留多久、指纹留多久。指纹只用来回答"今天见过没"，隔天就是垃圾。
const KEEP_DAYS = 400;
const SEEN_DAYS = 2;

// 报表一次最多出多少行。再多也没人看得完，且能挡住构造出来的超长 page 键刷爆响应。
const TOP_PAGES = 50;
const TOP_REFS = 30;

// 爬虫 UA。空 UA 也算——真浏览器一定会发这个头。
// 认出来不是为了丢掉，是为了**单独列一栏**：新域名上线初期爬虫占绝大多数流量，
// 混进访客数里整个面板的数字都是假的；悄悄丢掉又看不见噪音有多大。
const BOT = /bot|crawl|spider|slurp|bingpreview|headless|phantom|curl|wget|python-requests|okhttp|scrapy|semrush|ahrefs|petalbot|bytespider|facebookexternalhit|embedly|monitor|uptime|pingdom/i;

// 详情页文件名 -> kind。故意换成 works/apps/news 三个 kind 名当 page 键前缀，
// 这样出报表查标题时能直接复用 content.isKind() 那道白名单闸门。
const DETAIL = { work: 'works', app: 'apps', post: 'news' };

const PAGE_LABEL = {
  home: '首页',
  works: '游戏作品',
  apps: 'App 介绍',
  news: '产品资讯',
  about: '关于与联系',
  404: '（找不到的地址）',
};
const KIND_LABEL = { works: '作品', apps: 'App', news: '资讯' };
const KIND_PAGE = { works: 'work.html', apps: 'app.html', news: 'post.html' };

// ---------- 日期 ----------
// 一律服务器本地日。跨时区没有意义：看数字的就我一个，在哪个时区就按哪个时区算。

function dayKey(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
const today = () => dayKey(new Date());

function shiftDay(day, n) {
  const d = new Date(`${day}T00:00:00`);
  d.setDate(d.getDate() + n);
  return dayKey(d);
}

// ---------- 页面键 ----------

/**
 * 由命中的文件名 + 查询串推出 page 键。
 *   /            -> home          /works        -> works
 *   /work.html?id=12 -> works:12  /nope         -> 404（由调用方传 '404'）
 * 详情页缺 id 或 id 非法时退回原文件名，不假装它是某条内容。
 */
function pageKey(file, query) {
  const base = path.basename(String(file || '')).replace(/\.html$/i, '');
  if (!base || base === 'index') return 'home';
  const kind = DETAIL[base];
  if (!kind) return base;
  const id = Number((query || {}).id);
  return Number.isInteger(id) && id > 0 ? `${kind}:${id}` : base;
}

// ---------- 写入 ----------

const bump = (sql) => db.prepare(sql);
const upDay = bump(`INSERT INTO stats_day (day, views, visitors, bots) VALUES (?, ?, ?, ?)
  ON CONFLICT(day) DO UPDATE SET
    views = views + excluded.views,
    visitors = visitors + excluded.visitors,
    bots = bots + excluded.bots`);
const upPage = bump(`INSERT INTO stats_page (day, page, views) VALUES (?, ?, 1)
  ON CONFLICT(day, page) DO UPDATE SET views = views + 1`);
const upRef = bump(`INSERT INTO stats_ref (day, host, views) VALUES (?, ?, 1)
  ON CONFLICT(day, host) DO UPDATE SET views = views + 1`);
const seen = bump('INSERT OR IGNORE INTO stats_seen (day, fp) VALUES (?, ?)');

// 惰性清理：日子一变就跑一次，一天最多一次，用不着定时器。
let purgedOn = '';
function purge(day) {
  if (purgedOn === day) return;
  purgedOn = day;
  db.prepare('DELETE FROM stats_seen WHERE day < ?').run(shiftDay(day, -SEEN_DAYS));
  const old = shiftDay(day, -KEEP_DAYS);
  for (const t of ['stats_day', 'stats_page', 'stats_ref']) {
    db.prepare(`DELETE FROM ${t} WHERE day < ?`).run(old);
  }
}

/** referer 里只取域名，取不出来或与本站同域就当"直接访问"（站内跳转不是来源） */
function refHost(referer, selfHost) {
  if (!referer) return '';
  let h;
  try { h = new URL(String(referer)).hostname.toLowerCase(); } catch (_) { return ''; }
  if (!h) return '';
  const self = String(selfHost || '').toLowerCase().replace(/:\d+$/, '').replace(/^\[|\]$/g, '');
  return h === self ? null : h;
}

/**
 * 记一次页面访问。**绝不抛异常**——统计挂了不能影响出页面。
 * 调用方（routes/static.js）外面还包了一层 try/catch，这里是第二道。
 */
function hit({ page, ip, ua, referer, host }) {
  try {
    const day = today();
    purge(day);

    const agent = String(ua || '');
    // 爬虫只计 bots，不碰页面/来源/指纹三张表——保持它们是干净的人类数据
    if (!agent || BOT.test(agent)) {
      upDay.run(day, 0, 0, 1);
      return;
    }

    // 指纹：存的不是 IP。盐里带日期 -> 隔天的哈希关联不起来。
    const fp = crypto.createHash('sha256')
      .update(SECRET).update(day).update(String(ip || '')).update(agent)
      .digest('hex').slice(0, 16);

    db.exec('BEGIN IMMEDIATE');
    try {
      const fresh = Number(seen.run(day, fp).changes) === 1;
      upDay.run(day, 1, fresh ? 1 : 0, 0);
      upPage.run(day, String(page || 'home').slice(0, 64));
      const rh = refHost(referer, host);
      if (rh !== null) upRef.run(day, rh.slice(0, 120));
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  } catch (e) {
    // 数字少一条没关系，页面出不来才是事故
    console.error('[stats]', e && e.message);
  }
}

// ---------- 读取 ----------

/** page 键 -> 给人看的标题与前台地址。内容已删就回落成键本身 */
function decorate(rows) {
  const want = { works: [], apps: [], news: [] };
  for (const r of rows) {
    const [k, id] = String(r.page).split(':');
    if (want[k] && id) want[k].push(Number(id));
  }
  const titles = {};
  for (const k of content.KINDS) {
    if (want[k].length) titles[k] = content.titlesByIds(k, want[k]);
  }
  return rows.map((r) => {
    const [k, id] = String(r.page).split(':');
    if (id && content.isKind(k)) {
      const t = (titles[k] || {})[Number(id)];
      return {
        page: r.page,
        kind: k,
        label: t ? `${KIND_LABEL[k]} · ${t}` : `${KIND_LABEL[k]} · 已删除 #${id}`,
        href: t ? `${KIND_PAGE[k]}?id=${Number(id)}` : '',
        views: r.views,
      };
    }
    // 用 hasOwnProperty 查表：page 键虽然只可能来自 public/ 下真实存在的文件名，
    // 但 'constructor' 这种键会从原型上取到函数，白白给自己留个坑。
    const known = Object.prototype.hasOwnProperty.call(PAGE_LABEL, r.page);
    // '404' 有标签但**没有地址**——链到 404.html 只会打开一个真的 404
    const href = r.page === 'home' ? './' : (known && r.page !== '404' ? `${r.page}.html` : '');
    return { page: r.page, kind: '', label: known ? PAGE_LABEL[r.page] : r.page, href, views: r.views };
  });
}

/**
 * 管理台面板的全部数据。days 夹在 1..365，默认 30。
 *
 * totals.visitors 是**逐日访客数之和**：同一个人连来三天算三次。想要真·跨天去重，
 * 就得存一个跨天可关联的长期标识——那正是这套设计不肯做的事。所以口径叫
 * "按天去重"，管理台上也必须这么写，不能只写"访客"。
 */
function overview(days) {
  const n = Math.min(Math.max(Number(days) || 30, 1), 365);
  const to = today();
  const from = shiftDay(to, -(n - 1));

  const rows = db.prepare(
    'SELECT day, views, visitors, bots FROM stats_day WHERE day >= ? AND day <= ? ORDER BY day ASC',
  ).all(from, to);
  const byDay = Object.fromEntries(rows.map((r) => [r.day, r]));

  // 空缺的日子在服务端补 0，前端画图不用自己填洞
  const daily = [];
  const totals = { views: 0, visitors: 0, bots: 0 };
  for (let i = 0, d = from; i < n; i += 1, d = shiftDay(d, 1)) {
    const r = byDay[d] || {};
    const one = { day: d, views: r.views || 0, visitors: r.visitors || 0, bots: r.bots || 0 };
    totals.views += one.views;
    totals.visitors += one.visitors;
    totals.bots += one.bots;
    daily.push(one);
  }

  const pages = db.prepare(
    `SELECT page, SUM(views) AS views FROM stats_page WHERE day >= ? AND day <= ?
      GROUP BY page ORDER BY views DESC, page ASC LIMIT ${TOP_PAGES}`,
  ).all(from, to);

  const refs = db.prepare(
    `SELECT host, SUM(views) AS views FROM stats_ref WHERE day >= ? AND day <= ?
      GROUP BY host ORDER BY views DESC, host ASC LIMIT ${TOP_REFS}`,
  ).all(from, to);

  return { days: n, range: { from, to }, totals, daily, pages: decorate(pages), refs };
}

module.exports = { pageKey, hit, overview };
