import { resolveName, sourceIndex } from "./source";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

type SymbolInfo = { name: string; visibility: string; file: string; kind: string };
type MemberDoc = { name: string; doc: string; ty?: string };
export type Member = MemberDoc & { kind: "field" | "variant" | "operation" | "trait-method"; sig?: string };
export type Entry = { name: string; kind: string; sig: string; file: string; doc: string; members: Member[]; bundleLayers?: string[] };
type Shown = Omit<Entry, "kind" | "members"> & { member_docs: MemberDoc[]; text: string };

// Blood 0.0.25 only prints visibility in the text alongside member_docs.
// Require an exact match in declaration order before trusting any visibility.
export function typedMembers(entry: Pick<Shown, "name" | "text" | "member_docs">, kind: "struct" | "enum") {
    const members: Member[] = [];
    if (!entry.member_docs.length) return members;
    const block = entry.text.split("\nMembers:\n").at(1);
    const rows = block?.split("\n").filter(line => /^  \S/.test(line));
    if (rows?.length !== entry.member_docs.length) throw new Error(`Invalid member list: ${entry.name}`);
    for (const [i, member] of entry.member_docs.entries()) {
        const { name, ty } = member;
        const field = kind === "struct";
        const suffix = field ? ": " + ty : ty ? (ty.startsWith("{") ? " " : "") + ty : "";
        const head = rows[i].slice(2).split("  // ")[0].replace(/^(priv )?r#/, "$1");
        if (!/^\w+$/.test(name) || (field && !ty) || (head !== name + suffix && head !== "priv " + name + suffix)) {
            throw new Error(`Cannot verify member visibility: ${entry.name}.${name}`);
        }
        if (head.startsWith("priv ")) continue;
        members.push({ ...member, name: entry.name + "." + name, kind: field ? "field" : "variant" });
    }
    return members;
}

export function memberAnchor(member: Member) {
    return (member.kind === "field" ? "field." : "") + shortName(member.name);
}

async function signatures(dir: string, names: string[]) {
    const entries: Shown[] = [];
    for (let i = 0; i < names.length; i += 500) {
        const batch = names.slice(i, i + 500);
        const result = await Bun.$`blood show --json --sig --docs ${batch}`.cwd(dir).json();
        const items: Shown[] = result.items ?? [result];
        const byName = new Map(items.map(item => [item.name, item]));
        for (const name of batch) {
            const entry = byName.get(name);
            if (!entry?.sig || !entry.file?.startsWith("std/")) throw new Error(`Incomplete Blood entry: ${name}`);
            entries.push(entry);
        }
    }
    return entries;
}

// The full declaration can include documentation containing "=" and multi-line
// initializers. Keep the expression as written, including any final semicolon.
export function constantSignature(sig: string, text: string) {
    const declaration = /^(?:pub )?const [^=\n]+?\s*=\s*/m.exec(text);
    if (!declaration) throw new Error(`Missing constant initializer: ${sig}`);
    const value = text.slice(declaration.index + declaration[0].length).trim();
    if (!value) throw new Error(`Empty constant initializer: ${sig}`);
    return sig + " = " + value;
}

// Several attributes can share a line, including the declaration's first line.
// Only read the declaration prefix, never examples in comments or field attributes.
export function typeAttributes(text: string) {
    const prefix = text.replace(/^\s*\/\/.*$/gm, "").split(/\b(?:struct|enum)\s+/, 1)[0];
    return prefix.match(/@(?:derive|repr|align)\([^()]*\)/g) ?? [];
}

async function addDeclarationDetails(dir: string, entries: Entry[]) {
    const owners = new Map(entries.filter(e => ["service", "trait", "bundle", "const", "struct", "enum"].includes(e.kind)).map(e => [e.name, e]));
    if (!owners.size) return;
    const declarations = new Map<string, string>();
    const names = [...owners.keys()];
    for (let i = 0; i < names.length; i += 500) {
        const batch = names.slice(i, i + 500);
        const result = await Bun.$`blood show --json ${batch}`.cwd(dir).json();
        for (const item of result.items ?? [result]) declarations.set(item.name, item.text);
    }
    const functions = new Map<string, Entry>();
    for (const owner of owners.values()) {
        const text = declarations.get(owner.name);
        if (!text) throw new Error(`Missing declaration: ${owner.name}`);
        if (owner.kind === "struct" || owner.kind === "enum") {
            owner.sig = [...typeAttributes(text), owner.sig].join("\n");
            continue;
        }
        if (owner.kind === "const") {
            owner.sig = constantSignature(owner.sig, text);
            continue;
        }
        if (owner.kind === "bundle") {
            // Blood's short signature omits the layer list. Keep declaration order.
            const body = text.match(/^pub (?:layer|bundle) [\w.]+\s*=\s*\{([^}]*)\}/m)?.[1];
            if (body === undefined) throw new Error(`Missing layer list: ${owner.name}`);
            const namespace = owner.name.slice(0, owner.name.lastIndexOf("."));
            owner.bundleLayers = body.split(",").map(s => s.trim()).filter(Boolean).map(name => {
                const qualified = name.includes(".") ? name : namespace + "." + name;
                if (!entries.some(e => e.kind === "layer" && e.name === qualified)) {
                    throw new Error(`Unknown layer in ${owner.name}: ${name}`);
                }
                return qualified;
            });
            continue;
        }
        // Match direct members, including target attributes and escaped names.
        const fn = /^    (?:@\w+(?:\([^\n)]*\))?[ \t]+)*(?:(?:pub|priv)[ \t]+)?fn[ \t]+(?:r#)?(\w+)/gm;
        for (const [, name] of text.matchAll(fn)) functions.set(owner.name + "." + name, owner);
    }
    for (const { name, sig, doc } of await signatures(dir, [...functions.keys()])) {
        if (/^priv\b/.test(sig)) continue;
        if (!/^(?:pub )?fn /.test(sig)) throw new Error(`Unexpected member signature: ${name}`);
        const owner = functions.get(name)!;
        owner.members.push({ name, sig, doc, kind: owner.kind === "service" ? "operation" : "trait-method" });
    }
}

