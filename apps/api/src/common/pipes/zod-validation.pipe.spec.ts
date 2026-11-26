import { BadRequestException } from '@nestjs/common';
import { createRoomSchema, registerSchema, roomIdParamSchema } from '@officemeet/shared';
import { ZodValidationPipe } from './zod-validation.pipe.js';

describe('ZodValidationPipe', () => {
  it('normalizes and validates room code params', () => {
    const pipe = new ZodValidationPipe(roomIdParamSchema);
    expect(pipe.transform('  Hop-Giao-Ban-01  ')).toBe('hop-giao-ban-01');
    expect(() => pipe.transform('ab')).toThrow(BadRequestException);
    expect(() => pipe.transform('invalid space!')).toThrow(BadRequestException);
  });

  it('applies defaults on createRoomSchema and rejects invalid registration input', () => {
    const roomPipe = new ZodValidationPipe(createRoomSchema);
    expect(roomPipe.transform({ name: 'Phòng Kỹ Thuật' })).toEqual({
      name: 'Phòng Kỹ Thuật',
      visibility: 'PUBLIC',
      waitingRoomEnabled: true,
      maxParticipants: 50,
    });

    const regPipe = new ZodValidationPipe(registerSchema);
    expect(() =>
      regPipe.transform({ email: 'not-an-email', password: '123', displayName: '' }),
    ).toThrow(BadRequestException);
  });
});
