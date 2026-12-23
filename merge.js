// Combines two people's (or two devices') changes to the same project.
// `base` is what the database last held, `mine` is what is on this screen and
// `theirs` is what arrived from elsewhere. Whatever only one side changed is
// taken from that side; if both changed the very same box, this screen wins and
// `conflict` says so. No browser needed, so it is covered by tests/unit.
const same = (a, b) => stable(a) === stable(b);
function stable(v) {
    if (Array.isArray(v)) return '[' + v.map(x => stable(x) ?? 'null').join(',') + ']';
    if (v && typeof v === 'object') return '{' + Object.keys(v).sort().filter(k => v[k] !== undefined).map(k => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}';
    return JSON.stringify(v);
}
const isMap = v => !!v && typeof v === 'object' && !Array.isArray(v);
const copy = v => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
function hasIds(list) {
    const ids = list.map(x => (isMap(x) && x.id !== undefined && x.id !== '' ? String(x.id) : null));
    return ids.every(Boolean) && new Set(ids).size === ids.length;
}

export function mergeChanges(base, mine, theirs) {
    const notes = { conflict: false, removed: false };
    const value = merge(base, mine, theirs, notes, '');
    return { value, ...notes };
}

function merge(base, mine, theirs, notes, path) {
    if (same(mine, theirs) || same(theirs, base)) return copy(mine);
    if (same(mine, base)) {
        if (theirs === undefined || (Array.isArray(mine) && Array.isArray(theirs) && theirs.length < mine.length)) notes.removed = true;
        return copy(theirs);
    }
    if (isMap(mine) && isMap(theirs)) {
        const b = isMap(base) ? base : {};
        const out = {};
        new Set([...Object.keys(mine), ...Object.keys(theirs)]).forEach(k => {
            const v = merge(b[k], mine[k], theirs[k], notes, path ? `${path}.${k}` : k);
            if (v !== undefined) out[k] = v;
        });
        return out;
    }
    if (Array.isArray(mine) && Array.isArray(theirs)) {
        const b = Array.isArray(base) ? base : [];
        if (hasIds(mine) && hasIds(theirs) && hasIds(b)) return mergeById(b, mine, theirs, notes, path);
        // Rows without an id can only be matched by position, which is safe
        // when nobody added or removed one.
        if (mine.length === theirs.length && b.length === mine.length) return mine.map((x, i) => merge(b[i], x, theirs[i], notes, `${path}[]`));
    }
    // One side removed what the other edited: keep the edited one.
    if (mine === undefined) return copy(theirs);
    if (theirs === undefined) return copy(mine);
    // The "last updated" stamp and the derived flat PDSA list always differ.
    if (path !== 'meta.updated' && !path.startsWith('pdsa')) notes.conflict = true;
    return copy(mine);
}

function mergeById(base, mine, theirs, notes, path) {
    const find = (list, id) => list.find(x => String(x.id) === id);
    const out = [];
    mine.forEach(x => {
        const id = String(x.id), t = find(theirs, id), b = find(base, id);
        if (!t && b && same(x, b)) { notes.removed = true; return; } // removed elsewhere, untouched here
        out.push(t ? merge(b, x, t, notes, `${path}[]`) : copy(x));
    });
    theirs.forEach(x => {
        const id = String(x.id);
        if (find(mine, id)) return;
        const b = find(base, id);
        if (b && same(x, b)) return; // removed here, untouched elsewhere
        out.push(copy(x));
    });
    return out;
}
