import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.enableCors();
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, transform: true }),
  );

  const swaggerConfig = new DocumentBuilder()
    .setTitle('Poncelet — Notation de cibles d\'acquisition')
    .setDescription(
      'API de notation de cibles PME : import CSV, score pondéré avec complétude, ' +
        'enrichissement depuis le registre (source externe fictive), paramètres modifiables. ' +
        'Authentification démo : Bearer horus-token-poncelet ou Bearer strong-token-poncelet.',
    )
    .setVersion('1.0.0')
    .addBearerAuth()
    .build();
  const document = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup('api/docs', app, document);

  const port = Number(process.env.PORT || 4000);
  await app.listen(port);
  console.log(`API listening on http://localhost:${port} — Swagger: http://localhost:${port}/api/docs`);
}

bootstrap();
