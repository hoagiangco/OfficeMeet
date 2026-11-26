import { SetMetadata } from '@nestjs/common';

export const ALLOW_GUEST_KEY = 'officemeet:allow-guest';

/** Lets guest tokens (people joining via invite link) through JwtAuthGuard. */
export const AllowGuest = () => SetMetadata(ALLOW_GUEST_KEY, true);
