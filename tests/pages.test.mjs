import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile, readdir } from "node:fs/promises";
import { test } from "node:test";
import { readApprovedCards } from "../scripts/teacher-notes.mjs";

const approvedRevision = "7b2aac95e2e5a3ba61ccebd7953011056aba4130";
const read = path => readFile(path, "utf8");

test("branch-root Classroom is standalone with the exact approved cards and assets", async () => {
  const root = await read("index.html");
  const original = execFileSync("git", ["show", approvedRevision + ":index.html"], { encoding: "utf8" });
  const script = html => html.slice(html.indexOf("<script>"), html.indexOf("</script>"));
  assert.equal(script(root), script(original).replace(
    " This Christmas prototype does not yet include remote synchronized rooms.",
    " Use Online Multiplayer to play on separate devices."));
  assert.match(root, /href="\.\/online\/"/);
  assert.doesNotMatch(root, /<script[^>]+src=/i);
  assert.match(await read("online/index.html"), /href="\.\.\/">(?:Play )?Classroom/);
  const scenes = ["mountain-village", "santas-workshop", "festive-food-table", "winter-town-square"];
  const illustrations = (await readdir("images/challenges")).filter(file => file.endsWith(".webp"));
  assert.equal(illustrations.length, 6);
  for (const asset of [...scenes.map(scene => scene + "-clean.png"),
    ...illustrations.map(file => "images/challenges/" + file)]) {
    const approved = execFileSync("git", ["show", approvedRevision + ":" + asset],
      { maxBuffer: 8 * 1024 * 1024 });
    assert.deepEqual(await readFile(asset), approved);
    assert.deepEqual(await readFile("dist/" + asset), approved);
  }
  assert.equal(await read("dist/index.html"), root);
});

test("the release directory uses relative assets and contains no teacher notes", async () => {
  const bank = await readApprovedCards();
  assert.deepEqual((await readdir("dist/online")).sort(), ["cards.js", "game-rules.js", "index.html", "online.js"]);
  const html = await read("dist/online/index.html");
  assert.match(html, /href="\.\.\/">Classroom/);
  assert.match(html, /\.\.\/mountain-village-clean\.png/);
  assert.match(html, /\.\.\/images\/challenges\//);
  const cards = await read("dist/online/cards.js");
  assert.deepEqual(JSON.parse(cards.slice("const BANK = ".length, -2)),
    bank.map(([level, category, title, prompt, , ...mechanic]) =>
      [level, category, title, prompt, null, ...mechanic]));
  const assets = [html, cards, await read("dist/online/game-rules.js"), await read("dist/online/online.js")];
  for (const [, , title, , note] of bank) {
    for (const content of assets) assert.ok(!content.includes(note), title);
  }
});

if (process.env.FIREBASE_WEB_CONFIG) {
  test("the configured online build uses the Firebase web app and Frankfurt", async () => {
    const config = JSON.parse(process.env.FIREBASE_WEB_CONFIG);
    const online = await read("dist/online/online.js");
    const classroom = await read("dist/index.html");
    for (const field of ["apiKey", "appId", "authDomain", "projectId"]) {
      // Use a generic message so a build failure does not print config values.
      assert.ok(config[field] && online.includes(JSON.stringify(config[field])), `Online config is missing ${field}`);
      assert.ok(!classroom.includes(JSON.stringify(config[field])), `Unexpected Classroom config field ${field}`);
    }
    assert.ok(online.includes('"europe-west3"'), "Missing Frankfurt callable region");
    assert.ok(!online.includes("demo-advent.firebaseapp.com"), "Unexpected emulator configuration");
  });
}
