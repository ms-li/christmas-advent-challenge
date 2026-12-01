import assert from "node:assert/strict";
import { readApprovedCards } from "../scripts/teacher-notes.mjs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { chromium } from "playwright";
import { deleteApp, initializeApp } from "firebase/app";
import {
  connectAuthEmulator, getAuth, GoogleAuthProvider, signInAnonymously, signInWithCredential
} from "firebase/auth";
import {
  collection, connectFirestoreEmulator, doc, getDocFromServer, getDocsFromServer, getFirestore, updateDoc
} from "firebase/firestore";
import { connectFunctionsEmulator, getFunctions, httpsCallable } from "firebase/functions";

const projectId = "demo-advent";
const origin = "http://127.0.0.1:5173";
const bank = await readApprovedCards();
const require = createRequire(new URL("../functions/package.json", import.meta.url));
const { initialGame, resolveReward } = require("./game-rules.js");
const { region } = require("./region.json");
const { initializeApp: adminApp, deleteApp: deleteAdminApp } = require("firebase-admin/app");
const { getFirestore: adminFirestore } = require("firebase-admin/firestore");
process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080";
const admin = adminApp({ projectId });
const db = adminFirestore(admin);
let clientNumber = 0;

async function client(t, google) {
  const app = initializeApp({ apiKey: "demo-key", projectId }, `test-${++clientNumber}`);
  t.after(() => deleteApp(app));
  const auth = getAuth(app);
  connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
  const result = google ? await signInWithCredential(auth, GoogleAuthProvider.credential(JSON.stringify({
    sub: google, email: google, email_verified: true
  }))) : await signInAnonymously(auth);
  const functions = getFunctions(app, region);
  connectFunctionsEmulator(functions, "127.0.0.1", 5001);
  const firestore = getFirestore(app);
  connectFirestoreEmulator(firestore, "127.0.0.1", 8080);
  return {
    uid: result.user.uid, firestore,
    async call(name, data) {
      return (await httpsCallable(functions, name, { timeout: 15000 })(data)).data;
    }
  };
}

async function newRoom(t, level = "B2") {
  const teacher = await client(t, "teacher@example.com");
  const student = await client(t);
  const { roomId, token } = await teacher.call("createRoom", { level, theme: "food" });
  await student.call("joinRoom", { roomId, token });
  return { teacher, student, roomId, token };
}

async function gameState(actor, roomId) {
  return (await getDocFromServer(doc(actor.firestore, "rooms", roomId))).data();
}

function play(actor, roomId, revision, action, number) {
  return actor.call("play", { roomId, revision, action, ...(number === undefined ? {} : { number }) });
}

const denied = { code: "functions/permission-denied" };
const illegal = { code: "functions/failed-precondition" };

test("the Classroom entry still plays locally with the network disconnected", { timeout: 30000 }, async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(origin);
  await page.context().setOffline(true);
  await page.getByRole("button", { name: "Door 1", exact: true }).click();
  const title = await page.locator("#dialog h2").textContent();
  assert.equal(await page.locator(".teacherNotes > div").textContent(),
    bank.find(card => card[2] === title)[4]);
  await page.locator("#dialog button.award:enabled").click();
  assert.equal(await page.locator("#doors").textContent(), "1");
});

