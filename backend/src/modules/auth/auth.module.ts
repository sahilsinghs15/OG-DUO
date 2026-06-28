import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule, JwtModuleOptions } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';

import { AuthConfig } from '../../config/auth.config';
import { UserModule } from '../user/user.module';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { GoogleAuthService } from './google-auth.service';
import { TokenService } from './token.service';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { JwtStrategy } from './strategies/jwt.strategy';

/**
 * Auth scope wiring.
 *
 *  - UserModule re-exports the User repository for find-or-create.
 *  - JwtModule binds the signing secret + 15-min expiry once, so
 *    TokenService signs without repeating options.
 *  - JwtAuthGuard is registered as APP_GUARD → globally enforced,
 *    so every route is authenticated unless marked `@Public()`.
 *  - The Redis client is provided globally by RedisModule (imported in
 *    AppModule), so it needs no import here.
 */
@Module({
  imports: [
    UserModule,
    PassportModule.register({ defaultStrategy: 'jwt' }),
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService): JwtModuleOptions => {
        const auth = configService.getOrThrow<AuthConfig>('auth');
        return {
          secret: auth.jwtSecret,
          // `expiresIn` accepts a seconds-number or an `ms`-format string
          // (e.g. '15m'). Config types it as a plain string, so we assert
          // the `ms` template shape to satisfy @types/jsonwebtoken.
          signOptions: { expiresIn: auth.jwtExpiresIn as `${number}${'s' | 'm' | 'h' | 'd'}` },
        };
      },
    }),
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    GoogleAuthService,
    TokenService,
    JwtStrategy,
    { provide: APP_GUARD, useClass: JwtAuthGuard },
  ],
  // Re-export JwtModule + PassportModule so other modules (e.g. the
  // realtime gateway) can verify tokens with the same JwtService.
  exports: [AuthService, TokenService, GoogleAuthService, JwtModule, PassportModule],
})
export class AuthModule {}
