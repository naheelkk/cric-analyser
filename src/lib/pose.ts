import { FilesetResolver, PoseLandmarker, type NormalizedLandmark } from '@mediapipe/tasks-vision';
import type { Landmark, PoseFrame, TrackProgress } from '../types';

const BASE = import.meta.env.BASE_URL || '/';
const TARGET_FPS = 30;
const MAX_FRAMES = 450;
const MAX_GAP_FRAMES = 4;

interface Point {
  x: number;
  y: number;
}

interface Candidate {
  lm: Landmark[];
  anchor: Point;
  torso: number;
  quality: number;
}

interface Track {
  id: number;
  lastIndex: number;
  lastAnchor: Point;
  velocity: Point;
  hits: Map<number, Candidate>;
}

export interface TrackResult {
  frames: PoseFrame[];
  trackedFrames: number;
  candidateTracks: number;
}

let enginePromise: Promise<PoseLandmarker> | null = null;

/** Pose runs share one landmarker, so run them one at a time. */
let runChain: Promise<unknown> = Promise.resolve();

/**
 * MediaPipe VIDEO mode expects timestamps to keep rising for the life of the engine.
 * Each new clip starts from a later base so a second analysis never reuses old timestamps.
 */
let timestampBase = 1000;

function abortError() {
  return new DOMException('Analysis cancelled', 'AbortError');
}

async function buildEngine(delegate: 'GPU' | 'CPU') {
  const vision = await FilesetResolver.forVisionTasks(`${BASE}wasm`);
  return PoseLandmarker.createFromOptions(vision, {
    baseOptions: {
      modelAssetPath: `${BASE}models/pose_landmarker_lite.task`,
      delegate,
    },
    runningMode: 'VIDEO',
    numPoses: 3,
    minPoseDetectionConfidence: 0.35,
    minPosePresenceConfidence: 0.35,
    minTrackingConfidence: 0.35,
  });
}

/** Loads the pose model once and reuses it for later videos. */
export function loadPoseEngine(): Promise<PoseLandmarker> {
  if (!enginePromise) {
    enginePromise = buildEngine('GPU')
      .catch(() => buildEngine('CPU'))
      .catch((error) => {
        enginePromise = null;
        throw error;
      });
  }
  return enginePromise;
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

const midpoint = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

const distance = (a: Point, b: Point, aspect: number) =>
  Math.hypot((a.x - b.x) * aspect, a.y - b.y);

function averageVisibility(lm: Landmark[], indices: number[]) {
  return indices.reduce((sum, index) => sum + (lm[index]?.visibility ?? 0), 0) / indices.length;
}

const QUALITY_INDICES = [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];

function toCandidate(raw: NormalizedLandmark[]): Candidate {
  const lm: Landmark[] = raw.map((point) => ({
    x: point.x,
    y: point.y,
    z: point.z,
    visibility: point.visibility,
  }));

  let anchor: Point;
  if (averageVisibility(lm, [23, 24]) >= 0.2) {
    anchor = midpoint(lm[23], lm[24]);
  } else if (averageVisibility(lm, [11, 12]) >= 0.2) {
    anchor = midpoint(lm[11], lm[12]);
  } else {
    anchor = { x: lm[0]?.x ?? 0.5, y: lm[0]?.y ?? 0.5 };
  }

  const shoulders = midpoint(lm[11], lm[12]);
  const hips = midpoint(lm[23], lm[24]);
  const torso = Math.max(distance(shoulders, hips, 1), 0.02);

  return {
    lm,
    anchor,
    torso,
    quality: averageVisibility(lm, QUALITY_INDICES),
  };
}

/** Assigns each detected pose to a track so that bystanders do not steal the analysis. */
function buildTracks(detectionsPerFrame: Candidate[][], aspect: number): Track[] {
  const allTracks: Track[] = [];
  let active: Track[] = [];
  let nextId = 1;

  detectionsPerFrame.forEach((detections, frameIndex) => {
    const available = active.filter(
      (track) => frameIndex - track.lastIndex <= MAX_GAP_FRAMES,
    );
    const pairs: Array<{ track: Track; detectionIndex: number; cost: number }> = [];

    available.forEach((track) => {
      const gap = frameIndex - track.lastIndex;
      const predicted = {
        x: track.lastAnchor.x + track.velocity.x * Math.min(gap, 3),
        y: track.lastAnchor.y + track.velocity.y * Math.min(gap, 3),
      };
      detections.forEach((detection, detectionIndex) => {
        const fromPrediction = distance(detection.anchor, predicted, aspect);
        const fromLast = distance(detection.anchor, track.lastAnchor, aspect);
        const cost = Math.min(fromPrediction, fromLast + 0.025);
        if (cost <= 0.21) pairs.push({ track, detectionIndex, cost });
      });
    });

    pairs.sort((a, b) => a.cost - b.cost);
    const assignedTrackIds = new Set<number>();
    const assignedDetectionIds = new Set<number>();

    pairs.forEach(({ track, detectionIndex }) => {
      if (assignedTrackIds.has(track.id) || assignedDetectionIds.has(detectionIndex)) return;
      assignedTrackIds.add(track.id);
      assignedDetectionIds.add(detectionIndex);

      const detection = detections[detectionIndex];
      const gap = Math.max(1, frameIndex - track.lastIndex);
      track.velocity = {
        x: clamp((detection.anchor.x - track.lastAnchor.x) / gap, -0.12, 0.12),
        y: clamp((detection.anchor.y - track.lastAnchor.y) / gap, -0.12, 0.12),
      };
      track.lastAnchor = detection.anchor;
      track.lastIndex = frameIndex;
      track.hits.set(frameIndex, detection);
    });

    detections.forEach((detection, detectionIndex) => {
      if (assignedDetectionIds.has(detectionIndex)) return;
      const track: Track = {
        id: nextId,
        lastIndex: frameIndex,
        lastAnchor: detection.anchor,
        velocity: { x: 0, y: 0 },
        hits: new Map([[frameIndex, detection]]),
      };
      nextId += 1;
      available.push(track);
      allTracks.push(track);
    });

    active = available.sort((a, b) => b.lastIndex - a.lastIndex);
  });

  return allTracks;
}

function topAverage(values: number[], count: number) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => b - a);
  const slice = sorted.slice(0, Math.max(1, count));
  return slice.reduce((sum, value) => sum + value, 0) / slice.length;
}

