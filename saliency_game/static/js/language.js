/*
 * Switch the interface language and save the choice in this browser.
 * The feature modules register text renderers so a switch keeps their current state.
 */

const storageKey = "saliency-game-language";
const renderers = new WeakMap();

export function chooseLanguage(latvian, english) {
    return document.documentElement.lang === "en" ? english : latvian;
}

export function languageLocale() {
    return chooseLanguage("lv-LV", "en-GB");
}

/*
 * Render immediately and remember how to refresh this element on a language switch.
 * Removed elements, such as old round buttons, can be collected by the browser.
 */
export function localize(element, render) {
    renderers.set(element, render);
    element.dataset.localized = "";
    render();
}

export function localizeText(element, text) {
    localize(element, () => {
        element.textContent = typeof text === "function" ? text() : text;
    });
}

/*
 * Keep the message renderer with an error so a displayed failure can be translated
 * even if the request finished before the player changed languages.
 */
export function localizedError(message) {
    return Object.assign(new Error(message()), { localizedMessage: message });
}

export function setUpLanguageSwitch() {
    const buttons = document.querySelectorAll("[data-set-language]");

    function showLanguage(language) {
        document.documentElement.lang = language;
        for (const button of buttons) {
            button.setAttribute("aria-pressed", String(button.dataset.setLanguage === language));
        }
        for (const element of document.querySelectorAll("[data-localized]")) {
            renderers.get(element)();
        }
    }

    // The templates contain the default Latvian copy and its English equivalent.
    const staticCopy = document.querySelectorAll("[data-en], [data-en-aria-label], [data-en-alt]");
    for (const element of staticCopy) {
        const latvian = element.textContent;
        const ariaLabel = element.getAttribute("aria-label");
        const alt = element.getAttribute("alt");
        localize(element, () => {
            const { en, enAriaLabel, enAlt } = element.dataset;
            if (en !== undefined) element.textContent = chooseLanguage(latvian, en);
            if (enAriaLabel !== undefined) element.setAttribute("aria-label", chooseLanguage(ariaLabel, enAriaLabel));
            if (enAlt !== undefined) element.alt = chooseLanguage(alt, enAlt);
        });
    }

    let savedLanguage;
    try {
        savedLanguage = localStorage.getItem(storageKey);
    } catch {
        // The switch still works for this page when browser storage is disabled.
    }
    showLanguage(savedLanguage === "en" ? "en" : "lv");

    for (const button of buttons) {
        button.addEventListener("click", () => {
            const language = button.dataset.setLanguage;
            if (language === document.documentElement.lang) return;
            showLanguage(language);
            try {
                localStorage.setItem(storageKey, language);
            } catch {
                // The selected language is already applied to the current page.
            }
        });
    }
}
