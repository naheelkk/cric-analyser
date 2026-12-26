import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type RefObject,
} from 'react';
import type {
  Arm,
  DeliveryAnalysis,
  MetricResult,
  PoseFrame,
  TrackProgress,
  VideoMeta,
} from './types';
import { analyseDelivery, DEFAULT_FLIGHT } from './lib/analysis';
import { loadPoseEngine, trackDelivery } from './lib/pose';
import { HeroIllustration } from './components/HeroIllustration';
import { Player } from './components/Player';
import { FormCard, MetricCard, SpeedCard } from './components/ReportCards';
import {
  ArrowRightIcon,
  ArrowUpRightIcon,
  BoltIcon,
  CheckIcon,
  CloseIcon,
  InfoIcon,
  LogoMark,
  ScanIcon,
  ShieldIcon,
  UploadIcon,
} from './components/Icons';

const MAX_DURATION_SECONDS = 20;
const MAX_FILE_MB = 250;
const DEMO_URL = `${import.meta.env.BASE_URL || '/'}samples/demo-delivery.mp4`;
const DEMO_SOURCE = 'https://www.pexels.com/video/young-cricketer-practicing-bowling-outdoors-37317947/';
const DEMO_LICENSE = 'https://www.pexels.com/license/';
const DEMO_AUTHOR = 'Shulabh Singh Chauhan';

type Stage = 'idle' | 'analyzing' | 'report';

function readVideoMeta(url: string): Promise<{ duration: number; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.src = url;

    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      video.removeAttribute('src');
      if (error) reject(error);
      else resolve({ duration: video.duration, width: video.videoWidth, height: video.videoHeight });
    };
    const timer = window.setTimeout(
      () => finish(new Error('The video took too long to load. Try a shorter MP4 or WebM clip.')),
      15000,
    );
    video.addEventListener(
      'loadedmetadata',
      () => {
        if (!Number.isFinite(video.duration) || video.duration <= 0 || !video.videoWidth) {
          finish(new Error('This video cannot be read in your browser. Try an MP4 (H.264) or WebM clip.'));
          return;
        }
        finish();
      },
      { once: true },
    );
    video.addEventListener(
      'error',
      () => finish(new Error('This video cannot be read in your browser. Try an MP4 (H.264) or WebM clip.')),
      { once: true },
    );
    video.load();
  });
}

function errorMessage(error: unknown) {
  if (error instanceof Error && error.message) {
    const message = error.message;
    if (message.includes('CalculatorGraph') || message.includes('Packet timestamp') || message.includes('INVALID_ARGUMENT')) {
      return 'The pose engine lost its place. Reload the page and try the clip again.';
    }
    return message.length > 240 ? `${message.slice(0, 237)}…` : message;
  }
  return 'Something went wrong while reading this clip. Try a shorter MP4 or WebM file.';
}

function formatSeconds(seconds: number) {
  return `${seconds.toFixed(1)}s`;
}

/* ------------------------------- Upload panel ------------------------------ */

interface UploadPanelProps {
  error: string | null;
  loading: boolean;
  onPick: () => void;
  onDemo: () => void;
  onFile: (file: File) => void;
}

function UploadPanel({ error, loading, onPick, onDemo, onFile }: UploadPanelProps) {
  const [dragActive, setDragActive] = useState(false);

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragActive(false);
    if (loading) return;
    const file = event.dataTransfer.files?.[0];
    if (file) onFile(file);
  };

  return (
    <aside className="upload-card" id="upload-panel" aria-label="Upload a bowling clip">
      <div className="upload-head">
        <span className="upload-kicker">New delivery</span>
        <span className="engine-pill">
          <i />
          On-device pose engine
        </span>
      </div>

      <div className="upload-panel">
        <HeroIllustration />

        {error && (
          <div className="alert" role="alert">
            <InfoIcon size={17} />
            <span>{error}</span>
          </div>
        )}

        <div
          className={`upload-drop ${dragActive ? 'is-drag' : ''}`}
          onDragOver={(event) => {
            event.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragActive(false);
          }}
          onDrop={handleDrop}
        >
          <span className="drop-icon">
            <UploadIcon size={20} />
          </span>
          <div className="drop-copy">
            <p className="drop-title">Drop your bowling clip here</p>
            <p className="drop-sub">MP4, MOV or WebM · up to 20 seconds</p>
          </div>
          <button type="button" className="btn btn-primary" onClick={onPick} disabled={loading}>
            {loading ? 'Reading clip…' : 'Choose video'}
          </button>
        </div>

        <div className="upload-foot">
          <span className="upload-privacy">
            <ShieldIcon size={14} />
            Files stay on this device
          </span>
          <button type="button" className="link-btn" onClick={onDemo} disabled={loading}>
            Try the demo delivery
            <ArrowUpRightIcon size={14} />
          </button>
        </div>
      </div>
    </aside>
  );
}

