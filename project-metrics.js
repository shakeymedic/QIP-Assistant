import { QI, AIM_PLACEHOLDER } from "./qi-constants.js";
// project-metrics.js
//
// Pure, DOM-free calculations shared by the trainee dashboard, the QIP Lead /
// Supervisor overviews and the charts, so every screen reports the same
// readiness %, the same baseline median and parses dates the same way.

// Primary/first measure's data points — what readiness scoring and reports
// assess, regardless of which measure tab is open in the Data view.
export function primaryChartData(d) {
    if (!d) return [];
    if (Array.isArray(d.measures) && d.measures[0] && Array.isArray(d.measures[0].chartData)) {
        return d.measures[0].chartData;
    }
    return Array.isArray(d.chartData) ? d.chartData : [];
}

export function computeReadiness(d) {
    d = d || {};
    const c = d.checklist || {};
    const pdsa = Array.isArray(d.pdsa) ? d.pdsa : [];
    const isHigher = d.meta?.trainingStage === 'higher';
    const criteria = [
        { label: 'Clear Problem Statement', met: !!c.problem_desc },
        { label: 'SMART Aim', met: !!c.aim && !AIM_PLACEHOLDER.test(c.aim) },
        { label: 'Outcome, process and balancing measures', met: !!(c.outcome_measure && c.process_measure && c.balance_measure) },
        { label: 'Driver Diagram', met: (d.drivers?.primary?.length > 0) },
        { label: isHigher ? `${QI.PDSA_TYPICAL}+ PDSA cycles (iterative testing)` : '1+ PDSA cycle', met: isHigher ? pdsa.length >= QI.PDSA_TYPICAL : pdsa.length >= 1 },
        { label: `Run chart with ${QI.BASELINE_MIN}+ points and an interpretation`, met: (primaryChartData(d).length >= QI.BASELINE_MIN && !!c.results_analysis) },
        { label: 'Learning Reflections', met: !!c.learning_points },
        { label: 'Sustainability Plan', met: !!c.sustainability },
        { label: 'QI Team Defined', met: (d.teamMembers?.length >= 1) },
        { label: 'Stakeholder Map Completed', met: (d.stakeholders?.length >= 1) },
        { label: 'Project Timeline Populated', met: (d.gantt?.length >= 1 || d.timeline?.length >= 1) },
        { label: 'Supervisor Signed Off', met: !!(d.assessment?.signedOff && d.assessment?.signedOffBy) }
    ];
    const metCount = criteria.filter(cr => cr.met).length;
    return { criteria, metCount, total: criteria.length, percent: Math.round((metCount / criteria.length) * 100), isHigher };
}

// The decision on a PDSA cycle: the one the trainee picked. Only when none was
// picked is it read from the Act text, and then only if one word appears, so
// "do not adopt, abandon" is left undecided rather than guessed.
export const PDSA_DECISION_LABELS = { adopted: 'Adopted', adapted: 'Adapted', abandoned: 'Abandoned', ongoing: 'Ongoing' };
export function pdsaDecision(p) {
    const picked = String(p?.actDecision || '').toLowerCase().trim();
    if (picked) return ({ adopt: 'adopted', adapt: 'adapted', abandon: 'abandoned' })[picked] || picked;
    const act = String(p?.act || '').toLowerCase();
    const found = [['adopted', /\badopt/], ['adapted', /\badapt/], ['abandoned', /\babandon/]].filter(([, re]) => re.test(act));
    return found.length === 1 && !/\b(not|don['’]t|won['’]t|never)\s+(be\s+)?(adopt|adapt|abandon)/.test(act) ? found[0][0] : '';
}

// Every data point across every measure, for "how much data does this project have".
export function allMeasurePoints(d) {
    if (!d) return [];
    if (Array.isArray(d.measures) && d.measures.length) {
        return d.measures.reduce((acc, m) => acc.concat(Array.isArray(m.chartData) ? m.chartData : []), []);
    }
    return Array.isArray(d.chartData) ? d.chartData : [];
}