test("two browsers share cards, decorations, reloads, reconnects and the Finale", { timeout: 90000 }, async t => {
  const [teacherBrowser, studentBrowser] = await Promise.all([chromium.launch(), chromium.launch()]);
  t.after(() => Promise.all([teacherBrowser.close(), studentBrowser.close()]));
  const teacher = await teacherBrowser.newPage({ viewport: { width: 1440, height: 900 } });
  const student = await studentBrowser.newPage({ viewport: { width: 1440, height: 900 } });
  // The Auth emulator's mock account picker includes optional CDN styling.
  await teacher.context().route(url => ["unpkg.com", "fonts.googleapis.com", "fonts.gstatic.com"].includes(url.hostname),
    route => route.abort());
  const studentResponses = [];
  const studentRequests = [];
  student.on("request", request => studentRequests.push(request.url()));
  student.on("response", response => {
    if (response.url().includes("127.0.0.1") && !response.url().includes(".png")) {
      studentResponses.push(response.text().catch(() => ""));
    }
  });
  const closePanel = page => page.locator("#onlinePanel").getByRole("button", { name: "Close", exact: true }).click();
  const door = (page, number) => page.getByRole("button", { name: `Door ${number}`, exact: true });
  const card = page => page.locator("#dialog .question");
  const score = async page => [Number(await page.locator("#ts").textContent()), Number(await page.locator("#ss").textContent())];

  await teacher.goto(origin);
  await teacher.getByRole("link", { name: "Online Multiplayer" }).click();
  await teacher.waitForURL(origin + "/online/");
  await teacher.selectOption("#level", "B1");
  await teacher.selectOption("#theme", "food");
  await teacher.click("#online");
  const createRequest = teacher.waitForRequest(request => request.method() === "POST" &&
    new URL(request.url()).pathname === "/demo-advent/europe-west3/createRoom");
  const popupPromise = teacher.waitForEvent("popup");
  await teacher.click("#createRoom");
  const popup = await popupPromise;
  await popup.waitForFunction(() => document.querySelector("#title .js-provider-id")?.textContent === "Google.com");
  await popup.getByText("Add new account", { exact: false }).click();
  await popup.locator("#email-input").fill("teacher@example.com");
  await popup.locator("#sign-in").click();
  try {
    await teacher.waitForURL(/\?room=/, { timeout: 15000 });
  } catch (error) {
    throw new Error("Teacher sign-in did not open a room. " + await teacher.locator("#onlineMessage").textContent(),
      { cause: error });
  }
  await createRequest;
  await teacher.locator("#invitation").waitFor();
  const link = await teacher.inputValue("#invitation");
  await closePanel(teacher);
  await student.goto(link);
  await student.waitForURL(url => !url.hash && url.searchParams.has("room"));
  await student.getByText("Online · student", { exact: true }).waitFor();
  await teacher.getByText("Online · teacher", { exact: true }).waitFor();
  assert.equal(await student.inputValue("#level"), "B1");
  assert.equal(await student.locator("#scene").getAttribute("data-theme"), "food");
  assert.deepEqual(await student.locator(".hotspot").allTextContents(), await teacher.locator(".hotspot").allTextContents());
  assert.equal(await student.locator("#end").isVisible(), false);

  // The student opens the teacher's turn. The teacher resolves it.
  await door(student, 1).click();
  await card(teacher).waitFor();
  await card(student).waitFor();
  assert.equal(await card(teacher).textContent(), await card(student).textContent());
  await teacher.waitForFunction(() => {
    const notes = document.querySelector(".teacherNotes > div");
    return notes && !notes.textContent.includes("Loading");
  });
  let title = await teacher.locator("#dialog h2").textContent();
  assert.equal(await teacher.locator(".teacherNotes > div").textContent(), bank.find(card => card[2] === title)[4]);
  assert.equal(await student.locator(".teacherNotes").count(), 0);
  const teacherReward = teacher.locator("#dialog button.award:enabled");
  await teacherReward.click();
  await student.waitForFunction(() => document.getElementById("doors").textContent === "1");
  const firstScore = await score(student);
  assert.ok(firstScore[0] + firstScore[1] > 0);
  assert.deepEqual(await score(teacher), firstScore);

  // The teacher opens the student's turn. Both browsers reload mid-card.
  await door(teacher, 2).click();
  await card(student).waitFor();
  const prompt = await card(student).textContent();
  // Simulate the first membership request failing during a refresh.
  await student.route("**/roomRole", route => route.abort(), { times: 1 });
  await Promise.all([student.reload(), teacher.reload()]);
  await Promise.all([card(student).waitFor(), card(teacher).waitFor()]);
  assert.equal(await card(student).textContent(), prompt);
  assert.equal(await card(teacher).textContent(), prompt);
  title = await teacher.locator("#dialog h2").textContent();
  await teacher.waitForFunction(note =>
    document.querySelector(".teacherNotes > div")?.textContent === note, bank.find(card => card[2] === title)[4]);
  assert.equal(await student.locator(".teacherNotes").count(), 0);

  await student.locator("#dialog button.award:enabled").click();
  await teacher.waitForFunction(() => document.getElementById("doors").textContent === "2");
  const secondScore = await score(teacher);
  assert.notDeepEqual(secondScore, firstScore);

  await student.context().setOffline(true);
  await student.getByText("Reconnecting…", { exact: true }).waitFor();
  await door(teacher, 3).click();
  await card(teacher).waitFor();
  await teacher.locator("#dialog button.award:enabled").click();
  await teacher.waitForFunction(() => document.getElementById("doors").textContent === "3");
  assert.equal(await student.locator("#doors").textContent(), "2");
  await student.context().setOffline(false);
  await student.waitForFunction(() => document.getElementById("doors").textContent === "3");
  assert.deepEqual(await score(student), await score(teacher));

  const thirdScore = await score(student);
  await door(student, 4).click();
  await teacher.locator("#dialog button.noaward:enabled").click();
  await student.waitForFunction(() => document.getElementById("doors").textContent === "4");
  assert.deepEqual(await score(student), thirdScore);

  teacher.once("dialog", dialog => dialog.accept());
  await teacher.click("#end");
  await Promise.all([teacher.locator(".finalTitle").waitFor(), student.locator(".finalTitle").waitFor()]);
  assert.equal(await teacher.locator("#treeReveal").isVisible(), false);
  assert.equal(await student.locator("#treeReveal").isVisible(), false);
  // One student click opens the reveal on both devices.
  await student.click("#seeTree");
  await Promise.all([teacher.locator("#treeReveal").waitFor(), student.locator("#treeReveal").waitFor()]);
  const pieces = page => page.locator("#ornaments .ornament").evaluateAll(nodes => nodes.map(node =>
    [node.dataset.ornamentId, node.className, node.firstElementChild.outerHTML]));
  const teacherPieces = await pieces(teacher);
  assert.ok(teacherPieces.length > 0);
  assert.deepEqual(await pieces(student), teacherPieces);
  assert.equal(await student.locator("#revealScore").textContent(), await teacher.locator("#revealScore").textContent());
  await teacher.locator("#ornaments .ornament").first().evaluate(node => { node.dataset.replayMarker = "teacher"; });
  await student.click("#replayReveal");
  assert.equal(await teacher.locator("#ornaments .ornament").first().getAttribute("data-replay-marker"), "teacher");
  assert.deepEqual(await pieces(student), teacherPieces);
  await student.context().setOffline(true);
  await student.getByText("Reconnecting…", { exact: true }).waitFor({ state: "attached" });
  assert.equal(await student.locator("#treeReveal").isVisible(), true);
  await student.context().setOffline(false);
  await student.reload();
  await student.locator("#treeReveal").waitFor();
  assert.deepEqual(await pieces(student), teacherPieces);
  // Back to results is local after the shared first reveal.
  await teacher.click("#backToResults");
  assert.equal(await student.locator("#treeReveal").isVisible(), true);
  await teacher.reload();
  await teacher.locator("#treeReveal").waitFor();
  assert.deepEqual(await pieces(teacher), teacherPieces);
  assert.equal((await student.request.get(origin + "/functions/cards.json")).status(), 404);
  assert.ok(studentRequests.some(url => new URL(url).pathname === "/demo-advent/europe-west3/joinRoom"));
  assert.equal(studentRequests.some(url => /teacherNote|classroomNotes/.test(url)), false);
  await student.close();
  const received = (await Promise.all(studentResponses)).join("\n");
  for (const card of bank) {
    assert.equal(received.includes(card[4]), false, `Private note received for ${card[2]}`);
  }

});