/* ---------------------------------- Landing -------------------------------- */

function Landing({
  error,
  loading,
  onPick,
  onDemo,
  onFile,
}: UploadPanelProps) {
  return (
    <main className="landing">
      <section className="hero">
        <div className="hero-copy">
          <span className="hero-eyebrow">
            <i className="eyebrow-dot" />
            Cricket bowling lab
          </span>
          <h1 className="hero-title">
            Read the action.
            <span className="hero-title-accent">Own the pace.</span>
          </h1>
          <p className="hero-lede">
            Upload a bowling clip. CreaseLab tracks your body, scores your action and turns
            release-to-reached timing into a pace estimate — all in your browser.
          </p>
          <div className="hero-cta">
            <button type="button" className="btn btn-primary" onClick={onPick} disabled={loading}>
              <UploadIcon size={18} />
              {loading ? 'Reading clip…' : 'Upload a clip'}
            </button>
            <button type="button" className="btn btn-ghost" onClick={onDemo} disabled={loading}>
              Try the demo
              <ArrowRightIcon size={16} />
            </button>
          </div>
          <div className="hero-stats">
            <div className="stat">
              <span className="stat-num">33</span>
              <span className="stat-label">body points tracked</span>
            </div>
            <div className="stat">
              <span className="stat-num">5</span>
              <span className="stat-label">mechanics checks</span>
            </div>
            <div className="stat">
              <span className="stat-num stat-num-accent">0</span>
              <span className="stat-label">videos uploaded to a server</span>
            </div>
          </div>
        </div>

        <UploadPanel
          error={error}
          loading={loading}
          onPick={onPick}
          onDemo={onDemo}
          onFile={onFile}
        />
      </section>

      <section className="how" id="how">
        <div className="how-head">
          <div>
            <p className="eyebrow">How it works</p>
            <h2>From phone clip to coaching report.</h2>
          </div>
          <p>
            No sensors, no speed gun and no upload. Film the delivery, mark the flight time and
            get a clear read on your action.
          </p>
        </div>

        <div className="how-grid">
          <article className="how-card">
            <span className="how-num">01</span>
            <span className="how-icon">
              <UploadIcon size={19} />
            </span>
            <h3>Upload a clip</h3>
            <p>
              Film side-on and keep the bowler in frame from run-up to follow-through. A clip of
              5–15 seconds works best.
            </p>
          </article>
          <article className="how-card">
            <span className="how-num">02</span>
            <span className="how-icon">
              <ScanIcon size={19} />
            </span>
            <h3>Track the action</h3>
            <p>
              The pose model maps 33 body points on your device. It finds the bowling arm, the
              release frame and front foot contact.
            </p>
          </article>
          <article className="how-card">
            <span className="how-num">03</span>
            <span className="how-icon">
              <BoltIcon size={19} />
            </span>
            <h3>Read your numbers</h3>
            <p>
              Get a form score across five checks, one coaching cue for each, and a speed estimate
              from your release and reached points.
            </p>
          </article>
        </div>

        <p className="how-disclaimer">
          <InfoIcon size={15} />
          <span>
            CreaseLab gives coaching estimates from 2D video. It is not an official biomechanics
            test, a chucking assessment or an accredited speed measurement.
          </span>
        </p>
      </section>
    </main>
  );
}

/* --------------------------------- Analyzing -------------------------------- */

