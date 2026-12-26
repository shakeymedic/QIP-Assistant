// Reading data files and choosing the baseline (26 Dec 2026 review, F06, F07
// and F12). Run by the "Unit tests" check:  node --test tests/unit/*.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { chooseBaseline, parseNumericInput, parseTabularData } from '../../project-metrics.js';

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

// From here to the baseline test: docs/perplexity-e2e-findings.md, E03 to E07.
test('import: a number too big to store is unreadable, not Infinity', () => {
    for (const raw of ['1e309', '-1e309', '9'.repeat(400)]) assert.ok(Number.isNaN(parseNumericInput(raw)), raw.slice(0, 8));
    assert.ok(Number.isNaN(parseNumericInput(`${'9'.repeat(400)}/10`, { percent: true })));
    assert.equal(parseNumericInput('1e3'), 1000);
    const r = parseTabularData('Date,Value\n05/05/2026,1e309\n06/05/2026,12');
    assert.deepEqual(values(r), [12]);
    assert.deepEqual(r.errors, ['Line 2: couldn\'t read the value "1e309"']);
});

test('import: a row with neither a date nor a value is reported, unless it is blank', () => {
    const r = parseTabularData('Date,Value\n01/04/2026,12\n31/02/2026,N/A\n03/04/2026,13');
    assert.deepEqual(values(r), [12, 13]);
    assert.deepEqual(r.errors, ['Line 3: couldn\'t read the date "31/02/2026" or the value "N/A"']);
    // The same when it is the first row and there is no heading row.
    assert.deepEqual(parseTabularData('31/02/2026,N/A\n01/04/2026,12').errors, ['Line 1: couldn\'t read the date "31/02/2026" or the value "N/A"']);
    // Blank spreadsheet rows are still passed over without comment.
    const blank = parseTabularData('Date,Value,Phase\n01/04/2026,12,\n,,\n , ,\n03/04/2026,13,');
    assert.deepEqual(values(blank), [12, 13]);
    assert.deepEqual(blank.errors, []);
});

test('import: the date and the value are never read from the same column', () => {
    for (const head of ['Time (minutes),Date', 'Time (minutes),Arrival date', 'Duration (minutes),Time of day']) {
        const r = parseTabularData(`${head}\n45,02/04/2026`);
        assert.deepEqual(r.rows, [{ date: '2026-04-02', value: 45, grade: '', note: '' }], head);
    }
    assert.deepEqual(parseTabularData('Date of count,Infections\n02/04/2026,3').rows, [{ date: '2026-04-02', value: 3, grade: '', note: '' }]);
    // The usual order, and a first column that is the date under another name, read as before.
    for (const head of ['Date,Time (minutes)', 'Week commencing,Score', 'Month,Value', 'Date of result,Value', 'Date and time (24 hour),Minutes']) {
        const { date, value } = parseTabularData(`${head}\n02/04/2026,45`).columns;
        assert.deepEqual([date, value], [0, 1], head);
    }
    const { date, value } = parseTabularData('Date of result,Time to treatment,Value\n02/04/2026,45,7').columns;
    assert.deepEqual([date, value], [0, 2]);
});

test('import: a sample size is not taken for the phase', () => {
    for (const head of ['Sample size', 'n', 'Number of patients', 'Total', 'Denominator']) {
        const r = parseTabularData(`Date,Value,${head}\n02/04/2026,45,250`);
        assert.deepEqual(r.rows, [{ date: '2026-04-02', value: 45, grade: '', note: '' }], head);
    }
    // Any other third column is still read as the phase, as before.
    for (const head of ['Phase', 'Group', '']) assert.equal(parseTabularData(`Date,Value,${head}\n02/04/2026,45,Baseline`).rows[0].grade, 'Baseline', head);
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
