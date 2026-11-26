'use client';

import {
  createRoomSchema,
  loginSchema,
  registerSchema,
  roomIdParamSchema,
  type AuthResponse,
  type RoomSummaryDto,
  type UserDto,
} from '@officemeet/shared';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { LanguageSwitcher, useLocale } from '@/components/language-switcher';
import { api } from '@/lib/api';

function generateRoomCode(): string {
  const part = () => Math.random().toString(36).slice(2, 6);
  return `phong-${part()}-${part()}`;
}

export function AuthPanel() {
  const router = useRouter();
  const { t } = useLocale();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [roomCode, setRoomCode] = useState('hop-giao-ban');
  const [roomName, setRoomName] = useState<string>(t.dashboard.defaultRoomName);
  const [roomPassword, setRoomPassword] = useState('');
  const [waitingRoomEnabled, setWaitingRoomEnabled] = useState(true);
  const [myRooms, setMyRooms] = useState<RoomSummaryDto[]>([]);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [user, setUser] = useState<UserDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Silent session restore using the httpOnly refresh cookie
  useEffect(() => {
    api
      .refresh()
      .then((res) => {
        setUser(res.user);
        setAccessToken(res.accessToken);
        return api.listMyRooms(res.accessToken);
      })
      .then((rooms) => {
        if (rooms) setMyRooms(rooms);
      })
      .catch(() => undefined);
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (mode === 'register') {
      const parsed = registerSchema.safeParse({ email, password, displayName });
      if (!parsed.success) {
        setError(parsed.error.issues[0]?.message ?? t.auth.invalidDataError);
        return;
      }
      await submit(() => api.register(parsed.data));
    } else {
      const parsed = loginSchema.safeParse({ email, password });
      if (!parsed.success) {
        setError(parsed.error.issues[0]?.message ?? t.auth.invalidDataError);
        return;
      }
      await submit(() => api.login(parsed.data));
    }
  }

  async function submit(call: () => Promise<AuthResponse>) {
    setBusy(true);
    try {
      const res = await call();
      setUser(res.user);
      setAccessToken(res.accessToken);
      setPassword('');
      const rooms = await api.listMyRooms(res.accessToken).catch(() => []);
      setMyRooms(rooms);
    } catch (err) {
      setError(err instanceof Error ? err.message : t.auth.serverConnectionError);
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateAndJoinRoom(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const parsedCode = roomIdParamSchema.safeParse(roomCode);
    if (!parsedCode.success) {
      setError(parsedCode.error.issues[0]?.message ?? t.dashboard.invalidRoomCodeError);
      return;
    }

    if (accessToken) {
      const parsedRoom = createRoomSchema.safeParse({
        code: parsedCode.data,
        name: roomName.trim() || `Phòng ${parsedCode.data}`,
        visibility: 'PUBLIC',
        password: roomPassword.trim() || undefined,
        waitingRoomEnabled,
        maxParticipants: 50,
      });
      if (!parsedRoom.success) {
        setError(parsedRoom.error.issues[0]?.message ?? t.dashboard.invalidRoomConfigError);
        return;
      }
      setBusy(true);
      try {
        await api.createRoom(accessToken, parsedRoom.data).catch(() => undefined);
      } finally {
        setBusy(false);
      }
    }

    router.push(`/rooms/${parsedCode.data}`);
  }

  async function handleLogout() {
    await api.logout().catch(() => undefined);
    setUser(null);
    setAccessToken(null);
    setMyRooms([]);
  }

  if (user) {
    return (
      <section className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-sm text-zinc-500">{t.dashboard.welcome}</p>
            <h2 className="mt-0.5 text-xl font-semibold">{user.displayName}</h2>
            <p className="text-xs text-zinc-500">{user.email}</p>
          </div>
          <div className="flex items-center gap-2">
            <LanguageSwitcher />
            <button
              type="button"
              onClick={handleLogout}
              className="rounded-lg border border-zinc-300 px-3 py-1.5 text-xs font-medium hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
            >
              {t.auth.logoutAction}
            </button>
          </div>
        </div>

        <form onSubmit={handleCreateAndJoinRoom} className="mt-4 flex flex-col gap-3">
          <label className="flex flex-col gap-1 text-sm">
            <span>{t.dashboard.roomNameLabel}</span>
            <input
              type="text"
              required
              value={roomName}
              onChange={(e) => setRoomName(e.target.value)}
              className="rounded-lg border border-zinc-300 bg-transparent px-3 py-2 text-sm dark:border-zinc-700"
            />
          </label>

          <label className="flex flex-col gap-1 text-sm">
            <span>{t.dashboard.roomCodeLabel}</span>
            <div className="flex gap-2">
              <input
                type="text"
                required
                value={roomCode}
                placeholder={t.dashboard.roomCodePlaceholder}
                onChange={(e) => setRoomCode(e.target.value)}
                className="flex-1 rounded-lg border border-zinc-300 bg-transparent px-3 py-2 font-mono text-sm dark:border-zinc-700"
              />
              <button
                type="button"
                onClick={() => setRoomCode(generateRoomCode())}
                className="rounded-lg border border-zinc-300 px-3 py-2 text-xs font-medium hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
              >
                {t.dashboard.quickCreateAction}
              </button>
            </div>
          </label>

          <label className="flex flex-col gap-1 text-sm">
            <span>{t.dashboard.roomPasswordLabel}</span>
            <input
              type="password"
              value={roomPassword}
              placeholder={t.dashboard.roomPasswordPlaceholder}
              onChange={(e) => setRoomPassword(e.target.value)}
              className="rounded-lg border border-zinc-300 bg-transparent px-3 py-2 text-sm dark:border-zinc-700"
            />
          </label>

          <label className="flex items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300">
            <input
              type="checkbox"
              checked={waitingRoomEnabled}
              onChange={(e) => setWaitingRoomEnabled(e.target.checked)}
              className="rounded border-zinc-300"
            />
            <span>{t.dashboard.waitingRoomToggleLabel}</span>
          </label>

          {error && (
            <p role="alert" className="rounded-lg bg-red-500/10 px-3 py-2 text-xs text-red-600">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={busy}
            className="rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {t.dashboard.createOrJoinAction}
          </button>
        </form>

        {myRooms.length > 0 && (
          <div className="mt-5 border-t border-zinc-200 pt-4 dark:border-zinc-800">
            <p className="text-xs font-medium text-zinc-500">{t.dashboard.myRoomsTitle}</p>
            <ul className="mt-2 space-y-1.5">
              {myRooms.slice(0, 5).map((r) => (
                <li
                  key={r.id}
                  className="flex items-center justify-between rounded-lg bg-zinc-50 px-3 py-2 text-xs dark:bg-zinc-800/60"
                >
                  <div>
                    <p className="font-medium">{r.name}</p>
                    <p className="font-mono text-zinc-500">
                      {r.code}
                      {r.hasPassword ? ` • ${t.dashboard.hasPasswordBadge}` : ''}
                      {r.waitingRoomEnabled ? ` • ${t.dashboard.waitingRoomBadge}` : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => router.push(`/rooms/${r.code}`)}
                    className="rounded-md bg-blue-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-blue-700"
                  >
                    {t.dashboard.enterRoomShortAction}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
    );
  }

  return (
    <section className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xl font-semibold">
          {mode === 'login' ? t.auth.loginTitle : t.auth.registerTitle}
        </h2>
        <LanguageSwitcher />
      </div>
      <form onSubmit={handleSubmit} className="mt-4 flex flex-col gap-3">
        {mode === 'register' && (
          <label className="flex flex-col gap-1 text-sm">
            <span>{t.auth.displayNameLabel}</span>
            <input
              type="text"
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="rounded-lg border border-zinc-300 bg-transparent px-3 py-2 dark:border-zinc-700"
            />
          </label>
        )}
        <label className="flex flex-col gap-1 text-sm">
          <span>{t.auth.emailLabel}</span>
          <input
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="rounded-lg border border-zinc-300 bg-transparent px-3 py-2 dark:border-zinc-700"
          />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span>{t.auth.passwordLabel}</span>
          <input
            type="password"
            required
            minLength={8}
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="rounded-lg border border-zinc-300 bg-transparent px-3 py-2 dark:border-zinc-700"
          />
        </label>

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
          {mode === 'login' ? t.auth.loginAction : t.auth.registerAction}
        </button>
      </form>

      <button
        type="button"
        onClick={() => {
          setMode(mode === 'login' ? 'register' : 'login');
          setError(null);
        }}
        className="mt-4 text-xs text-blue-600 hover:underline dark:text-blue-400"
      >
        {mode === 'login' ? t.auth.switchToRegister : t.auth.switchToLogin}
      </button>
      <p className="mt-3 text-xs text-zinc-500">{t.auth.guestNote}</p>
    </section>
  );
}
