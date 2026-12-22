// Limit IPC traffic and use recent throughput so the estimate adapts to speed changes.
export function downloadMeter(total, report, clock = () => performance.now()) {
  const samples = [];
  let last = -Infinity;
  return (received, phase = 'downloading') => {
    const now = clock();
    if (phase === 'downloading' && received < total && now - last < 250) return;
    last = now;
    samples.push({ received, now });
    while (samples.length > 1 && samples[0].now < now - 6000) samples.shift();
    const elapsed = (now - samples[0].now) / 1000;
    const speed = elapsed >= 1.5 && samples.length >= 4 ? (received - samples[0].received) / elapsed : 0;
    const seconds = speed && phase === 'downloading' && received < total ? Math.ceil((total - received) / speed) : null;
    report({ phase, received, total, seconds });
  };
}