// Most recent sign of activity: last save, else newest data point / PDSA / log, else creation.
// A trainee's request for a review is held in reviewRequest ({ at, note }), which
// only the trainee writes. It is waiting until the supervisor next saves comments
// or a sign-off. Returns null when nobody has asked, or it was withdrawn.
export function reviewRequest(d) {
    const r = d && d.reviewRequest;
    if (!r || typeof r !== 'object' || typeof r.at !== 'string' || !r.at) return null;
    const a = d.assessment || {};
    return { at: r.at, note: typeof r.note === 'string' ? r.note : '', waiting: !a.signedOff && r.at > (a.lastSupervisorActivityAt || '') };
}

// The time now, but always later than `other`: two people's clocks can differ
// by minutes, and the order of the request and the reply must still hold.
export function isoAfter(other) {
    const t = new Date(other || 0).getTime() || 0;
    return new Date(Math.max(Date.now(), t + 1)).toISOString();
}

export function lastActivityDate(d) {
    if (!d) return null;
    const candidates = [d.meta?.updated];
    allMeasurePoints(d).forEach(p => candidates.push(p && p.date));
    (d.pdsa || []).forEach(p => candidates.push(p && (p.startDate || p.start)));
    (d.leadershipLogs || []).forEach(l => candidates.push(l && l.date));
    candidates.push(d.meta?.created);
    let best = null;
    candidates.forEach(v => {
        const t = v ? new Date(v).getTime() : NaN;
        if (!isNaN(t) && t <= Date.now() + 86400000 && (best === null || t > best)) best = t;
    });
    return best === null ? null : new Date(best);
}

export function median(values) {
    const v = (values || []).map(Number).filter(x => !isNaN(x)).sort((a, b) => a - b);
    if (!v.length) return null;
    const mid = Math.floor(v.length / 2);
    return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
}

// Chooses the run-chart baseline, in order of preference:
//  1. points tagged with the earliest Phase (e.g. "Baseline") when phases are used,
//  2. points dated before the first PDSA cycle started,
//  3. the classic convention of the first 12 points.
// `points` must already be sorted chronologically. Returns { values, count, source }.
export function chooseBaseline(points, pdsa) {
    // Indices refer to `points` as given, so a chart can tell where the
    // baseline ends (lastIndex).
    const pts = (points || []).map((p, i) => ({ p, i }))
        .filter(({ p }) => p && p.value !== null && p.value !== undefined && p.value !== '' && !isNaN(Number(p.value)));
    if (!pts.length) return { values: [], count: 0, source: 'none', lastIndex: -1 };
    const starts = (pdsa || []).map(p => p && (p.startDate || p.start)).filter(Boolean).sort();
    const firstStart = starts[0] || null;
    const pack = (list, extra) => ({
        values: list.map(({ p }) => Number(p.value)), count: list.length,
        lastIndex: list.length ? list[list.length - 1].i : -1,
        lastDate: list.length ? list[list.length - 1].p.date : '', ...extra
    });

    if (pts.some(({ p }) => p.grade)) {
        const earliest = {};
        pts.forEach(({ p }) => {
            const g = p.grade || 'Ungraded';
            const t = new Date(p.date).getTime() || 0;
            if (!(g in earliest) || t < earliest[g]) earliest[g] = t;
        });
        const first = Object.keys(earliest).sort((a, b) => earliest[a] - earliest[b])[0];
        let list = pts.filter(({ p }) => (p.grade || 'Ungraded') === first);
        // A baseline is what came before the first change. The phase box
        // carries the last phase forward, so points after the first PDSA cycle
        // can still say "Baseline"; they are left out (25 Dec 2026 review, C2).
        let leftOut = 0, afterChange = false;
        if (firstStart) {
            const pre = list.filter(({ p }) => String(p.date) < firstStart);
            // None at all: the label cannot make these a "before" (26 Dec 2026
            // review, F06). They are still used, and said to be from after it.
            afterChange = !pre.length;
            if (pre.length && pre.length < list.length) { leftOut = list.length - pre.length; list = pre; }
        }
        return pack(list, { source: 'phase', phase: first, leftOut, afterChange, weak: afterChange || list.length < QI.BASELINE_MIN });
    }

    if (firstStart) {
        // Only the points before the first change, however few: mixing in
        // later points can hide the very change being tested (C3).
        const before = pts.filter(({ p }) => String(p.date) < firstStart);
        if (before.length) return pack(before, { source: 'pre-pdsa', weak: before.length < QI.BASELINE_MIN });
        // No point before the first change at all: the first points are all
        // that can be used, and the label says so.
        const list = pts.slice(0, Math.min(QI.BASELINE_TARGET, pts.length));
        return pack(list, { source: 'first-points', afterChange: true, weak: true });
    }

    const list = pts.slice(0, Math.min(QI.BASELINE_TARGET, pts.length));
    return pack(list, { source: 'first-points', weak: list.length < QI.BASELINE_MIN });
}

