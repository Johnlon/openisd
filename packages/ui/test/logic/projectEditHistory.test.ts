import {describe, expect, it} from 'vitest';
import {createAppStateFixture} from '../fixtures/appStateFixture.js';

describe('shared project edit history', () => {
    it('undoes a direct field write in place and redoes without changing the saved checkpoint', () => {
        const {appState} = createAppStateFixture();
        const project = appState.newProject();
        project.save();
        const initial = project.toOwprText();
        project.box.sealed.losses.Ql.set(22);
        expect(appState.canUndoEdit.value).toBe(true);
        appState.undoEdit();
        expect(appState.requireFocusedProject()).toBe(project);
        expect(project.toOwprText()).toBe(initial);
        appState.redoEdit();
        expect(project.box.sealed.losses.Ql.value).toBe(22);
        expect(project.isModified()).toBe(true);
        project.save();
        expect(appState.canUndoEdit.value).toBe(false);
    });

    it('batches edit groups and leaves the pinned baseline independent', () => {
        const {appState} = createAppStateFixture();
        const project = appState.newProject();
        const original = project.box.sealed.losses.Ql.value;
        appState.pinBaseline();
        appState.editProject(open => {
            open.box.sealed.losses.Ql.set(22);
            open.box.sealed.losses.Qa.set(13);
        });
        expect(appState.pinnedBaseline.value?.box.sealed.losses.Ql.value).toBe(original);
        appState.undoEdit();
        expect(project.box.sealed.losses.Ql.value).toBe(original);
        expect(project.box.sealed.losses.Qa.value).not.toBe(13);
        appState.clearBaseline();
        expect(appState.pinnedBaseline.value).toBeNull();
    });

    it('isolates temporary What-if history from the working design', () => {
        const {appState} = createAppStateFixture();
        const project = appState.newProject();
        project.box.sealed.losses.Ql.set(22);
        project.beginWhatIf();
        project.box.sealed.losses.Ql.set(32);
        expect(appState.canUndoEdit.value).toBe(true);
        appState.undoEdit();
        expect(project.isWhatIfActive()).toBe(true);
        expect(project.box.sealed.losses.Ql.value).toBe(22);
        appState.redoEdit();
        expect(project.box.sealed.losses.Ql.value).toBe(32);
        project.cancelWhatIf();
        expect(project.box.sealed.losses.Ql.value).toBe(22);
        expect(appState.canUndoEdit.value).toBe(true);
        appState.undoEdit();
        expect(project.box.sealed.losses.Ql.value).not.toBe(22);
    });
});
