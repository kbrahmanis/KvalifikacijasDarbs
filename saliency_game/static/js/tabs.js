const guessTab = document.getElementById("guessTab");
const uploadTab = document.getElementById("uploadTab");
const resultsTab = document.getElementById("resultsTab");
const tabs = [guessTab, uploadTab, resultsTab];

export function showTab(id) {
    const tab = document.getElementById(id);
    for (const item of tabs) {
        const active = item === tab;
        const panel = document.getElementById(item.getAttribute("aria-controls"));
        panel.hidden = !active;
        item.setAttribute("aria-selected", String(active));
        item.tabIndex = active ? 0 : -1;
    }
    tab.focus();
}

for (const [index, tab] of tabs.entries()) {
    tab.addEventListener("click", () => showTab(tab.id));
    tab.addEventListener("keydown", (event) => {
        if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
            event.preventDefault();
            const direction = event.key === "ArrowRight" ? 1 : -1;
            showTab(tabs[(index + direction + tabs.length) % tabs.length].id);
        }
    });
}
