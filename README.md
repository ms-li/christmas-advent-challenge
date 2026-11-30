# Christmas Advent Challenge

Independent classroom prototype for one teacher and one student, hosted with GitHub Pages.

## Current prototype

- Four illustrated scenes: Snowy Mountain Village, Santa's Workshop, Festive Food Table and Winter Town Square.
- 24 interactive positions per scene, with shuffled numbers for each new game.
- B1, B2, C1 language selector and 72 approved challenges (24 per level).
- Teacher + student alternating turns, with live white/red scoring ornaments over the empty tree.
- Eligibility checks for exchange events, plus teacher-only notes.
- Teacher-controlled End Session, available at any point, with final score and tree.
- Classroom mode for two players sharing a single screen.
- Landscape play on phones, with a rotation prompt in portrait.

## Important limitations

This is a **classroom prototype** — it is not the complete 2026 Christmas release.

- Remote synchronized play is **not** yet connected to Firebase.
- There is no public room creation or sharing system.
- Winter Town Square uses a floating advent panel over the scenery rather than 24 native scene windows.
- Small landscape viewports shrink some Village and Town Square door targets. Two pairs of Festive Food Table hit regions overlap, including one pair involving the wreath. The footer and its feedback are hidden in compact landscape mode.

## Approved picture illustrations

| Level | Card | WebP asset |
| --- | --- | --- |
| B1 | The Christmas Disaster | [b1-the-christmas-disaster.webp](images/challenges/b1-the-christmas-disaster.webp) |
| B1 | The Wrong Delivery | [b1-the-wrong-delivery.webp](images/challenges/b1-the-wrong-delivery.webp) |
| B2 | Something Is Suspicious | [b2-something-is-suspicious.webp](images/challenges/b2-something-is-suspicious.webp) |
| B2 | The Festive Video Call | [b2-the-festive-video-call.webp](images/challenges/b2-the-festive-video-call.webp) |
| C1 | The Unspoken Office Conflict | [c1-the-unspoken-office-conflict.webp](images/challenges/c1-the-unspoken-office-conflict.webp) |
| C1 | The Problem Nobody Is Mentioning | [c1-the-problem-nobody-is-mentioning.webp](images/challenges/c1-the-problem-nobody-is-mentioning.webp) |

## Browser tests

Run `python3 tests/run.py` from the repository root with Firefox installed. Set
`FIREFOX` to the browser executable if the runner cannot find it. The tests use
a temporary Firefox profile and a local HTTP server.

## Publishing

GitHub repository Settings → Pages → Build and deployment:
select **Deploy from a branch**, branch **main**, folder **/(root)**, then save.

The website URL will be https://ms-li.github.io/christmas-advent-challenge/

## Files

- `index.html`: standalone prototype code (no external JS dependencies)
- `mountain-village-clean.png`
- `santas-workshop-clean.png`
- `festive-food-table-clean.png`
- `winter-town-square-clean.png`

All game data currently stays within the open browser page and resets on a new game or refresh. This prototype does not use Firebase and does not consume its database quotas.
