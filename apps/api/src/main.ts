import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  app.enableShutdownHooks();

  // За reverse proxy справжня адреса клієнта приходить у X-Forwarded-For.
  // TRUST_PROXY задає кількість довірених проксі перед API; без нього ліміти
  // запитів рахувалися б для адреси проксі, а не клієнта.
  const trustedProxies = Number(process.env.TRUST_PROXY ?? 0);
  if (Number.isInteger(trustedProxies) && trustedProxies > 0) {
    app.set('trust proxy', trustedProxies);
  }

  const config = new DocumentBuilder()
    .setTitle('MrochkoDent API')
    .setVersion('0.0.1')
    .addBearerAuth()
    .build();
  SwaggerModule.setup('docs', app, () =>
    SwaggerModule.createDocument(app, config),
  );

  await app.listen(process.env.API_PORT ?? 4000);
}
await bootstrap();
