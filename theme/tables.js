// Repeat column labels inside cells only for the narrow layout. Keep the
// original table headers available to assistive technology and print.
for (const table of document.querySelectorAll("main .table-wrapper table")) {
    const headers = table.tHead?.rows[0]?.cells;
    if (!headers || headers.length < 3 || table.tHead.rows.length !== 1) continue;
    const rows = [...table.tBodies].flatMap(body => [...body.rows]);
    if (rows.some(row => row.cells.length !== headers.length)) continue;
    table.classList.add("stackable");
    for (const row of rows) {
        for (const cell of row.cells) {
            const label = document.createElement("span");
            label.className = "cell-label";
            label.setAttribute("aria-hidden", "true");
            label.textContent = headers[cell.cellIndex].textContent;
            cell.prepend(label);
        }
    }
}

// Prefer breaks at path and identifier boundaries. A wbr contributes no
// characters to the text, unlike a zero-width space.
for (const code of document.querySelectorAll("main table code")) {
    if (code.childElementCount) continue;
    const parts = code.textContent.split(/(?<=[_/,\\])(?=\S)/);
    if (parts.length === 1) continue;
    code.replaceChildren(parts[0]);
    for (const part of parts.slice(1)) code.append(document.createElement("wbr"), part);
}
