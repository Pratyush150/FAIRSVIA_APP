import { Module } from '@nestjs/common';
import { LegalController } from './legal.controller';

/** Public, store-required pages outside the app (account deletion). */
@Module({ controllers: [LegalController] })
export class LegalModule {}
