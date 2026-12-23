import { addIcon } from "obsidian";

export const LOGO_ICON = "hovernotes-logo";

/** The HoverNotes mark as an outline in one colour, so it sits with Obsidian's own icons. Obsidian draws added icons on a 100 x 100 grid. */
export function addLogoIcon(): void {
	addIcon(
		LOGO_ICON,
		'<g transform="scale(4.1667)" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 7.5h3M3 12h3M3 16.5h3"/><path d="M10.5 8.5l6 3.5-6 3.5z" fill="currentColor" stroke-width="1"/></g>',
	);
}
