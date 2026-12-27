import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { api, errorMessage } from "../lib/api";
import { keySignInRequired, needsKeySignIn } from "../lib/key-sign-in";
import { appendReading, type TimedReading } from "../lib/metric-history";
import type { HeaderMetric, HeaderMetrics } from "../types";

interface Reading {
  key: string;
  target: string;
  sample: HeaderMetrics | null;
  error: string | null;
  sampling: boolean;
  history: TimedReading[];
}
export function useHeaderMetrics(
  target: string | null,
  metrics: HeaderMetric[],
  seconds: number,
  paused = false,
) {
  const interval = [2, 5, 10, 30].includes(seconds) ? seconds : 5;
  const selection = metrics.join(",");
  const key = `${target}:${selection}:${interval}`;
  const [reading, setReading] = useState<Reading | null>(null);
  const inFlight = useRef<Promise<void> | null>(null);
  const [documentVisible, setVisible] = useState(
    typeof document === "undefined" || document.visibilityState !== "hidden",
  );
  const visible = documentVisible && !paused;
  const [retry, setRetry] = useState(0);
  const [now, setNow] = useState(Date.now());
  const waitingForKeySignIn = useSyncExternalStore(
    keySignInRequired.subscribe,
    keySignInRequired.getSnapshot,
  ).has(target ?? "");
  useEffect(() => {
    if (typeof document === "undefined") return;
    const changed = () => {
      const nextVisible = document.visibilityState !== "hidden";
      setVisible(nextVisible);
    };
    document.addEventListener("visibilitychange", changed);
    return () => document.removeEventListener("visibilitychange", changed);
  }, []);
  useEffect(() => {
    if (target === null || !selection || !visible || waitingForKeySignIn) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      if (active) timer = setTimeout(run, interval * 1000);
    };
    const run = async () => {
      if (!active) return;
      if (inFlight.current) {
        void inFlight.current.then(run);
        return;
      }
      let finished!: () => void;
      inFlight.current = new Promise((done) => {
        finished = done;
      });
      setReading((current) => ({
        key,
        target,
        sample: current?.key === key ? current.sample : null,
        error: current?.key === key ? current.error : null,
        sampling: true,
        history: current?.target === target ? current.history : [],
      }));
      try {
        const sample = await api.sampleHeaderMetrics(
          target === "local" ? null : target,
          selection.split(",") as HeaderMetric[],
        );
        if (active)
          setReading((current) => ({
            key,
            target,
            sample,
            error: null,
            sampling: false,
            history: appendReading(current?.target === target ? current.history : [], sample),
          }));
      } catch (error) {
        if (target !== "local" && needsKeySignIn(error)) keySignInRequired.report(target);
        if (active)
          setReading((current) => ({
            key,
            target,
            sample: current?.key === key ? current.sample : null,
            error: errorMessage(error),
            sampling: false,
            history: current?.target === target ? current.history : [],
          }));
      } finally {
        inFlight.current = null;
        finished();
        schedule();
      }
    };
    void run();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [target, selection, interval, key, visible, retry, waitingForKeySignIn]);
  const current = reading?.key === key ? reading : null;
  const sample = current?.sample ?? null;
  const sampledAt = sample ? Date.parse(sample.sampledAt) : NaN;
  useEffect(() => {
    if (!Number.isFinite(sampledAt)) return;
    const deadline = sampledAt + (interval + 2) * 1000;
    const timer = setTimeout(() => setNow(Date.now()), Math.max(0, deadline - Date.now() + 1));
    return () => clearTimeout(timer);
  }, [sampledAt, interval]);
  const stale =
    !!sample &&
    (!visible ||
      !!current?.error ||
      !Number.isFinite(sampledAt) ||
      Math.max(now, Date.now()) - sampledAt > (interval + 2) * 1000);
  return {
    sample,
    history: reading?.target === target ? reading.history : [],
    interval,
    now: Math.max(now, Number.isFinite(sampledAt) ? sampledAt : 0),
    error: current?.error ?? null,
    sampling: current?.sampling ?? false,
    stale,
    visible,
    refresh: () => setRetry((current) => current + 1),
  };
}
