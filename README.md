# Christmas Advent Challenge

A Christmas speaking game for one teacher and one student. Classroom mode runs on one screen. Online rooms synchronize the board, cards, decisions and Grand Finale across two browsers.

## Run locally

Install Node.js 24.12 or later in the Node 24 series, Java 21 and npm. Use a full Git checkout so local tests can load the approved notes from the historical revision. From this directory run

```sh
npm ci
npm ci --prefix functions
npm run emulators
```

Open [the local game](http://127.0.0.1:5173). Choose a level and scene, then select **Online room** and **Sign in and create room**. In the Google Auth emulator popup, use the test teacher address `teacher@example.com`. This is a mock account. Open the student invitation in a second browser or private window. The student joins anonymously.

Either player can open the next door or choose a reward. The active turn determines who the reward applies to. The teacher gets the notes on both turns. An invitation works for one student and expires after 24 hours. The teacher can generate a replacement or remove the student from the room through **Online room**.

Classroom mode starts on the main page and plays locally. In a Firebase-enabled build, the teacher can select **Online room → Sign in for Classroom teacher notes** to unlock the original notes on teacher turns. Everyone looking at that shared screen can see them. Classroom progress remains page-local.

## Automated checks

```sh
npx playwright install chromium
npm run test:multiplayer
npm run test:classroom
```

The multiplayer suite starts Auth, Firestore, Functions and Hosting emulators under `demo-advent`. It uses two independent Chromium processes, then checks the callable API and Firestore rules directly. The Classroom suite needs Firefox and Python 3, and runs with normal and reduced-motion preferences. Set `FIREFOX` to the browser executable if necessary. Its note fixture is served only by the temporary loopback test server.

## Approved picture illustrations

| Level | Card | WebP asset |
| --- | --- | --- |
| B1 | The Christmas Disaster | [b1-the-christmas-disaster.webp](images/challenges/b1-the-christmas-disaster.webp) |
| B1 | The Wrong Delivery | [b1-the-wrong-delivery.webp](images/challenges/b1-the-wrong-delivery.webp) |
| B2 | Something Is Suspicious | [b2-something-is-suspicious.webp](images/challenges/b2-something-is-suspicious.webp) |
| B2 | The Festive Video Call | [b2-the-festive-video-call.webp](images/challenges/b2-the-festive-video-call.webp) |
| C1 | The Unspoken Office Conflict | [c1-the-unspoken-office-conflict.webp](images/challenges/c1-the-unspoken-office-conflict.webp) |
| C1 | The Problem Nobody Is Mentioning | [c1-the-problem-nobody-is-mentioning.webp](images/challenges/c1-the-problem-nobody-is-mentioning.webp) |

## Firebase setup after review

1. Create a Firebase project and register a web app. In Authentication, enable **Google** and **Anonymous**. Add the GitHub Pages hostname to Authentication’s **Authorized domains**. Create a Cloud Firestore database in production mode.
2. Cloud Functions deployment requires Blaze. Set a budget and email alerts in the Firebase console before deploying. Budget alerts report usage and charges. [Functions setup](https://firebase.google.com/docs/functions/get-started) · [Firebase budget alerts](https://firebase.google.com/docs/projects/billing/budget-alerts)
3. In `functions/.env.<project-id>` set `TEACHER_EMAILS=teacher@example.com`, replacing the address with your authorized Google account. Use a comma-separated list for multiple teachers. The production allowlist defaults to empty. Keep the environment file out of Git.
4. Sign in with the Firebase CLI as the project maintainer. After setup is approved, prepare the original notes and store them as a Firebase Functions secret. Keep this export private.
   ```sh
   node scripts/teacher-notes.mjs ./advent.teacher-notes
   npx firebase functions:secrets:set ADVENT_TEACHER_NOTES --data-file ./advent.teacher-notes --project YOUR_PROJECT_ID
   npx firebase deploy --only firestore:rules,functions --project YOUR_PROJECT_ID
   ```
5. Set `FIREBASE_WEB_CONFIG` to the Firebase web app's public config JSON and run `npm run build`. Publish only the resulting `dist/` artifact to GitHub Pages. Change Pages from root branch publishing to an artifact-based Pages workflow before releasing this branch. Leave Firebase Hosting out of the production deploy.

## Privacy and Phase 1 limits

- The public build contains learner prompts and approved assets. The deployed Functions read the notes from a secret and serve them under a server-side teacher check. The original published notes and Git history should be treated as public indefinitely.
- Progress is saved in Firestore. Refresh or reopen the room URL in the same browser profile to continue. Clearing site data or changing devices ends the student's anonymous sign-in. The teacher can remove the old participant and issue a new invitation while keeping game progress.
- While disconnected, the last synchronized view remains visible and gameplay resumes after reconnection. Actions require a live server response.
- A room has one teacher and one student. The scene and level are chosen at creation. For another session, create a new room. Phase 1 has no automated room cleanup.
- Cloud configuration and production Google sign-in still need a smoke test after approved setup. The current live Classroom deployment can stay in service until then.