export function baselineMedian(points, pdsa) {
    return median(chooseBaseline(points, pdsa).values);
}

// Parses the date formats clinicians actually paste in from Excel/EPR exports
// and returns an ISO yyyy-mm-dd string, or null. Slash/dot dates are read as
// UK day-first (dd/mm/yyyy) unless the first number can only be a month.
export function normaliseDateInput(raw) {
    if (raw === null || raw === undefined) return null;
    let s = String(raw).trim().replace(/^"|"$/g, '');
    if (!s) return null;
    const pad = n => String(n).padStart(2, '0');
    const valid = (y, m, d) => {
        const dt = new Date(Date.UTC(y, m - 1, d));
        return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
    };
    let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T\s].*)?$/);
    if (m) {
        const y = +m[1], mo = +m[2], d = +m[3];
        return valid(y, mo, d) ? `${y}-${pad(mo)}-${pad(d)}` : null;
    }
    m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})(?:\s.*)?$/);
    if (m) {
        let a = +m[1], b = +m[2], y = +m[3];
        if (y < 100) y += 2000;
        let day = a, mo = b;
        if (a <= 12 && b > 12) { day = b; mo = a; }
        return valid(y, mo, day) ? `${y}-${pad(mo)}-${pad(day)}` : null;
    }
    // Excel serial date number (days since 1899-12-30)
    if (/^\d{5}(\.\d+)?$/.test(s)) {
        const n = Math.floor(parseFloat(s));
        if (n > 20000 && n < 80000) {
            const dt = new Date(Date.UTC(1899, 11, 30) + n * 86400000);
            return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
        }
    }
    // Written dates such as "5 Oct 2025", "5-Oct-25" or "Oct 5, 2025"
    const months = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
    const monthNum = (name) => months[String(name).slice(0, 3).toLowerCase()] || null;
    const fullYear = (y) => (+y < 100 ? +y + 2000 : +y);
    m = s.match(/^(\d{1,2})(?:st|nd|rd|th)?[\s-]+([A-Za-z]{3,9})\.?,?[\s-]+(\d{2,4})$/);
    if (m && monthNum(m[2])) {
        const y = fullYear(m[3]), mo = monthNum(m[2]), d = +m[1];
        return valid(y, mo, d) ? `${y}-${pad(mo)}-${pad(d)}` : null;
    }
    m = s.match(/^([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{2,4})$/);
    if (m && monthNum(m[1])) {
        const y = fullYear(m[3]), mo = monthNum(m[1]), d = +m[2];
        return valid(y, mo, d) ? `${y}-${pad(mo)}-${pad(d)}` : null;
    }
    return null;
}

