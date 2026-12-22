/*
 * Load the model category lists when their About tab sections are opened.
 * main.js calls this setup once after loading the page.
 */

import { categoryLabel, getCategories } from "./shared.js";
import { chooseLanguage, languageLocale, localize, localizeText } from "./language.js";

/*
 * Fetch each list once and reuse it when the player opens it again.
 * A failed list can be retried by closing and reopening its section.
 */
export function setUpCategoryLists() {
    for (const section of document.querySelectorAll("[data-categories-url]")) {
        const status = section.querySelector("[role='status']");
        const list = section.querySelector(".category-items");
        let loading = false;

        section.addEventListener("toggle", async () => {
            if (!section.open || loading || !list.hidden) return;

            loading = true;
            localizeText(status, () => chooseLanguage("Ielādē kategorijas…", "Loading categories…"));
            try {
                const categories = await getCategories(section.dataset.categoriesUrl);
                // Keep the original names so a language change can sort and render the same list again.
                localize(list, () => {
                    const labels = categories.map(category => categoryLabel(category, section.dataset.model));
                    const collator = new Intl.Collator(languageLocale());
                    labels.sort(collator.compare);
                    const items = document.createDocumentFragment();
                    for (const label of labels) {
                        const item = document.createElement("li");
                        item.textContent = label;
                        items.appendChild(item);
                    }
                    list.replaceChildren(items);
                    list.scrollTop = 0;
                });
                list.hidden = false;
                localizeText(status, "");
            } catch {
                localizeText(status, () => chooseLanguage(
                    "Neizdevās ielādēt sarakstu. Aizver un atver šo sadaļu, lai mēģinātu vēlreiz.",
                    "Could not load the list. Close and reopen this section to try again."
                ));
            } finally {
                loading = false;
            }
        });
    }
}
