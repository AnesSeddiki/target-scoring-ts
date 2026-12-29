import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { Target } from '@prisma/client';
import { parse } from 'csv-parse/sync';
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { Entity } from '../auth/auth.constants';
import { PrismaService } from '../prisma/prisma.service';
import {
  computeScore,
  CriterionKey,
  DEFAULT_PARAMS,
  ScoreResult,
  ScoringParams,
} from '../scoring/scoring';
import { PatchScoringParamsDto } from './dto';

type TargetWithLastCalculation = Target & {
  calculations: Array<Record<string, any>>;
};

interface CsvRow {
  siren: string;
  nom: string;
  entite: string;
  chiffre_affaires?: string;
  effectif?: string;
  naf?: string;
  region?: string;
  resultat_net?: string;
}

@Injectable()
export class TargetsService implements OnModuleInit {
  private readonly logger = new Logger(TargetsService.name);

  constructor(private readonly prisma: PrismaService) {}

  // ---------------------------------------------------------------- seeding
  async onModuleInit() {
    for (let attempt = 1; attempt <= 15; attempt++) {
      try {
        await this.prisma.$queryRaw`SELECT 1`;
        break;
      } catch {
        if (attempt === 15) {
          this.logger.error('Database unreachable, skipping seed');
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
    }
    try {
      await this.ensureParams();
      const count = await this.prisma.target.count();
      if (count === 0) {
        const csvPath = [
          join(process.cwd(), 'data', 'targets.csv'),
          join(__dirname, '..', '..', 'data', 'targets.csv'),
        ].find((candidate) => existsSync(candidate));
        if (csvPath) {
          await this.importCsvBuffer(readFileSync(csvPath));
          this.logger.log('Seeded sample targets from data/targets.csv');
        }
      }
    } catch (error) {
      this.logger.error(`Seed failed: ${(error as Error).message}`);
    }
  }

  // ------------------------------------------------------------------ params
  async ensureParams() {
    return this.prisma.scoringParams.upsert({
      where: { id: 1 },
      create: { id: 1, ...DEFAULT_PARAMS, nafPrefixes: DEFAULT_PARAMS.nafPrefixes },
      update: {},
    });
  }

  private toScoringParams(row: Record<string, any>): ScoringParams {
    return {
      poidsChiffreAffaires: row.poidsChiffreAffaires,
      poidsEffectif: row.poidsEffectif,
      poidsNaf: row.poidsNaf,
      poidsRegion: row.poidsRegion,
      poidsResultatNet: row.poidsResultatNet,
      caMin: row.caMin,
      caMax: row.caMax,
      effectifMin: row.effectifMin,
      effectifMax: row.effectifMax,
      nafPrefixes: Array.isArray(row.nafPrefixes)
        ? row.nafPrefixes
        : DEFAULT_PARAMS.nafPrefixes,
      regionCible: row.regionCible,
    };
  }

  async getParams() {
    const row = await this.ensureParams();
    return this.toScoringParams(row as any);
  }

  async updateParams(dto: PatchScoringParamsDto) {
    await this.ensureParams();
    const updated = await this.prisma.scoringParams.update({
      where: { id: 1 },
      data: dto,
    });
    // Scoring params are group-wide configuration: every target is recalculated
    // with the new weights so existing scores do not go stale. Past calculations
    // keep their own snapshot and stay replayable.
    const targets = await this.prisma.target.findMany();
    for (const target of targets) {
      await this.computeAndSave(target, 'params_change', this.unavailableFrom(target));
    }
    return this.toScoringParams(updated as any);
  }

  // ---------------------------------------------------------------- scoring
  private unavailableFrom(target: Target): CriterionKey[] {
    if (target.lastEnrichmentStatus !== 'failed') return [];
    const unavailable: CriterionKey[] = [];
    if (target.effectif == null) unavailable.push('effectif');
    if (target.resultatNet == null) unavailable.push('resultat_net');
    return unavailable;
  }

  private inputsSnapshot(target: Target) {
    return {
      siren: target.siren,
      nom: target.nom,
      entite: target.entite,
      chiffreAffaires: target.chiffreAffaires,
      chiffreAffairesSource: target.chiffreAffaires != null ? 'csv' : null,
      effectif: target.effectif,
      effectifSource: target.effectifSource,
      effectifFetchedAt: target.effectifFetchedAt?.toISOString() ?? null,
      naf: target.naf,
      nafSource: target.naf != null ? 'csv' : null,
      region: target.region,
      regionSource: target.region != null ? 'csv' : null,
      resultatNet: target.resultatNet,
      resultatNetSource: target.resultatNetSource,
      resultatNetFetchedAt: target.resultatNetFetchedAt?.toISOString() ?? null,
    };
  }

  async computeAndSave(
    target: Target,
    trigger: string,
    unavailableFields: CriterionKey[] = [],
  ) {
    const paramsRow = await this.ensureParams();
    const params = this.toScoringParams(paramsRow as any);
    const result: ScoreResult = computeScore(target, params, unavailableFields);
    const calculation = await this.prisma.scoreCalculation.create({
      data: {
        targetId: target.id,
        score: result.score,
        completeness: result.completeness,
        inputs: this.inputsSnapshot(target) as any,
        params: params as any,
        details: result.details as any,
        unavailableCriteria: result.unavailableCriteria as any,
        trigger,
      },
    });
    return calculation;
  }

  // ------------------------------------------------------------------ reads
  private toListItem(row: TargetWithLastCalculation, params: ScoringParams) {
    const latest = row.calculations[0];
    const fallback: ScoreResult = latest
      ? (null as any)
      : computeScore(row, params, this.unavailableFrom(row));
    return {
      ...row,
      calculations: undefined,
      score: latest ? latest.score : fallback.score,
      completeness: latest ? latest.completeness : fallback.completeness,
      unavailableCriteria: latest
        ? latest.unavailableCriteria
        : fallback.unavailableCriteria,
      incompleteDueToUnavailable: latest
        ? (latest.unavailableCriteria as string[])?.length > 0
        : fallback.unavailableCriteria.length > 0,
      latestCalculationAt: latest ? latest.createdAt : null,
    };
  }

  async listForEntity(entity: Entity) {
    const params = await this.getParams();
    const rows = (await this.prisma.target.findMany({
      where: { entite: entity },
      include: {
        calculations: { orderBy: { createdAt: 'desc' }, take: 1 },
      },
    })) as unknown as TargetWithLastCalculation[];
    const items = rows.map((row) => this.toListItem(row, params));
    items.sort((a, b) => {
      if (a.score == null && b.score == null) return a.nom.localeCompare(b.nom);
      if (a.score == null) return 1;
      if (b.score == null) return -1;
      if (b.score !== a.score) return b.score - a.score;
      if (b.completeness !== a.completeness) return b.completeness - a.completeness;
      return a.nom.localeCompare(b.nom);
    });
    return items;
  }

  async findTargetOrThrow(entity: Entity, id: number): Promise<Target> {
    const target = await this.prisma.target.findUnique({ where: { id } });
    if (!target) {
      throw new NotFoundException(`Target ${id} not found`);
    }
    if (target.entite !== entity) {
      throw new ForbiddenException(
        `Target ${id} belongs to entity ${target.entite}; entity ${entity} cannot access it`,
      );
    }
    return target;
  }

  async getForEntity(entity: Entity, id: number) {
    const target = await this.findTargetOrThrow(entity, id);
    let calculation = await this.prisma.scoreCalculation.findFirst({
      where: { targetId: id },
      orderBy: { createdAt: 'desc' },
    });
    if (!calculation) {
      calculation = await this.computeAndSave(
        target,
        'detail',
        this.unavailableFrom(target),
      );
    }
    return {
      ...target,
      score: calculation.score,
      completeness: calculation.completeness,
      unavailableCriteria: calculation.unavailableCriteria,
      incompleteDueToUnavailable:
        (calculation.unavailableCriteria as string[])?.length > 0,
      details: calculation.details,
      lastCalculation: calculation,
    };
  }

  // ------------------------------------------------------------- recalculate
  async recalculate(entity: Entity, id: number, trigger = 'manual') {
    const target = await this.findTargetOrThrow(entity, id);
    const calculation = await this.computeAndSave(
      target,
      trigger,
      this.unavailableFrom(target),
    );
    return { target, calculation };
  }

  async recalculateAll(entity: Entity) {
    const targets = await this.prisma.target.findMany({
      where: { entite: entity },
    });
    for (const target of targets) {
      await this.computeAndSave(target, 'manual_bulk', this.unavailableFrom(target));
    }
    return { recalculated: targets.length, entity };
  }

  // -------------------------------------------------------------- enrichment
  async enrich(entity: Entity, id: number, simulateFailure = false) {
    const target = await this.findTargetOrThrow(entity, id);
    const baseUrl = process.env.REGISTRE_URL || 'http://localhost:4001';
    let updated: Target;
    let enrichmentStatus: 'success' | 'failed';
    let unavailable: CriterionKey[] = [];

    try {
      const timeoutSignal =
        typeof (AbortSignal as any).timeout === 'function'
          ? (AbortSignal as any).timeout(2500)
          : undefined;
      const response = await fetch(`${baseUrl}/registre/${target.siren}`, {
        signal: timeoutSignal,
        headers: simulateFailure ? { 'x-simulate-failure': '1' } : undefined,
      });
      if (!response.ok) {
        throw new Error(`Registre responded ${response.status}`);
      }
      const data = (await response.json()) as {
        effectif?: number | null;
        resultat_net?: number | null;
      };
      const now = new Date();
      // The external source only completes empty values; it never overwrites.
      updated = await this.prisma.target.update({
        where: { id: target.id },
        data: {
          lastEnrichmentStatus: 'success',
          lastEnrichmentAt: now,
          lastEnrichmentError: null,
          ...(target.effectif == null && typeof data.effectif === 'number'
            ? {
                effectif: data.effectif,
                effectifSource: 'registre',
                effectifFetchedAt: now,
              }
            : {}),
          ...(target.resultatNet == null && typeof data.resultat_net === 'number'
            ? {
                resultatNet: data.resultat_net,
                resultatNetSource: 'registre',
                resultatNetFetchedAt: now,
              }
            : {}),
        },
      });
      enrichmentStatus = 'success';
    } catch (error) {
      // A registry outage must not block the rest of the application: we record
      // the failed attempt, mark still-empty fields unavailable, and recalculate.
      const message = error instanceof Error ? error.message : 'Registre unavailable';
      updated = await this.prisma.target.update({
        where: { id: target.id },
        data: {
          lastEnrichmentStatus: 'failed',
          lastEnrichmentAt: new Date(),
          lastEnrichmentError: message,
        },
      });
      enrichmentStatus = 'failed';
      unavailable = this.unavailableFrom(updated);
      this.logger.warn(`Enrichment failed for SIREN ${target.siren}: ${message}`);
    }

    const calculation = await this.computeAndSave(updated, 'enrichment', unavailable);
    return {
      target: updated,
      calculation,
      enrichmentStatus,
      unavailableCriteria: calculation.unavailableCriteria,
      incompleteDueToUnavailable:
        (calculation.unavailableCriteria as string[])?.length > 0,
    };
  }

  // -------------------------------------------------------------------- CSV
  private parseIntOrNull(value: string | undefined): number | null {
    if (value == null || value.trim() === '') return null;
    const parsed = Number.parseInt(value, 10);
    return Number.isNaN(parsed) ? null : parsed;
  }

  async importCsvBuffer(buffer: Buffer, callerEntity?: Entity) {
    let rows: CsvRow[];
    try {
      rows = parse(buffer.toString('utf-8'), {
        columns: true,
        trim: true,
        skip_empty_lines: true,
      }) as CsvRow[];
    } catch {
      throw new BadRequestException('Invalid CSV file');
    }

    const result = { imported: 0, skippedOtherEntity: 0, skippedInvalid: 0 };
    for (const row of rows) {
      if (!row.siren || !row.nom || !row.entite) {
        result.skippedInvalid++;
        continue;
      }
      if (callerEntity && row.entite !== callerEntity) {
        result.skippedOtherEntity++;
        continue;
      }
      const existing = await this.prisma.target.findUnique({
        where: { siren: row.siren },
      });
      if (existing && existing.entite !== row.entite) {
        result.skippedOtherEntity++;
        continue;
      }

      const parsedFields = {
        nom: row.nom,
        entite: row.entite,
        chiffreAffaires: this.parseIntOrNull(row.chiffre_affaires),
        effectif: this.parseIntOrNull(row.effectif),
        naf: row.naf?.trim() ? row.naf.trim() : null,
        region: row.region?.trim() ? row.region.trim() : null,
        resultatNet: this.parseIntOrNull(row.resultat_net),
      };

      let target: Target;
      if (!existing) {
        target = await this.prisma.target.create({
          data: {
            siren: row.siren,
            ...parsedFields,
            ...(parsedFields.effectif != null ? { effectifSource: 'csv' } : {}),
            ...(parsedFields.resultatNet != null
              ? { resultatNetSource: 'csv' }
              : {}),
          },
        });
      } else {
        // On update only overwrite with values present in the row.
        const data: Record<string, any> = { nom: parsedFields.nom };
        if (parsedFields.chiffreAffaires != null) data.chiffreAffaires = parsedFields.chiffreAffaires;
        if (parsedFields.effectif != null) {
          data.effectif = parsedFields.effectif;
          data.effectifSource = 'csv';
          data.effectifFetchedAt = null;
        }
        if (parsedFields.naf != null) data.naf = parsedFields.naf;
        if (parsedFields.region != null) data.region = parsedFields.region;
        if (parsedFields.resultatNet != null) {
          data.resultatNet = parsedFields.resultatNet;
          data.resultatNetSource = 'csv';
          data.resultatNetFetchedAt = null;
        }
        target = await this.prisma.target.update({
          where: { siren: row.siren },
          data,
        });
      }
      await this.computeAndSave(target, 'import', this.unavailableFrom(target));
      result.imported++;
    }
    return result;
  }
}
