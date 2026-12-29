import { ForbiddenException } from '@nestjs/common';
import { DEFAULT_PARAMS } from '../scoring/scoring';
import { TargetsService } from './targets.service';

function makeFakePrisma(targets: any[]) {
  const calculations: any[] = [];
  const paramsRow = { id: 1, ...DEFAULT_PARAMS };
  return {
    calculations,
    scoringParams: {
      upsert: jest.fn(async () => paramsRow),
      update: jest.fn(async ({ data }: any) => ({ ...paramsRow, ...data })),
      findUnique: jest.fn(async () => paramsRow),
    },
    target: {
      findUnique: jest.fn(async ({ where }: any) =>
        targets.find((t) => t.id === where.id || t.siren === where.siren) ?? null,
      ),
      findMany: jest.fn(async (args: any = {}) => {
        const rows = args.where?.entite
          ? targets.filter((t) => t.entite === args.where.entite)
          : targets;
        return rows.map((t) => ({ ...t, calculations: [] }));
      }),
      count: jest.fn(async () => targets.length),
      update: jest.fn(async ({ where, data }: any) => {
        const target = targets.find((t) => t.id === where.id);
        Object.assign(target, data);
        return target;
      }),
      create: jest.fn(async ({ data }: any) => {
        const target = { id: targets.length + 1, ...data };
        targets.push(target);
        return target;
      }),
    },
    scoreCalculation: {
      findFirst: jest.fn(async () => null),
      create: jest.fn(async ({ data }: any) => {
        const calculation = { id: calculations.length + 1, createdAt: new Date(), ...data };
        calculations.push(calculation);
        return calculation;
      }),
    },
  } as any;
}

const horusTarget = () => ({
  id: 1,
  siren: '111111111',
  nom: 'Alpha Logiciels',
  entite: 'Horus',
  chiffreAffaires: 1200000,
  effectif: 12,
  naf: '6201Z',
  region: 'Grand Est',
  resultatNet: 85000,
  effectifSource: 'csv',
  effectifFetchedAt: null,
  resultatNetSource: 'csv',
  resultatNetFetchedAt: null,
  lastEnrichmentStatus: null,
  lastEnrichmentAt: null,
  lastEnrichmentError: null,
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('TargetsService — entity permissions', () => {
  it('refuses access to a target of another entity (403)', async () => {
    const service = new TargetsService(makeFakePrisma([horusTarget()]));
    await expect(service.getForEntity('Strong', 1)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await expect(service.recalculate('Strong', 1)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await expect(service.enrich('Strong', 1)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('only lists targets of the caller entity', async () => {
    const strongTarget = { ...horusTarget(), id: 2, entite: 'Strong', siren: '222222222' };
    const service = new TargetsService(makeFakePrisma([horusTarget(), strongTarget]));
    const horusList = await service.listForEntity('Horus');
    expect(horusList.map((t) => t.siren)).toEqual(['111111111']);
  });
});

describe('TargetsService — enrichment & registry failure', () => {
  it('marks criteria unavailable (not unknown) when the registry is down, without failing', async () => {
    const delta = {
      ...horusTarget(),
      id: 4,
      siren: '444444444',
      nom: 'Delta Info',
      chiffreAffaires: 800000,
      effectif: null,
      effectifSource: null,
      naf: '6202A',
      resultatNet: null,
      resultatNetSource: null,
    };
    const prisma = makeFakePrisma([delta]);
    const service = new TargetsService(prisma);
    jest.spyOn(global, 'fetch').mockResolvedValue({ ok: false, status: 503 } as Response);

    const result = await service.enrich('Horus', 4);

    expect(result.enrichmentStatus).toBe('failed');
    expect(result.incompleteDueToUnavailable).toBe(true);
    expect(result.calculation.unavailableCriteria).toEqual(
      expect.arrayContaining(['effectif', 'resultat_net']),
    );
    const details = result.calculation.details as any[];
    expect(details.find((d) => d.key === 'effectif').status).toBe('UNAVAILABLE');
    // Known criteria still produce a score: registre outage does not block the app.
    expect(result.calculation.score).toBe(100);
    expect(result.calculation.completeness).toBe(70);
  });

  it('only fills empty values from the registry and stamps their provenance', async () => {
    const beta = {
      ...horusTarget(),
      id: 2,
      siren: '222222222',
      entite: 'Strong',
      effectif: 8, // already known: must not be overwritten
      effectifSource: 'csv',
      resultatNet: null,
      resultatNetSource: null,
    };
    const prisma = makeFakePrisma([beta]);
    const service = new TargetsService(prisma);
    jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({ siren: '222222222', effectif: 99, resultat_net: 42000 }),
    } as Response);

    const result = await service.enrich('Strong', 2);

    expect(result.enrichmentStatus).toBe('success');
    expect(result.target.effectif).toBe(8);
    expect(result.target.resultatNet).toBe(42000);
    expect(result.target.resultatNetSource).toBe('registre');
    expect(result.target.resultatNetFetchedAt).toBeInstanceOf(Date);
  });
});
