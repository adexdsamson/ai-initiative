/**
 * In-browser previews for uploaded Word (.docx) and Excel (.xlsx) files.
 * Output is a self-contained HTML document. Callers should display it in a
 * sandboxed frame; cell and document text is escaped before it is inserted.
 */

const path = require('path');
const ExcelJS = require('exceljs');
const mammoth = require('mammoth');

const MAX_SHEETS = 5;
const MAX_ROWS = 200;
const MAX_COLS = 30;
const MAX_CELL_CHARS = 2000;

function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function previewKind(name, mimeType) {
    const ext = path.extname(String(name || '')).toLowerCase();
    const mime = String(mimeType || '').toLowerCase();
    if (ext === '.docx' || mime.includes('wordprocessingml.document')) return 'docx';
    if (ext === '.xlsx' || mime.includes('spreadsheetml.sheet')) return 'xlsx';
    return null;
}

function cellText(value) {
    if (value == null) return '';
    if (value instanceof Date && !Number.isNaN(value.getTime())) {
        return value.toISOString().slice(0, 10);
    }
    if (typeof value === 'object') {
        if (value.error) return String(value.error);
        if (value.result != null && value.result !== value) return cellText(value.result);
        if (Array.isArray(value.richText)) {
            return value.richText.map((part) => part?.text || '').join('');
        }
        if (value.text != null) return String(value.text);
        if (value.hyperlink) return String(value.hyperlink);
    }
    const text = String(value);
    return text.length > MAX_CELL_CHARS ? `${text.slice(0, MAX_CELL_CHARS)}…` : text;
}

function wrapPreviewDocument(bodyHtml) {
    return `<!DOCTYPE html>
<html><head><meta charset="utf-8">
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; font-size: 14px; line-height: 1.45; color: #1a1a1a; margin: 16px; }
  h2 { font-size: 15px; margin: 18px 0 8px; }
  table { border-collapse: collapse; width: 100%; margin-bottom: 8px; }
  td, th { border: 1px solid #d7dde3; padding: 6px 8px; text-align: left; vertical-align: top; font-size: 12px; }
  th { background: #f4f6f8; }
  p { margin: 0 0 0.75em; }
  .note { color: #667085; font-size: 12px; margin-top: 12px; }
</style></head><body>${bodyHtml}</body></html>`;
}

function sanitizeDocumentHtml(html) {
    return String(html || '')
        .replace(/<\s*(script|style|iframe|object|embed|link|meta)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
        .replace(/<\s*(script|style|iframe|object|embed|link|meta)\b[^>]*\/?>/gi, '')
        .replace(/<img\b[^>]*>/gi, '<span>[Image]</span>')
        .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
        .replace(/javascript\s*:/gi, '');
}

async function xlsxToPreviewHtml(source) {
    const workbook = new ExcelJS.Workbook();
    if (Buffer.isBuffer(source)) {
        await workbook.xlsx.load(source);
    } else {
        await workbook.xlsx.readFile(source);
    }
    const sheets = workbook.worksheets || [];
    if (sheets.length === 0) {
        return wrapPreviewDocument('<p>This spreadsheet has no readable cells.</p>');
    }

    const parts = [];
    const visible = sheets.slice(0, MAX_SHEETS);
    for (const sheet of visible) {
        const rows = [];
        let truncatedRows = false;
        sheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
            if (rowNumber > MAX_ROWS) {
                truncatedRows = true;
                return;
            }
            const cells = [];
            row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
                if (colNumber > MAX_COLS) return;
                cells[colNumber - 1] = cellText(cell.value);
            });
            const tag = rowNumber === 1 ? 'th' : 'td';
            const width = Math.min(cells.length, MAX_COLS);
            const htmlCells = Array.from({ length: width }, (_, index) => (
                `<${tag}>${escapeHtml(cells[index] || '')}</${tag}>`
            )).join('');
            if (htmlCells) rows.push(`<tr>${htmlCells}</tr>`);
        });

        const notes = [];
        if (truncatedRows) notes.push(`Showing the first ${MAX_ROWS} rows.`);
        if ((sheet.columnCount || 0) > MAX_COLS) notes.push(`Showing the first ${MAX_COLS} columns.`);
        parts.push(
            `<h2>${escapeHtml(sheet.name || 'Sheet')}</h2>`
            + (rows.length ? `<table>${rows.join('')}</table>` : '<p>This sheet is empty.</p>')
            + (notes.length ? `<p class="note">${escapeHtml(notes.join(' '))}</p>` : '')
        );
    }
    if (sheets.length > MAX_SHEETS) {
        parts.push(`<p class="note">Showing the first ${MAX_SHEETS} sheets.</p>`);
    }
    return wrapPreviewDocument(parts.join(''));
}

async function docxToPreviewHtml(source) {
    const input = Buffer.isBuffer(source) ? { buffer: source } : { path: source };
    const result = await mammoth.convertToHtml(input);
    const body = sanitizeDocumentHtml(result.value || '').trim();
    return wrapPreviewDocument(body || '<p>This document has no readable text.</p>');
}

/**
 * Render an in-browser preview from a file buffer (DB-backed) or an absolute
 * path (legacy on-disk files).
 */
async function renderOfficePreview(source, kind) {
    if (kind === 'xlsx') return xlsxToPreviewHtml(source);
    if (kind === 'docx') return docxToPreviewHtml(source);
    const err = new Error('In-browser preview is not available for this file type');
    err.status = 415;
    throw err;
}

module.exports = {
    previewKind,
    renderOfficePreview,
    escapeHtml
};
