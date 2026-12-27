// The renderer prepends the list of [symbol, path, category] records to this file.
const root = new URL(".", document.currentScript.src);
const search = document.querySelector(".search-button");
const [toggle, printPage] = document.querySelectorAll(".site-tools button");
const menu = document.querySelector("aside details");
const narrow = matchMedia("(max-width: 1079px)");
toggle.setAttribute("aria-controls", "api-navigation");
function setMenu(open) {
    menu.open = open;
    toggle.setAttribute("aria-expanded", String(open));
}
function updateMenu() { setMenu(!narrow.matches); }
toggle.onclick = () => {
    setMenu(!menu.open);
    if (menu.open) revealCurrent();
};
printPage.onclick = () => window.print();
narrow.addEventListener("change", updateMenu);
updateMenu();
menu.addEventListener("click", event => {
    if (narrow.matches && event.target.closest("a")) setMenu(false);
});

const input = document.querySelector("input[type=search]");
const results = document.querySelector("#results");
let selected = -1;

function selectResult(index) {
    results.children[selected]?.setAttribute("aria-selected", "false");
    selected = index;
    const option = results.children[index];
    if (!option) {
        input.removeAttribute("aria-activedescendant");
        return;
    }
    option.setAttribute("aria-selected", "true");
    input.setAttribute("aria-activedescendant", option.id);
    option.scrollIntoView({ block: "nearest" });
}

function showResults(open) {
    selectResult(-1);
    results.hidden = !open;
    input.setAttribute("aria-expanded", String(open));
    if (open) results.scrollTop = 0;
}

function matches(query) {
    const lower = query.toLowerCase();
    const preferred = builtinModules.get(lower);
    const found = [];
    for (const [name, path, kind] of symbols) {
        const key = name.toLowerCase();
        if (name !== preferred && !key.includes(lower)) continue;
        // A dot starts a new name, so Vec.push matches std.Vec.push exactly.
        const rank = name === preferred ? -1 : key === lower ? 0 : key.endsWith("." + lower) ? 1
            : key.startsWith(lower) || key.includes("." + lower) ? 2 : 3;
        found.push({ name, path, kind, rank, sameCase: name.includes(query) });
    }
    return found.sort((a, b) => a.rank - b.rank || Number(b.sameCase) - Number(a.sameCase)
        || a.name.length - b.name.length || a.name.localeCompare(b.name, "en")).slice(0, 30);
}

input.addEventListener("input", () => {
    const query = input.value.trim();
    showResults(Boolean(query));
    results.replaceChildren();
    if (!query) return;
    for (const { name, path, kind } of matches(query)) {
        const link = document.createElement("a");
        link.href = new URL(path, root);
        link.id = "result-" + results.childElementCount;
        link.tabIndex = -1;
        link.setAttribute("role", "option");
        link.setAttribute("aria-selected", "false");
        const label = document.createElement("span");
        label.textContent = name;
        const category = document.createElement("small");
        category.textContent = kind;
        link.append(label, category);
        results.append(link);
    }
    if (!results.childElementCount) results.textContent = "No matching symbols";
});

input.addEventListener("keydown", event => {
    if (event.isComposing) return;
    if (event.key === "Escape" && !results.hidden) {
        event.preventDefault();
        showResults(false);
    } else if (event.key === "Enter" && !results.hidden) {
        event.preventDefault();
        results.children[Math.max(0, selected)]?.click();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        const count = results.childElementCount;
        if (!count) return;
        event.preventDefault();
        if (results.hidden) showResults(true);
        const down = event.key === "ArrowDown";
        selectResult(selected < 0 ? (down ? 0 : count - 1) : (selected + (down ? 1 : -1) + count) % count);
    }
});

search.onclick = () => {
    if (narrow.matches) setMenu(false);
    input.focus();
    input.select();
    showResults(Boolean(input.value.trim()));
};
document.addEventListener("keydown", event => {
    if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
    if (event.target.isContentEditable || event.target.matches("input, textarea, select")) return;
    event.preventDefault();
    search.click();
});
input.addEventListener("focus", () => showResults(Boolean(input.value.trim())));
input.addEventListener("click", () => {
    if (results.hidden && input.value.trim()) showResults(true);
});
document.addEventListener("focusin", event => {
    if (event.target !== input && !results.contains(event.target)) showResults(false);
});
document.addEventListener("click", event => {
    if (event.target !== input && !search.contains(event.target)) showResults(false);
});

