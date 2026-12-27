import assert from "node:assert/strict";
import { chromium } from "playwright";

// Render the actual build under its Pages subpath, without a running preview.
const base = "https://guide.test/blood-guide/";
const tag = "v" + (await Bun.file("generated/.blood-version").text()).trim();
const { topics } = await Bun.$`blood guide list --json`.json();
const chapters: string[] = topics.map((topic: { id: string }) => topic.id);
assert(chapters.length > 0, "Blood returned no topics");
const browser = await chromium.launch();
try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 844 } });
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
    assert(await page.locator('a[href="https://github.com/MLgentDev/blood-guide"]').isVisible(), "Missing repository icon");
    const toc = await page.locator(".chapter a").evaluateAll(links => links.map(a => (a as HTMLAnchorElement).href));
    for (const id of chapters) assert(toc.includes(base + id + ".html"), `Missing chapter: ${id}`);
    const anchors = new Map<string, Set<string>>();
    const links = new Map<string, string>();
    let examples = 0;
    for (const id of [...chapters, "THIRD-PARTY-NOTICES", "index", "print"]) {
        const url = base + id + ".html";
        await page.setViewportSize({ width: 1440, height: 844 });
        await page.goto(url);
        await page.evaluate(() => document.fonts.ready);
        const main = page.locator("main");
        assert(await main.locator("h1").count(), `Empty page: ${id}`);
        anchors.set(url, new Set(await main.locator("[id]").evaluateAll(nodes => nodes.map(n => n.id))));
        for (const href of await main.locator("a[href]").evaluateAll(nodes => nodes.map(a => (a as HTMLAnchorElement).href))) {
            if (href.startsWith("https://guide.test/")) links.set(href, id);
        }

        const code = main.locator("pre code.language-blood");
        if (chapters.includes(id)) {
            const md = await Bun.file(`generated/${id}.md`).text();
            const expected = [...md.matchAll(/^(?:`{3,}|~{3,})blood *\n([\s\S]*?)^(?:`{3,}|~{3,}) *$/gm)].map(m => m[1]);
            assert.deepEqual(await code.allTextContents(), expected, `Code changed in ${id}`);
            examples += expected.length;
        }
        const highlighted = await code.evaluateAll(nodes => nodes.every(node => node.querySelector("span[style]")));
        assert(highlighted, `Missing highlighting in ${id}`);
        for (const width of [1440, 390, 320]) {
            if (width !== 1440) {
                await page.setViewportSize({ width, height: 844 });
                await page.reload();
                await page.evaluate(() => document.fonts.ready);
            }
            if (id === "index") {
                const release = page.locator(".menu-title a");
                assert.equal(await release.getAttribute("href"), `https://github.com/anomalyco/blood/releases/tag/${tag}`);
                assert.equal(await release.textContent(), tag);
                await release.click({ trial: true, timeout: 3000 });
            }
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
    await page.goto(base);
    await page.click("#mdbook-search-toggle");
    await page.locator("#mdbook-searchbar").pressSequentially("ownership");
    await page.locator("#mdbook-searchresults a").first().waitFor({ timeout: 5000 });
    assert.deepEqual(errors, []);
    console.log(`Checked ${chapters.length} chapters, ${examples} examples, ${links.size} internal links and search.`);
} finally {
    await browser.close();
}
