// site.js - 紫夜堂前台。一份文件带完所有页面，靠 <body data-page="..."> 分派。
//
// 只读：这里没有任何 POST/PUT/DELETE。访客能做的只有看和跳转。
//
// 地址规则（很重要）：所有接口与资源**一律相对路径**（api/works、assets/…）。
// 站点同时挂在两个入口上——
//   https://todoo.top/        根入口
//   https://todoo.top/site/   二级前缀入口
// 写成 /api/works 这种绝对路径，在第二个入口下会打到网关根上 404。
//
// 美术资源（首屏主视觉、栏目横幅、徽记、站标）是 vibe-art 出的图，清单在 art/manifest.json，
// 原图在 art/src/（都不进部署包），由 art/export.mjs 导出成 public/assets/art/*.webp。
'use strict';

const $ = (sel, root) => (root || document).querySelector(sel);
const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
// 系统开了「减少动态效果」：星空只画一帧、不视差、不倾斜、入场直接到终态
const STILL = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

/** GET JSON。失败抛出带中文消息的 Error，由各页面的 catch 落到页面上 */
async function api(path) {
  const res = await fetch(path, { headers: { Accept: 'application/json' } });
  const text = await res.text();
  let data = {};
  try { data = text ? JSON.parse(text) : {}; } catch (_) { /* 非 JSON，保持空对象 */ }
  if (!res.ok) throw new Error(data.error || `请求失败（${res.status}）`);
  return data;
}

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

