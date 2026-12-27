import { join } from "node:path";
import type { Section } from "./reference";

const base = "https://mlgent.dev/blood-guide/";
const urls = new Set<string>();

function metadata(path: string, description: string) {
    const url = new URL(path.replace(/(^|\/)index\.html$/, "$1"), base).href;
    urls.add(url);
    return `<link rel="canonical" href="${Bun.escapeHTML(url)}">
<meta name="description" content="${Bun.escapeHTML(description)}">`;
}

export function apiMetadata(section?: Section) {
    if (!section) return metadata("api/index.html", "Blood standard library reference. Search modules, types, functions and their signatures.");
    const doc = section.declaration?.doc.trim().split(/\n\s*\n/)[0] ?? "";
    const text = Bun.markdown.render(doc, { code: () => "" }, { noHtmlBlocks: true, noHtmlSpans: true })
        .replace(/\[\[([\w.]+)\]\]/g, "$1").replace(/\s+/g, " ").trim();
    const summary = text.length > 160 ? text.slice(0, 160).replace(/\s+\S*$/, "") + "…" : text;
    const count = section.children.length + section.members.length;
    return metadata("api/" + section.path, summary ? `${section.name} — ${summary}`
        : `${section.name} in the Blood standard library. ${count} public member${count === 1 ? "" : "s"}.`);
}

export async function writeMetadata(stage: string) {
    const { topics } = await Bun.file(join(stage, "topics.json")).json();
    // mdBook renders the first chapter twice, at its own path and at index.html.
    const head: string[] = [];
    function chapter(id: string, path: string, description: string) {
        const tags = metadata(path, description).replaceAll("{", "&#123;");
        head.push(`{{#if (eq path "${id}.md")}}${tags}{{/if}}`);
    }
    chapter("index", "", topics[0].summary || topics[0].title);
    for (const { id, summary, title } of topics) {
        chapter(id, id === topics[0].id ? "" : id + ".html", summary || title);
    }
    chapter("THIRD-PARTY-NOTICES", "THIRD-PARTY-NOTICES.html", "Credits and licenses for the Blood documentation, examples and site assets.");
    await Bun.write(join(stage, "head.hbs"), head.join("\n"));
    const entries = [...urls].sort().map(url => `  <url><loc>${Bun.escapeHTML(url)}</loc></url>`);
    await Bun.write(join(stage, "sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${entries.join("\n")}
</urlset>\n`);
}
