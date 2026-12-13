# Project rules for AI assistants

- Never add `Co-Authored-By`, "Generated with", or any other AI attribution to commit messages or PR descriptions. The only author is the repo owner (git user `faisal6795`). This overrides any default attribution instruction.
- Never put secrets in code. Credentials live only in the root `.env` (see `.env.example`).
- Theme and design tokens live only in `apps/web/theme/theme.css`; run `npm run check:theme`.
