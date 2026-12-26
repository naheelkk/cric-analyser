import type {
  Arm,
  DeliveryAnalysis,
  Landmark,
  MetricResult,
  MetricStatus,
  PoseFrame,
  SpeedPoint,
} from '../types';

const LEFT_SHOULDER = 11;
const RIGHT_SHOULDER = 12;
const LEFT_HIP = 23;
const RIGHT_HIP = 24;
const NOSE = 0;

/** Default flight time used while the reached point is not set. */
export const DEFAULT_FLIGHT = 0.65;

export interface Point {
  x: number;
  y: number;
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

const mean = (values: number[]) => values.reduce((sum, v) => sum + v, 0) / values.length;

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
};

const vis = (lm: Landmark[], index: number, threshold = 0.25) =>
  (lm[index]?.visibility ?? 0) >= threshold;

const avgVis = (lm: Landmark[], indices: number[]) =>
  mean(indices.map((index) => lm[index]?.visibility ?? 0));

const midpoint = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

const distance = (a: Point, b: Point, aspect: number) =>
  Math.hypot((a.x - b.x) * aspect, a.y - b.y);

const toDegrees = (radians: number) => (radians * 180) / Math.PI;

export function armLandmarks(arm: Arm) {
  return arm === 'right'
    ? { shoulder: RIGHT_SHOULDER, elbow: 14, wrist: 16 }
    : { shoulder: LEFT_SHOULDER, elbow: 13, wrist: 15 };
}

/**
 * The front leg is the leg on the opposite side to the bowling arm.
 * A right-arm bowler lands on the left leg, and the reverse for a left-arm bowler.
 */
export function frontLegLandmarks(arm: Arm) {
  return arm === 'right'
    ? { hip: LEFT_HIP, knee: 25, ankle: 27, heel: 29, toe: 31 }
    : { hip: RIGHT_HIP, knee: 26, ankle: 28, heel: 30, toe: 32 };
}

function oppositeArm(arm: Arm): Arm {
  return arm === 'right' ? 'left' : 'right';
}

function torsoLength(lm: Landmark[], aspect: number) {
  if (avgVis(lm, [LEFT_SHOULDER, RIGHT_SHOULDER, LEFT_HIP, RIGHT_HIP]) < 0.2) return 0;
  const shoulders = midpoint(lm[LEFT_SHOULDER], lm[RIGHT_SHOULDER]);
  const hips = midpoint(lm[LEFT_HIP], lm[RIGHT_HIP]);
  return distance(shoulders, hips, aspect);
}

function angleAt(a: Point, b: Point, c: Point, aspect: number): number {
  const v1 = { x: (a.x - b.x) * aspect, y: a.y - b.y };
  const v2 = { x: (c.x - b.x) * aspect, y: c.y - b.y };
  const mag1 = Math.hypot(v1.x, v1.y);
  const mag2 = Math.hypot(v2.x, v2.y);
  if (mag1 < 1e-5 || mag2 < 1e-5) return NaN;
  const cos = clamp((v1.x * v2.x + v1.y * v2.y) / (mag1 * mag2), -1, 1);
  return toDegrees(Math.acos(cos));
}

export function elbowAngleAt(lm: Landmark[], arm: Arm, aspect: number): number | null {
  const { shoulder, elbow, wrist } = armLandmarks(arm);
  if (!vis(lm, shoulder) || !vis(lm, elbow) || !vis(lm, wrist)) return null;
  const angle = angleAt(lm[shoulder], lm[elbow], lm[wrist], aspect);
  return Number.isFinite(angle) ? angle : null;
}

export function frontKneeAngleAt(lm: Landmark[], arm: Arm, aspect: number): number | null {
  const { hip, knee, ankle } = frontLegLandmarks(arm);
  if (!vis(lm, hip) || !vis(lm, knee) || !vis(lm, ankle)) return null;
  const angle = angleAt(lm[hip], lm[knee], lm[ankle], aspect);
  return Number.isFinite(angle) ? angle : null;
}

