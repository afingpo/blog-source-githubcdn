// 生成 src/posts/index.json：
// 由 frontmatter 派生的文章索引（元数据 + 路径），/p/<slug> 查表与 /api/posts 列表共用。
// 同时校验 slug 唯一性与完整性，校验失败退出码非0。
// 用法：编辑文章后在本目录执行 `pnpm gen-index`（或 node gen-index.mjs）。
import { readdirSync, readFileSync, writeFileSync, statSync } from "node:fs";
import { join, relative, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { load as loadYaml } from "js-yaml";

const repoRoot = dirname(fileURLToPath(import.meta.url));
const postsDir = join(repoRoot, "src", "posts");
const outFile = join(postsDir, "index.json");

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    if (name.startsWith("_")) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else if (name.endsWith(".dj")) out.push(p);
  }
  return out;
}

function frontmatter(src) {
  if (!src.startsWith("---")) return [{}, src];
  const m = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(src);
  if (!m) return [{}, src];
  try {
    return [loadYaml(m[1]) ?? {}, src.slice(m[0].length)];
  } catch (e) {
    console.error("YAML 解析失败:", e.message);
    process.exit(1);
  }
}

const day = (v) =>
  v == null ? null : v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10);

// 与 astroBlog transformers.ts getReadingTime 同算法
function readingTime(text) {
  if (!text.trim()) return { words: 0, minutes: 0 };
  const clean = text.trim();
  const zh = (clean.match(/[\u4e00-\u9fa5]/g) || []).length;
  const en = (clean.match(/[a-zA-Z0-9_\u00C0-\u024F]+/g) || []).length;
  const words = zh + en;
  return { words, minutes: Math.max(1, Math.ceil(words / 300)) };
}

const errors = [];
const seen = new Map();
const posts = [];

for (const file of walk(postsDir)) {
  const rel = relative(repoRoot, file).replaceAll("\\", "/");
  const [data, body] = frontmatter(readFileSync(file, "utf8"));
  const slug = typeof data.slug === "string" ? data.slug.trim() : "";
  if (!slug) {
    errors.push(`${rel}: 缺少 slug`);
    continue;
  }
  if (seen.has(slug)) errors.push(`${rel}: slug "${slug}" 与 ${seen.get(slug)} 重复`);
  seen.set(slug, rel);
  if (data.draft === true || slug === "template") continue;

  const published = day(data.published);
  const updated = day(data.updated);
  if (!published) {
    errors.push(`${rel}: 缺少 published`);
    continue;
  }
  const { words, minutes } = readingTime(body);
  posts.push({
    slug,
    path: rel,
    title: typeof data.title === "string" && data.title ? data.title : slug,
    author: Array.isArray(data.author)
      ? data.author.map(String)
      : data.author != null
        ? [String(data.author)]
        : ["涵哲子"],
    published,
    updated,
    desc:
      typeof data.desc === "string"
        ? data.desc
        : typeof data.description === "string"
          ? data.description
          : "",
    tags: Array.isArray(data.tags) ? data.tags.map(String).filter(Boolean) : [],
    category: typeof data.category === "string" ? data.category : "",
    image: typeof data.image === "string" ? data.image : "",
    words,
    minutes,
    sortKey: data.sync === true ? (updated ?? published) : published,
  });
}

if (errors.length) {
  errors.forEach((e) => console.error("✗", e));
  process.exit(1);
}

posts.sort((a, b) => (a.sortKey < b.sortKey ? 1 : a.sortKey > b.sortKey ? -1 : 0));
const out = posts.map(({ sortKey, ...rest }) => rest);
writeFileSync(outFile, `${JSON.stringify(out, null, 2)}\n`);
console.log(`✓ ${out.length} 篇 → src/posts/index.json`);
