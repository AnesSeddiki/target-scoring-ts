import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentEntity } from '../auth/current-entity.decorator';
import { Entity } from '../auth/auth.constants';
import { EntityGuard } from '../auth/entity.guard';
import { PatchScoringParamsDto } from './dto';
import { TargetsService } from './targets.service';

@ApiTags('Cibles')
@ApiBearerAuth()
@UseGuards(EntityGuard)
@Controller()
export class TargetsController {
  constructor(private readonly targetsService: TargetsService) {}

  @Get('targets')
  @ApiOperation({
    summary: 'Lister les cibles de l\'entité de l\'utilisateur, triées par score décroissant (avec complétude)',
  })
  list(@CurrentEntity() entity: Entity) {
    return this.targetsService.listForEntity(entity);
  }

  @Post('targets/import')
  @ApiOperation({
    summary: 'Importer un CSV (seules les lignes de l\'entité de l\'utilisateur sont importées)',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: { file: { type: 'string', format: 'binary' } },
    },
  })
  @UseInterceptors(FileInterceptor('file'))
  importCsv(
    @CurrentEntity() entity: Entity,
    @UploadedFile() file: Express.Multer.File,
  ) {
    if (!file) {
      throw new BadRequestException('CSV file is required (field name: file)');
    }
    return this.targetsService.importCsvBuffer(file.buffer, entity);
  }

  @Post('targets/recalculate-all')
  @ApiOperation({ summary: 'Recalculer toutes les cibles de l\'entité' })
  recalculateAll(@CurrentEntity() entity: Entity) {
    return this.targetsService.recalculateAll(entity);
  }

  @Get('targets/:id')
  @ApiOperation({
    summary: 'Détail d\'une cible : détail par critère (correspond, ne correspond pas, inconnu, indisponible) et origine de chaque valeur',
  })
  getOne(@CurrentEntity() entity: Entity, @Param('id', ParseIntPipe) id: number) {
    return this.targetsService.getForEntity(entity, id);
  }

  @Post('targets/:id/enrich')
  @ApiOperation({
    summary:
      'Enrichir depuis le registre (complète uniquement les données vides). En cas de panne, les critères concernés deviennent indisponibles sans bloquer le reste.',
  })
  @ApiQuery({
    name: 'fail',
    required: false,
    description: 'fail=1 simule une panne du registre',
  })
  enrich(
    @CurrentEntity() entity: Entity,
    @Param('id', ParseIntPipe) id: number,
    @Query('fail') fail?: string,
  ) {
    return this.targetsService.enrich(entity, id, fail === '1');
  }

  @Post('targets/:id/recalculate')
  @ApiOperation({ summary: 'Recalculer le score d\'une cible avec les paramètres actuels' })
  recalculate(
    @CurrentEntity() entity: Entity,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.targetsService.recalculate(entity, id);
  }

  @Get('scoring-params')
  @ApiOperation({ summary: 'Lire les poids et seuils de notation actuels' })
  getParams() {
    return this.targetsService.getParams();
  }

  @Patch('scoring-params')
  @ApiOperation({
    summary:
      'Modifier un poids ou un seuil (sans toucher au code). Toutes les cibles sont recalculées ; les anciens calculs gardent leur snapshot.',
  })
  updateParams(@Body() dto: PatchScoringParamsDto) {
    return this.targetsService.updateParams(dto);
  }
}
