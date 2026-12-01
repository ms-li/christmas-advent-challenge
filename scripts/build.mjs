import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { build } from "esbuild";
import { prepareEmulatorNotes } from "./teacher-notes.mjs";

const emulator = process.argv.includes("--emulator");
const supplied = process.env.FIREBASE_WEB_CONFIG ? JSON.parse(process.env.FIREBASE_WEB_CONFIG) : null;
const webFields = ["apiKey", "appId", "authDomain", "projectId"];
const config = emulator ? { apiKey: "demo-key", projectId: "demo-advent", authDomain: "demo-advent.firebaseapp.com" } :
  supplied && Object.fromEntries(webFields.map(field => [field, supplied[field]]));

if (config && (!config.projectId || !config.apiKey || (!emulator && !config.authDomain))) {
  throw new Error("Provide the Firebase web app's public apiKey, projectId and authDomain.");
}

if (emulator) await prepareEmulatorNotes();

const cards = JSON.parse(await readFile("functions/cards.json", "utf8"));
if (cards.length !== 72 || cards.some(card => card[4] !== null)) {
  throw new Error("The learner card bank must contain 72 cards with empty teacher-note slots.");
}
await rm("dist", { recursive: true, force: true });
await mkdir("dist/online", { recursive: true });
await writeFile("dist/online/cards.js", "const BANK = " + JSON.stringify(cards) + ";\n");
await cp("functions/game-rules.js", "dist/online/game-rules.js");
const publicFiles = [
  "index.html", "images", "festive-food-table-clean.png", "mountain-village-clean.png",
  "santas-workshop-clean.png", "winter-town-square-clean.png"
];
await Promise.all(publicFiles.map(file => cp(file, "dist/" + file, { recursive: true })));
await cp("src/online.html", "dist/online/index.html");
await build({
  entryPoints: ["online.js"],
  bundle: true,
  minify: true,
  outfile: "dist/online/online.js",
  define: { ADVENT_FIREBASE_CONFIG: JSON.stringify(config) }
});