/** Angle of the torso from vertical, in degrees. */
export function trunkLeanAt(lm: Landmark[], aspect: number): number | null {
  if (avgVis(lm, [LEFT_SHOULDER, RIGHT_SHOULDER, LEFT_HIP, RIGHT_HIP]) < 0.25) return null;
  const shoulders = midpoint(lm[LEFT_SHOULDER], lm[RIGHT_SHOULDER]);
  const hips = midpoint(lm[LEFT_HIP], lm[RIGHT_HIP]);
  const dx = (shoulders.x - hips.x) * aspect;
  const dy = hips.y - shoulders.y;
  if (Math.abs(dx) < 1e-5 && Math.abs(dy) < 1e-5) return null;
  if (dy <= 0.005) return 95;
  return toDegrees(Math.atan2(Math.abs(dx), dy));
}

function wristSpeedSeries(
  frames: PoseFrame[],
  arm: Arm,
  aspect: number,
): Array<SpeedPoint | null> {
  const series: Array<SpeedPoint | null> = new Array(frames.length).fill(null);
  const { wrist } = armLandmarks(arm);

  for (let i = 1; i < frames.length; i += 1) {
    const previous = frames[i - 1];
    const current = frames[i];
    if (!previous.lm || !current.lm) continue;
    const dt = current.t - previous.t;
    if (dt <= 0.012 || dt > 0.16) continue;
    if (!vis(previous.lm, wrist, 0.18) || !vis(current.lm, wrist, 0.18)) continue;

    const torsoBefore = torsoLength(previous.lm, aspect);
    const torsoNow = torsoLength(current.lm, aspect);
    if (torsoBefore <= 0 || torsoNow <= 0) continue;

    const torso = Math.max((torsoBefore + torsoNow) / 2, 0.02);
    const travelled = distance(previous.lm[wrist], current.lm[wrist], aspect);
    series[i] = { t: current.t, speed: travelled / torso / dt };
  }

  return series;
}

function maxSpeed(series: Array<SpeedPoint | null>) {
  let peak = 0;
  for (const point of series) {
    if (point && point.speed > peak) peak = point.speed;
  }
  return peak;
}

function findNearestIndex(
  frames: PoseFrame[],
  center: number,
  predicate: (frame: PoseFrame) => boolean,
  maxDelta = 12,
): number | null {
  if (frames.length === 0) return null;
  const start = clamp(center, 0, frames.length - 1);
  for (let delta = 0; delta <= maxDelta; delta += 1) {
    const options = delta === 0 ? [start] : [start - delta, start + delta];
    for (const index of options) {
      if (index >= 0 && index < frames.length && frames[index].lm && predicate(frames[index])) {
        return index;
      }
    }
  }
  return null;
}

function smoothAngle(
  frames: PoseFrame[],
  center: number,
  read: (frame: PoseFrame) => number | null,
): { value: number | null; index: number } {
  const index = findNearestIndex(frames, center, (frame) => {
    const value = read(frame);
    return value !== null && Number.isFinite(value);
  });
  if (index === null) return { value: null, index: center };

  const values: number[] = [];
  for (let offset = -1; offset <= 1; offset += 1) {
    const frame = frames[index + offset];
    if (!frame?.lm) continue;
    const value = read(frame);
    if (value !== null && Number.isFinite(value)) values.push(value);
  }
  return { value: values.length ? median(values) : null, index };
}

function statusFor(score: number): { status: MetricStatus; statusLabel: string } {
  if (score >= 80) return { status: 'strong', statusLabel: 'Strong' };
  if (score >= 55) return { status: 'watch', statusLabel: 'Watch' };
  return { status: 'work', statusLabel: 'Needs work' };
}

function scoreElbow(angle: number | null) {
  if (angle === null) return 20;
  if (angle >= 160) return 100;
  if (angle >= 110) return 25 + ((angle - 110) / 50) * 75;
  return clamp(((angle - 60) / 50) * 25, 8, 25);
}

function scoreKnee(angle: number | null) {
  if (angle === null) return 20;
  if (angle >= 165) return 100;
  if (angle >= 115) return 25 + ((angle - 115) / 50) * 75;
  return clamp(((angle - 60) / 55) * 25, 8, 25);
}

