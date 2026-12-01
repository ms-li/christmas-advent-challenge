import { initializeApp } from "firebase/app";
import {
  connectAuthEmulator, getAuth, GoogleAuthProvider, signInAnonymously, signInWithPopup
} from "firebase/auth";
import { connectFirestoreEmulator, doc, getFirestore, onSnapshot } from "firebase/firestore";
import { connectFunctionsEmulator, getFunctions, httpsCallable } from "firebase/functions";

/* The board and cards are rendered by the same UI in both modes. */
const url = new URL(location.href);
const roomId = url.searchParams.get("room");
const invitationToken = new URLSearchParams(url.hash.slice(1)).get("join");
const panel = $("onlinePanel");
const status = $("onlineStatus");
const message = $("onlineMessage");
const config = ADVENT_FIREBASE_CONFIG;
const emulator = config?.projectId === "demo-advent";

function roomLink(id, token) {
  const link = new URL(location.pathname, location.origin);
  link.searchParams.set("room", id);
  if (token) link.hash = new URLSearchParams({ join: token }).toString();
  return link.href;
}

function firebaseClient() {
  // Isolate teacher and student sign-in persistence across tabs of one browser.
  const app = initializeApp(config, invitationToken || localStorage.getItem(`advent-student:${roomId}`)
    ? "advent-student" : "advent-teacher");
  const auth = getAuth(app);
  const functions = getFunctions(app, "us-central1");
  const firestore = getFirestore(app);
  if (emulator) {
    connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
    connectFunctionsEmulator(functions, "127.0.0.1", 5001);
    connectFirestoreEmulator(firestore, "127.0.0.1", 8080);
  }
  return {
    auth, firestore,
    async call(name, data) {
      return (await httpsCallable(functions, name, { timeout: 10000 })(data)).data;
    }
  };
}

function showInvitation(id, token) {
  $("invitation").value = roomLink(id, token);
  $("invitation").hidden = false;
  $("copyInvite").hidden = false;
  message.textContent = "Share this link with one student. It expires after 24 hours.";
}

$("copyInvite").onclick = async () => {
  const input = $("invitation");
  input.select();
  try {
    await navigator.clipboard.writeText(input.value);
    message.textContent = "Invitation copied.";
  } catch {
    message.textContent = "Copy the selected invitation link.";
  }
};

$("online").onclick = () => panel.showModal();
if (!config || emulator && !["localhost", "127.0.0.1"].includes(location.hostname)) {
  $("createRoom").disabled = true;
  $("unlockClassroom").disabled = true;
  message.textContent = "Firebase is unavailable on this build. You can play in Classroom mode.";
  if (roomId) panel.showModal();
} else {
  const client = firebaseClient();
  if (roomId) void connectRoom(client);
  else {
    $("createRoom").onclick = () => withButton($("createRoom"), async () => {
      await signInTeacher(client.auth);
      const {roomId: id, token} = await client.call("createRoom", {
        level: $("level").value, theme: $("theme").value
      });
      // Pass the one-time token to the teacher room without putting it into history.
      sessionStorage.setItem(`advent-invite:${id}`, token);
      location.href = roomLink(id);
    });
    $("unlockClassroom").onclick = () => withButton($("unlockClassroom"), async () => {
      await signInTeacher(client.auth);
      classroomNotes = (await client.call("classroomNotes")).notes;
      if (state.active && state.turn === 0) showTeacherNote(classroomNotes[BANK.indexOf(state.active.task)]);
      panel.close();
    });
  }
}

async function signInTeacher(auth) {
  await auth.authStateReady();
  if (!auth.currentUser) await signInWithPopup(auth, new GoogleAuthProvider());
}

async function withButton(button, run) {
  button.disabled = true;
  try {
    await run();
  } catch (error) {
    message.textContent = error.message || "The action couldn’t be completed.";
  } finally {
    button.disabled = false;
  }
}

