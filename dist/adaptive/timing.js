export const MAX_TIMED_SECONDS = 20 * 60;

// Monotonic elapsed time while the question is visible. A pause or a resumed
// assignment makes the server fall back to a neutral pace factor.
export function createTaskClock({ now = () => performance.now(), visible = true, resumed = false } = {}) {
  let started = visible ? now() : null;
  let spent = 0;
  let interrupted = resumed || !visible;
  return {
    setVisible(next) {
      if (!next && started !== null) {
        spent += Math.max(0, now() - started);
        started = null;
        interrupted = true;
      } else if (next && started === null) started = now();
    },
    read() {
      const seconds = (spent + (started === null ? 0 : Math.max(0, now() - started))) / 1000;
      return { seconds, paused: started === null, interrupted: interrupted || seconds >= MAX_TIMED_SECONDS };
    },
  };
}
