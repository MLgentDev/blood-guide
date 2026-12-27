import type { Entry } from "./reference";

// 'blood show' supplies the file, but no original line offsets. Read the
// matching release once, keeping only the standard library in the local cache.
async function sources(version: string): Promise<Record<string, string>> {
    if (!/^[\w.+-]+$/.test(version)) throw new Error("Invalid Blood version");
    const cache = Bun.file(`.cache/blood/${version}/std.json`);
    if (await cache.exists()) return cache.json();
    const response = await fetch(`https://codeload.github.com/anomalyco/blood/tar.gz/refs/tags/v${version}`, {
        signal: AbortSignal.timeout(60000),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const archive = new Bun.Archive(await response.arrayBuffer());
    const files = await archive.files("*/std/**/*.blood");
    const texts: Record<string, string> = {};
    for (const [path, file] of files) {
        texts[path.slice(path.indexOf("/") + 1)] = await file.text();
    }
    if (!Object.keys(texts).length) throw new Error("No standard library sources in release");
    await Bun.write(cache, JSON.stringify(texts));
    return texts;
}

const normalizeImpl = (sig: string) => sig.replace(/r#|\b(?:\w+\.)+|\s+/g, "");

function indexFile(source: string) {
    const lines = new Map<string, { line: number; namespace: string; prelude: boolean } | null>();
    const rows = source.split("\n");
    function add(name: string, line: number) {
        // Never guess between two declarations with the same spelling.
        let start = line - 1;
        while (start > 0 && rows[start - 1].startsWith("@")) start--;
        const prelude = rows.slice(start, line).some(row => /^@prelude\b/.test(row));
        lines.set(name, lines.has(name) ? null : { line, namespace, prelude });
    }
    let namespace = "";
    for (const [i, raw] of rows.entries()) {
        const line = raw.replaceAll("r#", "");
        const scope = line.match(/^namespace\s+([\w.]+)/);
        if (scope) namespace = scope[1];
        if (/^impl\b/.test(line)) {
            add(normalizeImpl(line.split("{")[0]), i + 1);
            continue;
        }
        const match = line.match(/^(?:@\w+(?:\([^)]*\))?\s+|\w+\s+)*(?:fn|enum|trait|type|struct|service|layer|const)\s+([\w.]+)/);
        if (!match) continue;
        const name = match[1];
        if (name.includes(".")) add(name, i + 1);
        if (namespace) add(namespace + "." + name, i + 1);
    }
    return lines;
}

export async function sourceIndex(entries: Entry[], version: string) {
    const lines = new Map<string, number>();
    const namespaces = new Map<string, string>();
    const prelude = new Map<string, string | null>();
    try {
        const files = await sources(version);
        const indexes = new Map<string, ReturnType<typeof indexFile>>();
        for (const entry of entries) {
            if (!files[entry.file]) continue;
            if (!indexes.has(entry.file)) indexes.set(entry.file, indexFile(files[entry.file]));
            const key = entry.kind === "impl" ? normalizeImpl(entry.sig) : entry.name;
            const match = indexes.get(entry.file)!.get(key);
            if (!match) continue;
            lines.set(entry.name, match.line);
            namespaces.set(entry.name, match.namespace);
            if (match.prelude) {
                const alias = entry.name.split(".").at(-1)!;
                prelude.set(alias, prelude.has(alias) ? null : entry.name);
            }
        }
    } catch (error) {
        console.warn(`Blood ${version} source locations unavailable (${error}). Using file links.`);
    }
    return { lines, namespaces, prelude };
}

// The exported path and source namespace may differ (e.g. std.rt functions in std.sync).
// Avoid a global short-name lookup: e.g. several modules define Options.
export function resolveName(source: Awaited<ReturnType<typeof sourceIndex>>, symbols: ReadonlyMap<string, unknown>,
    owner: string, word: string, signatureOnly: boolean) {
    const parts = owner.split(".");
    parts.pop();
    const candidates = [word];
    if (!signatureOnly) candidates.push(owner + "." + word);
    const namespace = source.namespaces.get(owner) ?? source.namespaces.get(parts.join("."));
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
    return candidates.find(n => symbols.has(n));
}
