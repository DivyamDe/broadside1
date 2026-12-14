import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ClientMessage,
  PublicRoomSummary,
  RoomSnapshot,
  ServerMessage,
} from './src__shared__gameTypes.ts';

export type ConnectionStatus = 'disconnected' | 'connecting' | 'connected';

// Set VITE_GAME_SERVER_URL to the deployed Broadside server URL for Android builds.
// When unset, the client uses the current origin (useful for a same-origin web deployment).
const getGameServerBaseUrl = () => {
  const configured = import.meta.env.VITE_GAME_SERVER_URL?.trim();
  return (configured || window.location.origin).replace(/\/+$/, '');
};

export type VoiceServerMessage = Extract<
  ServerMessage,
  { type: 'voice_signal' | 'voice_ring' | 'voice_ring_reply' }
>;

export function useMultiplayerClient(
  onSnapshot: (playerId: string | null, snapshot: RoomSnapshot | null) => void,
  onVoiceMessage?: (msg: VoiceServerMessage) => void
) {
  const wsRef = useRef<WebSocket | null>(null);
  const seqRef = useRef(1);
  const pingIntervalRef = useRef<number | null>(null);
  const onSnapshotRef = useRef(onSnapshot);
  onSnapshotRef.current = onSnapshot;
  const onVoiceMessageRef = useRef(onVoiceMessage);
  onVoiceMessageRef.current = onVoiceMessage;

  const [status, setStatus] = useState<ConnectionStatus>('disconnected');
  const [playerId, setPlayerId] = useState<string | null>(null);
  const [roomId, setRoomId] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<RoomSnapshot | null>(null);
  const [pingMs, setPingMs] = useState<number>(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [publicRooms, setPublicRooms] = useState<PublicRoomSummary[]>([]);

  const fetchPublicRooms = useCallback(async () => {
    try {
      const res = await fetch(`${getGameServerBaseUrl()}/api/rooms`);
      if (!res.ok) return;
      const data = (await res.json()) as { rooms?: PublicRoomSummary[] };
      if (Array.isArray(data.rooms)) {
        setPublicRooms(data.rooms);
      }
    } catch {
      // ignore transient network errors
    }
  }, []);

  const clearSocket = useCallback(() => {
    if (pingIntervalRef.current !== null) {
      window.clearInterval(pingIntervalRef.current);
      pingIntervalRef.current = null;
    }
    if (wsRef.current) {
      wsRef.current.onopen = null;
      wsRef.current.onmessage = null;
      wsRef.current.onclose = null;
      wsRef.current.onerror = null;
      wsRef.current.close();
      wsRef.current = null;
    }
  }, []);

  const sendMessage = useCallback((msg: ClientMessage) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }, []);

  const connectAndSend = useCallback(
    (initialMsg: ClientMessage) => {
      clearSocket();
      setErrorMsg(null);
      setStatus('connecting');

      const serverUrl = new URL(getGameServerBaseUrl());
      serverUrl.protocol = serverUrl.protocol === 'https:' ? 'wss:' : 'ws:';
      serverUrl.pathname = `${serverUrl.pathname.replace(/\/$/, '')}/ws`;
      const ws = new WebSocket(serverUrl.toString());
      wsRef.current = ws;

      ws.onopen = () => {
        setStatus('connected');
        ws.send(JSON.stringify(initialMsg));
        pingIntervalRef.current = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ping', clientTime: Date.now() } satisfies ClientMessage));
          }
        }, 2000);
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data as string) as ServerMessage;
          if (msg.type === 'pong') {
            setPingMs(Math.max(1, Date.now() - msg.clientTime));
          } else if (msg.type === 'joined') {
            setPlayerId(msg.playerId);
            setRoomId(msg.roomId);
            setSnapshot(msg.snapshot);
            onSnapshotRef.current(msg.playerId, msg.snapshot);
            const url = new URL(window.location.href);
            url.searchParams.set('room', msg.roomId);
            window.history.replaceState({}, '', url.toString());
          } else if (msg.type === 'state') {
            setSnapshot(msg.snapshot);
            onSnapshotRef.current(playerIdRef.current, msg.snapshot);
          } else if (
            msg.type === 'voice_signal' ||
            msg.type === 'voice_ring' ||
            msg.type === 'voice_ring_reply'
          ) {
            onVoiceMessageRef.current?.(msg);
          } else if (msg.type === 'error') {
            setErrorMsg(msg.message);
            clearSocket();
            setStatus('disconnected');
            setPlayerId(null);
            setRoomId(null);
            setSnapshot(null);
            onSnapshotRef.current(null, null);
          }
        } catch {
          // ignore malformed messages
        }
      };

      ws.onerror = () => {
        setErrorMsg('Unable to reach game server. Please retry.');
      };

      ws.onclose = () => {
        if (pingIntervalRef.current !== null) {
          window.clearInterval(pingIntervalRef.current);
          pingIntervalRef.current = null;
        }
        setStatus('disconnected');
      };
    },
    [clearSocket]
  );

  const playerIdRef = useRef<string | null>(null);
  playerIdRef.current = playerId;

  const quickPlay = useCallback(
    (name: string, arenaId?: import('./src__shared__gameTypes.ts').ArenaId) => {
      connectAndSend({ type: 'join', name, quickPlay: true, arenaId });
    },
    [connectAndSend]
  );

  const createPrivateRoom = useCallback(
    (name: string, arenaId?: import('./src__shared__gameTypes.ts').ArenaId) => {
      connectAndSend({ type: 'join', name, createPrivate: true, arenaId });
    },
    [connectAndSend]
  );

  const joinRoomByCode = useCallback(
    (name: string, code: string) => {
      connectAndSend({ type: 'join', name, roomId: code.trim().toUpperCase() });
    },
    [connectAndSend]
  );

  const leaveRoom = useCallback(() => {
    sendMessage({ type: 'leave' });
    clearSocket();
    setStatus('disconnected');
    setPlayerId(null);
    setRoomId(null);
    setSnapshot(null);
    onSnapshotRef.current(null, null);
    const url = new URL(window.location.href);
    url.searchParams.delete('room');
    window.history.replaceState({}, '', url.toString());
    void fetchPublicRooms();
  }, [clearSocket, fetchPublicRooms, sendMessage]);

  const sendInput = useCallback(
    (moveX: number, moveY: number, aimAngle: number, fire: boolean, dash: boolean) => {
      sendMessage({
        type: 'input',
        seq: seqRef.current++,
        moveX,
        moveY,
        aimAngle,
        fire,
        dash,
      });
    },
    [sendMessage]
  );

  useEffect(() => {
    void fetchPublicRooms();
    const timer = window.setInterval(() => {
      if (!wsRef.current) {
        void fetchPublicRooms();
      }
    }, 5000);
    return () => {
      window.clearInterval(timer);
      clearSocket();
    };
  }, [clearSocket, fetchPublicRooms]);

  return {
    status,
    playerId,
    roomId,
    snapshot,
    pingMs,
    errorMsg,
    publicRooms,
    setErrorMsg,
    fetchPublicRooms,
    quickPlay,
    createPrivateRoom,
    joinRoomByCode,
    leaveRoom,
    sendInput,
    sendAction: sendMessage,
  };
}
