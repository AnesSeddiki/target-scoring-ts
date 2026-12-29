import { Module } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { TargetsController } from './targets.controller';
import { TargetsService } from './targets.service';

@Module({
  controllers: [TargetsController],
  providers: [TargetsService, PrismaService],
})
export class TargetsModule {}
