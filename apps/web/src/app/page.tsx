'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  api,
  CriterionDetail,
  Entity,
  formatCriterionValue,
  formatDate,
  formatMoney,
  TargetDetail,
  TargetListItem,
} from '@/lib/api';

const STATUS_LABELS: Record<CriterionDetail['status'], string> = {
  MATCH: 'Correspond',
  NON_MATCH: 'Ne correspond pas',
  UNKNOWN: 'Inconnu',
  UNAVAILABLE: 'Indisponible',
};

function statusClass(status: CriterionDetail['status']): string {
  switch (status) {
    case 'MATCH':
      return 'badge badge-match';
    case 'NON_MATCH':
      return 'badge badge-non-match';
    case 'UNKNOWN':
      return 'badge badge-unknown';
    case 'UNAVAILABLE':
      return 'badge badge-unavailable';
  }
}

function basisText(item: TargetListItem): string {
  if (item.score == null) return 'aucun critère connu';
  return `calculé sur ${item.completeness} % des critères`;
}

export default function HomePage() {
  const [entity, setEntity] = useState<Entity>('Horus');
  const [targets, setTargets] = useState<TargetListItem[]>([]);
  const [selected, setSelected] = useState<TargetDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [simulateFailure, setSimulateFailure] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const saved = window.localStorage.getItem('entity');
    if (saved === 'Horus' || saved === 'Strong') setEntity(saved);
  }, []);

  const changeEntity = (next: Entity) => {
    setEntity(next);
    setSelected(null);
    window.localStorage.setItem('entity', next);
  };

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.listTargets(entity);
      setTargets(data);
      if (selected) {
        const refreshed = await api.getTarget(entity, selected.id);
        setSelected(refreshed);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur de chargement');
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entity]);

  useEffect(() => {
    reload();
  }, [reload]);

  const openTarget = async (id: number) => {
    setError(null);
    try {
      const detail = await api.getTarget(entity, id);
      setSelected(detail);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur');
    }
  };

  const refreshSelected = async () => {
    if (!selected) return;
    const detail = await api.getTarget(entity, selected.id);
    setSelected(detail);
  };

  const handleEnrich = async () => {
    if (!selected) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const result = (await api.enrich(entity, selected.id, simulateFailure)) as {
        enrichmentStatus?: string;
      };
      if (result.enrichmentStatus === 'failed' && simulateFailure) {
        setSuccess(
          'Le registre est indisponible : les critères concernés sont affichés « indisponible » et le score est recalculé sur les critères connus.',
        );
      } else {
        setSuccess('Enrichissement effectué depuis le registre.');
      }
      await refreshSelected();
      const data = await api.listTargets(entity);
      setTargets(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de l\'enrichissement');
    } finally {
      setBusy(false);
    }
  };

  const handleRecalculate = async () => {
    if (!selected) return;
    setBusy(true);
    setError(null);
    try {
      await api.recalculate(entity, selected.id);
      await refreshSelected();
      setTargets(await api.listTargets(entity));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors du recalcul');
    } finally {
      setBusy(false);
    }
  };

  const handleRecalculateAll = async () => {
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const result = (await api.recalculateAll(entity)) as { recalculated: number };
      setSuccess(`${result.recalculated} cible(s) recalculée(s).`);
      setTargets(await api.listTargets(entity));
      if (selected) await refreshSelected();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur');
    } finally {
      setBusy(false);
    }
  };

  const handleImport = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const result = await api.importCsv(entity, file);
      setSuccess(
        `Import terminé : ${result.imported} cible(s) importée(s)` +
          (result.skippedOtherEntity > 0
            ? `, ${result.skippedOtherEntity} ignorée(s) car autre entité`
            : '') +
          (result.skippedInvalid > 0 ? `, ${result.skippedInvalid} ligne(s) invalide(s)` : '') +
          '.',
      );
      setTargets(await api.listTargets(entity));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de l\'import');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <header className="app-header">
        <div className="app-header-inner">
          <div className="app-title">
            Groupe Poncelet <span>— Cibles d&apos;acquisition</span>
          </div>
          <div className="header-actions">
            <Link href="/params">Paramètres de notation</Link>
            <div className="entity-switch" aria-label="Choisir l'entité">
              {(['Horus', 'Strong'] as Entity[]).map((candidate) => (
                <button
                  key={candidate}
                  className={candidate === entity ? 'active' : ''}
                  onClick={() => changeEntity(candidate)}
                >
                  {candidate}
                </button>
              ))}
            </div>
          </div>
        </div>
      </header>

      <main className="page">
        <div className="toolbar">
          <div>
            <h1>Cibles — entité {entity}</h1>
            <div className="hint">
              Triées par score décroissant. Cliquez sur une ligne pour le détail par critère.
            </div>
          </div>
          <div className="toolbar-actions">
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,text/csv"
              style={{ display: 'none' }}
              onChange={handleImport}
            />
            <button className="btn" disabled={busy} onClick={() => fileInputRef.current?.click()}>
              Importer un CSV
            </button>
            <button className="btn" disabled={busy || loading} onClick={handleRecalculateAll}>
              Recalculer toutes les cibles
            </button>
          </div>
        </div>

        {error && <div className="alert alert-error">{error}</div>}
        {success && <div className="alert alert-success">{success}</div>}

        <div className="card table-wrap">
          {loading ? (
            <div className="empty-state">Chargement des cibles…</div>
          ) : targets.length === 0 ? (
            <div className="empty-state">Aucune cible pour l&apos;entité {entity}.</div>
          ) : (
            <table className="targets">
              <thead>
                <tr>
                  <th>Entreprise</th>
                  <th>Chiffre d&apos;affaires</th>
                  <th>Effectif</th>
                  <th>Code NAF</th>
                  <th>Région</th>
                  <th>Résultat net</th>
                  <th>Score</th>
                </tr>
              </thead>
              <tbody>
                {targets.map((target) => (
                  <tr key={target.id} onClick={() => openTarget(target.id)}>
                    <td>
                      <div className="target-name">{target.nom}</div>
                      <div className="target-siren">SIREN {target.siren}</div>
                    </td>
                    <td className="nowrap">{formatMoney(target.chiffreAffaires)}</td>
                    <td className="nowrap">
                      {target.effectif == null ? '—' : `${target.effectif} salariés`}
                    </td>
                    <td>{target.naf ?? '—'}</td>
                    <td>{target.region ?? '—'}</td>
                    <td className="nowrap">{formatMoney(target.resultatNet)}</td>
                    <td>
                      <span className="score-value">
                        {target.score == null ? '—' : `${target.score} %`}
                      </span>{' '}
                      <span className="score-detail">{basisText(target)}</span>
                      <div className="score-bar">
                        <div
                          className="score-bar-fill"
                          style={{ width: `${target.completeness}%` }}
                        />
                      </div>
                      {target.incompleteDueToUnavailable && (
                        <span className="score-warning">Score incomplet : source indisponible</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </main>

      {selected && (
        <>
          <div className="drawer-overlay" onClick={() => setSelected(null)} />
          <aside className="drawer" aria-label={`Détail de ${selected.nom}`}>
            <div className="drawer-header">
              <div>
                <h2>{selected.nom}</h2>
                <div className="muted">
                  SIREN {selected.siren} · Entité {selected.entite}
                </div>
              </div>
              <button className="drawer-close" onClick={() => setSelected(null)} aria-label="Fermer">
                ×
              </button>
            </div>
            <div className="drawer-body">
              <div className="drawer-score">
                <span className="big">{selected.score == null ? '—' : `${selected.score} %`}</span>
                <span className="muted">{basisText(selected)}</span>
              </div>
              {selected.incompleteDueToUnavailable && (
                <span className="score-warning">
                  Score incomplet : source registre indisponible lors du dernier enrichissement
                </span>
              )}

              {[...(selected.details || [])].map((detail) => (
                <div className="criterion" key={detail.key}>
                  <div className="criterion-head">
                    <span className="criterion-label">
                      {detail.label}{' '}
                      <span className="criterion-weight">(poids {detail.weight})</span>
                    </span>
                    <span className={statusClass(detail.status)}>
                      {STATUS_LABELS[detail.status]}
                    </span>
                  </div>
                  <div className="criterion-value">{formatCriterionValue(detail)}</div>
                  <div className="criterion-origin">
                    {detail.status === 'UNAVAILABLE'
                      ? 'Registre indisponible lors de la dernière tentative'
                      : detail.value == null
                        ? 'Origine : aucune donnée'
                        : `Origine : ${detail.source ?? 'csv'}${
                            detail.sourceDate ? ` · ${formatDate(detail.sourceDate)}` : ''
                          }`}
                  </div>
                </div>
              ))}

              <div className="drawer-actions">
                <label className="simulate-fail">
                  <input
                    type="checkbox"
                    checked={simulateFailure}
                    onChange={(event) => setSimulateFailure(event.target.checked)}
                  />
                  Simuler une panne du registre lors de l&apos;enrichissement
                </label>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button className="btn btn-primary" disabled={busy} onClick={handleEnrich}>
                    Enrichir depuis le registre
                  </button>
                  <button className="btn" disabled={busy} onClick={handleRecalculate}>
                    Recalculer
                  </button>
                </div>
              </div>

              {selected.lastEnrichmentStatus && (
                <div className="last-enrichment">
                  Dernier enrichissement :{' '}
                  {selected.lastEnrichmentStatus === 'failed' ? 'échec (registre indisponible)' : 'succès'}
                  {selected.lastEnrichmentStatus === 'failed' &&
                    ' — les champs vides concernés sont « indisponible », pas « inconnu ».'}
                </div>
              )}
            </div>
          </aside>
        </>
      )}
    </>
  );
}
