import { z } from 'zod';
import { DISPLAY_NAME_MAX_LENGTH } from './auth.js';
import { roomIdParamSchema } from './media.js';
import { MeetingRole } from './roles.js';

export const ROOM_NAME_MAX_LENGTH = 80;
export const ROOM_MAX_PARTICIPANTS_LIMIT = 50;
export const CHAT_MESSAGE_MAX_LENGTH = 1000;

export const RoomVisibility = {
  Public: 'PUBLIC',
  Private: 'PRIVATE',
} as const;
export type RoomVisibility = (typeof RoomVisibility)[keyof typeof RoomVisibility];

export const createRoomSchema = z.object({
  code: roomIdParamSchema.optional(),
  name: z
    .string()
    .trim()
    .min(2, 'Tên phòng họp phải có ít nhất 2 ký tự')
    .max(ROOM_NAME_MAX_LENGTH, `Tên phòng họp tối đa ${ROOM_NAME_MAX_LENGTH} ký tự`),
  visibility: z.enum(['PUBLIC', 'PRIVATE']).default('PUBLIC'),
  password: z
    .string()
    .min(4, 'Mật khẩu phòng phải có ít nhất 4 ký tự')
    .max(128, 'Mật khẩu phòng tối đa 128 ký tự')
    .optional()
    .or(z.literal('')),
  waitingRoomEnabled: z.boolean().default(true),
  maxParticipants: z
    .number()
    .int()
    .min(2)
    .max(ROOM_MAX_PARTICIPANTS_LIMIT)
    .default(ROOM_MAX_PARTICIPANTS_LIMIT),
});
export type CreateRoomInput = z.infer<typeof createRoomSchema>;

export const updateRoomSchema = z.object({
  name: z.string().trim().min(2).max(ROOM_NAME_MAX_LENGTH).optional(),
  visibility: z.enum(['PUBLIC', 'PRIVATE']).optional(),
  /** Pass empty string to clear password, undefined to keep existing */
  password: z.string().min(4).max(128).optional().or(z.literal('')),
  waitingRoomEnabled: z.boolean().optional(),
  isLocked: z.boolean().optional(),
  maxParticipants: z.number().int().min(2).max(ROOM_MAX_PARTICIPANTS_LIMIT).optional(),
});
export type UpdateRoomInput = z.infer<typeof updateRoomSchema>;

export const createInviteSchema = z.object({
  expiresInHours: z.number().int().min(1).max(24 * 30).optional(),
  maxUses: z.number().int().min(1).max(500).optional(),
});
export type CreateInviteInput = z.infer<typeof createInviteSchema>;

export const requestRoomJoinSchema = z.object({
  displayName: z.string().trim().min(1).max(DISPLAY_NAME_MAX_LENGTH).optional(),
  password: z.string().max(128).optional(),
  inviteCode: z.string().trim().max(64).optional(),
});
export type RequestRoomJoinInput = z.infer<typeof requestRoomJoinSchema>;

export const waitingDecisionSchema = z.object({
  identity: z.string().trim().min(1).max(128),
  action: z.enum(['ADMIT', 'REJECT']),
});
export type WaitingDecisionInput = z.infer<typeof waitingDecisionSchema>;

export const updateParticipantPermissionSchema = z.object({
  identity: z.string().trim().min(1).max(128),
  canShareScreen: z.boolean().optional(),
  role: z.enum([MeetingRole.Moderator, MeetingRole.Participant]).optional(),
});
export type UpdateParticipantPermissionInput = z.infer<typeof updateParticipantPermissionSchema>;

export const transferHostSchema = z.object({
  targetIdentity: z.string().trim().min(1).max(128),
});
export type TransferHostInput = z.infer<typeof transferHostSchema>;

export const lockRoomSchema = z.object({
  locked: z.boolean(),
});
export type LockRoomInput = z.infer<typeof lockRoomSchema>;

export const moderateParticipantSchema = z.object({
  targetIdentity: z.string().trim().min(1).max(128),
});
export type ModerateParticipantInput = z.infer<typeof moderateParticipantSchema>;

export const sendChatMessageSchema = z.object({
  content: z.string().trim().min(1).max(CHAT_MESSAGE_MAX_LENGTH),
});
export type SendChatMessageInput = z.infer<typeof sendChatMessageSchema>;

export const AllowedReactions = ['👍', '👏', '❤️', '🎉', '😂'] as const;
export type ReactionEmoji = (typeof AllowedReactions)[number];

/** LiveKit Data Channel packet structure shared across participants in a room */
export type RealtimeDataPacket =
  | {
      type: 'CHAT';
      id: string;
      senderIdentity: string;
      senderName: string;
      content: string;
      createdAt: string;
    }
  | {
      type: 'HAND';
      senderIdentity: string;
      senderName: string;
      raised: boolean;
    }
  | {
      type: 'REACTION';
      senderIdentity: string;
      senderName: string;
      emoji: ReactionEmoji;
    };

export interface ChatMessageDto {
  id: string;
  senderIdentity: string;
  senderName: string;
  content: string;
  createdAt: string;
}

export interface RoomSummaryDto {
  id: string;
  code: string;
  name: string;
  ownerId: string;
  visibility: RoomVisibility;
  hasPassword: boolean;
  waitingRoomEnabled: boolean;
  isLocked: boolean;
  maxParticipants: number;
  createdAt: string;
}

export interface RoomInviteDto {
  id: string;
  code: string;
  roomCode: string;
  expiresAt: string | null;
  maxUses: number | null;
  usedCount: number;
  createdAt: string;
}

export interface WaitingParticipantDto {
  identity: string;
  displayName: string;
  isGuest: boolean;
  requestedAt: string;
}

export type RoomJoinOutcome =
  | {
      status: 'JOINED';
      meetingId: string;
      roomId: string;
      roomName: string;
      isLocked: boolean;
      serverUrl: string;
      token: string;
      identity: string;
      displayName: string;
      role: MeetingRole;
      canShareScreen: boolean;
    }
  | {
      status: 'WAITING';
      roomId: string;
      roomName: string;
      identity: string;
      displayName: string;
      message: string;
    }
  | {
      status: 'REJECTED';
      roomId: string;
      message: string;
    };