function percentile(values: number[], fraction: number) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(fraction * (sorted.length - 1))];
}

function scoreTrack(track: Track, times: number[], aspect: number, totalFrames: number) {
  const entries = [...track.hits.entries()].sort((a, b) => a[0] - b[0]);
  const armSpeeds: Record<'left' | 'right', number[]> = { left: [], right: [] };
  const bodySpeeds: number[] = [];

  for (let i = 1; i < entries.length; i += 1) {
    const [frameIndex, current] = entries[i];
    const [previousIndex, previous] = entries[i - 1];
    if (frameIndex - previousIndex > MAX_GAP_FRAMES) continue;
    const dt = times[frameIndex] - times[previousIndex];
    if (dt <= 0.012 || dt > 0.25) continue;

    const torso = Math.max((current.torso + previous.torso) / 2, 0.02);
    const bodyMove = distance(current.anchor, previous.anchor, aspect) / torso / dt;
    if (Number.isFinite(bodyMove)) bodySpeeds.push(bodyMove);

    (['left', 'right'] as const).forEach((arm) => {
      const wrist = arm === 'left' ? 15 : 16;
      const currentVis = current.lm[wrist]?.visibility ?? 0;
      const previousVis = previous.lm[wrist]?.visibility ?? 0;
      if (currentVis < 0.18 || previousVis < 0.18) return;
      const speed = distance(current.lm[wrist], previous.lm[wrist], aspect) / torso / dt;
      if (Number.isFinite(speed)) armSpeeds[arm].push(speed);
    });
  }

  const armPeak = Math.max(
    topAverage(armSpeeds.left, 3) + 0.35 * percentile(armSpeeds.left, 0.8),
    topAverage(armSpeeds.right, 3) + 0.35 * percentile(armSpeeds.right, 0.8),
  );
  const bodyPeak = topAverage(bodySpeeds, 3) + 0.3 * percentile(bodySpeeds, 0.8);
  const coverage = entries.length / Math.max(1, totalFrames);

  return armPeak + 0.55 * bodyPeak + 0.15 * coverage;
}

function waitForSeek(video: HTMLVideoElement, time: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortError());
      return;
    }
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      video.removeEventListener('seeked', onSeeked);
      signal?.removeEventListener('abort', onAbort);
      window.clearTimeout(timer);
      if (error) reject(error);
      else resolve();
    };
    const onSeeked = () => finish();
    const onAbort = () => finish(abortError());
    const timer = window.setTimeout(onSeeked, 900);
    video.addEventListener('seeked', onSeeked);
    signal?.addEventListener('abort', onAbort, { once: true });
    try {
      video.currentTime = time;
    } catch {
      onSeeked();
    }
  });
}

