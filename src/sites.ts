/**
 * Sites that play in the plugin. New video note shows the first ones, and the rest after a click.
 * A site goes on this list once it is tested.
 */
export const SITES: readonly { name: string; hosts: readonly string[]; /** In front of "video notes". */ label?: string }[] = [
	{ name: "YouTube", hosts: ["youtube.com", "youtu.be"] },
	{ name: "Bilibili", hosts: ["bilibili.com", "b23.tv"] },
	{ name: "Google Drive", hosts: ["drive.google.com"] },
	{ name: "Vimeo", hosts: ["vimeo.com"] },
	{ name: "Zoom recordings", hosts: ["zoom.us"], label: "Zoom" },
	{ name: "TED", hosts: ["ted.com"] },
	{ name: "Khan Academy", hosts: ["khanacademy.org"] },
	{ name: "MIT OpenCourseWare", hosts: ["ocw.mit.edu"] },
	{ name: "LinkedIn", hosts: ["linkedin.com"] },
	{ name: "Loom", hosts: ["loom.com"] },
	{ name: "Panopto", hosts: ["panopto.com", "panopto.eu"] },
	{ name: "TikTok", hosts: ["tiktok.com"] },
	{ name: "Facebook", hosts: ["facebook.com"] },
	{ name: "Reddit", hosts: ["reddit.com"] },
	{ name: "PBS", hosts: ["pbs.org"] },
	{ name: "CS50", hosts: ["cs50.io"] },
	{ name: "GeeksforGeeks", hosts: ["geeksforgeeks.org"] },
	{ name: "egghead", hosts: ["egghead.io"] },
	{ name: "Pluralsight", hosts: ["pluralsight.com"] },
	{ name: "Apple Developer", hosts: ["developer.apple.com"] },
	{ name: "Dropbox", hosts: ["dropbox.com"] },
	{ name: "Naver TV", hosts: ["tv.naver.com"] },
	{ name: "Niconico", hosts: ["nicovideo.jp"] },
	{ name: "Weibo", hosts: ["weibo.com"] },
	{ name: "Odysee", hosts: ["odysee.com"] },
	{ name: "Rumble", hosts: ["rumble.com"] },
	{ name: "PeerTube", hosts: ["framatube.org"] },
	{ name: "Streamable", hosts: ["streamable.com"] },
];

/** What people call the site at this address. */
export function siteAt(host: string): string | undefined {
	const site = SITES.find(({ hosts }) => hosts.some((name) => host === name || host.endsWith(`.${name}`)));
	return site?.label ?? site?.name;
}
