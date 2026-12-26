import type { DeliveryAnalysis, PoseFrame } from '../types';
import { armLandmarks, elbowAngleAt, frontKneeAngleAt, frontLegLandmarks } from './analysis';

const LIME = '#c8f565';
const CYAN = '#7fe7ff';
const BONE = 'rgba(232, 245, 232, 0.62)';
const JOINT = 'rgba(246, 250, 240, 0.92)';

const CONNECTIONS: Array<[number, number]> = [
  [11, 12],
  [11, 13],
  [13, 15],
  [12, 14],
  [14, 16],
  [11, 23],
  [12, 24],
  [23, 24],
  [23, 25],
  [25, 27],
  [24, 26],
  [26, 28],
  [27, 29],
  [29, 31],
  [28, 30],
  [30, 32],
  [27, 31],
  [28, 32],
];

const JOINTS = [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

function nearestFrame(frames: PoseFrame[], time: number): PoseFrame | null {
  if (frames.length === 0) return null;
  let low = 0;
  let high = frames.length - 1;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (frames[mid].t < time) low = mid + 1;
    else high = mid;
  }
  const after = frames[low];
  const before = frames[Math.max(0, low - 1)];
  return Math.abs(after.t - time) <= Math.abs(before.t - time) ? after : before;
}

function roundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

function drawPill(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  accent: string,
  boundsWidth: number,
  boundsHeight: number,
  align: 'left' | 'right' | 'center' = 'left',
) {
  ctx.font = '600 11px "JetBrains Mono Variable", ui-monospace, SFMono-Regular, monospace';
  ctx.textBaseline = 'middle';
  const textWidth = ctx.measureText(text).width;
  const width = Math.ceil(textWidth) + 18;
  const height = 24;
  const maxX = Math.max(6, boundsWidth - width - 6);
  const rawX = align === 'center' ? x - width / 2 : align === 'right' ? x - width : x;
  const px = clamp(rawX, 6, maxX);
  const py = clamp(y, 6, Math.max(6, boundsHeight - height - 6));

  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
  ctx.shadowBlur = 12;
  roundedRect(ctx, px, py, width, height, 8);
  ctx.fillStyle = 'rgba(6, 14, 11, 0.86)';
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.lineWidth = 1;
  ctx.strokeStyle = `${accent}88`;
  ctx.stroke();
  ctx.fillStyle = accent;
  ctx.fillText(text, px + 9, py + height / 2 + 0.5);
  ctx.restore();
}

function visible(lm: PoseFrame['lm'], indices: number[]) {
  if (!lm) return false;
  return indices.every((index) => (lm[index]?.visibility ?? 0) >= 0.18);
}

