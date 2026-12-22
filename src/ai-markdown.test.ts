import assert from "node:assert/strict";
import { test } from "node:test";
import { addTimestamp, cleanNotes, makeId, noteForAi, pictureNumbers, placePictures } from "./ai-markdown.ts";

test("blocks that other plugins would run become plain code; real code keeps its language", () => {
	assert.equal(cleanNotes("```dataviewjs\ndv.el('b', 1)\n```"), "```\ndv.el('b', 1)\n```");
	assert.equal(cleanNotes("  ~~~run-python {x}\nprint(1)\n  ~~~"), "  ~~~\nprint(1)\n  ~~~");
	assert.equal(cleanNotes("````js-engine\n```js\n1\n```\n````"), "````\n```js\n1\n```\n````");
	assert.equal(cleanNotes("```Python title=x\na = b\n```"), "```Python\na = b\n```");
	assert.equal(cleanNotes("```c++\nint x;\n```\n```mermaid\ngraph TD\n```"), "```c++\nint x;\n```\n```mermaid\ngraph TD\n```");
	assert.equal(cleanNotes("Use `$= dv.current()` here"), "Use `$ = dv.current()` here");
	assert.equal(cleanNotes("a <% tp.x() %>"), "a < % tp.x() %>");
});

test("nothing loads from the web, and no link leaves the web", () => {
	assert.equal(cleanNotes("![x](https://evil.example/p.png)"), "[x](https://evil.example/p.png)");
	assert.equal(cleanNotes("![[Private note]]"), "[[Private note]]");
	assert.equal(cleanNotes('A <iframe src="https://x"></iframe> and <IMG src=x>'), 'A &lt;iframe src="https://x">&lt;/iframe> and &lt;IMG src=x>');
	assert.equal(cleanNotes("[go](obsidian://adv-uri?x=1) [web](https://a.b) [part](#x)"), "[go] [web](https://a.b) [part](#x)");
	assert.equal(cleanNotes("<obsidian://open?x>"), "&lt;obsidian://open?x>");
	assert.equal(cleanNotes("\\<img src=x>"), "\\&lt;img src=x>");
	assert.equal(cleanNotes("``` <img src=x>` and ` <img>``"), "``` &lt;img src=x>` and ` &lt;img>``");
	assert.equal(cleanNotes("> ```\n> <img>\n<img>"), "> ```\n> <img>\n&lt;img>");
});

test("the AI's bold labels don't look like links", () => {
	assert.equal(cleanNotes("- **[Why use it?]** Because. **[[Note]]** **[a](https://b.c)**"), "- **Why use it?** Because. **[[Note]]** **[a](https://b.c)**");
});

test("formulas, tables, breaks and code are left alone", () => {
	for (const text of [
		"$a<b$ and $$\\sum_{i<n} x_i![1]$$",
		"| a | b |\n| - | - |\n| 1<br>2 | H<sub>2</sub>O |",
		"```html\n<img src=\"x\">\n#include <a>\n---\n```",
		"`<img>` and `#include`",
		"5! [see](https://a.b)",
		"C# and # not a tag",
	]) assert.equal(cleanNotes(text), text);
});

test("words with # don't become tags, and a rule at the top doesn't start properties", () => {
	assert.equal(cleanNotes("Write #include first\n#한국어"), "Write \\#include first\n\\#한국어");
	assert.equal(cleanNotes("---\ntitle: x\n---\n## Head\n"), "title: x\n---\n## Head");
});

test("pictures go where the AI put them, once, and only ones it was given", () => {
	const notes = "## Heap\n\n{{image:1|Old caption}}\n\n- one\n  {{image:0}}\n- two\n{{image:1}}\n{{image:7}}\nend";
	assert.deepEqual(pictureNumbers(notes, 2), [1, 0]);
	assert.equal(
		placePictures(notes, { 0: "![[a.jpg]]\n[00:01](u)", 1: "![[b.jpg]]\n[00:02](u)" }),
		"## Heap\n\n![[b.jpg]]\n[00:02](u)\n\n- one\n\n  ![[a.jpg]]\n  [00:01](u)\n\n- two\n\nend",
	);
	assert.equal(placePictures("a {{image:0}} b", {}), "a  b");
});

test("the timestamp goes after the first sentence, not in a heading, a table, a formula or code", () => {
	const at = "[00:10](u)";
	assert.equal(addTimestamp("### Masks\n\n- A mask splits it.\n- Two", at), `### Masks\n\n- A mask splits it. ${at}\n- Two`);
	assert.equal(addTimestamp("Plain start\nmore", at), `Plain start ${at}\nmore`);
	assert.equal(addTimestamp("```py\nx = 1\n```", at), `${at}\n\n\`\`\`py\nx = 1\n\`\`\``);
	assert.equal(addTimestamp("## T\n\n| a | b |\n| - | - |\n\n$$\nx\n$$", at), `## T\n\n${at}\n\n| a | b |\n| - | - |\n\n$$\nx\n$$`);
});

test("the AI sees the note without its properties, our timestamps or file names", () => {
	const note = '---\nsource: x\nsecret: y\n---\n# T\n\nPoint. [04:12](https://y.t/a?t=1)\n\n![[T 04-12.jpg|Heap and stack]]\n[04:12](https://y.t/a?t=1)\n\n![Old one](shots/a.png)\n![[b.jpg]]\n[docs](https://a.b) [02:15–04:30](u)\n';
	assert.equal(noteForAi(note), "# T\n\nPoint.\n\n![Heap and stack]\n\n![Old one]\n\n[docs](https://a.b)");
	assert.equal(noteForAi("no properties\n---\nmore"), "no properties\n---\nmore");
});

test("ids are the 26 letters and digits the server expects, and never the same", () => {
	const ids = Array.from({ length: 200 }, makeId);
	assert.ok(ids.every((id) => /^[0-9A-Z]{26}$/.test(id)));
	assert.equal(new Set(ids).size, 200);
});
