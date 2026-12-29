'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api, Entity, ScoringParams } from '@/lib/api';

const EMPTY: ScoringParams = {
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

export default function ParamsPage() {
  const [entity, setEntity] = useState<Entity>('Horus');
  const [params, setParams] = useState<ScoringParams>(EMPTY);
  const [prefixesText, setPrefixesText] = useState('62, 63');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    const saved = window.localStorage.getItem('entity');
    const current: Entity = saved === 'Strong' ? 'Strong' : 'Horus';
    setEntity(current);
    api
      .getParams(current)
      .then((data) => {
        setParams(data);
        setPrefixesText(data.nafPrefixes.join(', '));
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Erreur'))
      .finally(() => setLoading(false));
  }, []);

  const setNumberField =
    (field: keyof ScoringParams) => (event: React.ChangeEvent<HTMLInputElement>) => {
      setParams((current) => ({ ...current, [field]: Number(event.target.value) }));
    };

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      const updated = await api.updateParams(entity, {
        ...params,
        nafPrefixes: prefixesText
          .split(',')
          .map((prefix) => prefix.trim())
          .filter(Boolean),
      });
      setParams(updated);
      setPrefixesText(updated.nafPrefixes.join(', '));
      setSuccess(
        'Paramètres enregistrés. Toutes les cibles ont été recalculées avec les nouveaux poids et seuils (les anciens calculs restent conservés avec leur snapshot).',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de l\'enregistrement');
    } finally {
      setSaving(false);
    }
  };

  const numberField = (
    label: string,
    field: keyof ScoringParams,
    step?: number,
  ) => (
    <div className="field" key={field}>
      <label htmlFor={field}>{label}</label>
      <input
        id={field}
        type="number"
        step={step ?? 1}
        min={0}
        value={Number(params[field])}
        onChange={setNumberField(field)}
        required
      />
    </div>
  );

  return (
    <>
      <header className="app-header">
        <div className="app-header-inner">
          <div className="app-title">
            Groupe Poncelet <span>— Paramètres de notation</span>
          </div>
          <Link href="/">← Retour aux cibles</Link>
        </div>
      </header>

      <main className="page">
        <div className="toolbar">
          <div>
            <h1>Poids et seuils</h1>
            <div className="hint">
              Modifiables sans toucher au code. Entité connectée : {entity} (basculez sur la page
              des cibles).
            </div>
          </div>
        </div>

        {error && <div className="alert alert-error">{error}</div>}
        {success && <div className="alert alert-success">{success}</div>}

        {loading ? (
          <div className="card empty-state">Chargement des paramètres…</div>
        ) : (
          <form onSubmit={handleSave}>
            <section className="card form-section">
              <h2>Poids des critères</h2>
              <div className="form-grid">
                {numberField("Chiffre d'affaires", 'poidsChiffreAffaires')}
                {numberField('Effectif', 'poidsEffectif')}
                {numberField('Code NAF', 'poidsNaf')}
                {numberField('Région', 'poidsRegion')}
                {numberField('Résultat net', 'poidsResultatNet')}
              </div>
            </section>

            <section className="card form-section">
              <h2>Seuils</h2>
              <div className="form-grid">
                {numberField("Chiffre d'affaires minimum (€)", 'caMin')}
                {numberField("Chiffre d'affaires maximum (€)", 'caMax')}
                {numberField('Effectif minimum', 'effectifMin')}
                {numberField('Effectif maximum', 'effectifMax')}
                <div className="field">
                  <label htmlFor="nafPrefixes">Préfixes NAF (séparés par des virgules)</label>
                  <input
                    id="nafPrefixes"
                    type="text"
                    value={prefixesText}
                    onChange={(event) => setPrefixesText(event.target.value)}
                    required
                  />
                </div>
                <div className="field">
                  <label htmlFor="regionCible">Région cible</label>
                  <input
                    id="regionCible"
                    type="text"
                    value={params.regionCible}
                    onChange={(event) =>
                      setParams((current) => ({ ...current, regionCible: event.target.value }))
                    }
                    required
                  />
                </div>
              </div>
              <p className="muted" style={{ marginTop: 12, marginBottom: 0 }}>
                Le résultat net correspond lorsqu&apos;il est positif. Un critère sans donnée est
                ignoré (poids renormalisés) : le score est toujours affiché avec sa complétude.
              </p>
            </section>

            <button className="btn btn-primary" disabled={saving} type="submit">
              {saving ? 'Enregistrement…' : 'Enregistrer et recalculer'}
            </button>
          </form>
        )}
      </main>
    </>
  );
}
