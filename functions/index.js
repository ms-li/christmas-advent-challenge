const { createHash, randomBytes, randomInt } = require("node:crypto");
const { initializeApp } = require("firebase-admin/app");
const { getFirestore } = require("firebase-admin/firestore");
const { defineSecret } = require("firebase-functions/params");
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { DOOR_COUNT, initialGame, selectTask, resolveReward } = require("./game-rules");
const bank = require("./cards.json");
const { region } = require("./region.json");

initializeApp();
const db = getFirestore();
const inviteLifetimeMs = 24 * 60 * 60 * 1000;
const levels = ["B1", "B2", "C1"];
const themes = ["village", "workshop", "food", "winter"];
const random = () => randomInt(2 ** 32) / 2 ** 32;
const options = { region, maxInstances: 5 };
const teacherNotesSecret = defineSecret("ADVENT_TEACHER_NOTES");
const notesOptions = { ...options, secrets: [teacherNotesSecret] };

function readTeacherNotes() {
  const packed = teacherNotesSecret.value();
  try {
    const notes = JSON.parse(Buffer.from(packed, "base64").toString("utf8"));
    if (notes.length === bank.length && notes.every(note => typeof note === "string" && note)) return notes;
  } catch {
    // The configuration error is safe to show without leaking secret values.
  }
  throw new HttpsError("failed-precondition", "Teacher notes have not been configured.");
}

function requireAuth(request) {
  if (!request.auth) throw new HttpsError("unauthenticated", "Sign in to continue.");
  return request.auth.uid;
}

function requireGoogle(request) {
  const uid = requireAuth(request);
  const configured = process.env.TEACHER_EMAILS ||
    (process.env.FUNCTIONS_EMULATOR === "true" ? "teacher@example.com" : "");
  const permitted = configured.split(",").map(email => email.trim().toLowerCase()).filter(Boolean);
  if (request.auth.token.firebase.sign_in_provider !== "google.com" ||
      request.auth.token.email_verified !== true ||
      !permitted.includes(request.auth.token.email?.toLowerCase())) {
    throw new HttpsError("permission-denied", "Sign in with an authorized teacher Google account.");
  }
  return uid;
}

function references(data) {
  const { roomId } = data ?? {};
  if (typeof roomId !== "string" || !/^[A-Za-z0-9]{20}$/.test(roomId)) {
    throw new HttpsError("invalid-argument", "Invalid room address.");
  }
  return {
    room: db.collection("rooms").doc(roomId),
    access: db.collection("roomAccess").doc(roomId)
  };
}

function roleFor(snapshot, uid) {
  const access = snapshot.data();
  if (access?.teacher === uid) return "teacher";
  if (access?.student === uid) return "student";
  throw new HttpsError("permission-denied", "You don't have access to this room.");
}

function hash(token) {
  return createHash("sha256").update(token).digest("hex");
}

function invitation() {
  const token = randomBytes(32).toString("base64url");
  return { token, fields: { inviteHash: hash(token), expires: Date.now() + inviteLifetimeMs } };
}

exports.createRoom = onCall(options, async request => {
  const teacher = requireGoogle(request);
  const { level, theme } = request.data ?? {};
  if (!levels.includes(level) || !themes.includes(theme)) {
    throw new HttpsError("invalid-argument", "Choose a level and a Christmas scene.");
  }
  const room = db.collection("rooms").doc();
  const { access } = references({ roomId: room.id });
  const { token, fields } = invitation();
  const batch = db.batch();
  batch.create(room, {
    ...initialGame(level, random), theme, revision: 0, studentJoined: false, lastGamble: null, finaleRevealed: false
  });
  batch.create(access, { teacher, student: null, ...fields });
  await batch.commit();
  return { roomId: room.id, token };
});

