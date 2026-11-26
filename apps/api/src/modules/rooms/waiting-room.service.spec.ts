import { WaitingRoomService } from './waiting-room.service.js';

describe('WaitingRoomService', () => {
  it('enqueues waiting guests, admits or rejects them, and consumes admission once', () => {
    const service = new WaitingRoomService();

    expect(
      service.enqueue('hop-giao-ban', {
        identity: 'guest-1',
        displayName: 'Khách A',
        isGuest: true,
      }),
    ).toBe('WAITING');

    expect(service.listWaiting('hop-giao-ban')).toHaveLength(1);

    expect(service.decide('hop-giao-ban', 'guest-1', 'ADMIT')).toBe(true);
    expect(service.listWaiting('hop-giao-ban')).toHaveLength(0);
    expect(service.consumeAdmission('hop-giao-ban', 'guest-1')).toBe(true);
    expect(service.consumeAdmission('hop-giao-ban', 'guest-1')).toBe(false);
  });
});
