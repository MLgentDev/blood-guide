import { join } from "node:path";
import { book } from "../book.toml";
import type { Section } from "./reference";

const base = "https://mlgent.dev/blood-guide/";
const image = base + "preview.png";
const imageAlt = Bun.escapeHTML(book.title + " — Community edition");
const urls = new Set<string>();

function metadata(path: string, title: string, description: string) {
    const url = new URL(path.replace(/(^|\/)index\.html$/, "$1"), base).href;
    urls.add(url);
    const href = Bun.escapeHTML(url);
    const headline = Bun.escapeHTML(title);
    const summary = Bun.escapeHTML(description);
    return `<link rel="canonical" href="${href}">
<meta name="description" content="${summary}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="${Bun.escapeHTML(book.title)}">
<meta property="og:url" content="${href}">
<meta property="og:title" content="${headline}">
<meta property="og:description" content="${summary}">
<meta property="og:image" content="${image}">
<meta property="og:image:type" content="image/png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${imageAlt}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${headline}">
<meta name="twitter:description" content="${summary}">
<meta name="twitter:image" content="${image}">
<meta name="twitter:image:alt" content="${imageAlt}">`;
}

export function apiMetadata(section?: Section, title = section?.name) {
    if (!section) return metadata("api/index.html", "Blood Standard Library", "Blood standard library reference. Search modules, types, functions and their signatures.");
    const doc = section.declaration?.doc.trim().split(/\n\s*\n/)[0] ?? "";
    const text = Bun.markdown.render(doc, { code: () => "" }, { noHtmlBlocks: true, noHtmlSpans: true })
        .replace(/\[\[([\w.]+)\]\]/g, "$1").replace(/\s+/g, " ").trim();
    const summary = text.length > 160 ? text.slice(0, 160).replace(/\s+\S*$/, "") + "…" : text;
    const count = section.children.length + section.members.length;
    return metadata("api/" + section.path, title + " – Blood Standard Library", summary ? `${section.name} — ${summary}`
        : `${section.name} in the Blood standard library. ${count} public member${count === 1 ? "" : "s"}.`);
}

export async function writeMetadata(stage: string) {
    const { topics } = await Bun.file(join(stage, "topics.json")).json();
    // mdBook renders the first chapter twice, at its own path and at index.html.
    const head: string[] = [];
    function chapter(id: string, path: string, title: string, description: string) {
        const tags = metadata(path, title, description).replaceAll("{", "&#123;");
        head.push(`{{#if (eq path "${id}.md")}}${tags}{{/if}}`);
    }
    chapter("index", "", book.title, topics[0].summary || topics[0].title);
    for (const { id, summary, title } of topics) {
        const first = id === topics[0].id;
        chapter(id, first ? "" : id + ".html", first ? book.title : title, summary || title);
    }
    chapter("THIRD-PARTY-NOTICES", "THIRD-PARTY-NOTICES.html", "Third-party notices", "Credits and licenses for the Blood documentation, examples and site assets.");
    await Bun.write(join(stage, "head.hbs"), head.join("\n"));
    const entries = [...urls].sort().map(url => `  <url><loc>${Bun.escapeHTML(url)}</loc></url>`);
    await Bun.write(join(stage, "sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${entries.join("\n")}
</urlset>\n`);
}