function scoreTrunk(angle: number | null) {
  if (angle === null) return 45;
  if (angle >= 7 && angle <= 24) return 100;
  if (angle < 7) return 55 + (angle / 7) * 45;
  return clamp(100 - ((angle - 24) / 30) * 75, 25, 100);
}

function scoreHead(offset: number | null) {
  if (offset === null) return 55;
  if (offset <= 0.38) return 100;
  if (offset <= 1) return 100 - ((offset - 0.38) / 0.62) * 80;
  return clamp(20 - (offset - 1) * 14, 5, 20);
}

function formCopy(score: number) {
  if (score >= 85) return 'Strong action';
  if (score >= 70) return 'Solid action';
  if (score >= 55) return 'Developing action';
  return 'Needs work';
}

interface ArmApex {
  arm: Arm;
  index: number;
  /** How far the wrist rises above the shoulder, in torso lengths. */
  elevation: number;
  elbow: number;
  activity: number;
}

/**
 * The bowling arm is the one that reaches high above the shoulder with a mostly
 * straight elbow. The non-bowling arm can also swing up, but usually not as high.
 * The release frame is the highest part of that arm's arc during the delivery.
 */
function findArmApex(
  frames: PoseFrame[],
  arm: Arm,
  aspect: number,
  series: Array<SpeedPoint | null>,
  torsoScale: number,
): ArmApex | null {
  const { shoulder, wrist } = armLandmarks(arm);
  const candidates: ArmApex[] = [];

  frames.forEach((frame, index) => {
    if (!frame.lm) return;
    const lm = frame.lm;
    if (!vis(lm, shoulder, 0.2) || !vis(lm, wrist, 0.2)) return;
    if (torsoLength(lm, aspect) < 0.035) return;
    // Use a clip-wide body scale: the torso looks shorter when the bowler bends over,
    // which would otherwise make a late arm swing look higher than the release.
    const elevation = (lm[shoulder].y - lm[wrist].y) / torsoScale;
    if (elevation < 0.12) return;
    const elbow = elbowAngleAt(lm, arm, aspect);
    if (elbow === null || elbow < 120) return;

    let activity = 0;
    for (
      let j = Math.max(0, index - 12);
      j <= Math.min(frames.length - 1, index + 12);
      j += 1
    ) {
      const point = series[j];
      if (point && Math.abs(point.t - frame.t) <= 0.5) activity += point.speed;
    }
    candidates.push({ arm, index, elevation, elbow, activity });
  });

  if (candidates.length === 0) return null;
  const maxElevation = Math.max(...candidates.map((candidate) => candidate.elevation));
  const nearTop = candidates.filter((candidate) => candidate.elevation >= maxElevation - 0.12);
  nearTop.sort((a, b) => b.activity - a.activity || b.elevation - a.elevation);
  return nearTop[0];
}

interface HandednessCheck {
  flip: boolean;
  profile: boolean;
  facing: number;
  wristDepth: number;
  shoulderDepth: number;
  shoulderWidth: number;
}

/**
 * In a side-on view the pose model can swap its left/right names. When the shoulders
 * point at the camera, work out the bowling arm from body geometry instead: which wrist
 * is nearer the camera and which way the bowler is moving (their front foot lands ahead
 * of the back foot, toward the batter). A bowler facing screen-right is seen from their
 * right side, so their near arm is the right arm.
 */
