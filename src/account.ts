/** The learner's HoverNotes account, used only for AI Notes. Nothing here runs until they press "Sign in". */
import { type App, requestUrl, type RequestUrlResponse } from "obsidian";

const SITE = "https://hovernotes.io";
const API = `${SITE}/api/obsidian`;
/** Kept on this computer, not in the vault, where it would sync. */
const ACCOUNT_KEY = "hovernotes-account";
export const PLANS_URL = `${SITE}/pricing?utm_source=obsidian-plugin&utm_medium=ai-notes`;

export interface Allowance {
	unlimited: boolean;
	secondsLeft: number;
}

/** How AI Notes listens. hovernotes.io decides, each time it's turned on. */
export interface ListenSettings {
	pieceMs: number;
	/** The first piece can be shorter, so the first notes don't take as long. */
	firstPieceMs?: number;
	/** Less than this isn't worth a page of notes. */
	minPieceMs: number;
	/** Pausing this long means they want to read: write up what they heard. */
	pauseMs: number;
	firstPictureMs: number;
	pictureEveryMs: number;
	maxPictures: number;
	/** Two pictures closer than this are the same one. */
	samePicture: number;
	pictureWidth: number;
	pictureHeight: number;
}

interface SavedAccount {
	token: string;
	email: string;
}

export type ProblemCode = "signed_out" | "no_minutes" | "busy" | "unavailable" | "offline" | "not_found" | "rejected" | "invalid_code";

export class HoverNotesProblem extends Error {
	constructor(
		readonly code: ProblemCode,
		/** Seconds to wait before asking again. */
		readonly retryAfter = 5,
	) {
		super(code);
	}

	/** Asking again later can work. */
	get passes(): boolean {
		return this.code === "busy" || this.code === "unavailable" || this.code === "offline";
	}
}

const randomText = (bytes: number): string => base64Url(crypto.getRandomValues(new Uint8Array(bytes)));

function base64Url(bytes: Uint8Array): string {
	return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export class HoverNotesAccount {
	allowance: Allowance | null = null;
	/** The sign-in we started. A link that doesn't match it came from somewhere else. */
	private started: { verifier: string; state: string } | null = null;

	constructor(
		private readonly app: App,
		private readonly onChange: () => void,
	) {}

	private get saved(): SavedAccount | null {
		return this.app.loadLocalStorage(ACCOUNT_KEY) as SavedAccount | null;
	}

	get email(): string | null {
		return this.saved?.email ?? null;
	}

	get outOfMinutes(): boolean {
		return !!this.allowance && !this.allowance.unlimited && this.allowance.secondsLeft <= 0;
	}

	/** Opens hovernotes.io, which sends them back with a link Obsidian gives to `finishSignIn`. */
	async startSignIn(): Promise<void> {
		const verifier = randomText(32);
		const state = randomText(18);
		this.started = { verifier, state };
		const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
		const query = new URLSearchParams({ challenge: base64Url(new Uint8Array(hash)), state });
		window.open(`${SITE}/obsidian/connect?${query.toString()}`, "_external");
	}

	/** False when this link isn't the answer to the sign-in we started. */
	async finishSignIn(params: Record<string, string>): Promise<boolean> {
		if (!this.started || !params.code || params.state !== this.started.state) return false;
		const { verifier } = this.started;
		const { token } = await this.send<{ token: string }>("POST", "/connection", { code: params.code, verifier });
		this.started = null;
		this.app.saveLocalStorage(ACCOUNT_KEY, { token, email: "" });
		await this.refresh();
		return true;
	}

	/** Null when hovernotes.io didn't say how to listen. */
	async refresh(): Promise<ListenSettings | null> {
		const { email, allowance, listen } = await this.send<{ email: string; allowance: Allowance; listen?: ListenSettings }>("GET", "/connection");
		const { saved } = this;
		if (saved) this.app.saveLocalStorage(ACCOUNT_KEY, { ...saved, email });
		this.setAllowance(allowance);
		return listen ?? null;
	}

	setAllowance(allowance: Allowance): void {
		this.allowance = allowance;
		this.onChange();
	}

	async signOut(): Promise<void> {
		// Signed out here even when the server can't be told.
		const told = this.send("DELETE", "/connection").catch(() => undefined);
		this.forget();
		await told;
	}

	private forget(): void {
		this.app.saveLocalStorage(ACCOUNT_KEY, null);
		this.allowance = null;
		this.onChange();
	}

	async send<T>(method: string, path: string, body?: unknown): Promise<T> {
		const token = this.saved?.token;
		const response = await requestUrl({
			url: API + path,
			method,
			headers: token ? { Authorization: `Bearer ${token}` } : {},
			...(body === undefined ? {} : { contentType: "application/json", body: JSON.stringify(body) }),
			throw: false,
		}).catch(() => {
			throw new HoverNotesProblem("offline");
		});
		const answer = readAnswer(response);
		if (response.status < 300 && answer) return answer as T;
		if (response.status === 401) {
			// Only if it's still the sign-in we asked with.
			if (token && token === this.saved?.token) this.forget();
			throw new HoverNotesProblem("signed_out");
		}
		const known: ProblemCode[] = ["no_minutes", "busy", "not_found", "rejected", "invalid_code"];
		throw new HoverNotesProblem(known.find((code) => code === answer?.error) ?? "unavailable", answer?.retryAfter);
	}
}

/** Null for a web page instead of an answer, which can even come with status 200. */
function readAnswer(response: RequestUrlResponse): { error?: string; retryAfter?: number } | null {
	try {
		return response.json as { error?: string };
	} catch {
		return null;
	}
}
