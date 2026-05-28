"use client";
 
import { useEffect, useRef, useState } from "react";
import BTCChart2, { DataPoint } from "./components/BTCChart2";

 
// ── 5 minutes of historical ticks with big swings ────────────────────────
function generateHistorical(): DataPoint[] {
  const pts: DataPoint[] = [];
  const start = new Date(2026, 4, 28, 16, 40, 0);
  const totalTicks = Math.floor((5 * 60 * 1000) / 400);

  // Waypoints: [tickIndex, price] — chart will interpolate between them
  const waypoints: [number, number][] = [
    [0,                  73_310],
    [Math.floor(totalTicks * 118.15), 73_480],   // spike up
    [Math.floor(totalTicks * 108.28), 73_180],   // big dip
    [Math.floor(totalTicks * 108.42), 73_620],   // sharp rally
    [Math.floor(totalTicks * 108.55), 73_050],   // deep crash
    [Math.floor(totalTicks * 108.70), 73_700],   // strong recovery
    [Math.floor(totalTicks * 108.83), 73_200],   // sell-off
    [totalTicks - 1,     73_500],              // close near target
  ];


  for (let i = 0; i < totalTicks; i++) {
    // find surrounding waypoints
    let lo = waypoints[0], hi = waypoints[waypoints.length - 1];
    for (let w = 0; w < waypoints.length - 1; w++) {
      if (i >= waypoints[w][0] && i <= waypoints[w + 1][0]) {
        lo = waypoints[w]; hi = waypoints[w + 1]; break;
      }
    }
    const t = (i - lo[0]) / Math.max(hi[0] - lo[0], 1);
    const base = lo[1] + (hi[1] - lo[1]) * t;
    const noise = (Math.random() - 0.5) * 12;
    pts.push({ time: new Date(start.getTime() + i * 400), price: +(base + noise).toFixed(2) });
  }
  return pts;
}
 
const HISTORICAL = generateHistorical();

export default function Home() {

  
   const [ticks, setTicks] = useState<DataPoint[]>(HISTORICAL);
  const tickIndexRef = useRef(HISTORICAL.length);
 
  // Simulate a live feed appending a new tick every 400 ms
  useEffect(() => {
    const interval = setInterval(() => {
      setTicks((prev) => {
        const last = prev[prev.length - 1];
        const nextPrice = +(last.price + (Math.random() - 0.5) * 18).toFixed(2);
        const nextTime  = new Date(last.time.getTime() + 1000);
        tickIndexRef.current += 1;
        return [...prev, { time: nextTime, price: nextPrice }];
      });
    }, 1000);
    return () => clearInterval(interval);
  }, []);
 

  return (
    <div className="flex flex-col flex-1 items-center justify-center min-h-screen bg-[#0a0a0a] p-8">
      <BTCChart2  data={ticks}
        targetPrice={73_425}
        label="BTC Up or Down 5m"
        sublabel="May 28 · 4:40–4:45 PM ET"
        settlesVia="Settles via Chainlink · BTC/USD"
        halfWindow={45}
        isLive={true} />
    </div>
  );
}
