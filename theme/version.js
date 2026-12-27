(() => {
    const title = document.querySelector(".menu-title");
    const match = title?.textContent.trim().match(/^(.+) · (v[0-9][\w.+-]*)$/);
    if (!match) return;

    const [, name, tag] = match;
    const label = document.createElement("span");
    label.textContent = name + " · ";

    const release = document.createElement("a");
    release.textContent = tag;
    release.href = `https://github.com/anomalyco/blood/releases/tag/${tag}`;
    release.title = `Blood ${tag} release notes`;
    // mdBook scrolls to the top when the surrounding title is clicked.
    release.addEventListener("click", event => event.stopPropagation());
    title.replaceChildren(label, release);
})();
