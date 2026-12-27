import assert from "node:assert/strict";
import { bloodHighlighter } from "./shiki";
import { builtinTypes, crosslinks, serviceRelationships, traitImplementations, usedBy } from "./crosslinks";
import { chromium } from "playwright";
import { constantSignature, typeAttributes, extract, declaredFailures, category, memberCount, typedMembers } from "./reference";

// Render the actual build under its Pages subpath, without a running preview.
const base = "https://guide.test/blood-guide/";
const tag = "v" + (await Bun.file("generated/.blood-version").text()).trim();
const { topics } = await Bun.$`blood guide list --json`.json();
const chapters: string[] = topics.map((topic: { id: string }) => topic.id);
assert(chapters.length > 0, "Blood returned no topics");
const { entries, sections, callers, impls, source, raisedBy } = await extract(tag.slice(1));
for (const name of ["std.Malformed", "std.crypto.AeadError", "std.sys.IoError", "std.io.TooLong"]) {
    assert(raisedBy.has(name), `Missing declared error type: ${name}`);
}
for (const name of raisedBy.keys()) {
    const declaration = sections.get(name)?.declaration;
    assert(declaration && ["struct", "enum"].includes(declaration.kind), name);
}
const exampleFn = entries.find(e => e.kind === "fn")!;
const sampleErrors = entries.filter(e => ["std.Malformed", "std.NotFound"].includes(e.name));
assert.deepEqual([...declaredFailures([...sampleErrors, {
    ...exampleFn, sig: "pub fn example(f: || -> u8 fails { std.NotFound }) fails { std.Malformed, E }",
}], source).keys()], ["std.Malformed"]);
assert(raisedBy.get("std.sys.IoError")?.operations.has("std.sys.Fs.read"));
assert(raisedBy.get("std.sys.IoError")?.functions.has("std.sys.Fs.with_lock"));
assert(!raisedBy.get("std.sys.IoError")?.functions.has("std.sys.IoError.with_path"));
assert(raisedBy.get("std.Malformed")?.traitMethods.has("bind.Pack.unpack"));
for (const name of ["std.Malformed", "std.sys.IoError", "std.io.TooLong"]) {
    assert(raisedBy.get(name)?.functions.has("std.io.FdLineReader.next_line"));
}
const members = entries.flatMap(e => e.members);
const memberNames = new Set(members.map(m => m.name));
assert.equal(constantSignature("pub const V: u64", "/// x = y\nconst V: u64 = size(2);"), "pub const V: u64 = size(2);");
assert.equal(constantSignature("pub const A: [u8; 2]", "pub const A: [u8; 2] = [\n 1, 2,\n];"),
    "pub const A: [u8; 2] = [\n 1, 2,\n];");
assert.throws(() => constantSignature("pub const V: u64", "/// V = 2\npub const V: u64"));
assert.deepEqual(typeAttributes("/// @align(8)\n@repr(C) @derive(Copy)\n@align(64) pub struct S { priv x: u8 }"),
    ["@repr(C)", "@derive(Copy)", "@align(64)"]);
assert.deepEqual(typeAttributes("/// @derive(Copy)\npub enum E { @repr(C) A }"), []);
assert(entries.filter(e => e.kind === "const").every(e => e.sig.includes(" = ")));
assert(entries.find(e => e.name === "std.crypto.SipKey")?.sig.includes("@repr(C)"));
assert(entries.find(e => e.name === "std.sync.CachePadded")?.sig.includes("@align("));
const fieldProbe = { name: "Example", member_docs: [{ name: "default", ty: "bool", doc: "" }] };
assert.throws(() => typedMembers({ ...fieldProbe, text: "Members unavailable" }, "struct"));
assert.throws(() => typedMembers({ ...fieldProbe, text: "\nMembers:\n  other: bool" }, "struct"));
assert.equal(typedMembers({ ...fieldProbe, text: "\nMembers:\n  priv r#default: bool" }, "struct").length, 0);
assert.equal(typedMembers({ ...fieldProbe, text: "\nMembers:\n  r#default: bool" }, "struct").length, 1);
for (const name of ["std.sys.Fs.read", "std.sys.Fs.close", "std.Eq.eq", "std.crypto.Wipe.wipe_in_place"]) {
    assert(memberNames.has(name), `Missing public member: ${name}`);
}
for (const name of ["std.sys.Fs.native_watch_token", "std.rt.RtSys.realloc", "std.mem.Zeroable.zero_bits",
    "std.Map.keys", "cli.Arg.opts", "std.ffi.CStr.Raw", "std.rt.CStrPtr.Raw", "std.rt.ThreadPtr.Raw"]) {
    assert(!memberNames.has(name), `Private member exposed: ${name}`);
}
const { lines } = source;
const snippets: string[] = [];
const highlighter = await bloodHighlighter(tag.slice(1));
const { builtins, scalars } = builtinTypes(sections, highlighter.isBuiltin);
highlighter.dispose();
assert(scalars.has("bool") && scalars.has("i32") && scalars.has("f16"));
assert.equal(builtins.get("str"), "std.text");
assert.equal(builtins.get("[T]"), "std.slice");
const resolver = crosslinks(sections, source, builtins, code => {
    snippets.push(code);
    return Bun.escapeHTML(code);
});
const snippet = 'let value: Option<str> = Some("&lt; [[Vec]]")';
const rendered = resolver.documentation({
    name: "std.example",
    doc: [
        "```blood\nrun()\n```", "    @derive(std.Json)", "Another example", "    " + snippet,
        "```js\nlet x = 1\n```", "    plain output",
    ].join("\n\n"),
});
assert.deepEqual(snippets, ["run()\n", "@derive(std.Json)\n", snippet + "\n"]);
assert.equal(rendered.match(/class="language-blood"/g)?.length, 3);
assert(!rendered.includes("<a "), "Unexpected link in API example");
const probe = (name: string, sig: string) => resolver.signature({ name, sig }).map(link => link.title);
assert.deepEqual(probe("std.rt.atomic_load_at", "Ordering"), ["std.sync.Ordering"]);
const { providers, requiredBy, provides, defaults } = serviceRelationships(entries, resolver);
assert.equal(defaults.get("std.sys.Clock"), "std.sys.Clock.Live");
assert.equal(defaults.get("std.sys.Fs"), "std.sys.SystemFs");
assert.equal(defaults.size, entries.filter(e => e.kind === "service" && e.sig.includes(" default ")).length);
const providerNames = (service: string) => providers.get(service)?.map(layer => layer.name) ?? [];
assert.deepEqual(providerNames("std.sys.Fs"), ["std.sys.MemFs", "std.sys.SimFs", "std.sys.SystemFs"]);
assert(providerNames("std.sys.VolumeSwap").includes("std.sys.MemFs"));
assert(providerNames("std.sys.Net").includes("std.sim.SimNet"));
assert(!providerNames("std.sim.NetCtrl").includes("std.sim.SimNet"));
assert(providerNames("std.sim.NetCtrl").includes("std.sim.SimNetStore"));
assert(providerNames("std.sys.Clock.TestControl").includes("std.sys.Clock.Test"));
const dependentNames = (service: string) => [...(requiredBy.get(service)?.layers ?? [])];
assert.deepEqual(dependentNames("std.sim.ClockCtrl"), ["std.sim.SimClock", "std.sim.SimNet", "std.sim.SimPoll"]);
assert(dependentNames("std.sys.Env").includes("std.sys.Env.Overlay"));
assert(!dependentNames("std.sys.Net").includes("std.sim.SimNet"));
assert(requiredBy.get("std.sys.Clock")?.functions.has("std.time.sleep"));
assert(requiredBy.get("std.sys.Fs")?.functions.has("std.sys.Fs.Lock.release"));
assert(requiredBy.get("std.sys.Fs")?.functions.has("std.test.find_clang"));
assert(requiredBy.get("std.sys.Env")?.functions.has("std.test.find_clang"));
assert(!requiredBy.get("std.sys.Clock")?.functions.has("std.test.find_clang"));
assert(sections.get("std.sys.Host")?.declaration?.bundleLayers?.includes("std.sys.Net.Live"));
assert(sections.get("std.sim.SimHost")?.declaration?.bundleLayers?.includes("std.sys.SimFs"));
assert(sections.get("std.sim.NetEnv")?.declaration?.bundleLayers?.includes("std.sim.SimClock"));
assert.deepEqual(provides.get("std.sim.SimNet"), ["std.sys.Net"]);
assert.deepEqual(provides.get("std.sys.Net.Live"), ["std.sys.Net"]);
const bundles = entries.filter(entry => entry.kind === "bundle");
const implementations = traitImplementations(entries, impls, resolver);
for (const [type, name] of [
    ["bool", "std.Eq_for_bool"], ["i32", "std.Eq_for_i32"], ["str", "std.Eq_for_str"],
    ["buf", "std.Eq_for_buf_T"], ["[T]", "std.Eq_for_slice_T"], ["[T]", "std.SipHash_for_slice_u8"],
]) {
    assert(implementations.get(builtins.get(type)!)?.some(entry => entry.name === name), name);
}
assert(implementations.get("std.u8")?.every(entry => entry.sig.endsWith(" for u8")));
assert(!implementations.get("std.slice")?.some(entry => entry.sig.includes(";")));
const vecImpls = implementations.get("std.Vec")!.map(entry => entry.name);
assert(vecImpls.includes("std.Eq_for_Vec"));
assert(vecImpls.includes("std.crypto.Wipe_for_Vec_u8"));
assert(!vecImpls.includes("bind.Pack_for_Map"));
const eqImpls = implementations.get("std.Eq")!;
assert(eqImpls.some(e => e.name === "std.Eq_for_Vec"));
assert(!eqImpls.some(e => e.name === "bind.Pack_for_Map"));
assert(implementations.get("std.Iter")?.some(e => e.sig.includes("std.Iter<(u64, std.text.Char)>")));
const usages = usedBy(sections, callers, resolver);
assert(usages.get("std.Result")?.returns.has("std.Option.ok_or"));
assert(usages.get("std.Vec")?.parameters.has("std.arena.Arena.from_vec"));
assert(!usages.get("std.Vec")?.parameters.has("cli.help"));
assert(!usages.get("std.Vec")?.parameters.has("std.Vec.push"));
assert.deepEqual(probe("external.example", "Shared<Mutex<Atomic<u64>>>"), [
    "std.sync.Shared", "std.sync.Mutex", "std.sync.Atomic", "std.u64",
]);
assert.deepEqual(probe("external.example", "fn read(buf: buf<u8>, s: str, xs: [T]) -> Option<bool>"),
    ["std.buf", "std.u8", "std.text", "std.slice", "std.Option", "std.bool"]);
