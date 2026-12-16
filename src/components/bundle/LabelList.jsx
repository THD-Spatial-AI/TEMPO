import React, { useState } from 'react';
import { FiX } from '../ui/icons';

// Chips for OEKG node lists ({iri, label}): contacts, organisations, regions, authors…
// New entries are label-only (iri null); the OEP mints or matches the node.
export default function LabelList({ value, onChange, placeholder }) {
  const [text, setText] = useState('');
  const add = () => {
    const label = text.trim();
    if (label && !value.some(v => v.label === label)) onChange([...value, { iri: null, label }]);
    setText('');
  };
  return (
    <div className="flex flex-wrap items-center gap-1.5 border border-black/15 bg-white px-2 py-1.5">
      {value.map(v => (
        <span key={v.label} className="inline-flex items-center gap-1 bg-black/5 px-2 py-0.5 text-xs text-slate-800" title={v.iri || undefined}>
          {v.label}
          <button aria-label={`Remove ${v.label}`} onClick={() => onChange(value.filter(x => x !== v))}><FiX size={12} /></button>
        </span>
      ))}
      <input
        value={text} onChange={e => setText(e.target.value)} placeholder={placeholder}
        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); add(); } }} onBlur={add}
        className="min-w-[10rem] flex-1 bg-transparent py-0.5 text-sm text-slate-800 focus:outline-none"
      />
    </div>
  );
}
