import { z } from 'zod';
import { DISPLAY_NAME_MAX_LENGTH } from './auth.js';
import type { MeetingRole } from './roles.js';

export const ROOM_CODE_REGEX = /^[a-z0-9][a-z0-9-]{1,46}[a-z0-9]$/;

export const roomIdParamSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(ROOM_CODE_REGEX, 'Mã phòng phải từ 3–48 ký tự gồm chữ thường, chữ số hoặc dấu gạch ngang');

export const joinMediaRoomSchema = z.object({
  displayName: z.string().trim().min(1).max(DISPLAY_NAME_MAX_LENGTH).optional(),
  password: z.string().max(128).optional(),
});
export type JoinMediaRoomInput = z.infer<typeof joinMediaRoomSchema>;

export interface MediaJoinResponse {
  roomId: string;
  serverUrl: string;
  token: string;
  identity: string;
  displayName: string;
  role: MeetingRole;
}

export interface ActiveMediaParticipantDto {
  identity: string;
  displayName: string;
  role: MeetingRole;
  joinedAt: string;
  connectionState: 'CONNECTED' | 'DISCONNECTED_GRACE';
}
