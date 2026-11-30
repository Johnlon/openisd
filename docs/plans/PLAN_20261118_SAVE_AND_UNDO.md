# Saving, syncing and reverting projects

Edits are kept locally as they are made. Cloud sync sends the whole project after editing pauses, including edits since the last Save.

Save creates a shared checkpoint. Revert restores that checkpoint on any device that has synced the project.

## Future undo and snapshot support

- Each number field supports undo for its own edit. Project-level undo could track committed edits for the open project and retain them through a page reload.
- A project snapshot could retain the saved values, save time and device. A history view could restore a snapshot after saving the current state.