export function drawOverlay(
  canvas: HTMLCanvasElement,
  options: {
    frames: PoseFrame[];
    analysis: DeliveryAnalysis | null;
    currentTime: number;
    releaseTime: number;
    showSkeleton: boolean;
    videoWidth: number;
    videoHeight: number;
  },
) {
  const { frames, analysis, currentTime, releaseTime, showSkeleton, videoWidth, videoHeight } =
    options;
  const rect = canvas.getBoundingClientRect();
  if (rect.width < 2 || rect.height < 2) return;

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const pixelWidth = Math.round(rect.width * dpr);
  const pixelHeight = Math.round(rect.height * dpr);
  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, rect.width, rect.height);

  if (!showSkeleton || !analysis) return;
  const frame = nearestFrame(frames, currentTime);
  if (!frame?.lm) return;
  const lm = frame.lm;

  // Fit the source video inside the 16:9 stage in the same way as object-fit: contain.
  const videoAspect = videoWidth > 0 && videoHeight > 0 ? videoWidth / videoHeight : 16 / 9;
  let drawWidth = rect.width;
  let drawHeight = rect.width / videoAspect;
  if (drawHeight > rect.height) {
    drawHeight = rect.height;
    drawWidth = rect.height * videoAspect;
  }
  const offsetX = (rect.width - drawWidth) / 2;
  const offsetY = (rect.height - drawHeight) / 2;
  const aspect = videoAspect;
  const map = (index: number) => ({
    x: offsetX + lm[index].x * drawWidth,
    y: offsetY + lm[index].y * drawHeight,
  });
  const mapMid = (a: number, b: number) => {
    const pa = map(a);
    const pb = map(b);
    return { x: (pa.x + pb.x) / 2, y: (pa.y + pb.y) / 2 };
  };

  const arm = armLandmarks(analysis.trackArm);
  const leg = frontLegLandmarks(analysis.trackArm);
  const highlightArm = new Set([`${arm.shoulder}-${arm.elbow}`, `${arm.elbow}-${arm.wrist}`]);
  const highlightLeg = new Set([
    `${leg.hip}-${leg.knee}`,
    `${leg.knee}-${leg.ankle}`,
  ]);

  // Torso guide line.
  if (visible(lm, [11, 12, 23, 24])) {
    const shoulders = mapMid(11, 12);
    const hips = mapMid(23, 24);
    ctx.save();
    ctx.setLineDash([5, 6]);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = 'rgba(242, 247, 240, 0.5)';
    ctx.beginPath();
    ctx.moveTo(shoulders.x, shoulders.y);
    ctx.lineTo(hips.x, hips.y);
    ctx.stroke();
    ctx.restore();
  }

  const strokeBone = (
    from: number,
    to: number,
    color: string,
    width: number,
    glow = 0,
  ) => {
    if (!visible(lm, [from, to])) return;
    const a = map(from);
    const b = map(to);
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineWidth = width;
    ctx.strokeStyle = color;
    if (glow > 0) {
      ctx.shadowColor = color;
      ctx.shadowBlur = glow;
    }
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    ctx.restore();
  };

  // Base skeleton.
  CONNECTIONS.forEach(([from, to]) => {
    const key = `${from}-${to}`;
    if (highlightArm.has(key) || highlightLeg.has(key)) return;
    strokeBone(from, to, BONE, 2.2);
  });

  // Highlighted front leg.
  strokeBone(leg.hip, leg.knee, CYAN, 3.4, 8);
  strokeBone(leg.knee, leg.ankle, CYAN, 3.4, 8);

  // Highlighted bowling arm.
  strokeBone(arm.shoulder, arm.elbow, LIME, 4, 14);
  strokeBone(arm.elbow, arm.wrist, LIME, 4, 14);

  // Joints.
  JOINTS.forEach((index) => {
    if (!visible(lm, [index])) return;
    const point = map(index);
    ctx.save();
    ctx.beginPath();
    ctx.arc(point.x, point.y, 3.2, 0, Math.PI * 2);
    ctx.fillStyle = '#07100d';
    ctx.fill();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = JOINT;
    ctx.stroke();
    ctx.restore();
  });

  const ring = (index: number, color: string, radius: number, lineWidth: number) => {
    if (!visible(lm, [index])) return;
    const point = map(index);
    ctx.save();
    ctx.shadowColor = color;
    ctx.shadowBlur = 12;
    ctx.beginPath();
    ctx.arc(point.x, point.y, radius, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(7, 16, 13, 0.85)';
    ctx.fill();
    ctx.lineWidth = lineWidth;
    ctx.strokeStyle = color;
    ctx.stroke();
    ctx.restore();
  };

  ring(arm.elbow, LIME, 4.8, 2);
  ring(arm.wrist, LIME, 5.6, 2.4);
  ring(leg.knee, CYAN, 4.6, 2);
  ring(leg.ankle, CYAN, 4.8, 2);

  // Live angle callouts. Place each pill on the outside of the joint so they stay apart.
  const elbowAngle = elbowAngleAt(lm, analysis.trackArm, aspect);
  if (elbowAngle !== null) {
    const point = map(arm.elbow);
    const toRight = point.x >= rect.width * 0.55;
    drawPill(
      ctx,
      `ELBOW ${Math.round(elbowAngle)}°`,
      point.x + (toRight ? -14 : 14),
      point.y - 34,
      LIME,
      rect.width,
      rect.height,
      toRight ? 'right' : 'left',
    );
  }

  const kneeAngle = frontKneeAngleAt(lm, analysis.trackArm, aspect);
  if (kneeAngle !== null) {
    const point = map(leg.knee);
    const toRight = point.x >= rect.width * 0.55;
    drawPill(
      ctx,
      `KNEE ${Math.round(kneeAngle)}°`,
      point.x + (toRight ? -14 : 14),
      point.y + 12,
      CYAN,
      rect.width,
      rect.height,
      toRight ? 'right' : 'left',
    );
  }

  // Release marker follows the user's calibration marker on the timeline.
  if (Math.abs(frame.t - releaseTime) <= 0.045) {
    const wrist = map(arm.wrist);
    ctx.save();
    ctx.strokeStyle = LIME;
    ctx.lineWidth = 2;
    ctx.shadowColor = LIME;
    ctx.shadowBlur = 16;
    ctx.beginPath();
    ctx.arc(wrist.x, wrist.y, 15, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    drawPill(ctx, 'RELEASE', rect.width / 2, 10, LIME, rect.width, rect.height, 'center');
  }
}