function Analyzing({
  meta,
  progress,
  onCancel,
}: {
  meta: VideoMeta;
  progress: TrackProgress;
  onCancel: () => void;
}) {
  const percent = Math.min(100, Math.max(0, progress.percent));
  const modelDone = percent >= 8 || progress.phase !== 'model';
  const trackDone = percent >= 95 || progress.phase === 'scoring';
  const allDone = percent >= 100;

  const steps = [
    {
      key: 'model',
      state: modelDone ? 'done' : 'active',
      title: 'Load the pose model',
      detail: 'Runs fully in your browser',
    },
    {
      key: 'track',
      state: trackDone ? 'done' : modelDone ? 'active' : 'todo',
      title: 'Track the bowler',
      detail: 'Find the bowling arm, release and front foot contact',
    },
    {
      key: 'score',
      state: allDone ? 'done' : progress.phase === 'scoring' ? 'active' : 'todo',
      title: 'Score the action',
      detail: 'Build the form report and speed setup',
    },
  ];

  return (
    <main className="analyzing">
      <div className="analyzing-head">
        <p className="eyebrow">Analysis in progress</p>
        <h1>
          Reading your action<span>.</span>
        </h1>
      </div>

      <div className="analyzing-grid">
        <div className="scan-stage">
          <video className="scan-video" src={meta.url} muted loop autoPlay playsInline />
          <div className="scan-line" />
          <div className="scan-tag">
            <i className="live-dot" />
            Tracking body points
          </div>
        </div>

        <div className="progress-card">
          <div className="progress-top">
            <span className="spinner" aria-hidden="true" />
            <div>
              <p className="eyebrow">On-device analysis</p>
              <h2>{progress.label || 'Warming up'}</h2>
            </div>
          </div>

          <div className="progress-number" aria-live="polite">
            {percent}
            <span>%</span>
          </div>
          <div
            className="progress-bar"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
            aria-label="Analysis progress"
          >
            <span style={{ width: `${percent}%` }} />
          </div>
          <div className="progress-meta">
            <span>
              {progress.phase === 'tracking'
                ? 'Finding joints frame by frame'
                : progress.phase === 'model'
                  ? 'One-time model load'
                  : 'Putting the report together'}
            </span>
            <span className="mono">
              {progress.phase === 'tracking' && progress.frame && progress.total
                ? `Frame ${progress.frame}/${progress.total}`
                : formatSeconds(meta.duration)}
            </span>
          </div>

          <ol className="progress-steps">
            {steps.map((step, index) => (
              <li key={step.key} className={`progress-step is-${step.state}`}>
                <span className="step-dot">{step.state === 'done' ? <CheckIcon size={12} /> : index + 1}</span>
                <span className="step-body">
                  <b>{step.title}</b>
                  <small>{step.detail}</small>
                </span>
              </li>
            ))}
          </ol>

          <p className="privacy-note">
            <ShieldIcon size={15} />
            <span>
              Your clip stays on this device. The pose model runs in your browser and your video is
              never uploaded.
            </span>
          </p>

          <button type="button" className="btn btn-ghost btn-small" onClick={onCancel}>
            <CloseIcon size={14} />
            Cancel analysis
          </button>
        </div>
      </div>
    </main>
  );
}

/* ---------------------------------- Report --------------------------------- */

