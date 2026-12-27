import { join } from "node:path";
import { extract, pages, belongsTo, pagePath, type Entry } from "./reference";
import { bloodHighlighter } from "./shiki";

const [, , stage, version] = Bun.argv;
const out = join(stage, "api");
const escape = Bun.escapeHTML;
const entries = await extract();
const highlighter = await bloodHighlighter(version);

const sections = pages.map(name => {
    const symbols = entries.filter(entry => belongsTo(entry.name, name));
    if (!symbols.length) throw new Error(`No public symbols found for ${name}`);
    const declaration = symbols.find(entry => entry.name === name);
    return { name, path: pagePath(name), symbols, declaration };
});
type Section = typeof sections[number];

function shortName(section: Section, entry: Entry) {
    return entry.name.slice(section.name.length + 1);
}

function groupEntries(section: Section) {
    const members = section.symbols.filter(e => e !== section.declaration);
    return [
        { label: "Types", members: members.filter(e => e.kind !== "fn") },
        { label: "Functions", members: members.filter(e => e.kind === "fn") },
    ].filter(group => group.members.length);
}

function documentation(entry: Entry) {
    const text = entry.doc.replace(/\[\[([\w.]+)\]\]/g, "`$1`");
    return Bun.markdown.html(text, { noHtmlBlocks: true, noHtmlSpans: true });
}

function declaration(entry: Entry) {
    const source = `https://github.com/anomalyco/blood/blob/v${version}/${entry.file}`;
    return `<div class="signature">
        <pre><code class="language-blood">${highlighter.render(entry.sig)}</code></pre>
        <a href="${escape(source)}" title="${escape(entry.file)}">Source</a>
    </div>${documentation(entry)}`;
}

function sectionPage(section: Section) {
    const title = escape(section.name);
    let nav = `<li class="part-title"><a href="../index.html">← Standard Library</a></li>
        <li class="chapter-item"><a class="active" href="#top">${title}</a></li>`;
    let body = `<h1 id="${title.toLowerCase().replaceAll(".", "")}"><span>${section.declaration ? "Struct" : "Module"}</span> ${title}</h1>`;
    if (section.declaration) body += declaration(section.declaration);
    for (const { label, members } of groupEntries(section)) {
        nav += `<li class="part-title">${label}</li>`;
        body += `<h2>${label} <small>${members.length}</small></h2>`;
        for (const entry of members) {
            const name = escape(shortName(section, entry));
            nav += `<li class="chapter-item"><a href="#${name}">${name}</a></li>`;
            // Retain links to the old mdBook headings as well as the short anchors.
            const oldId = escape(entry.name.toLowerCase().replaceAll(".", ""));
            body += `<article id="${name}"><h3 id="${oldId}"><a href="#${name}">${name}</a></h3>
                ${declaration(entry)}</article>`;
        }
    }
    return { nav, body };
}

function indexPage() {
    let nav = '<li class="part-title"><a href="#top">Standard Library</a></li>';
    let body = `<h1>Standard Library</h1>
        <p>Selected public APIs from Blood ${escape(version)}. See the <a href="../std.html">Blood Std guide</a> for a quick reference.</p>`;
    for (const label of ["Structs", "Modules"]) {
        const group = sections.filter(s => Boolean(s.declaration) === (label === "Structs"));
        if (!group.length) continue;
        nav += `<li class="part-title">${label}</li>`;
        body += `<h2>${label}</h2>`;
        for (const section of group) {
            const link = `<a href="${section.path}">${escape(section.name)}</a>`;
            nav += `<li class="chapter-item">${link}</li>`;
            body += `<div class="row">${link}<span>${section.symbols.length} entries</span></div>`;
        }
    }
    return { nav, body };
}

async function writePage(section?: Section) {
    const root = section ? "../" : "";
    const { nav, body } = section ? sectionPage(section) : indexPage();
    const title = section ? escape(section.name) + " – " : "";
    await Bun.write(join(out, section?.path ?? "index.html"), `<!doctype html>
<html lang="en" id="top">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}Blood Standard Library · v${escape(version)}</title>
<link rel="stylesheet" href="${root}variables.css">
<link rel="stylesheet" href="${root}fonts/fonts.css">
<link rel="stylesheet" href="${root}general.css">
<link rel="stylesheet" href="${root}chrome.css">
<link rel="stylesheet" href="${root}code.css">
<link rel="stylesheet" href="${root}reference.css">
<link rel="stylesheet" href="${root}navigation.css">
<script src="${root}reference.js" defer></script>
</head>
<body>
<header data-root="${root}../" data-version="v${escape(version)}">
    <a href="${root}../index.html">Guide</a>
    <a href="${root}index.html">Standard Library</a>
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
    <div class="search searchbar-outer">
        <input type="search" aria-label="Search standard library" placeholder="Search the standard library" autocomplete="off">
        <div id="results" hidden></div>
    </div>
    <div class="content"><main>
    ${body}
    <footer><a href="${root}../THIRD-PARTY-NOTICES.html">Third-party notices</a> · <a href="#top">Back to top ↑</a></footer>
    </main></div>
</div>
</div>
</body></html>\n`);
}

const search = sections.flatMap(section => section.symbols.map(entry => {
    const id = shortName(section, entry);
    return [entry.name, section.path + (id ? "#" + id : "")];
}));
await writePage();
for (const section of sections) await writePage(section);
highlighter.dispose();
await Bun.write(join(out, "reference.css"), Bun.file("theme/reference/reference.css"));
const script = await Bun.file("theme/reference/reference.js").text();
await Bun.write(join(out, "reference.js"), `const symbols = ${JSON.stringify(search)};\n${script}`);
console.log(`Rendered ${entries.length} standard library entries on ${sections.length} pages.`);
