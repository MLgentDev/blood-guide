import { bloodHighlighter, type CodeLink } from "./shiki";

if (Bun.argv[2] === "supports") {
    process.exit(Bun.argv[3] === "html" ? 0 : 1);
}

type Item = { Chapter?: { content: string; sub_items: Item[]; path: string } };

const [, book] = await Bun.stdin.json();
const version = (await Bun.file("generated/.blood-version").text()).trim();
const highlighter = await bloodHighlighter(version);
const index = await Bun.file(".cache/guide-links.json").json();
const paths = new Map<string, string>(index.paths);
const prelude = new Map<string, string | null>(index.prelude);

// Match a complete path, never a suffix of a local name or an unknown method.
const symbol = /(?<![.\w#])(?:r#)?[a-zA-Z_]\w*(?:\.(?:r#)?[a-zA-Z_]\w*)*/g;
function references(code: string) {
    const links: CodeLink[] = [];
    for (const match of code.matchAll(symbol)) {
        const word = match[0].replaceAll("r#", "");
        const [first, ...rest] = word.split(".");
        const alias = prelude.get(first);
        const title = alias ? [alias, ...rest].join(".") : word;
        const path = paths.get(title);
        if (!path) continue;
        links.push({ title, href: "api/" + path, start: match.index, end: match.index + match[0].length });
    }
    return highlighter.codeLinks(code, links);
}

// Markdown still parses text between inline HTML tags. Encode punctuation so
// smart punctuation and emphasis cannot change commands, operators or paths.
function literal(text: string) {
    return text.replace(/[^\w ]/gu, char => `&#${char.codePointAt(0)};`);
}

function inline(original: string, code: string) {
    const links = references(code);
    if (!links.length) return original;
    let html = "";
    let offset = 0;
    for (const { start, end, title, href } of links) {
        html += literal(code.slice(offset, start));
        html += `<a href="${href}" title="${title}">${literal(code.slice(start, end))}</a>`;
        offset = end;
    }
    return `<code>${html}${literal(code.slice(offset))}</code>`;
}

// Consume fences, headings and existing links before considering inline spans.
const markdown = /^(`{3,}|~{3,})([^\n]*)\n([\s\S]*?)^\1[ \t]*$|^#{1,6} .*$|\[[^\n\]]*\]\([^\n)]*\)|(?<!`)`([^`\n]+)`(?!`)/gm;
function highlight(items: Item[]) {
    for (const { Chapter: chapter } of items) {
        if (!chapter) continue;
        if (chapter.path !== "THIRD-PARTY-NOTICES.md") {
            chapter.content = chapter.content.replace(markdown, (original, fence, info, block, span) => {
                if (span) return inline(original, span);
                if (!fence || info.trim() !== "blood") return original;
                const html = highlighter.render(block, references(block));
                return `<pre><code class="language-blood nohighlight">${html}</code></pre>`;
            });
        }
        highlight(chapter.sub_items);
    }
}
highlight(book.items);
highlighter.dispose();
process.stdout.write(JSON.stringify(book));
