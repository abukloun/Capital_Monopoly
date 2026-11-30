# ECC (Everything Claude Code) — vendored subset

Source: https://github.com/affaan-m/everything-claude-code
Commit: 4adeee6732a12d1540f49a4d50a38ce8c97f9a53
License: MIT, Copyright (c) 2026 Affaan Mustafa

Copied from upstream. Local changes: each agent/skill `description` was cut to
its first sentence and marked opt-in ("use ONLY when the user says use ecc"),
and rules live in `ecc/rules/` so they do not load automatically. See CLAUDE.md.

Files:

- agents/: planner, architect, code-reviewer, security-reviewer, tdd-guide,
  e2e-runner, refactor-cleaner, silent-failure-hunter, performance-optimizer,
  database-reviewer, code-explorer, typescript-reviewer
- skills/: tdd-workflow, verification-loop, coding-standards, frontend-patterns,
  e2e-testing, browser-qa, security-review, postgres-patterns
- ecc/rules/: common/, web/

Not copied: ECC hooks, scripts, MCP configs, installers.

## MIT License

MIT License

Copyright (c) 2026 Affaan Mustafa

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
