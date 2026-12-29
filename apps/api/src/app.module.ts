import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { TargetsModule } from './targets/targets.module';

@Module({
  imports: [TargetsModule],
  controllers: [AppController],
})
export class AppModule {}
