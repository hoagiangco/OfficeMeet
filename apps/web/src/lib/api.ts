import type {
  AuthResponse,
  ChatMessageDto,
  CreateInviteInput,
  CreateRoomInput,
  GuestSessionInput,
  GuestSessionResponse,
  JoinMediaRoomInput,
  LockRoomInput,
  LoginInput,
  MediaJoinResponse,
  ModerateParticipantInput,
  RegisterInput,
  RequestRoomJoinInput,
  RoomInviteDto,
  RoomJoinOutcome,
  RoomSummaryDto,
  SendChatMessageInput,
  TransferHostInput,
  UpdateParticipantPermissionInput,
  UserDto,
  WaitingDecisionInput,
  WaitingParticipantDto,
} from '@officemeet/shared';

const API_BASE = `${process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000'}/api`;

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    ...init,
    credentials: 'include',
    headers: {
      'content-type': 'application/json',
      ...(init.headers ?? {}),
    },
  });

  if (response.status === 204) {
    return undefined as T;
  }

  const body = (await response.json().catch(() => ({}))) as { message?: string };
  if (!response.ok) {
    throw new ApiError(body.message ?? `HTTP ${response.status}`, response.status);
  }
  return body as T;
}

export const api = {
  health: () => request<{ status: string; database: string; time: string }>('/health'),
  register: (input: RegisterInput) =>
    request<AuthResponse>('/auth/register', { method: 'POST', body: JSON.stringify(input) }),
  login: (input: LoginInput) =>
    request<AuthResponse>('/auth/login', { method: 'POST', body: JSON.stringify(input) }),
  refresh: () => request<AuthResponse>('/auth/refresh', { method: 'POST' }),
  logout: () => request<void>('/auth/logout', { method: 'POST' }),
  guestSession: (input: GuestSessionInput) =>
    request<GuestSessionResponse>('/auth/guest', { method: 'POST', body: JSON.stringify(input) }),
  me: (accessToken: string) =>
    request<UserDto>('/auth/me', { headers: { authorization: `Bearer ${accessToken}` } }),
  createRoom: (bearerToken: string, input: CreateRoomInput) =>
    request<RoomSummaryDto>('/rooms', {
      method: 'POST',
      headers: { authorization: `Bearer ${bearerToken}` },
      body: JSON.stringify(input),
    }),
  listMyRooms: (bearerToken: string) =>
    request<RoomSummaryDto[]>('/rooms', {
      headers: { authorization: `Bearer ${bearerToken}` },
    }),
  getRoom: (code: string) => request<RoomSummaryDto>(`/rooms/${encodeURIComponent(code)}`),
  createInvite: (code: string, bearerToken: string, input: CreateInviteInput = {}) =>
    request<RoomInviteDto>(`/rooms/${encodeURIComponent(code)}/invites`, {
      method: 'POST',
      headers: { authorization: `Bearer ${bearerToken}` },
      body: JSON.stringify(input),
    }),
  requestRoomJoin: (code: string, bearerToken: string, input: RequestRoomJoinInput = {}) =>
    request<RoomJoinOutcome>(`/rooms/${encodeURIComponent(code)}/join`, {
      method: 'POST',
      headers: { authorization: `Bearer ${bearerToken}` },
      body: JSON.stringify(input),
    }),
  listWaiting: (code: string, bearerToken: string) =>
    request<WaitingParticipantDto[]>(`/rooms/${encodeURIComponent(code)}/waiting`, {
      headers: { authorization: `Bearer ${bearerToken}` },
    }),
  decideWaiting: (code: string, bearerToken: string, input: WaitingDecisionInput) =>
    request<{ ok: boolean }>(`/rooms/${encodeURIComponent(code)}/waiting/decide`, {
      method: 'POST',
      headers: { authorization: `Bearer ${bearerToken}` },
      body: JSON.stringify(input),
    }),
  updateParticipantPermission: (
    code: string,
    bearerToken: string,
    input: UpdateParticipantPermissionInput,
  ) =>
    request<{ ok: boolean }>(`/rooms/${encodeURIComponent(code)}/participants/permissions`, {
      method: 'POST',
      headers: { authorization: `Bearer ${bearerToken}` },
      body: JSON.stringify(input),
    }),
  setRoomLock: (code: string, bearerToken: string, input: LockRoomInput) =>
    request<{ ok: boolean; isLocked: boolean }>(`/rooms/${encodeURIComponent(code)}/lock`, {
      method: 'POST',
      headers: { authorization: `Bearer ${bearerToken}` },
      body: JSON.stringify(input),
    }),
  muteParticipant: (code: string, bearerToken: string, input: ModerateParticipantInput) =>
    request<{ ok: boolean }>(`/rooms/${encodeURIComponent(code)}/participants/mute`, {
      method: 'POST',
      headers: { authorization: `Bearer ${bearerToken}` },
      body: JSON.stringify(input),
    }),
  kickParticipant: (code: string, bearerToken: string, input: ModerateParticipantInput) =>
    request<{ ok: boolean }>(`/rooms/${encodeURIComponent(code)}/participants/kick`, {
      method: 'POST',
      headers: { authorization: `Bearer ${bearerToken}` },
      body: JSON.stringify(input),
    }),
  listChatMessages: (code: string, bearerToken: string) =>
    request<ChatMessageDto[]>(`/rooms/${encodeURIComponent(code)}/chat`, {
      headers: { authorization: `Bearer ${bearerToken}` },
    }),
  sendChatMessage: (code: string, bearerToken: string, input: SendChatMessageInput) =>
    request<ChatMessageDto>(`/rooms/${encodeURIComponent(code)}/chat`, {
      method: 'POST',
      headers: { authorization: `Bearer ${bearerToken}` },
      body: JSON.stringify(input),
    }),
  transferHost: (code: string, bearerToken: string, input: TransferHostInput) =>
    request<{ ok: boolean; newHostIdentity: string }>(
      `/rooms/${encodeURIComponent(code)}/transfer-host`,
      {
        method: 'POST',
        headers: { authorization: `Bearer ${bearerToken}` },
        body: JSON.stringify(input),
      },
    ),
  endMeeting: (code: string, bearerToken: string) =>
    request<{ ok: boolean }>(`/rooms/${encodeURIComponent(code)}/end`, {
      method: 'POST',
      headers: { authorization: `Bearer ${bearerToken}` },
    }),
  joinMediaRoom: (roomId: string, bearerToken: string, input: JoinMediaRoomInput = {}) =>
    request<MediaJoinResponse>(`/media/rooms/${encodeURIComponent(roomId)}/join`, {
      method: 'POST',
      headers: { authorization: `Bearer ${bearerToken}` },
      body: JSON.stringify(input),
    }),
};