// Parses a number the way people type it in the UK: tolerates "85%", "1,234",
// "12.5s" and surrounding whitespace. Returns NaN when there is no number.
// opts.percent: the measure is a percentage, so "7/10" means 7 of 10, that is
// 70 (it used to be read as 7, a false dip on the chart).
export function parseNumericInput(raw, opts = {}) {
    if (raw === null || raw === undefined) return NaN;
    // Too big to store ("1e309" reads as Infinity) counts as unreadable.
    const finite = n => Number.isFinite(n) ? n : NaN;
    const s = String(raw).trim().replace(/^"|"$/g, '').replace(/,(?=\d{3}(\D|$))/g, '');
    if (opts.percent) {
        const f = s.match(/^(\d*\.?\d+)\s*\/\s*(\d*\.?\d+)$/);
        if (f) { const d = parseFloat(f[2]); return d > 0 ? finite(Math.round(1000 * parseFloat(f[1]) / d) / 10) : NaN; }
    }
    // A number optionally followed by a unit ("85%", "12.5s", "7/10"). Anything
    // else after it (e.g. the decimal comma in "1,05") makes it unreadable
    // rather than silently taking the first part.
    const m = s.match(/^([-+]?\d*\.?\d+(?:e[-+]?\d+)?)\s*(%|[a-z]+\.?|\/\s*\d+)?\s*$/i);
    return m ? finite(parseFloat(m[1])) : NaN;
}

// Splits one CSV/TSV line, honouring quoted fields ("a, b" stays one cell).
export function splitDelimitedLine(line, delim) {
    const out = [];
    let cur = '', q = false;
    for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') {
            if (q && line[i + 1] === '"') { cur += '"'; i++; } else q = !q;
        } else if (ch === delim && !q) { out.push(cur); cur = ''; }
        else cur += ch;
    }
    out.push(cur);
    return out.map(c => c.trim());
}

// Splits text into its rows. A line break inside a quoted cell (a note typed
// over two lines) belongs to the cell. Quotes only count at the start of a
// cell, so an inch mark is just a character, and if one is never closed the
// text is split at every line break instead of losing the rows after it.
function splitRecords(text, delim) {
    const out = [];
    let cur = '', quoted = false, cellStart = true;
    for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (quoted) {
            cur += ch;
            if (ch === '"') { if (text[i + 1] === '"') cur += text[++i]; else quoted = false; }
        } else if (ch === '\n') { out.push(cur); cur = ''; cellStart = true; }
        else {
            cur += ch;
            if (ch === '"' && cellStart) quoted = true;
            if (ch === delim) cellStart = true; else if (ch !== ' ') cellStart = false;
        }
    }
    out.push(cur);
    return quoted ? text.split('\n') : out;
}

