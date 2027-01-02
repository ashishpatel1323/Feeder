Read and follow [AGENTS.md](AGENTS.md).

For any UI change (web `web/` or Android `ui/compose/`), use the `feeder-design` skill in
`.claude/skills/feeder-design/SKILL.md` and follow the "Design system" section of AGENTS.md.

## Clean up after yourself

Disk space on this machine runs out quickly, so remove what you create before you finish.

- **One folder:** Work only in this checkout (`~/Documents/CodeProjects/Feeder`), on a branch. Do not create sibling clones or worktrees for a task.
- **Worktrees:** If you create a git worktree anyway, remove it yourself (`git worktree remove <path>`) once its branch is pushed or merged and it has no uncommitted changes. Keep the branch. Do not leave finished worktrees behind: each one costs 1–3 GB of disk.
- **Emulators:** Prefer the existing `Pixel_10_Pro_XL` emulator over creating a new one. If you create a temporary emulator (AVD) for testing, shut it down (`adb -s <serial> emu kill`) and delete it (`avdmanager delete avd -n <name>`) when you finish. Each one costs 3–12 GB. Never delete `Pixel_10_Pro_XL` or an emulator you did not create.
