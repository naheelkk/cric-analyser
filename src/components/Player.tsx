import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from 'react';
import type { DeliveryAnalysis, PoseFrame, SpeedPoint, VideoMeta } from '../types';
import { drawOverlay } from '../lib/draw';
import { DEFAULT_FLIGHT } from '../lib/analysis';
import { PauseIcon, PlayIcon, RotateCcwIcon, ScanIcon } from './Icons';

interface PlayerProps {
  meta: VideoMeta;
  frames: PoseFrame[];
  analysis: DeliveryAnalysis;
  releaseTime: number;
  arrivalTime: number;
  /** True after the user sets the reached point. */
  arrivalSet: boolean;
  currentTime: number;
  playing: boolean;
  videoRef: RefObject<HTMLVideoElement | null>;
  /** Manual release point change from drag, keys or the speed card. */
  onReleaseTimeChange: (time: number) => void;
  /** Moves the placeholder arrival along with REL, or out of its way. */
  onArrivalTimeChange: (time: number) => void;
  /** The user moved ARR or set the reached point at the playhead. */
  onArrivalMarkerSet: (time: number) => void;
  /** Set the release point at the current playhead. */
  onMarkRelease: () => void;
  /** Set the reached point at the current playhead. */
  onMarkReached: () => void;
  onCurrentTimeChange: (time: number) => void;
  onPlayingChange: (playing: boolean) => void;
  onSeek: (time: number) => void;
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

const RATES = [1, 0.5, 0.25];

function formatClock(seconds: number, duration: number) {
  const safe = Math.max(0, Math.min(seconds, duration || 0));
  const secondsText = safe < 10 ? `0${safe.toFixed(2)}` : safe.toFixed(2);
  return `0:${secondsText}`;
}

export function Player({
  meta,
  frames,
  analysis,
  releaseTime,
  arrivalTime,
  arrivalSet,
  currentTime,
  playing,
  videoRef,
  onReleaseTimeChange,
  onArrivalTimeChange,
  onArrivalMarkerSet,
  onMarkRelease,
  onMarkReached,
  onCurrentTimeChange,
  onPlayingChange,
  onSeek,
}: PlayerProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [showSkeleton, setShowSkeleton] = useState(true);
  const [rate, setRate] = useState(1);
  const [resizeTick, setResizeTick] = useState(0);

  const ffcTime = frames[analysis.ffcIndex]?.t ?? releaseTime;
  const poseLock = Math.round(analysis.poseCoverage * 100);
  const isPortrait = meta.height > meta.width * 1.05;

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const observer = new ResizeObserver(() => setResizeTick((value) => value + 1));
    observer.observe(stage);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (video) video.playbackRate = rate;
  }, [rate, videoRef]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    drawOverlay(canvas, {
      frames,
      analysis,
      currentTime,
      releaseTime,
      showSkeleton,
      videoWidth: meta.width,
      videoHeight: meta.height,
    });
  }, [
    frames,
    analysis,
    currentTime,
    releaseTime,
    showSkeleton,
    meta.width,
    meta.height,
    resizeTick,
  ]);

  // Smoothly follow the video clock while the clip is playing.
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const tick = () => {
      const video = videoRef.current;
      if (video && !video.paused) {
        onCurrentTimeChange(video.currentTime);
        if (!video.ended) raf = requestAnimationFrame(tick);
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, onCurrentTimeChange, videoRef]);

  const togglePlay = () => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      if (video.ended || video.currentTime >= meta.duration - 0.03) {
        video.currentTime = 0;
        onCurrentTimeChange(0);
      }
      video.playbackRate = rate;
      void video.play().catch(() => onPlayingChange(false));
    } else {
      video.pause();
    }
  };

  const handleLoadedMetadata = () => {
    const video = videoRef.current;
    if (!video) return;
    video.playbackRate = rate;
    if (Math.abs(video.currentTime - releaseTime) > 0.01) {
      try {
        video.currentTime = releaseTime;
      } catch {
        // The frame will be drawn as soon as the browser can seek.
      }
    }
  };

  const changeRelease = (time: number) => {
    if (!arrivalSet) {
      // No reached point yet: keep the placeholder arrival one default flight after REL.
      const nextRelease = clamp(time, 0, Math.max(0, meta.duration - 0.05));
      onReleaseTimeChange(nextRelease);
      onArrivalTimeChange(Math.min(meta.duration, nextRelease + DEFAULT_FLIGHT));
      return;
    }
    onReleaseTimeChange(clamp(time, 0, Math.max(0, arrivalTime - 0.05)));
  };

  const changeArrival = (time: number) => {
    onArrivalMarkerSet(clamp(time, Math.min(meta.duration, releaseTime + 0.05), meta.duration));
  };

  return (
    <section className={`player-card ${isPortrait ? 'is-portrait' : ''}`} aria-label="Video analysis player">
      <div
        className="player-stage"
        ref={stageRef}
        style={isPortrait ? { aspectRatio: `${meta.width} / ${meta.height}` } : undefined}
      >
        <video
          key={meta.url}
          ref={videoRef}
          className="player-video"
          src={meta.url}
          playsInline
          muted
          preload="auto"
          onLoadedMetadata={handleLoadedMetadata}
          onPlay={() => onPlayingChange(true)}
          onPause={() => onPlayingChange(false)}
          onEnded={() => onPlayingChange(false)}
          onTimeUpdate={(event) => {
            if (event.currentTarget.paused) onCurrentTimeChange(event.currentTarget.currentTime);
          }}
          onClick={togglePlay}
        />
        <canvas ref={canvasRef} className="player-canvas" aria-hidden="true" />

        <div className="stage-chip">
          <i className="live-dot" />
          Pose lock {poseLock}%
        </div>

        <button
          type="button"
          className={`stage-toggle ${showSkeleton ? 'is-on' : ''}`}
          aria-pressed={showSkeleton}
          onClick={() => setShowSkeleton((value) => !value)}
        >
          <ScanIcon size={14} />
          Skeleton {showSkeleton ? 'on' : 'off'}
        </button>

        {!showSkeleton && (
          <div className="stage-hidden-note">Pose overlay is hidden. Turn it on to see joint angles.</div>
        )}
      </div>

      <div className="player-controls">
        <button type="button" className="play-button" onClick={togglePlay} aria-label={playing ? 'Pause video' : 'Play video'}>
          {playing ? <PauseIcon size={17} /> : <PlayIcon size={17} />}
        </button>
        <span className="timecode">
          {formatClock(currentTime, meta.duration)}
          <span className="timecode-sep">/</span>
          {formatClock(meta.duration, meta.duration)}
        </span>
        <div className="controls-spacer" />
        <button
          type="button"
          className="control-chip"
          onClick={() => setRate((value) => RATES[(RATES.indexOf(value) + 1) % RATES.length])}
          aria-label={`Playback speed ${rate} times. Click to change.`}
        >
          {rate}× speed
        </button>
        <button
          type="button"
          className="control-icon"
          onClick={() => onSeek(0)}
          aria-label="Restart video from the start"
          title="Restart clip"
        >
          <RotateCcwIcon size={15} />
        </button>
      </div>

      <Timeline
        duration={meta.duration}
        currentTime={currentTime}
        releaseTime={releaseTime}
        arrivalTime={arrivalTime}
        ffcTime={ffcTime}
        speedSeries={analysis.speedSeries}
        onSeek={onSeek}
        onPauseForDrag={() => videoRef.current?.pause()}
        onReleaseChange={changeRelease}
        onArrivalChange={changeArrival}
      />

      <div className="mark-row">
        <div className="legend">
          <span>
            <i className="legend-swatch swatch-release" />
            Release point <b>{releaseTime.toFixed(2)}s</b>
          </span>
          <span>
            <i className="legend-swatch swatch-arrival" />
            Reached point <b>{arrivalSet ? `${arrivalTime.toFixed(2)}s` : 'Not set'}</b>
          </span>
          <span className="legend-hint">Drag REL and ARR, or set either point in the speed card.</span>
        </div>
        <div className="mark-actions">
          <button type="button" className="chip-button chip-release" onClick={onMarkRelease}>
            Set release at playhead
          </button>
          <button type="button" className="chip-button chip-arrival" onClick={onMarkReached}>
            Set reached at playhead
          </button>
        </div>
      </div>
    </section>
  );
}