assert.deepEqual(probe("external.example", "fn Writer.str(buf: [u8], r#bool: i32) -> simd<f32, 4>"),
    ["std.u8", "std.i32", "std.simd", "std.f32"]);
const inlineTypes = resolver.documentation({ name: "std.example", doc: "Use `buf<u8>` for `str`, not `buf`." });
assert.deepEqual([...inlineTypes.matchAll(/title="([^"]+)"/g)].map(m => m[1]), ["std.buf", "std.u8", "std.text"]);
assert.deepEqual(probe("std.arena.example", "Arena<Id, T>"), ["std.arena.Arena"]);
assert.deepEqual(probe("external.example", "Options"), []);
assert.deepEqual(probe("std.NonMaxU16", "std.u16.MAX"), ["std.u16.MAX"]);
assert.match(resolver.documentation({ name: "std.os.term_poll", doc: "[[enter_blocking]]" }), /title="std.rt.enter_blocking"/);
assert.match(resolver.documentation({ name: "std.sys.AtomicFile", doc: "[[commit]]" }), /title="std.sys.AtomicFile.commit"/);
assert.equal(resolver.documentation({ name: "std.Map.get", doc: "[[seek]]" }).includes("<a "), false);
assert(lines.has("std.Vec.push"), "Missing tagged source for std.Vec.push");
const references = new Map([...sections.values()].map(s => ["api/" + s.path.slice(0, -5), s]));
for (const owner of entries.filter(entry => entry.kind === "trait" || entry.kind === "service")) {
    const page = sections.get(owner.name);
    assert(page, owner.name);
    assert.equal(page.declaration, owner);
    assert.equal(resolver.paths.get(owner.name), page.path);
    for (const member of owner.members) {
        assert.equal(resolver.paths.get(member.name), page.path + "#" + member.name.split(".").at(-1));
    }
}
assert.equal(resolver.paths.get("std.Gen"), "std/gen-service.html");
assert.equal(resolver.paths.get("std.hash"), "std/hash.html");
assert.equal(resolver.paths.get("std.Hash"), "std/hash-trait.html");
assert.equal(category(entries.find(e => e.name === "std.Vec.push")!, "std.Vec"), "method");
assert.equal(category(entries.find(e => e.name === "std.Vec.new")!, "std.Vec"), "fn");
// Exercise the interactive layout on the largest page of each kind and each
// top-level namespace. Check the static contents of every page below.
const samples = new Map<string, string>();
for (const [id, section] of references) {
    const key = section.declaration?.kind ?? section.name.split(".")[0];
    const previous = references.get(samples.get(key) ?? "");
    if (!previous || memberCount(section) > memberCount(previous)) samples.set(key, id);
}
const pages = [...chapters, "api/index", ...new Set([...samples.values(), "api/std/vec", "api/std/map", "api/std/text", "api/std/i32"])];
const browser = await chromium.launch();
try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 844 }, colorScheme: "light" });
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("response", response => {
        if (response.status() >= 400) errors.push(response.url());
    });
    await page.route("**/*", async route => {
        const url = route.request().url();
        if (!url.startsWith(base)) return route.abort();
        const path = new URL(url).pathname.slice(new URL(base).pathname.length);
        const file = "book/" + (path || "index.html");
        if (!await Bun.file(file).exists()) return route.fulfill({ status: 404 });
        await route.fulfill({ path: file });
    });

    await page.goto(base);
    const clipboardIcon = await page.locator("pre .clip-button").first()
        .evaluate(el => getComputedStyle(el, "::before").content);
    assert(clipboardIcon.includes("image/svg+xml"), "Missing guide clipboard icon");
    const publicBase = "https://mlgent.dev/blood-guide/";
    function canonical(id: string) {
        if (id === chapters[0] || id === "index") return publicBase;
        return publicBase + (id.endsWith("/index") ? id.slice(0, -5) : id + ".html");
    }
    const expectedUrls = new Set([...chapters, "THIRD-PARTY-NOTICES", "api/index", ...references.keys()].map(canonical));
    const sitemap = await page.evaluate(xml => {
        const doc = new DOMParser().parseFromString(xml, "application/xml");
        if (doc.documentElement.namespaceURI !== "http://www.sitemaps.org/schemas/sitemap/0.9") throw Error("Invalid sitemap");
        return [...doc.querySelectorAll("urlset > url > loc")].map(loc => loc.textContent);
    }, await Bun.file("book/sitemap.xml").text());
    assert.deepEqual(sitemap.sort(), [...expectedUrls].sort(), "Unexpected sitemap URLs");
    const dimensions = await page.evaluate(async url => {
        const image = new Image();
        image.src = url;
        await image.decode();
        return [image.naturalWidth, image.naturalHeight];
    }, base + "preview.png");
    assert.deepEqual(dimensions, [1200, 630]);
    assert.deepEqual(await page.locator(".chapter .part-title").allTextContents(),
        ["Language Guide"]);
    assert(await page.locator('.site-header a[href="https://github.com/MLgentDev/blood-guide"]').isVisible(), "Missing repository icon");
    const toc = await page.locator(".chapter a").evaluateAll(links => links.map(a => (a as HTMLAnchorElement).href));
    assert(!toc.some(link => link.startsWith(base + "api/")), "API pages in guide sidebar");
    for (const id of chapters) assert(toc.includes(base + id + ".html"), `Missing chapter: ${id}`);
    const anchors = new Map<string, Set<string>>();
    const links = new Map<string, string>();
    const layout = () => page.evaluate(() => {
        const measure = (selector: string) => {
            const element = document.querySelector(selector)!;
            const { x, y, width } = element.getBoundingClientRect();
            const { fontFamily, fontSize } = getComputedStyle(element);
            return { x, y, width, fontFamily, fontSize };
        };
        return {
            heading: measure("main h1"),
            search: measure("input[type=search]"),
            sidebar: measure("#mdbook-sidebar, #api-navigation"),
            chapter: measure(".chapter .part-title"),
        };
    });
    const referenceLayout = new Map<number, Awaited<ReturnType<typeof layout>>>();
    let examples = 0;
    let guideLinks = 0;
    let signatures = 0;
    // Parse in Chromium without loading the complete search index and fonts
    // again for each of the hundreds of individual reference pages.
    for (const [id, section] of references) {
        const url = base + id + ".html";
        const html = await Bun.file("book/" + id + ".html").text();
        const data = await page.evaluate(source => {
            const doc = new DOMParser().parseFromString(source, "text/html");
            const code = [...doc.querySelectorAll(":is(main, article) > .signature code.language-blood")];
            return {
                title: doc.querySelector("main h1")?.textContent,
                shortcuts: [...doc.querySelectorAll(".section-links a")].map(a => a.getAttribute("href")),
                defaultProviders: [...doc.querySelectorAll("main .default-provider")].map(badge =>
                    badge.previousElementSibling?.getAttribute("href")),
                layerLinks: [...doc.querySelectorAll(".layer-provider a")].map(a =>
                    [a.textContent, a.getAttribute("href")]),
                memberships: [...doc.querySelectorAll(".included-in")].map(el => ({
                    owner: el.closest("article")?.id ?? "",
                    links: [...el.querySelectorAll("a")].map(a => [a.textContent, a.getAttribute("href")]),
                })),
                bundleRows: [...doc.querySelectorAll(".bundle-layers tbody tr")].map(row =>
                    [...row.querySelectorAll("a")].map(a => [a.textContent, a.getAttribute("href")])),
                layerNav: [...doc.querySelectorAll('aside [data-group="layer"] a')].map(a =>
                    [a.textContent, a.getAttribute("href")]),
                raiserGroups: [...doc.querySelectorAll(".raised-by section")].map(group => ({
                    heading: group.querySelector("h3")?.textContent,
                    links: [...group.querySelectorAll("a")].map(a => [a.textContent, a.getAttribute("href")]),
                })),
                raiserNav: !!doc.querySelector('aside a[href="#raised-by"]'),
                raiserCount: doc.querySelector("#raised-by small")?.textContent,
                dependentGroups: [...doc.querySelectorAll(".required-by section")].map(group => ({
                    heading: group.querySelector("h3")?.textContent,
                    links: [...group.querySelectorAll("a")].map(a => [a.textContent, a.getAttribute("href")]),
                })),
                dependentNav: !!doc.querySelector('aside a[href="#group-required-by"]'),
                dependentCount: doc.querySelector("#group-required-by small")?.textContent,
                layerCount: doc.querySelector("#group-layer small")?.textContent,
                implCount: doc.querySelector("#trait-implementations small, #implementors small")?.textContent,
                implLinks: [...doc.querySelectorAll(".trait-implementations a, .implementors a")].map(a =>
                    [a.textContent, a.getAttribute("href")]),
                usageCount: doc.querySelector("#used-by small")?.textContent,
                usages: [...doc.querySelectorAll(".used-by section")].map(group => ({
                    heading: group.querySelector("h3")?.textContent,
                    links: [...group.querySelectorAll("a")].map(a => [a.textContent, a.getAttribute("href")]),
                })),
                trail: [...doc.querySelectorAll(".breadcrumbs li")].map(li => ({
                    label: li.textContent, href: li.querySelector("a")?.getAttribute("href") ?? null,
                    current: li.getAttribute("aria-current"),
                })),
                canonical: [...doc.querySelectorAll('head link[rel="canonical"]')].map(e => e.getAttribute("href")),
                descriptions: [...doc.querySelectorAll('head meta[name="description"]')].map(e => e.getAttribute("content")),
                anchors: [...doc.querySelectorAll("[id]")].map(e => e.id),
                links: [...doc.querySelectorAll("a[href]")].map(a => a.getAttribute("href")!),
                members: [...doc.querySelectorAll(".api-member")].map(el => ({
                    name: doc.body.dataset.section + "." + el.id.replace(/(^|\.)field\./, "$1"),
                    payload: el.querySelector(":scope > pre code.language-blood, .symbol-heading code.language-blood")?.textContent ?? "",
                    signature: el.querySelector(".signature code.language-blood")?.textContent ?? "",
                    documented: !!el.querySelector("p, ul, ol, blockquote"),
                })),
                signatures: code.map(e => e.textContent),
                highlighted: [...doc.querySelectorAll("main code.language-blood")].every(e => e.querySelector("span[style]")),
                sources: [...doc.querySelectorAll(".signature > a")].map(a => a.getAttribute("href")),
            };
        }, html);
        anchors.set(url, new Set(data.anchors));
        for (const href of data.links) {
            const target = new URL(href, url).href;
            if (target.startsWith("https://guide.test/")) links.set(target, id);
        }
        const scalar = [...scalars].find(type => section.name === "std." + type);
        if (scalar) {
            assert.equal(data.title, "Built-in type " + scalar);
            assert(data.links.includes("../../language.html#types--ownership"));
            assert(data.anchors.includes("std" + scalar));
        } else assert(data.title?.includes(section.name), `Unexpected reference page: ${id}`);
        const provider = defaults.get(section.name);
        const defaultPath = provider && resolver.paths.get(provider)!;
        const href = defaultPath?.startsWith(section.path + "#") ? defaultPath.slice(section.path.length) : "../" + defaultPath;
        assert.deepEqual(data.defaultProviders, provider ? [href] : [], id);
        const external = (providers.get(section.name) ?? []).map(layer => [layer.name, layer.href]);
        assert.deepEqual(data.layerLinks, external, id);
        const local = [
            ...section.children.filter(child => child.declaration?.kind === "layer")
                .map(child => [child.name.split(".").at(-1), "../" + child.path]),
            ...section.members.filter(e => e.kind === "layer").map(e => {
                const name = e.name.split(".").at(-1);
                return [name, "#" + name];
            }),
        ];
        const bundle = section.declaration?.bundleLayers ?? [];
        const symbolLink = (name: string) => [name, "../" + resolver.paths.get(name)];
        const memberships = [section.name, ...section.members.map(e => e.name)].flatMap(name => {
            const links = bundles.filter(b => b.bundleLayers?.includes(name)).map(b => symbolLink(b.name));
            const owner = name === section.name ? "" : name.slice(section.name.length + 1);
            return links.length ? [{ owner, links }] : [];
        });
        assert.deepEqual(data.memberships, memberships, id);
        assert.deepEqual(data.bundleRows, bundle.map(name => {
            const services = provides.get(name);
            assert(services?.length, `Missing service for ${name}`);
            return [name, ...services].map(symbolLink);
        }), id);
        assert.deepEqual(data.layerNav, [...local, ...external, ...bundle.map(symbolLink)], id);
        assert.equal(data.layerCount, data.layerNav.length ? String(data.layerNav.length) : undefined, id);
        const implEntries = implementations.get(section.name) ?? [];
        const isTrait = section.declaration?.kind === "trait";
        assert.equal(data.implCount, implEntries.length ? `(${implEntries.length})` : undefined, id);
        assert.deepEqual(data.implLinks, implEntries.map(e => [e.sig, "../" + resolver.paths.get(e.name)]), id);
        const usage = usages.get(section.name);
        assert.equal(data.shortcuts.includes("#trait-implementations"), !isTrait && implEntries.length > 0, id);
        assert.equal(data.shortcuts.includes("#implementors"), isTrait && implEntries.length > 0, id);
        assert.equal(data.shortcuts.includes("#used-by"), !!usage, id);
        const count = usage && new Set([...usage.parameters, ...usage.returns]).size;
        assert.equal(data.usageCount, count ? `(${count})` : undefined, id);
        const group = (label: string, names: Set<string>) => ({
            heading: label + " " + names.size,
            links: [...names].sort().map(name => [name, "../" + resolver.paths.get(name)]),
        });
        const raisers = raisedBy.get(section.name);
        assert.equal(data.raiserNav, !!raisers, id);
        assert.equal(data.shortcuts.includes("#raised-by"), !!raisers, id);
        assert.equal(data.raiserCount, raisers ?
            `(${raisers.functions.size + raisers.operations.size + raisers.traitMethods.size})` : undefined, id);
        assert.deepEqual(data.raiserGroups, raisers ? [
            group("Functions", raisers.functions), group("Operations", raisers.operations),
            group("Trait methods", raisers.traitMethods),
        ].filter(g => g.links.length) : [], id);
        const dependents = requiredBy.get(section.name);
        assert.equal(data.dependentNav, !!dependents, id);
        assert.equal(data.shortcuts.includes("#group-required-by"), !!dependents, id);
        assert.equal(data.dependentCount, dependents ?
            `(${dependents.layers.size + dependents.functions.size})` : undefined, id);
        assert.deepEqual(data.dependentGroups, dependents ? [
            group("Layers", dependents.layers), group("Functions", dependents.functions),
        ].filter(g => g.links.length) : [], id);
        assert.deepEqual(data.usages, usage ? [
            group("Parameters", usage.parameters), group("Return types", usage.returns),
        ].filter(g => g.links.length) : [], id);
        const parts = section.name.split(".");
        assert.deepEqual(data.trail, [
            { label: "Standard Library", href: "../index.html", current: null },
            ...parts.map((label, i) => {
                const current = i === parts.length - 1;
                const parent = sections.get(parts.slice(0, i + 1).join("."))!;
                return { label, href: current ? null : "../" + parent.path, current: current ? "page" : null };
            }),
        ], `Incorrect breadcrumb in ${id}`);
        assert.deepEqual(data.canonical, [canonical(id)]);
        assert(data.descriptions.length === 1 && data.descriptions[0]?.includes(section.name), `Missing description in ${id}`);
        assert(data.highlighted, `Missing highlighting in ${id}`);
        const expected = section.declaration ? [section.declaration, ...section.members] : section.members;
        const expectedMembers = expected.flatMap(entry => entry.members.map(m => ({
            name: m.name, payload: m.ty ?? "", signature: m.sig ?? "", documented: !!m.doc.trim(),
        })));
        assert.deepEqual(new Set(data.members), new Set(expectedMembers), `Member data changed in ${id}`);
        assert.equal(data.anchors.length, anchors.get(url)!.size, `Duplicate IDs in ${id}`);
        assert.deepEqual(data.signatures.sort(), expected.map(e => e.sig).sort(), `Signatures changed in ${id}`);
        assert.deepEqual(data.sources.sort(), expected.map(e => {
            const line = lines.get(e.name);
            return `https://github.com/anomalyco/blood/blob/${tag}/${e.file}` + (line ? `#L${line}` : "");
        }).sort());
        signatures += expected.length;
    }
    for (const id of [...pages, "THIRD-PARTY-NOTICES", "index", "print"]) {
        const url = base + id + ".html";
        await page.setViewportSize({ width: 1440, height: 844 });
        await page.goto(url);
        await page.evaluate(() => document.fonts.ready);
        if (id !== "print") {
            assert.equal(await page.locator('head link[rel="canonical"]').getAttribute("href"), canonical(id));
            const description = await page.locator('head meta[name="description"]').getAttribute("content");
            assert(description?.trim(), `Empty description in ${id}`);
            const topic = topics.find((t: { id: string }) => t.id === (id === "index" ? chapters[0] : id));
            if (topic) assert.equal(description, topic.summary || topic.title);
            const preview = await page.locator('head meta[property^="og:"], head meta[name^="twitter:"]').evaluateAll(nodes =>
                Object.fromEntries(nodes.map(el => [el.getAttribute("property") ?? el.getAttribute("name"), el.getAttribute("content")])));
            assert.equal(preview["og:url"], canonical(id));
            assert.equal(preview["twitter:card"], "summary_large_image");
            assert(preview["og:title"] && (await page.title()).includes(preview["og:title"]), `Unexpected preview title in ${id}`);
            assert.equal(preview["twitter:title"], preview["og:title"]);
            for (const prefix of ["og", "twitter"]) {
                assert.equal(preview[prefix + ":description"], description);
                assert.equal(preview[prefix + ":image"], publicBase + "preview.png");
                assert(preview[prefix + ":image:alt"]?.trim());
            }
        }
        if (["index", "api/index", "api/std/vec"].includes(id)) {
            const icons = await page.locator('link[rel~="icon"]').evaluateAll(nodes =>
                nodes.map(node => (node as HTMLLinkElement).href));
            for (const ext of ["svg", "png"]) {
                const icon = icons.find(url => url.endsWith("." + ext));
                assert(icon?.startsWith(base), `Missing local ${ext} favicon in ${id}`);
                const built = Bun.file("book/" + icon.slice(base.length));
                assert.deepEqual(await built.bytes(), await Bun.file("theme/favicon." + ext).bytes());
            }
        }
        const main = page.locator("main");
        assert(await main.locator("h1").count(), `Empty page: ${id}`);
        anchors.set(url, new Set(await page.locator("[id]").evaluateAll(nodes => nodes.map(n => n.id))));
        for (const href of await page.locator("a[href]").evaluateAll(nodes => nodes.map(a => (a as HTMLAnchorElement).href))) {
            if (href.startsWith("https://guide.test/")) links.set(href, id);
        }

        if (id === "api/index") {
            assert.deepEqual((await main.locator("h2").allTextContents()).slice(0, 3),
                ["Built-in Types", "Prelude", "Top-level modules"]);
            const prelude = new Map([...source.prelude].filter(([, name]) => name));
            assert.equal(prelude.get("Vec"), "std.Vec");
            assert.equal(prelude.get("Mutex"), "std.sync.Mutex");
            for (const [key, selector, expected] of [
                ["builtin", ".builtin-types", builtins], ["prelude", ".prelude", prelude],
            ] as const) {
                const shortcuts = await main.locator(selector + " a").evaluateAll(nodes =>
                    nodes.map(el => [el.textContent, el.getAttribute("href")] as const));
                assert.equal(shortcuts.length, expected.size);
                assert.deepEqual(new Map(shortcuts), new Map([...expected].map(([label, name]) =>
                    [label, resolver.paths.get(name!)])));
                assert.deepEqual(await page.locator(`aside [data-group="${key}"] a`).allTextContents(),
                    shortcuts.map(([label]) => label));
            }
            const index: string[][] = await page.evaluate("symbols");
            const names = new Set(index.map(([name]) => name));
            assert(members.every(m => names.has(m.name)), "Missing member search entries");
            assert(entries.every(e => !e.members.length || ["struct", "enum", "service", "trait"].includes(e.kind)), "Unexpected member owner");
            const fields = index.filter(([, , kind]) => kind === "Field").map(([name, path]) => [name, path]);
            assert.deepEqual(new Map(fields), resolver.fieldPaths);
            assert(entries.every(entry => names.has(entry.name)), "Missing API search entries");
            for (const [name, path] of index) links.set(base + "api/" + path, name);
        }
        const code = main.locator("pre code.language-blood");
        if (chapters.includes(id)) {
            const md = await Bun.file(`generated/${id}.md`).text();
            const expected = [...md.matchAll(/^(?:`{3,}|~{3,})blood *\n([\s\S]*?)^(?:`{3,}|~{3,}) *$/gm)].map(m => m[1]);
            assert.deepEqual(await code.allTextContents(), expected, `Code changed in ${id}`);
            examples += expected.length;
            const references = await main.locator("code a").evaluateAll(nodes => nodes.map(a => ({
                name: a.getAttribute("title"), path: a.getAttribute("href"), text: a.textContent,
                excluded: !!a.closest("h1,h2,h3,h4,h5,h6,pre code:not(.language-blood)"),
            })));
            for (const { name, path, text, excluded } of references) {
                assert(name && text && !excluded, `Unexpected guide link in ${id}: ${text}`);
                const [first, ...rest] = text.replaceAll("r#", "").split(".");
                assert.equal(name, [source.prelude.get(first) ?? first, ...rest].join("."));
                assert.equal(path, "api/" + resolver.paths.get(name), `Wrong destination in ${id}: ${text}`);
            }
            guideLinks += references.length;
            if (id === "ownership") {
                const inline = await main.locator("code").allTextContents();
                assert(inline.includes("blood map --sig std.text.split_views"));
                assert(inline.includes("Vec.drain_with(move v) { move x => ... }"));
            }
        }
        const highlighted = await code.evaluateAll(nodes => nodes.every(node => node.querySelector("span[style]")));
        assert(highlighted, `Missing highlighting in ${id}`);
        for (const width of [1440, 390, 320]) {
            if (width !== 1440) {
                await page.setViewportSize({ width, height: 844 });
                await page.reload();
                await page.evaluate(() => document.fonts.ready);
            }
            if (id === "index" || id === "api/index") {
                if (id === "api/index") referenceLayout.set(width, await layout());
                else assert.deepEqual(await layout(), referenceLayout.get(width), `Layout differs at ${width}px`);
                const current = page.locator(".site-header [aria-current]");
                assert.equal(await current.textContent(), id === "index" ? "Guide" : "Standard Library");
                const release = page.locator(".site-header .version");
                assert.equal(await release.getAttribute("href"), `https://github.com/anomalyco/blood/releases/tag/${tag}`);
                assert.equal(await release.textContent(), tag);
                await release.click({ trial: true, timeout: 3000 });
            }
            const tablesFit = await page.locator("main .table-wrapper").evaluateAll(wrappers =>
                wrappers.every(el => el.scrollWidth <= el.clientWidth + 1));
            assert(tablesFit, `Table overflow in ${id} at ${width}px`);
            const labelsMatch = await page.locator("main table.stackable").evaluateAll(tables =>
                tables.every(table => {
                    const headers = [...table.querySelectorAll("thead th")];
                    const stacked = table.parentElement!.clientWidth <= 600;
                    return [...table.querySelectorAll("tbody td")].every(cell => {
                        const label = cell.querySelector(".cell-label");
                        return label?.textContent === headers[(cell as HTMLTableCellElement).cellIndex].textContent &&
                            Boolean(label?.getClientRects().length) === stacked;
                    });
                }));
            assert(labelsMatch, `Incorrect table labels in ${id} at ${width}px`);
            const fits = await page.evaluate(() =>
                document.documentElement.scrollWidth <= innerWidth &&
                [...document.querySelectorAll("main pre code")].every(e => e.scrollWidth <= e.clientWidth + 1));
            assert(fits, `Horizontal overflow in ${id} at ${width}px`);
        }
    }
    assert(examples > 0, "No Blood examples found");
    for (const [href, source] of links) {
        const [target, hash] = href.split("#");
        const ids = anchors.get(target === base ? base + "index.html" : target);
        assert(ids && (!hash || ids.has(decodeURIComponent(hash))), `Broken link in ${source}: ${href}`);
    }
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"], { origin: new URL(base).origin });
    await page.goto(base + "testing.html");
    const escaped = page.locator('main code a[title="std.test.TempDir"]').first();
    assert.equal(await escaped.textContent(), "std.r#test.TempDir");
    await escaped.click();
    await page.waitForURL(base + "api/std/test.tempdir.html");
    await page.goto(base + "language.html");
    assert(await page.locator('main p code a[title="std.Vec"]').count());
    assert.equal(await page.locator('main pre code a[title="std.Vec"]').count(), 0, "Linked a comment");
    await page.goto(base + "std.html");
    const exampleLink = page.locator('main pre a[title="std.sys.Fs.read_text"]').first();
    const exampleBlock = page.locator('main pre:has(a[title="std.sys.Fs.read_text"])').first();
    const copiedCode = await exampleBlock.locator("code").textContent();
    await exampleBlock.hover();
    await exampleBlock.locator(".clip-button").click();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), copiedCode);
    await exampleLink.click();
    await page.waitForURL(base + "api/std/sys.fs.html#read_text");
    await page.goto(base);
    const search = page.locator("#mdbook-searchbar");
    async function checkHeaderSearch() {
        const field = page.locator(".site-header input[type=search]");
        const top = await field.evaluate(el => el.getBoundingClientRect().top);
        const offset = await page.evaluate(() => {
            window.scrollTo(0, 500);
            return window.scrollY;
        });
        assert(offset > 0);
        await page.keyboard.press("/");
        assert(await field.evaluate(el => el === document.activeElement));
        assert.equal(await field.evaluate(el => el.getBoundingClientRect().top), top);
        assert.equal(await page.evaluate(() => window.scrollY), offset);
        await page.keyboard.press("Escape");
    }
    await checkHeaderSearch();
    assert(await search.isVisible());
    await search.click();
    await search.pressSequentially("ownership");
    await page.locator('#mdbook-searchresults a[href*="ownership.html"]').first().waitFor({ timeout: 5000 });
    await page.keyboard.press("Escape");
    await page.click("#mdbook-search-toggle");
    assert(await search.evaluate(node => node === document.activeElement));
    await page.goto(base);
    await page.locator(".library-link").click();
    await page.waitForURL(base + "api/index.html");
    assert.equal(signatures, entries.length);
    assert.equal(await page.locator("#mdbook-sidebar").count(), 0);
    await page.getByRole("button", { name: "Search", exact: true }).click();
    assert(await page.locator("input[type=search]").evaluate(node => node === document.activeElement));
    await page.evaluate(() => { window.print = () => document.body.dataset.printed = "yes"; });
    await page.getByRole("button", { name: "Print this page" }).click();
    assert.equal(await page.locator("body").getAttribute("data-printed"), "yes");
    const apiSearch = page.getByRole("combobox", { name: "Search standard library" });
    const options = page.getByRole("option");
    const firstName = options.first().locator("span");
    await page.keyboard.press("/");
    assert(await apiSearch.evaluate(node => node === document.activeElement));
    await apiSearch.fill("std.Vec.psuh");
    assert.equal(await options.count(), 0);
    assert.equal(await page.locator("#results").textContent(), "No matching symbols");
    for (const [query, module] of builtins) {
        await apiSearch.fill(query);
        assert.equal(await firstName.textContent(), module);
        assert.equal(await options.first().locator("small").textContent(), scalars.has(query) ? "Built-in type" : "Module");
        assert.equal(await options.first().getAttribute("href"), base + "api/" + sections.get(module)!.path);
    }
    for (const name of ["std.log", "std.Log"]) {
        await apiSearch.fill(name);
        assert.equal(await firstName.textContent(), name);
    }
    await apiSearch.fill("reserve");
    const names = await options.locator("span").allTextContents();
    assert(names[0].endsWith(".reserve"));
    const prefix = names.findIndex(name => name.includes(".reserve_"));
    assert(prefix > 0 && names.findIndex(name => name.includes("_reserve")) > prefix);
    await apiSearch.fill("vec.push");
    assert.equal(await firstName.textContent(), "std.Vec.push");
    assert.equal(await options.first().locator("small").textContent(), "Method");
    await apiSearch.press("ArrowDown");
    await apiSearch.press("ArrowDown");
    assert.equal(await apiSearch.getAttribute("aria-activedescendant"), "result-1");
    await apiSearch.press("Escape");
    assert.equal(await apiSearch.getAttribute("aria-expanded"), "false");
    assert.equal(await apiSearch.inputValue(), "vec.push");
    await apiSearch.press("ArrowDown");
    await apiSearch.press("ArrowDown");
    await apiSearch.press("ArrowUp");
    assert.equal(await apiSearch.getAttribute("aria-activedescendant"), "result-0");
    await apiSearch.press("Enter");
    await page.waitForURL(base + "api/std/vec.html#push");
    await page.keyboard.press("/");
    await apiSearch.fill("std.Vec.push");
    await options.first().click();
    await page.waitForURL(base + "api/std/vec.html#push");
    async function checkCopy(selector: string, value: string, expected: string) {
        const group = page.locator(selector);
        const example = value === "example";
        const icon = group.locator(example ? ".clip-button" : '.copy-icon[aria-hidden="true"]').first();
        assert.equal(await icon.evaluate(el => getComputedStyle(el, "::before").content), clipboardIcon);
        if (example) {
            assert.equal(await icon.textContent(), "");
            await icon.focus();
            await icon.press("Enter");
        } else {
            await group.locator('.copy-actions button[value="' + value + '"]').click();
        }
        await page.getByRole("status").filter({ hasText: new RegExp("^" + value + " copied$", "i") }).waitFor({ timeout: 3000 });
        assert.equal(await page.evaluate(() => navigator.clipboard.readText()), expected);
    }
    await checkCopy("#push", "signature", entries.find(entry => entry.name === "std.Vec.push")!.sig);
    await checkCopy("#push", "name", "std.Vec.push");
    await checkCopy("#len", "link", base + "api/std/vec.html#len");
    await checkCopy("main > .symbol-heading", "link", base + "api/std/vec.html");
    const receiver = page.locator('#push code a[title="std.Vec"]');
    assert.equal(await receiver.textContent(), "std.Vec");
    await page.goto(base + "api/std/json.html#MAX_DEPTH");
    await checkCopy("#MAX_DEPTH", "signature", entries.find(e => e.name === "std.json.MAX_DEPTH")!.sig);
    await page.goto(base + "api/std/crypto.sipkey.html");
    await checkCopy("main > .symbol-heading", "signature", entries.find(e => e.name === "std.crypto.SipKey")!.sig);
    await page.goto(base + "api/std/sys.clock.html#group-layer");
    assert(await page.locator("#Live .default-provider").isVisible());
    await page.locator('#Live .symbol-heading a[href="#Live"]').click();
    await checkCopy("#Live", "name", "std.sys.Clock.Live");
    await apiSearch.fill("AeadError.InputTooLong");
    assert.equal(await options.first().locator("small").textContent(), "Variant");
    await apiSearch.press("Enter");
    await page.waitForURL(base + "api/std/crypto.aeaderror.html#InputTooLong");
    const targetHeading = page.locator(":target > .symbol-heading");
    assert(await targetHeading.evaluate(el => el.getAnimations().length > 0), "Search result was not highlighted");
    await checkCopy("#InputTooLong", "name", "std.crypto.AeadError.InputTooLong");
    await page.goto(base + "api/std/crypto.html#AeadError.InputTooLong");
    await page.waitForURL(base + "api/std/crypto.aeaderror.html#InputTooLong");
    await page.goto(base + "api/std/index.html#Malformed.field.at");
    await page.waitForURL(base + "api/std/malformed.html#field.at");
    await checkCopy('[id="field.at"]', "name", "std.Malformed.at");
    await page.goto(base + "api/std/index.html#Malformed");
    await page.waitForURL(base + "api/std/malformed.html");
    const raised = page.locator(".raised-by");
    assert.equal(await raised.getAttribute("open"), null);
    await page.locator('.section-links a[href="#raised-by"]').click();
    await raised.getByText("bind.Pack.unpack", { exact: true }).click();
    await page.waitForURL(base + "api/bind/pack.html#unpack");
    await page.goto(base + "api/std/sys.ioerror.html#raised-by");
    const raisedFilter = raised.locator("input");
    await raisedFilter.fill("  Fs.  ");
    assert.equal(await raised.locator("section:visible").count(), 2);
    assert(await raised.locator("li:visible").evaluateAll(items =>
        items.every(item => item.textContent?.toLowerCase().includes("fs."))));
    await raisedFilter.fill("std.sys.fs.read_link");
    assert.equal(await raised.locator("section:visible").count(), 1);
    await raisedFilter.press("Escape");
    assert.equal(await raised.locator("section:visible").count(), 2);
    const operations = raised.locator("section").filter({ hasText: "Operations" });
    assert.equal(await operations.locator("a:visible").count(), 10);
    await operations.getByText("Show all", { exact: false }).click();
    assert.equal(await operations.locator("a:visible").count(), raisedBy.get("std.sys.IoError")!.operations.size);
    assert(await raised.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    await operations.getByText("Show less").click();
    assert.equal(await operations.locator("a:visible").count(), 10);
    await apiSearch.fill("std.sys.Fs.native_fd");
    assert.equal(await options.first().locator("small").textContent(), "Operation");
    await apiSearch.press("Enter");
    await page.waitForURL(base + "api/std/sys.fs.html#native_fd");
    await checkCopy("#native_fd", "link", base + "api/std/sys.fs.html#native_fd");
    await checkCopy("#read", "signature", members.find(m => m.name === "std.sys.Fs.read")!.sig!);
    const required = page.locator(".required-by");
    assert.equal(await required.getAttribute("open"), null);
    await page.locator('.section-links a[href="#group-required-by"]').click();
    assert.equal(await required.locator("a:visible").count(), 10);
    await required.locator("input").fill("std.test.find_clang");
    const matchingFunctions = [...requiredBy.get("std.sys.Fs")!.functions].filter(name =>
        name.toLowerCase().includes("std.test.find_clang")).sort();
    assert.deepEqual(await required.locator("a:visible").allTextContents(), matchingFunctions);
    await required.getByRole("button", { name: "Clear" }).click();
    await required.getByText("Show all", { exact: false }).click();
    assert.equal(await required.locator("a:visible").count(), requiredBy.get("std.sys.Fs")!.functions.size);
    assert(await required.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    await required.getByText("Show less").click();
    assert.equal(await required.locator("a:visible").count(), 10);
    await page.locator('.section-links a[href="#group-layer"]').click();
    await page.locator(".layer-provider").getByText("std.sys.MemFs", { exact: true }).click();
    await page.waitForURL(base + "api/std/sys.html#MemFs");
    await page.locator('#MemFs code a[title="std.sys.VolumeSwap"]').first().click();
    await page.waitForURL(base + "api/std/sys.volumeswap.html");
    assert(await page.locator('.layer-provider a[href="../std/sys.html#MemFs"]').isVisible());
    await page.goto(base + "api/std/sys.html#Host");
    await page.waitForURL(base + "api/std/sys.host.html");
    await page.locator(".bundle-layers").getByText("std.sys.Net.Live", { exact: true }).click();
    await page.waitForURL(base + "api/std/sys.net.html#Live");
    await page.locator("#Live .included-in a").click();
    await page.waitForURL(base + "api/std/sys.host.html");
    await page.goto(base + "api/std/sim.html#NetEnv");
    await page.waitForURL(base + "api/std/sim.netenv.html");
    await page.locator(".bundle-layers").getByText("std.sys.Net", { exact: true }).click();
    await page.waitForURL(base + "api/std/sys.net.html");
    await page.goto(base + "api/std/sys.clock.html#group-required-by");
    await required.getByText("Show all", { exact: false }).click();
    await required.getByText("std.time.sleep", { exact: true }).click();
    await page.waitForURL(base + "api/std/time.html#sleep");
    await page.goto(base + "api/std/sim.clockctrl.html");
    await page.locator('.section-links a[href="#group-required-by"]').click();
    await required.getByText("std.sim.SimNet", { exact: true }).click();
    await page.waitForURL(base + "api/std/sim.simnet.html");
    assert.deepEqual(await page.locator("main > .included-in a").allTextContents(),
        ["std.sim.NetEnv", "std.sim.SimHost"]);
    await page.locator("main > .included-in a").last().click();
    await page.waitForURL(base + "api/std/sim.simhost.html");
    await page.locator(".bundle-layers").getByText("std.sim.SimNet", { exact: true }).click();
    await page.waitForURL(base + "api/std/sim.simnet.html");
    await page.locator('main > .signature a[title="std.sim.ClockCtrl"]').click();
    await page.waitForURL(base + "api/std/sim.clockctrl.html");
    await apiSearch.fill("std.sys.FsSys.mkdir");
    assert.equal(await options.first().locator("small").textContent(), "Operation");
    await apiSearch.press("Enter");
    await page.waitForURL(base + "api/std/sys.fssys.html#mkdir");
    await checkCopy("#mkdir", "name", "std.sys.FsSys.mkdir");
    await page.goto(base + "api/std/sys.html#FsSys");
    await page.waitForURL(base + "api/std/sys.fssys.html");
    await page.goto(base + "api/std/sys.clock.html#TestControl.advance");
    await page.waitForURL(base + "api/std/sys.clock.testcontrol.html#advance");
    await checkCopy("#advance", "link", base + "api/std/sys.clock.testcontrol.html#advance");
    await apiSearch.fill("std.Eq.eq");
    assert.equal(await options.first().locator("small").textContent(), "Trait method");
    await apiSearch.press("Enter");
    await page.waitForURL(base + "api/std/eq.html#eq");
    await checkCopy("#eq", "name", "std.Eq.eq");
    await checkCopy("#eq", "link", base + "api/std/eq.html#eq");
    await checkCopy("#eq", "signature", members.find(m => m.name === "std.Eq.eq")!.sig!);
    await apiSearch.fill("std.MmapTable.header");
    assert.deepEqual(await options.locator("small").allTextContents(), ["Method", "Field"]);
    assert.equal(await options.first().getAttribute("href"), base + "api/std/mmaptable.html#header");
    await options.nth(1).click();
    const fieldUrl = base + "api/std/mmaptable.html#field.header";
    await page.waitForURL(fieldUrl);
    await checkCopy('[id="field.header"]', "name", "std.MmapTable.header");
    await checkCopy('[id="field.header"]', "link", fieldUrl);
    await apiSearch.fill("ListenOptions.v6_only");
    await apiSearch.press("Enter");
    await page.waitForURL(base + "api/std/sys.html#ListenOptions.field.v6_only");
    assert.equal(await page.locator(':target .symbol-heading a[title="std.bool"]').getAttribute("href"), "../std/bool.html");
    assert.equal(await page.locator('[id="ListenOptions.field.backlog"] a[title="std.i32"]').textContent(), "i32");
    await page.locator(':target .symbol-heading a[title="std.Option"]').click();
    await page.waitForURL(base + "api/std/option.html");
    await page.goto(base + "api/std/index.html#Eq.eq");
    await page.waitForURL(base + "api/std/eq.html#eq");
    await page.goto(base + "api/std/index.html");
    await page.evaluate(() => { location.hash = "Json"; });
    await page.waitForURL(base + "api/std/json-trait.html");
    const example = "main > .api-example";
    await checkCopy(example, "example", await page.locator(example + " pre code").first().textContent() ?? "");
    for (const [module, id] of [["text", "next_field"], ["sys.thread", "spawn"]]) {
        await page.goto(base + `api/std/${module}.html#${id}`);
        assert(await targetHeading.evaluate(el => el.getAnimations().length > 0), "Direct link was not highlighted");
        const selector = "#" + id + " .api-example";
        const code = await page.locator(selector + " pre code").textContent();
        assert(code);
        await checkCopy(selector, "example", code);
    }
    await page.locator(".breadcrumbs").getByRole("link", { name: "sys", exact: true }).click();
    await page.waitForURL(base + "api/std/sys.html");
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(base + "api/std/map.html");
    await page.locator('main p a[title="std.Map.remove"]').first().click();
    await page.waitForURL(base + "api/std/map.html#remove");
    assert.equal(await targetHeading.evaluate(el => el.getAnimations().length), 0);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.locator('#get code a[title="std.Eq"]').first().click();
    await page.waitForURL(base + "api/std/eq.html");
    const implementors = page.locator(".implementors");
    assert.equal(await implementors.getAttribute("open"), null);
    await page.locator('.section-links a[href="#implementors"]').click();
    await page.waitForURL(base + "api/std/eq.html#implementors");
    assert.equal(await implementors.locator("a:visible").count(), 10);
    const filter = implementors.locator("input");
    await filter.fill("FoR Std.Vec<");
    assert.equal(await implementors.locator("a:visible").count(), 1);
    assert.equal(await implementors.locator("output").textContent(), "1 match");
    assert.equal(await implementors.locator(".more-uses summary").isVisible(), false);
    await filter.press("/");
    assert(await filter.evaluate(el => el === document.activeElement));
    assert.equal(await implementors.locator("output").textContent(), "No matches");
    assert.equal(await implementors.locator("a:visible").count(), 0);
    assert(await implementors.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    await filter.press("Escape");
    assert.equal(await implementors.locator("a:visible").count(), 10);
    await implementors.getByText("Show all", { exact: false }).click();
    assert.equal(await implementors.locator("a:visible").count(), eqImpls.length);
    assert(await implementors.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    await implementors.getByText("Show less").click();
    assert.equal(await implementors.locator("a:visible").count(), 10);
    await page.goto(base + "api/std/iter-trait.html#implementors");
    assert.equal(await implementors.locator(".more-uses").count(), 0);
    assert.equal(await implementors.locator("input").count(), 0);
    await implementors.locator('a[href="../std/index.html#Iter_u64_for_Range"]').click();
    await page.waitForURL(base + "api/std/index.html#Iter_u64_for_Range");
    await page.goto(base + "api/std/text.html");
    await page.locator(".section-links").getByText("Trait Implementations for str").click();
    await page.waitForURL(base + "api/std/text.html#trait-implementations");
    await page.locator('.trait-implementations a[href="../std/index.html#Eq_for_str"]').click();
    await page.waitForURL(base + "api/std/index.html#Eq_for_str");
    await page.goto(base + "api/std/vec.html#push");
    await checkHeaderSearch();
    for (const id of ["trait-implementations", "used-by"]) {
        const shortcut = page.locator(`.section-links a[href="#${id}"]`);
        await shortcut.click();
        await page.waitForURL(base + "api/std/vec.html#" + id);
        assert(await page.locator(`details[open] > #${id}`).isVisible());
        await page.locator("#" + id).click();
        await shortcut.click();
        assert(await page.locator(`details[open] > #${id}`).isVisible());
        await page.locator("#" + id).click();
    }
    const traits = page.locator(".trait-implementations");
    assert.equal(await traits.getAttribute("open"), null);
    await page.getByRole("button", { name: "Toggle navigation" }).click();
    await page.locator('aside a[href="#trait-implementations"]').click();
    await page.waitForURL(base + "api/std/vec.html#trait-implementations");
    assert.equal(await traits.locator("a:visible").count(), vecImpls.length);
    assert(await traits.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    await traits.locator('a[href="../std/index.html#Eq_for_Vec"]').click();
    await page.waitForURL(base + "api/std/index.html#Eq_for_Vec");
    await page.goto(base + "api/std/vec.html#trait-implementations");
    assert(await traits.locator("a").first().isVisible());
    await page.goto(base + "api/std/vec.html#push");
    const panel = page.locator(".used-by");
    assert.equal(await panel.getAttribute("open"), null);
    await page.getByRole("button", { name: "Toggle navigation" }).click();
    await page.locator('aside a[href="#used-by"]').click();
    await page.waitForURL(base + "api/std/vec.html#used-by");
    const parameters = panel.locator("section").first();
    assert.equal(await parameters.locator("a:visible").count(), 10);
    await parameters.getByText("Show all", { exact: false }).click();
    assert.equal(await parameters.locator("a:visible").count(), usages.get("std.Vec")!.parameters.size);
    assert(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    const vecUses = usages.get("std.Vec")!;
    const unique = [...new Set([...vecUses.parameters, ...vecUses.returns])];
    const shared = unique.find(name => vecUses.parameters.has(name) && vecUses.returns.has(name) &&
        unique.filter(other => other.toLowerCase().includes(name.toLowerCase())).length === 1)!;
    await panel.locator("input").fill(shared);
    assert.equal(await panel.locator("a:visible").count(), 2);
    assert.equal(await panel.locator("output").textContent(), "1 match");
    await panel.getByRole("button", { name: "Clear" }).click();
    assert.equal(await parameters.locator("a:visible").count(), usages.get("std.Vec")!.parameters.size);
    assert.equal(await panel.locator("section").last().locator("a:visible").count(), 10);
    await parameters.getByText("Show less").click();
    assert.equal(await parameters.locator("a:visible").count(), 10);
    await page.goto(base + "api/std/result.html#used-by");
    await panel.getByRole("link", { name: "std.Option.ok_or", exact: true }).click();
    await page.waitForURL(base + "api/std/option.html#ok_or");
    await page.goto(base + "api/std/vec.html#push");
    const picker = page.getByLabel("Color theme");
    const choose = (name: string) => picker.getByRole("button", { name, exact: true }).click();
    const selected = () => picker.locator('[aria-pressed="true"]').getAttribute("aria-label");
    assert.equal(await picker.getByRole("button").count(), 3);
    await choose("Dark");
    assert(await page.locator("html.coal").count());
    await page.getByRole("button", { name: "Toggle navigation" }).click();
    await page.locator('nav a[href="#len"]').click();
    await page.waitForURL(base + "api/std/vec.html#len");
    assert(!await page.locator("aside nav").isVisible(), "Mobile navigation stayed open");
    await page.getByRole("link", { name: "Guide", exact: true }).click();
    await page.waitForURL(base + "index.html");
    assert(await page.locator("html.coal").count());

    await page.click("#mdbook-sidebar-toggle");
    assert(await page.locator("#mdbook-sidebar-toggle-anchor").isChecked());
    await page.click("#mdbook-sidebar-toggle");
    await page.locator('.site-tools a[href="print.html"]').click({ trial: true });
    const palette = () => page.evaluate(() => {
        const style = getComputedStyle(document.documentElement);
        return ["--bg", "--fg", "--sidebar-bg", "--links"].map(key => style.getPropertyValue(key));
    });
    for (const theme of ["Light", "Dark", "Auto"]) {
        await choose(theme);
        assert(await page.locator("html." + (theme === "Dark" ? "coal" : "light")).count());
        const colors = await palette();
        await page.locator(".library-link").click();
        await page.waitForURL(base + "api/index.html");
        assert.equal(await selected(), theme);
        assert.deepEqual(await palette(), colors, "Palette mismatch for " + theme);
        if (theme === "Auto") {
            await page.emulateMedia({ colorScheme: "dark" });
            await page.waitForSelector("html.coal");
        }
        await page.locator(".guide-link").click();
        await page.waitForURL(base + "index.html");
        assert.equal(await selected(), theme);
    }
    assert(await page.locator("html.coal").count());
    await page.emulateMedia({ colorScheme: "light" });
    await page.waitForSelector("html.light");
    await page.setViewportSize({ width: 1440, height: 844 });
    const vec = base + "api/std/vec.html";
    await page.goto(vec);
    const methods = page.locator('aside details[data-group="method"]');
    assert.equal(Number(await methods.locator("summary small").textContent()), await methods.locator("a").count());
    await methods.locator("summary").click();
    await page.reload();
    assert.equal(await methods.getAttribute("open"), null);
    await page.goto(base + "api/std/map.html");
    assert(await methods.locator("a").first().isVisible(), "Collapsed state leaked to another page");
    await page.goto(vec + "#push");
    await page.locator('aside a[href="#push"][aria-current="location"]').waitFor({ timeout: 5000 });
    await page.locator("article#len").evaluate(el => el.scrollIntoView());
    await page.locator('aside a[href="#len"][aria-current="location"]').waitFor({ timeout: 5000 });
    await page.goto(base + "api/index.html");
    await page.goto(vec);
    assert.equal(await methods.getAttribute("open"), null, "Deep link overwrote collapsed preference");
    await methods.locator("summary").press("Enter");
    await page.reload();
    assert(await methods.locator("a").first().isVisible());

    await checkCopy("main > .symbol-heading", "name", "std.Vec");
    await checkCopy("#push", "link", vec + "#push");
    assert.deepEqual(errors, []);
    console.log(`Checked ${chapters.length} chapters, ${examples} examples, ${guideLinks} guide-to-API links, ${signatures} API signatures, ${members.length} members, ${lines.size} source locations, ${links.size} internal links, ${sitemap.length} sitemap URLs and search.`);
} finally {
    await browser.close();
}
