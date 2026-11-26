'use client';

import {
  AllowedReactions,
  MeetingRole,
  type ChatMessageDto,
  type ReactionEmoji,
  type RealtimeDataPacket,
  type RoomJoinOutcome,
  type WaitingParticipantDto,
} from '@officemeet/shared';
import {
  ConnectionQuality,
  ConnectionState,
  Room,
  RoomEvent,
  Track,
  VideoPresets,
  type Participant,
  type RemoteTrack,
  type RemoteTrackPublication,
} from 'livekit-client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { LanguageSwitcher, useLocale } from '@/components/language-switcher';
import {
  PrejoinDevicePreview,
  type SelectedDevices,
} from '@/features/media/prejoin-device-preview';
import { getDictionary } from '@/i18n';
import { api } from '@/lib/api';

const defaultT = getDictionary('vi');
const GALLERY_PAGE_SIZE = 9;

type JoinedRoomInfo = Extract<RoomJoinOutcome, { status: 'JOINED' }>;
type LayoutMode = 'gallery' | 'speaker';

interface VideoTileData {
  key: string;
  identity: string;
  displayName: string;
  role?: string;
  isLocal: boolean;
  isScreenShare: boolean;
  isSpeaking: boolean;
  isMicEnabled: boolean;
  connectionQuality: ConnectionQuality;
  videoTrack?: Track;
}

function NetworkBadge({ quality }: { quality: ConnectionQuality }) {
  const { t } = useLocale();
  const config =
    quality === ConnectionQuality.Excellent
      ? { color: 'bg-emerald-400', label: t.meeting.networkExcellent }
      : quality === ConnectionQuality.Good
        ? { color: 'bg-lime-400', label: t.meeting.networkGood }
        : quality === ConnectionQuality.Poor || quality === ConnectionQuality.Lost
          ? { color: 'bg-red-500', label: t.meeting.networkPoor }
          : { color: 'bg-zinc-500', label: t.meeting.networkUnknown };

  return (
    <span
      title={config.label}
      className="inline-flex items-center gap-1 rounded bg-black/60 px-1.5 py-0.5 text-[10px] text-zinc-300"
    >
      <span className={`h-2 w-2 rounded-full ${config.color}`} />
    </span>
  );
}

function VideoTrackView({
  track,
  isLocal,
  isScreenShare,
}: {
  track: Track;
  isLocal: boolean;
  isScreenShare: boolean;
}) {
  const ref = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    track.attach(el);
    return () => {
      track.detach(el);
    };
  }, [track]);

  return (
    <video
      ref={ref}
      autoPlay
      playsInline
      muted={isLocal}
      className={`h-full w-full ${isScreenShare ? 'object-contain bg-black' : 'object-cover'} ${
        isLocal && !isScreenShare ? '-scale-x-100' : ''
      }`}
    />
  );
}

function RemoteAudioSink({ tracks }: { tracks: RemoteTrack[] }) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    container.innerHTML = '';
    const elements = tracks.map((track) => {
      const el = track.attach();
      container.appendChild(el);
      return { track, el };
    });
    return () => {
      for (const { track, el } of elements) {
        track.detach(el);
      }
    };
  }, [tracks]);

  return <div ref={containerRef} className="hidden" aria-hidden />;
}

function formatRoleLabel(role: string | undefined, rolesDict = defaultT.roles): string {
  if (role === MeetingRole.Host) return rolesDict.HOST;
  if (role === MeetingRole.Moderator) return rolesDict.MODERATOR;
  if (role === MeetingRole.Guest) return rolesDict.GUEST;
  return rolesDict.PARTICIPANT;
}

function collectTiles(room: Room): { tiles: VideoTileData[]; audioTracks: RemoteTrack[] } {
  const allParticipants: Participant[] = [
    room.localParticipant,
    ...Array.from(room.remoteParticipants.values()),
  ];

  const tiles: VideoTileData[] = [];
  const audioTracks: RemoteTrack[] = [];

  for (const p of allParticipants) {
    const isLocal = p.isLocal;
    const displayName = p.name || p.identity;
    const cameraPub = p.getTrackPublication(Track.Source.Camera);
    const screenPub = p.getTrackPublication(Track.Source.ScreenShare);
    const cameraTrack =
      cameraPub && !cameraPub.isMuted ? (cameraPub.track ?? undefined) : undefined;
    const screenTrack =
      screenPub && !screenPub.isMuted ? (screenPub.track ?? undefined) : undefined;

    if (screenTrack) {
      tiles.push({
        key: `${p.identity}:screen`,
        identity: p.identity,
        displayName: `${displayName} (${defaultT.meeting.screenShareSuffix})`,
        role: p.attributes?.role,
        isLocal,
        isScreenShare: true,
        isSpeaking: false,
        isMicEnabled: p.isMicrophoneEnabled,
        connectionQuality: p.connectionQuality,
        videoTrack: screenTrack,
      });
    }

    tiles.push({
      key: `${p.identity}:camera`,
      identity: p.identity,
      displayName,
      role: p.attributes?.role,
      isLocal,
      isScreenShare: false,
      isSpeaking: p.isSpeaking,
      isMicEnabled: p.isMicrophoneEnabled,
      connectionQuality: p.connectionQuality,
      videoTrack: cameraTrack,
    });

    if (!isLocal) {
      for (const pub of p.audioTrackPublications.values()) {
        const remotePub = pub as RemoteTrackPublication;
        if (remotePub.track && !remotePub.isMuted) {
          audioTracks.push(remotePub.track);
        }
      }
    }
  }

  return { tiles, audioTracks };
}

