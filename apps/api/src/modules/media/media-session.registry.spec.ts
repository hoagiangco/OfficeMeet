import { MeetingRole } from '@officemeet/shared';
import { MediaSessionRegistry } from './media-session.registry.js';

describe('MediaSessionRegistry', () => {
  it('tracks joined participants and deduplicates webhook events by id', () => {
    const registry = new MediaSessionRegistry();
    const first = registry.handleWebhookEvent({
      id: 'evt-1',
      type: 'participant_joined',
      createdAt: new Date(),
      roomId: 'daily-standup',
      participant: { identity: 'user-1', displayName: 'Minh' },
    });
    const duplicate = registry.handleWebhookEvent({
      id: 'evt-1',
      type: 'participant_joined',
      createdAt: new Date(),
      roomId: 'daily-standup',
      participant: { identity: 'user-1', displayName: 'Minh' },
    });

    expect(first).toBe(true);
    expect(duplicate).toBe(false);
    expect(registry.listRoomParticipants('daily-standup')).toHaveLength(1);
    registry.onModuleDestroy();
  });

  it('keeps disconnected participant during grace period and cancels eviction on reconnect', () => {
    vi.useFakeTimers();
    const registry = new MediaSessionRegistry();
    registry.setDisconnectGraceMs(60_000);

    registry.recordJoin({
      roomId: 'room-a',
      identity: 'host-1',
      displayName: 'Host',
      role: MeetingRole.Host,
    });
    registry.recordDisconnect('room-a', 'host-1');

    expect(registry.listRoomParticipants('room-a')[0]?.connectionState).toBe('DISCONNECTED_GRACE');

    // Reconnect before grace period expires
    vi.advanceTimersByTime(30_000);
    registry.recordJoin({
      roomId: 'room-a',
      identity: 'host-1',
      displayName: 'Host',
      role: MeetingRole.Host,
    });
    expect(registry.listRoomParticipants('room-a')[0]?.connectionState).toBe('CONNECTED');

    // Disconnect again and let grace period expire
    registry.recordDisconnect('room-a', 'host-1');
    vi.advanceTimersByTime(61_000);
    expect(registry.listRoomParticipants('room-a')).toHaveLength(0);

    registry.onModuleDestroy();
    vi.useRealTimers();
  });

  it('auto-transfers Host role to a connected Moderator when Host grace period expires', () => {
    vi.useFakeTimers();
    const registry = new MediaSessionRegistry();
    registry.setDisconnectGraceMs(60_000);

    const events: Array<{ newHostIdentity: string | null }> = [];
    registry.onHostAutoTransfer((evt) => events.push({ newHostIdentity: evt.newHostIdentity }));

    registry.recordJoin({
      roomId: 'room-b',
      identity: 'host-1',
      displayName: 'Host',
      role: MeetingRole.Host,
    });
    registry.recordJoin({
      roomId: 'room-b',
      identity: 'mod-1',
      displayName: 'Co-Host',
      role: MeetingRole.Moderator,
    });

    registry.recordDisconnect('room-b', 'host-1');
    vi.advanceTimersByTime(61_000);

    const remaining = registry.listRoomParticipants('room-b');
    expect(remaining).toHaveLength(1);
    expect(remaining[0]?.identity).toBe('mod-1');
    expect(remaining[0]?.role).toBe(MeetingRole.Host);
    expect(events).toEqual([{ newHostIdentity: 'mod-1' }]);

    registry.onModuleDestroy();
    vi.useRealTimers();
  });
});
