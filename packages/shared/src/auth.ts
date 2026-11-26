import { z } from 'zod';

export const PASSWORD_MIN_LENGTH = 8;
export const DISPLAY_NAME_MAX_LENGTH = 64;

const displayName = z.string().trim().min(1).max(DISPLAY_NAME_MAX_LENGTH);

export const registerSchema = z.object({
  email: z.email().trim().toLowerCase().max(254),
  password: z.string().min(PASSWORD_MIN_LENGTH).max(128),
  displayName,
});
export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
  email: z.email().trim().toLowerCase(),
  password: z.string().min(1).max(128),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const guestSessionSchema = z.object({
  displayName,
});
export type GuestSessionInput = z.infer<typeof guestSessionSchema>;

export interface UserDto {
  id: string;
  email: string;
  displayName: string;
}

export interface AuthResponse {
  accessToken: string;
  /** Access token lifetime in seconds */
  expiresIn: number;
  user: UserDto;
}

export interface GuestSessionResponse {
  guestToken: string;
  expiresIn: number;
  guest: { id: string; displayName: string };
}

/** JWT payload shared by api (issuer) and web (decoding only, never trusted). */
export type TokenKind = 'user' | 'guest';

export interface AccessTokenPayload {
  sub: string;
  kind: TokenKind;
  name: string;
}