// Turns pasted spreadsheet text or a CSV file into data points. Detects the
// delimiter (tab/comma/semicolon), an optional header row, and which columns
// hold the date, value, phase and note. Returns { rows, errors, columns }.
export function parseTabularData(text, opts = {}) {
    const clean = String(text || '').replace(/\r\n?/g, '\n').replace(/^\s*\n/, '');
    if (!clean.trim()) return { rows: [], errors: [], columns: null };
    const first = clean.split('\n')[0];
    const delim = first.includes('\t') ? '\t' : (first.split(';').length > first.split(',').length ? ';' : ',');
    const lines = splitRecords(clean, delim).filter(l => l.trim() !== '');
    const table = lines.map(l => splitDelimitedLine(l, delim));

    const head = table[0].map(h => h.toLowerCase());
    // An impossible date (31/02/2026) is a row to report, not a heading.
    const looksLikeHeader = normaliseDateInput(table[0][0]) === null && isNaN(parseNumericInput(table[0][1])) && !/^\d{1,4}[/.-]\d{1,2}[/.-]\d/.test(table[0][0]);
    const find = (re, skip) => head.findIndex((h, i) => re.test(h) && !(skip && skip(h, i)));
    let cols = { date: 0, value: 1, grade: 2, note: 3 };
    let nameIdx = -1; // a column naming the measure, as in the app's own export
    if (looksLikeHeader) {
        // A column headed exactly "Date" wins. A length of time, such as
        // "Time (minutes)", is only the date if there is nothing better.
        const dateRe = /date|time|day|week|month|arrival/;
        const lengthRe = /duration|\b(min|minute|sec|second|hr|hour)s?\b/;
        let dateIdx = find(/^date$/);
        if (dateIdx < 0) dateIdx = find(dateRe, h => lengthRe.test(h) && !/date/.test(h));
        if (dateIdx < 0) dateIdx = find(dateRe);
        // A column headed exactly "Value" wins, and a "Measure" column beside
        // it is then the measure's name (it used to be read as the value).
        let valueIdx = find(/^values?$/);
        if (valueIdx >= 0) nameIdx = find(/^measure( name)?$/);
        else valueIdx = find(/value|result|score|count|%|percent|minutes|seconds|duration|rate|number|measure/, (h, i) => i === dateIdx);
        const gradeIdx = find(/phase|cycle|grade|stage|context|period|pdsa/);
        const noteIdx = find(/note|comment|context|detail|id|label|description/);
        cols = {
            date: dateIdx >= 0 ? dateIdx : 0,
            value: valueIdx >= 0 ? valueIdx : (dateIdx === 1 ? 0 : 1),
            grade: gradeIdx,
            note: noteIdx >= 0 && noteIdx !== gradeIdx ? noteIdx : -1
        };
        // An unnamed or unknown third column is read as the phase, but not one
        // that says it is a number of patients, or one already in use.
        const sizeRe = /\bsize\b|\b(number|no\.?) of\b|\bcount\b|\btotal\b|\bdenominator\b|\bpatients\b|^n$/;
        if (cols.grade < 0 && !head.some(h => /note|comment/.test(h)) && table[0].length >= 3 && !sizeRe.test(head[2]) && cols.date !== 2 && cols.value !== 2) cols.grade = 2;
    }
    const names = nameIdx < 0 ? [] : [...new Set(table.slice(1).map(cells => cells[nameIdx]).filter(Boolean))];
    if (names.length > 1) {
        return { rows: [], errors: [`This file holds ${names.length} measures (${names.join(', ')}). Keep only the rows for one of them, open that measure here, then import again.`], columns: cols, hasHeader: true, delimiter: delim };
    }
    const rows = [], errors = [];
    table.slice(looksLikeHeader ? 1 : 0).forEach((cells, i) => {
        const lineNo = i + (looksLikeHeader ? 2 : 1);
        const date = normaliseDateInput(cells[cols.date]);
        const value = parseNumericInput(cells[cols.value], opts);
        if (cells.every(c => !c)) return; // a blank row
        if (!date && isNaN(value)) { errors.push(`Line ${lineNo}: couldn't read the date "${cells[cols.date] || ''}" or the value "${cells[cols.value] || ''}"`); return; }
        if (!date) { errors.push(`Line ${lineNo}: couldn't read the date "${cells[cols.date] || ''}"`); return; }
        if (isNaN(value)) { errors.push(`Line ${lineNo}: couldn't read the value "${cells[cols.value] || ''}"`); return; }
        rows.push({
            date, value,
            grade: cols.grade >= 0 ? (cells[cols.grade] || '') : '',
            note: cols.note >= 0 ? (cells[cols.note] || '') : ''
        });
    });
    return { rows, errors, columns: cols, hasHeader: looksLikeHeader, delimiter: delim };
}

// ── Chart helpers ────────────────────────────────────────────────────────────

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// "2025-10-05" → "5 Oct 2025" (or "5 Oct 25" with short=true). Anything that
// isn't an ISO date is returned unchanged so nothing is ever hidden.
// Today's date where the user is, as YYYY-MM-DD. (toISOString() gives the UTC
// date, which is yesterday between midnight and 1 am in British Summer Time.)
// Which rows of a paste or import are new. The same file pasted twice adds
// nothing, but two patients with the same value on the same day are two points:
// each row uses up one matching point already in the data, and any beyond that
// number are added (25 Dec 2026 recheck: repeats used to be dropped, which
// moved the median of patient-level data).
export function newRowsOnly(rows, existing) {
    const key = r => `${r.date}|${Number(r.value)}`;
    const left = {};
    (existing || []).forEach(p => { left[key(p)] = (left[key(p)] || 0) + 1; });
    return (rows || []).filter(r => {
        if (!left[key(r)]) return true;
        left[key(r)]--;
        return false;
    });
}

