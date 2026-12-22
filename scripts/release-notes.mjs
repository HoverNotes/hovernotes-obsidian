/** Prints a version's part of CHANGELOG.md, which becomes its release notes: `node scripts/release-notes.mjs 2.1.0` */
import fs from "node:fs";

const version = process.argv[2];
const parts = fs.readFileSync(new URL("../CHANGELOG.md", import.meta.url), "utf8").split(/^## /m).slice(1);
const at = parts.findIndex((part) => part.startsWith(`${version} - `));
const notes = parts[at]?.split("\n").slice(1).join("\n").trim();
if (!notes) {
	console.error(`CHANGELOG.md has nothing about ${version}`);
	process.exit(1);
}
const before = parts[at + 1]?.split(" ")[0];
const compare = "https://github.com/HoverNotes/hovernotes-obsidian/compare";
console.log(before ? `${notes}\n\n**Full Changelog**: ${compare}/${before}...${version}` : notes);
