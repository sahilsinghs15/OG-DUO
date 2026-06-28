import { NestFactory } from '@nestjs/core';
import { ValidationPipe, Logger, VersioningType } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  FastifyAdapter,
  NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { IoAdapter } from '@nestjs/platform-socket.io';
import { AppModule } from './app.module';

/**
 * OG DUO bootstrap.
 *
 * Built on the Fastify HTTP engine for high request throughput at
 * 100k+ DAU. No Express-specific APIs are used anywhere in the app
 * so the adapter stays cleanly swappable and the radix-tree router
 * advantages are preserved.
 */
async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    new FastifyAdapter({
      // Trust the reverse proxy in front of the cluster so client IPs
      // (needed for Duo Beacon rate limiting) resolve correctly.
      trustProxy: true,
    }),
    { bufferLogs: true },
  );

  const config = app.get(ConfigService);
  const port = config.get<number>('PORT', 3000);

  // Socket.IO realtime adapter, bound to the same Fastify HTTP server.
  app.useWebSocketAdapter(new IoAdapter(app));

  // URI-based API versioning → routes resolve under `/v1/...`.
  app.enableVersioning({
    type: VersioningType.URI,
    defaultVersion: '1',
  });

  // Strict global payload protection. `whitelist` strips unknown
  // properties; `forbidNonWhitelisted` rejects them outright so no
  // unexpected field ever reaches a service or entity.
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );

  // Developmental CORS — permissive for local clients. Lock the
  // origin list down per environment before any public deployment.
  app.enableCors({
    origin: true,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  });

  app.enableShutdownHooks();

  // Bind to 0.0.0.0 so the listener is reachable from Docker bridges
  // and LAN devices, not just loopback.
  await app.listen(port, '0.0.0.0');
  Logger.log(`OG DUO API listening on http://0.0.0.0:${port}`, 'Bootstrap');
}

void bootstrap();
