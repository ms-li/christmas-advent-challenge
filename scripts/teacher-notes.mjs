import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const approvedRevision = "7b2aac95e2e5a3ba61ccebd7953011056aba4130";
const root = new URL("../", import.meta.url);
const secretKey = "ADVENT_TEACHER_NOTES";

export async function readApprovedCards() {
  let html;
  try {
    html = execFileSync("git", ["show", approvedRevision + ":index.html"], {
      cwd: fileURLToPath(root), encoding: "utf8", stdio: ["ignore", "pipe", "ignore"]
    });
  } catch {
    throw new Error(`The approved card revision ${approvedRevision} is missing. Fetch the repository history first.`);
  }
  const embedded = html.split("const BANK=")[1].split(";\nconst PICTURE_ILLUSTRATIONS=")[0];
  return JSON.parse(embedded);
}

async function packNotes() {
  const approved = await readApprovedCards();
  const learner = JSON.parse(await readFile(new URL("functions/cards.json", root), "utf8"));
  const expected = approved.map(([level, category, title, prompt, , ...special]) =>
    [level, category, title, prompt, null, ...special]);
  if (JSON.stringify(learner) !== JSON.stringify(expected)) {
    throw new Error("The learner cards differ from the approved cards. Check the note mapping before continuing.");
  }
  return Buffer.from(JSON.stringify(approved.map(card => card[4]))).toString("base64");
}

export async function prepareEmulatorNotes() {
  const file = new URL("functions/.secret.local", root);
  let current = "";
  try {
    current = await readFile(file, "utf8");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const otherValues = current.split("\n").filter(line => !line.startsWith(secretKey + "="));
  const values = [...otherValues, secretKey + "=" + await packNotes()].filter(Boolean);
  await writeFile(file, values.join("\n") + "\n", { mode: 0o600 });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const output = process.argv[2];
  if (!output?.endsWith(".teacher-notes")) {
    throw new Error("Pass an output path ending in .teacher-notes.");
  }
  await writeFile(output, await packNotes(), { flag: "wx", mode: 0o600 });
}
