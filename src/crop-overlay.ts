import { t } from "./i18n";
import type { PictureFormat } from "./types";

/** Drag over a paused frame to keep only part of it. */
export class CropOverlay {
	private readonly el: HTMLElement;
	private readonly image: HTMLImageElement;
	private readonly boxEl: HTMLElement;
	private readonly addBtn: HTMLButtonElement;
	private start: { x: number; y: number } | null = null;
	private box: { x: number; y: number; w: number; h: number } | null = null;
	/** Its own window: a popout has a different document from the main one. */
	private readonly doc: Document;
	private closed = false;
	private readonly onKey = (evt: KeyboardEvent): void => {
		if (evt.key !== "Escape" && evt.key !== "Enter") return;
		evt.preventDefault();
		evt.stopPropagation();
		if (evt.key === "Enter" && this.box) this.add();
		else if (evt.key === "Escape") this.close(null);
	};

	/** `done` gets the selected part in the same format, or null when cancelled. */
	constructor(
		parent: HTMLElement,
		base64: string,
		private readonly format: PictureFormat,
		private readonly done: (picture: string | null) => void,
	) {
		this.el = parent.createDiv({ cls: "hn-crop" });
		this.image = this.el.createEl("img", { attr: { src: `data:image/${format};base64,${base64}`, alt: "", draggable: "false" } });
		this.boxEl = this.el.createDiv({ cls: "hn-crop-box" });
		this.boxEl.hide();
		const tools = this.el.createDiv({ cls: "hn-crop-tools" });
		tools.createSpan({ text: t("Drag over the part you want") });
		const cancel = tools.createEl("button", { text: t("Cancel"), attr: { type: "button" } });
		this.addBtn = tools.createEl("button", { cls: "mod-cta", text: t("Add to note"), attr: { type: "button" } });
		this.addBtn.hide();
		cancel.addEventListener("click", () => this.close(null));
		this.addBtn.addEventListener("click", () => this.add());
		tools.addEventListener("pointerdown", (evt) => evt.stopPropagation());

		this.el.addEventListener("pointerdown", (evt) => {
			evt.preventDefault();
			this.el.setPointerCapture(evt.pointerId);
			this.start = this.point(evt);
			this.box = null;
			this.boxEl.hide();
			this.addBtn.hide();
		});
		this.el.addEventListener("pointermove", (evt) => {
			if (this.start) this.draw(this.point(evt));
		});
		this.el.addEventListener("pointerup", () => {
			this.start = null;
			if (this.box) this.addBtn.show();
		});
		this.doc = this.el.ownerDocument;
		this.doc.addEventListener("keydown", this.onKey, true);
	}

	close(picture: string | null): void {
		// Obsidian takes a closing pane off the page first, so don't look at isConnected here.
		if (this.closed) return;
		this.closed = true;
		this.doc.removeEventListener("keydown", this.onKey, true);
		this.el.remove();
		this.done(picture);
	}

	/** Where the picture sits inside the pane (it keeps its shape, so there can be bars around it). */
	private frame(): { left: number; top: number; scale: number } {
		const { clientWidth: w, clientHeight: h } = this.el;
		const { naturalWidth: iw, naturalHeight: ih } = this.image;
		const scale = Math.min(w / iw, h / ih) || 1;
		return { left: (w - iw * scale) / 2, top: (h - ih * scale) / 2, scale };
	}

	/** The pointer, in the picture's own pixels. */
	private point(evt: PointerEvent): { x: number; y: number } {
		const pane = this.el.getBoundingClientRect();
		const { left, top, scale } = this.frame();
		const inside = (value: number, max: number): number => Math.round(Math.max(0, Math.min(value, max)));
		return {
			x: inside((evt.clientX - pane.left - left) / scale, this.image.naturalWidth),
			y: inside((evt.clientY - pane.top - top) / scale, this.image.naturalHeight),
		};
	}

	private draw(to: { x: number; y: number }): void {
		if (!this.start) return;
		const box = {
			x: Math.min(this.start.x, to.x),
			y: Math.min(this.start.y, to.y),
			w: Math.abs(this.start.x - to.x),
			h: Math.abs(this.start.y - to.y),
		};
		// A click, not a drag.
		this.box = box.w > 12 && box.h > 12 ? box : null;
		const { left, top, scale } = this.frame();
		this.boxEl.toggle(!!this.box);
		this.boxEl.setCssProps({
			"--hn-x": `${left + box.x * scale}px`,
			"--hn-y": `${top + box.y * scale}px`,
			"--hn-w": `${box.w * scale}px`,
			"--hn-h": `${box.h * scale}px`,
		});
	}

	private add(): void {
		const { box } = this;
		if (!box) return;
		const canvas = createEl("canvas");
		canvas.width = box.w;
		canvas.height = box.h;
		canvas.getContext("2d")?.drawImage(this.image, box.x, box.y, box.w, box.h, 0, 0, box.w, box.h);
		this.close(canvas.toDataURL(`image/${this.format}`, 0.92).split(",")[1]);
	}
}
