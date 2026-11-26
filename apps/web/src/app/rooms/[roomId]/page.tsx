import { Suspense } from 'react';
import { MediaRoomView } from '@/features/media/media-room-view';

async function RoomContent({ params }: { params: Promise<{ roomId: string }> }) {
  const { roomId } = await params;
  return <MediaRoomView roomId={roomId} />;
}

export default function RoomPage({ params }: { params: Promise<{ roomId: string }> }) {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-zinc-950 text-sm text-zinc-400">
          Đang tải phòng họp...
        </div>
      }
    >
      <RoomContent params={params} />
    </Suspense>
  );
}
