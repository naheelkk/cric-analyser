import { useEffect, useState } from 'react';
import type { DeliveryAnalysis, MetricResult } from '../types';
import { paceBand, speedFromFlight } from '../lib/analysis';
import { BoltIcon, InfoIcon, ScanIcon, TargetIcon } from './Icons';

/* ---------------------------------- Form ---------------------------------- */

export function FormCard({ analysis }: { analysis: DeliveryAnalysis }) {
  const score = analysis.formScore;
  const radius = 56;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - score / 100);
  const band = score >= 80 ? 'strong' : score >= 55 ? 'watch' : 'work';
  const gradient =
    band === 'strong'
      ? ['#c8f565', '#7fe7ff']
      : band === 'watch'
        ? ['#ffd166', '#c8f565']
        : ['#ff8a6b', '#ffd166'];

  return (
    <section className={`card form-card band-${band}`} aria-label="Form score">
      <div className="card-head">
        <p className="card-kicker">
          <TargetIcon size={14} />
          Form score
        </p>
        <span className={`pill pill-${band}`}>{analysis.formLabel}</span>
      </div>

      <div className="form-main">
        <div className="score-ring" role="img" aria-label={`Form score ${score} out of 100`}>
          <svg viewBox="0 0 140 140" aria-hidden="true">
            <defs>
              <linearGradient id="ringGradient" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor={gradient[0]} />
                <stop offset="100%" stopColor={gradient[1]} />
              </linearGradient>
            </defs>
            <circle cx="70" cy="70" r={radius} className="ring-track" />
            <circle
              cx="70"
              cy="70"
              r={radius}
              className="ring-value"
              stroke="url(#ringGradient)"
              strokeDasharray={circumference}
              strokeDashoffset={offset}
            />
          </svg>
          <div className="score-center">
            <span className="score-num">{score}</span>
            <span className="score-den">/100</span>
          </div>
        </div>

        <div className="form-copy">
          <span className="form-eyebrow">Overall action</span>
          <h2>{analysis.formLabel}</h2>
          <p>{analysis.formSummary}</p>
        </div>
      </div>

      <div className="form-foot">
        <span>
          <i className="live-dot" />
          Pose lock {Math.round(analysis.poseCoverage * 100)}%
        </span>
        <span className="mono">5 checks · weighted</span>
      </div>
    </section>
  );
}

/* ---------------------------------- Speed --------------------------------- */

interface SpeedCardProps {
  releaseTime: number;
  arrivalTime: number;
  distance: number;
  /** True after the user moves ARR or sets the reached point at the playhead. */
  arrivalSet: boolean;
  /** True after the user moves REL or sets the release point at the playhead. */
  releaseSet: boolean;
  currentTime: number;
  onDistanceChange: (distance: number) => void;
  onMarkRelease: () => void;
  onMarkReached: () => void;
}

