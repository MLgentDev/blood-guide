import { apiMetadata, writeMetadata } from "./metadata";
import { builtinTypes, crosslinks, serviceRelationships, traitImplementations, usedBy, type Usage } from "./crosslinks";
import { join } from "node:path";
import { extract, category, memberAnchor, memberCount, shortName, type Entry, type Member, type Section } from "./reference";
import { bloodHighlighter } from "./shiki";

const [, , stage, version] = Bun.argv;
const out = join(stage, "api");
const escape = Bun.escapeHTML;
const { entries, sections, callers, impls, source, raisedBy } = await extract(version);
const highlighter = await bloodHighlighter(version);

const { builtins, scalars } = builtinTypes(sections, highlighter.isBuiltin);
const links = crosslinks(sections, source, builtins, highlighter.render);
const { providers, requiredBy, provides, includedIn, defaults } = serviceRelationships(entries, links);
const implementations = traitImplementations(entries, impls, links);
const usages = usedBy(sections, callers, links);
const { lines } = source;
const kinds = new Map([
    ["field", ["Field", "Fields"]],
    ["variant", ["Variant", "Variants"]], ["operation", ["Operation", "Operations"]],
    ["trait-method", ["Trait method", "Trait methods"]],
    ["builtin", ["Built-in type", "Built-in Types"]],
    ["module", ["Module", "Modules"]], ["struct", ["Struct", "Structs"]],
    ["enum", ["Enum", "Enums"]], ["refined", ["Refined type", "Refined types"]],
    ["trait", ["Trait", "Traits"]], ["service", ["Service", "Services"]],
    ["layer", ["Layer", "Layers"]],
    ["bundle", ["Bundle", "Bundles"]],
    ["const", ["Constant", "Constants"]], ["fn", ["Function", "Functions"]],
    ["method", ["Method", "Methods"]], ["impl", ["Implementation", "Implementations"]],
]);

function sectionKind(section: Section) {
    if (section.declaration) return section.declaration.kind;
    const name = shortName(section.name);
    return scalars.has(name) && builtins.get(name) === section.name ? "builtin" : "module";
}

function groupEntries(section: Section) {
    const groups = new Map<string, (Entry | Section | Member | { name: string; href: string })[]>([...kinds.keys()].map(kind => [kind, []]));
    for (const member of section.declaration?.members ?? []) groups.get(member.kind)!.push(member);
    for (const item of [...section.children, ...section.members]) {
        const kind = "path" in item ? sectionKind(item) : category(item, section.name);
        if (!groups.has(kind)) groups.set(kind, []);
        groups.get(kind)!.push(item);
    }
    groups.get("layer")!.push(...(providers.get(section.name) ?? []));
    return [...groups].filter(([, items]) => items.length);
}

function memberDetails(member: Member, id: string, nested: boolean) {
    const tag = nested ? "h5" : "h3";
    const sig = member.sig ?? member.ty;
    const code = sig ? `<code class="language-blood">${highlighter.render(sig, links.signature({ name: member.name, sig }))}</code>` : "";
    const name = `<a href="#${escape(id)}">${escape(shortName(member.name))}</a>`;
    if (member.kind === "field") {
        return `<section class="api-member field" id="${escape(id)}" data-name="${escape(member.name)}">
            <div class="symbol-heading"><${tag}>${name}: ${code}</${tag}></div>
            ${links.documentation(member)}
        </section>`;
    }
    const block = code ? `<pre>${code}</pre>` : "";
    return `<section class="api-member" id="${escape(id)}">
        <div class="symbol-heading"><${tag}>${name}</${tag}></div>
        ${member.sig ? `<div class="signature">${block}</div>` : block}
        ${links.documentation(member)}
    </section>`;
}

function nestedMembers(entry: Entry) {
    if (!entry.members.length) return "";
    const label = kinds.get(entry.members[0].kind)![1];
    const items = entry.members.map(member =>
        memberDetails(member, shortName(entry.name) + "." + memberAnchor(member), true));
    return `<div class="member-list"><h4>${label} <small>${items.length}</small></h4>${items.join("")}</div>`;
}

function declaration(entry: Entry) {
    const line = lines.get(entry.name);
    const source = `https://github.com/anomalyco/blood/blob/v${version}/${entry.file}` + (line ? `#L${line}` : "");
    const symbols = links.signature(entry);
    const targets = entry.kind === "const" ? highlighter.codeLinks(entry.sig, symbols) : symbols;
    const bundles = includedIn.get(entry.name);
    const membership = bundles ? `<p class="included-in"><strong>Included in</strong> ${bundles.map(name =>
        `<a href="../${links.paths.get(name)}">${escape(name)}</a>`).join(" · ")}</p>` : "";
    return `<div class="signature">
        <pre><code class="language-blood">${highlighter.render(entry.sig, targets)}</code></pre>
        <a href="${escape(source)}" title="${escape(entry.file)}">Source</a>
    </div>${membership}${links.documentation(entry)}`;
}

