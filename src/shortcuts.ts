import type { App } from "obsidian";

// Not in the public typings, so each is used only when it's there.
interface Shortcuts {
	hotkeyManager?: { printHotkeyForCommand?: (command: string) => string };
	setting?: { open: () => void; openTabById: (id: string) => { setQuery?: (query: string) => void } | null };
}

const parts = (app: App): Shortcuts => app as unknown as Shortcuts;

/** The keys the person chose for one of our commands, such as "⌘ ⇧ S": "" when they chose none, null when Obsidian doesn't say. */
export function shortcutFor(app: App, command: string): string | null {
	return parts(app).hotkeyManager?.printHotkeyForCommand?.(`hovernotes:${command}`) ?? null;
}

/** Obsidian's Hotkeys settings, showing just this command. */
export function chooseShortcut(app: App, command: string): void {
	const { setting } = parts(app);
	setting?.open();
	setting?.openTabById("hotkeys")?.setQuery?.(`hovernotes:${command}`);
}
