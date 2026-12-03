/**
 * Turns a "before" and "after" snapshot of a configuration record into audit
 * log content an admin can actually read:
 *
 *   - `description`  what changed (field names) and the change note
 *   - `before`       the old values, one `path: value` entry per change
 *   - `after`        the new values, in the same order
 *   - `metadata`     the change note and the full structured list of changes
 *
 * Anything newly created has `null` as its old value; anything removed has
 * `null` as its new value.
 *
 * `before` and `after` are plain strings on purpose. The audit logger drops
 * any object key that looks sensitive (for example "token" or "password"), so a
 * custom intake field called "Password policy" would vanish from an object
 * keyed by field name. Text is stored exactly as written.
 */

const SEP = ' › ';
const MAX_VALUE_LENGTH = 300;
const MAX_ITEM_SUMMARY_LENGTH = 160;
const MAX_DESCRIPTION_LENGTH = 1900;
/** Short primitive lists are shown whole; longer ones as added / removed. */
const SHORT_LIST_LIMIT = 12;

/** Bookkeeping that differs on every save and says nothing about the change itself. */
const IGNORED_KEYS = new Set([
    '_id', '__v', 'id', 'organization', 'status', 'version',
    'createdAt', 'updatedAt', 'createdBy', 'updatedBy', 'publishedBy', 'publishedAt',
    'activatedAt', 'changeNote', 'copyRevision', 'order'
]);

/** First of these present on every object in a list identifies the items. */
const KEY_CANDIDATES = [
    'fieldId', 'categoryId', 'taskType', 'key', 'band', 'type', 'value', 'date', 'score'
];

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function isEmpty(v) {
    if (v === undefined || v === null || v === '') return true;
    if (Array.isArray(v)) return v.length === 0;
    if (isObject(v)) return Object.values(v).every(isEmpty);
    return false;
}

/** JSON round trip: Mongoose documents, ObjectIds and Dates become plain data. */
function toPlain(value) {
    if (value === undefined) return undefined;
    return JSON.parse(JSON.stringify(value));
}

function humanize(key) {
    const spaced = String(key).replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').trim();
    return spaced ? spaced.charAt(0).toUpperCase() + spaced.slice(1).toLowerCase() : String(key);
}

function truncate(text, max) {
    return text.length > max ? `${text.slice(0, max)}…` : text;
}

/** A value reduced to something short that reads well in a table cell. */
function display(value) {
    if (isEmpty(value)) return null;
    if (typeof value === 'string') return truncate(value, MAX_VALUE_LENGTH);
    if (typeof value === 'number' || typeof value === 'boolean') return value;
    if (Array.isArray(value)) {
        return truncate(value.map((v) => (isObject(v) ? JSON.stringify(v) : String(v))).join(', '), MAX_VALUE_LENGTH);
    }
    return truncate(JSON.stringify(value), MAX_VALUE_LENGTH);
}

function formatValue(value) {
    return value === null || value === undefined ? 'null' : String(value);
}

function itemKeyField(items, preferred) {
    if (preferred) return preferred;
    return KEY_CANDIDATES.find((candidate) => items.every((item) => (
        isObject(item) && item[candidate] !== undefined && item[candidate] !== null && item[candidate] !== ''
    )));
}

function itemLabel(item, keyField) {
    const label = item.label || item.name || item.rating;
    return String(label || item[keyField]);
}

/** "label=Foo, active=true": the readable summary of a whole item being added or removed. */
function summarizeItem(item) {
    const parts = [];
    for (const [key, value] of Object.entries(item)) {
        if (IGNORED_KEYS.has(key) || isEmpty(value)) continue;
        const shown = display(value);
        if (shown === null) continue;
        parts.push(`${key}=${truncate(String(shown), 80)}`);
    }
    return truncate(parts.join(', '), MAX_ITEM_SUMMARY_LENGTH) || null;
}

function collectPrimitiveList(before, after, path, out) {
    const b = before.map(String);
    const a = after.map(String);
    if (b.length === a.length && b.every((v, i) => v === a[i])) return;

    const added = a.filter((v) => !b.includes(v));
    const removed = b.filter((v) => !a.includes(v));
    const where = path.join(SEP);

    if (!added.length && !removed.length) {
        out.push({ path: where, before: display(b), after: display(a) });
    } else if (b.length + a.length <= SHORT_LIST_LIMIT) {
        out.push({ path: where, before: display(b), after: display(a) });
    } else {
        if (removed.length) out.push({ path: `${where}${SEP}removed`, before: display(removed), after: null });
        if (added.length) out.push({ path: `${where}${SEP}added`, before: null, after: display(added) });
    }
}