function Report({
  meta,
  frames,
  analysis,
  releaseTime,
  arrivalTime,
  distance,
  arrivalSet,
  releaseSet,
  currentTime,
  playing,
  statusNote,
  videoRef,
  onCurrentTimeChange,
  onPlayingChange,
  onArmSelect,
  onReleaseTimeChange,
  onArrivalTimeChange,
  onArrivalMarkerSet,
  onDistanceChange,
  onSeek,
  onNewAnalysis,
}: {
  meta: VideoMeta;
  frames: PoseFrame[];
  analysis: DeliveryAnalysis;
  releaseTime: number;
  arrivalTime: number;
  distance: number;
  arrivalSet: boolean;
  releaseSet: boolean;
  currentTime: number;
  playing: boolean;
  statusNote: string | null;
  videoRef: RefObject<HTMLVideoElement | null>;
  onCurrentTimeChange: (time: number) => void;
  onPlayingChange: (playing: boolean) => void;
  onArmSelect: (arm: Arm) => void;
  onReleaseTimeChange: (time: number) => void;
  onArrivalTimeChange: (time: number) => void;
  onArrivalMarkerSet: (time: number) => void;
  onDistanceChange: (distance: number) => void;
  onSeek: (time: number) => void;
  onNewAnalysis: () => void;
}) {
  const focusMetric = (metric: MetricResult) => {
    videoRef.current?.pause();
    onSeek(metric.focusTime);
  };

  // Manual release point at the playhead. Without a reached point, the placeholder
  // arrival moves to one default flight after it so the placeholder speed stays fixed.
  const markRelease = () => {
    let time = Math.min(Math.max(currentTime, 0), meta.duration);
    if (!arrivalSet) {
      const nextRelease = Math.min(time, Math.max(0, meta.duration - 0.05));
      onReleaseTimeChange(nextRelease);
      onArrivalTimeChange(Math.min(meta.duration, nextRelease + DEFAULT_FLIGHT));
      return;
    }
    if (time > arrivalTime - 0.05) {
      const nextArrival = Math.min(meta.duration, time + DEFAULT_FLIGHT);
      if (nextArrival >= time + 0.05) {
        onArrivalTimeChange(nextArrival);
        onReleaseTimeChange(time);
        return;
      }
      time = Math.max(0, arrivalTime - 0.05);
    }
    onReleaseTimeChange(time);
  };

  // Manual reached point at the playhead. It must stay after the release point.
  const markReached = () => {
    const time = Math.min(Math.max(currentTime, 0), meta.duration);
    if (time < releaseTime + 0.05) return;
    onArrivalMarkerSet(time);
  };

  return (
    <main className="report">
      <div className="report-head">
        <div className="report-heading">
          <p className="eyebrow">Delivery report</p>
          <h1 className="report-title">{meta.name}</h1>
          <div className="report-meta">
            <span className="meta-chip">{formatSeconds(meta.duration)} clip</span>
            <span className="meta-chip">
              {meta.width}×{meta.height}
            </span>
            <span className="meta-chip">
              <i className="live-dot" />
              {Math.round(analysis.poseCoverage * 100)}% pose lock
            </span>
            {meta.isDemo && (
              <span className="meta-chip demo">
                <i />
                Demo clip
              </span>
            )}
          </div>
        </div>

        <div className="report-actions">
          <div className="arm-control">
            <div className="arm-label-row">
              <span className="arm-label">Bowling arm</span>
              <span className="auto-arm">
                Auto: {analysis.autoArm === 'right' ? 'Right-arm' : 'Left-arm'}
              </span>
            </div>
            <div className="arm-switch" role="group" aria-label="Choose the bowling arm">
              <button
                type="button"
                className={analysis.arm === 'right' ? 'is-active' : ''}
                aria-pressed={analysis.arm === 'right'}
                onClick={() => onArmSelect('right')}
              >
                Right-arm
              </button>
              <button
                type="button"
                className={analysis.arm === 'left' ? 'is-active' : ''}
                aria-pressed={analysis.arm === 'left'}
                onClick={() => onArmSelect('left')}
              >
                Left-arm
              </button>
            </div>
          </div>
          <button type="button" className="btn btn-ghost btn-small" onClick={onNewAnalysis}>
            <UploadIcon size={15} />
            New analysis
          </button>
        </div>
      </div>

      {statusNote && (
        <div className="status-note" role="status">
          <InfoIcon size={16} />
          <span>{statusNote}</span>
        </div>
      )}

      <div className="report-grid">
        <div className="player-area">
          <Player
            meta={meta}
            frames={frames}
            analysis={analysis}
            releaseTime={releaseTime}
            arrivalTime={arrivalTime}
            arrivalSet={arrivalSet}
            currentTime={currentTime}
            playing={playing}
            videoRef={videoRef}
            onReleaseTimeChange={onReleaseTimeChange}
            onArrivalTimeChange={onArrivalTimeChange}
            onArrivalMarkerSet={onArrivalMarkerSet}
            onMarkRelease={markRelease}
            onMarkReached={markReached}
            onCurrentTimeChange={onCurrentTimeChange}
            onPlayingChange={onPlayingChange}
            onSeek={onSeek}
          />
        </div>

        <aside className="side-area" aria-label="Scores and speed">
          <FormCard analysis={analysis} />
          <SpeedCard
            releaseTime={releaseTime}
            arrivalTime={arrivalTime}
            distance={distance}
            arrivalSet={arrivalSet}
            releaseSet={releaseSet}
            currentTime={currentTime}
            onDistanceChange={onDistanceChange}
            onMarkRelease={markRelease}
            onMarkReached={markReached}
          />
        </aside>

        <section className="metrics-section" aria-label="Action breakdown">
          <div className="metrics-head">
            <h2>Action breakdown</h2>
            <p>Tap a card to jump to that frame.</p>
          </div>
          <div className="metrics-grid">
            {analysis.metrics.map((metric, index) => (
              <MetricCard key={metric.id} metric={metric} index={index} onFocus={focusMetric} />
            ))}
          </div>
          <p className="metrics-footnote">
            <InfoIcon size={15} />
            <span>
              Joint angles are 2D estimates from a single camera. Film side-on for the cleanest read
              of trunk lean. Use the arm switch above if the auto-detect picks the wrong arm.
            </span>
          </p>
        </section>
      </div>

      {meta.isDemo && (
        <p className="report-attribution">
          Demo clip:{' '}
          <a href={DEMO_SOURCE} target="_blank" rel="noreferrer">
            {DEMO_AUTHOR}
          </a>
          ,{' '}
          <a href={DEMO_LICENSE} target="_blank" rel="noreferrer">
            Pexels license
          </a>
          . Trimmed and muted for this demo.
        </p>
      )}
    </main>
  );
}