export function MediaRoomView({ roomId }: { roomId: string }) {
  const { t } = useLocale();
  const searchParams = useSearchParams();
  const inviteCode = searchParams.get('invite') ?? undefined;

  const [displayName, setDisplayName] = useState('');
  const [roomPassword, setRoomPassword] = useState('');
  const [requiresPassword, setRequiresPassword] = useState(false);
  const [waitingRoomEnabled, setWaitingRoomEnabled] = useState(true);
  const [roomTitle, setRoomTitle] = useState(roomId);
  const [bearerToken, setBearerToken] = useState<string | null>(null);
  const [waitingMessage, setWaitingMessage] = useState<string | null>(null);
  const [waitingQueue, setWaitingQueue] = useState<WaitingParticipantDto[]>([]);
  const [inviteLink, setInviteLink] = useState<string | null>(null);
  const [joinedInfo, setJoinedInfo] = useState<JoinedRoomInfo | null>(null);
  const [roomLocked, setRoomLocked] = useState(false);
  const [connectionState, setConnectionState] = useState<ConnectionState>(
    ConnectionState.Disconnected,
  );
  const [devices, setDevices] = useState<SelectedDevices>({
    audioInputId: '',
    videoInputId: '',
    audioOutputId: '',
    initialMicEnabled: true,
    initialCamEnabled: true,
  });
  const [layoutMode, setLayoutMode] = useState<LayoutMode>('gallery');
  const [page, setPage] = useState(0);
  const [pinnedKey, setPinnedKey] = useState<string | null>(null);
  const [showParticipantsDrawer, setShowParticipantsDrawer] = useState(false);
  const [showChatDrawer, setShowChatDrawer] = useState(false);
  const [chatMessages, setChatMessages] = useState<ChatMessageDto[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [handRaised, setHandRaised] = useState(false);
  const [raisedHands, setRaisedHands] = useState<Record<string, boolean>>({});
  const [activeReactions, setActiveReactions] = useState<Record<string, ReactionEmoji>>({});
  const [micEnabled, setMicEnabled] = useState(true);
  const [camEnabled, setCamEnabled] = useState(true);
  const [screenEnabled, setScreenEnabled] = useState(false);
  const [canShareScreen] = useState(
    () =>
      typeof navigator !== 'undefined' &&
      typeof navigator.mediaDevices?.getDisplayMedia === 'function',
  );
  const [tiles, setTiles] = useState<VideoTileData[]>([]);
  const [audioTracks, setAudioTracks] = useState<RemoteTrack[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const roomRef = useRef<Room | null>(null);

  useEffect(() => {
    api
      .getRoom(roomId)
      .then((info) => {
        setRoomTitle(info.name);
        setRoomLocked(info.isLocked);
        setWaitingRoomEnabled(info.waitingRoomEnabled);
        setRequiresPassword(info.hasPassword && !inviteCode);
      })
      .catch(() => undefined);

    api
      .refresh()
      .then((res) => {
        setBearerToken(res.accessToken);
        setDisplayName(res.user.displayName);
      })
      .catch(() => undefined);
  }, [roomId, inviteCode]);

  // Poll while participant is waiting in the Waiting Room (Option B)
  useEffect(() => {
    if (!waitingMessage || !bearerToken || joinedInfo) return;
    const timer = setInterval(() => {
      api
        .requestRoomJoin(roomId, bearerToken, {
          displayName: displayName.trim() || undefined,
          password: roomPassword || undefined,
          inviteCode,
        })
        .then((outcome) => {
          if (outcome.status === 'JOINED') {
            setWaitingMessage(null);
            setRoomLocked(outcome.isLocked);
            setJoinedInfo(outcome);
          } else if (outcome.status === 'REJECTED') {
            setWaitingMessage(null);
            setError(outcome.message);
          }
        })
        .catch(() => undefined);
    }, 3000);
    return () => clearInterval(timer);
  }, [waitingMessage, bearerToken, joinedInfo, roomId, displayName, roomPassword, inviteCode]);

  // Load persisted chat history upon joining
  useEffect(() => {
    if (!joinedInfo || !bearerToken) return;
    api
      .listChatMessages(roomId, bearerToken)
      .then(setChatMessages)
      .catch(() => undefined);
  }, [joinedInfo, bearerToken, roomId]);

  // Poll waiting queue when current user is Host or Moderator
  useEffect(() => {
    if (!joinedInfo || !bearerToken) return;
    const isStaff =
      joinedInfo.role === MeetingRole.Host || joinedInfo.role === MeetingRole.Moderator;
    if (!isStaff) return;

    const fetchWaiting = () => {
      api
        .listWaiting(roomId, bearerToken)
        .then(setWaitingQueue)
        .catch(() => undefined);
    };
    fetchWaiting();
    const timer = setInterval(fetchWaiting, 4000);
    return () => clearInterval(timer);
  }, [joinedInfo, bearerToken, roomId]);

  useEffect(() => {
    if (!joinedInfo) return;

    const room = new Room({
      adaptiveStream: true,
      dynacast: true,
      videoCaptureDefaults: {
        resolution: VideoPresets.h720.resolution,
        deviceId: devices.videoInputId || undefined,
      },
      audioCaptureDefaults: {
        deviceId: devices.audioInputId || undefined,
      },
      audioOutput: {
        deviceId: devices.audioOutputId || undefined,
      },
    });
    roomRef.current = room;

    const sync = () => {
      setConnectionState(room.state);
      setMicEnabled(room.localParticipant.isMicrophoneEnabled);
      setCamEnabled(room.localParticipant.isCameraEnabled);
      setScreenEnabled(room.localParticipant.isScreenShareEnabled);
      const snapshot = collectTiles(room);
      setTiles(snapshot.tiles);
      setAudioTracks(snapshot.audioTracks);
    };

    const onDataReceived = (payload: Uint8Array) => {
      try {
        const packet = JSON.parse(new TextDecoder().decode(payload)) as RealtimeDataPacket;
        if (packet.type === 'CHAT') {
          setChatMessages((prev) =>
            prev.some((m) => m.id === packet.id)
              ? prev
              : [
                  ...prev,
                  {
                    id: packet.id,
                    senderIdentity: packet.senderIdentity,
                    senderName: packet.senderName,
                    content: packet.content,
                    createdAt: packet.createdAt,
                  },
                ],
          );
        } else if (packet.type === 'HAND') {
          setRaisedHands((prev) => ({ ...prev, [packet.senderIdentity]: packet.raised }));
        } else if (packet.type === 'REACTION') {
          setActiveReactions((prev) => ({ ...prev, [packet.senderIdentity]: packet.emoji }));
          setTimeout(() => {
            setActiveReactions((prev) => {
              const next = { ...prev };
              delete next[packet.senderIdentity];
              return next;
            });
          }, 4000);
        }
      } catch {
        // Ignore malformed packets
      }
    };

    room
      .on(RoomEvent.ConnectionStateChanged, sync)
      .on(RoomEvent.ParticipantConnected, sync)
      .on(RoomEvent.ParticipantDisconnected, sync)
      .on(RoomEvent.ActiveSpeakersChanged, sync)
      .on(RoomEvent.ConnectionQualityChanged, sync)
      .on(RoomEvent.TrackSubscribed, sync)
      .on(RoomEvent.TrackUnsubscribed, sync)
      .on(RoomEvent.TrackMuted, sync)
      .on(RoomEvent.TrackUnmuted, sync)
      .on(RoomEvent.LocalTrackPublished, sync)
      .on(RoomEvent.LocalTrackUnpublished, sync)
      .on(RoomEvent.DataReceived, onDataReceived);

    let cancelled = false;
    (async () => {
      try {
        await room.connect(joinedInfo.serverUrl, joinedInfo.token);
        if (cancelled) return;
        await room.localParticipant
          .setMicrophoneEnabled(devices.initialMicEnabled)
          .catch(() => undefined);
        await room.localParticipant
          .setCameraEnabled(devices.initialCamEnabled)
          .catch(() => undefined);
        sync();
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : defaultT.meeting.livekitConnectError);
        }
      }
    })();

    return () => {
      cancelled = true;
      void room.disconnect();
      roomRef.current = null;
    };
  }, [joinedInfo, devices]);

  async function publishPacket(packet: RealtimeDataPacket) {
    const room = roomRef.current;
    if (!room) return;
    const encoded = new TextEncoder().encode(JSON.stringify(packet));
    await room.localParticipant.publishData(encoded, { reliable: true }).catch(() => undefined);
  }

  async function handleJoin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      let token = bearerToken;
      const trimmedName = displayName.trim();
      if (!token) {
        const guest = await api.guestSession({ displayName: trimmedName });
        token = guest.guestToken;
        setBearerToken(token);
      }
      const outcome = await api.requestRoomJoin(roomId, token, {
        displayName: trimmedName || undefined,
        password: roomPassword || undefined,
        inviteCode,
      });

      if (outcome.status === 'JOINED') {
        setWaitingMessage(null);
        setRoomLocked(outcome.isLocked);
        setJoinedInfo(outcome);
      } else if (outcome.status === 'WAITING') {
        setWaitingMessage(outcome.message);
      } else {
        setError(outcome.message);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t.meeting.joinPermissionError);
    } finally {
      setBusy(false);
    }
  }

  async function handleWaitingDecision(identity: string, action: 'ADMIT' | 'REJECT') {
    if (!bearerToken) return;
    await api.decideWaiting(roomId, bearerToken, { identity, action }).catch(() => undefined);
    setWaitingQueue((prev) => prev.filter((w) => w.identity !== identity));
  }

  async function handleCreateInviteLink() {
    if (!bearerToken) return;
    const invite = await api
      .createInvite(roomId, bearerToken, { expiresInHours: 24 })
      .catch(() => null);
    if (!invite) return;
    const url = `${window.location.origin}/rooms/${roomId}?invite=${encodeURIComponent(invite.code)}`;
    setInviteLink(url);
    await navigator.clipboard?.writeText(url).catch(() => undefined);
  }

  async function handleToggleRoomLock() {
    if (!bearerToken) return;
    const res = await api
      .setRoomLock(roomId, bearerToken, { locked: !roomLocked })
      .catch(() => null);
    if (res) {
      setRoomLocked(res.isLocked);
    }
  }

  async function handleToggleWaitingRoom() {
    if (!bearerToken) return;
    const updated = await api
      .updateRoom(roomId, bearerToken, { waitingRoomEnabled: !waitingRoomEnabled })
      .catch(() => null);
    if (updated) {
      setWaitingRoomEnabled(updated.waitingRoomEnabled);
    }
  }

  async function handleRemoteMute(targetIdentity: string) {
    if (!bearerToken) return;
    await api.muteParticipant(roomId, bearerToken, { targetIdentity }).catch(() => undefined);
  }

  async function handleKickParticipant(targetIdentity: string) {
    if (!bearerToken) return;
    await api.kickParticipant(roomId, bearerToken, { targetIdentity }).catch(() => undefined);
  }

  async function handleSendChat(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!bearerToken || !joinedInfo) return;
    const content = chatInput.trim();
    if (!content) return;
    setChatInput('');

    const saved = await api.sendChatMessage(roomId, bearerToken, { content }).catch(() => null);
    const message: ChatMessageDto = saved ?? {
      id: `local-${Date.now()}`,
      senderIdentity: joinedInfo.identity,
      senderName: joinedInfo.displayName,
      content,
      createdAt: new Date().toISOString(),
    };
    setChatMessages((prev) => [...prev, message]);
    await publishPacket({
      type: 'CHAT',
      ...message,
    });
  }

  async function handleToggleRaiseHand() {
    if (!joinedInfo) return;
    const next = !handRaised;
    setHandRaised(next);
    setRaisedHands((prev) => ({ ...prev, [joinedInfo.identity]: next }));
    await publishPacket({
      type: 'HAND',
      senderIdentity: joinedInfo.identity,
      senderName: joinedInfo.displayName,
      raised: next,
    });
  }

  async function handleSendReaction(emoji: ReactionEmoji) {
    if (!joinedInfo) return;
    setActiveReactions((prev) => ({ ...prev, [joinedInfo.identity]: emoji }));
    setTimeout(() => {
      setActiveReactions((prev) => {
        const next = { ...prev };
        delete next[joinedInfo.identity];
        return next;
      });
    }, 4000);
    await publishPacket({
      type: 'REACTION',
      senderIdentity: joinedInfo.identity,
      senderName: joinedInfo.displayName,
      emoji,
    });
  }

  async function handleMakeCoHost(targetIdentity: string) {
    if (!bearerToken) return;
    await api
      .updateParticipantPermission(roomId, bearerToken, {
        identity: targetIdentity,
        role: MeetingRole.Moderator,
      })
      .catch(() => undefined);
  }

  async function handleToggleScreenSharePermission(targetIdentity: string, allow: boolean) {
    if (!bearerToken) return;
    await api
      .updateParticipantPermission(roomId, bearerToken, {
        identity: targetIdentity,
        canShareScreen: allow,
      })
      .catch(() => undefined);
  }

  async function handleTransferHost(targetIdentity: string) {
    if (!bearerToken || !joinedInfo) return;
    const res = await api
      .transferHost(roomId, bearerToken, { targetIdentity })
      .catch(() => null);
    if (res?.ok) {
      setJoinedInfo({ ...joinedInfo, role: MeetingRole.Moderator });
    }
  }

  async function handleEndMeeting() {
    if (!bearerToken) return;
    await api.endMeeting(roomId, bearerToken).catch(() => undefined);
    handleLeave();
  }

  async function toggleMic() {
    const room = roomRef.current;
    if (!room) return;
    await room.localParticipant.setMicrophoneEnabled(!micEnabled);
    setMicEnabled(room.localParticipant.isMicrophoneEnabled);
  }

  async function toggleCamera() {
    const room = roomRef.current;
    if (!room) return;
    await room.localParticipant.setCameraEnabled(!camEnabled);
    setCamEnabled(room.localParticipant.isCameraEnabled);
  }

  async function toggleScreenShare() {
    const room = roomRef.current;
    if (!room || !canShareScreen) return;
    try {
      await room.localParticipant.setScreenShareEnabled(!screenEnabled);
      setScreenEnabled(room.localParticipant.isScreenShareEnabled);
    } catch {
      // User cancelled the browser screen picker
    }
  }

  function handleLeave() {
    void roomRef.current?.disconnect();
    setJoinedInfo(null);
    setWaitingMessage(null);
    setTiles([]);
    setAudioTracks([]);
  }

  if (!joinedInfo) {
    return (
      <main className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center px-6 py-12">
        <div className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium uppercase tracking-wider text-blue-600 dark:text-blue-400">
              {t.meeting.roomLabel}: <span className="font-mono">{roomId}</span>
            </p>
            <LanguageSwitcher />
          </div>
          <h1 className="mt-1 text-xl font-semibold">{roomTitle}</h1>

          {waitingMessage ? (
            <div className="mt-4 space-y-3 rounded-xl bg-amber-500/10 p-4 text-sm text-amber-700 dark:text-amber-300">
              <p className="font-medium">{waitingMessage}</p>
              <p className="text-xs opacity-80">{t.meeting.waitingAutoConnectHint}</p>
              <button
                type="button"
                onClick={() => setWaitingMessage(null)}
                className="rounded-lg border border-amber-500/40 px-3 py-1.5 text-xs font-medium"
              >
                {t.meeting.cancelWaitingAction}
              </button>
            </div>
          ) : (
            <>
              <PrejoinDevicePreview value={devices} onChange={setDevices} />

              <form onSubmit={handleJoin} className="mt-4 flex flex-col gap-3">
                <label className="flex flex-col gap-1 text-sm">
                  <span>{t.meeting.displayNameLabel}</span>
                  <input
                    type="text"
                    required
                    maxLength={64}
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    className="rounded-lg border border-zinc-300 bg-transparent px-3 py-2 dark:border-zinc-700"
                  />
                </label>

                {requiresPassword && (
                  <label className="flex flex-col gap-1 text-sm">
                    <span>{t.meeting.roomPasswordLabel}</span>
                    <input
                      type="password"
                      required
                      value={roomPassword}
                      onChange={(e) => setRoomPassword(e.target.value)}
                      className="rounded-lg border border-zinc-300 bg-transparent px-3 py-2 dark:border-zinc-700"
                    />
                  </label>
                )}

                {error && (
                  <p role="alert" className="rounded-lg bg-red-500/10 px-3 py-2 text-xs text-red-600">
                    {error}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={busy}
                  className="mt-1 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  {busy ? t.meeting.connecting : t.meeting.joinNow}
                </button>
              </form>
            </>
          )}

          <Link
            href="/"
            className="mt-4 inline-block text-xs text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
          >
            ← {t.meeting.backHome}
          </Link>
        </div>
      </main>
    );
  }

  const isHost = joinedInfo.role === MeetingRole.Host;
  const isStaff = isHost || joinedInfo.role === MeetingRole.Moderator;

  const totalPages = Math.max(1, Math.ceil(tiles.length / GALLERY_PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const paginatedTiles = tiles.slice(
    safePage * GALLERY_PAGE_SIZE,
    (safePage + 1) * GALLERY_PAGE_SIZE,
  );

  const stageTile =
    tiles.find((item) => item.key === pinnedKey) ??
    tiles.find((item) => item.isScreenShare) ??
    tiles.find((item) => item.isSpeaking) ??
    tiles[0];
  const sidebarTiles = tiles
    .filter((item) => item.key !== stageTile?.key)
    .slice(0, 6);

  const uniqueParticipants = tiles.filter((item) => !item.isScreenShare);

  function renderTile(tile: VideoTileData, large = false) {
    const isPinned = pinnedKey === tile.key;
    const isHandRaised = Boolean(raisedHands[tile.identity]);
    const reaction = activeReactions[tile.identity];

    return (
      <div
        key={tile.key}
        className={`relative flex ${large ? 'h-full min-h-[340px]' : 'aspect-video'} items-center justify-center overflow-hidden rounded-xl border bg-zinc-900 ${
          tile.isSpeaking ? 'border-blue-500 ring-2 ring-blue-500/40' : 'border-zinc-800'
        }`}
      >
        {tile.videoTrack ? (
          <VideoTrackView
            track={tile.videoTrack}
            isLocal={tile.isLocal}
            isScreenShare={tile.isScreenShare}
          />
        ) : (
          <div className="flex flex-col items-center gap-2 text-zinc-500">
            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-zinc-800 text-lg font-semibold text-zinc-200">
              {tile.displayName.slice(0, 2).toUpperCase()}
            </div>
            <span className="text-xs">{t.meeting.cameraOffPlaceholder}</span>
          </div>
        )}

        <div className="absolute left-2 top-2 flex items-center gap-1.5">
          {isHandRaised && (
            <span className="rounded-md bg-amber-500/90 px-2 py-0.5 text-xs font-medium text-zinc-950">
              ✋ {t.meeting.handRaisedBadge}
            </span>
          )}
          {reaction && (
            <span className="animate-bounce rounded-full bg-black/70 px-2.5 py-1 text-lg">
              {reaction}
            </span>
          )}
        </div>

        <div className="absolute right-2 top-2 flex items-center gap-1.5">
          <NetworkBadge quality={tile.connectionQuality} />
          <button
            type="button"
            onClick={() => {
              setPinnedKey(isPinned ? null : tile.key);
              if (!isPinned) setLayoutMode('speaker');
            }}
            className="rounded bg-black/60 px-2 py-0.5 text-[10px] text-zinc-200 hover:bg-zinc-800"
          >
            {isPinned ? t.meeting.unpinTile : t.meeting.pinTile}
          </button>
        </div>

        <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 rounded-md bg-black/60 px-2.5 py-1 text-xs backdrop-blur-sm">
            <span>
              {tile.displayName}
              {tile.isLocal ? ` (${t.meeting.youSuffix})` : ''}
            </span>
            {!tile.isMicEnabled && (
              <span className="text-red-400">• {t.meeting.micStatusOff}</span>
            )}
          </div>

          {isStaff && !tile.isLocal && !tile.isScreenShare && (
            <div className="flex flex-wrap gap-1">
              {tile.isMicEnabled && (
                <button
                  type="button"
                  onClick={() => handleRemoteMute(tile.identity)}
                  className="rounded bg-black/70 px-2 py-1 text-[11px] text-zinc-200 hover:bg-zinc-800"
                >
                  {t.meeting.remoteMuteAction}
                </button>
              )}
              {isHost && (
                <>
                  <button
                    type="button"
                    onClick={() => handleMakeCoHost(tile.identity)}
                    className="rounded bg-black/70 px-2 py-1 text-[11px] text-zinc-200 hover:bg-zinc-800"
                  >
                    {t.meeting.makeModeratorAction}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleTransferHost(tile.identity)}
                    className="rounded bg-black/70 px-2 py-1 text-[11px] text-amber-300 hover:bg-zinc-800"
                  >
                    {t.meeting.transferHostAction}
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => handleKickParticipant(tile.identity)}
                className="rounded bg-red-600/80 px-2 py-1 text-[11px] text-white hover:bg-red-700"
              >
                {t.meeting.kickParticipantAction}
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-zinc-950 text-zinc-100">
      <RemoteAudioSink tracks={audioTracks} />

      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 px-6 py-3">
        <div className="flex items-center gap-3">
          <span className="font-semibold">{joinedInfo.roomName}</span>
          <span className="rounded-md bg-zinc-800 px-2.5 py-1 font-mono text-xs text-zinc-300">
            {roomId}
          </span>
          <span className="rounded-md bg-blue-500/10 px-2 py-0.5 text-xs text-blue-400">
            {formatRoleLabel(joinedInfo.role, t.roles)}
          </span>
          {roomLocked && (
            <span className="rounded-md bg-amber-500/20 px-2 py-0.5 text-xs text-amber-300">
              🔒 {t.meeting.roomLockedBadge}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
          <div className="flex rounded-lg border border-zinc-800 bg-zinc-900 p-0.5">
            <button
              type="button"
              onClick={() => setLayoutMode('gallery')}
              className={`rounded-md px-2.5 py-1 font-medium ${
                layoutMode === 'gallery' ? 'bg-blue-600 text-white' : 'text-zinc-300'
              }`}
            >
              {t.meeting.galleryLayout}
            </button>
            <button
              type="button"
              onClick={() => setLayoutMode('speaker')}
              className={`rounded-md px-2.5 py-1 font-medium ${
                layoutMode === 'speaker' ? 'bg-blue-600 text-white' : 'text-zinc-300'
              }`}
            >
              {t.meeting.speakerLayout}
            </button>
          </div>

          {isStaff && (
            <>
              <button
                type="button"
                onClick={handleToggleRoomLock}
                className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-100 hover:bg-zinc-800"
              >
                {roomLocked ? t.meeting.unlockRoomAction : t.meeting.lockRoomAction}
              </button>
              {isHost && (
                <button
                  type="button"
                  onClick={handleToggleWaitingRoom}
                  className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-100 hover:bg-zinc-800"
                >
                  {waitingRoomEnabled
                    ? t.meeting.disableWaitingRoomAction
                    : t.meeting.enableWaitingRoomAction}
                </button>
              )}
              <button
                type="button"
                onClick={handleCreateInviteLink}
                className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-100 hover:bg-zinc-800"
              >
                {inviteLink ? t.meeting.copiedInviteAction : t.meeting.createInviteAction}
              </button>
            </>
          )}

          <LanguageSwitcher />

          <button
            type="button"
            onClick={() => setShowChatDrawer((v) => !v)}
            className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-100 hover:bg-zinc-800"
          >
            {t.meeting.chatButtonLabel} ({chatMessages.length})
          </button>

          <button
            type="button"
            onClick={() => setShowParticipantsDrawer((v) => !v)}
            className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-100 hover:bg-zinc-800"
          >
            {t.meeting.toggleParticipantsDrawer} ({uniqueParticipants.length})
          </button>

          <span>
            {connectionState === ConnectionState.Connected
              ? t.meeting.connected
              : connectionState === ConnectionState.Reconnecting
                ? t.meeting.reconnecting
                : t.meeting.connecting}
          </span>
        </div>
      </header>

      {isStaff && waitingQueue.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-amber-500/30 bg-amber-500/10 px-6 py-2.5 text-xs">
          <span className="font-medium text-amber-300">
            {t.meeting.waitingQueueLabel} ({waitingQueue.length} {t.meeting.waitingQueueSuffix}):
          </span>
          <div className="flex flex-wrap gap-2">
            {waitingQueue.map((w) => (
              <div
                key={w.identity}
                className="flex items-center gap-2 rounded-lg bg-zinc-900/90 px-3 py-1.5"
              >
                <span>
                  {w.displayName} {w.isGuest ? `(${t.meeting.guestSuffix})` : ''}
                </span>
                <button
                  type="button"
                  onClick={() => handleWaitingDecision(w.identity, 'ADMIT')}
                  className="rounded bg-emerald-600 px-2 py-0.5 font-medium text-white hover:bg-emerald-700"
                >
                  {t.meeting.admitAction}
                </button>
                <button
                  type="button"
                  onClick={() => handleWaitingDecision(w.identity, 'REJECT')}
                  className="rounded bg-red-600/80 px-2 py-0.5 font-medium text-white hover:bg-red-700"
                >
                  {t.meeting.rejectAction}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {connectionState === ConnectionState.Reconnecting && (
        <div className="bg-amber-500/20 px-4 py-2 text-center text-xs text-amber-300">
          {t.meeting.reconnecting}
        </div>
      )}

      {error && (
        <div className="bg-red-500/20 px-4 py-2 text-center text-xs text-red-300">{error}</div>
      )}

      <div className="flex flex-1 overflow-hidden">
        {layoutMode === 'gallery' ? (
          <main className="flex flex-1 flex-col p-4">
            <div className="grid flex-1 grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {paginatedTiles.map((tile) => renderTile(tile, false))}
            </div>

            {totalPages > 1 && (
              <div className="mt-3 flex items-center justify-center gap-3 text-xs">
                <button
                  type="button"
                  disabled={safePage === 0}
                  onClick={() => setPage((p) => Math.max(0, p - 1))}
                  className="rounded-lg border border-zinc-700 px-3 py-1 disabled:opacity-40"
                >
                  {t.meeting.prevPage}
                </button>
                <span>
                  {t.meeting.pageIndicator} {safePage + 1} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={safePage >= totalPages - 1}
                  onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                  className="rounded-lg border border-zinc-700 px-3 py-1 disabled:opacity-40"
                >
                  {t.meeting.nextPage}
                </button>
              </div>
            )}
          </main>
        ) : (
          <main className="grid flex-1 grid-cols-1 gap-4 p-4 lg:grid-cols-4">
            <div className="lg:col-span-3">{stageTile && renderTile(stageTile, true)}</div>
            <div className="flex flex-col gap-3 overflow-y-auto">
              {sidebarTiles.map((tile) => renderTile(tile, false))}
            </div>
          </main>
        )}

        {showChatDrawer && (
          <aside className="flex w-80 flex-col border-l border-zinc-800 bg-zinc-900/90 p-4 text-xs">
            <h2 className="text-sm font-semibold">{t.meeting.chatDrawerTitle}</h2>
            <div className="mt-3 flex-1 space-y-2 overflow-y-auto pr-1">
              {chatMessages.length === 0 ? (
                <p className="text-zinc-500">{t.meeting.chatEmptyState}</p>
              ) : (
                chatMessages.map((msg) => (
                  <div
                    key={msg.id}
                    className="rounded-lg border border-zinc-800 bg-zinc-950/70 p-2.5"
                  >
                    <div className="flex items-center justify-between text-[11px] text-zinc-400">
                      <span className="font-medium text-zinc-200">{msg.senderName}</span>
                      <span>{new Date(msg.createdAt).toLocaleTimeString('vi-VN')}</span>
                    </div>
                    <p className="mt-1 break-words text-zinc-100">{msg.content}</p>
                  </div>
                ))
              )}
            </div>
            <form onSubmit={handleSendChat} className="mt-3 flex gap-2">
              <input
                type="text"
                maxLength={1000}
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder={t.meeting.chatInputPlaceholder}
                className="flex-1 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs text-zinc-100"
              />
              <button
                type="submit"
                className="rounded-lg bg-blue-600 px-3 py-2 text-xs font-medium text-white hover:bg-blue-700"
              >
                {t.meeting.chatSendAction}
              </button>
            </form>
          </aside>
        )}

        {showParticipantsDrawer && (
          <aside className="w-80 border-l border-zinc-800 bg-zinc-900/90 p-4 text-xs">
            <h2 className="text-sm font-semibold">{t.meeting.participantsDrawerTitle}</h2>
            <ul className="mt-3 space-y-2">
              {uniqueParticipants.map((p) => (
                <li
                  key={p.identity}
                  className="flex flex-col gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950/60 p-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-zinc-100">
                      {p.displayName}
                      {p.isLocal ? ` (${t.meeting.youSuffix})` : ''}
                      {raisedHands[p.identity] ? ' ✋' : ''}
                    </span>
                    <NetworkBadge quality={p.connectionQuality} />
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-zinc-400">
                    <span>{formatRoleLabel(p.role, t.roles)}</span>
                    <span>
                      {p.isMicEnabled ? t.meeting.micStatusOn : t.meeting.micStatusOff}
                    </span>
                  </div>
                  {isStaff && !p.isLocal && (
                    <div className="mt-1 flex flex-wrap gap-1">
                      {p.isMicEnabled && (
                        <button
                          type="button"
                          onClick={() => handleRemoteMute(p.identity)}
                          className="rounded bg-zinc-800 px-2 py-0.5 text-[10px] hover:bg-zinc-700"
                        >
                          {t.meeting.remoteMuteAction}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleToggleScreenSharePermission(p.identity, true)}
                        className="rounded bg-zinc-800 px-2 py-0.5 text-[10px] hover:bg-zinc-700"
                      >
                        {t.meeting.allowScreenShareAction}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleScreenSharePermission(p.identity, false)}
                        className="rounded bg-zinc-800 px-2 py-0.5 text-[10px] text-red-300 hover:bg-zinc-700"
                      >
                        {t.meeting.revokeScreenShareAction}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleKickParticipant(p.identity)}
                        className="rounded bg-red-600/80 px-2 py-0.5 text-[10px] text-white hover:bg-red-700"
                      >
                        {t.meeting.kickParticipantAction}
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </aside>
        )}
      </div>

      <footer className="flex flex-wrap items-center justify-center gap-3 border-t border-zinc-800 bg-zinc-900/70 px-6 py-4">
        <button
          type="button"
          onClick={toggleMic}
          className={`rounded-lg px-4 py-2.5 text-sm font-medium ${
            micEnabled
              ? 'bg-zinc-800 text-zinc-100 hover:bg-zinc-700'
              : 'bg-red-600 text-white hover:bg-red-700'
          }`}
        >
          {micEnabled ? t.meeting.micOn : t.meeting.micOff}
        </button>

        <button
          type="button"
          onClick={toggleCamera}
          className={`rounded-lg px-4 py-2.5 text-sm font-medium ${
            camEnabled
              ? 'bg-zinc-800 text-zinc-100 hover:bg-zinc-700'
              : 'bg-red-600 text-white hover:bg-red-700'
          }`}
        >
          {camEnabled ? t.meeting.camOn : t.meeting.camOff}
        </button>

        <button
          type="button"
          onClick={toggleScreenShare}
          disabled={!canShareScreen || !joinedInfo.canShareScreen}
          title={!canShareScreen ? t.meeting.screenShareUnsupported : undefined}
          className={`rounded-lg px-4 py-2.5 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-40 ${
            screenEnabled
              ? 'bg-blue-600 text-white hover:bg-blue-700'
              : 'bg-zinc-800 text-zinc-100 hover:bg-zinc-700'
          }`}
        >
          {screenEnabled ? t.meeting.screenShareOn : t.meeting.screenShareOff}
        </button>

        <button
          type="button"
          onClick={handleToggleRaiseHand}
          className={`rounded-lg px-4 py-2.5 text-sm font-medium ${
            handRaised
              ? 'bg-amber-500 text-zinc-950 hover:bg-amber-400'
              : 'bg-zinc-800 text-zinc-100 hover:bg-zinc-700'
          }`}
        >
          ✋ {handRaised ? t.meeting.lowerHandAction : t.meeting.raiseHandAction}
        </button>

        <div className="flex items-center gap-1 rounded-lg bg-zinc-800 px-2 py-1.5">
          {AllowedReactions.map((emoji) => (
            <button
              key={emoji}
              type="button"
              onClick={() => handleSendReaction(emoji)}
              className="rounded px-2 py-1 text-base hover:bg-zinc-700"
            >
              {emoji}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={handleLeave}
          className="rounded-lg bg-zinc-800 px-5 py-2.5 text-sm font-medium text-zinc-100 hover:bg-zinc-700"
        >
          {t.meeting.leaveRoom}
        </button>

        {isHost && (
          <button
            type="button"
            onClick={handleEndMeeting}
            className="rounded-lg bg-red-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-red-700"
          >
            {t.meeting.endMeetingAction}
          </button>
        )}
      </footer>
    </div>
  );
}
