# YetiAIO Extension

## Session Resume
If user says "pick up yetiaio last session" or any variant — immediately read this file first:
`C:\Users\Christopher\.claude\projects\C--Users-Christopher-CodexProjects-yetiaio-extension\memory\session-state.md`
Then resume from **Next step** without asking questions.

## Stack
- Chrome MV3 extension, TypeScript strict, React, Vite
- Build: `npm run build` → `dist/` → load unpacked in chrome://extensions
- Entry points: `src/content/walmart.tsx` (walmart page), `src/content/interceptor.js` (MAIN world), `src/walmart/fetcher.ts` (API logic), `src/walmart/WalmartApp.tsx` (UI)

## Rules
- Never use `any`
- Build must pass clean before reporting done
- Test product: https://www.walmart.com/ip/18710966734
