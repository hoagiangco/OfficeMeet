import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { MEDIA_PROVIDER } from './interfaces/media-provider.interface.js';
import { MediaController } from './media.controller.js';
import { MediaSessionRegistry } from './media-session.registry.js';
import { MediaService } from './media.service.js';
import { LiveKitProvider } from './providers/livekit/livekit.provider.js';

/**
 * Swap the media server by changing `useClass` only.
 */
@Module({
  imports: [AuthModule],
  controllers: [MediaController],
  providers: [
    { provide: MEDIA_PROVIDER, useClass: LiveKitProvider },
    MediaSessionRegistry,
    MediaService,
  ],
  exports: [MediaService, MediaSessionRegistry],
})
export class MediaModule {}