// Save explicit choices only. Following a deep link temporarily opens its group.
const storageKey = "blood-guide:collapsed:" + location.pathname;
const collapsed = new Set();
try {
    const saved = JSON.parse(localStorage.getItem(storageKey) || "[]");
    if (Array.isArray(saved)) for (const key of saved) collapsed.add(key);
} catch {}
const targets = new Map();
for (const group of menu.querySelectorAll("details[data-group]")) {
    const key = group.dataset.group;
    const summary = group.querySelector("summary");
    group.open = !collapsed.has(key);
    summary.addEventListener("click", () => {
        // The native details toggle runs after the click event.
        if (group.open) collapsed.add(key);
        else collapsed.delete(key);
        try {
            if (collapsed.size) localStorage.setItem(storageKey, JSON.stringify([...collapsed]));
            else localStorage.removeItem(storageKey);
        } catch {}
    });
    targets.set("group-" + key, summary);
    for (const link of group.querySelectorAll('a[href^="#"]')) targets.set(link.hash.slice(1), link);
}

function addListFilter(panel, summary) {
    const rows = [...panel.querySelectorAll("li")].map(item => ({
        item, text: item.textContent.toLowerCase(), href: item.querySelector("a").getAttribute("href"),
    }));
    // A function can occur in both Used by groups. Count it once, as in the summary.
    if (new Set(rows.map(row => row.href)).size <= 10) return;

    const bar = document.createElement("div");
    bar.className = "list-filter";
    bar.innerHTML = `<input type="text" autocomplete="off" spellcheck="false">
        <button type="button" hidden>Clear</button><output></output>`;
    const field = bar.querySelector("input");
    const clear = bar.querySelector("button");
    const status = bar.querySelector("output");
    field.placeholder = panel.querySelector("li code") ? "Filter signatures" : "Filter by name";
    field.setAttribute("aria-label", "Filter " + summary.firstChild.textContent.trim());
    summary.after(bar);

    const groups = [...panel.querySelectorAll("section")];
    const previews = [...panel.querySelectorAll(".more-uses")];
    let expanded;
    function update() {
        const query = field.value.trim().toLowerCase();
        clear.hidden = !field.value;
        // Search the full list and restore each group's previous expansion on clear.
        if (query && !expanded) expanded = previews.map(details => details.open);
        if (expanded) {
            previews.forEach((details, i) => { details.open = Boolean(query) || expanded[i]; });
            if (!query) expanded = undefined;
        }
        panel.classList.toggle("filtering", Boolean(query));
        const matched = new Set();
        for (const { item, text, href } of rows) {
            item.hidden = !text.includes(query);
            if (!item.hidden) matched.add(href);
        }
        for (const group of groups) {
            const count = group.querySelectorAll("li:not([hidden])").length;
            group.hidden = !count;
            group.querySelector("h3 small").textContent = count;
        }
        status.textContent = !query ? "" : !matched.size ? "No matches" :
            matched.size === 1 ? "1 match" : matched.size + " matches";
    }
    function reset() {
        field.value = "";
        update();
        field.focus();
    }
    field.addEventListener("input", update);
    field.addEventListener("keydown", event => {
        if (event.key === "Escape" && field.value && !event.isComposing) {
            event.stopPropagation();
            reset();
        }
    });
    clear.addEventListener("click", reset);
}

const panels = new Map();
for (const summary of document.querySelectorAll("main .related > summary")) {
    const panel = summary.parentElement;
    const link = menu.querySelector(`a[href="#${summary.id}"]`);
    addListFilter(panel, summary);
    panels.set(summary.id, panel);
    targets.set(summary.id, link);
    for (const shortcut of [link, document.querySelector(`.section-links a[href="#${summary.id}"]`)]) {
        shortcut.addEventListener("click", () => { panel.open = true; });
    }
}
const sidebar = menu.parentElement;
const headings = [...document.querySelectorAll("main h2[id], main article[id], main > .api-member[id], main .related > summary")];
let current;
function revealCurrent() {
    if (!current || !menu.open) return;
    const bounds = sidebar.getBoundingClientRect();
    const item = current.getBoundingClientRect();
    if (item.top < bounds.top || item.bottom > bounds.bottom) {
        sidebar.scrollTop += item.top - bounds.top - bounds.height / 2;
    }
}
function markLocation(id, explicit = false) {
    const next = targets.get(id) ?? targets.get(id?.split(".")[0]);
    if (!explicit && current === next) return;
    const previousGroup = current?.closest("details[data-group]");
    current?.removeAttribute("aria-current");
    current = next;
    if (!current) return;
    const group = current.closest("details[data-group]");
    if (group && (explicit || group !== previousGroup)) group.open = true;
    current.setAttribute("aria-current", "location");
    if (!group || group.open) revealCurrent();
}