function row(section: Section, link: string) {
    const count = memberCount(section);
    return `<div class="row">${link}<span>${count} member${count === 1 ? "" : "s"}</span></div>`;
}

function sidebarGroup(key: string, label: string, count: number, items: string) {
    return `<li><details open data-group="${escape(key)}">
        <summary>${label} <small>${count}</small></summary>
        <ul class="chapter">${items}</ul>
    </details></li>`;
}

function breadcrumbs(section: Section) {
    const parts = section.name.split(".");
    const items = ['<li><a href="../index.html">Standard Library</a></li>'];
    for (let i = 1; i < parts.length; i++) {
        const parent = sections.get(parts.slice(0, i).join("."))!;
        items.push(`<li><a href="../${parent.path}">${escape(shortName(parent.name))}</a></li>`);
    }
    items.push(`<li aria-current="page">${escape(shortName(section.name))}</li>`);
    return `<nav class="breadcrumbs" aria-label="Breadcrumb"><ol>${items.join("")}</ol></nav>`;
}

function previewList(items: string[]) {
    const more = items.length > 10 ? `<details class="more-uses">
        <summary><span>Show all (${items.length})</span><span>Show less</span></summary>
        <ul>${items.slice(10).join("")}</ul></details>` : "";
    return `<ul>${items.slice(0, 10).join("")}</ul>${more}`;
}

function usageGroup(label: string, names: Set<string>) {
    if (!names.size) return "";
    const items = [...names].sort().map(name =>
        `<li><a href="../${links.paths.get(name)}">${escape(name)}</a></li>`);
    return `<section><h3>${label} <small>${items.length}</small></h3>
        ${previewList(items)}</section>`;
}

function usagePanel(usage: Usage) {
    const count = new Set([...usage.parameters, ...usage.returns]).size;
    return `<details class="related used-by"><summary id="used-by">Used by <small>(${count})</small></summary>
        ${usageGroup("Parameters", usage.parameters)}
        ${usageGroup("Return types", usage.returns)}
    </details>`;
}

