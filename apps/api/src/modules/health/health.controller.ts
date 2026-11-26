import { Controller, Get, Header, ServiceUnavailableException } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { MediaSessionRegistry } from '../media/media-session.registry.js';
import { PrismaService } from '../prisma/prisma.service.js';

@SkipThrottle()
@Controller('health')
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly mediaRegistry: MediaSessionRegistry,
  ) {}

  @Get()
  async check() {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
    } catch {
      throw new ServiceUnavailableException({ status: 'error', database: 'down' });
    }
    return {
      status: 'ok',
      database: 'up',
      media: this.mediaRegistry.metricsSnapshot(),
      time: new Date().toISOString(),
    };
  }

  /**
   * Prometheus text exposition endpoint scraped by infrastructure/monitoring/prometheus.yml.
   */
  @Get('metrics')
  @Header('content-type', 'text/plain; version=0.0.4; charset=utf-8')
  async metrics(): Promise<string> {
    let dbUp = 1;
    try {
      await this.prisma.$queryRaw`SELECT 1`;
    } catch {
      dbUp = 0;
    }
    const mem = process.memoryUsage();
    const media = this.mediaRegistry.metricsSnapshot();
    const lines = [
      '# HELP officemeet_up Whether the OfficeMeet API server is healthy.',
      '# TYPE officemeet_up gauge',
      `officemeet_up 1`,
      '# HELP officemeet_db_up Whether PostgreSQL is reachable from the API.',
      '# TYPE officemeet_db_up gauge',
      `officemeet_db_up ${dbUp}`,
      '# HELP officemeet_active_rooms Number of active media rooms tracked by the API.',
      '# TYPE officemeet_active_rooms gauge',
      `officemeet_active_rooms ${media.activeRooms}`,
      '# HELP officemeet_connected_participants Number of currently connected media participants.',
      '# TYPE officemeet_connected_participants gauge',
      `officemeet_connected_participants ${media.connectedParticipants}`,
      '# HELP officemeet_grace_participants Number of participants in disconnect grace period.',
      '# TYPE officemeet_grace_participants gauge',
      `officemeet_grace_participants ${media.graceParticipants}`,
      '# HELP officemeet_process_rss_bytes Resident set size memory in bytes.',
      '# TYPE officemeet_process_rss_bytes gauge',
      `officemeet_process_rss_bytes ${mem.rss}`,
      '# HELP officemeet_process_uptime_seconds Node.js process uptime in seconds.',
      '# TYPE officemeet_process_uptime_seconds counter',
      `officemeet_process_uptime_seconds ${Math.floor(process.uptime())}`,
    ];
    return `${lines.join('\n')}\n`;
  }
}
