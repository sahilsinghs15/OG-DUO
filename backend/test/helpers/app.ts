import { ValidationPipe, VersioningType } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  FastifyAdapter,
  NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { IoAdapter } from '@nestjs/platform-socket.io';

import { AppModule } from '../../src/app.module';

/**
 * Boot a real OG DUO app for e2e tests — same wiring as src/main.ts
 * (Fastify + Socket.IO adapter + URI versioning + strict ValidationPipe),
 * listening on `port` so both HTTP (fetch) and WebSocket (socket.io-client)
 * exercise the genuine HTTP server.
 */
export async function createTestApp(
  port: number,
): Promise<NestFastifyApplication> {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();

  const app = moduleRef.createNestApplication<NestFastifyApplication>(
    new FastifyAdapter(),
    { logger: false },
  );

  app.useWebSocketAdapter(new IoAdapter(app));
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );
  app.enableCors({ origin: true });

  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  await app.listen(port, '0.0.0.0');
  return app;
}
