import { bloodHighlighter } from "./shiki";

if (Bun.argv[2] === "supports") {
    process.exit(Bun.argv[3] === "html" ? 0 : 1);
}

type Item = { Chapter?: { content: string; sub_items: Item[] } };

const [, book] = await Bun.stdin.json();
const version = (await Bun.file("generated/.blood-version").text()).trim();
const highlighter = await bloodHighlighter(version);

// Match whole fenced blocks so examples inside other languages are untouched.
const fence = /^(`{3,}|~{3,})([^\n]*)\n([\s\S]*?)^\1[ \t]*$/gm;
function highlight(items: Item[]) {
    for (const { Chapter: chapter } of items) {
        if (!chapter) continue;
        chapter.content = chapter.content.replace(fence, (block, _, info, code) => {
            if (info.trim() !== "blood") return block;
            return `<pre><code class="language-blood nohighlight">${highlighter.render(code)}</code></pre>`;
        });
        highlight(chapter.sub_items);
    }
}
highlight(book.items);
highlighter.dispose();
process.stdout.write(JSON.stringify(book));
