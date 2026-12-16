import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { FiPlus, FiTrash2, FiX } from '../ui/icons';
import LabelList from './LabelList';
import OeoTermPicker from './OeoTermPicker';
import { confirmAction } from '../ui/confirm';
import { isScenarioRun } from '../../services/bundleArchive';
import { BASE_KEY, adoptLocalKeys, bundleForModel, fromOekgBundle, mergeOepIds, syncScenarios, toOekgPayload, unlinkOep, validateBundle } from '../../services/scenarioBundle';
import { OEO_VERSION, oeoTerms, sectorsForDivisions, suggestTechnologies } from '../../services/oeoTerms';

const TABS = [['study', 'Study'], ['classification', 'Classification'], ['scenarios', 'Scenarios'], ['reports', 'Reports'], ['publish', 'Publish']];
const input = 'w-full border border-black/15 bg-white px-3 py-2 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-gray-400';
const label = 'mb-1.5 block text-[0.6875rem] font-bold uppercase tracking-widest text-black/60';
const primaryBtn = 'bg-black px-4 py-2 text-sm font-bold uppercase tracking-wide text-white hover:bg-black/80 disabled:cursor-not-allowed disabled:bg-slate-300';
const secondaryBtn = 'border border-black/15 bg-white px-4 py-2 text-sm text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40';
const card = 'space-y-3 border border-black/15 bg-white p-4';
const addBtn = 'inline-flex items-center gap-1 text-xs font-bold uppercase tracking-wide text-black/70 hover:text-black';

// A <label> forwards heading clicks to its first button, so compound widgets use a <div>.
const Field = ({ label: text, hint, children, group }) => {
  const Tag = group ? 'div' : 'label';
  return (
  <Tag className="block">
    <span className={label}>{text}</span>
    {children}
    {hint && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}
  </Tag>
  );
};

// Runs of this model whose provenance matches the bundle scenario (base = no scenario).
const runsFor = (jobs, modelId, scenario) => !scenario.key ? [] : jobs.filter(j => {
  const p = j.result?.provenance;
  return isScenarioRun(j) && p.modelId === modelId && (p.scenario ?? null) === (scenario.key === BASE_KEY ? null : scenario.key);
});

