// The renderer prepends the list of [symbol, path] pairs to this file.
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
search.onclick = () => {
    if (narrow.matches) setMenu(false);
    window.scrollTo(0, 0);
    input.focus();
    input.select();
    results.hidden = !input.value.trim();
};
input.addEventListener("input", () => {
    const query = input.value.trim().toLowerCase();
    results.hidden = !query;
    results.replaceChildren();
    if (!query) return;
    const matches = symbols.filter(([name]) => name.toLowerCase().includes(query));
    matches.sort(([a], [b]) => a.length - b.length);
    for (const [name, path] of matches.slice(0, 30)) {
        const link = document.createElement("a");
        link.href = new URL(path, root);
        link.textContent = name;
        results.append(link);
    }
    if (!matches.length) results.textContent = "No matching symbols";
});
input.addEventListener("keydown", event => {
    if (event.key === "Enter") results.querySelector("a")?.click();
    if (event.key === "Escape") results.hidden = true;
});
input.addEventListener("focus", () => { results.hidden = !input.value.trim(); });
document.addEventListener("click", event => {
    if (event.target !== input && !search.contains(event.target)) results.hidden = true;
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
