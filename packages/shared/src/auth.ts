import { z } from 'zod';

export const PASSWORD_MIN_LENGTH = 8;
export const DISPLAY_NAME_MAX_LENGTH = 64;

const displayName = z
  .string()
  .trim()
  .min(1, 'Vui lòng nhập tên hiển thị')
  .max(DISPLAY_NAME_MAX_LENGTH, `Tên hiển thị tối đa ${DISPLAY_NAME_MAX_LENGTH} ký tự`);

export const registerSchema = z.object({
  email: z
    .email('Địa chỉ email không hợp lệ')
    .trim()
    .toLowerCase()
    .max(254, 'Địa chỉ email quá dài'),
  password: z
    .string()
    .min(PASSWORD_MIN_LENGTH, `Mật khẩu phải có ít nhất ${PASSWORD_MIN_LENGTH} ký tự`)
    .max(128, 'Mật khẩu tối đa 128 ký tự'),
  displayName,
});
export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
  email: z.email('Địa chỉ email không hợp lệ').trim().toLowerCase(),
  password: z.string().min(1, 'Vui lòng nhập mật khẩu').max(128, 'Mật khẩu tối đa 128 ký tự'),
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
