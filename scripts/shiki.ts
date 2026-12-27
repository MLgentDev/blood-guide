import { createHighlighter } from "shiki";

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

export async function bloodHighlighter(version: string) {
    const highlighter = await loadGrammar(version).catch(error => {
        console.warn(`Blood ${version} highlighting unavailable (${error.message}). Using plain code.`);
    });
    return {
        render(code: string) {
            if (!highlighter) return Bun.escapeHTML(code);
            const html = highlighter.codeToHtml(code, {
                lang: "blood",
                themes: { light: "github-light", dark: "github-dark" },
                structure: "inline",
            });
            return html.replaceAll("<br>", "\n");
        },
        dispose() { highlighter?.dispose(); },
    };
}
