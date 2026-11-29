# Rules for coding agents

- **Never add code comments**, in any file or language (including doc comments, JSX comments, CSS, shell, Docker and env files). They become obsolete too fast. Remove comments you come across. Shebang lines are not comments.
- Put explanations that matter in `README.md` or `docs/`, and keep those up to date in the same change.
- **Do not run tests unless a developer asks for it.** This covers `npm test`, `npm run test:export`, `npm run smoke`, the benchmarks (`scripts/bench*.ts`) and the evals (`scripts/eval-tutor.ts`, `scripts/eval-long.ts`). Several of them spend credits.
