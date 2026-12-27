import { memberAnchor, shortName, type Entry, type Section } from "./reference";
import type { sourceIndex } from "./source";
import type { CodeLink } from "./shiki";

const signatureKinds = new Set(["const", "struct", "enum", "refined", "trait", "service", "layer", "bundle"]);
// Generic slices have no concrete element to link. In [u8] link u8 itself.
const identifier = /\[[A-Z]\]|\b[A-Za-z_]\w*(?:\.\w+)*/g;
const inlineIdentifier = new RegExp(/\[\[([\w.]+)\]\]/.source + "|" + identifier.source, "g");
// Scalar names come from the upstream grammar. These four shortcuts lead
// to broader library modules, which retain their module headings.
export function builtinTypes(sections: Map<string, Section>, isBuiltin: (name: string) => boolean) {
    const scalars = new Set([...sections.values()].filter(s =>
        !s.declaration && /^std\.\w+$/.test(s.name) && isBuiltin(shortName(s.name))).map(s => shortName(s.name)));
    const names = [...scalars].sort((a, b) => b[0].localeCompare(a[0]) ||
        a.localeCompare(b, "en", { numeric: true }));
    const modules = new Map<string, string>([
        ["bool", "std.bool"], ["str", "std.text"], ["buf", "std.buf"], ["simd", "std.simd"],
        ...names.map(name => [name, "std." + name] as const), ["[T]", "std.slice"],
    ]);
    if (!scalars.has("bool")) modules.delete("bool");
    const builtins = new Map([...modules].filter(([, name]) => sections.has(name)));
    return { builtins, scalars };
}

