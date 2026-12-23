import type { App } from "obsidian";
import type { PictureFormat } from "./types";
import { toBytes } from "./watch-view";

export interface PhonePicture {
	frame: ArrayBuffer;
	format: PictureFormat;
}

// Obsidian's phone app takes pictures of the players in a note for its own tab previews. Not in the public
// typings, so it's used only when it's there.
interface PagePictures {
	capture(part: { x: number; y: number; width: number; height: number; scale: number; path: string }): Promise<{ name?: string } | null>;
}
interface PhoneFiles {
	readFile(file: { directory: string; path: string }): Promise<{ data: string }>;
	deleteFile(file: { directory: string; path: string }): Promise<void>;
}
interface PhoneApp {
	isPluginAvailable?: (name: string) => boolean;
	Plugins?: { pagePictures?: PagePictures; Filesystem?: PhoneFiles };
}

const PATIENCE_MS = 5000;
/** A picture whose lightest and darkest spots are this close is empty. */
const SAME = 6;

function phoneApp(): { pictures: PagePictures; files: PhoneFiles } | null {
	const app = (window as unknown as { Capacitor?: PhoneApp }).Capacitor;
	const { pagePictures: pictures, Filesystem: files } = app?.isPluginAvailable?.("pagePictures") ? (app.Plugins ?? {}) : {};
	return pictures && files ? { pictures, files } : null;
}

export const canPictureThePage = (): boolean => !!phoneApp();

/** What the video shows now, as it is on the screen: a site's player doesn't let us read its picture. */
export async function pictureOfThePage(app: App, el: HTMLElement): Promise<PhonePicture | null> {
	const phone = phoneApp();
	if (!phone) return null;
	const { x, y, width, height } = el.getBoundingClientRect();
	const { appId = "hovernotes" } = app as unknown as { appId?: string };
	const folder = `${appId}/page-snapshots/pictures`;
	const taken = await Promise.race([
		phone.pictures.capture({ x, y, width, height, scale: window.devicePixelRatio, path: folder }),
		sleep(PATIENCE_MS).then(() => null),
	]);
	if (!taken?.name) return null;
	const file = { directory: "CACHE", path: `${folder}/${taken.name}` };
	try {
		const frame = toBytes((await phone.files.readFile(file)).data);
		return (await isEmpty(frame)) ? null : { frame, format: "jpeg" };
	} finally {
		void phone.files.deleteFile(file).catch(() => undefined);
	}
}

/** A video in the vault gives its picture at its full size. */
export async function pictureOfVideo(video: HTMLVideoElement, format: PictureFormat): Promise<PhonePicture | null> {
	if (!video.videoWidth) return null;
	const canvas = createEl("canvas");
	canvas.width = video.videoWidth;
	canvas.height = video.videoHeight;
	canvas.getContext("2d")?.drawImage(video, 0, 0);
	const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, `image/${format}`, 0.9));
	return blob && { frame: await blob.arrayBuffer(), format };
}

async function isEmpty(frame: ArrayBuffer): Promise<boolean> {
	const picture = await createImageBitmap(new Blob([frame]));
	const canvas = createEl("canvas");
	canvas.width = 64;
	canvas.height = 36;
	const draw = canvas.getContext("2d");
	if (!draw) return false;
	draw.drawImage(picture, 0, 0, canvas.width, canvas.height);
	picture.close();
	const spots = draw.getImageData(0, 0, canvas.width, canvas.height).data.filter((_, i) => i % 4 !== 3);
	return spots.reduce((a, b) => Math.max(a, b)) - spots.reduce((a, b) => Math.min(a, b)) <= SAME;
}
