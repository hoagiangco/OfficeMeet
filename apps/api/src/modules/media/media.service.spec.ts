import { MeetingRole } from '@officemeet/shared';
import type { MediaProvider } from './interfaces/media-provider.interface.js';
import { MediaSessionRegistry } from './media-session.registry.js';
import { MediaService, defaultPermissionsFor } from './media.service.js';

function createMediaHarness() {
  const createJoinToken = vi.fn().mockResolvedValue('signed-livekit-token');
  const provider: MediaProvider = {
    clientUrl: 'ws://localhost:7880',
    createRoom: vi.fn().mockResolvedValue(undefined),
    createJoinToken,
    listParticipants: vi.fn().mockResolvedValue([
      {
        identity: 'user_1',
        displayName: 'Minh',
        role: MeetingRole.Host,
        joinedAt: new Date(),
      },
    ]),
    updatePermissions: vi.fn().mockResolvedValue(undefined),
    muteParticipantAudio: vi.fn().mockResolvedValue(undefined),
    removeParticipant: vi.fn().mockResolvedValue(undefined),
    endRoom: vi.fn().mockResolvedValue(undefined),
    verifyWebhook: vi.fn((rawBody: string) => {
      const parsed = JSON.parse(rawBody) as { id: string; type: 'participant_joined' | 'room_finished'; roomId: string };
      return Promise.resolve({
        id: parsed.id,
        type: parsed.type,
        createdAt: new Date(),
        roomId: parsed.roomId,
        participant: { identity: 'user_1', displayName: 'Minh' },
      });
    }),
  };

  const registry = new MediaSessionRegistry();
  const service = new MediaService(provider, registry);
  return { service, provider, registry, createJoinToken };
}

describe('MediaService', () => {
  it('issues join tokens with default role permissions through MediaProvider', async () => {
    const { service, createJoinToken } = createMediaHarness();
    const token = await service.createJoinToken({
      roomId: 'hop-1',
      identity: 'user_1',
      displayName: 'Minh',
      role: MeetingRole.Host,
    });

    expect(token).toBe('signed-livekit-token');
    expect(createJoinToken).toHaveBeenCalledWith({
      roomId: 'hop-1',
      identity: 'user_1',
      displayName: 'Minh',
      role: MeetingRole.Host,
      permissions: defaultPermissionsFor(MeetingRole.Host),
    });
  });

  it('verifies and processes webhooks idempotently and reconciles rooms', async () => {
    const { service, registry } = createMediaHarness();
    const first = await service.handleWebhook(
      JSON.stringify({ id: 'wh_1', type: 'participant_joined', roomId: 'hop-1' }),
      'Bearer sig',
    );
    const duplicate = await service.handleWebhook(
      JSON.stringify({ id: 'wh_1', type: 'participant_joined', roomId: 'hop-1' }),
      'Bearer sig',
    );

    expect(first.processed).toBe(true);
    expect(duplicate.processed).toBe(false);
    expect(service.listParticipants('hop-1')).toHaveLength(1);

    await service.reconcileAllRooms();
    expect(service.listParticipants('hop-1')).toHaveLength(1);

    await service.removeParticipant('hop-1', 'user_1');
    expect(service.listParticipants('hop-1')).toHaveLength(0);

    registry.onModuleDestroy();
  });
});