async function connectRoom(client) {
  let pending = false;
  let revision = -1;
  let noteRequest = null;
  let noteLoaded = false;
  let noteRetry;
  let roomSynced = false;

  onlineGame = {
    role: null, ready: false,
    async play(action, number) {
      if (!onlineGame.ready || pending) return;
      pending = true;
      const expected = revision;
      try {
        const command = { roomId, action, revision: expected };
        if (number !== undefined) command.number = number;
        const { applied } = await client.call("play", command);
        if (!applied && expected === revision) status.textContent = "Waiting for the latest move…";
      } catch (error) {
        if (expected === revision && onlineGame.ready) status.textContent = error.message;
      } finally {
        pending = false;
      }
    }
  };

  $("classroom").classList.remove("selected");
  $("classroom").textContent = "Classroom";
  $("level").disabled = true;
  $("theme").disabled = true;
  $("new").hidden = true;
  $("newFromReveal").hidden = true;
  $("end").hidden = true;
  $("createRoom").hidden = true;
  $("unlockClassroom").hidden = true;
  status.textContent = "Connecting to room…";
  render();

  function updateConnection() {
    // Metadata-only snapshots mark cache/offline transitions. Keep rendering
    // the latest committed move while the server is temporarily unreachable.
    onlineGame.ready = roomSynced && navigator.onLine;
    $("dialog").inert = !onlineGame.ready && Boolean(state.active);
    $("end").disabled = !onlineGame.ready || Boolean(state.active);
    if (!onlineGame.ready) {
      status.textContent = "Reconnecting…";
    } else {
      const connection = onlineGame.role === "teacher" && !state.studentJoined
        ? "Waiting for student" : `Online · ${onlineGame.role}`;
      const gamble = state.lastGamble;
      const outcome = gamble?.number === state.opened.length
        ? (gamble.points ? "Won 3 decorations!" : "No decorations from the gamble.") : "";
      status.textContent = outcome ? `${connection} · ${outcome}` : connection;
    }
    render();
  }

  async function loadTeacherNote() {
    if (onlineGame.role !== "teacher" || !state.active || !onlineGame.ready || noteLoaded ||
        noteRequest === revision) return;
    const requested = revision;
    noteRequest = requested;
    try {
      const { note } = await client.call("teacherNote", { roomId, revision: requested });
      if (revision !== requested || !state.active) return;
      if (note !== null) {
        noteLoaded = true;
        showTeacherNote(note);
      }
    } catch (error) {
      if (revision === requested && state.active) {
        if (["functions/permission-denied", "functions/failed-precondition"].includes(error.code)) {
          showTeacherNote(error.message);
        } else {
          showTeacherNote("Reconnecting to teacher notes…");
          clearTimeout(noteRetry);
          noteRetry = setTimeout(loadTeacherNote, 2000);
        }
      }
    } finally {
      if (noteRequest === requested) noteRequest = null;
    }
  }

  function failRoom(error) {
    roomSynced = false;
    onlineGame.ready = false;
    $("end").disabled = true;
    clearTimeout(noteRetry);
    clearReveal();
    hideModal();
    $("dialog").inert = false;
    status.textContent = "Room unavailable";
    message.textContent = error.message || "Open your original invitation or ask the teacher for a new one.";
    if (!panel.open) panel.showModal();
  }

  async function getRoomRole() {
    await client.auth.authStateReady();
    for (;;) {
      try {
        if (invitationToken && !client.auth.currentUser) await signInAnonymously(client.auth);
        if (!client.auth.currentUser) {
          throw new Error("Open this room on the browser you originally used, or ask for a new invitation.");
        }
        // Keep the invitation in the URL until the membership transaction succeeds.
        return invitationToken
          ? await client.call("joinRoom", {roomId, token: invitationToken})
          : await client.call("roomRole", {roomId});
      } catch (error) {
        const transient = ["auth/network-request-failed", "functions/unavailable",
          "functions/deadline-exceeded", "functions/internal"];
        if (navigator.onLine && !transient.includes(error.code)) throw error;
        status.textContent = "Reconnecting…";
        await new Promise(resolve => setTimeout(resolve, 1500));
      }
    }
  }

  try {
    const result = await getRoomRole();
    onlineGame.role = result.role;
    if (invitationToken) {
      localStorage.setItem(`advent-student:${roomId}`, "1");
      history.replaceState(null, "", roomLink(roomId));
    }

    if (result.role === "teacher") {
      $("end").hidden = false;
      const key = `advent-invite:${roomId}`;
      function setInvitation(token) {
        sessionStorage.setItem(key, token);
        showInvitation(roomId, token);
      }
      $("makeInvite").onclick = () => withButton($("makeInvite"), async () => {
        setInvitation((await client.call("manageInvitation", {roomId})).token);
      });
      $("removeStudent").onclick = () => withButton($("removeStudent"), async () => {
        if (!confirm("Remove the current student from this room?")) return;
        setInvitation((await client.call("manageInvitation", {roomId, removeStudent: true})).token);
      });
      const token = sessionStorage.getItem(key);
      if (token) {
        showInvitation(roomId, token);
        panel.showModal();
      }
    } else {
      message.textContent = "You joined as the student.";
    }

    $("message").textContent = "Online room: both players can open doors and make reward decisions.";
    onSnapshot(doc(client.firestore, "rooms", roomId), {includeMetadataChanges: true}, snapshot => {
      if (!snapshot.exists()) {
        if (!snapshot.metadata.fromCache) failRoom(new Error("This room is unavailable."));
        return;
      }
      const game = snapshot.data();
      roomSynced = !snapshot.metadata.fromCache;
      if (result.role === "teacher") {
        $("makeInvite").hidden = game.studentJoined;
        $("removeStudent").hidden = !game.studentJoined;
        if (game.studentJoined) {
          sessionStorage.removeItem(`advent-invite:${roomId}`);
          $("invitation").value = "";
          $("invitation").hidden = true;
          $("copyInvite").hidden = true;
          message.textContent = "The student has joined.";
        }
      }
      if (game.revision !== revision) {
        clearTimeout(noteRetry);
        noteLoaded = false;
        revision = game.revision;
        state = game;
        $("level").value = game.level;
        $("theme").value = game.theme;
        if (game.active) {
          state.active.task = BANK[game.active.cardId];
          renderChallenge();
        } else if (game.ended) {
          renderFinale();
        } else {
          hideModal();
        }
      } else {
        state.studentJoined = game.studentJoined;
      }
      updateConnection();
      void loadTeacherNote();
    }, failRoom);
    window.addEventListener("online", () => { updateConnection(); void loadTeacherNote(); });
    window.addEventListener("offline", updateConnection);
  } catch (error) {
    failRoom(error);
  }
}