function collectKeyedList(before, after, path, keyField, out, ctx) {
    const keyOf = (item) => String(item[keyField]).toLowerCase();
    const beforeByKey = new Map(before.map((item) => [keyOf(item), item]));
    const afterByKey = new Map(after.map((item) => [keyOf(item), item]));

    for (const item of after) {
        const existing = beforeByKey.get(keyOf(item));
        if (!existing) {
            out.push({
                path: [...path, itemLabel(item, keyField)].join(SEP),
                before: null,
                after: summarizeItem(item)
            });
        } else {
            collect(existing, item, [...path, itemLabel(item, keyField)], out, ctx);
        }
    }
    for (const item of before) {
        if (!afterByKey.has(keyOf(item))) {
            out.push({
                path: [...path, itemLabel(item, keyField)].join(SEP),
                before: summarizeItem(item),
                after: null
            });
        }
    }

    // Reordering is a change in its own right: compare the order of items present in both.
    const common = before.map(keyOf).filter((key) => afterByKey.has(key));
    const commonAfter = after.map(keyOf).filter((key) => beforeByKey.has(key));
    if (common.some((key, i) => key !== commonAfter[i])) {
        const names = (list, byKey, keys) => keys.map((key) => itemLabel(byKey.get(key), keyField));
        out.push({
            path: [...path, 'Order'].join(SEP),
            before: display(names(before, beforeByKey, common)),
            after: display(names(after, afterByKey, commonAfter))
        });
    }
}

function collectList(before, after, path, out, ctx) {
    const b = Array.isArray(before) ? before : [];
    const a = Array.isArray(after) ? after : [];
    const all = [...b, ...a];

    if (!all.some(isObject)) {
        collectPrimitiveList(b, a, path, out);
        return;
    }
    const arrayName = ctx.rawKeys[ctx.rawKeys.length - 1];
    const keyField = itemKeyField(all, ctx.itemKeys?.[arrayName]);
    if (!keyField) {
        // Unkeyed list of objects: report it as a single change.
        if (JSON.stringify(b) !== JSON.stringify(a)) {
            out.push({ path: path.join(SEP), before: display(b), after: display(a) });
        }
        return;
    }
    collectKeyedList(b, a, path, keyField, out, ctx);
}

function collect(before, after, path, out, ctx) {
    if (isEmpty(before) && isEmpty(after)) return;

    if (Array.isArray(before) || Array.isArray(after)) {
        collectList(before, after, path, out, ctx);
        return;
    }

    const beforeIsObject = isObject(before) || isEmpty(before);
    const afterIsObject = isObject(after) || isEmpty(after);
    if (beforeIsObject && afterIsObject) {
        const b = isObject(before) ? before : {};
        const a = isObject(after) ? after : {};
        const keys = [...new Set([...Object.keys(b), ...Object.keys(a)])];
        for (const key of keys) {
            if (IGNORED_KEYS.has(key) || ctx.ignore.has(key)) continue;
            const name = ctx.names?.[key] || humanize(key);
            if (ctx.leaves.has(key) && (isObject(b[key]) || isObject(a[key]))) {
                // Reported as one value ("field=gate1.r1a, operator=eq, value=Yes"), not one line per part.
                const was = isEmpty(b[key]) ? null : summarizeItem(b[key]);
                const now = isEmpty(a[key]) ? null : summarizeItem(a[key]);
                if (was !== now) out.push({ path: [...path, name].join(SEP), before: was, after: now });
                continue;
            }
            ctx.rawKeys.push(key);
            collect(b[key], a[key], [...path, name], out, ctx);
            ctx.rawKeys.pop();
        }
        return;
    }

    if (JSON.stringify(before ?? null) !== JSON.stringify(after ?? null)) {
        out.push({ path: path.join(SEP), before: display(before), after: display(after) });
    }
}

/**
 * @param {*} before   snapshot before the change (null / undefined when new)
 * @param {*} after    snapshot after the change
 * @param {object} [options]
 * @param {Object<string,string>} [options.names]     display name per property key
 * @param {Object<string,string>} [options.itemKeys]  identifying key per list property
 * @param {string[]} [options.ignore]                 property keys to leave out
 * @param {string[]} [options.leaves]                 object properties reported as one value
 * @returns {{path: string, before: *, after: *}[]}
 */
function diffConfig(before, after, options = {}) {
    const out = [];
    collect(toPlain(before), toPlain(after), [], out, {
        names: options.names,
        itemKeys: options.itemKeys,
        ignore: new Set(options.ignore || []),
        leaves: new Set(options.leaves || []),
        rawKeys: []
    });
    return out;
}

/**
 * Everything `recordAudit` needs to describe a configuration change.
 *
 * @param {object} params
 * @param {string} params.subject      e.g. "Reference data updated"
 * @param {*} params.before
 * @param {*} params.after
 * @param {string} [params.changeNote]
 * @param {object} [params.options]    forwarded to diffConfig
 * @param {object} [params.metadata]   extra metadata merged in
 */
function buildConfigChangeAudit({ subject, before, after, changeNote = '', options, metadata = {} }) {
    const changes = diffConfig(before, after, options);
    const text = (side) => changes.map((c) => `${c.path}: ${formatValue(c[side])}`).join('; ');

    const note = String(changeNote || '').trim();
    const head = note ? `${subject}. Change note: ${note}.` : `${subject}.`;
    const tail = changes.length
        ? ` Changed (${changes.length}): ${changes.map((c) => c.path).join('; ')}`
        : ' No field-level changes.';

    return {
        description: truncate(`${head}${tail}`, MAX_DESCRIPTION_LENGTH),
        before: text('before'),
        after: text('after'),
        metadata: { ...metadata, changeNote: note, changeCount: changes.length, changes }
    };
}

module.exports = { diffConfig, buildConfigChangeAudit, __internal: { isEmpty, humanize, display } };
