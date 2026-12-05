import React, { useMemo, useState, useId } from 'react';
import { ChevronRight, FileText, Folder } from 'lucide-react';
import { localized, pageUrl, type Data } from '../shared/client';
import { ContentIcon } from '../shared/production-components';

export function WikiNavigation({ pages, categories, currentSlug, currentCategory, space, lang, label, emptyLabel }: {
  pages: Data[]; categories: Data[]; currentSlug?: string; currentCategory?: number | string | null;
  space: string; lang: string; label: string; emptyLabel: string;
}) {
  const prefix = useId();
  const [expanded, setExpanded] = useState<Map<string, boolean>>(() => new Map());
  const tree = useMemo(() => {
    const byId = new Map(categories.map(category => [String(category.id), category]));
    const children = new Map<string, Data[]>(), documents = new Map<string, Data[]>();
    for (const category of categories) {
      const parent = category.parent_id == null ? '' : String(category.parent_id);
      const key = byId.has(parent) ? parent : '';
      const group = children.get(key) || []; group.push(category); children.set(key, group);
    }
    for (const page of pages) {
      const key = page.category_id == null ? '' : String(page.category_id);
      const group = documents.get(byId.has(key) ? key : '') || []; group.push(page);
      documents.set(byId.has(key) ? key : '', group);
    }
    const active = new Set<string>();
    let key = String(currentCategory ?? pages.find(page => page.slug === currentSlug)?.category_id ?? '');
    while (byId.has(key) && !active.has(key)) { active.add(key); key = String(byId.get(key)?.parent_id ?? ''); }
    return { children, documents, active };
  }, [pages, categories, currentSlug, currentCategory]);
  const document = (page: Data, nested = false) => <a key={page.id ?? page.slug}
    className={`nav-item ${nested ? 'nav-sub-page' : ''} ${page.slug === currentSlug ? 'selected' : ''}`}
    href={pageUrl(space, page.slug)} aria-current={page.slug === currentSlug ? 'page' : undefined}>
    {page.icon !== 'none' && (!nested || page.icon) && <span className="nav-icon"><ContentIcon value={page.icon} fallback={<FileText />} /></span>}
    <span className="nav-item-label">{String(localized(page.titles, lang, page.slug))}</span>
  </a>;
  const category = (item: Data, depth = 0, ancestors = new Set<string>()): React.ReactNode => {
    const key = String(item.id);
    if (ancestors.has(key) || depth > 50) return null;
    const branch = new Set(ancestors).add(key), root = depth === 0;
    const title = String(localized(item.names, lang, label));
    const defaultOpen = item.is_open === true || item.is_open === 1 || item.is_open === '1';
    return <details key={key} className={root ? 'nav-group wiki-nav-group' : 'wiki-nav-branch'}
      data-category-id={key} data-depth={depth} open={expanded.get(key) ?? (defaultOpen || tree.active.has(key))}
      onToggle={event => {
        if (event.target !== event.currentTarget) return;
        const open = event.currentTarget.open;
        setExpanded(previous => previous.get(key) === open ? previous : new Map(previous).set(key, open));
      }}>
      <summary id={`${prefix}-${encodeURIComponent(key)}`} className={root ? 'nav-label category-label' : 'nav-item nav-category'}>
        {!root && item.icon !== 'none' && <span className="nav-icon"><ContentIcon value={item.icon} fallback={<Folder />} /></span>}
        <span className="nav-item-label">{title}</span><ChevronRight className="arrow category-chevron" aria-hidden="true" />
      </summary>
      <div className={root ? 'nav-group-items' : 'nav-sub'}>
        {(tree.documents.get(key) || []).map(page => document(page, !root))}
        {(tree.children.get(key) || []).map(child => category(child, depth + 1, branch))}
      </div>
    </details>;
  };
  return <nav id="navTree" className="wiki-navigation" aria-label={label}>
    {(tree.documents.get('') || []).map(page => document(page))}
    {(tree.children.get('') || []).map(item => category(item))}
    {!pages.length && <p className="section-description">{emptyLabel}</p>}
  </nav>;
}