export function parameters(sig: string) {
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

// Only concrete public types in the callable's own fails clause get pages.
// Ignore callback effects and generic failures such as "fails E".
type Raisers = { functions: Set<string>; operations: Set<string>; traitMethods: Set<string> };

export function declaredFailures(entries: Entry[], source: Awaited<ReturnType<typeof sourceIndex>>) {
    const types = new Map(entries.filter(e => e.kind === "struct" || e.kind === "enum").map(e => [e.name, e]));
    const raisedBy = new Map<string, Raisers>();
    function inspect(group: keyof Raisers, { name, sig }: Entry | Member) {
        if (!sig?.includes("fails")) return;
        const params = parameters(sig);
        if (!params) return;
        const block = /\bfails\s*\{([^}]*)\}/.exec(sig.slice(params.end));
        if (!block) return;
        for (const item of block[1].split(",")) {
            const type = resolveName(source, types, name, item.trim(), true);
            if (!type) continue;
            const raisers = raisedBy.get(type) ?? {
                functions: new Set<string>(), operations: new Set<string>(), traitMethods: new Set<string>(),
            };
            raisers[group].add(name);
            raisedBy.set(type, raisers);
        }
    }
    for (const entry of entries) {
        if (entry.kind === "fn") inspect("functions", entry);
        for (const member of entry.members) {
            if (member.kind === "operation") inspect("operations", member);
            if (member.kind === "trait-method") inspect("traitMethods", member);
        }
    }
    return raisedBy;
}

// 'show' needs a package with a source file even for standard library symbols.
export async function extract(version: string) {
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
        for (const entry of await signatures(dir, names)) {
            const kind = kinds.get(entry.name)!;
            const members = kind === "struct" || kind === "enum" ? typedMembers(entry, kind) : [];
            entries.push({ ...entry, kind, members });
        }
        await addDeclarationDetails(dir, entries);
        const source = await sourceIndex(entries, version);
        const raisedBy = declaredFailures(entries, source);
        const sections = catalog(entries, new Set(raisedBy.keys()));
        const types = [...sections.values()].filter(s =>
            s.declaration && ["struct", "enum", "refined"].includes(s.declaration.kind)).map(s => s.name);
        const traits = entries.filter(e => e.kind === "trait").map(e => e.name);
        async function references(targets: string[], edge: "types" | "impls", kind: "fn" | "impl") {
            const callers = new Map<string, Set<string>>();
            if (!targets.length) return callers;
            type Usage = { target: string; callers: { kind: string; name: string }[] };
            const result = await Bun.$`blood show --json --callers --kind ${edge} ${targets}`.cwd(dir).json();
            const items: Usage[] = result.items ?? [result];
            for (const { target, callers: uses } of items) {
                callers.set(target, new Set(uses.filter(c => c.kind === kind).map(c => c.name)));
            }
            if (targets.some(name => !callers.has(name))) throw new Error(`Incomplete Blood ${edge} references`);
            return callers;
        }
        const callers = await references(types, "types", "fn");
        const impls = await references([...types, ...traits], "impls", "impl");
        return { entries, sections, callers, impls, source, raisedBy };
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

export function memberCount(section: Section) {
    return section.children.length + section.members.length + (section.declaration?.members.length ?? 0)
        + (section.declaration?.bundleLayers?.length ?? 0);
}

export function shortName(name: string) {
    return name.slice(name.lastIndexOf(".") + 1);
}

// Qualified names describe the public hierarchy. A source folder can contain
// declarations for several namespaces and extensions to unrelated types.
export function catalog(entries: Entry[], errors: Set<string>) {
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
    for (const { name, kind } of entries) {
        if (!/^[\w]+(?:\.[\w]+)+$/.test(name)) throw new Error(`Invalid qualified symbol: ${name}`);
        // These declarations need pages even without qualified child entries.
        const standalone = kind === "trait" || kind === "service" || kind === "bundle" || errors.has(name);
        section(standalone ? name : name.slice(0, name.lastIndexOf(".")));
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
