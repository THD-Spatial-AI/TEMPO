import { describe, it, expect } from 'vitest';
import terms from '../../data/oeoTerms.json';
import { OEO_LISTS, oeoTerms, oeoLabel, searchOeo, sectorsForDivisions, suggestTechnologies } from '../oeoTerms';

const OEO = 'https://openenergyplatform.org/ontology/oeo/';

describe('generated OEO lists', () => {
  it.each(OEO_LISTS)('%s is a non-empty list of labelled OEO terms with unique IRIs', (list) => {
    const items = terms[list];
    expect(items.length).toBeGreaterThan(0);
    for (const t of items) {
      expect(t.iri.startsWith(OEO)).toBe(true);
      expect(t.label.trim()).not.toBe('');
    }
    expect(new Set(items.map(t => t.iri)).size).toBe(items.length);
  });

  it('each list holds exactly the IRIs the OEP validation shape allows', () => {
    expect(terms.shapeCommit).toMatch(/^[0-9a-f]{40}$/);
    const counts = { studyDescriptors: 31, sectorDivisions: 17, sectors: 153, technologies: 43, energyCarriers: 121, scenarioTypes: 18 };
    for (const [list, n] of Object.entries(counts)) {
      expect(terms[list]).toHaveLength(n);
      expect(terms[list].map(t => t.iri).sort()).toEqual([...terms.allowed[list]].sort());
    }
  });

  it('every sector of a division is in the sector list', () => {
    const sectorIris = new Set(terms.sectors.map(t => t.iri));
    for (const d of terms.sectorDivisions) for (const s of d.sectors) expect(sectorIris.has(s)).toBe(true);
  });
});

describe('lookups', () => {
  it('labels a known IRI and passes an unknown one through', () => {
    const t = oeoTerms('technologies')[0];
    expect(oeoLabel(t.iri)).toBe(t.label);
    expect(oeoLabel('https://example.org/x')).toBe('https://example.org/x');
  });

  it('search ranks label prefixes first and is case-insensitive', () => {
    const list = [{ iri: 'x:1', label: 'wind power plant' }, { iri: 'x:2', label: 'offshore wind' }];
    expect(searchOeo(list, 'WIND').map(t => t.iri)).toEqual(['x:1', 'x:2']);
    expect(searchOeo(list, '')).toHaveLength(2);
  });

  it('sectors for divisions: union of the chosen divisions, all sectors when none chosen', () => {
    const d = terms.sectorDivisions.find(x => x.sectors.length);
    expect(sectorsForDivisions([d.iri]).map(t => t.iri).sort()).toEqual([...d.sectors].sort());
    expect(sectorsForDivisions([])).toHaveLength(terms.sectors.length);
  });

  it('sectors for divisions: all sectors when the chosen divisions have none', () => {
    const d = terms.sectorDivisions.find(x => !x.sectors.length);
    expect(d).toBeTruthy();
    expect(sectorsForDivisions([d.iri])).toHaveLength(terms.sectors.length);
  });
});

describe('suggestTechnologies', () => {
  const list = [
    { iri: 'x:pv', label: 'photovoltaic technology' },
    { iri: 'x:wind', label: 'onshore wind power technology' },
    { iri: 'x:fuel', label: 'fuel power technology' },
    { iri: 'x:coal', label: 'coal power technology' },
  ];

  it('maps abbreviations through synonyms', () => {
    expect(suggestTechnologies({ name: 'pv_rooftop' }, list)[0].iri).toBe('x:pv');
    expect(suggestTechnologies({ id: 'ccgt' }, list)[0].iri).toBe('x:fuel');
  });

  it('matches plain words and returns nothing for unrelated names', () => {
    expect(suggestTechnologies({ name: 'Wind onshore' }, list)[0].iri).toBe('x:wind');
    expect(suggestTechnologies({ name: 'unknown_thing' }, list)).toEqual([]);
  });

  it('ignores generic-only matches', () => {
    expect(suggestTechnologies({ name: 'supply_power' }, list)).toEqual([]);
  });
});

describe('suggestTechnologies on the real OEO list', () => {
  const top = (tech) => suggestTechnologies(tech)[0]?.label;

  it('finds the obvious technologies', () => {
    expect(top({ name: 'pv' })).toBe('photovoltaic technology');
    expect(top({ name: 'wind_onshore' })).toBe('onshore wind power technology');
    expect(top({ name: 'hydro_reservoir' })).toBe('reservoir hydro storage power technology');
    expect(top({ name: 'battery' })).toBe('electrical energy storage technology');
  });

  it('suggests nothing for demand and transmission', () => {
    expect(suggestTechnologies({ name: 'power_lines', parent: 'transmission' })).toEqual([]);
    expect(suggestTechnologies({ name: 'demand_power', parent: 'demand' })).toEqual([]);
  });

  it('does not suggest a heat pump for chp', () => {
    expect(suggestTechnologies({ name: 'chp' }).map(t => t.label).join()).not.toMatch(/heat pump/);
  });
});
