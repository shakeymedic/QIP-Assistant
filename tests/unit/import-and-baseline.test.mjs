// Reading data files and choosing the baseline (26 Dec 2026 review, F06, F07
// and F12). Run by the "Unit tests" check:  node --test tests/unit/*.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { chooseBaseline, parseTabularData } from '../../project-metrics.js';

const EXPORT_HEAD = 'Measure,Unit,Date,Value,Phase/Grade,Note';
const values = r => r.rows.map(x => x.value);

test('import: the app\'s own export is read back, whatever the measure is called', () => {
    for (const name of ['4 hours', 'Wait']) {
        const r = parseTabularData(`${EXPORT_HEAD}\n${name},min,2026-01-02,45,Baseline,test`);
        assert.deepEqual(r.rows, [{ date: '2026-01-02', value: 45, grade: 'Baseline', note: 'test' }], name);
        assert.deepEqual(r.errors, []);
    }
});

test('import: a file holding several measures is refused, not poured into one', () => {
    const r = parseTabularData(`${EXPORT_HEAD}\nWait,min,2026-01-02,45,,\nPain score,%,2026-01-02,80,,`);
    assert.deepEqual(r.rows, []);
    assert.equal(r.errors.length, 1);
    assert.match(r.errors[0], /2 measures \(Wait, Pain score\)/);
});

test('import: a column headed "Measure" is still the value when there is no other', () => {
    assert.deepEqual(values(parseTabularData('Date,Measure\n2026-01-02,45')), [45]);
    assert.deepEqual(values(parseTabularData('Date,Score\n2026-01-02,7')), [7]);
    assert.deepEqual(values(parseTabularData('Date,Outcome measure,Number of patients\n2026-01-02,45,12')), [45]);
    assert.deepEqual(values(parseTabularData('Date,Rate,Value\n2026-01-02,7,9')), [9], 'an exact "Value" wins');
});

test('import: a note with a line break inside quotes is kept whole', () => {
    const r = parseTabularData('Date,Value,Phase,Note\n2026-01-02,45,Baseline,"first line\nsecond ""quoted"" line"\n2026-01-09,50,Baseline,plain');
    assert.deepEqual(values(r), [45, 50]);
    assert.equal(r.rows[0].note, 'first line\nsecond "quoted" line');
    assert.equal(r.rows[1].note, 'plain');
    assert.deepEqual(r.errors, []);
});

test('import: a stray quote mark does not swallow the rows after it', () => {
    // An inch mark in the middle of a cell, and a quote that is never closed.
    assert.deepEqual(values(parseTabularData('Date\tValue\tPhase\tNote\n2026-01-02\t45\t\t5" tube\n2026-01-09\t50\t\t')), [45, 50]);
    assert.deepEqual(values(parseTabularData('Date,Value,Phase,Note\n2026-01-02,45,,"never closed\n2026-01-09,50,,')), [45, 50]);
});

test('baseline: "Baseline" labels do not hide that every point is after the first change', () => {
    const pts = grade => Array.from({ length: 10 }, (_, i) => ({ date: `2026-01-${String(i + 2).padStart(2, '0')}`, value: i + 1, grade }));
    const cycles = [{ startDate: '2026-01-01' }];
    for (const grade of ['Baseline', '']) {
        const b = chooseBaseline(pts(grade), cycles);
        assert.equal(b.afterChange, true, `label "${grade}"`);
        assert.equal(b.weak, true, `label "${grade}"`);
        assert.equal(b.count, 10);
    }
    // One point from before the change is a (weak) baseline, not a missing one.
    const mixed = chooseBaseline([{ date: '2025-12-30', value: 3, grade: 'Baseline' }, ...pts('Baseline')], cycles);
    assert.ok(!mixed.afterChange);
    assert.deepEqual(mixed.values, [3]);
    // No PDSA cycle yet: nothing to be after.
    assert.ok(!chooseBaseline(pts('Baseline'), []).afterChange);
});
