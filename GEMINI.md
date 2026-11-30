# Instructions for MotoChrono

* Always read `MEMORY.md` first for both the **MotoChrono** web/PWA architecture and the **Motorcycle Telemetry Logger** hardware plan.
* Explain technical changes clearly and execute builds, tests, git commits, and Vercel deployments cleanly.
* Stack: React 19, TypeScript, Vite, Tailwind CSS v4, Vitest.
* Verification commands:
  * `npm test` (`vitest run`)
  * `npm run build` (`tsc -b && vite build`)
* Deployment:
  * GitHub repository: `JaisonSam/moto-chrono`
  * Production deploy: `vercel --prod --yes`