export function SpeedCard({
  releaseTime,
  arrivalTime,
  distance,
  arrivalSet,
  releaseSet,
  currentTime,
  onDistanceChange,
  onMarkRelease,
  onMarkReached,
}: SpeedCardProps) {
  const placeholder = !arrivalSet;
  const flight = arrivalTime - releaseTime;
  // The reached point must stay at least 0.05 s after the release point.
  const canMarkReached = currentTime >= releaseTime + 0.05;
  const { kmh, mph } = speedFromFlight(distance, flight);
  const band = paceBand(kmh);
  const gaugePct = Math.min(100, Math.max(0, ((kmh - 60) / 90) * 100));
  const [rawDistance, setRawDistance] = useState(distance.toFixed(2));

  useEffect(() => {
    if (Number(rawDistance) !== distance) setRawDistance(distance.toFixed(2));
    // Only resync when the parent distance changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [distance]);

  const handleDistance = (value: string) => {
    setRawDistance(value);
    const parsed = Number(value);
    if (Number.isFinite(parsed) && parsed >= 5 && parsed <= 30) {
      onDistanceChange(parsed);
    }
  };

  const resetDistance = () => {
    const parsed = Number(rawDistance);
    if (!Number.isFinite(parsed) || parsed < 5 || parsed > 30) {
      setRawDistance(distance.toFixed(2));
    } else {
      setRawDistance(parsed.toFixed(2));
    }
  };

  return (
    <section
      className={`card speed-card ${placeholder ? 'is-placeholder' : 'is-confirmed'}`}
      aria-label={placeholder ? 'Bowling speed estimate, placeholder' : 'Bowling speed estimate'}
    >
      <div className="card-head">
        <p className="card-kicker">
          <BoltIcon size={14} />
          Bowling speed
        </p>
        <span className={`pill ${placeholder ? 'pill-placeholder' : 'pill-neutral'}`}>
          {placeholder ? 'Placeholder' : 'Average'}
        </span>
      </div>

      <div className={`speed-big ${placeholder ? 'is-placeholder' : ''}`}>
        <span className="speed-num">{kmh > 0 ? Math.round(kmh) : '—'}</span>
        <div className="speed-unit">
          <span>km/h</span>
          <small>{mph > 0 ? `${Math.round(mph)} mph` : 'Mark the flight time'}</small>
        </div>
      </div>

      {placeholder && (
        <p className="speed-placeholder" role="status">
          <InfoIcon size={15} />
          <span>
            <b>Placeholder estimate.</b> This uses a default {flight.toFixed(2)} s flight time, not
            the ball's arrival. Set the reached point to calculate your speed.
          </span>
        </p>
      )}

      <div className="speed-band-row">
        <span className="speed-band">{band}</span>
        <span className="mono speed-band-tag">release → reached</span>
      </div>

      <div className="gauge" aria-hidden="true">
        <div className="gauge-track">
          <span style={{ width: `${gaugePct}%` }} />
        </div>
        <i className="gauge-marker" style={{ left: `${gaugePct}%` }} />
        <div className="gauge-labels">
          <span>60</span>
          <span>90</span>
          <span>120</span>
          <span>150+</span>
        </div>
      </div>

      <div className="speed-points">
        <div className="speed-flight-total">
          <span>{placeholder ? 'Default flight' : 'Flight time'}</span>
          <b>{flight > 0.02 ? `${flight.toFixed(2)} s` : '—'}</b>
        </div>
        <div className={`speed-point ${releaseSet ? 'is-manual' : ''}`}>
          <div className="speed-point-info">
            <span>Release point</span>
            <div className="speed-point-value">
              <b>{releaseTime.toFixed(2)} s</b>
              <em className={`point-tag ${releaseSet ? 'is-manual' : ''}`}>
                {releaseSet ? 'Manual' : 'Auto'}
              </em>
            </div>
          </div>
          <button
            type="button"
            className="point-button point-release"
            onClick={onMarkRelease}
            title="Set the release point at the current playhead"
          >
            Set at playhead
            <small>{currentTime.toFixed(2)} s</small>
          </button>
        </div>
        <div className={`speed-point ${arrivalSet ? 'is-manual' : 'is-unset'}`}>
          <div className="speed-point-info">
            <span>Reached point</span>
            <div className="speed-point-value">
              {arrivalSet ? (
                <>
                  <b>{arrivalTime.toFixed(2)} s</b>
                  <em className="point-tag is-manual">Manual</em>
                </>
              ) : (
                <b className="is-unset-value">Not set</b>
              )}
            </div>
          </div>
          <button
            type="button"
            className="point-button point-reached"
            onClick={onMarkReached}
            disabled={!canMarkReached}
            title={
              canMarkReached
                ? 'Set the reached point at the current playhead'
                : 'Move the playhead after the release point first'
            }
          >
            Set at playhead
            <small>{currentTime.toFixed(2)} s</small>
          </button>
        </div>
      </div>

      <label className="distance-row">
        <span className="distance-copy">
          <b>Distance covered</b>
          <small>Use 20.12 m for a full pitch. Match the distance to your camera view.</small>
        </span>
        <span className="distance-input">
          <input
            type="number"
            min={5}
            max={30}
            step={0.01}
            inputMode="decimal"
            value={rawDistance}
            onChange={(event) => handleDistance(event.target.value)}
            onBlur={resetDistance}
            aria-label="Distance covered in metres"
          />
          <em>m</em>
        </span>
      </label>

      <p className="speed-note">
        <InfoIcon size={15} />
        <span>
          {placeholder
            ? canMarkReached
              ? 'Scrub to the frame where the ball reaches the batter or keeper, then press Set at playhead on Reached point. Set Release point the same way at the frame the ball leaves the hand.'
              : 'Move the playhead after the release point to set the reached point.'
            : 'Speed is the average between the release point and the reached point. Set either point again, or drag REL and ARR, to adjust the timing.'}
        </span>
      </p>
    </section>
  );
}

/* --------------------------------- Metrics -------------------------------- */

interface MetricCardProps {
  metric: MetricResult;
  index: number;
  onFocus: (metric: MetricResult) => void;
}

export function MetricCard({ metric, index, onFocus }: MetricCardProps) {
  return (
    <button
      type="button"
      className={`metric-card status-${metric.status}`}
      onClick={() => onFocus(metric)}
      aria-label={`${metric.label}: ${metric.display}${metric.unit}. Score ${metric.score} out of 100. ${metric.tip} Show this frame.`}
    >
      <span className="metric-top">
        <span className="metric-index mono">{String(index + 1).padStart(2, '0')}</span>
        <span className={`status-pill status-${metric.status}`}>
          <i />
          {metric.statusLabel}
        </span>
      </span>

      <span className="metric-label">{metric.label}</span>
      <span className="metric-value">
        <span className="metric-num">{metric.display}</span>
        {metric.unit && <span className="metric-unit">{metric.unit}</span>}
      </span>
      <span className="metric-target">Target: {metric.target}</span>

      <span className="metric-score-row">
        <span className="metric-bar">
          <i style={{ width: `${Math.max(0, Math.min(100, metric.score))}%` }} />
        </span>
        <span className="metric-score mono">{metric.score}</span>
      </span>

      <span className="metric-tip">{metric.tip}</span>

      <span className="metric-focus">
        <ScanIcon size={13} />
        Show this frame
      </span>
    </button>
  );
}
