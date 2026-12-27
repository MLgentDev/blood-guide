import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

type SymbolInfo = { name: string; visibility: string; file: string; kind: string };
type MemberDoc = { name: string; doc: string; ty?: string };
export type Member = MemberDoc & { kind: "variant" | "operation" };
export type Entry = { name: string; kind: string; sig: string; file: string; doc: string; members: Member[] };
type Shown = Omit<Entry, "kind" | "members"> & { member_docs: MemberDoc[] };

// Struct member_docs can include private fields. Only expose the two kinds
// whose members we can present directly from the compiler's public API.
function publicMembers(entry: Shown, kind: string): Member[] {
    if (kind !== "enum" && kind !== "service") return [];
    return entry.member_docs.map(member => {
        if (!/^\w+$/.test(member.name)) throw new Error(`Invalid member of ${entry.name}: ${member.name}`);
        return {
            ...member,
            name: entry.name + "." + member.name,
            kind: kind === "enum" ? "variant" : "operation",
        };
    });
}

// 'show' needs a package with a source file even for standard library symbols.
export async function extract() {
    const dir = await mkdtemp(join(tmpdir(), "blood-guide-"));
    try {
        await writeFile(join(dir, "package.blood"), 'Package { name: "reference" }\n');
        await writeFile(join(dir, "reference.blood"), "namespace reference\n");
        const result = await Bun.$`blood map --json --sig std`.cwd(dir).json();
        if (result.skipped || result.truncated) throw new Error("Incomplete Blood standard library map");
        const symbols: SymbolInfo[] = result.sigs.filter((s: SymbolInfo) =>
            s.visibility === "pub" && s.file.startsWith("std/"));
        const kinds = new Map(symbols.map(s => [s.name, s.kind]));
        if (!kinds.size || kinds.size !== symbols.length) throw new Error("Empty or ambiguous Blood standard library map");
        const names = [...kinds.keys()].sort();

        const entries: Entry[] = [];
        for (let i = 0; i < names.length; i += 500) {
            const batch = names.slice(i, i + 500);
            const result = await Bun.$`blood show --json --sig --docs ${batch}`.cwd(dir).json();
            const items: Shown[] = result.items ?? [result];
            const byName = new Map(items.map(item => [item.name, item]));
            for (const name of batch) {
                const entry = byName.get(name);
                if (!entry?.sig || !entry.file?.startsWith("std/")) throw new Error(`Incomplete Blood entry: ${name}`);
                const kind = kinds.get(name)!;
                entries.push({ ...entry, kind, members: publicMembers(entry, kind) });
            }
        }
        const sections = catalog(entries);
        const types = [...sections.values()].filter(s =>
            s.declaration && ["struct", "enum", "refined"].includes(s.declaration.kind)).map(s => s.name);
        const callers = new Map<string, Set<string>>();
        if (types.length) {
            type Usage = { target: string; callers: { kind: string; name: string }[] };
            const result = await Bun.$`blood show --json --callers --kind types ${types}`.cwd(dir).json();
            const items: Usage[] = result.items ?? [result];
            for (const { target, callers: uses } of items) {
                callers.set(target, new Set(uses.filter(c => c.kind === "fn").map(c => c.name)));
            }
            if (types.some(name => !callers.has(name))) throw new Error("Incomplete Blood type references");
        }
        return { entries, sections, callers };
    } finally {
        await rm(dir, { recursive: true, force: true });
    }
}

export type Section = {
    name: string;
    path: string;
    declaration?: Entry;
    children: Section[];
    members: Entry[];
};

export function shortName(name: string) {
    return name.slice(name.lastIndexOf(".") + 1);
}

// Qualified names describe the public hierarchy. A source folder can contain
// declarations for several namespaces and extensions to unrelated types.
export function catalog(entries: Entry[]) {
    const declarations = new Map(entries.map(entry => [entry.name, entry]));
    const pages = new Map<string, Section>();
    function section(name: string): Section {
        const existing = pages.get(name);
        if (existing) return existing;
        const page: Section = { name, path: "", declaration: declarations.get(name), children: [], members: [] };
        const dot = name.lastIndexOf(".");
        if (dot >= 0) section(name.slice(0, dot)).children.push(page);
        pages.set(name, page);
        return page;
    }
    for (const { name } of entries) {
        if (!/^[\w]+(?:\.[\w]+)+$/.test(name)) throw new Error(`Invalid qualified symbol: ${name}`);
        section(name.slice(0, name.lastIndexOf(".")));
    }
    for (const entry of entries) {
        if (!pages.has(entry.name)) {
            pages.get(entry.name.slice(0, entry.name.lastIndexOf(".")))!.members.push(entry);
        }
    }

    // Reserve lowercase URLs for namespaces where names differ only by case
    // (e.g. std.log and std.Log). Keep existing std/vec.html and std/map.html.
    const paths = new Set<string>();
    const ordered = [...pages.values()].sort((a, b) => Number(!!a.declaration) - Number(!!b.declaration));
    for (const page of ordered) {
        const [root, ...parts] = page.name.toLowerCase().split(".");
        const stem = root + "/" + (parts.join(".") || "index");
        page.path = stem + ".html";
        if (paths.has(page.path)) page.path = stem + "-" + (page.declaration?.kind ?? "module") + ".html";
        if (paths.has(page.path)) throw new Error(`Duplicate API path: ${page.path}`);
        paths.add(page.path);
    }
    return pages;
}

// Blood's language guide defines T.f as a method when its first argument is T.
// The CLI reports both methods and associated functions as "fn".
export function category(entry: Entry, owner: string) {
    if (entry.kind !== "fn") return entry.kind;
    const first = entry.sig.match(/\(\s*(?:(?:mut|move)\s+)?\w+\s*:\s*([\w.]+)/)?.[1];
    return first && (first === owner || first === shortName(owner)) ? "method" : "fn";
}
