import {describe, expect, it} from 'vitest';
import {OpenISDProject} from '../../domain/project/openISDProject.js';
import {createEngine} from '../../engine/Engine.js';
import {sealedProject} from '../fixtures/domainBuilders.js';

describe('unreachable sealed targets', () => {
  it('explains a typed Qtc that leaves the sealed volume blank', () => {
    const project = sealedProject();
    project.box.sealed.q_tc.set(0.35);
    project.recalc();

    expect(project.box.sealed.q_tc.value).toBe(0.35);
    expect(project.box.sealed.volume_m3.value).toBeNull();
    expect(project.box.sealed.q_tc.dq.some(issue => issue.kind === 'result-refused')).toBe(true);
    expect(project.problems().some(problem => problem.text.includes('Qtc must be greater than driver Qts'))).toBe(true);

    const reopened = OpenISDProject.fromOwprText(project.toOwprText(), createEngine());
    if (Array.isArray(reopened)) throw new Error(`saved project did not reopen: ${reopened.join('; ')}`);
    expect(reopened.box.sealed.q_tc.value).toBe(0.35);
    expect(reopened.box.sealed.volume_m3.value).toBeNull();
    expect(reopened.problems().some(problem => problem.text.includes('Qtc must be greater than driver Qts'))).toBe(true);
  });

  it('explains a typed Fsc that leaves the sealed volume blank', () => {
    const project = sealedProject();
    project.box.sealed.resonance_hz.set(20);
    project.recalc();

    expect(project.box.sealed.resonance_hz.value).toBe(20);
    expect(project.box.sealed.volume_m3.value).toBeNull();
    expect(project.box.sealed.resonance_hz.dq.some(issue => issue.kind === 'result-refused')).toBe(true);
    expect(project.problems().some(problem => problem.text.includes('Fsc must be greater than driver Fs'))).toBe(true);

    const reopened = OpenISDProject.fromOwprText(project.toOwprText(), createEngine());
    if (Array.isArray(reopened)) throw new Error(`saved project did not reopen: ${reopened.join('; ')}`);
    expect(reopened.box.sealed.resonance_hz.value).toBe(20);
    expect(reopened.box.sealed.volume_m3.value).toBeNull();
    expect(reopened.problems().some(problem => problem.text.includes('Fsc must be greater than driver Fs'))).toBe(true);
  });
});