test("invitations, room membership, note access, writes and role claims", { timeout: 45000 }, async t => {
  const { teacher, student, roomId, token } = await newRoom(t, "B1");
  const stranger = await client(t);
  const otherGoogle = await client(t, "student@example.com");
  const otherRoom = await teacher.call("createRoom", { level: "B1", theme: "village" });
  await assert.rejects(() => stranger.call("joinRoom", { roomId, token }), denied);
  assert.deepEqual(await student.call("joinRoom", { roomId, token }), { role: "student" });
  await assert.rejects(() => student.call("joinRoom", { roomId: otherRoom.roomId, token }), denied);
  await assert.rejects(() => stranger.call("roomRole", { roomId, role: "teacher" }), denied);
  await assert.rejects(() => student.call("createRoom", { level: "B1", theme: "village", role: "teacher" }), denied);
  await assert.rejects(() => otherGoogle.call("createRoom", { level: "B1", theme: "village" }), denied);
  await assert.rejects(() => student.call("manageInvitation", { roomId, removeStudent: true }), denied);

  await assert.rejects(() => gameState(stranger, roomId), { code: "permission-denied" });
  await assert.rejects(() => gameState(student, otherRoom.roomId), { code: "permission-denied" });
  await assert.rejects(() => getDocsFromServer(collection(student.firestore, "rooms")), { code: "permission-denied" });
  await assert.rejects(() => updateDoc(doc(student.firestore, "rooms", roomId), { scores: [50, 50] }), { code: "permission-denied" });
  await assert.rejects(() => updateDoc(doc(teacher.firestore, "rooms", roomId), { scores: [50, 50] }), { code: "permission-denied" });
  await assert.rejects(() => getDocFromServer(doc(student.firestore, "roomAccess", roomId)), { code: "permission-denied" });

  await assert.rejects(() => play(student, roomId, 0, "end"), denied);
  await assert.rejects(() => play(student, roomId, 0, "reveal"), illegal);
  await assert.rejects(() => play(stranger, roomId, 0, "open", 1), denied);
  await assert.rejects(() => play(student, roomId, 0, "open", 2), illegal);
  await play(student, roomId, 0, "open", 1);
  let game = await gameState(student, roomId);
  assert.deepEqual(Object.keys(game.active).sort(), ["cardId", "number"]);
  assert.deepEqual(await teacher.call("teacherNote", { roomId, revision: 1 }), { note: bank[game.active.cardId][4] });
  assert.deepEqual(await teacher.call("teacherNote", { roomId, revision: 0 }), { note: null });
  await assert.rejects(() => student.call("teacherNote", { roomId, revision: 1, role: "teacher", uid: teacher.uid }), denied);
  await assert.rejects(() => otherGoogle.call("teacherNote", { roomId, revision: 1 }), denied);
  await assert.rejects(() => play(student, roomId, 1, "award", 2), illegal);
  await assert.rejects(() => play(student, roomId, 1, "close", 2), illegal);
  await play(student, roomId, 1, "close", 1);
  game = await gameState(teacher, roomId);
  assert.equal(game.active, null);
  assert.equal(game.opened.length, 0);
  assert.deepEqual(await play(teacher, roomId, 1, "award", 1), { applied: false });

  const replacement = await teacher.call("manageInvitation", { roomId, removeStudent: true });
  await assert.rejects(() => gameState(student, roomId), { code: "permission-denied" });
  await assert.rejects(() => student.call("joinRoom", { roomId, token }), denied);
  await assert.rejects(() => play(student, roomId, 2, "open", 1), denied);
  await db.collection("roomAccess").doc(roomId).update({ expires: Date.now() - 1 });
  await assert.rejects(() => stranger.call("joinRoom", { roomId, token: replacement.token }), denied);
  const fresh = await teacher.call("manageInvitation", { roomId });
  const joins = await Promise.allSettled([student, stranger].map(actor =>
    actor.call("joinRoom", { roomId, token: fresh.token })));
  assert.equal(joins.filter(result => result.status === "fulfilled").length, 1);
});

