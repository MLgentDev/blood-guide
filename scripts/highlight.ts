import { createHighlighter } from "shiki";

if (Bun.argv[2] === "supports") {
    process.exit(Bun.argv[3] === "html" ? 0 : 1);
}

type Item = { Chapter?: { content: string; sub_items: Item[] } };

async function loadGrammar(version: string) {
    if (!/^[\w.+-]+$/.test(version)) throw new Error("Invalid Blood version");
    const path = `.cache/blood/${version}/blood.tmLanguage.json`;
    const cached = Bun.file(path);
    const exists = await cached.exists();
    const source = exists ? cached : await fetch(
        `https://raw.githubusercontent.com/anomalyco/blood/v${version}/editors/textmate/blood.tmLanguage.json`,
        { signal: AbortSignal.timeout(10000) },
    );
    if (source instanceof Response && !source.ok) throw new Error(`HTTP ${source.status}`);
    const grammar = await source.json();
    if (grammar.scopeName !== "source.blood" || !Array.isArray(grammar.patterns)) {
        throw new Error("Unexpected TextMate grammar");
    }
    const highlighter = await createHighlighter({
        themes: ["github-light", "github-dark"],
        langs: [{ ...grammar, name: "blood" }],
    });
    if (!exists) await Bun.write(path, JSON.stringify(grammar));
    return highlighter;
}

const [, book] = await Bun.stdin.json();
const version = (await Bun.file("generated/.blood-version").text()).trim();
const highlighter = await loadGrammar(version).catch(error => {
    console.warn(`Blood ${version} highlighting unavailable (${error.message}). Using plain code.`);
});

if (highlighter) {
    // Match whole fenced blocks so examples inside other languages are untouched.
    const fence = /^(`{3,}|~{3,})([^\n]*)\n([\s\S]*?)^\1[ \t]*$/gm;
    function highlight(items: Item[]) {
        for (const { Chapter: chapter } of items) {
            if (!chapter) continue;
            chapter.content = chapter.content.replace(fence, (block, _, info, code) => {
                if (info.trim() !== "blood") return block;
                const html = highlighter.codeToHtml(code, {
                    lang: "blood",
                    themes: { light: "github-light", dark: "github-dark" },
                    structure: "inline",
                });
                // Preserve actual newlines for mdBook's clipboard and skip Highlight.js.
                return `<pre><code class="language-blood nohighlight">${html.replaceAll("<br>", "\n")}</code></pre>`;
            });
            highlight(chapter.sub_items);
        }
    }
    highlight(book.items);
    highlighter.dispose();
}

process.stdout.write(JSON.stringify(book));
