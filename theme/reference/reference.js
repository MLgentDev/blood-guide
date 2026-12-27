// The renderer prepends the list of [symbol, path, category] records to this file.
const root = new URL(".", document.currentScript.src);
const [toggle, search, printPage] = document.querySelectorAll(".site-tools button");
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
    if (menu.open && narrow.matches) window.scrollTo(0, 0);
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
    const found = [];
    for (const [name, path, kind] of symbols) {
        const key = name.toLowerCase();
        if (!key.includes(lower)) continue;
        // A dot starts a new name, so Vec.push matches std.Vec.push exactly.
        const rank = key === lower ? 0 : key.endsWith("." + lower) ? 1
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
    window.scrollTo(0, 0);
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

function markLocation() {
    menu.querySelector("[aria-current]")?.removeAttribute("aria-current");
    const link = [...menu.querySelectorAll("a")].find(a => a.hash && a.hash === location.hash);
    if (!link) return;
    link.setAttribute("aria-current", "location");
    if (!narrow.matches) {
        const sidebar = menu.parentElement;
        sidebar.scrollTop += link.getBoundingClientRect().top - sidebar.getBoundingClientRect().top - sidebar.clientHeight / 2;
    }
}
window.addEventListener("hashchange", markLocation);
markLocation();

// Older pages used flattened mdBook IDs or nested names such as #Builder.byte.
const section = document.body.dataset.section;
if (section && location.hash && !document.getElementById(location.hash.slice(1))) {
    const id = decodeURIComponent(location.hash.slice(1));
    const match = symbols.find(([name]) => name.startsWith(section + ".") &&
        (name === section + "." + id || name.toLowerCase().replaceAll(".", "") === id));
    if (match) location.replace(new URL(match[1], root));
}
