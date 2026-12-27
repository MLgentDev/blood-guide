import { createHighlighter, splitTokens, type ShikiTransformer } from "shiki";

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
        isBuiltin(name: string) {
            if (!highlighter) return /^(?:bool|[ui](?:8|16|32|64)|f(?:16|32|64))$/.test(name);
            const { tokens } = highlighter.codeToTokens(name, {
                lang: "blood", theme: "github-light", includeExplanation: "scopeName",
            });
            return tokens[0][0]?.explanation?.some(part =>
                part.scopes.some(scope => scope.scopeName === "support.type.primitive.blood")) ?? false;
        },
        // Use the upstream grammar to exclude comments and string literals.
        codeLinks(code: string, links: CodeLink[]) {
            if (!highlighter || !links.length) return [];
            const { tokens } = highlighter.codeToTokens(code, {
                lang: "blood", theme: "github-light", includeExplanation: "scopeName",
            });
            const excluded = tokens.flat().filter(token => token.explanation?.some(part =>
                part.scopes.some(scope => /^(comment|string)\./.test(scope.scopeName))));
            return links.filter(link => !excluded.some(token =>
                token.offset < link.end && token.offset + token.content.length > link.start));
        },
        render(code: string, links: CodeLink[] = []) {
            if (!highlighter) return Bun.escapeHTML(code);
            const html = highlighter.codeToHtml(code, {
                lang: "blood",
                themes: { light: "github-light", dark: "github-dark" },
                structure: "inline",
                transformers: links.length ? [linkTokens(links)] : [],
            });
            return html.replaceAll("<br>", "\n");
        },
        dispose() { highlighter?.dispose(); },
    };
}

export type CodeLink = { start: number; end: number; href: string; title: string };

// Shiki can split a qualified name across several spans, or include spaces
// and punctuation in a span. Wrap only the requested range in a single link.
function linkTokens(links: CodeLink[]): ShikiTransformer {
    const boundaries = new Map<number, number>();
    return {
        tokens(tokens) {
            return splitTokens(tokens, links.flatMap(({ start, end }) => [start, end]));
        },
        span(_node, _line, _col, _parent, token) {
            const index = this.root.children.length;
            boundaries.set(token.offset, index);
            boundaries.set(token.offset + token.content.length, index + 1);
        },
        root(root) {
            // Inline Shiki output is a flat list of spans. Work backwards so
            // replacing several spans with one anchor preserves earlier indexes.
            for (const { start, end, href, title } of links.toReversed()) {
                const from = boundaries.get(start);
                const to = boundaries.get(end);
                if (from === undefined || to === undefined) continue;
                const children = root.children.slice(from, to).filter(node => node.type === "element");
                root.children.splice(from, to - from, { type: "element", tagName: "a", properties: { href, title }, children });
            }
        },
    };
}