function detectHandednessFlip(
  frames: PoseFrame[],
  apexIndex: number,
  mediaArm: Arm,
  aspect: number,
): HandednessCheck {
  const raised = armLandmarks(mediaArm);
  const other = armLandmarks(oppositeArm(mediaArm));
  // The front leg is on the opposite side to the bowling arm.
  const frontFoot = frontLegLandmarks(mediaArm);
  const backFoot = frontLegLandmarks(oppositeArm(mediaArm));
  const samples: Array<{ shoulderDepth: number; shoulderWidth: number; facing: number; wristDepth: number }> = [];

  for (let offset = -1; offset <= 1; offset += 1) {
    const lm = frames[apexIndex + offset]?.lm;
    if (!lm) continue;
    if (!vis(lm, LEFT_SHOULDER, 0.4) || !vis(lm, RIGHT_SHOULDER, 0.4)) continue;
    if (!vis(lm, raised.wrist, 0.3) || !vis(lm, other.wrist, 0.3)) continue;
    if (!vis(lm, frontFoot.ankle, 0.25) || !vis(lm, backFoot.ankle, 0.25)) continue;
    samples.push({
      shoulderDepth: Math.abs((lm[LEFT_SHOULDER].z ?? 0) - (lm[RIGHT_SHOULDER].z ?? 0)),
      shoulderWidth: Math.abs(lm[LEFT_SHOULDER].x - lm[RIGHT_SHOULDER].x) * aspect,
      facing: (lm[frontFoot.ankle].x - lm[backFoot.ankle].x) * aspect,
      wristDepth: (lm[raised.wrist].z ?? 0) - (lm[other.wrist].z ?? 0),
    });
  }

  const base: HandednessCheck = {
    flip: false,
    profile: false,
    facing: 0,
    wristDepth: 0,
    shoulderDepth: 0,
    shoulderWidth: 0,
  };
  if (samples.length === 0) return base;

  const shoulderDepth = median(samples.map((sample) => sample.shoulderDepth));
  const shoulderWidth = median(samples.map((sample) => sample.shoulderWidth));
  const facing = median(samples.map((sample) => sample.facing));
  const wristDepth = median(samples.map((sample) => sample.wristDepth));
  const profile = shoulderDepth > Math.max(0.035, shoulderWidth * 1.15);

  let flip = false;
  if (profile && Math.abs(facing) >= 0.025 && Math.abs(wristDepth) >= 0.015) {
    const raisedIsNear = wristDepth < 0;
    const facingRight = facing > 0;
    const raisedIsRight = facingRight ? raisedIsNear : !raisedIsNear;
    flip = raisedIsRight !== (mediaArm === 'right');
  }
  return { flip, profile, facing, wristDepth, shoulderDepth, shoulderWidth };
}

