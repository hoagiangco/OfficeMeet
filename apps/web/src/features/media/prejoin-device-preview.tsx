'use client';

import { useEffect, useRef, useState } from 'react';
import { useLocale } from '@/components/language-switcher';

export interface SelectedDevices {
  audioInputId: string;
  videoInputId: string;
  audioOutputId: string;
  initialMicEnabled: boolean;
  initialCamEnabled: boolean;
}

export function PrejoinDevicePreview({
  value,
  onChange,
}: {
  value: SelectedDevices;
  onChange: (next: SelectedDevices) => void;
}) {
  const { t } = useLocale();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [mics, setMics] = useState<MediaDeviceInfo[]>([]);
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [speakers, setSpeakers] = useState<MediaDeviceInfo[]>([]);
  const [previewActive, setPreviewActive] = useState(false);

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        for (const track of streamRef.current.getTracks()) {
          track.stop();
        }
        streamRef.current = null;
      }
    };
  }, []);

  async function refreshDeviceList() {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) return;
    const list = await navigator.mediaDevices.enumerateDevices().catch(() => []);
    setMics(list.filter((d) => d.kind === 'audioinput'));
    setCameras(list.filter((d) => d.kind === 'videoinput'));
    setSpeakers(list.filter((d) => d.kind === 'audiooutput'));
  }

  async function startPreview(videoDeviceId?: string) {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) return;
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: value.initialCamEnabled
          ? videoDeviceId
            ? { deviceId: { exact: videoDeviceId } }
            : true
          : false,
        audio: value.initialMicEnabled
          ? value.audioInputId
            ? { deviceId: { exact: value.audioInputId } }
            : true
          : false,
      });
      streamRef.current = stream;
      setPreviewActive(true);
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
      await refreshDeviceList();
    } catch {
      setPreviewActive(false);
    }
  }

  function toggleInitialCam() {
    const nextCam = !value.initialCamEnabled;
    onChange({ ...value, initialCamEnabled: nextCam });
    if (streamRef.current) {
      for (const track of streamRef.current.getVideoTracks()) {
        track.enabled = nextCam;
      }
    }
  }

  function toggleInitialMic() {
    const nextMic = !value.initialMicEnabled;
    onChange({ ...value, initialMicEnabled: nextMic });
    if (streamRef.current) {
      for (const track of streamRef.current.getAudioTracks()) {
        track.enabled = nextMic;
      }
    }
  }

  return (
    <div className="mt-4 space-y-3">
      <div className="relative flex aspect-video w-full items-center justify-center overflow-hidden rounded-xl border border-zinc-200 bg-zinc-900 dark:border-zinc-800">
        {previewActive && value.initialCamEnabled ? (
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className="h-full w-full -scale-x-100 object-cover"
          />
        ) : (
          <button
            type="button"
            onClick={() => void startPreview(value.videoInputId || undefined)}
            className="rounded-lg bg-zinc-800 px-3.5 py-2 text-xs font-medium text-zinc-100 hover:bg-zinc-700"
          >
            {t.meeting.previewEnableButton}
          </button>
        )}

        <div className="absolute bottom-2 flex gap-2">
          <button
            type="button"
            onClick={toggleInitialMic}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
              value.initialMicEnabled
                ? 'bg-black/70 text-white hover:bg-black/80'
                : 'bg-red-600 text-white'
            }`}
          >
            {value.initialMicEnabled ? t.meeting.micOn : t.meeting.micOff}
          </button>
          <button
            type="button"
            onClick={toggleInitialCam}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
              value.initialCamEnabled
                ? 'bg-black/70 text-white hover:bg-black/80'
                : 'bg-red-600 text-white'
            }`}
          >
            {value.initialCamEnabled ? t.meeting.camOn : t.meeting.camOff}
          </button>
        </div>
      </div>

      {mics.length > 0 && (
        <div className="grid grid-cols-1 gap-2 text-xs">
          <label className="flex flex-col gap-1">
            <span className="text-zinc-500">{t.meeting.micDeviceLabel}</span>
            <select
              value={value.audioInputId}
              onChange={(e) => onChange({ ...value, audioInputId: e.target.value })}
              className="rounded-lg border border-zinc-300 bg-transparent px-2.5 py-1.5 dark:border-zinc-700"
            >
              <option value="">{t.meeting.defaultDevice}</option>
              {mics.map((d, i) => (
                <option key={d.deviceId || i} value={d.deviceId}>
                  {d.label || `${t.meeting.micDeviceLabel} ${i + 1}`}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-zinc-500">{t.meeting.cameraDeviceLabel}</span>
            <select
              value={value.videoInputId}
              onChange={(e) => {
                const id = e.target.value;
                onChange({ ...value, videoInputId: id });
                if (previewActive) void startPreview(id || undefined);
              }}
              className="rounded-lg border border-zinc-300 bg-transparent px-2.5 py-1.5 dark:border-zinc-700"
            >
              <option value="">{t.meeting.defaultDevice}</option>
              {cameras.map((d, i) => (
                <option key={d.deviceId || i} value={d.deviceId}>
                  {d.label || `${t.meeting.cameraDeviceLabel} ${i + 1}`}
                </option>
              ))}
            </select>
          </label>

          {speakers.length > 0 && (
            <label className="flex flex-col gap-1">
              <span className="text-zinc-500">{t.meeting.speakerDeviceLabel}</span>
              <select
                value={value.audioOutputId}
                onChange={(e) => onChange({ ...value, audioOutputId: e.target.value })}
                className="rounded-lg border border-zinc-300 bg-transparent px-2.5 py-1.5 dark:border-zinc-700"
              >
                <option value="">{t.meeting.defaultDevice}</option>
                {speakers.map((d, i) => (
                  <option key={d.deviceId || i} value={d.deviceId}>
                    {d.label || `${t.meeting.speakerDeviceLabel} ${i + 1}`}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      )}
    </div>
  );
}