function sectionPage(section: Section) {
    const kind = sectionKind(section);
    const title = escape(kind === "builtin" ? shortName(section.name) : section.name);
    const parent = sections.get(section.name.split(".").slice(0, -1).join("."));
    let nav = '<li class="part-title"><a href="../index.html">← Standard Library</a></li>';
    if (parent) nav += `<li class="chapter-item"><a href="../${parent.path}">← ${escape(parent.name)}</a></li>`;
    nav += `<li class="chapter-item"><a class="active" href="#top">${title}</a></li>`;
    let body = `<div class="symbol-heading"><h1 id="${escape(section.name).toLowerCase().replaceAll(".", "")}"><span>${escape(kinds.get(kind)?.[0] ?? kind)}</span> ${title}</h1></div>`;
    if (kind === "builtin") {
        body += '<p class="type-guide"><a href="../../language.html#types--ownership">Types &amp; ownership</a> in the language guide</p>';
    }
    if (section.declaration) body += declaration(section.declaration);
    const groups = groupEntries(section);
    const implsForPage = implementations.get(section.name);
    const isTrait = kind === "trait";
    const implId = isTrait ? "implementors" : "trait-implementations";
    const builtin = kind === "module" && [...builtins].find(([, page]) => page === section.name)?.[0];
    const implLabel = isTrait ? "Implementors" : "Trait Implementations" + (builtin ? " for " + escape(builtin) : "");
    const raisers = raisedBy.get(section.name);
    const dependencies = requiredBy.get(section.name);
    const usage = usages.get(section.name);
    const related: string[] = [];
    if (implsForPage) related.push(`<a href="#${implId}">${implLabel}</a>`);
    if (dependencies) related.push('<a href="#group-required-by">Required by</a>');
    if (raisers) related.push('<a href="#raised-by">Raised by</a>');
    if (usage) related.push('<a href="#used-by">Used by</a>');
    if (groups.length > 1 || related.length) {
        const shortcuts = groups.map(([key]) =>
            `<a href="#group-${escape(key)}">${escape(kinds.get(key)?.[1] ?? key)}</a>`);
        body += `<p class="section-links">${[...shortcuts, ...related].join(" · ")}</p>`;
    }
    for (const [key, items] of groups) {
        const label = escape(kinds.get(key)?.[1] ?? key);
        let itemsNav = "";
        body += `<h2 id="group-${escape(key)}">${label} <small>${items.length}</small></h2>`;
        for (const entry of items) {
            const badge = key === "layer" && entry.name === defaults.get(section.name)
                ? ' <span class="default-provider">Default</span>' : "";
            if ("href" in entry) {
                const link = `<a href="${escape(entry.href)}">${escape(entry.name)}</a>`;
                itemsNav += `<li class="chapter-item">${link}</li>`;
                body += `<div class="row layer-provider">${link}${badge}</div>`;
                continue;
            }
            const name = escape(shortName(entry.name));
            const id = "members" in entry ? name : memberAnchor(entry);
            const href = "path" in entry ? "../" + entry.path : "#" + id;
            const link = `<a href="${href}">${name}</a>`;
            itemsNav += `<li class="chapter-item">${link}</li>`;
            if ("path" in entry) {
                body += row(entry, link + badge);
            } else if (!("members" in entry)) {
                body += memberDetails(entry, id, false);
            } else {
                body += `<article id="${name}"><div class="symbol-heading"><h3>${link}${badge}</h3></div>${declaration(entry)}${nestedMembers(entry)}</article>`;
            }
        }
        nav += sidebarGroup(key, label, items.length, itemsNav);
    }
    const layers = section.declaration?.bundleLayers;
    if (layers?.length) {
        const link = (name: string) => `<a href="../${links.paths.get(name)}">${escape(name)}</a>`;
        const items = layers.map(name => `<li class="chapter-item">${link(name)}</li>`);
        nav += sidebarGroup("layer", "Layers", layers.length, items.join(""));
        const rows = layers.map(name => {
            const services = provides.get(name) ?? [];
            return `<tr><td>${link(name)}</td><td>${services.map(link).join(", ")}</td></tr>`;
        });
        body += `<h2 id="group-layer">Layers <small>${layers.length}</small></h2>
            <table class="bundle-layers"><thead><tr><th>Layer</th><th>Provides</th></tr></thead>
            <tbody>${rows.join("")}</tbody></table>`;
    }
    for (const link of related) nav += `<li class="chapter-item">${link}</li>`;
    if (implsForPage) {
        const items = implsForPage.map(entry => `<li><a href="../${links.paths.get(entry.name)}"><code class="language-blood">${highlighter.render(entry.sig)}</code></a></li>`);
        body += `<details class="related ${implId}">
            <summary id="${implId}">${implLabel} <small>(${items.length})</small></summary>
            ${isTrait ? previewList(items) : `<ul>${items.join("")}</ul>`}
        </details>`;
    }
    if (dependencies) {
        const { layers, functions } = dependencies;
        body += `<details class="related required-by">
            <summary id="group-required-by">Required by <small>(${layers.size + functions.size})</small></summary>
            ${usageGroup("Layers", layers)}
            ${usageGroup("Functions", functions)}
        </details>`;
    }
    if (raisers) {
        const { functions, operations, traitMethods } = raisers;
        const count = functions.size + operations.size + traitMethods.size;
        body += `<details class="related raised-by">
            <summary id="raised-by">Raised by <small>(${count})</small></summary>
            ${usageGroup("Functions", functions)}
            ${usageGroup("Operations", operations)}
            ${usageGroup("Trait methods", traitMethods)}
        </details>`;
    }
    if (usage) body += usagePanel(usage);
    return { nav, body };
}

function indexPage() {
    let nav = '<li class="part-title"><a href="#top">Standard Library</a></li>';
    let body = `<h1>Standard Library</h1>
        <p>${entries.length} public symbols from Blood ${escape(version)}. See the <a href="../std.html">Blood Std guide</a> for a quick reference.</p>`;
    function shortcut(label: string, name: string) {
        return `<a href="${links.paths.get(name)!}">${escape(label)}</a>`;
    }
    function sidebarItems(items: string[]) {
        return items.map(link => `<li class="chapter-item">${link}</li>`).join("");
    }
    const types = [...builtins].map(([label, name]) => shortcut(label, name));
    body += `<h2>Built-in Types</h2><div class="builtin-types">${types.join("")}</div>`;
    nav += sidebarGroup("builtin", "Built-in Types", types.length, sidebarItems(types));

    const prelude = entries.filter(e => source.prelude.get(shortName(e.name)) === e.name);
    if (prelude.length) {
        body += '<h2>Prelude</h2><dl class="prelude">';
        const items: string[] = [];
        for (const [kind, [, label]] of kinds) {
            const group = prelude.filter(e => e.kind === kind)
                .sort((a, b) => shortName(a.name).localeCompare(shortName(b.name), "en"))
                .map(e => shortcut(shortName(e.name), e.name));
            if (!group.length) continue;
            items.push(...group);
            body += `<dt>${label}</dt><dd>${group.join("")}</dd>`;
        }
        body += "</dl>";
        nav += sidebarGroup("prelude", "Prelude", items.length, sidebarItems(items));
    }

    const modules = [...sections.values()].filter(s => sectionKind(s) === "module");
    const roots = modules.filter(s => !s.name.includes("."));
    roots.sort((a, b) => Number(b.name === "std") - Number(a.name === "std"));
    const groups = [
        ["roots", "Top-level modules", roots],
        ["submodules", "Submodules", modules.filter(s => s.name.includes("."))],
    ] as const;
    for (const [key, label, group] of groups) {
        if (!group.length) continue;
        let itemsNav = "";
        body += `<h2>${label}</h2>`;
        for (const section of group) {
            const link = shortcut(section.name, section.name);
            itemsNav += `<li class="chapter-item">${link}</li>`;
            body += row(section, link);
        }
        nav += sidebarGroup(key, label, group.length, itemsNav);
    }
    return { nav, body };
}

