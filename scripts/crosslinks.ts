import { shortName, type Entry, type Section } from "./reference";
import type { CodeLink } from "./shiki";

const types = new Set(["struct", "enum", "refined", "trait", "service", "layer", "bundle"]);
const identifier = /\b[A-Za-z_]\w*(?:\.\w+)*/g;

export function crosslinks(sections: Map<string, Section>) {
    const paths = new Map<string, string>();
    const typeNames = new Set<string>();
    function register(name: string, path: string) {
        if (paths.has(name)) throw new Error(`Duplicate API symbol: ${name}`);
        paths.set(name, path);
    }
    function registerEntry(entry: Entry, path: string) {
        register(entry.name, path);
        if (types.has(entry.kind)) typeNames.add(entry.name);
        for (const member of entry.members) {
            const separator = path.includes("#") ? "." : "#";
            register(member.name, path + separator + shortName(member.name));
        }
    }
    for (const section of sections.values()) {
        if (section.declaration) registerEntry(section.declaration, section.path);
        else register(section.name, section.path);
        for (const entry of section.members) registerEntry(entry, section.path + "#" + shortName(entry.name));
    }

    // Prefer exact names, then enclosing namespaces and the standard prelude.
    // Avoid a global short-name lookup: e.g. several modules define Options.
    function resolve(entry: Pick<Entry, "name">, word: string, typeOnly: boolean) {
        const parts = entry.name.split(".");
        parts.pop();
        const candidates = [word];
        while (parts.length) {
            candidates.push(parts.join(".") + "." + word);
            parts.pop();
        }
        candidates.push("std." + word);
        const name = candidates.find(n => paths.has(n));
        if (!name || name === entry.name || (typeOnly && !typeNames.has(name))) return;
        return { title: name, href: "../" + paths.get(name) };
    }

    function signature(entry: Pick<Entry, "name" | "sig">) {
        const links: CodeLink[] = [];
        for (const match of entry.sig.matchAll(identifier)) {
            const word = match[0];
            if (!/[A-Z]/.test(word) || word.length === 1) continue;
            const target = resolve(entry, word, true);
            if (target) links.push({ ...target, start: match.index, end: match.index + word.length });
        }
        return links;
    }

    function documentation(entry: Pick<Entry, "name" | "doc">) {
        const html = Bun.markdown.html(entry.doc, { noHtmlBlocks: true, noHtmlSpans: true });
        return html.replace(/<a\b[^>]*>.*?<\/a>|<pre>.*?<\/pre>|<code>(.*?)<\/code>|\[\[([\w.]+)\]\]/gs,
            (original, code, wiki) => {
                if (!code && !wiki) return original;
                // Keep prose and ordinary parameter names untouched.
                const link = (word: string, explicit: boolean) => {
                    const target = resolve(entry, word, !explicit && !word.includes("."));
                    if (!target) return word;
                    return `<a href="${target.href}" title="${target.title}">${word}</a>`;
                };
                if (wiki) return `<code>${link(wiki, true)}</code>`;
                const text = code.replace(/\[\[([\w.]+)\]\]|\b[A-Za-z_]\w*(?:\.\w+)*/g,
                    (word: string, symbol: string) => symbol ? link(symbol, true) : link(word, false));
                return `<code>${text}</code>`;
            });
    }
    return { paths, signature, documentation };
}