for (const level of ["B1", "B2", "C1"]) {
  test(`all 24 ${level} doors, both players, races, replays and automatic Finale`, { timeout: 120000 }, async t => {
    const { teacher, student, roomId } = await newRoom(t, level);
    let game = await gameState(student, roomId);
    const seen = new Set();
    for (let number = 1; number <= 24; number++) {
      const current = number % 2 ? student : teacher;
      const opponent = current === student ? teacher : student;
      const openRevision = game.revision;
      const openingPlayers = number === 1 ? [current, opponent] : [current];
      const opened = await Promise.all(openingPlayers.map(actor => play(actor, roomId, openRevision, "open", number)));
      assert.equal(opened.filter(result => result.applied).length, 1);
      const active = await gameState(student, roomId);
      assert.equal(active.active.number, number);
      assert.equal(active.revision, openRevision + 1);
      assert.equal(bank[active.active.cardId][0], level);
      assert.ok(!seen.has(active.active.cardId));
      seen.add(active.active.cardId);
      const special = bank[active.active.cardId][5];
      let action = "award";
      if (special === "both") action = "accept";
      if (special === "opponentgift" || special === "opponentchallenge") action = "opponent";
      if (special === "transfer1") action = active.scores[1 - active.turn] > 0 ? "accept" : "decline";
      if (special === "trade2") action = active.scores[active.turn] >= 1 && active.scores[1 - active.turn] >= 2 ? "accept" : "decline";
      const expected = structuredClone(active);
      assert.ok(resolveReward(expected, bank[active.active.cardId], action).valid);
      const decidingPlayers = number === 1 ? [current, opponent] : [current];
      const decisions = await Promise.all(decidingPlayers.map(actor => play(actor, roomId, active.revision, action, number)));
      assert.equal(decisions.filter(result => result.applied).length, 1);
      if (number === 1 || number === 24) {
        assert.deepEqual(await play(current, roomId, active.revision, action, number), { applied: false });
      }
      game = await gameState(teacher, roomId);
      assert.equal(game.revision, openRevision + 2);
      assert.equal(game.opened.length, number);
      assert.deepEqual(game.scores, expected.scores);
      assert.deepEqual(game.scores, [0, 1].map(owner => game.ornaments.filter(piece => piece.owner === owner).length));
      assert.equal(game.ended, number === 24);
    }
    assert.equal(seen.size, 24);
    assert.deepEqual(await gameState(student, roomId), game);
    await assert.rejects(() => play(teacher, roomId, game.revision, "open", 25), illegal);
    if (level === "B1") {
      const reveals = await Promise.all([teacher, student].map(actor => play(actor, roomId, game.revision, "reveal")));
      assert.equal(reveals.filter(result => result.applied).length, 1);
      const revealed = await gameState(student, roomId);
      assert.equal(revealed.finaleRevealed, true);
      assert.deepEqual(revealed.ornaments, game.ornaments);
      assert.deepEqual(await play(teacher, roomId, revealed.revision, "reveal"), { applied: false });
    }
  });
}

