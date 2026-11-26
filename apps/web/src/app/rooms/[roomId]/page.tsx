import { Suspense } from 'react';
import { MediaRoomView } from '@/features/media/media-room-view';
import { getDictionary } from '@/i18n';

const t = getDictionary('vi');

async function RoomContent({ params }: { params: Promise<{ roomId: string }> }) {
  const { roomId } = await params;
  return <MediaRoomView roomId={roomId} />;
}

export default function RoomPage({ params }: { params: Promise<{ roomId: string }> }) {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-zinc-950 text-sm text-zinc-400">
          {t.meeting.loadingRoom}
        </div>
      }
    >
      <RoomContent params={params} />
    </Suspense>
  );
}
