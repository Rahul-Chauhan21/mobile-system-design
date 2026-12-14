# Mobile System Design · 3D

Interactive lessons for mobile system design interviews. Each lesson animates requests between the app and its services in an isometric 3D scene, then ends with a quiz.

**Live:** https://mobilesystemdesign.vercel.app

## What's inside

- 22 lessons: app features (feed, chat, video, checkout, stock trading…), offline and sync (email, cloud drive…), SDK design (image loading, networking, pagination…) and core building blocks.
- Every step is tagged with its interview phase: Scope, API, Architecture, Deep dive or Wrap-up.
- A timed 45-minute mock interview mode with a checklist for each phase.
- XP, streaks and badges, saved in your browser.

## Run locally

No build step. Serve the folder with any static server:

```bash
python3 -m http.server 8732
```

Then open http://localhost:8732.

## Files

| File | Contents |
|---|---|
| `index.html` | Styles and page shell |
| `app.js` | UI, routing, quizzes, mock mode, XP |
| `scene.js` | Three.js isometric scene and packet animation |
| `topics.js`, `topics-more.js`, `topics-extra.js` | Lesson content |

Pushes to `main` deploy automatically on Vercel.