export default function BundleDialog({ model, completedJobs, onSave, onClose }) {
  const [bundle, setBundle] = useState(() => bundleForModel(model));
  const initial = useRef(JSON.stringify(bundle));
  const [tab, setTab] = useState('study');
  const requestClose = async () => {
    if (JSON.stringify(bundle) === initial.current
      || await confirmAction({ title: 'Discard your changes?', message: 'The study metadata has unsaved edits.', confirmLabel: 'Discard', cancelLabel: 'Keep editing' })) onClose();
  };
  // Saved by the Publish tab: persist now, keep the dialog open, and make this the baseline for the discard check.
  // `make` gets the latest bundle, so edits made in other tabs while a request was in flight survive.
  const latest = useRef(bundle);
  useEffect(() => { latest.current = bundle; }, [bundle]);
  const saveInPlace = (make) => {
    const next = make(latest.current);
    latest.current = next;
    setBundle(next); onSave(next); initial.current = JSON.stringify(next);
  };
  const set = (patch) => setBundle(b => ({ ...b, ...patch }));
  const setScenario = (i, patch) => set({ scenarios: bundle.scenarios.map((s, j) => (j === i ? { ...s, ...patch } : s)) });
  const setReport = (i, patch) => set({ studyReports: bundle.studyReports.map((r, j) => (j === i ? { ...r, ...patch } : r)) });
  const issues = validateBundle(bundle);
  const techSuggestions = useMemo(() => {
    const seen = new Map();
    for (const t of model.technologies || []) for (const s of suggestTechnologies(t, oeoTerms('technologies'), 1)) seen.set(s.iri, s);
    return [...seen.values()];
  }, [model.technologies]);
  const titleId = useId();
  // Bubble phase on document: an open confirm dialog handles Esc in the capture phase and stops it.
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') requestClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  return createPortal(
    <div className="fixed inset-0 z-[10001] flex items-center justify-center bg-black/50 p-4" onMouseDown={e => { if (e.target === e.currentTarget) requestClose(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby={titleId}
        className="flex h-[min(820px,90vh)] w-[min(960px,95vw)] flex-col border border-black/15 bg-surface-container-lowest shadow-xl">
        <div className="border-b border-black/15 bg-white px-6 pt-4">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <h3 id={titleId} className="truncate text-xl font-bold text-slate-800">Study metadata: {model.name}</h3>
              <p className="mt-0.5 text-xs text-slate-500">Scenario bundle in the Open Energy Platform format (OEO {OEO_VERSION}). Saved with the model and included in every export.</p>
            </div>
            <button type="button" onClick={requestClose} className="text-slate-400 hover:text-gray-700" aria-label="Close"><FiX size={18} /></button>
          </div>
          <div className="mt-3 flex gap-1">
            {TABS.map(([id, text]) => (
              <button key={id} aria-pressed={tab === id} onClick={() => setTab(id)}
                className={`-mb-px whitespace-nowrap border-b-2 px-4 py-2.5 text-[0.8125rem] font-semibold uppercase tracking-tight transition-colors ${tab === id ? 'border-black text-black' : 'border-transparent text-black/60 hover:text-black'}`}>{text}</button>
            ))}
          </div>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-6">
          {tab === 'study' && <>
            <Field label="Title"><input className={input} value={bundle.label} onChange={e => set({ label: e.target.value })} /></Field>
            <Field label="Acronym" hint="Unique on the OEP; used to find the bundle again.">
              <input className={input} value={bundle.acronym} onChange={e => set({ acronym: e.target.value })} />
            </Field>
            <Field label="Abstract"><textarea rows={4} className={input} value={bundle.abstract} onChange={e => set({ abstract: e.target.value })} /></Field>
            <Field group label="Contact persons"><LabelList value={bundle.contacts} onChange={contacts => set({ contacts })} placeholder="Name, Enter" /></Field>
            <Field group label="Organisations"><LabelList value={bundle.organisations} onChange={organisations => set({ organisations })} placeholder="Institution, Enter" /></Field>
            <Field group label="Funding sources"><LabelList value={bundle.funders} onChange={funders => set({ funders })} placeholder="Funder, Enter" /></Field>
            <Field group label="Frameworks"><LabelList value={bundle.frameworks} onChange={frameworks => set({ frameworks })} placeholder="Framework, Enter" /></Field>
            <Field group label="Models"><LabelList value={bundle.models} onChange={models => set({ models })} placeholder="Model, Enter" /></Field>
          </>}

          {tab === 'classification' && <>
            <Field group label="Sector divisions" hint="At least one is required by the OEP."><OeoTermPicker list="sectorDivisions" value={bundle.sectorDivisions} onChange={sectorDivisions => set({ sectorDivisions })} /></Field>
            <Field group label="Sectors" hint="At least one is required by the OEP.">
              <OeoTermPicker list="sectors" options={sectorsForDivisions(bundle.sectorDivisions)} value={bundle.sectors} onChange={sectors => set({ sectors })} />
            </Field>
            <Field group label="Technologies" hint="At least one is required by the OEP.">
              <OeoTermPicker list="technologies" value={bundle.technologies} onChange={technologies => set({ technologies })} suggestions={techSuggestions} />
            </Field>
            <Field group label="Energy carriers"><OeoTermPicker list="energyCarriers" value={bundle.energyCarriers} onChange={energyCarriers => set({ energyCarriers })} /></Field>
            <Field group label="Study descriptors" hint="At least one is required by the OEP."><OeoTermPicker list="studyDescriptors" value={bundle.descriptors} onChange={descriptors => set({ descriptors })} /></Field>
          </>}

          {tab === 'scenarios' && <>
            {bundle.scenarios.map((s, i) => (
              <div key={`${s.key}-${i}`} className={card}>
                <div className="flex items-center justify-between text-xs font-semibold text-slate-600">
                  <span>{s.key === BASE_KEY ? 'Base model' : s.key ? `Model scenario "${s.key}"` : 'Added by hand'}{s.orphan && ' (no longer in the model)'}</span>
                  <button className="text-slate-400 hover:text-gray-700" aria-label={`Remove scenario ${s.label || s.acronym}`} onClick={() => set({ scenarios: bundle.scenarios.filter((_, j) => j !== i) })}><FiTrash2 size={14} /></button>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Name"><input className={input} value={s.label} onChange={e => setScenario(i, { label: e.target.value })} /></Field>
                  <Field label="Acronym"><input className={input} value={s.acronym} onChange={e => setScenario(i, { acronym: e.target.value })} /></Field>
                </div>
                <Field label="Abstract"><textarea rows={2} className={input} value={s.abstract} onChange={e => setScenario(i, { abstract: e.target.value })} /></Field>
                <Field label="Scenario years" hint="Comma-separated, e.g. 2030, 2050">
                  <input key={s.years.join(',')} className={input} defaultValue={s.years.join(', ')}
                    onBlur={e => {
                      const years = e.target.value.split(',').map(y => Number(y.trim())).filter(y => y > 1900 && y < 2200);
                      e.target.value = years.join(', ');
                      setScenario(i, { years });
                    }} />
                </Field>
                <Field group label="Study regions"><LabelList value={s.studyRegions} onChange={studyRegions => setScenario(i, { studyRegions })} placeholder="Region, Enter" /></Field>
                <Field group label="Interacting regions"><LabelList value={s.interactingRegions} onChange={interactingRegions => setScenario(i, { interactingRegions })} placeholder="Region, Enter" /></Field>
                <Field group label="Scenario types" hint="At least one is required."><OeoTermPicker list="scenarioTypes" value={s.scenarioTypes} onChange={scenarioTypes => setScenario(i, { scenarioTypes })} /></Field>
                <DatasetLinks value={s.datasets} onChange={datasets => setScenario(i, { datasets })} />
                <RunList runs={runsFor(completedJobs, model.id, s)} />
              </div>
            ))}
            <button onClick={() => set({ scenarios: [...bundle.scenarios, { key: null, label: '', acronym: '', abstract: '', studyRegions: [], interactingRegions: [], years: [], scenarioTypes: [], datasets: [], oepUid: null }] })}
              className={addBtn}><FiPlus size={14} /> Add a scenario</button>
          </>}

          {tab === 'reports' && <>
            {bundle.studyReports.map((r, i) => (
              <div key={i} className={card}>
                <div className="flex justify-end"><button className="text-slate-400 hover:text-gray-700" aria-label={`Remove report ${r.label}`} onClick={() => set({ studyReports: bundle.studyReports.filter((_, j) => j !== i) })}><FiTrash2 size={14} /></button></div>
                <Field label="Title"><input className={input} value={r.label} onChange={e => setReport(i, { label: e.target.value })} /></Field>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Publication date"><input type="date" className={input} value={r.publicationDate} onChange={e => setReport(i, { publicationDate: e.target.value })} /></Field>
                  <Field label="DOI"><input className={input} value={r.doi || ''} onChange={e => setReport(i, { doi: e.target.value || null })} /></Field>
                </div>
                <Field group label="Authors"><LabelList value={r.authors} onChange={authors => setReport(i, { authors })} placeholder="Author, Enter" /></Field>
                <Field label="Link"><input className={input} value={r.reference || ''} onChange={e => setReport(i, { reference: e.target.value || null })} /></Field>
              </div>
            ))}
            <button onClick={() => set({ studyReports: [...bundle.studyReports, { label: '', doi: null, publicationDate: '', authors: [], reference: null, oepUid: null }] })}
              className={addBtn}><FiPlus size={14} /> Add a report</button>
          </>}

          {tab === 'publish' && <PublishPanel bundle={bundle} issues={issues} model={model} onChange={saveInPlace} />}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-black/15 bg-slate-50 px-6 py-4">
          <button onClick={requestClose} className="bg-gray-100 px-4 py-2 text-sm text-gray-700 hover:bg-gray-200">Cancel</button>
          <button onClick={() => { onSave(bundle); onClose(); }} className={primaryBtn}>Save</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function PublishPanel({ bundle, issues, model, onChange }) {
  const api = window.electronAPI?.oep;
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const blocked = issues.some(i => i.severity === 'critical');

  const publish = async () => {
    setBusy(true); setMsg(null);
    try {
      const res = await api.publish({ payload: toOekgPayload(bundle, { replace: Boolean(bundle.oep) }), oep: bundle.oep });
      if (!res.ok) { setMsg({ ok: false, text: res.message, violations: res.violations }); return; }
      onChange(latest => mergeOepIds({ ...latest, oep: res.oep }, res.body));
      setMsg({ ok: true, text: `Published as version ${res.oep.version}.` });
    } catch (e) {
      setMsg({ ok: false, text: String(e?.message || e) });
    } finally { setBusy(false); }
  };

  const pull = async () => {
    if (!(await confirmAction({ title: 'Replace the local bundle?', message: 'The copy on the OEP replaces what is in TEMPO. Unpublished local edits are lost.' }))) return;
    setBusy(true); setMsg(null);
    try {
      const res = await api.pull({ uid: bundle.oep?.uid, acronym: bundle.acronym });
      if (!res.ok) { setMsg({ ok: false, text: res.message }); return; }
      if (!res.body || typeof res.body !== 'object') { setMsg({ ok: false, text: 'The OEP returned no bundle.' }); return; }
      onChange(latest => syncScenarios(adoptLocalKeys({ ...fromOekgBundle(res.body), oep: res.oep }, latest), model));
      setMsg({ ok: true, text: `Pulled version ${res.oep.version} from the OEP.` });
    } catch (e) {
      setMsg({ ok: false, text: String(e?.message || e) });
    } finally { setBusy(false); }
  };

  const unlink = async () => {
    if (!(await confirmAction({ title: 'Unlink this bundle from the OEP?', message: 'TEMPO forgets the published copy; the next publish creates a new bundle. Nothing on the OEP changes.', confirmLabel: 'Unlink' }))) return;
    onChange(unlinkOep);
    setMsg({ ok: true, text: 'Unlinked from the OEP.' });
  };

  return (
    <div className="space-y-4">
      <IssueList issues={issues} />
      {!api ? <p className="text-sm text-slate-500">Publishing needs the desktop app.</p> : (
        <>
          {bundle.oep && (
            <p className="text-sm text-slate-700">On the OEP as version {bundle.oep.version}: <a href={bundle.oep.url} target="_blank" rel="noreferrer" className="underline">{bundle.oep.url}</a></p>
          )}
          <div className="flex gap-2">
            <button disabled={busy || blocked} onClick={publish} className={primaryBtn}>
              {bundle.oep ? 'Update on the OEP' : 'Publish to the OEP'}
            </button>
            <button disabled={busy || (!bundle.oep && !bundle.acronym)} onClick={pull} className={secondaryBtn}>Pull from the OEP</button>
            {bundle.oep && <button disabled={busy} onClick={unlink} className={secondaryBtn}>Unlink from the OEP</button>}
          </div>
          <p className="text-xs text-slate-500">Publishing makes this metadata public on openenergyplatform.org. Model data and results are not sent. Set your token in Settings, Open Energy Platform.</p>
          {msg && (
            <div className={msg.ok ? 'text-sm text-green-700' : 'text-sm text-red-700'}>
              {msg.text}
              {msg.violations?.length > 0 && <ul className="mt-1 list-disc pl-5">{msg.violations.map((v, k) => <li key={k}>{v}</li>)}</ul>}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function DatasetLinks({ value, onChange }) {
  const setRow = (i, patch) => onChange(value.map((d, j) => (j === i ? { ...d, ...patch } : d)));
  return (
    <div>
      <span className={label}>Datasets</span>
      <p className="mb-2 text-xs text-slate-500">Links to data published on the OEP: one table (reproducible), a dataset entry, or a databus URL.</p>
      {value.map((d, i) => (
        <div key={i} className="mb-1.5 flex gap-2">
          <select className="border border-black/15 bg-white px-2 text-sm" value={d.type} onChange={e => setRow(i, { type: e.target.value })}>
            <option value="input">input</option><option value="output">output</option>
          </select>
          <select className="border border-black/15 bg-white px-2 text-sm" value={d.ref ?? ''} onChange={e => setRow(i, e.target.value === 'external' ? { ref: 'external', name: '' } : { ref: e.target.value })} disabled={!d.ref}>
            {!d.ref && <option value="">old OEP link</option>}
            <option value="table">OEP table</option><option value="dataset">OEP dataset</option><option value="external">databus URL</option>
          </select>
          {d.ref === 'external'
            ? <input className={input} placeholder="https://databus.openenergyplatform.org/…" value={d.url || ''} onChange={e => setRow(i, { url: e.target.value })} />
            : <input className={input} placeholder="table or dataset name" value={d.name || ''} onChange={e => setRow(i, { name: e.target.value })} />}
          <button className="text-slate-400 hover:text-gray-700" aria-label={`Remove dataset ${d.name || d.url || ''}`} onClick={() => onChange(value.filter((_, j) => j !== i))}><FiTrash2 size={14} /></button>
        </div>
      ))}
      <button onClick={() => onChange([...value, { type: 'input', ref: 'table', name: '', url: null }])} className={addBtn}><FiPlus size={12} /> Link a dataset</button>
    </div>
  );
}

function RunList({ runs }) {
  if (!runs.length) return <p className="text-xs text-slate-500">No recorded runs of this scenario yet.</p>;
  return (
    <div>
      <span className={label}>Runs (kept in TEMPO, exported in scenario_bundle.json)</span>
      <ul className="space-y-0.5 text-xs text-slate-600">
        {runs.map(j => (
          <li key={j.id} className="font-mono">{j.completedAt?.slice(0, 16).replace('T', ' ')} · {j.result.provenance.framework} · input {j.result.provenance.inputSha256.slice(0, 12)}</li>
        ))}
      </ul>
    </div>
  );
}

function IssueList({ issues }) {
  if (!issues.length) return <p className="text-sm text-slate-600">Ready to publish.</p>;
  return (
    <ul className="space-y-1 text-sm">
      {issues.map((i, k) => (
        <li key={k} className={i.severity === 'critical' ? 'text-red-700' : 'text-amber-700'}>{i.severity === 'critical' ? 'Required: ' : 'Note: '}{i.message}</li>
      ))}
    </ul>
  );
}
