# Christmas Advent Challenge

## Two ways to play

| Mode | GitHub Pages path | How it works |
| --- | --- | --- |
| Classroom | `/christmas-advent-challenge/` | Opens the original standalone game. Play and see teacher notes on teacher turns with no sign-in, Firebase, or build. |
| Online Multiplayer | `/christmas-advent-challenge/online/` | The teacher signs in with Google and shares a one-use invitation. The student joins anonymously. Both players can open doors, award or decline decorations, and make Lucky Door decisions. |

The Classroom page has an **Online Multiplayer** link. Before the online release, that link opens a status page with a **Play Classroom** link. The online game has a **Classroom** link back to the original page.

The teacher sees notes on both turns online. During the Grand Finale, the first **See our decorated tree** click on either screen opens the shared reveal. From then on, replay and **Back to results** are local. Reloading restores the shared reveal.

## Run locally

**Classroom only:** open `index.html`, or serve the repository with `python3 -m http.server 8000` and open [the local Classroom game](http://127.0.0.1:8000/).

**Both modes:** install Node.js 24.12 or later in the Node 24 series, Java 21, and npm. Use a full Git checkout so the emulator can prepare the approved notes from the historical revision.

```sh
npm ci
npm ci --prefix functions
npm run emulators
```

Open [local Classroom](http://127.0.0.1:5173/) or [local Online Multiplayer](http://127.0.0.1:5173/online/). In Online Multiplayer, choose a level and scene, then select **Online Multiplayer** and **Sign in and create room**. In the Google Auth emulator popup, use the mock teacher address `teacher@example.com`. Open the invitation in a second browser or private window.

## Automated checks

```sh
npm run test:classroom
npm run test:pages
npx playwright install chromium
npm run test:multiplayer
```

The Classroom suite runs Firefox against the repository root with Python 3, with normal and reduced-motion preferences. Set `FIREFOX` to the browser executable if necessary. The Pages suite verifies the unconfigured build, the approved assets, and the separation between Classroom and online notes. The multiplayer suite runs the online entry point in two independent Chromium processes with the Firebase emulators. Local tests use the `demo-advent` project, with callable URLs under `europe-west3`. The emulators still run on localhost.

## Approved picture illustrations

| Level | Card | WebP asset |
| --- | --- | --- |
| B1 | The Christmas Disaster | [b1-the-christmas-disaster.webp](images/challenges/b1-the-christmas-disaster.webp) |
| B1 | The Wrong Delivery | [b1-the-wrong-delivery.webp](images/challenges/b1-the-wrong-delivery.webp) |
| B2 | Something Is Suspicious | [b2-something-is-suspicious.webp](images/challenges/b2-something-is-suspicious.webp) |
| B2 | The Festive Video Call | [b2-the-festive-video-call.webp](images/challenges/b2-the-festive-video-call.webp) |
| C1 | The Unspoken Office Conflict | [c1-the-unspoken-office-conflict.webp](images/challenges/c1-the-unspoken-office-conflict.webp) |
| C1 | The Problem Nobody Is Mentioning | [c1-the-problem-nobody-is-mentioning.webp](images/challenges/c1-the-problem-nobody-is-mentioning.webp) |

## Deployment checklist after review

### Keep Classroom live on merge

1. Keep Settings → Pages → **Deploy from a branch** → **main** → **/(root)**. PR #11 keeps the existing standalone `index.html` at that path. The tracked `online/index.html` is a status page that works before Firebase setup. The current Pages publishing method needs no workflow or settings change.
2. After an approved merge, open the current Classroom URL. Select a door and verify that the notes appear on the teacher's turn. The Online Multiplayer link should open the status page and lead back to Classroom.

### Deploy the Firebase backend after approval

The existing Firebase project is `christmas-advent-challenge`. It has a registered web app, Google and Anonymous Authentication, the authorized domain `ms-li.github.io`, and the default Firestore database in Frankfurt (`europe-west3`). The callables also run in Frankfurt. The project is currently on Spark, which supports the local development workflow. Deploying Cloud Functions requires a separately approved upgrade to Blaze. Set a budget and email alerts at that point. Alerts report spend and do not cap charges. [Functions setup](https://firebase.google.com/docs/functions/get-started) · [Functions locations](https://firebase.google.com/docs/functions/locations) · [Budget alerts](https://firebase.google.com/docs/projects/billing/budget-alerts)

1. Sign in with an authorized maintainer account and confirm the target database reports `europe-west3`. Confirm Google and Anonymous sign-in and the authorized domain in the Firebase Console.

   ```sh
   npm ci
   npm ci --prefix functions
   npx firebase login
   npx firebase firestore:databases:get '(default)' --project christmas-advent-challenge
   ```

2. After billing is separately authorized and Blaze is active, set `TEACHER_EMAILS` in `functions/.env.christmas-advent-challenge` to the authorized Google email addresses, separated by commas. Create the private notes export locally and upload it only to the project’s Functions secret. The environment file and export are ignored by Git.

   ```sh
   node scripts/teacher-notes.mjs ./advent.teacher-notes
   npx firebase functions:secrets:set ADVENT_TEACHER_NOTES --data-file ./advent.teacher-notes --project christmas-advent-challenge
   ```

3. Deploy only the reviewed Firestore rules and callable Functions. Check the function list for `europe-west3`, then smoke-test teacher sign-in, an anonymous invitation, a reward, and the shared reveal using a locally served, production-configured build in two browsers before publishing the multiplayer page.

   ```sh
   npx firebase deploy --only firestore:rules,functions --project christmas-advent-challenge
   npx firebase functions:list --project christmas-advent-challenge
   ```

### Verify and publish the online build separately

Use the registered web app’s **Config** JSON from Firebase Console → Project settings → General → Your apps → SDK setup and configuration. Save it as `/tmp/christmas-advent-web.json` before running the following commands. The first two commands can verify the build before any backend deployment or billing change. The last command serves the build locally for the smoke test once the backend is ready.

```sh
npm ci
FIREBASE_WEB_CONFIG="$(cat /tmp/christmas-advent-web.json)" npm run test:pages
python3 -m http.server 8000 --bind 127.0.0.1 --directory dist
```

For the production sign-in smoke test, open [the local online build](http://127.0.0.1:8000/online/) and ensure the test origin's hostname is in the Firebase Auth authorized domains first. Use an already authorized host or authorize the temporary local host for the test and remove it afterward.

For the approved release, rebuild with the same public config on a new branch from `main`. Stage only the four generated files in a separate release PR. Keep `dist/`, Firebase environment files, private notes and service-account keys out of Git.

```sh
cp dist/online/index.html dist/online/cards.js dist/online/game-rules.js dist/online/online.js online/
git add online/index.html online/cards.js online/game-rules.js online/online.js
```

The same branch-root Pages source will publish the released files at `/online/`. Reverting that release restores the online status page. Classroom stays at its original path throughout.

## Privacy and Phase 1 limits

- The Classroom page intentionally keeps the existing public teacher notes. The standalone Classroom source and its Git history are public. The online application has a separate learner card bank, and its teacher endpoint checks the room role before returning a note.
- Online progress is saved in Firestore. Students resume in the same browser profile. If the student loses their anonymous sign-in, the teacher can remove the old participant and issue a new invitation while keeping game progress.
- While disconnected, the last synchronized view remains visible. Gameplay requires a live connection. Phase 1 has one teacher and one student per room and no automated room cleanup.
- Production Google sign-in still needs a smoke test after the approved setup.