// Find the last heading above the reading position in logarithmic time,
// including on modules with thousands of entries.
function trackScroll() {
    const limit = toggle.closest("header").getBoundingClientRect().bottom + 24;
    let low = 0, high = headings.length;
    while (low < high) {
        const mid = (low + high) >>> 1;
        if (headings[mid].getBoundingClientRect().top <= limit) low = mid + 1;
        else high = mid;
    }
    markLocation(headings[low - 1]?.id);
}
function followFragment() {
    const panel = panels.get(location.hash.slice(1));
    if (panel) panel.open = true;
    markLocation(location.hash.slice(1), true);
    const heading = document.querySelector(":is(article, .api-member):target > .symbol-heading");
    if (!heading || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const tint = "color-mix(in srgb, var(--links) 20%, transparent)";
    heading.animate([
        { backgroundColor: tint },
        { backgroundColor: tint, offset: .35 },
        { backgroundColor: "transparent" },
    ], { duration: 1800, easing: "ease-out" });
}
if (headings.length) {
    window.addEventListener("scroll", trackScroll, { passive: true });
    window.addEventListener("hashchange", followFragment);
    // Selecting the current result again doesn't fire hashchange.
    results.addEventListener("click", event => {
        if (location.hash && event.target.closest("a")?.href === location.href) followFragment();
    });
    window.addEventListener("load", () => {
        if (location.hash) followFragment();
        else trackScroll();
    });
}
document.addEventListener("keydown", event => {
    if (event.key === "Escape" && narrow.matches && menu.open) {
        setMenu(false);
        toggle.focus();
    }
});

// Older pages used flattened mdBook IDs or nested names such as #Builder.byte.
const section = document.body.dataset.section;
function redirectLegacyFragment() {
    if (!section || !location.hash || document.getElementById(location.hash.slice(1))) return;
    const id = decodeURIComponent(location.hash.slice(1));
    // Inline fields used #Type.field.name, while search uses Type.name.
    const field = id.match(/^(\w+)\.field\.(\w+)$/);
    const match = field ? symbols.find(([name, , kind]) =>
        kind === "Field" && name === section + "." + field[1] + "." + field[2]) :
        symbols.find(([name]) => name.startsWith(section + ".") &&
        (name === section + "." + id || name.toLowerCase().replaceAll(".", "") === id));
    if (match) location.replace(new URL(match[1], root));
}

if (section) {
    redirectLegacyFragment();
    window.addEventListener("hashchange", redirectLegacyFragment);

    const controls = document.createElement("div");
    controls.className = "copy-actions";
    controls.innerHTML = `<span class="copy-icon" aria-hidden="true"></span>
        <button type="button" value="signature" aria-label="Copy signature">Signature</button>
        <button type="button" value="name" aria-label="Copy fully qualified name">Name</button>
        <button type="button" value="link" aria-label="Copy symbol link">Link</button>`;
    for (const button of controls.querySelectorAll("button")) button.title = button.getAttribute("aria-label");
    for (const heading of document.querySelectorAll(".symbol-heading")) {
        const actions = controls.cloneNode(true);
        if (!heading.nextElementSibling?.matches(".signature")) actions.querySelector("button[value=signature]").remove();
        heading.append(actions);
    }
    for (const pre of document.querySelectorAll(".api-example pre")) {
        const actions = document.createElement("div");
        actions.className = "buttons";
        actions.innerHTML = '<button type="button" class="clip-button" value="example" aria-label="Copy example" title="Copy to clipboard"></button>';
        pre.prepend(actions);
    }

    const status = document.createElement("div");
    status.className = "copy-status";
    status.setAttribute("role", "status");
    document.body.append(status);
    let timer;
    document.querySelector("main").addEventListener("click", async event => {
        const button = event.target.closest(".copy-actions button, .api-example .clip-button");
        if (!button) return;
        const symbol = button.closest(".api-member, article");
        const id = symbol?.id;
        const url = new URL(location.href);
        url.search = "";
        url.hash = "";
        if (id) url.hash = id;
        const name = symbol?.dataset.name ?? (id ? section + "." + id : section);
        const signature = button.closest(".symbol-heading")?.nextElementSibling?.querySelector("pre code");
        const example = button.closest(".api-example")?.querySelector("pre code");
        const values = { signature: signature?.textContent, example: example?.textContent, name, link: url.href };
        const messages = { signature: "Signature copied", example: "Example copied", name: "Name copied", link: "Link copied" };
        try {
            await navigator.clipboard.writeText(values[button.value]);
            status.textContent = messages[button.value];
        } catch {
            status.textContent = "Could not copy to the clipboard";
        }
        clearTimeout(timer);
        timer = setTimeout(() => { status.textContent = ""; }, 2000);
    });
}
