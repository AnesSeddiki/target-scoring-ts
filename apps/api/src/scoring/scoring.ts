export type CriterionKey =
  | 'chiffre_affaires'
  | 'effectif'
  | 'naf'
  | 'region'
  | 'resultat_net';

export type CriterionStatus = 'MATCH' | 'NON_MATCH' | 'UNKNOWN' | 'UNAVAILABLE';

export interface ScoringParams {
  poidsChiffreAffaires: number;
  poidsEffectif: number;
  poidsNaf: number;
  poidsRegion: number;
  poidsResultatNet: number;
  caMin: number;
  caMax: number;
  effectifMin: number;
  effectifMax: number;
  nafPrefixes: string[];
  regionCible: string;
}

export interface ScorableTarget {
  chiffreAffaires: number | null;
  effectif: number | null;
  naf: string | null;
  region: string | null;
  resultatNet: number | null;
  effectifSource?: string | null;
  effectifFetchedAt?: Date | string | null;
  resultatNetSource?: string | null;
  resultatNetFetchedAt?: Date | string | null;
}

export interface CriterionDetail {
  key: CriterionKey;
  label: string;
  weight: number;
  value: string | number | null;
  source: string | null;
  sourceDate: string | null;
  status: CriterionStatus;
}

export interface ScoreResult {
  score: number | null;
  completeness: number;
  knownWeight: number;
  matchingWeight: number;
  totalWeight: number;
  unavailableCriteria: CriterionKey[];
  details: CriterionDetail[];
}

export const DEFAULT_PARAMS: ScoringParams = {
  poidsChiffreAffaires: 30,
  poidsEffectif: 20,
  poidsNaf: 25,
  poidsRegion: 15,
  poidsResultatNet: 10,
  caMin: 500000,
  caMax: 2000000,
  effectifMin: 5,
  effectifMax: 30,
  nafPrefixes: ['62', '63'],
  regionCible: 'Grand Est',
};

function isoDate(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : String(value);
}

/**
 * Pure scoring function.
 *
 * status per criterion:
 *  - UNKNOWN     value is empty and the external source was never successfully
 *                queried for it during this calculation (data simply missing)
 *  - UNAVAILABLE value is empty but listed in `unavailableFields`, i.e. the
 *                registre was queried and failed
 * Unknown/unavailable criteria are excluded from the denominator (weights are
 * renormalized on the known criteria only).
 */
export function computeScore(
  target: ScorableTarget,
  params: ScoringParams,
  unavailableFields: CriterionKey[] = [],
): ScoreResult {
  const unavailable = new Set(unavailableFields);

  const definitions: Array<{
    key: CriterionKey;
    label: string;
    weight: number;
    value: string | number | null;
    source: string | null;
    sourceDate: string | null;
    matches: () => boolean;
  }> = [
    {
      key: 'chiffre_affaires',
      label: "Chiffre d'affaires",
      weight: params.poidsChiffreAffaires,
      value: target.chiffreAffaires,
      source: target.chiffreAffaires != null ? 'csv' : null,
      sourceDate: null,
      matches: () =>
        target.chiffreAffaires != null &&
        target.chiffreAffaires >= params.caMin &&
        target.chiffreAffaires <= params.caMax,
    },
    {
      key: 'effectif',
      label: 'Effectif',
      weight: params.poidsEffectif,
      value: target.effectif,
      source:
        target.effectif != null
          ? target.effectifSource ?? 'csv'
          : null,
      sourceDate: isoDate(target.effectifFetchedAt),
      matches: () =>
        target.effectif != null &&
        target.effectif >= params.effectifMin &&
        target.effectif <= params.effectifMax,
    },
    {
      key: 'naf',
      label: 'Code NAF',
      weight: params.poidsNaf,
      value: target.naf,
      source: target.naf != null ? 'csv' : null,
      sourceDate: null,
      matches: () =>
        target.naf != null &&
        params.nafPrefixes.some((prefix) => target.naf!.startsWith(prefix)),
    },
    {
      key: 'region',
      label: 'Région',
      weight: params.poidsRegion,
      value: target.region,
      source: target.region != null ? 'csv' : null,
      sourceDate: null,
      matches: () => target.region != null && target.region === params.regionCible,
    },
    {
      key: 'resultat_net',
      label: 'Résultat net',
      weight: params.poidsResultatNet,
      value: target.resultatNet,
      source:
        target.resultatNet != null
          ? target.resultatNetSource ?? 'csv'
          : null,
      sourceDate: isoDate(target.resultatNetFetchedAt),
      matches: () => target.resultatNet != null && target.resultatNet > 0,
    },
  ];

  const details: CriterionDetail[] = definitions.map((def) => {
    let status: CriterionStatus;
    if (def.value == null || def.value === '') {
      status = unavailable.has(def.key) ? 'UNAVAILABLE' : 'UNKNOWN';
    } else {
      status = def.matches() ? 'MATCH' : 'NON_MATCH';
    }
    return {
      key: def.key,
      label: def.label,
      weight: def.weight,
      value: def.value,
      source: def.source,
      sourceDate: def.sourceDate,
      status,
    };
  });

  const totalWeight = details.reduce((sum, d) => sum + d.weight, 0);
  const known = details.filter((d) => d.status === 'MATCH' || d.status === 'NON_MATCH');
  const knownWeight = known.reduce((sum, d) => sum + d.weight, 0);
  const matchingWeight = details
    .filter((d) => d.status === 'MATCH')
    .reduce((sum, d) => sum + d.weight, 0);
  const unavailableCriteria = details
    .filter((d) => d.status === 'UNAVAILABLE')
    .map((d) => d.key);

  return {
    // No known criterion => no score at all (null), not 0%.
    score: knownWeight === 0 ? null : Math.round((matchingWeight / knownWeight) * 100),
    completeness: totalWeight === 0 ? 0 : Math.round((knownWeight / totalWeight) * 100),
    knownWeight,
    matchingWeight,
    totalWeight,
    unavailableCriteria,
    details,
  };
}
