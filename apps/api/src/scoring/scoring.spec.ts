import {
  computeScore,
  DEFAULT_PARAMS,
  ScorableTarget,
} from './scoring';

const alpha: ScorableTarget = {
  chiffreAffaires: 1200000,
  effectif: 12,
  naf: '6201Z',
  region: 'Grand Est',
  resultatNet: 85000,
};

describe('computeScore', () => {
  it('scores 100% when every criterion matches', () => {
    const result = computeScore(alpha, DEFAULT_PARAMS);
    expect(result.score).toBe(100);
    expect(result.completeness).toBe(100);
    expect(result.details.every((d) => d.status === 'MATCH')).toBe(true);
  });

  it('renormalizes weights on known criteria only (Beta Conseil case)', () => {
    // CA unknown, effectif 8 (match, 20), NAF 7022Z (no match, 25),
    // Grand Est (match, 15), resultat unknown -> known=60, matching=35
    const beta: ScorableTarget = {
      chiffreAffaires: null,
      effectif: 8,
      naf: '7022Z',
      region: 'Grand Est',
      resultatNet: null,
    };
    const result = computeScore(beta, DEFAULT_PARAMS);
    expect(result.score).toBe(58); // 35/60
    expect(result.completeness).toBe(60);
    expect(result.details.find((d) => d.key === 'chiffre_affaires')?.status).toBe('UNKNOWN');
    expect(result.details.find((d) => d.key === 'resultat_net')?.status).toBe('UNKNOWN');
  });

  it('returns a null score when every criterion is unknown', () => {
    const empty: ScorableTarget = {
      chiffreAffaires: null,
      effectif: null,
      naf: null,
      region: null,
      resultatNet: null,
    };
    const result = computeScore(empty, DEFAULT_PARAMS);
    expect(result.score).toBeNull();
    expect(result.completeness).toBe(0);
  });

  it('distinguishes UNAVAILABLE (source down) from UNKNOWN and excludes it from the denominator', () => {
    const delta: ScorableTarget = {
      chiffreAffaires: 800000,
      effectif: null,
      naf: '6202A',
      region: 'Grand Est',
      resultatNet: null,
    };
    const result = computeScore(delta, DEFAULT_PARAMS, ['effectif', 'resultat_net']);
    // known = CA(30) + NAF(25) + region(15) = 70, all matching
    expect(result.score).toBe(100);
    expect(result.completeness).toBe(70);
    expect(result.unavailableCriteria).toEqual(['effectif', 'resultat_net']);
    expect(result.details.find((d) => d.key === 'effectif')?.status).toBe('UNAVAILABLE');
    expect(result.details.find((d) => d.key === 'resultat_net')?.status).toBe('UNAVAILABLE');
  });

  it('keeps the provenance (source + date) of registry values', () => {
    const enriched: ScorableTarget = {
      ...alpha,
      effectif: 14,
      effectifSource: 'registre',
      effectifFetchedAt: new Date('2026-12-29T10:00:00.000Z'),
    };
    const result = computeScore(enriched, DEFAULT_PARAMS);
    const effectif = result.details.find((d) => d.key === 'effectif');
    expect(effectif?.source).toBe('registre');
    expect(effectif?.sourceDate).toBe('2026-12-29T10:00:00.000Z');
  });

  it('respects modified thresholds/weights without code changes', () => {
    const params = {
      ...DEFAULT_PARAMS,
      caMin: 100000,
      caMax: 500000, // Alpha's 1.2M CA no longer matches
      poidsChiffreAffaires: 10,
    };
    const result = computeScore(alpha, params);
    // matching = 20+25+15+10 = 70 ; known = 10+20+25+15+10 = 80 -> 87.5 -> 88
    expect(result.score).toBe(88);
  });
});
