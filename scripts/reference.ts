import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const pages = ["std.Vec", "std.Map", "std.text"];

export function pagePath(root: string) {
    return "std/" + root.slice(4).toLowerCase() + ".html";
}

type SymbolInfo = { name: string; visibility: string; kind: string };
export type Entry = { name: string; kind: string; sig: string; file: string; doc: string };

export function belongsTo(name: string, root: string) {
    return name === root || name.startsWith(root + ".");
}

// Both commands read the installed standard library. 'show' needs a package
// containing a source file, even when looking up only standard library symbols.
export async function extract(): Promise<Entry[]> {
    const dir = await mkdtemp(join(tmpdir(), "blood-guide-"));
    try {
        await writeFile(join(dir, "package.blood"), 'Package { name: "reference" }\n');
        await writeFile(join(dir, "reference.blood"), "namespace reference\n");
        const { sigs }: { sigs: SymbolInfo[] } = await Bun.$`blood map --json --sig ${pages}`.cwd(dir).json();
        const kinds = new Map(sigs.map(s => [s.name, s.kind]));
        const names = sigs.filter(s =>
            s.visibility === "pub" && pages.some(root => belongsTo(s.name, root))
        ).map(s => s.name).sort();

        const entries: Entry[] = [];
        for (let i = 0; i < names.length; i += 250) {
            const batch = names.slice(i, i + 250);
            const result = await Bun.$`blood show --json --sig --docs ${batch}`.cwd(dir).json();
            const items: Entry[] = result.items ?? [result];
            const byName = new Map(items.map(item => [item.name, item]));
            for (const name of batch) {
                const entry = byName.get(name);
                if (!entry?.sig || !entry.file) throw new Error(`Incomplete Blood entry: ${name}`);
                entries.push({ ...entry, kind: kinds.get(name)! });
            }
        }
        return entries;
    } finally {
        await rm(dir, { recursive: true, force: true });
    }
}