/** ms 时间戳 -> 2026-09-11。dateline 有值时优先用它（人填的，粒度自己定） */
function day(ms) {
  if (!ms) return '';
  const d = new Date(Number(ms));
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
const shown = (item) => item.dateline || day(item.created_at);

const imgUrl = (id) => `api/image?id=${encodeURIComponent(id)}`;

/** 正文：纯文本按空行分段。不解析 HTML —— 后台内容也不给注入的机会 */
function paragraphs(text) {
  return String(text || '')
    .split(/\n{2,}/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => `<p>${esc(s).replace(/\n/g, '<br>')}</p>`)
    .join('');
}

const KINDS = ['works', 'apps', 'news'];
const LABEL = { works: '游戏作品', apps: 'App', news: '资讯' };
const MARK = { works: 'works', apps: 'apps', news: 'journal' };
const NO = { works: '01', apps: '02', news: '03' };
const UNIT = { works: '件', apps: '个', news: '条' };
const DETAIL_PAGE = { works: 'work.html', apps: 'app.html', news: 'post.html' };
const detailHref = (kind, id) => `${DETAIL_PAGE[kind]}?id=${encodeURIComponent(id)}`;
const listHref = (kind) => `${kind}.html`;

const NAV = [
  { href: './', label: '首页', page: 'home' },
  { href: 'works.html', label: '游戏作品', page: 'works' },
  { href: 'apps.html', label: 'App', page: 'apps' },
  { href: 'news.html', label: '资讯', page: 'news' },
  { href: 'about.html', label: '关于', page: 'about' },
];

// ---------- 美术资源 ----------

const ART = 'assets/art/';
// 横幅是 3:1 的宽图，竖屏和入口卡上只露一截。这里记每张图的看点在哪，裁的时候别把它裁掉
const FOCUS = { hero: '70% 45%', works: '62% 50%', apps: '66% 50%', news: '76% 50%', about: '70% 50%' };
const ART_W = { 'hero-key': 1774 };

/** 满幅底图：大屏拿原尺寸，手机拿 960 宽的那份 */
function artImg(name, cls, opts) {
  const o = opts || {};
  return `<img class="${cls}" src="${ART}${name}.webp"`
    + ` srcset="${ART}${name}-960.webp 960w, ${ART}${name}.webp ${ART_W[name] || 1920}w"`
    + ` sizes="${o.sizes || '100vw'}" alt="" aria-hidden="true" decoding="async"`
    + (o.eager ? ' fetchpriority="high"' : ' loading="lazy"')
    + (o.focus ? ` style="object-position:${o.focus}"` : '')
    + '>';
}
const bannerArt = (kind) => `banner-${kind}`;
/** 栏目徽记（透明底）：works 掌机 / apps 手机 / news 孔明灯 */
const emblem = (kind, cls) => `<img class="${cls || 'emblem'}" src="${ART}icon-${kind}.webp" alt="" aria-hidden="true" decoding="async">`;

// ---------- 顶栏 / 页脚 ----------

function renderTopbar(meta, current) {
  const host = $('#topbar');
  if (!host) return;
  const title = meta.site.site_title || '紫夜堂';
  // 主 CTA 指向内容最多的那一栏——没作品时让人点"作品"是空的
  const best = KINDS
    .map((k) => ({ k, n: meta.counts[k] }))
    .sort((a, b) => b.n - a.n)[0];
  host.innerHTML = `
    <header class="topbar">
      <div class="shell topbar-in">
        <a class="logo" href="./"><img src="${ART}logo.webp" width="34" height="34" alt=""><span>${esc(title)}</span></a>
        <nav class="topnav" aria-label="站点导航">
          ${NAV.map((n) => `<a href="${n.href}"${n.page === current ? ' aria-current="page"' : ''}>${esc(n.label)}</a>`).join('')}
        </nav>
        <div class="cta">
          ${best && best.n ? `<a class="pill solid" href="${listHref(best.k)}">看${esc(LABEL[best.k])}</a>` : ''}
          ${meta.site.contact_email ? `<a class="pill" href="mailto:${esc(meta.site.contact_email)}">写邮件</a>` : ''}
        </div>
      </div>
    </header>`;
}

function renderFoot(meta) {
  const host = $('#foot');
  if (!host) return;
  const s = meta.site;
  const title = s.site_title || '紫夜堂';
  const bits = [`<span class="brand"><img src="${ART}logo.webp" alt="" width="22" height="22">© ${new Date().getFullYear()} ${esc(title)}</span>`];
  if (s.contact_email) bits.push(`<a href="mailto:${esc(s.contact_email)}">${esc(s.contact_email)}</a>`);
  if (s.footer_note) bits.push(`<span>${esc(s.footer_note)}</span>`);
  // ICP 备案号：工信部要求在首页底部展示并链回备案查询系统，别删
  if (s.icp) {
    bits.push(`<span class="spacer"></span><a class="icp" href="https://beian.miit.gov.cn/"`
      + ` target="_blank" rel="noreferrer noopener">${esc(s.icp)}</a>`);
  }
  host.innerHTML = `<footer class="foot">
    <div class="shell">
      <div class="foot-big" aria-hidden="true" style="--n:${Array.from(title).length}">${esc(title)}</div>
      <div class="foot-row">${bits.join('')}</div>
    </div>
  </footer>`;
}

// ---------- 首屏 ----------

/**
 * 七个月相：一轮月从娥眉长到满月，排成眉标旁的一串小月亮。
 *
 * 上一版首屏的主视觉就是它（关于页写着"游戏偏小、偏慢，能在一两个晚上玩完"，
 * 七个相位＝七个晚上）。现在主视觉换成了整张画，它退成一个小签名，意思不变。
 *
 * 终止线按真的来算：投影成椭圆，x 半轴 = r·|1-2f|，f 是亮面比例。
 * f 取等差（.10 .25 .40 .55 .70 .85 1）而不是按时间等分——按时间等分是余弦分布，
 * 两头挤成一团，头两个的亮边细到看不见。f > .5 时终止线凸向暗面，弧的走向要翻过来。
 */
function moonPhases() {
  const F = [0.1, 0.25, 0.4, 0.55, 0.7, 0.85, 1];
  return `<span class="phases" aria-hidden="true">${F.map((f, i) => {
    const rx = +(10 * Math.abs(1 - 2 * f)).toFixed(2);
    return `<svg viewBox="-11 -11 22 22" style="--i:${i}"${f === 1 ? ' class="full"' : ''}>`
      + '<circle class="body" r="10"/>'
      + `<path class="lit" d="M0,-10A10,10 0 0,1 0,10A${rx},10 0 0,${f > 0.5 ? 1 : 0} 0,-10Z"/></svg>`;
  }).join('')}</span>`;
}

function renderHero(meta) {
  const s = meta.site;
  const title = s.site_title || '紫夜堂';
  const chars = Array.from(title);

  // 三个模块入口，带真实计数。没有内容的栏目不出现，免得点进去是空的。
  const entries = KINDS
    .filter((k) => meta.counts[k] > 0)
    .map((k, i) => `<a class="pill" style="--d:${i}" href="${listHref(k)}">${esc(LABEL[k])}<span class="n">${meta.counts[k]}</span></a>`);

  const tags = splitTags(s.hero_tags);

  const card = s.author_note ? `
    <div class="card-me">
      ${s.author_avatar_id ? `<img src="${imgUrl(s.author_avatar_id)}" alt="${esc(title)}">` : ''}
      <p><strong>${esc(title)}</strong>　${esc(s.author_note)}</p>
    </div>` : '';

  // 后台传了主视觉就用它，否则用内置的那张（月下浮空岛上的一座堂）
  const bg = s.hero_image_id
    ? `<img class="hero-img" src="${imgUrl(s.hero_image_id)}" alt="" aria-hidden="true" fetchpriority="high">`
    : artImg('hero-key', 'hero-img', { eager: true, focus: FOCUS.hero });

  return `
    <header class="hero">
      <div class="hero-bg" data-parallax=".3">${bg}</div>
      <div class="hero-veil"></div>
      <div class="shell">
        <div class="hero-head">
          <div class="mark tag">${esc(s.site_tagline || '')}</div>
          <div class="hero-since">${moonPhases()}${s.hero_since ? `<span class="mark">${esc(s.hero_since)}</span>` : ''}</div>
        </div>
        <h1 class="wordmark" style="--n:${chars.length}" data-text="${esc(title)}">${chars.map((c, i) => `<span class="ch" style="--i:${i}">${esc(c)}</span>`).join('')}</h1>
        ${entries.length ? `<div class="hero-pills">${entries.join('')}</div>` : ''}
        <div class="hero-foot">
          <div>
            ${s.site_intro ? `<p class="hero-claim">${esc(s.site_intro)}</p>` : ''}
            ${tags.length ? `<div class="hero-tags">${tags.map((t) => `<span class="pill ghost">${esc(t)}</span>`).join('')}</div>` : ''}
          </div>
          ${card}
        </div>
      </div>
      <div class="scroll-cue" aria-hidden="true"><span class="mark">scroll</span><i></i></div>
    </header>`;
}

function splitTags(raw) {
  return String(raw || '').split(/[,，]/).map((t) => t.trim()).filter(Boolean);
}

/**
 * 两条交叉的跑马灯：上面一条是首屏标签 + 副标题，下面一条是栏目英文名。
 * 全是站点设置里本来就有的字，不另编标语。两份一样的轨道首尾相接才能无缝循环。
 */
function renderTicker(meta) {
  const s = meta.site;
  const words = splitTags(s.hero_tags).concat(s.site_tagline ? [s.site_tagline] : []);
  if (!words.length) return '';
  const marks = KINDS.map((k) => MARK[k]).concat(s.hero_since ? [s.hero_since] : []);
  const fill = (list) => { let out = []; while (out.length < 12) out = out.concat(list); return out; };
  const track = (list) => `<div class="ticker-track">${list.map((w) => `<span>${esc(w)}</span><i>✦</i>`).join('')}</div>`;
  const a = fill(words);
  const b = fill(marks);
  return `<div class="ticker-wrap" aria-hidden="true">
    <div class="ticker b">${track(b)}${track(b)}</div>
    <div class="ticker a">${track(a)}${track(a)}</div>
  </div>`;
}

/** 三个栏目的入口卡。有内容的是链接、带条数；没内容的只标「筹备中」，不给链接 */
function renderPortals(meta) {
  const cards = KINDS.map((k, i) => {
    const n = meta.counts[k];
    const live = n > 0;
    const tag = live ? 'a' : 'div';
    return `<${tag} class="portal reveal${live ? '' : ' is-soon'}" style="--d:${i}"${live ? ` href="${listHref(k)}"` : ''}>
      <span class="portal-bg">${artImg(bannerArt(k), 'portal-bg-i', { focus: FOCUS[k], sizes: '(max-width: 960px) 100vw, 34vw' })}</span>
      <span class="portal-no" aria-hidden="true">${NO[k]}</span>
      ${emblem(k, 'portal-icon')}
      <span class="mark">${MARK[k]}</span>
      <strong class="portal-title">${LABEL[k]}</strong>
      <span class="portal-meta">${live
    ? `<span>已发布 ${n} ${UNIT[k]}</span><span class="portal-go" aria-hidden="true">→</span>`
    : '<span><i class="soon-dot"></i>筹备中 · 还没有发布</span>'}</span>
    </${tag}>`;
  });
  return `<section class="section portals"><div class="shell"><div class="portal-grid">${cards.join('')}</div></div></section>`;
}

/** 首页收尾：关于页的头两段压在一张「屋顶看月亮」的图上，链到关于页 */
function renderAboutStrip(meta) {
  const paras = String(meta.site.about_body || '').split(/\n{2,}/).map((x) => x.trim()).filter(Boolean);
  if (!paras.length) return '';
  return `<section class="about-strip">
    ${artImg(bannerArt('about'), 'about-bg', { focus: FOCUS.about })}
    <div class="shell reveal">
      <span class="mark">about</span>
      <p class="about-quote">${esc(paras[0])}</p>
      ${paras[1] ? `<p class="about-more">${esc(paras[1])}</p>` : '<p class="about-more"></p>'}
      <a class="pill solid" href="about.html">关于与联系 →</a>
    </div>
  </section>`;
}

// ---------- 横幅（栏目页 / 详情页 / 关于页） ----------

/**
 * o.art: 底图名；o.focus: 看点位置；o.kind: 带哪个徽记（可空）；
 * o.markHtml: 标题上方那行（已转义）；o.title: 标题（未转义）；o.subHtml: 标题下方（已转义）；o.slim: 详情页用的矮版
 */
function bannerHtml(o) {
  return `<header class="banner${o.slim ? ' slim' : ''}">
    <div class="banner-bg" data-parallax=".25">${artImg(o.art, 'banner-img', { eager: true, focus: o.focus })}</div>
    <div class="banner-veil"></div>
    <div class="shell">
      <div class="banner-mark">${o.kind ? emblem(o.kind, 'emblem float') : ''}<span class="mark">${o.markHtml}</span></div>
      <h1 class="banner-title">${esc(o.title)}</h1>
      ${o.subHtml ? `<div class="banner-sub">${o.subHtml}</div>` : ''}
    </div>
  </header>`;
}

// ---------- 列表片段 ----------

function cardWork(item, href, i) {
  const media = item.cover_id
    ? `<img class="card-cover" src="${imgUrl(item.cover_id)}" alt="${esc(item.title)}封面" loading="lazy">`
    : `<span class="card-cover fallback">${emblem('works')}</span>`;
  const meta = [item.tag, shown(item)].filter(Boolean).map((x) => `<span class="mark">${esc(x)}</span>`).join('');
  const link = item.link_url
    ? `<div class="card-foot"><a href="${esc(item.link_url)}" target="_blank" rel="noreferrer noopener">${esc(item.link_label || '查看')} →</a></div>`
    : '';
  return `<article class="card reveal" style="--d:${i % 3}">
    <a class="card-media" href="${href}" tabindex="-1" aria-hidden="true">${media}</a>
    <div class="card-body">
      ${meta ? `<div class="card-meta">${meta}</div>` : ''}
      <h3 class="card-title"><a href="${href}">${esc(item.title)}</a></h3>
      ${item.summary ? `<p class="card-sub">${esc(item.summary)}</p>` : ''}
      ${link}
    </div>
  </article>`;
}

function cardApp(item, href, i) {
  const icon = item.cover_id
    ? `<img class="app-icon" src="${imgUrl(item.cover_id)}" alt="${esc(item.title)}图标" loading="lazy">`
    : `<span class="app-icon fallback">${emblem('apps')}</span>`;
  const link = item.link_url
    ? `<div class="card-foot"><a href="${esc(item.link_url)}" target="_blank" rel="noreferrer noopener">${esc(item.link_label || '下载')} →</a></div>`
    : '';
  return `<article class="card reveal" style="--d:${i % 3}">
    <div class="app-head">${icon}${item.tag ? `<span class="mark">${esc(item.tag)}</span>` : ''}</div>
    <div class="card-body">
      <h3 class="card-title"><a href="${href}">${esc(item.title)}</a></h3>
      ${item.subtitle ? `<p class="card-sub">${esc(item.subtitle)}</p>` : ''}
      ${item.summary ? `<p class="card-sub">${esc(item.summary)}</p>` : ''}
      ${link}
    </div>
  </article>`;
}

function rowNews(item, href, i) {
  return `<div class="row reveal" style="--d:${Math.min(i, 5)}">
    <div class="row-date">${esc(shown(item))}</div>
    <div class="row-title"><a href="${href}">${esc(item.title)}</a>
      ${item.summary ? `<span class="row-sub">${esc(item.summary)}</span>` : ''}
    </div>
    ${item.tag ? `<span class="mark">${esc(item.tag)}</span>` : '<span></span>'}
  </div>`;
}

function emptyBox(msg) { return `<p class="empty">${esc(msg)}</p>`; }

function emptyArt(kind, msg) {
  return `<div class="empty-art reveal">
    ${emblem(kind, 'emblem float')}
    <div>
      <p class="empty-title">筹备中</p>
      <p>${esc(msg)}</p>
      <a class="pill" href="./">← 回首页</a>
    </div>
  </div>`;
}

function listHtml(kind, items, emptyMsg) {
  if (!items.length) return emptyArt(kind, emptyMsg);
  if (kind === 'news') return `<div class="rows">${items.map((it, i) => rowNews(it, detailHref('news', it.id), i)).join('')}</div>`;
  const card = kind === 'apps' ? cardApp : cardWork;
  return `<div class="grid">${items.map((it, i) => card(it, detailHref(kind, it.id), i)).join('')}</div>`;
}

/** 首页里的一个栏目：徽记 + 编号 + 标题 + 「全部」，下面是最近几条 */
function sectionHtml(kind, items) {
  return `<section class="section">
    <div class="shell">
      <div class="section-head reveal">
        ${emblem(kind)}
        <div class="section-heading">
          <span class="mark"><b>${NO[kind]}</b> / ${MARK[kind]}</span>
          <h2 class="section-title">${LABEL[kind]}</h2>
        </div>
        <a class="section-more" href="${listHref(kind)}">全部${LABEL[kind]} <span aria-hidden="true">→</span></a>
      </div>
      ${listHtml(kind, items, `还没有发布${LABEL[kind]}。`)}
    </div>
  </section>`;
}

// ---------- 页面 ----------

async function pageHome(meta) {
  const [works, apps, news] = await Promise.all([
    api('api/works?limit=6'), api('api/apps?limit=6'), api('api/news?limit=5'),
  ]);
  const lists = { works: works.items, apps: apps.items, news: news.items };
  // 空栏目在首页不单列一节：入口卡上已经标了「筹备中」，再来一块空状态就是重复
  $('#main').innerHTML = renderHero(meta)
    + renderTicker(meta)
    + renderPortals(meta)
    + KINDS.filter((k) => lists[k].length).map((k) => sectionHtml(k, lists[k])).join('')
    + renderAboutStrip(meta);
}

async function pageList(kind) {
  const { items } = await api(`api/${kind}?limit=200`);
  // 页面骨架里只有 #main，栏目容器得自己建——曾经直接取 #list，拿到 null 后整页白屏
  $('#main').innerHTML = bannerHtml({
    art: bannerArt(kind),
    focus: FOCUS[kind],
    kind,
    markHtml: `<b>${NO[kind]}</b> / ${MARK[kind]}`,
    title: LABEL[kind],
    subHtml: `<span class="mark">${items.length ? `共 ${items.length} ${UNIT[kind]}` : '筹备中'}</span>`,
  }) + `<section class="section"><div class="shell">${listHtml(kind, items, `还没有发布${LABEL[kind]}。`)}</div></section>`;
}

async function pageDetail(kind) {
  const id = new URLSearchParams(location.search).get('id');
  const host = $('#main');
  if (!id) throw new Error('地址里少了 id 参数。');

  const { item, shots, prev, next } = await api(`api/${kind}/item?id=${encodeURIComponent(id)}`);
  document.title = `${item.title} · ${LABEL[kind]}`;

  const metaLine = [item.tag, shown(item)].filter(Boolean).map((x) => `<span class="mark">${esc(x)}</span>`).join('');
  const cover = item.cover_id
    ? `<img class="entry-cover reveal" src="${imgUrl(item.cover_id)}" alt="${esc(item.title)}">`
    : '';
  const action = item.link_url
    ? `<p class="entry-action"><a class="pill solid" href="${esc(item.link_url)}" target="_blank" rel="noreferrer noopener">${esc(item.link_label || '前往')} →</a></p>`
    : '';
  const gallery = shots.length
    ? `<div class="shots">${shots.map((s, i) => `<figure class="shot reveal" style="--d:${i % 3}">
         <img src="${imgUrl(s.image_id)}" alt="${esc(s.caption || item.title + '截图')}" loading="lazy">
         ${s.caption ? `<figcaption>${esc(s.caption)}</figcaption>` : ''}
       </figure>`).join('')}</div>`
    : '';
  const link = (it, dir) => (it
    ? `<a href="${detailHref(kind, it.id)}">${dir === 'prev' ? '← ' : ''}${esc(it.title)}${dir === 'next' ? ' →' : ''}</a>`
    : '<span></span>');

  host.innerHTML = bannerHtml({
    art: bannerArt(kind),
    focus: FOCUS[kind],
    kind,
    slim: true,
    markHtml: `<a href="${listHref(kind)}">${MARK[kind]} · 全部${LABEL[kind]}</a>`,
    title: item.title,
    subHtml: metaLine,
  }) + `<article class="entry"><div class="shell">
    ${item.subtitle ? `<p class="entry-sub">${esc(item.subtitle)}</p>` : ''}
    ${cover}
    <div class="prose">${paragraphs(item.body) || `<p>${esc(item.summary || '')}</p>`}</div>
    ${action}
    ${gallery}
    <nav class="pager">${link(prev, 'prev')}${link(next, 'next')}</nav>
  </div></article>`;
}

async function pageAbout(meta) {
  const s = meta.site;
  const rows = [];
  if (s.contact_email) rows.push(['邮箱', `<a href="mailto:${esc(s.contact_email)}">${esc(s.contact_email)}</a>`]);
  if (s.contact_note) rows.push(['其他', esc(s.contact_note)]);
  if (s.icp) rows.push(['ICP 备案', esc(s.icp)]);

  $('#main').innerHTML = bannerHtml({
    art: bannerArt('about'),
    focus: FOCUS.about,
    markHtml: 'about',
    title: '关于与联系',
    subHtml: s.site_tagline ? `<span class="mark">${esc(s.site_tagline)}</span>` : '',
  }) + `<section class="section"><div class="shell">
    <div class="prose reveal">${paragraphs(s.about_body) || emptyBox('还没写关于页的内容。')}</div>
    ${rows.length ? `<div class="rows reveal" style="margin-top:var(--gap)">${rows.map(([k, v]) => (
    `<div class="row"><div class="row-date">${esc(k)}</div><div class="row-title">${v}</div><span></span></div>`
  )).join('')}</div>` : ''}
    <p class="empty note">本站只做展示，不开放评论与留言。有事发邮件。</p>
  </div></section>`;
}

// ---------- 动效 ----------
//
// 全站一个 requestAnimationFrame 循环：星空 + 视差。标签页切到后台时浏览器自己会停掉 rAF。

const FX = {
  layers: [],      // 满幅底图层（hero/banner）：滚动比正文慢
  portals: [],     // 入口卡底图：按卡片在视口中的位置反向漂
  about: null,     // 关于长条底图
  heroShell: null, // 首屏正文：滚动时滞后 + 淡出（夹在"底图慢"和"正文快"之间，纵深才立得起来）
  heroEl: null,
  hp: 0,           // 首屏滚动进度 0..1（lerp 平滑后的当前值）
  px: 0, py: 0, tx: 0, ty: 0,
};

/**
 * 星空：fixed 的一层 canvas，压在满幅底图之上、正文之下（z-index 1）。
 * 星星会闪，滚动时按各自的"远近"慢慢漂（近的漂得快，有纵深）；隔几秒划过一颗流星，
 * 方向和主视觉画里的流星一致（右上往左下）。
 * 30fps 封顶、DPR 封顶 1.5：这是背景，不值得为它烧电。
 */
function initSky() {
  const c = document.createElement('canvas');
  const ctx = c.getContext && c.getContext('2d');
  if (!ctx) return null;
  c.id = 'sky';
  c.setAttribute('aria-hidden', 'true');
  document.body.prepend(c);

  const TINT = ['242,239,255', '196,181,253', '167,139,250'];
  let w = 0;
  let h = 0;
  let stars = [];
  let meteors = [];
  let nextMeteor = 2500;
  let last = -1e9;

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    w = window.innerWidth;
    h = window.innerHeight;
    c.width = Math.round(w * dpr);
    c.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const n = Math.max(60, Math.min(220, Math.round((w * h) / 8000)));
    stars = Array.from({ length: n }, () => ({
      x: Math.random() * w,
      y: Math.random() * h,
      r: Math.random() < 0.07 ? 1.2 + Math.random() * 0.8 : 0.3 + Math.random() * 0.8,
      a: 0.25 + Math.random() * 0.6,
      sp: 0.4 + Math.random() * 1.6,
      ph: Math.random() * 6.283,
      z: 0.02 + Math.random() * 0.1,
      tint: TINT[(Math.random() * TINT.length) | 0],
    }));
  }

  function draw(t) {
    ctx.clearRect(0, 0, w, h);
    const sy = STILL ? 0 : window.scrollY;
    for (const s of stars) {
      const tw = STILL ? 1 : 0.55 + 0.45 * Math.sin(t * 0.001 * s.sp + s.ph);
      const y = (((s.y - sy * s.z) % h) + h) % h;
      const a = s.a * tw;
      ctx.fillStyle = `rgba(${s.tint},${a.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(s.x, y, s.r, 0, 6.283);
      ctx.fill();
      if (s.r > 1.2) { // 亮星带一圈晕
        ctx.fillStyle = `rgba(${s.tint},${(a * 0.12).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(s.x, y, s.r * 4, 0, 6.283);
        ctx.fill();
      }
    }
    if (STILL) return;
    if (t > nextMeteor) {
      meteors.push({
        x: w * (0.35 + Math.random() * 0.65),
        y: h * Math.random() * 0.35,
        vx: -(420 + Math.random() * 320),
        vy: 190 + Math.random() * 170,
        t0: t,
        life: 900 + Math.random() * 600,
      });
      nextMeteor = t + 3500 + Math.random() * 6500;
    }
    meteors = meteors.filter((m) => t - m.t0 < m.life);
    for (const m of meteors) {
      const k = (t - m.t0) / m.life;
      const x = m.x + m.vx * k * 1.6;
      const y = m.y + m.vy * k * 1.6;
      const tx = x - m.vx * 0.3;
      const ty = y - m.vy * 0.3;
      const g = ctx.createLinearGradient(tx, ty, x, y);
      g.addColorStop(0, 'rgba(196,181,253,0)');
      g.addColorStop(1, `rgba(255,255,255,${Math.sin(Math.PI * k).toFixed(3)})`);
      ctx.strokeStyle = g;
      ctx.lineWidth = 1.4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(x, y);
      ctx.stroke();
    }
  }

  resize();
  let timer = 0;
  window.addEventListener('resize', () => {
    clearTimeout(timer);
    timer = setTimeout(() => { resize(); if (STILL) draw(0); }, 150);
  });
  if (STILL) { draw(0); return null; }
  return (t) => { if (t - last < 33) return; last = t; draw(t); };
}

/**
 * 全站视差，一个 rAF 循环里做完。丝滑的两个前提：
 *
 * 1. **先读后写**：getBoundingClientRect 与 style 写入若在同一循环里交替进行，
 *    每次写入都会让下一次读取强制同步布局（layout thrash），滚动就一顿一顿。
 *    这里先把所有 rect 读完，再统一写 transform（transform 只走合成，不碰布局）。
 *    读的都是"没被 JS 加 transform 的父容器"，rect 不受自己写的位移影响。
 * 2. **lerp 平滑**：滚轮是 100px 一格的离散步进，直接写目标值就是一跳一跳。
 *    每层都保留当前值、按比例向目标收（0.12~0.15/帧），步进被摊平成滑动，
 *    iOS 上"滚动中 rAF 暂停、松手恢复"的跳变也被同一个机制兜住。
 */
function parallax() {
  FX.px += (FX.tx - FX.px) * 0.06;
  FX.py += (FX.ty - FX.py) * 0.06;
  const vh = window.innerHeight;
  const half = vh / 2;

  // ---- 读：一次性取完所有矩形 ----
  const jobs = [];
  for (const el of FX.layers) {
    const r = el.parentElement.getBoundingClientRect();
    jobs.push({ el, r, k: Number(el.dataset.parallax) || 0.25 });
  }
  for (const el of FX.portals) {
    jobs.push({ el, r: el.parentElement.getBoundingClientRect(), amp: -7 });
  }
  if (FX.about) jobs.push({ el: FX.about, r: FX.about.parentElement.getBoundingClientRect(), amp: -5 });
  let hero = null;
  if (FX.heroShell && FX.heroEl) hero = FX.heroEl.getBoundingClientRect();

  // ---- 写：只写 transform / opacity ----
  for (const j of jobs) {
    const { el, r } = j;
    if (r.bottom < -60 || r.top > vh + 60) continue; // 视口外的层不白忙
    if (j.k != null) {
      // 满幅底图：滚动速率打折扣（慢于正文 = 远），鼠标反向轻移
      const y = -r.top * j.k;
      el.style.transform = `translate3d(${(-FX.px * 22).toFixed(2)}px,${(y - FX.py * 14).toFixed(2)}px,0)`;
    } else {
      // 卡片/长条底图：卡片中心离视口中心越远，图越往反方向漂。
      // 位移以"层自身高度的百分比"计（translate3d 的百分比参照自身），
      // 层在 CSS 里上下各外扩了一截（inset 负值），漂移才不会露边。
      const target = (((r.top + r.height / 2 - half) / vh)) * j.amp;
      el._py = el._py == null ? 0 : el._py + (target - el._py) * 0.12;
      el.style.transform = `translate3d(0,${el._py.toFixed(2)}%,0)`;
    }
  }
  if (hero && hero.bottom > 0) {
    // 首屏正文：比滚动慢半拍往下沉 + 淡出。底图(0.3x) < 正文(1x - 抵消 0.22x) < 页面(1x)
    const target = Math.min(1, Math.max(0, -hero.top / Math.max(1, hero.height * 0.85)));
    FX.hp += (target - FX.hp) * 0.16;
    FX.heroShell.style.transform = `translate3d(0,${(FX.hp * vh * 0.22).toFixed(1)}px,0)`;
    FX.heroShell.style.opacity = (1 - FX.hp * 0.85).toFixed(3);
  }
}

function startLoop(sky) {
  FX.layers = $$('[data-parallax]');
  FX.portals = $$('.portal-bg');
  FX.about = $('.about-bg');
  FX.heroShell = $('.hero > .shell');
  FX.heroEl = $('.hero');
  if (STILL) return;
  window.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    FX.tx = e.clientX / window.innerWidth - 0.5;
    FX.ty = e.clientY / window.innerHeight - 0.5;
  }, { passive: true });
  const tick = (t) => {
    if (sky) sky(t);
    parallax();
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

/** 顶栏：停在页顶时透明，滚下去收成毛玻璃 */
function initTopbar() {
  const bar = $('.topbar');
  if (!bar) return;
  const sync = () => bar.classList.toggle('is-solid', window.scrollY > 24);
  sync();
  window.addEventListener('scroll', sync, { passive: true });
}

/** 滚进视口才浮上来 */
function initReveal() {
  const els = $$('.reveal:not(.in)');
  if (STILL || !('IntersectionObserver' in window)) { els.forEach((e) => e.classList.add('in')); return; }
  const io = new IntersectionObserver((entries) => {
    for (const en of entries) {
      if (!en.isIntersecting) continue;
      en.target.classList.add('in');
      io.unobserve(en.target);
    }
  }, { rootMargin: '0px 0px -6% 0px', threshold: 0.06 });
  els.forEach((e) => io.observe(e));
}

/** 卡片上跟着指针的那团光（--mx/--my），入口卡另外跟着指针倾斜（--rx/--ry） */
function initPointerFx() {
  for (const el of $$('.portal, .card')) {
    const tilt = !STILL && el.matches('a.portal');
    el.addEventListener('pointermove', (e) => {
      const r = el.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width;
      const y = (e.clientY - r.top) / r.height;
      el.style.setProperty('--mx', `${(x * 100).toFixed(1)}%`);
      el.style.setProperty('--my', `${(y * 100).toFixed(1)}%`);
      if (tilt && e.pointerType === 'mouse') {
        el.style.setProperty('--rx', `${((0.5 - y) * 7).toFixed(2)}deg`);
        el.style.setProperty('--ry', `${((x - 0.5) * 9).toFixed(2)}deg`);
      }
    });
    el.addEventListener('pointerleave', () => {
      el.style.removeProperty('--rx');
      el.style.removeProperty('--ry');
    });
  }
}

// ---------- 启动 ----------

(async function boot() {
  const page = document.body.dataset.page;
  const sky = initSky();
  try {
    const meta = await api('api/site');
    const navKey = { work: 'works', app: 'apps', post: 'news' }[page] || page;
    renderTopbar(meta, navKey);
    renderFoot(meta);
    initTopbar();
    const title = meta.site.site_title || '紫夜堂';
    document.title = page === 'home'
      ? `${title} · ${meta.site.site_tagline || ''}`.trim()
      : `${LABEL[navKey] || '关于'} · ${title}`;

    if (page === 'home') await pageHome(meta);
    else if (page === 'about') await pageAbout(meta);
    else if (KINDS.includes(page)) await pageList(page);
    else if (page === 'work') await pageDetail('works');
    else if (page === 'app') await pageDetail('apps');
    else if (page === 'post') await pageDetail('news');
  } catch (e) {
    $('#main').innerHTML = `<div class="shell page-pad"><p class="empty">${esc(e.message || '页面加载失败')}　`
      + '<a href="./">回首页</a></p></div>';
  }
  initReveal();
  initPointerFx();
  startLoop(sky);
})();