test("all Lucky Door options enforce rewards, ornament ownership and eligibility", { timeout: 90000 }, async t => {
  const { teacher, student, roomId } = await newRoom(t);
  const cases = [
    ["both", "accept", [2,3], [3,4]], ["both", "decline", [2,3], [2,3]],
    ["transfer1", "accept", [2,3], [3,2]], ["transfer1", "decline", [2,3], [2,3]],
    ["trade2", "accept", [2,3], [3,2]], ["trade2", "decline", [2,3], [2,3]],
    ["transfer1", "accept", [1,0], null], ["trade2", "accept", [1,1], null],
    ["trade2", "accept", [0,2], null], ["opponentgift", "award", [2,3], null],
    ["opponentgift", "opponent", [2,3], [2,4]], ["opponentgift", "decline", [2,3], [2,3]],
    ["opponentchallenge", "opponent", [2,3], [2,4]], ["opponentchallenge", "award", [2,3], [3,3]],
    ["opponentchallenge", "decline", [2,3], null], ["gamble", "award", [2,3], [3,3]],
    ["gamble", "gamble", [2,3], "gamble"], ["gamble", "decline", [2,3], null]
  ];
  for (const [index, [special, action, scores, outcome]] of cases.entries()) {
    const cardId = bank.findIndex(card => card[5] === special);
    const game = initialGame(bank[cardId][0]);
    const ordinary = bank[0];
    for (const owner of [0, 1]) {
      game.turn = owner;
      for (let point = 0; point < scores[owner]; point++) resolveReward(game, ordinary, "award");
    }
    game.turn = 0;
    const revision = index * 2;
    await db.collection("rooms").doc(roomId).update({ ...game, revision, active: { cardId, number: 1 } });
    if (!outcome) {
      await assert.rejects(() => play(student, roomId, revision, action, 1), illegal);
      assert.equal((await gameState(teacher, roomId)).revision, revision);
      continue;
    }
    assert.deepEqual(await play(student, roomId, revision, action, 1), { applied: true });
    const after = await gameState(teacher, roomId);
    assert.equal(after.turn, 1);
    assert.deepEqual(after.opened, [1]);
    if (outcome === "gamble") {
      assert.ok([0, 3].includes(after.lastGamble.points));
      assert.deepEqual(after.scores, [2 + after.lastGamble.points, 3]);
    } else {
      assert.deepEqual(after.scores, outcome, `${special} ${action}`);
    }
    if (action === "accept" && (special === "transfer1" || special === "trade2")) {
      assert.deepEqual(after.ornaments.map(piece => piece.id), game.ornaments.map(piece => piece.id));
      assert.equal(after.ornaments.filter((piece, i) => piece.owner !== game.ornaments[i].owner).length,
        special === "trade2" ? 3 : 1);
    }
  }
  const ordinaryCard = bank.findIndex(card => card[5] === undefined);
  const revision = cases.length * 2;
  await db.collection("rooms").doc(roomId).update({
    ...initialGame(bank[ordinaryCard][0]), revision, active: { cardId: ordinaryCard, number: 1 }
  });
  const [decline, award] = await Promise.all([
    play(teacher, roomId, revision, "decline", 1),
    play(student, roomId, revision, "award", 1)
  ]);
  assert.notEqual(decline.applied, award.applied);
  const resolved = await gameState(teacher, roomId);
  assert.deepEqual(resolved.opened, [1]);
  assert.deepEqual(resolved.scores, [award.applied ? 1 : 0, 0]);

  for (const [random, expected] of [[0.49, 3], [0.50, 0]]) {
    const game = initialGame("C1");
    assert.equal(resolveReward(game, bank.find(card => card[5] === "gamble"), "gamble", () => random).gamble, expected);
    assert.deepEqual(game.scores, [expected, 0]);
  }
});

test.after(() => deleteAdminApp(admin));
