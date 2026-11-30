# Claude Code notes

## ECC is opt-in

`.claude/` holds a subset of ECC (Everything Claude Code): agents in
`.claude/agents/`, skills in `.claude/skills/`, rules in `.claude/ecc/rules/`.

- Use ECC only when the user's message says "use ecc". Then pick the ECC
  agents and skills that fit the task, and read the matching files in
  `.claude/ecc/rules/` (`common/` always, `web/` for HTML/CSS/JS work).
- When the message does not say "use ecc", do not use ECC agents, skills or
  rules at all. Work the normal way.
- Even with ECC on, follow this repo's existing code style over ECC's generic
  rules where they clash (for example, the game engine mutates shared state).
