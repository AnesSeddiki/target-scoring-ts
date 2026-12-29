export type Entity = 'Horus' | 'Strong';

export type CriterionStatus = 'MATCH' | 'NON_MATCH' | 'UNKNOWN' | 'UNAVAILABLE';

export interface CriterionDetail {
  key: string;
  label: string;
  weight: number;
  value: string | number | null;
  source: string | null;
  sourceDate: string | null;
  status: CriterionStatus;
}

export interface TargetListItem {
  id: number;
  siren: string;
  nom: string;
  entite: string;
  chiffreAffaires: number | null;
  effectif: number | null;
  naf: string | null;
  region: string | null;
  resultatNet: number | null;
  score: number | null;
  completeness: number;
  unavailableCriteria: string[];
  incompleteDueToUnavailable: boolean;
  lastCalculationAt: string | null;
}

export interface TargetDetail extends TargetListItem {
  effectifSource: string | null;
  effectifFetchedAt: string | null;
  resultatNetSource: string | null;
  resultatNetFetchedAt: string | null;
  lastEnrichmentStatus: string | null;
  details: CriterionDetail[];
}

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

export const TOKENS: Record<Entity, string> = {
  Horus: 'horus-token-poncelet',
  Strong: 'strong-token-poncelet',
};

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';

async function request<T>(entity: Entity, path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${TOKENS[entity]}`,
      ...(init?.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
      ...(init?.headers || {}),
    },
  });
  if (!response.ok) {
    let message = `Erreur ${response.status}`;
    try {
      const body = await response.json();
      message = body.message || body.error || message;
    } catch {
      // keep default message
    }
    throw new Error(message);
  }
  return response.json();
}

export const api = {
  listTargets: (entity: Entity) => request<TargetListItem[]>(entity, '/targets'),
  getTarget: (entity: Entity, id: number) =>
    request<TargetDetail>(entity, `/targets/${id}`),
  enrich: (entity: Entity, id: number, simulateFailure: boolean) =>
    request<unknown>(entity, `/targets/${id}/enrich${simulateFailure ? '?fail=1' : ''}`, {
      method: 'POST',
    }),
  recalculate: (entity: Entity, id: number) =>
    request<unknown>(entity, `/targets/${id}/recalculate`, { method: 'POST' }),
  recalculateAll: (entity: Entity) =>
    request<unknown>(entity, '/targets/recalculate-all', { method: 'POST' }),
  importCsv: (entity: Entity, file: File) => {
    const form = new FormData();
    form.append('file', file);
    return request<{ imported: number; skippedOtherEntity: number; skippedInvalid: number }>(
      entity,
      '/targets/import',
      { method: 'POST', body: form },
    );
  },
  getParams: (entity: Entity) => request<ScoringParams>(entity, '/scoring-params'),
  updateParams: (entity: Entity, params: ScoringParams) =>
    request<ScoringParams>(entity, '/scoring-params', {
      method: 'PATCH',
      body: JSON.stringify(params),
    }),
};

const moneyFormatter = new Intl.NumberFormat('fr-FR', {
  style: 'currency',
  currency: 'EUR',
  maximumFractionDigits: 0,
});

export function formatMoney(value: number | null): string {
  return value == null ? '—' : moneyFormatter.format(value);
}

export function formatDate(value: string | null): string {
  if (!value) return '';
  return new Intl.DateTimeFormat('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(new Date(value));
}

export function formatCriterionValue(detail: CriterionDetail): string {
  if (detail.value == null) return 'Non renseigné';
  if (detail.key === 'chiffre_affaires' || detail.key === 'resultat_net') {
    return formatMoney(detail.value as number);
  }
  if (detail.key === 'effectif') return `${detail.value} salariés`;
  return String(detail.value);
}
