import React, { useMemo } from 'react';
import { normalizeDescriptionForDisplay } from '../utils/conditionDescription';

interface RichDescriptionProps {
    content?: string | null;
    className?: string;
    compact?: boolean;
}

const safeSpan = (raw: string | null): number | undefined => {
    if (!raw) return undefined;
    const n = parseInt(raw, 10);
    if (!Number.isFinite(n) || n <= 1) return undefined;
    return Math.min(n, 20);
};

/**
 * Safely renders condition descriptions (including tables pasted from emails/Excel/TSV/Markdown)
 * using pure React elements derived from DOMParser. Never uses dangerouslySetInnerHTML.
 */
const RichDescription: React.FC<RichDescriptionProps> = ({ content, className = '', compact = false }) => {
    const normalized = useMemo(() => normalizeDescriptionForDisplay(content), [content]);

    const renderedNodes = useMemo(() => {
        if (!normalized.content) return null;
        if (!normalized.isHtml || typeof DOMParser === 'undefined') {
            return (
                <div className={`whitespace-pre-wrap leading-relaxed text-slate-700 dark:text-slate-200 ${compact ? 'text-[11px]' : 'text-xs sm:text-sm'}`}>
                    {normalized.content}
                </div>
            );
        }

        const doc = new DOMParser().parseFromString(normalized.content, 'text/html');

        const convertNode = (node: Node, key: string): React.ReactNode => {
            if (node.nodeType === Node.TEXT_NODE) {
                return node.nodeValue;
            }
            if (node.nodeType !== Node.ELEMENT_NODE) {
                return null;
            }

            const el = node as HTMLElement;
            const tag = el.tagName.toLowerCase();
            const children = Array.from(el.childNodes)
                .map((child, idx) => convertNode(child, `${key}-${idx}`))
                .filter((c) => c !== null && c !== '');

            switch (tag) {
                case 'script':
                case 'style':
                case 'iframe':
                case 'object':
                case 'embed':
                case 'svg':
                case 'img':
                case 'form':
                case 'input':
                case 'button':
                    return null;
                case 'br':
                    return <br key={key} />;
                case 'strong':
                case 'b':
                    return (
                        <strong key={key} className="font-black text-slate-900 dark:text-white">
                            {children}
                        </strong>
                    );
                case 'p':
                    return (
                        <p key={key} className={`${compact ? 'text-[11px] my-1' : 'text-xs sm:text-sm my-1.5'} leading-relaxed text-slate-700 dark:text-slate-200 whitespace-pre-wrap`}>
                            {children}
                        </p>
                    );
                case 'ul':
                    return (
                        <ul key={key} className={`list-disc pr-5 my-1.5 space-y-0.5 text-slate-700 dark:text-slate-200 ${compact ? 'text-[11px]' : 'text-xs sm:text-sm'}`}>
                            {children}
                        </ul>
                    );
                case 'ol':
                    return (
                        <ol key={key} className={`list-decimal pr-5 my-1.5 space-y-0.5 text-slate-700 dark:text-slate-200 ${compact ? 'text-[11px]' : 'text-xs sm:text-sm'}`}>
                            {children}
                        </ol>
                    );
                case 'li':
                    return <li key={key}>{children}</li>;
                case 'table':
                    return (
                        <div key={key} className="my-2 overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/70 shadow-2xs">
                            <table className={`w-full border-collapse text-right ${compact ? 'text-[10px]' : 'text-xs'}`}>
                                {children}
                            </table>
                        </div>
                    );
                case 'thead':
                    return (
                        <thead key={key} className="bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 border-b border-slate-200 dark:border-slate-700">
                            {children}
                        </thead>
                    );
                case 'tbody':
                    return (
                        <tbody key={key} className="divide-y divide-slate-100 dark:divide-slate-800 [&>tr:nth-child(even)]:bg-slate-50/70 dark:[&>tr:nth-child(even)]:bg-slate-800/30">
                            {children}
                        </tbody>
                    );
                case 'tfoot':
                    return (
                        <tfoot key={key} className="bg-slate-50 dark:bg-slate-800/70 font-bold border-t border-slate-200 dark:border-slate-700">
                            {children}
                        </tfoot>
                    );
                case 'tr':
                    return (
                        <tr key={key} className="border-b border-slate-100 dark:border-slate-800 last:border-b-0 hover:bg-sky-50/40 dark:hover:bg-slate-800/50 transition-colors">
                            {children}
                        </tr>
                    );
                case 'th':
                    return (
                        <th
                            key={key}
                            colSpan={safeSpan(el.getAttribute('colspan'))}
                            rowSpan={safeSpan(el.getAttribute('rowspan'))}
                            className={`${compact ? 'px-2 py-1.5' : 'px-3 py-2'} font-black text-slate-800 dark:text-slate-100 border-l border-slate-200/80 dark:border-slate-700/80 last:border-l-0 align-top whitespace-normal`}
                        >
                            {children}
                        </th>
                    );
                case 'td':
                    return (
                        <td
                            key={key}
                            colSpan={safeSpan(el.getAttribute('colspan'))}
                            rowSpan={safeSpan(el.getAttribute('rowspan'))}
                            className={`${compact ? 'px-2 py-1.5' : 'px-3 py-2'} text-slate-700 dark:text-slate-200 border-l border-slate-200/70 dark:border-slate-700/70 last:border-l-0 align-top whitespace-normal`}
                        >
                            {children}
                        </td>
                    );
                default:
                    return <React.Fragment key={key}>{children}</React.Fragment>;
            }
        };

        return Array.from(doc.body.childNodes).map((n, idx) => convertNode(n, `root-${idx}`));
    }, [normalized, compact]);

    if (!renderedNodes) return null;

    return <div className={`space-y-1 ${className}`} dir="rtl">{renderedNodes}</div>;
};

export default RichDescription;
