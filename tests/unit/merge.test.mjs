import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeChanges } from '../../merge.js';

const base = () => ({
    checklist: { aim: 'A', problem_desc: 'P' }, meta: { title: 'T', updated: '1' },
    changeIdeas: [{ id: 'i1', title: 'Idea', pdsaCycles: [{ id: 'c1', study: '' }, { id: 'c2', study: '' }, { id: 'c3', study: '' }] }],
    benefits: [{ text: 'x' }, { text: 'y' }]
});

test('edits to different PDSA cycles in one change idea are both kept', () => {
    const mine = base(), theirs = base();
    mine.changeIdeas[0].pdsaCycles[0].study = 'laptop';
    theirs.changeIdeas[0].pdsaCycles[2].study = 'phone';
    mine.meta.updated = '2'; theirs.meta.updated = '3';
    const r = mergeChanges(base(), mine, theirs);
    assert.deepEqual(r.value.changeIdeas[0].pdsaCycles.map(c => c.study), ['laptop', '', 'phone']);
    assert.equal(r.conflict, false);
});
test('rows added on both sides are both kept', () => {
    const mine = base(), theirs = base();
    mine.changeIdeas.push({ id: 'm' }); theirs.changeIdeas.push({ id: 't' });
    assert.deepEqual(mergeChanges(base(), mine, theirs).value.changeIdeas.map(x => x.id), ['i1', 'm', 't']);
});
test('a row deleted on one side stays deleted unless the other side edited it', () => {
    const mine = base(), theirs = base();
    mine.changeIdeas[0].pdsaCycles.splice(1, 1);
    theirs.changeIdeas[0].pdsaCycles.splice(2, 1);
    theirs.changeIdeas[0].pdsaCycles[0].study = 'edited';
    let r = mergeChanges(base(), mine, theirs);
    assert.deepEqual(r.value.changeIdeas[0].pdsaCycles, [{ id: 'c1', study: 'edited' }]);
    assert.equal(r.removed, true);
    theirs.changeIdeas[0].pdsaCycles[1].study = 'edited too';
    r = mergeChanges(base(), mine, theirs);
    assert.deepEqual(r.value.changeIdeas[0].pdsaCycles.map(c => c.id), ['c1', 'c2']);
});
test('the same box changed on both sides keeps this screen and reports it', () => {
    const mine = base(), theirs = base();
    mine.checklist.aim = 'mine'; theirs.checklist.aim = 'theirs'; theirs.checklist.problem_desc = 'new';
    const r = mergeChanges(base(), mine, theirs);
    assert.deepEqual(r.value.checklist, { aim: 'mine', problem_desc: 'new' });
    assert.equal(r.conflict, true);
});
test('rows without ids are matched by position when none was added or removed', () => {
    const mine = base(), theirs = base();
    mine.benefits[0].text = 'mine'; theirs.benefits[1].text = 'theirs';
    assert.deepEqual(mergeChanges(base(), mine, theirs).value.benefits, [{ text: 'mine' }, { text: 'theirs' }]);
});
