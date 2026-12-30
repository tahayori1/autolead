/**
 * Utilities for cleaning pasted email/Word/Excel clipboard content while preserving
 * semantic HTML table structure and stripping all fonts, colors, sizes, classes,
 * inline styles, scripts, and unsafe attributes.
 */

const BLOCKED_TAGS = new Set([
    'script',
    'style',
    'meta',
    'link',
    'head',
    'title',
    'iframe',
    'object',
    'embed',
    'applet',
    'svg',
    'math',
    'canvas',
    'video',
    'audio',
    'source',
    'img',
    'picture',
    'form',
    'input',
    'textarea',
    'select',
    'option',
    'button',
    'noscript',
]);

const ALLOWED_TAGS = new Set([
    'table',
    'thead',
    'tbody',
    'tfoot',
    'tr',
    'th',
    'td',
    'p',
    'br',
    'ul',
    'ol',
    'li',
    'strong',
    'b',
    'div',
]);

const clampSpan = (raw: string | null): number | null => {
    if (!raw) return null;
    const n = parseInt(raw, 10);
    if (!Number.isFinite(n) || n <= 1) return null;
    return Math.min(n, 20);
};

const normalizeTextWhitespace = (text: string): string =>
    text
        .replace(/\u00a0/g, ' ')
        .replace(/\r\n/g, '\n')
        .replace(/\r/g, '\n');

const escapeHtml = (text: string): string =>
    text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');

/**
 * Detects plain text copied from Excel / Gmail / tables (tab-separated or markdown pipe-separated)
 * and converts it into a clean semantic HTML table string.
 */
const convertPlainTextTableIfDetected = (plain: string): string | null => {
    const normalized = normalizeTextWhitespace(plain).trim();
    if (!normalized) return null;

    const lines = normalized.split('\n').map((l) => l.trimEnd());
    const nonEmpty = lines.filter((l) => l.trim().length > 0);
    if (nonEmpty.length < 2) return null;

    // 1. Tab-separated rows (Excel, Google Sheets, Outlook/Gmail plain text copy)
    const tabRows = nonEmpty.filter((l) => l.includes('\t'));
    if (tabRows.length >= 2) {
        const resultParts: string[] = [];
        let i = 0;
        while (i < lines.length) {
            const line = lines[i];
            if (!line.trim()) {
                i++;
                continue;
            }
            if (line.includes('\t')) {
                const tableLines: string[] = [];
                while (i < lines.length && lines[i].includes('\t')) {
                    tableLines.push(lines[i]);
                    i++;
                }
                if (tableLines.length >= 2) {
                    const parsedRows = tableLines.map((row) =>
                        row.split('\t').map((cell) => cell.trim())
                    );
                    const maxCols = Math.max(...parsedRows.map((r) => r.length));
                    const theadCells = parsedRows[0]
                        .concat(Array(Math.max(0, maxCols - parsedRows[0].length)).fill(''))
                        .map((c) => `<th>${escapeHtml(c)}</th>`)
                        .join('');
                    const bodyRows = parsedRows
                        .slice(1)
                        .map((r) => {
                            const padded = r.concat(Array(Math.max(0, maxCols - r.length)).fill(''));
                            return `<tr>${padded.map((c) => `<td>${escapeHtml(c)}</td>`).join('')}</tr>`;
                        })
                        .join('');
                    resultParts.push(
                        `<table><thead><tr>${theadCells}</tr></thead><tbody>${bodyRows}</tbody></table>`
                    );
                } else {
                    resultParts.push(`<p>${escapeHtml(tableLines[0].replace(/\t+/g, ' - '))}</p>`);
                }
            } else {
                resultParts.push(`<p>${escapeHtml(line.trim())}</p>`);
                i++;
            }
        }
        return resultParts.join('\n');
    }

    // 2. Pipe-separated rows (e.g. Markdown or formatted text table)
    const pipeLines = nonEmpty.filter((l) => l.includes('|') && l.split('|').length >= 3);
    if (pipeLines.length >= 2) {
        const resultParts: string[] = [];
        let i = 0;
        while (i < lines.length) {
            const line = lines[i].trim();
            if (!line) {
                i++;
                continue;
            }
            if (line.includes('|') && line.split('|').length >= 3) {
                const tableLines: string[] = [];
                while (i < lines.length && lines[i].trim().includes('|') && lines[i].trim().split('|').length >= 3) {
                    const candidate = lines[i].trim();
                    // Skip markdown separator rows like |---|---|
                    if (!/^\|?[\s:|-]+\|?$/.test(candidate)) {
                        tableLines.push(candidate);
                    }
                    i++;
                }
                if (tableLines.length >= 2) {
                    const parsedRows = tableLines.map((row) =>
                        row
                            .replace(/^\|/, '')
                            .replace(/\|$/, '')
                            .split('|')
                            .map((c) => c.trim())
                    );
                    const maxCols = Math.max(...parsedRows.map((r) => r.length));
                    const theadCells = parsedRows[0]
                        .concat(Array(Math.max(0, maxCols - parsedRows[0].length)).fill(''))
                        .map((c) => `<th>${escapeHtml(c)}</th>`)
                        .join('');
                    const bodyRows = parsedRows
                        .slice(1)
                        .map((r) => {
                            const padded = r.concat(Array(Math.max(0, maxCols - r.length)).fill(''));
                            return `<tr>${padded.map((c) => `<td>${escapeHtml(c)}</td>`).join('')}</tr>`;
                        })
                        .join('');
                    resultParts.push(
                        `<table><thead><tr>${theadCells}</tr></thead><tbody>${bodyRows}</tbody></table>`
                    );
                } else if (tableLines.length === 1) {
                    resultParts.push(`<p>${escapeHtml(tableLines[0])}</p>`);
                }
            } else {
                resultParts.push(`<p>${escapeHtml(line)}</p>`);
                i++;
            }
        }
        return resultParts.join('\n');
    }

    return null;
};