async function prepareVideo(url: string, signal?: AbortSignal) {
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.src = url;

  await new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortError());
      return;
    }
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      video.removeEventListener('loadeddata', onLoaded);
      video.removeEventListener('error', onError);
      signal?.removeEventListener('abort', onAbort);
      if (error) reject(error);
      else resolve();
    };
    const onLoaded = () => finish();
    const onAbort = () => finish(abortError());
    const onError = () =>
      finish(new Error('This video cannot be read in your browser. Try an MP4 or WebM file.'));
    const timer = window.setTimeout(
      () => finish(new Error('The video took too long to load. Try a shorter clip.')),
      15000,
    );
    video.addEventListener('loadeddata', onLoaded);
    video.addEventListener('error', onError);
    signal?.addEventListener('abort', onAbort, { once: true });
    video.load();
  });

  return video;
}

async function runTrackDelivery(
  url: string,
  duration: number,
  onProgress: (progress: TrackProgress) => void,
  signal?: AbortSignal,
): Promise<TrackResult> {
  const step = Math.max(1 / TARGET_FPS, duration / MAX_FRAMES);
  const times: number[] = [];
  for (let t = 0; t < duration - 0.015; t += step) times.push(t);
  if (times.length === 0) times.push(0);
  if (times.length > MAX_FRAMES) times.length = MAX_FRAMES;

  onProgress({ phase: 'model', percent: 3, label: 'Loading the pose engine' });
  if (signal?.aborted) throw abortError();
  const landmarker = await loadPoseEngine();
  if (signal?.aborted) throw abortError();

  const video = await prepareVideo(url, signal);
  const aspect = (video.videoWidth || 16) / (video.videoHeight || 9);
  const frameTimes: number[] = [];
  const detectionsPerFrame: Candidate[][] = [];
  const baseTimestamp = timestampBase;
  timestampBase += 60000;
  let lastTimestamp = 0;

  try {
    for (let i = 0; i < times.length; i += 1) {
      if (signal?.aborted) throw abortError();

      const targetTime = times[i];
      if (i > 0 || video.currentTime > 0.005) {
        if (Math.abs(video.currentTime - targetTime) > 0.002) {
          await waitForSeek(video, targetTime, signal);
        }
      }

      const actualTime = Number.isFinite(video.currentTime) ? video.currentTime : targetTime;
      const timestamp =
        baseTimestamp + Math.max(lastTimestamp + 1, Math.round(targetTime * 1000));
      lastTimestamp = timestamp - baseTimestamp;

      const result = landmarker.detectForVideo(video, timestamp);
      const landmarks = result.landmarks ?? [];

      frameTimes.push(actualTime);
      detectionsPerFrame.push(landmarks.map((pose) => toCandidate(pose)));

      onProgress({
        phase: 'tracking',
        percent: Math.round(8 + ((i + 1) / times.length) * 84),
        label: 'Tracking the bowler',
        frame: i + 1,
        total: times.length,
      });

      // Let the browser paint the progress bar between frames.
      if (i % 3 === 0) {
        await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
      }
    }
  } finally {
    video.removeAttribute('src');
    video.load();
  }

  if (signal?.aborted) throw abortError();
  onProgress({ phase: 'scoring', percent: 96, label: 'Scoring the action' });

  const all = buildTracks(detectionsPerFrame, aspect);
  const minHits = Math.max(5, Math.ceil(times.length * 0.18));
  let eligible = all.filter((track) => track.hits.size >= minHits);
  if (eligible.length === 0) {
    eligible = [...all].sort((a, b) => b.hits.size - a.hits.size).slice(0, 1);
  }

  const ranked = eligible
    .map((track) => ({ track, score: scoreTrack(track, frameTimes, aspect, times.length) }))
    .sort((a, b) => b.score - a.score || b.track.hits.size - a.track.hits.size);

  const chosen = ranked[0]?.track ?? null;

  const frames: PoseFrame[] = times.map((_, index) => ({
    t: frameTimes[index] ?? index * step,
    lm: chosen?.hits.get(index)?.lm ?? null,
  }));

  const trackedFrames = frames.filter((frame) => frame.lm !== null).length;
  onProgress({ phase: 'scoring', percent: 100, label: 'Report ready' });

  return { frames, trackedFrames, candidateTracks: all.length };
}

/**
 * Samples the clip, runs pose detection and returns the track of the most likely bowler.
 * Runs are queued so two analyses never share the pose landmarker at the same time.
 */
export function trackDelivery(
  url: string,
  duration: number,
  onProgress: (progress: TrackProgress) => void,
  signal?: AbortSignal,
): Promise<TrackResult> {
  const run = runChain.catch(() => undefined).then(() => {
    if (signal?.aborted) throw abortError();
    return runTrackDelivery(url, duration, onProgress, signal);
  });
  runChain = run.catch(() => undefined);
  return run;
}
