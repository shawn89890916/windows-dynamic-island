/** A full-height panel must fill the shell's remaining space, not shrink-wrap itself. */
export function fillsIslandPanel(element: Element | null) {
	return element?.hasAttribute("data-panel-fill") === true || element?.classList.contains("h-full") === true;
}