exports.joinRoom = onCall(options, async request => {
  const uid = requireAuth(request);
  const { room, access } = references(request.data);
  const { token } = request.data;
  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(token)) {
    throw new HttpsError("invalid-argument", "Invalid invitation.");
  }
  return db.runTransaction(async tx => {
    const membership = (await tx.get(access)).data();
    if (membership?.teacher === uid) return { role: "teacher" };
    if (membership?.student === uid) return { role: "student" };
    if (request.auth.token.firebase.sign_in_provider !== "anonymous" ||
        !membership || membership.student || membership.expires <= Date.now() ||
        membership.inviteHash !== hash(token)) {
      throw new HttpsError("permission-denied", "This invitation is invalid, expired or already used.");
    }
    tx.update(access, { student: uid, inviteHash: null, expires: 0 });
    tx.update(room, { studentJoined: true });
    return { role: "student" };
  });
});

exports.roomRole = onCall(options, async request => {
  const uid = requireAuth(request);
  const { access } = references(request.data);
  return { role: roleFor(await access.get(), uid) };
});

exports.manageInvitation = onCall(options, async request => {
  const uid = requireGoogle(request);
  const { access, room } = references(request.data);
  const { removeStudent } = request.data;
  const { token, fields } = invitation();
  return db.runTransaction(async tx => {
    const member = await tx.get(access);
    if (roleFor(member, uid) !== "teacher") {
      throw new HttpsError("permission-denied", "Only the room teacher can invite a student.");
    }
    if (member.data().student && removeStudent !== true) {
      throw new HttpsError("failed-precondition", "Remove the current student before inviting another.");
    }
    tx.update(access, { student: null, ...fields });
    tx.update(room, { studentJoined: false });
    return { token };
  });
});

function rejectMove() {
  throw new HttpsError("failed-precondition", "That action is unavailable on the current card.");
}

exports.play = onCall(options, async request => {
  const uid = requireAuth(request);
  const { room, access } = references(request.data);
  const { action, revision, number } = request.data;
  if (!Number.isSafeInteger(revision) || revision < 0 ||
      typeof action !== "string" || action.length > 12) {
    throw new HttpsError("invalid-argument", "Invalid game action.");
  }

  return db.runTransaction(async tx => {
    const [membership, snapshot] = await Promise.all([tx.get(access), tx.get(room)]);
    const role = roleFor(membership, uid);
    const game = snapshot.data();
    // A caller can retry an uncertain request with its original revision.
    // Once any action commits at that revision, every retry is a no-op.
    if (revision !== game.revision) return { applied: false };
    if (action === "reveal") {
      if (!game.ended) rejectMove();
      if (game.finaleRevealed) return { applied: false };
      tx.update(room, { finaleRevealed: true, revision: revision + 1 });
      return { applied: true };
    }
    if (game.ended) rejectMove();

    if (action === "open") {
      if (game.active || number !== game.opened.length + 1 || number > DOOR_COUNT) rejectMove();
      const task = selectTask({ ...game, used: game.used.map(id => bank[id]) }, bank, random);
      if (!task) rejectMove();
      game.active = { number, cardId: bank.indexOf(task) };
    } else if (action === "end") {
      if (role !== "teacher") throw new HttpsError("permission-denied", "Only the teacher can end the session.");
      if (game.active) rejectMove();
      game.ended = true;
    } else {
      if (!game.active || game.active.number !== number) rejectMove();
      if (action !== "close") {
        const { valid, gamble } = resolveReward(game, bank[game.active.cardId], action, random);
        if (!valid) rejectMove();
        game.lastGamble = gamble === null ? null : { number, points: gamble };
        game.opened.push(number);
        game.used.push(game.active.cardId);
        game.turn = 1 - game.turn;
        game.ended = game.opened.length === DOOR_COUNT;
      }
      game.active = null;
    }

    game.revision += 1;
    tx.set(room, game);
    return { applied: true };
  });
});

exports.teacherNote = onCall(notesOptions, async request => {
  const uid = requireGoogle(request);
  const { access, room } = references(request.data);
  return db.runTransaction(async tx => {
    const [membership, snapshot] = await Promise.all([tx.get(access), tx.get(room)]);
    if (roleFor(membership, uid) !== "teacher") {
      throw new HttpsError("permission-denied", "Only the room teacher can read these notes.");
    }
    const game = snapshot.data();
    if (!game.active || request.data.revision !== game.revision) return { note: null };
    return { note: readTeacherNotes()[game.active.cardId] };
  });
});