function example(block: string, highlight: (code: string) => string) {
    const match = /^<pre><code( class="language-blood")?>(.+)<\/code><\/pre>$/s.exec(block);
    if (!match) return block;
    const [, labeled, text] = match;
    if (!labeled && !/^\s*(?:@derive\(|let\s+\w+\s*[:=])/.test(text)) return block;
    // Undo Bun's code escaping once before Shiki escapes the highlighted tokens.
    const code = text.replaceAll("&lt;", "<").replaceAll("&gt;", ">")
        .replaceAll("&quot;", '"').replaceAll("&amp;", "&");
    return `<pre><code class="language-blood">${highlight(code)}</code></pre>`;
}

export function crosslinks(sections: Map<string, Section>, source: Awaited<ReturnType<typeof sourceIndex>>,
    builtins: Map<string, string>, highlight: (code: string) => string = Bun.escapeHTML) {
    const paths = new Map<string, string>();
    const fieldPaths = new Map<string, string>();
    const signatureNames = new Set<string>();
    function register(name: string, path: string) {
        if (paths.has(name)) throw new Error(`Duplicate API symbol: ${name}`);
        paths.set(name, path);
    }
    function registerEntry(entry: Entry, path: string) {
        register(entry.name, path);
        if (signatureKinds.has(entry.kind)) signatureNames.add(entry.name);
        for (const member of entry.members) {
            const separator = path.includes("#") ? "." : "#";
            const href = path + separator + memberAnchor(member);
            if (member.kind === "field") fieldPaths.set(member.name, href);
            else register(member.name, href);
        }
    }
    for (const section of sections.values()) {
        if (section.declaration) registerEntry(section.declaration, section.path);
        else register(section.name, section.path);
        for (const entry of section.members) registerEntry(entry, section.path + "#" + shortName(entry.name));
    }

    // Fields can share a qualified name with a method. Keep existing method links.
    for (const [name, path] of fieldPaths) if (!paths.has(name)) register(name, path);

    function primitive(word: string, text: string, offset: number) {
        const title = builtins.get(word.startsWith("[") ? "[T]" : word);
        if (!title || text[offset - 1] === "." || text[offset - 1] === "#") return;
        const after = text.slice(offset + word.length);
        if (/^\s*[:(]/.test(after)) return;
        // buf is also a common parameter name. Markdown escapes angle brackets.
        if ((word === "buf" || word === "simd") && !/^\s*(?:<|&lt;)/.test(after)) return;
        return { title, href: "../" + paths.get(title) };
    }

    // The exported path and source namespace may differ (e.g. std.rt functions in std.sync).
    // Avoid a global short-name lookup: e.g. several modules define Options.
    function resolve(entry: Pick<Entry, "name">, word: string, signatureOnly: boolean) {
        const parts = entry.name.split(".");
        parts.pop();
        const candidates = [word];
        if (!signatureOnly) candidates.push(entry.name + "." + word);
        const namespace = source.namespaces.get(entry.name) ?? source.namespaces.get(parts.join("."));
        // A declaration can be exported under a different path from its lexical namespace.
        if (namespace) candidates.push(namespace + "." + word);
        while (parts.length) {
            candidates.push(parts.join(".") + "." + word);
            parts.pop();
        }
        const [alias, ...rest] = word.split(".");
        const exported = source.prelude.get(alias);
        if (exported) candidates.push([exported, ...rest].join("."));
        candidates.push("std." + word);
        const name = candidates.find(n => paths.has(n));
        if (!name || name === entry.name || (signatureOnly && !signatureNames.has(name))) return;
        return { title: name, href: "../" + paths.get(name) };
    }

    function signature(entry: Pick<Entry, "name" | "sig">) {
        const links: CodeLink[] = [];
        for (const match of entry.sig.matchAll(identifier)) {
            const word = match[0];
            const target = primitive(word, entry.sig, match.index) ??
                (/[A-Z]/.test(word) && word.length > 1 ? resolve(entry, word, true) : undefined);
            if (target) links.push({ ...target, start: match.index, end: match.index + word.length });
        }
        return links;
    }

    function documentation(entry: Pick<Entry, "name" | "doc">) {
        const html = Bun.markdown.html(entry.doc, { noHtmlBlocks: true, noHtmlSpans: true });
        return html.replace(/<a\b[^>]*>.*?<\/a>|<pre>.*?<\/pre>|<code>(.*?)<\/code>|\[\[([\w.]+)\]\]/gs,
            (original, code, wiki) => {
                if (original.startsWith("<pre>")) {
                    return `<div class="api-example">${example(original, highlight)}</div>`;
                }
                if (!code && !wiki) return original;
                // Keep prose and ordinary parameter names untouched.
                const link = (word: string, explicit: boolean, offset = 0) => {
                    const target = primitive(word, code ?? word, offset) ??
                        resolve(entry, word, !explicit && !word.includes("."));
                    if (!target) return word;
                    return `<a href="${target.href}" title="${target.title}">${word}</a>`;
                };
                if (wiki) return `<code>${link(wiki, true)}</code>`;
                const text = code.replace(inlineIdentifier,
                    (word: string, symbol: string, offset: number) => symbol ? link(symbol, true) : link(word, false, offset));
                return `<code>${text}</code>`;
            });
    }
    return { paths, fieldPaths, signature, documentation, builtins };
}

// Blood's impl edges also include bounds and method bodies. Match only the
// outer trait and type in "impl<bounds> Trait<arguments> for Type<arguments>".
export function traitImplementations(entries: Entry[], impls: Map<string, Set<string>>,
    links: ReturnType<typeof crosslinks>) {
    const index = new Map<string, Entry[]>();
    for (const entry of entries) {
        if (entry.kind !== "impl") continue;
        const target = /\bfor\s+/.exec(entry.sig);
        if (!target) continue;
        const typeStart = target.index + target[0].length;
        // Walk past trait arguments such as Iter<(u64, std.text.Char)>.
        let traitEnd = entry.sig.slice(0, target.index).trimEnd().length;
        if (entry.sig[traitEnd - 1] === ">") {
            let depth = 0;
            do {
                const char = entry.sig[--traitEnd];
                if (char === ">" && entry.sig[traitEnd - 1] !== "-") depth++;
                if (char === "<") depth--;
            } while (traitEnd && depth);
        }
        const pages = new Set<string>();
        for (const { title, start, end } of links.signature(entry)) {
            if (start !== typeStart && end !== traitEnd) continue;
            if (impls.get(title)?.has(entry.name)) pages.add(title);
        }
        // Built-ins have no caller target. Match the outer type directly,
        // distinguishing slices like [u8] from fixed-size arrays like [u8; 4].
        const type = entry.sig.slice(typeStart).trim();
        const builtin = /^\[[^;]+\]$/.test(type) ? "[T]" : type.split("<", 1)[0];
        const page = links.builtins.get(builtin);
        if (page) pages.add(page);
        for (const title of pages) {
            const list = index.get(title) ?? [];
            list.push(entry);
            index.set(title, list);
        }
    }
    return index;
}

// Callback parameters can contain their own parentheses and effects.
function parameters(sig: string) {
    const start = sig.indexOf("(");
    if (start < 0) return;
    let end = start + 1, depth = 1;
    while (end < sig.length && depth) {
        const char = sig[end++];
        if (char === "(") depth++;
        if (char === ")") depth--;
    }
    if (!depth) return { start, end };
}

// Local layers already have declarations on their service page. Link other
// providers by their full name, since different modules can export a SimClock.
export function serviceRelationships(entries: Entry[], links: ReturnType<typeof crosslinks>) {
    type Layers = Map<string, { name: string; href: string }[]>;
    const provides = new Map<string, string[]>();
    const providers: Layers = new Map();
    const requiredBy = new Map<string, { layers: Set<string>; functions: Set<string> }>();
    const services = new Set(entries.filter(e => e.kind === "service").map(e => e.name));
    for (const entry of entries) {
        const layer = entry.kind === "layer";
        if (!layer && (entry.kind !== "fn" || !entry.sig.includes("needs"))) continue;
        const needs = /\bneeds\s*\{[^}]*\}/g;
        if (!layer) needs.lastIndex = parameters(entry.sig)?.end ?? entry.sig.length;
        const block = needs.exec(entry.sig);
        if (!layer && !block) continue;
        // Layer parameter types precede the final colon. A wrapping layer
        // can require the same service it provides.
        const head = layer ? entry.sig.split(/\b(?:needs|fails)\b/, 1)[0] : "";
        const colon = head.lastIndexOf(":");
        for (const { title, start } of links.signature(entry)) {
            if (!services.has(title)) continue;
            if (block && start >= block.index && start < needs.lastIndex) {
                const users = requiredBy.get(title) ?? { layers: new Set<string>(), functions: new Set<string>() };
                (layer ? users.layers : users.functions).add(entry.name);
                requiredBy.set(title, users);
                continue;
            }
            if (colon < 0 || start <= colon || start >= head.length) continue;
            const provided = provides.get(entry.name) ?? [];
            provided.push(title);
            provides.set(entry.name, provided);
            if (title === entry.name.slice(0, entry.name.lastIndexOf("."))) continue;
            const layers = providers.get(title) ?? [];
            layers.push({ name: entry.name, href: "../" + links.paths.get(entry.name) });
            providers.set(title, layers);
        }
    }
    const includedIn = new Map<string, string[]>();
    for (const bundle of entries) {
        for (const name of bundle.bundleLayers ?? []) {
            const bundles = includedIn.get(name) ?? [];
            bundles.push(bundle.name);
            includedIn.set(name, bundles);
        }
    }
    return { providers, requiredBy, provides, includedIn };
}

export type Usage = { parameters: Set<string>; returns: Set<string> };

// Blood's type edges also cover function bodies. Keep only references linked
// within the public parameter list or return type, including nested generics.
export function usedBy(sections: Map<string, Section>, callers: Map<string, Set<string>>,
    links: ReturnType<typeof crosslinks>) {
    const index = new Map<string, Usage>();
    for (const page of sections.values()) {
        for (const entry of page.members) {
            if (entry.kind !== "fn") continue;
            const sig = entry.sig;
            const params = parameters(sig);
            if (!params) continue;
            const { start, end } = params;
            const result = sig.slice(end).match(/^\s*->\s*.*?(?=\b(?:needs|fails|requires|ensures)\b|[={]|$)/);
            const limit = end + (result?.[0].length ?? 0);
            for (const { title, start: offset } of links.signature(entry)) {
                if (offset <= start || offset >= limit || title === page.name) continue;
                if (!callers.get(title)?.has(entry.name)) continue;
                const usage = index.get(title) ?? { parameters: new Set<string>(), returns: new Set<string>() };
                (offset < end ? usage.parameters : usage.returns).add(entry.name);
                index.set(title, usage);
            }
        }
    }
    return index;
}
