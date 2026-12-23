import { setIcon, type App } from "obsidian";

type GetConfig = (key: string) => unknown;
/** Older phones have a plain element here. */
type BarButton = HTMLElement | { setIcon?: (icon: string) => void };

// Not in the public typings, so each is used only when it's there.
interface Bar {
	compileToolbar?: () => void;
	requestCompileToolbar?: () => void;
	/** Newer phones: a short bar with its own list of buttons. */
	barEl?: HTMLElement | null;
	bar?: { addedCommands?: Map<string, { button?: BarButton }> } | null;
	optionCommands?: Map<BarButton, { id: string }>;
}
interface Inside {
	mobileToolbar?: Bar | null;
	vault: { getConfig?: GetConfig };
}

const PLAY = "hovernotes:play-pause";

/**
 * Obsidian's bar above the keyboard on a phone. While a video is open, its buttons come first there. They are
 * never saved in the person's own list of buttons, so closing the video puts the bar back as it was.
 */
export class KeyboardBar {
	private ids: string[] = [];
	private restore: (() => void) | null = null;

	constructor(private readonly app: App) {}

	/** False when this Obsidian has no bar we can add to. */
	show(commands: string[]): boolean {
		const { mobileToolbar: bar, vault } = this.app as unknown as Inside;
		if (!bar?.compileToolbar || !vault.getConfig) return false;
		this.ids = commands.map((id) => `hovernotes:${id}`);
		if (!this.restore) {
			const { compileToolbar, requestCompileToolbar } = bar;
			// Only while the bar is being made: Obsidian's settings must keep seeing the person's own list.
			const compile = (): void => {
				const { getConfig } = vault;
				if (!getConfig) return;
				const list = bar.barEl ? "mobileToolbarButtons" : "mobileToolbarCommands";
				vault.getConfig = (key) => {
					const value: unknown = getConfig.call(vault, key);
					return key === list && Array.isArray(value) ? [...new Set([...this.ids, ...(value as string[])])] : value;
				};
				try {
					compileToolbar.call(bar);
				} finally {
					vault.getConfig = getConfig;
				}
			};
			bar.compileToolbar = compile;
			if (requestCompileToolbar) bar.requestCompileToolbar = compile;
			this.restore = () => {
				bar.compileToolbar = compileToolbar;
				if (requestCompileToolbar) bar.requestCompileToolbar = requestCompileToolbar;
				compileToolbar.call(bar);
			};
		}
		bar.compileToolbar();
		return !!this.button(this.ids[0]);
	}

	hide(): void {
		this.restore?.();
		this.restore = null;
	}

	setPlaying(playing: boolean): void {
		const button = this.restore && this.button(PLAY);
		if (!button) return;
		const icon = playing ? "pause" : "play";
		if ("setIcon" in button) button.setIcon?.(icon);
		else setIcon(button as HTMLElement, icon);
	}

	private button(id: string): BarButton | undefined {
		const bar = (this.app as unknown as Inside).mobileToolbar;
		return bar?.bar?.addedCommands?.get(id)?.button ?? [...(bar?.optionCommands ?? [])].find(([, command]) => command.id === id)?.[0];
	}
}