interface TimelineProps {
  duration: number;
  currentTime: number;
  releaseTime: number;
  arrivalTime: number;
  ffcTime: number;
  speedSeries: SpeedPoint[];
  onSeek: (time: number) => void;
  onPauseForDrag: () => void;
  onReleaseChange: (time: number) => void;
  onArrivalChange: (time: number) => void;
}

function Timeline({
  duration,
  currentTime,
  releaseTime,
  arrivalTime,
  ffcTime,
  speedSeries,
  onSeek,
  onPauseForDrag,
  onReleaseChange,
  onArrivalChange,
}: TimelineProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const scrubbingRef = useRef(false);
  const [drag, setDrag] = useState<'release' | 'arrival' | null>(null);

  const safeDuration = Math.max(duration, 0.01);
  const pct = useCallback((time: number) => clamp(time / safeDuration, 0, 1) * 100, [safeDuration]);
  const timeAt = useCallback(
    (clientX: number) => {
      const rect = trackRef.current?.getBoundingClientRect();
      if (!rect || rect.width <= 0) return 0;
      return clamp((clientX - rect.left) / rect.width, 0, 1) * safeDuration;
    },
    [safeDuration],
  );

  useEffect(() => {
    if (!drag) return;
    const move = (event: PointerEvent) => {
      const time = timeAt(event.clientX);
      if (drag === 'release') onReleaseChange(Math.min(time, arrivalTime - 0.05));
      else onArrivalChange(Math.max(time, releaseTime + 0.05));
    };
    const stop = () => setDrag(null);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
    };
  }, [drag, timeAt, arrivalTime, releaseTime, onReleaseChange, onArrivalChange]);

  const handleTrackDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    onPauseForDrag();
    event.currentTarget.setPointerCapture(event.pointerId);
    scrubbingRef.current = true;
    onSeek(timeAt(event.clientX));
  };

  const handleTrackMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!scrubbingRef.current) return;
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    onSeek(timeAt(event.clientX));
  };

  const stopScrub = (event: ReactPointerEvent<HTMLDivElement>) => {
    scrubbingRef.current = false;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const spark = useMemo(() => {
    if (speedSeries.length < 2) return null;
    const maxSpeed = Math.max(...speedSeries.map((point) => point.speed), 0.001);
    const coords = speedSeries.map((point) => {
      const x = clamp(point.t / safeDuration, 0, 1) * 100;
      const y = 88 - (point.speed / maxSpeed) * 74;
      return { x, y };
    });
    const line = coords
      .map((point, index) => `${index === 0 ? 'M' : 'L'}${point.x.toFixed(2)} ${point.y.toFixed(2)}`)
      .join(' ');
    const first = coords[0];
    const last = coords[coords.length - 1];
    const area = `${line} L${last.x.toFixed(2)} 100 L${first.x.toFixed(2)} 100 Z`;
    return { line, area };
  }, [speedSeries, safeDuration]);

  const nudge = (kind: 'release' | 'arrival', direction: -1 | 1) => {
    onPauseForDrag();
    const step = Math.max(0.02, safeDuration / 150);
    if (kind === 'release') {
      onReleaseChange(clamp(releaseTime + direction * step, 0, arrivalTime - 0.05));
    } else {
      onArrivalChange(clamp(arrivalTime + direction * step, releaseTime + 0.05, safeDuration));
    }
  };

  const handleKey = (kind: 'release' | 'arrival') => (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      nudge(kind, -1);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      nudge(kind, 1);
    }
  };

  const ffcPct = pct(ffcTime);
  // Only flag front foot contact when it is clearly before release; a tag almost on
  // top of REL would just repeat the release marker.
  const showFfc = releaseTime - ffcTime > 0.15;

  return (
    <div className="timeline-wrap">
      <div className="timeline-head">
        <span className="timeline-title">Arm speed over time</span>
        <span className="timeline-sub">Click the track to scrub. Drag the flags to calibrate speed.</span>
      </div>
      <div
        className="timeline"
        ref={trackRef}
        onPointerDown={handleTrackDown}
        onPointerMove={handleTrackMove}
        onPointerUp={stopScrub}
        onPointerCancel={stopScrub}
      >
        {spark && (
          <svg className="tl-spark" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <defs>
              <linearGradient id="tlSparkFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#c8f565" stopOpacity="0.3" />
                <stop offset="100%" stopColor="#c8f565" stopOpacity="0" />
              </linearGradient>
            </defs>
            <path d={spark.area} fill="url(#tlSparkFill)" />
            <path
              d={spark.line}
              fill="none"
              stroke="#c8f565"
              strokeOpacity="0.8"
              strokeWidth="1.6"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
        )}

        <div
          className="tl-region"
          style={{
            left: `${pct(releaseTime)}%`,
            width: `${Math.max(0, pct(arrivalTime) - pct(releaseTime))}%`,
          }}
        />
        <div className="tl-rail" />
        <div className="tl-progress" style={{ width: `${pct(currentTime)}%` }} />
        {showFfc && (
          <div className="tl-ffc" style={{ left: `${ffcPct}%` }} title="Front foot contact">
            <span>FFC</span>
          </div>
        )}
        <div className="tl-playhead" style={{ left: `${pct(currentTime)}%` }} />

        <button
          type="button"
          className={`tl-handle tl-handle-release ${drag === 'release' ? 'is-dragging' : ''}`}
          style={{ left: `${pct(releaseTime)}%` }}
          aria-label={`Release marker at ${releaseTime.toFixed(2)} seconds. Drag or use arrow keys to move.`}
          onPointerDown={(event) => {
            event.stopPropagation();
            if (event.pointerType === 'mouse' && event.button !== 0) return;
            onPauseForDrag();
            setDrag('release');
          }}
          onKeyDown={handleKey('release')}
        >
          <span className="tl-flag tl-flag-release">REL</span>
        </button>

        <button
          type="button"
          className={`tl-handle tl-handle-arrival ${drag === 'arrival' ? 'is-dragging' : ''}`}
          style={{ left: `${pct(arrivalTime)}%` }}
          aria-label={`Reached point marker at ${arrivalTime.toFixed(2)} seconds. Drag or use arrow keys to move.`}
          onPointerDown={(event) => {
            event.stopPropagation();
            if (event.pointerType === 'mouse' && event.button !== 0) return;
            onPauseForDrag();
            setDrag('arrival');
          }}
          onKeyDown={handleKey('arrival')}
        >
          <span className="tl-flag tl-flag-arrival" title="Reached point">
            ARR
          </span>
        </button>
      </div>
      <div className="tl-ticks" aria-hidden="true">
        <span>0.00s</span>
        <span>{(safeDuration / 2).toFixed(2)}s</span>
        <span>{safeDuration.toFixed(2)}s</span>
      </div>
    </div>
  );
}