async function writePage(section?: Section) {
    const root = section ? "../" : "";
    const { nav, body } = section ? sectionPage(section) : indexPage();
    const title = section && sectionKind(section) === "builtin" ? "Built-in type " + shortName(section.name) : section?.name;
    await Bun.write(join(out, section?.path ?? "index.html"), `<!doctype html>
<html lang="en" id="top">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title ? escape(title) + " – " : ""}Blood Standard Library · v${escape(version)}</title>
${apiMetadata(section, title)}
<link rel="icon" type="image/png" sizes="32x32" href="${root}favicon.png">
<link rel="icon" type="image/svg+xml" href="${root}favicon.svg">
<link rel="stylesheet" href="${root}variables.css">
<link rel="stylesheet" href="${root}fonts/fonts.css">
<link rel="stylesheet" href="${root}general.css">
<link rel="stylesheet" href="${root}chrome.css">
<link rel="stylesheet" href="${root}code.css">
<link rel="stylesheet" href="${root}reference.css">
<link rel="stylesheet" href="${root}navigation.css">
<script src="${root}reference.js" defer></script>
</head>
<body data-section="${section?.name ?? ""}">
<header data-root="${root}../" data-version="v${escape(version)}">
    <a href="${root}../index.html">Guide</a>
    <a href="${root}index.html">Standard Library</a>
    <div class="search searchbar-outer">
        <input type="search" aria-label="Search standard library" placeholder="Search the standard library" autocomplete="off"
            role="combobox" aria-controls="results" aria-expanded="false" aria-autocomplete="list" aria-keyshortcuts="/">
        <div id="results" role="listbox" aria-label="Matching symbols" hidden></div>
    </div>
</header>
<script src="${root}navigation.js"></script>
<div class="layout">
<aside id="api-navigation">
    <details open>
        <summary>Navigation</summary>
        <nav aria-label="API navigation"><ul class="chapter">${nav}</ul></nav>
    </details>
</aside>
<div class="reference-page">
    <div class="content"><main>
    ${section ? breadcrumbs(section) : ""}
    ${body}
    <footer><a href="${root}../THIRD-PARTY-NOTICES.html">Third-party notices</a> · <a href="#top">Back to top ↑</a></footer>
    </main></div>
</div>
</div>
</body></html>\n`);
}

const search: string[][] = [];
function addSymbol(name: string, kind: string) {
    const paths = kind === "field" ? links.fieldPaths : links.paths;
    search.push([name, paths.get(name)!, kinds.get(kind)?.[0] ?? kind]);
}
await writePage();
for (const section of sections.values()) {
    addSymbol(section.name, sectionKind(section));
    for (const entry of section.members) addSymbol(entry.name, category(entry, section.name));
    await writePage(section);
}
for (const entry of entries) {
    for (const member of entry.members) addSymbol(member.name, member.kind);
}
// Keep the build-only guide index separate from the browser search script.
// A field and a method can share the same spelling.
const guidePaths = [...links.paths].filter(([name, path]) =>
    name.includes(".") && (!links.fieldPaths.has(name) || links.fieldPaths.get(name) === path));
await Bun.write(join(stage, "guide-links.json"), JSON.stringify({
    paths: guidePaths, prelude: [...source.prelude],
}));
highlighter.dispose();
await writeMetadata(stage);
await Bun.write(join(out, "reference.css"), Bun.file("theme/reference/reference.css"));
const script = await Bun.file("theme/reference/reference.js").text();
const aliases = [...builtins].map(([word, name]) => [word.toLowerCase(), name]);
await Bun.write(join(out, "reference.js"), `const symbols = ${JSON.stringify(search)};
const builtinModules = new Map(${JSON.stringify(aliases)});
${script}`);
console.log(`Rendered ${entries.length} standard library entries on ${sections.size} pages with ${lines.size} source lines.`);
