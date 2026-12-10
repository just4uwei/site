#!/usr/bin/env node
// art/export.mjs - 把 art/src/ 里的原图（vibe-art 出的 PNG）导出成线上用的尺寸与格式。
//
// 用法：node art/export.mjs        （需要 PATH 里有 ffmpeg）
//
// 为什么要这一步：模型出的是 PNG 原图，首屏那张 1774×887 就有好几 MB，
// 直接上线首页要多等好几秒。这里统一转成 WebP（透明底的徽记带 alpha），
// 大图另出一份 960 宽给手机，页面用 srcset 自己挑。
//
// 原图和本脚本都在 art/ 下，**不进部署包**（deploy/pack.sh 的 ITEMS 里没有 art）；
// 进包的只有导出结果 public/assets/art/。换图流程：改 manifest.json → art_batch 重出 →
// 再跑一遍本脚本。
import { execFileSync } from 'node:child_process';
import { mkdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const SRC = join(HERE, 'src');
const OUT = join(HERE, '..', 'public', 'assets', 'art');
mkdirSync(OUT, { recursive: true });

// [原图, 产物, 宽, 额外参数]
const WIDE = ['hero-key', 'banner-works', 'banner-apps', 'banner-news', 'banner-about'];
const JOBS = [
  ['hero-key', 'hero-key.webp', 1774],
  ...WIDE.slice(1).map((n) => [n, `${n}.webp`, 1920]),
  // 手机版：竖屏上大图按 cover 只露中间一截，960 宽在 3 倍屏上也够用
  ...WIDE.map((n) => [n, `${n}-960.webp`, 960]),
  // 徽记：页面上最大约 160px，按 2 倍屏给 320
  ...['icon-works', 'icon-apps', 'icon-news'].map((n) => [n, `${n}.webp`, 320, 'alpha']),
  // 站标：顶栏约 30px，给 96 够 3 倍屏；favicon 用 PNG（老浏览器不认 WebP 图标）
  ['logo', 'logo.webp', 96, 'alpha'],
  ['logo', 'logo-64.png', 64, 'png'],
  ['logo', 'logo-192.png', 192, 'png'],
];

const kb = (p) => `${Math.round(statSync(p).size / 1024)} KB`;

for (const [src, out, w, kind] of JOBS) {
  const input = join(SRC, `${src}.png`);
  const output = join(OUT, out);
  const args = ['-hide_banner', '-loglevel', 'error', '-y', '-i', input,
    '-vf', `scale=${w}:-2:flags=lanczos`];
  if (kind === 'png') args.push('-c:v', 'png', '-pix_fmt', 'rgba');
  else if (kind === 'alpha') args.push('-c:v', 'libwebp', '-quality', '88', '-pix_fmt', 'yuva420p');
  else args.push('-c:v', 'libwebp', '-quality', '80', '-compression_level', '6');
  args.push(output);
  execFileSync('ffmpeg', args, { stdio: 'inherit' });
  console.log(`${out.padEnd(24)} ${String(w).padStart(5)}w  ${kb(output)}`);
}