const serializeCleanNode = (node: Node, insideTableCell = false): string => {
    if (node.nodeType === Node.TEXT_NODE) {
        const raw = normalizeTextWhitespace(node.nodeValue || '');
        const collapsed = raw.replace(/[ \t]+/g, ' ');
        return escapeHtml(collapsed);
    }

    if (node.nodeType !== Node.ELEMENT_NODE) {
        return '';
    }

    const el = node as HTMLElement;
    const tag = el.tagName.toLowerCase();

    // Strip Outlook namespace tags or blocked tags entirely
    if (tag.includes(':') && tag !== 'o:p') {
        return Array.from(el.childNodes)
            .map((c) => serializeCleanNode(c, insideTableCell))
            .join('');
    }
    if (BLOCKED_TAGS.has(tag)) {
        return '';
    }

    // Unwrap presentational tags (font, span, center, o:p, etc.) keeping only content
    if (!ALLOWED_TAGS.has(tag)) {
        return Array.from(el.childNodes)
            .map((c) => serializeCleanNode(c, insideTableCell))
            .join('');
    }

    if (tag === 'br') {
        return '<br />';
    }

    if (tag === 'table') {
        const inner = Array.from(el.childNodes)
            .map((c) => serializeCleanNode(c, false))
            .join('')
            .replace(/\s+</g, '<')
            .replace(/>\s+/g, '>')
            .trim();
        if (!inner.includes('<tr')) return '';
        return `<table>${inner}</table>`;
    }

    if (tag === 'thead' || tag === 'tbody' || tag === 'tfoot') {
        const inner = Array.from(el.childNodes)
            .map((c) => serializeCleanNode(c, false))
            .join('')
            .trim();
        if (!inner) return '';
        return `<${tag}>${inner}</${tag}>`;
    }

    if (tag === 'tr') {
        const cells = Array.from(el.childNodes)
            .map((c) => serializeCleanNode(c, false))
            .join('')
            .trim();
        if (!cells) return '';
        return `<tr>${cells}</tr>`;
    }

    if (tag === 'td' || tag === 'th') {
        let inner = Array.from(el.childNodes)
            .map((c) => serializeCleanNode(c, true))
            .join('')
            .replace(/^(<br\s*\/>|\s)+|(<br\s*\/>|\s)+$/g, '')
            .replace(/(<br\s*\/>\s*){3,}/g, '<br /><br />')
            .trim();
        // Flatten nested paragraph spacing inside cells
        inner = inner.replace(/<\/p>\s*<p>/g, '<br />').replace(/^<p>|<\/p>$/g, '');
        const attrs: string[] = [];
        const colspan = clampSpan(el.getAttribute('colspan'));
        const rowspan = clampSpan(el.getAttribute('rowspan'));
        if (colspan) attrs.push(`colspan="${colspan}"`);
        if (rowspan) attrs.push(`rowspan="${rowspan}"`);
        return `<${tag}${attrs.length ? ' ' + attrs.join(' ') : ''}>${inner}</${tag}>`;
    }

    if (tag === 'div') {
        const inner = Array.from(el.childNodes)
            .map((c) => serializeCleanNode(c, insideTableCell))
            .join('')
            .trim();
        if (!inner) return '';
        // If this div already wraps a table/p/ul/ol, don't double-wrap
        if (/^<(table|p|ul|ol|thead|tbody|tr)\b/i.test(inner)) {
            return inner;
        }
        return insideTableCell ? `${inner}<br />` : `<p>${inner}</p>`;
    }

    if (tag === 'p') {
        const inner = Array.from(el.childNodes)
            .map((c) => serializeCleanNode(c, insideTableCell))
            .join('')
            .trim();
        if (!inner) return '';
        return insideTableCell ? `${inner}<br />` : `<p>${inner}</p>`;
    }

    if (tag === 'strong' || tag === 'b') {
        const inner = Array.from(el.childNodes)
            .map((c) => serializeCleanNode(c, insideTableCell))
            .join('')
            .trim();
        if (!inner) return '';
        return `<strong>${inner}</strong>`;
    }

    if (tag === 'ul' || tag === 'ol' || tag === 'li') {
        const inner = Array.from(el.childNodes)
            .map((c) => serializeCleanNode(c, insideTableCell))
            .join('')
            .trim();
        if (!inner) return '';
        return `<${tag}>${inner}</${tag}>`;
    }

    return '';
};