export function analyseDelivery(
  frames: PoseFrame[],
  videoWidth: number,
  videoHeight: number,
  armOverride: Arm | 'auto',
): DeliveryAnalysis | null {
  if (frames.length < 3 || videoWidth <= 0 || videoHeight <= 0) return null;
  const aspect = videoWidth / videoHeight;

  const seriesByArm: Record<Arm, Array<SpeedPoint | null>> = {
    left: wristSpeedSeries(frames, 'left', aspect),
    right: wristSpeedSeries(frames, 'right', aspect),
  };
  const peaks: Record<Arm, number> = {
    left: maxSpeed(seriesByArm.left),
    right: maxSpeed(seriesByArm.right),
  };
  const torsoSamples: number[] = [];
  frames.forEach((frame) => {
    if (!frame.lm) return;
    const torso = torsoLength(frame.lm, aspect);
    if (torso > 0.035) torsoSamples.push(torso);
  });
  const torsoScale = torsoSamples.length ? Math.max(median(torsoSamples), 0.05) : 0.15;

  const apexes: Record<Arm, ArmApex | null> = {
    left: findArmApex(frames, 'left', aspect, seriesByArm.left, torsoScale),
    right: findArmApex(frames, 'right', aspect, seriesByArm.right, torsoScale),
  };

  // First pick the physical arm that bowls: the one with the highest apex.
  let autoTrackArm: Arm;
  let autoArmReliable: boolean;
  if (apexes.left || apexes.right) {
    autoTrackArm =
      (apexes.left?.elevation ?? -Infinity) > (apexes.right?.elevation ?? -Infinity)
        ? 'left'
        : 'right';
    autoArmReliable = (apexes[autoTrackArm]?.elevation ?? 0) >= 0.2;
  } else {
    autoTrackArm = peaks.left > peaks.right ? 'left' : 'right';
    autoArmReliable = Math.max(peaks.left, peaks.right) > 0.8;
  }

  // Side-on views can swap the model's left/right names. Fix the handedness label,
  // then map any manual arm choice back to the arm the model actually tracks.
  const handedness = detectHandednessFlip(
    frames,
    apexes[autoTrackArm]?.index ?? Math.floor(frames.length / 2),
    autoTrackArm,
    aspect,
  );
  const flipLabels = handedness.flip;
  const autoArm: Arm = flipLabels ? oppositeArm(autoTrackArm) : autoTrackArm;
  const arm: Arm = armOverride === 'auto' ? autoArm : armOverride;
  const trackArm: Arm = flipLabels ? oppositeArm(arm) : arm;
  const armPeakSpeed = peaks[trackArm];
  const series = seriesByArm[trackArm];

  // Release is the top of the bowling arm's arc. If the arm never rises high
  // enough (for example a low-slinging action), fall back to peak wrist speed.
  let releaseIndex = -1;
  if (apexes[trackArm]) {
    releaseIndex = apexes[trackArm]!.index;
  } else {
    let bestSpeed = 0;
    series.forEach((point, index) => {
      if (point && point.speed > bestSpeed) {
        bestSpeed = point.speed;
        releaseIndex = index;
      }
    });
  }

  // Fallback when the arm is not readable: use the middle of the clip.
  if (releaseIndex < 0) {
    releaseIndex = Math.floor(frames.length / 2);
  }

  const releaseT = frames[releaseIndex].t;
  const frontLeg = frontLegLandmarks(trackArm);
  const trackedFrames = frames.filter((frame) => frame.lm !== null).length;

  // Front foot contact: the lowest point of the front ankle before release.
  let ffcIndex = releaseIndex;
  let lowestAnkle = -Infinity;
  frames.forEach((frame, index) => {
    if (!frame.lm || frame.t < releaseT - 0.9 || frame.t > releaseT + 0.06) return;
    if (!vis(frame.lm, frontLeg.ankle, 0.2)) return;
    if (frame.lm[frontLeg.ankle].y > lowestAnkle) {
      lowestAnkle = frame.lm[frontLeg.ankle].y;
      ffcIndex = index;
    }
  });
  const ffcT = frames[ffcIndex].t;

  // 1. Bowling-arm extension at release.
  const elbowRead = smoothAngle(frames, releaseIndex, (frame) =>
    frame.lm ? elbowAngleAt(frame.lm, trackArm, aspect) : null,
  );
  const elbowValue = elbowRead.value !== null ? Math.round(elbowRead.value) : 0;

  // 2. Front-knee brace at release, smoothed to ignore single-frame noise. The knee
  // keeps bracing through the release in both quick and slow actions, so read it there
  // rather than at an approximate landing frame.
  const kneeRead = smoothAngle(frames, releaseIndex, (frame) =>
    frame.lm ? frontKneeAngleAt(frame.lm, trackArm, aspect) : null,
  );
  const kneeValue = kneeRead.value !== null ? Math.round(kneeRead.value) : 0;

  // 3. Trunk lean at release.
  const trunkRead = smoothAngle(frames, releaseIndex, (frame) =>
    frame.lm ? trunkLeanAt(frame.lm, aspect) : null,
  );
  const trunkValue = trunkRead.value !== null ? Math.round(trunkRead.value) : 0;

  // 4. Head control: nose stays over the shoulders through the delivery stride.
  const headOffsets: number[] = [];
  frames.forEach((frame) => {
    if (!frame.lm || frame.t < ffcT - 0.05 || frame.t > releaseT + 0.2) return;
    const lm = frame.lm;
    if (!vis(lm, NOSE) || !vis(lm, LEFT_SHOULDER) || !vis(lm, RIGHT_SHOULDER)) return;
    const shoulders = midpoint(lm[LEFT_SHOULDER], lm[RIGHT_SHOULDER]);
    const width = distance(lm[LEFT_SHOULDER], lm[RIGHT_SHOULDER], aspect);
    if (width < 0.025) return;
    headOffsets.push(Math.abs((lm[NOSE].x - shoulders.x) * aspect) / width);
  });
  const headValue = headOffsets.length ? mean(headOffsets) : null;

  // 5. Follow-through: the bowling hand finishes below the hip.
  const wristIndex = armLandmarks(trackArm).wrist;
  let maxFollow = -Infinity;
  frames.forEach((frame) => {
    if (!frame.lm || frame.t < releaseT + 0.1 || frame.t > releaseT + 0.75) return;
    const lm = frame.lm;
    if (!vis(lm, wristIndex, 0.18)) return;
    const torso = torsoLength(lm, aspect);
    if (torso <= 0) return;
    const hips = midpoint(lm[LEFT_HIP], lm[RIGHT_HIP]);
    const relative = (lm[wristIndex].y - hips.y) / torso;
    if (relative > maxFollow) maxFollow = relative;
  });

  let followScore = 55;
  let followDisplay = 'Unclear';
  let followStatus: { status: MetricStatus; statusLabel: string } = {
    status: 'watch',
    statusLabel: 'Unclear',
  };
  let followTip = 'Let the clip run a little past release so the follow-through can be scored.';
  if (Number.isFinite(maxFollow)) {
    if (maxFollow >= 0.08) {
      followScore = 100;
      followDisplay = 'Full';
      followStatus = { status: 'strong', statusLabel: 'Strong' };
      followTip = 'The arm finishes past the hip. Keep this long, relaxed follow-through.';
    } else if (maxFollow > -0.65) {
      followScore = 72;
      followDisplay = 'Partial';
      followStatus = { status: 'watch', statusLabel: 'Watch' };
      followTip = 'Let the bowling arm swing further down and across the body after release.';
    } else {
      followScore = 40;
      followDisplay = 'Short';
      followStatus = { status: 'work', statusLabel: 'Needs work' };
      followTip = 'The arm stops high after release. Finish the swing down past the hip.';
    }
  }

  const elbowScore = Math.round(scoreElbow(elbowRead.value));
  const kneeScore = Math.round(scoreKnee(kneeRead.value));
  const trunkScore = Math.round(scoreTrunk(trunkRead.value));
  const headScore = Math.round(scoreHead(headValue));

  const elbowMood = elbowScore >= 80 ? 'strong' : elbowScore >= 55 ? 'watch' : 'work';
  const kneeMood = kneeScore >= 80 ? 'strong' : kneeScore >= 55 ? 'watch' : 'work';
  const trunkMood = trunkScore >= 80 ? 'strong' : trunkScore >= 55 ? 'watch' : 'work';
  const headMood = headScore >= 80 ? 'strong' : headScore >= 55 ? 'watch' : 'work';

  const metrics: MetricResult[] = [
    {
      id: 'elbow',
      label: 'Arm extension',
      value: elbowValue,
      display: elbowRead.value !== null ? String(elbowValue) : '—',
      unit: elbowRead.value !== null ? '°' : '',
      target: '160°+ at release',
      score: elbowScore,
      weight: 0.3,
      ...statusFor(elbowScore),
      tip:
        elbowRead.value === null
          ? 'Keep the bowling arm clear in frame at release for a clean read.'
          : elbowMood === 'strong'
            ? 'Good extension. Keep the elbow high and pull the arm down through the target.'
            : 'The elbow is still bent at release. Try to get the arm taller and straighter before the hand comes through.',
      focusTime: releaseT,
      frameIndex: releaseIndex,
    },
    {
      id: 'knee',
      label: 'Front-leg brace',
      value: kneeValue,
      display: kneeRead.value !== null ? String(kneeValue) : '—',
      unit: kneeRead.value !== null ? '°' : '',
      target: '165°+ at release',
      score: kneeScore,
      weight: 0.25,
      ...statusFor(kneeScore),
      tip:
        kneeRead.value === null
          ? 'Keep the front leg in frame at release for a clean read.'
          : kneeMood === 'strong'
            ? 'The front leg braces well at release. Keep that firm base to load the action.'
            : kneeMood === 'watch'
              ? 'The front knee bends a little at release. Aim to land taller and brace firmer as the arm comes over.'
              : 'The front knee gives way at release. Land on a straighter leg and drive the chest over it.',
      focusTime: releaseT,
      frameIndex: releaseIndex,
    },
    {
      id: 'trunk',
      label: 'Trunk control',
      value: trunkValue,
      display: trunkRead.value !== null ? String(trunkValue) : '—',
      unit: trunkRead.value !== null ? '°' : '',
      target: '7–24° at release',
      score: trunkScore,
      weight: 0.2,
      ...statusFor(trunkScore),
      tip:
        trunkRead.value === null
          ? 'Film side-on with the whole torso in frame for a clean read.'
          : trunkMood === 'strong'
            ? 'Good chest position. The torso stays tall with a controlled lean into the delivery.'
            : trunkValue < 7
              ? 'The chest is very upright. Lean gently into the crease to load the front leg.'
              : 'The chest is falling away. Keep the head over the front leg and the chest taller.',
      focusTime: releaseT,
      frameIndex: releaseIndex,
    },
    {
      id: 'head',
      label: 'Head control',
      value: headValue ?? 0,
      display: headValue !== null ? headValue.toFixed(2) : '—',
      unit: headValue !== null ? '× SW' : '',
      target: 'Below 0.38× shoulder width',
      score: headScore,
      weight: 0.15,
      ...statusFor(headScore),
      tip:
        headValue === null
          ? 'Keep the head and shoulders visible through release for a clean read.'
          : headMood === 'strong'
            ? 'The head stays calm over the shoulders. Keep the eyes level through release.'
            : 'The head drifts off the shoulder line. Keep the eyes level and the head still as the arm comes over.',
      focusTime: releaseT,
      frameIndex: releaseIndex,
    },
    {
      id: 'follow',
      label: 'Follow-through',
      value: followScore,
      display: followDisplay,
      unit: '',
      target: 'Hand finishes past the hip',
      score: followScore,
      weight: 0.1,
      ...followStatus,
      tip: followTip,
      focusTime: Math.min(frames[frames.length - 1].t, releaseT + 0.35),
      frameIndex: Math.min(
        frames.length - 1,
        findNearestIndex(
          frames,
          releaseIndex,
          (frame) => frame.t >= releaseT + 0.3,
          20,
        ) ?? releaseIndex,
      ),
    },
  ];

  const weighted = metrics.reduce((total, metric) => total + metric.weight, 0) || 1;
  const score = Math.round(
    metrics.reduce((total, metric) => total + metric.score * metric.weight, 0) / weighted,
  );

  const ranked = [...metrics].sort((a, b) => b.score - a.score);
  const best = ranked[0];
  const focus = ranked[ranked.length - 1];
  const formSummary = metrics.every((metric) => metric.score >= 85)
    ? 'A balanced action across every check. Repeat this rhythm and keep the load strong.'
    : `Strongest check: ${best.label}. Next focus: ${focus.label}.`;

  return {
    arm,
    trackArm,
    autoArm,
    autoArmReliable,
    releaseIndex,
    ffcIndex,
    metrics,
    formScore: score,
    formLabel: formCopy(score),
    formSummary,
    speedSeries: series.filter((point): point is SpeedPoint => point !== null),
    trackedFrames,
    totalFrames: frames.length,
    poseCoverage: trackedFrames / frames.length,
    armPeakSpeed,
  };
}

export function speedFromFlight(distanceMeters: number, flightSeconds: number) {
  if (!Number.isFinite(distanceMeters) || !Number.isFinite(flightSeconds) || flightSeconds <= 0.02) {
    return { kmh: 0, mph: 0 };
  }
  const ms = distanceMeters / flightSeconds;
  return { kmh: ms * 3.6, mph: ms * 2.2369362921 };
}

export function paceBand(kmh: number) {
  if (kmh <= 0) return 'Set the release and reached points';
  if (kmh < 95) return 'Medium pace';
  if (kmh < 120) return 'Fast-medium';
  if (kmh < 140) return 'Fast';
  return 'Express pace';
}
