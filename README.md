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

The Classroom suite runs Firefox against the repository root with Python 3, with normal and reduced-motion preferences. Set `FIREFOX` to the browser executable if necessary. The Pages suite verifies the unconfigured build, the approved assets, and the separation between Classroom and online notes. The multiplayer suite runs the online entry point in two independent Chromium processes with the Firebase emulators.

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

### Introduce Online Multiplayer separately

1. Create a Firebase project and register a web app. In Authentication, enable **Google** and **Anonymous**, and add the GitHub Pages hostname to **Authorized domains**. Create a Cloud Firestore database in production mode. Cloud Functions deployment requires Blaze. Set a budget and email alerts before deploying. [Firebase Functions setup](https://firebase.google.com/docs/functions/get-started) · [Firebase budget alerts](https://firebase.google.com/docs/projects/billing/budget-alerts)
2. In `functions/.env.<project-id>` set `TEACHER_EMAILS` to the authorized Google email addresses, separated by commas. Keep this file and the teacher-note export out of Git. After approval, sign in with the Firebase CLI as the project maintainer, then run:

   ```sh
   node scripts/teacher-notes.mjs ./advent.teacher-notes
   npx firebase functions:secrets:set ADVENT_TEACHER_NOTES --data-file ./advent.teacher-notes --project YOUR_PROJECT_ID
   npx firebase deploy --only firestore:rules,functions --project YOUR_PROJECT_ID
   ```

3. On a new release branch from `main`, set `FIREBASE_WEB_CONFIG` to the Firebase web app's **public** config JSON. Build and verify the site. Stage only the four generated online files for a separate, reviewed release PR:

   ```sh
   npm ci
   npm run test:pages
   cp dist/online/index.html dist/online/cards.js dist/online/game-rules.js dist/online/online.js online/
   git add online/index.html online/cards.js online/game-rules.js online/online.js
   ```

   Review those four files before committing. Keep `dist/`, Firebase environment files, private notes and service-account keys out of Git. The same branch-root Pages source will publish the released files at `/online/`.
4. After the online release is approved and published, smoke-test Google teacher sign-in, an anonymous student invitation, a reward, and the shared reveal in two browsers. Revert the separate online release commit if needed to restore the status page. Classroom stays at its original path throughout.

## Privacy and Phase 1 limits

- The Classroom page intentionally keeps the existing public teacher notes. The standalone Classroom source and its Git history are public. The online application has a separate learner card bank, and its teacher endpoint checks the room role before returning a note.
- Online progress is saved in Firestore. Students resume in the same browser profile. If the student loses their anonymous sign-in, the teacher can remove the old participant and issue a new invitation while keeping game progress.
- While disconnected, the last synchronized view remains visible. Gameplay requires a live connection. Phase 1 has one teacher and one student per room and no automated room cleanup.
- Production Google sign-in still needs a smoke test after the approved setup.
