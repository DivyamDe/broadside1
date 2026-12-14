import { useCallback, useEffect, useRef, useState } from 'react';
import { ClientMessage, RoomSnapshot, VoiceIceCandidate } from './src__shared__gameTypes.ts';
import { VoiceServerMessage } from './src__game__useMultiplayerClient.ts';

const ICE_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
  ],
};

export interface IncomingVoiceCall {
  fromId: string;
  fromName: string;
  fromColor: string;
}

interface PeerEntry {
  pc: RTCPeerConnection;
  audioEl: HTMLAudioElement | null;
  pendingIce: VoiceIceCandidate[];
  makingOffer: boolean;
  polite: boolean;
}

interface UseVoiceChatOptions {
  playerId: string | null;
  snapshot: RoomSnapshot | null;
  sendMessage: (msg: ClientMessage) => void;
}

function playRingTone(): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const freqs = [587.33, 880];
    freqs.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const start = now + i * 0.14;
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.exponentialRampToValueAtTime(0.09, start + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.3);
    });
    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 800);
  } catch {
    // ignore autoplay restriction
  }
}

export function useVoiceChat({ playerId, snapshot, sendMessage }: UseVoiceChatOptions) {
  const [inCall, setInCall] = useState(false);
  const [micMuted, setMicMuted] = useState(false);
  const [listenOnly, setListenOnly] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const [localSpeaking, setLocalSpeaking] = useState(false);
  const [mutedPeers, setMutedPeers] = useState<Record<string, boolean>>({});
  const [incomingCall, setIncomingCall] = useState<IncomingVoiceCall | null>(null);
  const [ringingTargetId, setRingingTargetId] = useState<string | null>(null);
  const [callNotice, setCallNotice] = useState<string | null>(null);

  const inCallRef = useRef(inCall);
  inCallRef.current = inCall;
  const micMutedRef = useRef(micMuted);
  micMutedRef.current = micMuted;
  const localSpeakingRef = useRef(localSpeaking);
  localSpeakingRef.current = localSpeaking;
  const playerIdRef = useRef(playerId);
  playerIdRef.current = playerId;
  const mutedPeersRef = useRef(mutedPeers);
  mutedPeersRef.current = mutedPeers;

  const localStreamRef = useRef<MediaStream | null>(null);
  const peersRef = useRef<Map<string, PeerEntry>>(new Map());
  const audioCtxRef = useRef<AudioContext | null>(null);
  const meterTimerRef = useRef<number | null>(null);
  const noticeTimerRef = useRef<number | null>(null);
  const ringTimeoutRef = useRef<number | null>(null);

  const showNotice = useCallback((text: string) => {
    setCallNotice(text);
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
    }
    noticeTimerRef.current = window.setTimeout(() => {
      setCallNotice(null);
      noticeTimerRef.current = null;
    }, 3500);
  }, []);

  const syncVoiceState = useCallback(
    (joined: boolean, muted: boolean, speaking: boolean) => {
      sendMessage({
        type: 'voice_state',
        joined,
        muted,
        speaking: joined && !muted && speaking,
      });
    },
    [sendMessage]
  );

  const closePeer = useCallback((peerId: string) => {
    const entry = peersRef.current.get(peerId);
    if (!entry) return;
    peersRef.current.delete(peerId);
    try {
      entry.pc.onicecandidate = null;
      entry.pc.ontrack = null;
      entry.pc.onconnectionstatechange = null;
      entry.pc.close();
    } catch {
      // ignore
    }
    if (entry.audioEl) {
      try {
        entry.audioEl.pause();
        entry.audioEl.srcObject = null;
        entry.audioEl.remove();
      } catch {
        // ignore
      }
    }
  }, []);

  const stopMeter = useCallback(() => {
    if (meterTimerRef.current !== null) {
      window.clearInterval(meterTimerRef.current);
      meterTimerRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (localSpeakingRef.current) {
      localSpeakingRef.current = false;
      setLocalSpeaking(false);
    }
  }, []);

  const startLocalMeter = useCallback(
    (stream: MediaStream) => {
      stopMeter();
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        audioCtxRef.current = ctx;
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.4;
        source.connect(analyser);
        const bins = new Uint8Array(analyser.frequencyBinCount);

        meterTimerRef.current = window.setInterval(() => {
          if (!inCallRef.current || micMutedRef.current) {
            if (localSpeakingRef.current) {
              localSpeakingRef.current = false;
              setLocalSpeaking(false);
              syncVoiceState(inCallRef.current, micMutedRef.current, false);
            }
            return;
          }
          analyser.getByteFrequencyData(bins);
          let sum = 0;
          for (let i = 0; i < bins.length; i++) sum += bins[i];
          const avg = sum / (bins.length * 255);
          const speakingNow = avg > 0.032;
          if (speakingNow !== localSpeakingRef.current) {
            localSpeakingRef.current = speakingNow;
            setLocalSpeaking(speakingNow);
            syncVoiceState(true, micMutedRef.current, speakingNow);
          }
        }, 120);
      } catch {
        // AudioContext meter unavailable; voice still works without level indicator
      }
    },
    [stopMeter, syncVoiceState]
  );

  const createPeerConnection = useCallback(
    (peerId: string): PeerEntry => {
      const existing = peersRef.current.get(peerId);
      if (existing) return existing;

      const myId = playerIdRef.current ?? '';
      const polite = myId.localeCompare(peerId) > 0;
      const pc = new RTCPeerConnection(ICE_CONFIG);

      const entry: PeerEntry = {
        pc,
        audioEl: null,
        pendingIce: [],
        makingOffer: false,
        polite,
      };
      peersRef.current.set(peerId, entry);

      const stream = localStreamRef.current;
      if (stream) {
        for (const track of stream.getAudioTracks()) {
          pc.addTrack(track, stream);
        }
      } else {
        pc.addTransceiver('audio', { direction: 'recvonly' });
      }

      pc.onicecandidate = (event) => {
        if (!event.candidate) return;
        const json = event.candidate.toJSON();
        sendMessage({
          type: 'voice_signal',
          targetId: peerId,
          signal: {
            kind: 'ice',
            candidate: {
              candidate: json.candidate,
              sdpMid: json.sdpMid ?? null,
              sdpMLineIndex: json.sdpMLineIndex ?? null,
              usernameFragment: json.usernameFragment ?? null,
            },
          },
        });
      };

      pc.ontrack = (event) => {
        const remoteStream = event.streams[0] ?? new MediaStream([event.track]);
        if (!entry.audioEl) {
          const audioEl = document.createElement('audio');
          audioEl.autoplay = true;
          audioEl.setAttribute('playsinline', 'true');
          audioEl.muted = Boolean(mutedPeersRef.current[peerId]);
          audioEl.style.display = 'none';
          document.body.appendChild(audioEl);
          entry.audioEl = audioEl;
        }
        entry.audioEl.srcObject = remoteStream;
        void entry.audioEl.play().catch(() => {});
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed') {
          closePeer(peerId);
        }
      };

      return entry;
    },
    [closePeer, sendMessage]
  );

  const initiateOffer = useCallback(
    async (peerId: string) => {
      const entry = createPeerConnection(peerId);
      if (entry.makingOffer || entry.pc.signalingState !== 'stable') return;
      try {
        entry.makingOffer = true;
        const offer = await entry.pc.createOffer();
        if (entry.pc.signalingState !== 'stable') return;
        await entry.pc.setLocalDescription(offer);
        if (entry.pc.localDescription?.sdp) {
          sendMessage({
            type: 'voice_signal',
            targetId: peerId,
            signal: { kind: 'offer', sdp: entry.pc.localDescription.sdp },
          });
        }
      } catch {
        // ignore negotiation failure
      } finally {
        entry.makingOffer = false;
      }
    },
    [createPeerConnection, sendMessage]
  );

  const leaveCall = useCallback(
    (notifyServer = true) => {
      stopMeter();
      for (const peerId of Array.from(peersRef.current.keys())) {
        closePeer(peerId);
      }
      if (localStreamRef.current) {
        for (const track of localStreamRef.current.getTracks()) {
          track.stop();
        }
        localStreamRef.current = null;
      }
      inCallRef.current = false;
      micMutedRef.current = false;
      setInCall(false);
      setMicMuted(false);
      setListenOnly(false);
      setMicError(null);
      setIncomingCall(null);
      setRingingTargetId(null);
      if (ringTimeoutRef.current !== null) {
        window.clearTimeout(ringTimeoutRef.current);
        ringTimeoutRef.current = null;
      }
      if (notifyServer) {
        syncVoiceState(false, true, false);
      }
    },
    [closePeer, stopMeter, syncVoiceState]
  );

  const joinCall = useCallback(async (): Promise<boolean> => {
    if (inCallRef.current) return true;

    let stream: MediaStream | null = null;
    let isListenOnly = false;
    let errText: string | null = null;

    if (!navigator.mediaDevices?.getUserMedia) {
      isListenOnly = true;
      errText = 'Microphone unavailable — joined in listen-only mode';
    } else {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
      } catch {
        isListenOnly = true;
        errText = 'Mic blocked — joined in listen-only mode';
      }
    }

    localStreamRef.current = stream;
    if (stream) {
      startLocalMeter(stream);
    }

    inCallRef.current = true;
    micMutedRef.current = isListenOnly;
    setInCall(true);
    setListenOnly(isListenOnly);
    setMicMuted(isListenOnly);
    setMicError(errText);
    syncVoiceState(true, isListenOnly, false);
    return true;
  }, [startLocalMeter, syncVoiceState]);

  const toggleMicMute = useCallback(async () => {
    if (!inCallRef.current) {
      await joinCall();
      return;
    }

    // If currently in listen-only mode, retry requesting microphone access
    if (listenOnly && !localStreamRef.current && navigator.mediaDevices?.getUserMedia) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
        localStreamRef.current = stream;
        startLocalMeter(stream);
        setListenOnly(false);
        setMicError(null);
        micMutedRef.current = false;
        setMicMuted(false);
        // Renegotiate peers to send mic audio
        for (const peerId of Array.from(peersRef.current.keys())) {
          closePeer(peerId);
        }
        syncVoiceState(true, false, false);
        return;
      } catch {
        showNotice('Allow microphone access in your browser to talk');
        return;
      }
    }

    const nextMuted = !micMutedRef.current;
    micMutedRef.current = nextMuted;
    setMicMuted(nextMuted);
    if (localStreamRef.current) {
      for (const track of localStreamRef.current.getAudioTracks()) {
        track.enabled = !nextMuted;
      }
    }
    if (nextMuted) {
      localSpeakingRef.current = false;
      setLocalSpeaking(false);
    }
    syncVoiceState(true, nextMuted, false);
  }, [closePeer, joinCall, listenOnly, showNotice, startLocalMeter, syncVoiceState]);

  const togglePeerMute = useCallback((peerId: string) => {
    setMutedPeers((prev) => {
      const nextVal = !prev[peerId];
      const entry = peersRef.current.get(peerId);
      if (entry?.audioEl) {
        entry.audioEl.muted = nextVal;
      }
      return { ...prev, [peerId]: nextVal };
    });
  }, []);

  const callPlayer = useCallback(
    async (targetId: string, targetName: string) => {
      if (!inCallRef.current) {
        await joinCall();
      }
      setRingingTargetId(targetId);
      if (ringTimeoutRef.current !== null) {
        window.clearTimeout(ringTimeoutRef.current);
      }
      ringTimeoutRef.current = window.setTimeout(() => {
        setRingingTargetId(null);
        ringTimeoutRef.current = null;
      }, 12000);
      sendMessage({ type: 'voice_ring', targetId });
      showNotice(`Calling ${targetName}...`);
    },
    [joinCall, sendMessage, showNotice]
  );

  const acceptIncomingCall = useCallback(async () => {
    if (!incomingCall) return;
    const caller = incomingCall;
    setIncomingCall(null);
    await joinCall();
    sendMessage({ type: 'voice_ring_reply', targetId: caller.fromId, accepted: true });
    showNotice(`Connected with ${caller.fromName}`);
  }, [incomingCall, joinCall, sendMessage, showNotice]);

  const declineIncomingCall = useCallback(() => {
    if (!incomingCall) return;
    const caller = incomingCall;
    setIncomingCall(null);
    sendMessage({ type: 'voice_ring_reply', targetId: caller.fromId, accepted: false });
  }, [incomingCall, sendMessage]);

  const handleVoiceMessage = useCallback(
    async (msg: VoiceServerMessage) => {
      if (msg.type === 'voice_ring') {
        playRingTone();
        setIncomingCall({
          fromId: msg.fromId,
          fromName: msg.fromName,
          fromColor: msg.fromColor,
        });
        return;
      }

      if (msg.type === 'voice_ring_reply') {
        setRingingTargetId((curr) => (curr === msg.fromId ? null : curr));
        if (ringTimeoutRef.current !== null) {
          window.clearTimeout(ringTimeoutRef.current);
          ringTimeoutRef.current = null;
        }
        showNotice(
          msg.accepted
            ? `${msg.fromName} joined your voice call`
            : `${msg.fromName} declined the call`
        );
        return;
      }

      if (msg.type === 'voice_signal') {
        if (!inCallRef.current) return;
        const entry = createPeerConnection(msg.fromId);
        const pc = entry.pc;

        try {
          if (msg.signal.kind === 'offer') {
            const offerCollision = entry.makingOffer || pc.signalingState !== 'stable';
            if (offerCollision) {
              if (!entry.polite) return;
              await pc.setLocalDescription({ type: 'rollback' });
            }
            await pc.setRemoteDescription({ type: 'offer', sdp: msg.signal.sdp });
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            if (pc.localDescription?.sdp) {
              sendMessage({
                type: 'voice_signal',
                targetId: msg.fromId,
                signal: { kind: 'answer', sdp: pc.localDescription.sdp },
              });
            }
            while (entry.pendingIce.length > 0) {
              const cand = entry.pendingIce.shift();
              if (cand) await pc.addIceCandidate(cand).catch(() => {});
            }
          } else if (msg.signal.kind === 'answer') {
            if (pc.signalingState === 'have-local-offer') {
              await pc.setRemoteDescription({ type: 'answer', sdp: msg.signal.sdp });
              while (entry.pendingIce.length > 0) {
                const cand = entry.pendingIce.shift();
                if (cand) await pc.addIceCandidate(cand).catch(() => {});
              }
            }
          } else if (msg.signal.kind === 'ice') {
            if (pc.remoteDescription) {
              await pc.addIceCandidate(msg.signal.candidate).catch(() => {});
            } else {
              entry.pendingIce.push(msg.signal.candidate);
            }
          }
        } catch {
          // ignore transient signaling error
        }
      }
    },
    [createPeerConnection, sendMessage, showNotice]
  );

  // Sync active RTCPeerConnections with human peers who are in voice call in this room
  useEffect(() => {
    if (!snapshot) {
      if (inCallRef.current) {
        leaveCall(false);
      }
      return;
    }

    if (!inCall || !playerId) {
      for (const peerId of Array.from(peersRef.current.keys())) {
        closePeer(peerId);
      }
      return;
    }

    const activeVoicePeers = new Set<string>();
    for (const s of snapshot.ships) {
      if (!s.isBot && s.id !== playerId && s.voiceJoined) {
        activeVoicePeers.add(s.id);
        if (!peersRef.current.has(s.id)) {
          createPeerConnection(s.id);
          if (playerId.localeCompare(s.id) < 0) {
            void initiateOffer(s.id);
          }
        }
      }
    }

    for (const peerId of Array.from(peersRef.current.keys())) {
      if (!activeVoicePeers.has(peerId)) {
        closePeer(peerId);
      }
    }
  }, [closePeer, createPeerConnection, inCall, initiateOffer, leaveCall, playerId, snapshot]);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
      }
      leaveCall(false);
    };
  }, [leaveCall]);

  return {
    inCall,
    micMuted,
    listenOnly,
    micError,
    localSpeaking,
    mutedPeers,
    incomingCall,
    ringingTargetId,
    callNotice,
    joinCall,
    leaveCall,
    toggleMicMute,
    togglePeerMute,
    callPlayer,
    acceptIncomingCall,
    declineIncomingCall,
    handleVoiceMessage,
  };
}
