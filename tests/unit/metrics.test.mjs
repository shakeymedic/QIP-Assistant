// Chart and date maths (project-metrics.js), run by the "Unit tests" check on
// every pull request:  node --test tests/unit
// Each expected number below was worked out by hand, not copied from the code.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
    median, chooseBaseline, baselineMedian, normaliseDateInput, parseNumericInput,
    dateToAxisPosition, runChartSignals, spcCalc, histogramBins, paretoData,
    pdsaDecision, medianChange, summariseSurvey, newRowsOnly
} from '../../project-metrics.js';
import { cutAtWord, fitText, textHeight, paginateRows } from '../../pptx-layout.js';

const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} is not ${b}`);

test('median: odd, even, text numbers, empty', () => {
    assert.equal(median([3, 1, 2]), 2);
    assert.equal(median([4, 1, 3, 2]), 2.5);
    assert.equal(median(['10', 'x', 20]), 15);
    assert.equal(median([]), null);
    assert.equal(median(null), null);
});

test('baseline: earliest phase wins when phases are used', () => {
    const pts = [
        { date: '2026-01-01', value: 10, grade: 'Baseline' },
        { date: '2026-01-02', value: 20, grade: 'Baseline' },
        { date: '2026-01-03', value: 90, grade: 'PDSA 1' }
    ];
    const b = chooseBaseline(pts, []);
    assert.equal(b.source, 'phase');
    assert.equal(b.phase, 'Baseline');
    assert.deepEqual(b.values, [10, 20]);
    assert.equal(baselineMedian(pts, []), 15);
});

test('baseline: points before the first PDSA cycle, else the first 12 points', () => {
    const pts = Array.from({ length: 15 }, (_, i) => ({ date: `2026-01-${String(i + 1).padStart(2, '0')}`, value: i + 1 }));
    const pre = chooseBaseline(pts, [{ startDate: '2026-01-05' }]);
    assert.equal(pre.source, 'pre-pdsa');
    assert.deepEqual(pre.values, [1, 2, 3, 4]);
    const first = chooseBaseline(pts, []);
    assert.equal(first.source, 'first-points');
    assert.equal(first.count, 12);
    assert.equal(chooseBaseline([], []).source, 'none');
});

test('dates: UK day-first, ISO, two-digit year, impossible dates', () => {
    assert.equal(normaliseDateInput('03/04/2026'), '2026-04-03');   // 3 April, not 4 March
    assert.equal(normaliseDateInput('13/04/2026'), '2026-04-13');
    assert.equal(normaliseDateInput('04/13/2026'), '2026-04-13');   // first number can only be a month
    assert.equal(normaliseDateInput('3.4.26'), '2026-04-03');
    assert.equal(normaliseDateInput('2026-4-3'), '2026-04-03');
    assert.equal(normaliseDateInput('2026-04-03T10:15:00Z'), '2026-04-03');
    assert.equal(normaliseDateInput('31/02/2026'), null);
    assert.equal(normaliseDateInput('29/02/2028'), '2028-02-29');   // leap year
    assert.equal(normaliseDateInput('29/02/2027'), null);
    assert.equal(normaliseDateInput(''), null);
    assert.equal(normaliseDateInput(null), null);
    assert.equal(normaliseDateInput('46115'), '2026-04-03');        // Excel serial date
    assert.equal(normaliseDateInput('5 Oct 2025'), '2025-10-05');
    assert.equal(normaliseDateInput('Oct 5, 2025'), '2025-10-05');
});

test('numbers: plain, percent, thousands, with a unit, blank, text, decimal comma', () => {
    assert.equal(parseNumericInput('42'), 42);
    assert.equal(parseNumericInput(' 12.5 '), 12.5);
    assert.equal(parseNumericInput('85%'), 85);
    assert.equal(parseNumericInput('1,234'), 1234);
    assert.equal(parseNumericInput('12.5s'), 12.5);
    assert.ok(Number.isNaN(parseNumericInput('')));
    assert.ok(Number.isNaN(parseNumericInput('abc')));
    assert.ok(Number.isNaN(parseNumericInput('1,05')));   // not silently read as 1
    assert.ok(Number.isNaN(parseNumericInput(null)));
});

test('axis position: on a point, between points, outside the range', () => {
    const dates = ['2026-01-01', '2026-01-11', '2026-01-21'];
    assert.equal(dateToAxisPosition(dates, '2026-01-11'), 1);
    close(dateToAxisPosition(dates, '2026-01-06'), 0.5);
    assert.equal(dateToAxisPosition(dates, '2025-12-31'), null);
    assert.equal(dateToAxisPosition(dates, '2026-02-01'), null);
    assert.equal(dateToAxisPosition([], '2026-01-01'), null);
});

test('run chart shift: 6 in a row on one side of the median, 5 is not enough', () => {
    assert.equal(runChartSignals([11, 12, 11, 12, 11, 9], 10).shift, false);          // only 5 above
    const six = runChartSignals([11, 12, 11, 12, 11, 12, 9], 10);
    assert.equal(six.shift, true);
    assert.deepEqual(six.flags.map(f => f.includes('shift')), [true, true, true, true, true, true, false]);
});

test('run chart shift: a point on the median neither counts nor breaks the run', () => {
    const r = runChartSignals([11, 12, 10, 11, 12, 11, 12], 10);                     // 6 above, one on the line
    assert.equal(r.shift, true);
    assert.equal(r.flags[2].includes('shift'), false);
    assert.equal(runChartSignals([11, 12, 10, 11, 12, 11], 10).shift, false);        // 5 above plus one on the line
});

test('run chart trend: 5 points all rising or all falling, 4 is not enough', () => {
    assert.equal(runChartSignals([5, 1, 2, 3, 4, 2], 3).trend, false);                // 1,2,3,4 = 4 points
    assert.equal(runChartSignals([5, 1, 2, 3, 4, 5, 2], 3).trend, true);              // 1..5 = 5 points
    assert.equal(runChartSignals([1, 9, 8, 7, 6, 5, 9], 7).trend, true);              // falling
});

test('run chart trend: a repeated value neither counts nor breaks the trend', () => {
    assert.equal(runChartSignals([1, 2, 2, 3, 4, 9, 3], 3).trend, true);              // 1,2,(2),3,4,9 = 5 distinct
    assert.equal(runChartSignals([1, 2, 2, 3, 4, 3], 3).trend, false);                // 1,2,(2),3,4 = 4 distinct
});

test('run chart: an astronomical point is flagged, a flat series is not', () => {
    const r = runChartSignals([10, 11, 10, 12, 11, 10, 11, 60], 11);
    assert.equal(r.astronomical, true);
    assert.equal(r.flags[7].includes('astronomical'), true);
    assert.equal(runChartSignals([5, 5, 5, 5, 5, 5], 5).astronomical, false);
});

test('control chart limits: mean plus or minus 2.66 times the average moving range', () => {
    // Values 10, 12, 11, 13, 12: mean 11.6; moving ranges 2, 1, 2, 1 so average 1.5.
    const s = spcCalc([10, 12, 11, 13, 12]);
    close(s.mean, 11.6);
    close(s.avgMR, 1.5);
    close(s.ucl, 11.6 + 2.66 * 1.5);   // 15.59
    close(s.lcl, 11.6 - 2.66 * 1.5);   // 7.61
    close(s.sigma, 1.5 / 1.128);
    close(s.mrLimit, 3.27 * 1.5);
    assert.deepEqual(s.movingRanges, [null, 2, 1, 2, 1]);
});

test('control chart: floor and ceiling clamp the limits (a percentage cannot pass 0 or 100)', () => {
    const s = spcCalc([2, 0, 3, 0, 2], { floor: 0, ceiling: 100 });
    assert.equal(s.lcl, 0);
    const t = spcCalc([98, 100, 97, 100, 98], { floor: 0, ceiling: 100 });
    assert.equal(t.ucl, 100);
});

test('control chart: a point beyond a limit is flagged; limits can come from the baseline', () => {
    const base = [10, 12, 11, 13, 12];
    const s = spcCalc([...base, 20], { limitFrom: base });
    close(s.ucl, 15.59);
    assert.equal(s.flags[5].includes('ooc'), true);
    assert.equal(s.flags[0].includes('ooc'), false);
});

test('control chart (Making Data Count): 7 in a row on one side of the mean is a shift, 6 is not', () => {
    const base = [11, 9, 11, 9, 11, 9];                      // mean 10, last point below
    const six = spcCalc([...base, 11, 11, 11, 11, 11, 11], { limitFrom: base });
    assert.equal(six.flags.some(f => f.includes('run')), false);
    const seven = spcCalc([...base, 11, 11, 11, 11, 11, 11, 11], { limitFrom: base });
    assert.equal(seven.flags.filter(f => f.includes('run')).length, 7);
});

test('control chart (Making Data Count): 7 points all rising is a trend, 6 is not; a repeat breaks it', () => {
    const base = [4, 6, 4, 6, 4, 6];                         // mean 5
    const six = spcCalc([...base, 4.2, 4.4, 4.6, 4.8, 5.0, 4.0], { limitFrom: base });
    assert.equal(six.flags.some(f => f.includes('trend')), false);
    const seven = spcCalc([...base, 4.2, 4.4, 4.6, 4.8, 5.0, 5.2, 5.4], { limitFrom: base });
    assert.equal(seven.flags.filter(f => f.includes('trend')).length, 7);
    const repeat = spcCalc([...base, 4.2, 4.4, 4.6, 4.6, 4.8, 5.0, 5.2], { limitFrom: base });
    assert.equal(repeat.flags.some(f => f.includes('trend')), false);
});

test('baseline: points tagged "Baseline" after the first PDSA cycle are left out', () => {
    const pts = [];
    for (let i = 0; i < 12; i++) pts.push({ date: `2026-01-${String(i + 1).padStart(2, '0')}`, value: 38 + (i % 5), grade: 'Baseline' });
    for (let i = 0; i < 12; i++) pts.push({ date: `2026-02-${String(i + 1).padStart(2, '0')}`, value: 78 + (i % 5), grade: 'Baseline' });
    const b = chooseBaseline(pts, [{ startDate: '2026-01-20' }]);
    assert.equal(b.count, 12);
    assert.equal(b.leftOut, 12);
    assert.equal(b.lastIndex, 11);
    assert.equal(median(b.values), 39.5);   // not (42 + 78) / 2 = 60
});

test('baseline: with one point before the first PDSA cycle, only that point is used (never later ones)', () => {
    const pts = [{ date: '2026-01-01', value: 50 }, ...Array.from({ length: 17 }, (_, i) => ({ date: `2026-02-${String(i + 1).padStart(2, '0')}`, value: 80 }))];
    const b = chooseBaseline(pts, [{ startDate: '2026-01-15' }]);
    assert.equal(b.source, 'pre-pdsa');
    assert.deepEqual(b.values, [50]);
    assert.equal(b.weak, true);
    const none = chooseBaseline(pts, [{ startDate: '2025-12-01' }]);
    assert.equal(none.afterChange, true);
});

test('control chart: two of three points beyond two sigma on the same side', () => {
    const base = [9, 11, 9, 11, 9, 11];                      // mean 10, average moving range 2, sigma about 1.77
    const s = spcCalc([...base, 14, 10, 14], { limitFrom: base });
    assert.equal(s.flags[6].includes('twoOfThree'), true);
    assert.equal(s.flags[8].includes('twoOfThree'), true);
    assert.equal(s.flags[7].includes('twoOfThree'), false);
});

test('control chart: a flat series raises nothing', () => {
    const s = spcCalc([5, 5, 5, 5, 5, 5, 5, 5, 5]);
    assert.equal(s.avgMR, 0);
    assert.equal(s.flags.every(f => f.length === 0), true);
});

test('histogram: every value lands in a bin', () => {
    const bins = histogramBins([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 3);
    assert.equal(bins.length, 3);
    assert.equal(bins.reduce((a, b) => a + b.count, 0), 10);
    assert.deepEqual(histogramBins([4, 4, 4]), [{ low: 4, high: 4, count: 3 }]);
    assert.deepEqual(histogramBins([]), []);
});

test('pareto: largest first, cumulative percentage ends at 100', () => {
    const p = paretoData([
        { category: 'Delay', value: 2 }, { category: 'Stock', value: 5 }, { category: 'Delay', value: 1 }, { note: 'Other', value: 'x' }
    ]);
    assert.deepEqual(p.categories, ['Stock', 'Delay', 'Other']);
    assert.deepEqual(p.values, [5, 3, 1]);       // a row with no number counts as 1
    assert.equal(p.total, 9);
    close(p.cumulative[0], 500 / 9);
    close(p.cumulative[2], 100);
});

test('a PDSA decision is the one picked, and is only guessed from plain wording', () => {
    assert.equal(pdsaDecision({ actDecision: 'abandoned', act: 'Adopt the trolley instead' }), 'abandoned');
    assert.equal(pdsaDecision({ act: 'Adopt. Checks added to the daily list.' }), 'adopted');
    assert.equal(pdsaDecision({ act: 'We will not adopt this.' }), '');
    assert.equal(pdsaDecision({ act: 'Abandon teaching, adapt the card.' }), '');
    assert.equal(pdsaDecision(null), '');
});

test('a change in a percentage is given in percentage points', () => {
    assert.equal(medianChange(40, 78, '%'), '+38 percentage points');
    assert.equal(medianChange(94, 44, 'minutes'), '−50 minutes (−53%)');
    assert.equal(medianChange(0, 3, ''), '+3');
    assert.equal(medianChange(5, 5, '%'), 'no change');
    assert.equal(medianChange(5, null, '%'), '');
});

test('survey answers are counted, and written answers are left as writing', () => {
    const rows = [['4', 'Yes', 'Long comment one'], ['5', 'Yes', 'Long comment two'], ['5', 'No', '']].map(([a, b, c]) => ({ Timestamp: 'x', Score: a, Used: b, Why: c }));
    const [score, used, why] = summariseSurvey({ questions: ['Timestamp', 'Score', 'Used', 'Why'], responses: rows });
    assert.deepEqual([score.kind, score.median, score.min, score.max], ['numbers', 5, 4, 5]);
    assert.deepEqual(used.counts, [{ answer: 'Yes', n: 2 }, { answer: 'No', n: 1 }]);
    assert.deepEqual([why.kind, why.answered, why.total], ['text', 2, 3]);
});

test('slide text shrinks to fit, and is only ever cut at a word', () => {
    const long = 'Patients wait too long for antibiotics in the department. '.repeat(60).trim();
    const f = fitText(long, 4, 2, 12, 8);
    assert.equal(f.cut, true);
    assert.ok(textHeight(f.text, 3.8, 8) <= 1.9);
    assert.ok(long.startsWith(f.text.replace(/ …$/, '')) && /[a-z.] …$/.test(f.text));
    assert.deepEqual(fitText('Short', 4, 2, 12, 8), { text: 'Short', fontSize: 12, cut: false });
    assert.equal(cutAtWord('one two three', 9), 'one two …');
    const pages = paginateRows(Array.from({ length: 30 }, (_, i) => [`Row ${i}`, long.slice(0, 200)]), [2, 7], 9, 4);
    assert.ok(pages.length > 1);
    assert.equal(pages.flatMap(p => p.rows).length, 30);
    pages.forEach(p => assert.ok(p.heights.reduce((a, b) => a + b, 0) <= 4.001));
});

test('a review request waits until the supervisor next replies, whatever their clock says', async () => {
    const { reviewRequest, isoAfter } = await import('../../project-metrics.js');
    const at = '2026-12-24T10:00:00.000Z';
    const p = (assessment, r = { at, note: 'n' }) => reviewRequest({ reviewRequest: r, assessment });
    assert.equal(reviewRequest({}), null);
    assert.equal(p({}, { at: '', note: '' }), null);
    assert.equal(p({}, 'odd'), null);
    assert.equal(p({}).waiting, true);
    assert.equal(p({ lastSupervisorActivityAt: '2026-12-24T09:59:00.000Z' }).waiting, true);
    assert.equal(p({ lastSupervisorActivityAt: '2026-12-24T10:01:00.000Z' }).waiting, false);
    assert.equal(p({ signedOff: true }).waiting, false);
    // A reply from a device whose clock is behind still counts as later.
    const future = new Date(Date.now() + 600000).toISOString();
    assert.ok(isoAfter(future) > future);
    assert.ok(isoAfter('') <= new Date().toISOString());
});

test('paste: repeats within one paste are kept, the same file twice adds nothing', () => {
    const file = [{ date: '2026-01-01', value: 30 }, { date: '2026-01-01', value: 30 }, { date: '2026-01-02', value: 40 }];
    assert.equal(newRowsOnly(file, []).length, 3);
    assert.equal(newRowsOnly(file, file).length, 0);
    assert.deepEqual(newRowsOnly(file, [{ date: '2026-01-01', value: '30' }]), [file[1], file[2]]);
});