/**
 * Cleans pasted HTML (from Gmail, Outlook, Yahoo, Word, Excel, web pages) into minimal
 * semantic HTML keeping ONLY tables and basic structure while removing all fonts, colors,
 * classes, inline styles, and unsafe content.
 *
 * Returns plain text if no HTML table/list structure exists so existing plain descriptions
 * remain clean and readable everywhere.
 */
export const cleanPastedEmailHtml = (html: string, plainTextFallback = ''): string => {
    const trimmedHtml = (html || '').trim();
    if (trimmedHtml && typeof DOMParser !== 'undefined') {
        try {
            const parser = new DOMParser();
            const doc = parser.parseFromString(trimmedHtml, 'text/html');
            const body = doc.body;
            if (body) {
                const hasTable = body.querySelector('table') !== null;
                const cleaned = Array.from(body.childNodes)
                    .map((n) => serializeCleanNode(n, false))
                    .join('')
                    .replace(/\n{3,}/g, '\n\n')
                    .replace(/(<p>\s*<\/p>)+/g, '')
                    .replace(/(<br\s*\/>\s*){3,}/g, '<br /><br />')
                    .trim();

                if (hasTable && cleaned.includes('<table')) {
                    return cleaned
                        .replace(/<\/(table|p|ul|ol)></g, '</$1>\n<')
                        .trim();
                }

                // No table in HTML: prefer clean plain text (and still check for TSV/pipe table)
                const extractedText = (plainTextFallback || body.textContent || '')
                    .replace(/\u00a0/g, ' ')
                    .replace(/\r\n/g, '\n')
                    .replace(/\r/g, '\n')
                    .replace(/[ \t]+\n/g, '\n')
                    .replace(/\n{3,}/g, '\n\n')
                    .trim();

                const fromPlainTable = convertPlainTextTableIfDetected(extractedText);
                if (fromPlainTable) return fromPlainTable;

                return extractedText;
            }
        } catch {
            // Fall through to plain text cleaning
        }
    }

    const plainClean = normalizeTextWhitespace(plainTextFallback || '')
        .replace(/[ \t]+\n/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();

    const convertedTable = convertPlainTextTableIfDetected(plainClean);
    return convertedTable || plainClean;
};

/**
 * Checks whether a stored description string contains a table (clean HTML, TSV, or pipe table).
 */
export const descriptionHasTable = (raw?: string | null): boolean => {
    if (!raw) return false;
    if (/<table\b/i.test(raw)) return true;
    const converted = convertPlainTextTableIfDetected(raw);
    return Boolean(converted && converted.includes('<table'));
};

/**
 * Ensures any description string containing HTML or TSV/pipe tables is converted to safe clean HTML
 * for structured rendering (never rendered via dangerouslySetInnerHTML).
 */
export const normalizeDescriptionForDisplay = (raw?: string | null): { isHtml: boolean; content: string } => {
    const text = String(raw || '').trim();
    if (!text) return { isHtml: false, content: '' };
    if (/<(table|thead|tbody|tfoot|tr|th|td|ul|ol|li|p|strong|b|br)\b/i.test(text)) {
        return { isHtml: true, content: text };
    }
    const plainTableHtml = convertPlainTextTableIfDetected(text);
    if (plainTableHtml) {
        return { isHtml: true, content: plainTableHtml };
    }
    return { isHtml: false, content: text };
};

/**
 * Strips all HTML tags/formatting to produce a clean single/multi-line preview string
 * for compact table rows, search indexing, and card snippets.
 */
export const stripDescriptionToPlainText = (raw?: string | null): string => {
    const text = String(raw || '').trim();
    if (!text) return '';
    if (!/<[a-z][\s\S]*>/i.test(text)) {
        return text.replace(/[ \t]+/g, ' ').trim();
    }
    if (typeof DOMParser !== 'undefined') {
        try {
            const doc = new DOMParser().parseFromString(text, 'text/html');
            const rows = Array.from(doc.querySelectorAll('tr'));
            if (rows.length > 0) {
                // Separate table rows with newlines and cells with ' | '
                rows.forEach((tr) => {
                    const cells = Array.from(tr.querySelectorAll('th, td')).map((c) =>
                        (c.textContent || '').replace(/\s+/g, ' ').trim()
                    );
                    const replacement = doc.createTextNode(`\n${cells.filter(Boolean).join(' | ')}\n`);
                    tr.parentNode?.replaceChild(replacement, tr);
                });
            }
            doc.querySelectorAll('br').forEach((br) => {
                br.parentNode?.replaceChild(doc.createTextNode('\n'), br);
            });
            doc.querySelectorAll('p, li').forEach((el) => {
                el.appendChild(doc.createTextNode('\n'));
            });
            return (doc.body.textContent || '')
                .replace(/\u00a0/g, ' ')
                .replace(/[ \t]+/g, ' ')
                .replace(/\n\s*\n+/g, '\n')
                .trim();
        } catch {
            // Regex fallback
        }
    }
    return text
        .replace(/<\/(tr|p|li|div|h[1-6])>/gi, '\n')
        .replace(/<\/(td|th)>/gi, ' | ')
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<[^>]+>/g, '')
        .replace(/&nbsp;/gi, ' ')
        .replace(/&amp;/gi, '&')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/[ \t]+/g, ' ')
        .replace(/\n\s*\n+/g, '\n')
        .trim();
};

export const getDescriptionPreview = (raw?: string | null, maxLength = 140): string => {
    const plain = stripDescriptionToPlainText(raw).replace(/\s+/g, ' ').trim();
    if (!plain) return '';
    return plain.length > maxLength ? `${plain.slice(0, maxLength)}...` : plain;
};
