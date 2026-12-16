import React, { useState } from 'react';
import { FiX } from '../ui/icons';
import { oeoLabel, oeoTerms, searchOeo } from '../../services/oeoTerms';

// Pick OEO terms (IRIs) from a generated list; `options` narrows the list, `suggestions`
// offers one-click picks (e.g. technologies guessed from the model).
export default function OeoTermPicker({ list, value, onChange, options, suggestions = [], placeholder = 'Search the OEO…' }) {
  const [q, setQ] = useState('');
  const pool = (options || oeoTerms(list)).filter(t => !value.includes(t.iri));
  const hits = q ? searchOeo(pool, q, 12) : [];
  const add = (iri) => { onChange([...value, iri]); setQ(''); };
  const open = suggestions.filter(t => !value.includes(t.iri));
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap gap-1.5">
        {value.map(iri => (
          <span key={iri} className="inline-flex items-center gap-1 bg-black px-2 py-0.5 text-xs text-white" title={iri}>
            {oeoLabel(iri)}
            <button aria-label={`Remove ${oeoLabel(iri)}`} onClick={() => onChange(value.filter(x => x !== iri))}><FiX size={12} /></button>
          </span>
        ))}
      </div>
      {open.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
          Suggested from the model:
          {open.map(t => <button key={t.iri} onClick={() => add(t.iri)} className="border border-dashed border-black/30 bg-white px-2 py-0.5 text-slate-700 hover:bg-black/5">+ {t.label}</button>)}
        </div>
      )}
      <input value={q} onChange={e => setQ(e.target.value)} placeholder={placeholder}
        className="w-full border border-black/15 bg-white px-3 py-2 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-gray-400" />
      {hits.length > 0 && (
        <ul className="max-h-48 overflow-y-auto border border-black/15 bg-white">
          {hits.map(t => (
            <li key={t.iri}><button onClick={() => add(t.iri)} className="w-full px-3 py-1.5 text-left text-sm text-slate-800 hover:bg-black/5">{t.label}</button></li>
          ))}
        </ul>
      )}
    </div>
  );
}