/* ----------------------------------- App ----------------------------------- */

export default function App() {
  const [stage, setStage] = useState<Stage>('idle');
  const [meta, setMeta] = useState<VideoMeta | null>(null);
  const [frames, setFrames] = useState<PoseFrame[]>([]);
  const [analysis, setAnalysis] = useState<DeliveryAnalysis | null>(null);
  const [progress, setProgress] = useState<TrackProgress>({
    phase: 'model',
    percent: 0,
    label: 'Starting the pose engine',
  });
  const [error, setError] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [loadingFile, setLoadingFile] = useState(false);
  const [releaseTime, setReleaseTime] = useState(0);
  const [arrivalTime, setArrivalTime] = useState(0);
  const [arrivalSet, setArrivalSet] = useState(false);
  const [releaseSet, setReleaseSet] = useState(false);
  const [distance, setDistance] = useState(20.12);
  const [currentTime, setCurrentTimeState] = useState(0);
  const [playing, setPlayingState] = useState(false);

  const videoRef = useRef<HTMLVideoElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const runIdRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const blobUrlRef = useRef<string | null>(null);

  // Warm the pose model in the background so the first analysis feels quick.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadPoseEngine().catch(() => {
        // The error is reported when the user starts an analysis.
      });
    }, 900);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    return () => {
      runIdRef.current += 1;
      abortRef.current?.abort();
      if (blobUrlRef.current) URL.revokeObjectURL(blobUrlRef.current);
    };
  }, []);

  const releaseBlob = () => {
    const url = blobUrlRef.current;
    blobUrlRef.current = null;
    if (url) window.setTimeout(() => URL.revokeObjectURL(url), 0);
  };

  const seekTo = useCallback(
    (time: number) => {
      const video = videoRef.current;
      const duration = meta?.duration ?? 0;
      if (!video) return;
      if (!video.paused) video.pause();
      const safe = Math.min(Math.max(time, 0), duration);
      try {
        video.currentTime = safe;
      } catch {
        // If metadata is still loading, the player will seek when it is ready.
      }
      setCurrentTimeState(safe);
    },
    [meta?.duration],
  );

  const startAnalysis = async (videoMeta: VideoMeta) => {
    const runId = ++runIdRef.current;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setError(null);
    setStatusNote(null);
    setMeta(videoMeta);
    setFrames([]);
    setAnalysis(null);
    setCurrentTimeState(0);
    setPlayingState(false);
    setArrivalSet(false);
    setReleaseSet(false);
    setDistance(20.12);
    setProgress({ phase: 'model', percent: 0, label: 'Starting the pose engine' });
    setStage('analyzing');
    window.scrollTo({ top: 0, behavior: 'smooth' });

    try {
      const result = await trackDelivery(
        videoMeta.url,
        videoMeta.duration,
        (nextProgress) => {
          if (runIdRef.current === runId) setProgress(nextProgress);
        },
        controller.signal,
      );
      if (runIdRef.current !== runId) return;

      const auto = analyseDelivery(result.frames, videoMeta.width, videoMeta.height, 'auto');
      if (!auto || result.trackedFrames < 6 || auto.poseCoverage < 0.25) {
        throw new Error(
          'We could not lock onto the bowler. Keep one bowler fully in frame from run-up to follow-through, then try again.',
        );
      }
      if (!auto.autoArmReliable || auto.armPeakSpeed < 0.25) {
        throw new Error(
          'We could not read the bowling arm clearly. Keep the bowler large in frame and film from the side, then try again.',
        );
      }

      const release = result.frames[auto.releaseIndex].t;
      const remaining = Math.max(0, videoMeta.duration - release);
      const arrival = release + Math.min(DEFAULT_FLIGHT, remaining);

      setFrames(result.frames);
      setAnalysis(auto);
      setReleaseTime(release);
      setArrivalTime(arrival);
      setCurrentTimeState(release);
      setStage('report');
      setStatusNote(
        auto.poseCoverage < 0.6
          ? 'Pose lock was partial on this clip. Keep the bowler fully in frame for a stronger read.'
          : null,
      );
    } catch (caught) {
      if (runIdRef.current !== runId) return;
      if (caught instanceof DOMException && caught.name === 'AbortError') return;
      setStage('idle');
      setError(errorMessage(caught));
      window.setTimeout(() => {
        document.getElementById('upload-panel')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 80);
    }
  };

  const handleFile = async (file: File) => {
    if (loadingFile) return;
    setError(null);

    const looksLikeVideo =
      file.type.startsWith('video/') || /\.(mp4|m4v|mov|webm|ogv|ogg)$/i.test(file.name);
    if (!looksLikeVideo) {
      setError('That file is not a video. Choose an MP4, MOV or WebM clip.');
      return;
    }
    if (file.size > MAX_FILE_MB * 1024 * 1024) {
      setError(`This file is larger than ${MAX_FILE_MB} MB. Trim the clip first, then try again.`);
      return;
    }

    setLoadingFile(true);
    const url = URL.createObjectURL(file);
    try {
      const info = await readVideoMeta(url);
      if (info.duration > MAX_DURATION_SECONDS + 0.05) {
        throw new Error(
          `This clip is ${info.duration.toFixed(1)} seconds long. Use a clip of ${MAX_DURATION_SECONDS} seconds or less.`,
        );
      }
      if (info.duration < 0.5) {
        throw new Error('This clip is too short to read. Use a clip of at least one second.');
      }
      releaseBlob();
      blobUrlRef.current = url;
      setLoadingFile(false);
      void startAnalysis({
        url,
        name: file.name.replace(/\.[^.]+$/, ''),
        duration: info.duration,
        width: info.width,
        height: info.height,
        isDemo: false,
      });
    } catch (caught) {
      URL.revokeObjectURL(url);
      setLoadingFile(false);
      setError(errorMessage(caught));
    }
  };

  const handleDemo = async () => {
    if (loadingFile) return;
    setError(null);
    setLoadingFile(true);
    try {
      const info = await readVideoMeta(DEMO_URL);
      releaseBlob();
      setLoadingFile(false);
      void startAnalysis({
        url: DEMO_URL,
        name: 'Demo delivery · net session',
        duration: info.duration,
        width: info.width,
        height: info.height,
        isDemo: true,
      });
    } catch (caught) {
      setLoadingFile(false);
      setError(errorMessage(caught));
    }
  };

  const resetToLanding = () => {
    runIdRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    videoRef.current?.pause();
    releaseBlob();
    setMeta(null);
    setFrames([]);
    setAnalysis(null);
    setStage('idle');
    setStatusNote(null);
    setError(null);
    setPlayingState(false);
    setCurrentTimeState(0);
    setReleaseTime(0);
    setArrivalTime(0);
    setArrivalSet(false);
    setReleaseSet(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleArmSelect = (nextArm: Arm) => {
    if (!meta || !analysis || nextArm === analysis.arm) return;
    const next = analyseDelivery(frames, meta.width, meta.height, nextArm);
    if (!next) return;

    const nextRelease = frames[next.releaseIndex]?.t ?? 0;
    // A placeholder arrival always sits one default flight after release; keep the
    // user's own flight only while their arrival mark still applies.
    const nextFlight = arrivalSet ? Math.max(0.1, arrivalTime - releaseTime) : DEFAULT_FLIGHT;
    const nextArrival = Math.min(meta.duration, nextRelease + nextFlight);
    setAnalysis(next);
    setReleaseTime(nextRelease);
    setArrivalTime(Math.max(nextRelease, nextArrival));
    setArrivalSet(false);
    setReleaseSet(false);
    seekTo(nextRelease);

    if (next.armPeakSpeed < 0.2) {
      setStatusNote('The selected bowling arm is hard to read in this clip. Check the arm choice or use a clearer clip.');
    } else if (next.poseCoverage < 0.6) {
      setStatusNote('Pose lock was partial on this clip. Keep the bowler fully in frame for a stronger read.');
    } else {
      setStatusNote(null);
    }
  };

  const handleBrandHome = () => {
    if (stage !== 'idle') resetToLanding();
    else window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Any manual move of REL (drag, keys or button) counts as a manual release point.
  const handleReleaseTimeChange = useCallback((time: number) => {
    setReleaseTime(time);
    setReleaseSet(true);
  }, []);

  // Moving REL can push the placeholder arrival, so it stops counting as the user's mark.
  const handleArrivalAutoChange = useCallback((time: number) => {
    setArrivalTime(time);
    setArrivalSet(false);
  }, []);

  const handleArrivalMarkerSet = useCallback((time: number) => {
    setArrivalTime(time);
    setArrivalSet(true);
  }, []);

  const onInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) void handleFile(file);
  };

  const openPicker = () => {
    if (!loadingFile) inputRef.current?.click();
  };

  return (
    <div className="app">
      <header className="nav">
        <div className="nav-inner">
          <button type="button" className="brand" onClick={handleBrandHome} aria-label="CreaseLab home">
            <LogoMark size={34} />
            <span className="brand-text">
              Crease<span className="brand-accent">Lab</span>
            </span>
          </button>

          <div className="nav-right">
            {stage === 'idle' ? (
              <>
                <a href="#how" className="nav-link">
                  How it works
                </a>
                <span className="nav-badge">
                  <ShieldIcon size={14} />
                  100% on-device
                </span>
              </>
            ) : (
              <>
                <span className="nav-badge">
                  <ShieldIcon size={14} />
                  On-device
                </span>
                {stage === 'report' && (
                  <button type="button" className="btn btn-ghost btn-small nav-new" onClick={resetToLanding}>
                    <UploadIcon size={14} />
                    New analysis
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      </header>

      <input
        ref={inputRef}
        type="file"
        className="sr-only"
        tabIndex={-1}
        accept="video/mp4,video/webm,video/quicktime,video/x-m4v,video/ogg,.mp4,.mov,.webm,.m4v"
        onChange={onInputChange}
        aria-hidden="true"
      />

      {stage === 'idle' && (
        <>
          <Landing
            error={error}
            loading={loadingFile}
            onPick={openPicker}
            onDemo={() => void handleDemo()}
            onFile={(file) => void handleFile(file)}
          />
          <footer className="site-footer">
            <div className="footer-inner">
              <div className="footer-brand">
                <LogoMark size={26} />
                <span>CreaseLab</span>
              </div>
              <p className="footer-copy">
                Coaching estimates from 2D video. Not an official biomechanics test or a speed gun.
                Demo clip:{' '}
                <a href={DEMO_SOURCE} target="_blank" rel="noreferrer">
                  {DEMO_AUTHOR}
                </a>
                ,{' '}
                <a href={DEMO_LICENSE} target="_blank" rel="noreferrer">
                  Pexels license
                </a>
                . Trimmed and muted for this demo. The pose engine may send anonymous usage logs to
                Google; your video and results stay on this device.
              </p>
            </div>
          </footer>
        </>
      )}

      {stage === 'analyzing' && meta && (
        <Analyzing meta={meta} progress={progress} onCancel={resetToLanding} />
      )}

      {stage === 'report' && meta && analysis && (
        <>
          <Report
            meta={meta}
            frames={frames}
            analysis={analysis}
            releaseTime={releaseTime}
            arrivalTime={arrivalTime}
            distance={distance}
            arrivalSet={arrivalSet}
            releaseSet={releaseSet}
            currentTime={currentTime}
            playing={playing}
            statusNote={statusNote}
            videoRef={videoRef}
            onCurrentTimeChange={setCurrentTimeState}
            onPlayingChange={setPlayingState}
            onArmSelect={handleArmSelect}
            onReleaseTimeChange={handleReleaseTimeChange}
            onArrivalTimeChange={handleArrivalAutoChange}
            onArrivalMarkerSet={handleArrivalMarkerSet}
            onDistanceChange={setDistance}
            onSeek={seekTo}
            onNewAnalysis={resetToLanding}
          />
          {!meta.isDemo && (
            <footer className="site-footer site-footer-compact">
              <div className="footer-inner">
                <p className="footer-copy">
                  CreaseLab gives coaching estimates from 2D video. Joint angles and pace are
                  guides, not official test results. The pose engine may send anonymous usage logs
                  to Google; your video and results stay on this device.
                </p>
              </div>
            </footer>
          )}
        </>
      )}
    </div>
  );
}
