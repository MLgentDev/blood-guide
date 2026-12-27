(() => {
    const api = document.querySelector("header[data-version]");
    const tag = api?.dataset.version ?? document.querySelector(".menu-title")
        ?.textContent.trim().match(/ · (v[0-9][\w.+-]*)$/)?.[1];
    if (!tag) return;

    const root = api?.dataset.root ?? "";
    const header = api ?? document.createElement("header");
    const field = api ? api.querySelector(".search") : document.getElementById("mdbook-search-wrapper");
    header.className = "site-header";
    header.innerHTML = `
        <a class="brand">Blood</a>
        <nav aria-label="Documentation">
            <a class="guide-link">Guide</a>
            <a class="library-link" aria-label="Standard Library"><span>Standard </span>Library</a>
        </nav>
        <div class="site-tools"></div>
        <a class="version" title="Blood release notes"></a>
        <div class="theme-picker" role="group" aria-label="Color theme">
            <button value="light" title="Light" aria-label="Light">
                <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/>
                    <path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/></svg>
            </button>
            <button value="" title="Auto (system theme)" aria-label="Auto">
                <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="4" width="20" height="14" rx="2"/>
                    <path d="M12 18v3m-4 0h8"/></svg>
            </button>
            <button value="coal" title="Dark" aria-label="Dark">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 13A9 9 0 0 1 11 3a9 9 0 1 0 10 10Z"/></svg>
            </button>
        </div>
        <a class="repository" href="https://github.com/MLgentDev/blood-guide">GitHub</a>`;
    header.querySelector(".brand").href = root + "index.html";
    header.querySelector(".guide-link").href = root + "index.html";
    header.querySelector(".library-link").href = root + "api/index.html";
    header.querySelector(api ? ".library-link" : ".guide-link").setAttribute("aria-current", "page");
    const release = header.querySelector(".version");
    release.textContent = tag;
    release.href = "https://github.com/anomalyco/blood/releases/tag/" + tag;

    const tools = header.querySelector(".site-tools");
    const icons = [
        ["#mdbook-sidebar-toggle", "Toggle navigation", "M4 5h16M4 12h16M4 19h16"],
        ["#mdbook-search-toggle", "Search", "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6"],
        ['.right-buttons a[href="print.html"]', "Print this page", "M6 9V3h12v6M6 17H3V9h18v8h-3M6 14h12v7H6z"],
    ];
    for (const [selector, label, path] of icons) {
        const control = api ? document.createElement("button") : document.querySelector(selector);
        if (!control) continue;
        if (api) {
            control.title = label;
            control.setAttribute("aria-label", label);
        }
        control.innerHTML = `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>`;
        if (selector === "#mdbook-search-toggle" && field) {
            control.classList.add("search-button");
            field.prepend(control);
        } else tools.append(control);
    }
    if (field) {
        field.classList.add("header-search");
        tools.before(field);
    }
    if (!api) {
        document.body.prepend(header);
        const input = document.getElementById("mdbook-searchbar");
        const search = document.getElementById("mdbook-search-toggle");
        if (input && search) {
            input.placeholder = "Search the guide";
            input.setAttribute("aria-keyshortcuts", "/");
            input.setAttribute("aria-label", input.placeholder);
            // mdBook lazily loads the index on open and scrolls the page to the top.
            input.addEventListener("focus", () => {
                if (field.classList.contains("hidden")) search.click();
            });
            let position;
            search.addEventListener("click", event => {
                if (field.classList.contains("hidden")) {
                    position = window.scrollY;
                    return;
                }
                event.stopImmediatePropagation();
                input.focus();
                input.select();
            }, true);
            search.addEventListener("click", () => window.scrollTo(0, position));
            document.addEventListener("keydown", event => {
                if (!["/", "s"].includes(event.key) || event.ctrlKey || event.metaKey || event.altKey ||
                    event.isComposing || event.target.matches("input, textarea, select, [contenteditable]")) return;
                event.preventDefault();
                event.stopPropagation();
                search.click();
            }, true);
            document.addEventListener("click", event => {
                if (!field.contains(event.target) && !field.classList.contains("hidden")) {
                    field.classList.add("hidden");
                    search.setAttribute("aria-expanded", "false");
                }
            });
            document.addEventListener("keydown", event => {
                if (event.key.startsWith("Arrow")) {
                    field.querySelector("li.focus")?.scrollIntoView({ block: "nearest" });
                }
            });
        }
    }
    document.documentElement.classList.add("has-site-header", "js");

    const options = header.querySelectorAll(".theme-picker button");
    const system = matchMedia("(prefers-color-scheme: dark)");
    let saved = "";
    try { saved = localStorage.getItem("mdbook-theme") || ""; } catch {}
    // Map preferences from the previous six-option picker to the closest mode.
    let mode = ["light", "rust"].includes(saved) ? "light"
        : ["navy", "coal", "ayu"].includes(saved) ? "coal" : "";

    function applyTheme() {
        for (const button of options) {
            button.setAttribute("aria-pressed", String(button.value === mode));
        }
        if (!api) {
            if (mode === saved) return;
            saved = mode;
            // Let mdBook update its code highlighting and saved preference.
            document.getElementById("mdbook-theme-" + (mode || "default_theme")).click();
            return;
        }
        const html = document.documentElement;
        html.classList.remove("light", "coal");
        html.classList.add(mode || (system.matches ? "coal" : "light"));
        if (mode === saved) return;
        try {
            if (mode) localStorage.setItem("mdbook-theme", mode);
            else localStorage.removeItem("mdbook-theme");
            saved = mode;
        } catch {}
    }
    for (const button of options) {
        button.onclick = () => {
            mode = button.value;
            applyTheme();
        };
    }
    if (api) system.addEventListener("change", applyTheme);
    applyTheme();
})();