export function todayLocalIso(now = new Date()) {
    const p = n => String(n).padStart(2, '0');
    return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

export function formatUkDate(iso, short = false) {
    const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    // Anything that is not a date gives '' (never the raw text: it can come from a
    // stored project and must never reach the page as HTML).
    if (!m) return '';
    const y = short ? m[1].slice(2) : m[1];
    return `${+m[3]} ${MONTHS_SHORT[+m[2] - 1]} ${y}`;
}

// Tidy number for labels: at most `dp` decimals, no trailing zeros.
export function formatValue(v, dp = 1) {
    if (v === null || v === undefined || isNaN(v)) return '–';
    return String(Number(Number(v).toFixed(dp)));
}

// The change between two medians, in words. For a percentage measure 40 to 78
// is a rise of 38 percentage points; calling it "+95%" misleads. Other units
// get the difference in that unit and the relative change.
export function medianChange(before, after, unit) {
    if (before === null || after === null || before === undefined || after === undefined || isNaN(before) || isNaN(after)) return '';
    const diff = after - before, sign = diff > 0 ? '+' : diff < 0 ? '−' : '';
    if (!diff) return 'no change';
    const size = formatValue(Math.abs(diff));
    if (unit === '%') return `${sign}${size} percentage point${size === '1' ? '' : 's'}`;
    const rel = before ? ` (${sign}${Math.round(Math.abs(diff / before) * 100)}%)` : '';
    return `${sign}${withUnit(Math.abs(diff), unit)}${rel}`;
}

// What each survey question got back: a count for each option when there are
// few different answers, the median and range for numbers, otherwise how many
// people wrote something. `kind` is 'choices', 'numbers', 'text' or 'empty'.
export function summariseSurvey(survey) {
    const rows = Array.isArray(survey?.responses) ? survey.responses : [];
    const questions = Array.isArray(survey?.questions) && survey.questions.length ? survey.questions : Object.keys(rows[0] || {});
    // A form's own time stamp is not a question anyone answered.
    return questions.filter(q => !/^timestamp$/i.test(q)).map(question => {
        const answers = rows.map(r => String(r?.[question] ?? '').trim()).filter(Boolean);
        const base = { question, answered: answers.length, total: rows.length };
        if (!answers.length) return { ...base, kind: 'empty' };
        const counts = new Map();
        answers.forEach(a => counts.set(a, (counts.get(a) || 0) + 1));
        const numeric = answers.every(a => /^-?\d+(\.\d+)?$/.test(a));
        const byAnswer = [...counts].map(([answer, n]) => ({ answer, n }));
        const few = counts.size <= 10 && (answers.length < 3 || counts.size < answers.length);
        if (numeric) {
            const values = answers.map(Number);
            return { ...base, kind: 'numbers', median: median(values), min: Math.min(...values), max: Math.max(...values), counts: few ? byAnswer.sort((a, b) => a.answer - b.answer) : [] };
        }
        if (few && answers.length > 2 && !answers.some(a => a.length > 60)) return { ...base, kind: 'choices', counts: byAnswer.sort((a, b) => b.n - a.n) };
        return { ...base, kind: 'text' };
    });
}

// Appends a unit to a value for labels: 90 + "%" → "90%", 245 + "seconds" → "245 seconds".
export function withUnit(v, unit, dp = 1) {
    const s = typeof v === 'number' ? formatValue(v, dp) : String(v);
    if (!unit) return s;
    return unit === '%' ? s + '%' : `${s} ${unit}`;
}

// Where a date falls on a category (one-slot-per-point) x-axis, as a
// fractional index: exactly on a point → that index; between two points →
// proportionally between them. Returns null outside the plotted date range,
// so an annotation is never drawn at a made-up position.
export function dateToAxisPosition(sortedDates, date) {
    const t = new Date(date).getTime();
    if (!sortedDates.length || isNaN(t)) return null;
    const ts = sortedDates.map(d => new Date(d).getTime());
    if (t < ts[0] || t > ts[ts.length - 1]) return null;
    for (let i = 0; i < ts.length; i++) {
        if (t === ts[i]) return i;
        if (i < ts.length - 1 && t > ts[i] && t < ts[i + 1]) {
            return i + (t - ts[i]) / (ts[i + 1] - ts[i]);
        }
    }
    return ts.length - 1;
}

// Run chart rules as taught by IHI and RCEM's QI guide (Perla, Provost and
// Murray 2011). NHS England's QSIR and Making Data Count material use 7 points
// for a shift and a trend; Learn says so.
//  - shift: 6+ consecutive points all above or all below the median
//    (points exactly on the median neither count nor break the run);
//  - trend: 5+ consecutive points all going up or all going down
//    (a repeated value neither counts nor breaks the trend);
//  - astronomical: an obviously different value. This is a judgement call;
//    we flag values beyond 3 × IQR from the quartiles as a prompt to look.
// Returns per-point flags plus which rules fired.
export function runChartSignals(values, med) {
    const n = values.length;
    const flags = values.map(() => new Set());

    if (n >= 4) {
        const sorted = [...values].sort((a, b) => a - b);
        const q = (p) => {
            const pos = (sorted.length - 1) * p, lo = Math.floor(pos), hi = Math.ceil(pos);
            return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
        };
        const q1 = q(0.25), q3 = q(0.75), iqr = q3 - q1;
        if (iqr > 0) values.forEach((v, i) => { if (v < q1 - 3 * iqr || v > q3 + 3 * iqr) flags[i].add('astronomical'); });
    }

    if (med !== null && med !== undefined) {
        let side = 0, run = [];
        const closeRun = () => { if (run.length >= 6) run.forEach(i => flags[i].add('shift')); };
        values.forEach((v, i) => {
            const s = v > med ? 1 : v < med ? -1 : 0;
            if (s === 0) return;
            if (s === side) run.push(i);
            else { closeRun(); side = s; run = [i]; }
        });
        closeRun();
    }

    // Trend: a repeated value neither counts nor breaks it, so count the
    // distinct steps in one direction.
    let start = 0, dir = 0, distinct = 1;
    const closeTrend = (end) => { if (distinct >= 5) for (let k = start; k <= end; k++) flags[k].add('trend'); };
    for (let i = 1; i < n; i++) {
        const d = Math.sign(values[i] - values[i - 1]);
        if (d === 0) continue;
        if (dir === 0 || d === dir) { dir = d; distinct++; continue; }
        closeTrend(i - 1);
        let s = i - 1;
        while (s > 0 && values[s - 1] === values[s]) s--;
        start = s; dir = d; distinct = 2;
    }
    closeTrend(n - 1);

    const out = flags.map(s => [...s]);
    return {
        flags: out,
        shift: out.some(f => f.includes('shift')),
        trend: out.some(f => f.includes('trend')),
        astronomical: out.some(f => f.includes('astronomical'))
    };
}

// XmR (individuals) chart limits and the special-cause tests of NHS England's
// "Making Data Count": a point outside the limits, a shift (QI.SPC_RUN points
// on one side of the mean), a trend (QI.SPC_TREND points all rising or all
// falling), two of three points near a limit; plus the moving-range test
// (Wheeler), shown as "an unusually big jump". Limits come from all the
// points supplied, or from opts.limitFrom.
// opts.limitFrom: values the mean and limits are computed from (e.g. the
// baseline), so later points are judged against the process as it was.
export function spcCalc(values, opts = {}) {
    const n = values.length;
    const basis = Array.isArray(opts.limitFrom) && opts.limitFrom.length >= 2 ? opts.limitFrom : values;
    const mean = basis.reduce((a, b) => a + b, 0) / basis.length;
    const basisMrs = basis.slice(1).map((v, i) => Math.abs(v - basis[i]));
    const avgMR = basisMrs.length ? basisMrs.reduce((a, b) => a + b, 0) / basisMrs.length : 0;
    const mrs = values.slice(1).map((v, i) => Math.abs(v - values[i]));
    let ucl = mean + 2.66 * avgMR;
    let lcl = mean - 2.66 * avgMR;
    if (opts.floor !== undefined && opts.floor !== null) lcl = Math.max(opts.floor, lcl);
    if (opts.ceiling !== undefined && opts.ceiling !== null) ucl = Math.min(opts.ceiling, ucl);
    const sigma = avgMR / 1.128;
    const flags = values.map(() => []);
    const add = (i, f) => { if (!flags[i].includes(f)) flags[i].push(f); };

    values.forEach((v, i) => { if (avgMR > 0 && (v > ucl || v < lcl)) add(i, 'ooc'); });

    let side = 0, run = [];
    const closeRun = () => { if (run.length >= QI.SPC_RUN) run.forEach(i => add(i, 'run')); };
    values.forEach((v, i) => {
        const s = v > mean ? 1 : v < mean ? -1 : 0;
        if (s === 0) { closeRun(); side = 0; run = []; return; }
        if (s === side) run.push(i);
        else { closeRun(); side = s; run = [i]; }
    });
    closeRun();

    // Trend: every step in one direction (a repeated value ends it, as in MDC).
    let tStart = 0;
    const closeTrendSpc = (end) => { if (end - tStart + 1 >= QI.SPC_TREND) for (let k = tStart; k <= end; k++) add(k, 'trend'); };
    for (let i = 1; i < n; i++) {
        const d = Math.sign(values[i] - values[i - 1]);
        const prev = i >= 2 ? Math.sign(values[i - 1] - values[i - 2]) : d;
        if (d === 0 || (i >= 2 && d !== prev)) { closeTrendSpc(i - 1); tStart = d === 0 ? i : i - 1; }
    }
    closeTrendSpc(n - 1);

    if (sigma > 0) {
        for (let i = 0; i + 2 < n; i++) {
            const w = [i, i + 1, i + 2];
            const up = w.filter(k => values[k] > mean + 2 * sigma);
            const down = w.filter(k => values[k] < mean - 2 * sigma);
            if (up.length >= 2) up.forEach(k => add(k, 'twoOfThree'));
            if (down.length >= 2) down.forEach(k => add(k, 'twoOfThree'));
        }
    }

    const mrLimit = 3.27 * avgMR;
    const movingRanges = [null, ...mrs];
    movingRanges.forEach((r, i) => { if (r !== null && avgMR > 0 && r > mrLimit) add(i, 'movingRange'); });

    return { mean, avgMR, ucl, lcl, sigma, flags, movingRanges, mrLimit };
}

// Histogram bins with tidy edges. Returns [{ low, high, count }].
export function histogramBins(values, binCount) {
    const v = values.filter(x => !isNaN(x));
    if (!v.length) return [];
    const min = Math.min(...v), max = Math.max(...v);
    const k = binCount || Math.max(3, Math.min(10, Math.ceil(Math.log2(v.length) + 1)));
    if (min === max) return [{ low: min, high: max, count: v.length }];
    const step = (max - min) / k;
    const bins = Array.from({ length: k }, (_, i) => ({ low: min + i * step, high: min + (i + 1) * step, count: 0 }));
    v.forEach(x => {
        let i = Math.floor((x - min) / step);
        if (i >= k) i = k - 1;
        bins[i].count++;
    });
    return bins;
}

// Pareto: one bar per category, largest first, with cumulative %.
// Category comes from the point's category or note; the value is the count
// for that row (blank/invalid values count as 1).
export function paretoData(points) {
    const totals = {};
    (points || []).forEach(p => {
        const cat = String(p.category || p.note || '').trim();
        if (!cat) return;
        const v = Number(p.value);
        totals[cat] = (totals[cat] || 0) + (isNaN(v) ? 1 : v);
    });
    const cats = Object.keys(totals).sort((a, b) => totals[b] - totals[a] || a.localeCompare(b));
    const values = cats.map(c => totals[c]);
    const total = values.reduce((a, b) => a + b, 0);
    let cum = 0;
    const cumulative = values.map(v => { cum += v; return total ? (cum / total) * 100 : 0; });
    return { categories: cats, values, cumulative, total };
}
