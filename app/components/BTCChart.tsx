"use client";

import { useEffect, useRef, useState } from "react";
import * as d3 from "d3";

interface DataPoint {
  time: Date;
  price: number;
}

const TARGET_PRICE   = 73425;
const INTERVAL_MS    = 400;
const START_TIME     = new Date(2026, 4, 28, 16, 40, 0);
const TOTAL_TICKS    = Math.floor((5 * 60 * 1000) / INTERVAL_MS); // 5-min session
const HALF_WINDOW    = 45;   // ticks shown on each side of the head
const SEED_TICKS     = HALF_WINDOW; // pre-populate left half before live starts

// Pre-generate the full session up-front so history is frozen
function generateFullData(): DataPoint[] {
  const pts: DataPoint[] = [];
  let price = 73370;
  for (let i = 0; i <= TOTAL_TICKS; i++) {
    price += (Math.random() - 0.47) * 3;
    pts.push({ time: new Date(START_TIME.getTime() + i * INTERVAL_MS), price: +price.toFixed(2) });
  }
  return pts;
}
const FULL_DATA = generateFullData();

function yesPercent(p: number) { return Math.min(99, Math.max(1, Math.round(50 + (p - TARGET_PRICE) * 0.8))); }
function lineColor(up: boolean) { return up ? "#22c55e" : "#ef4444"; }

// Fixed y-range from full dataset — no vertical wobble ever
const ALL_PRICES = FULL_DATA.map(d => d.price);
const Y_MIN = Math.min(d3.min(ALL_PRICES)!, TARGET_PRICE) - 15;
const Y_MAX = Math.max(d3.max(ALL_PRICES)!, TARGET_PRICE) + 15;

export default function BTCChart() {
  const svgRef       = useRef<SVGSVGElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const tickRef      = useRef(SEED_TICKS); // index of the "head" point
  const [livePrice, setLivePrice] = useState(FULL_DATA[SEED_TICKS].price);
  const [yesPct,    setYesPct]    = useState(yesPercent(FULL_DATA[SEED_TICKS].price));

  useEffect(() => {
    const container = containerRef.current;
    const svg       = svgRef.current;
    if (!container || !svg) return;

    const totalW = container.clientWidth;
    const totalH = container.clientHeight;
    const margin = { top: 24, right: 90, bottom: 36, left: 0 };
    const W = totalW - margin.left - margin.right;
    const H = totalH - margin.top  - margin.bottom;

    const svgSel = d3.select(svg).attr("width", totalW).attr("height", totalH);
    svgSel.selectAll("*").remove();

    // ── defs ──────────────────────────────────────────────────────────────
    const defs = svgSel.append("defs");
    defs.append("clipPath").attr("id","clip")
      .append("rect").attr("width", W).attr("height", H + 4);

    const grad     = defs.append("linearGradient")
      .attr("id","areaGrad").attr("x1","0").attr("y1","0").attr("x2","0").attr("y2","1");
    const gradTop  = grad.append("stop").attr("offset","0%").attr("stop-opacity", 0.3);
    const gradBot  = grad.append("stop").attr("offset","100%").attr("stop-opacity", 0);

    const root      = svgSel.append("g").attr("transform",`translate(${margin.left},${margin.top})`);
    const chartArea = root.append("g").attr("clip-path","url(#clip)");

    // ── scales ────────────────────────────────────────────────────────────
    // x: always centers the head; window = HALF_WINDOW ticks on each side
    function headDomain(tick: number): [Date, Date] {
      const t = FULL_DATA[tick].time;
      return [
        new Date(t.getTime() - HALF_WINDOW * INTERVAL_MS),
        new Date(t.getTime() + HALF_WINDOW * INTERVAL_MS),
      ];
    }

    const xScale = d3.scaleTime().domain(headDomain(SEED_TICKS)).range([0, W]);
    const yScale = d3.scaleLinear().domain([Y_MIN, Y_MAX]).range([H, 0]);

    // ── static elements ───────────────────────────────────────────────────
    // Grid (y only, static)
    chartArea.append("g").selectAll("line").data(yScale.ticks(4)).join("line")
      .attr("x1",0).attr("x2",W)
      .attr("y1", d => yScale(d)).attr("y2", d => yScale(d))
      .attr("stroke","#1f2128").attr("stroke-width",1);

    // Target dashed line — y is fixed
    chartArea.append("line")
      .attr("x1",0).attr("x2",W)
      .attr("y1",yScale(TARGET_PRICE)).attr("y2",yScale(TARGET_PRICE))
      .attr("stroke","#4b5563").attr("stroke-width",1).attr("stroke-dasharray","5 4");
    chartArea.append("text")
      .attr("x",6).attr("y",yScale(TARGET_PRICE)-5)
      .attr("fill","#6b7280").attr("font-size","10px").attr("font-family","monospace")
      .text(`Price to beat  $${TARGET_PRICE.toLocaleString()}`);

    // ── generators (curveLinear = segments are frozen once drawn) ─────────
    const areaGen = d3.area<DataPoint>()
      .x(d => xScale(d.time)).y0(H).y1(d => yScale(d.price))
      .curve(d3.curveLinear);

    const lineGen = d3.line<DataPoint>()
      .x(d => xScale(d.time)).y(d => yScale(d.price))
      .curve(d3.curveLinear);

    // ── paths (seed data — left half already filled) ───────────────────────
    const seedSlice = FULL_DATA.slice(0, SEED_TICKS + 1);
    const seedPrice = seedSlice[seedSlice.length - 1].price;
    const seedUp    = seedPrice >= TARGET_PRICE;

    gradTop.attr("stop-color", lineColor(seedUp));
    gradBot.attr("stop-color", lineColor(seedUp));

    const areaPath = chartArea.append("path")
      .datum(seedSlice).attr("fill","url(#areaGrad)").attr("d", areaGen);

    const linePath = chartArea.append("path")
      .datum(seedSlice).attr("fill","none")
      .attr("stroke", lineColor(seedUp)).attr("stroke-width", 2)
      .attr("d", lineGen);

    // ── live tip: pulsing ring + dot + floating price badge ───────────────
    const tipG = root.append("g");
    const ring = tipG.append("circle").attr("r",5)
      .attr("fill","none").attr("stroke-width",1.5).attr("opacity",0.6);

    function pulseRing() {
      ring.attr("r",5).attr("opacity",0.7)
        .transition().duration(1100).ease(d3.easeCubicOut)
        .attr("r",14).attr("opacity",0).on("end", pulseRing);
    }
    pulseRing();

    const dot = tipG.append("circle").attr("r",4)
      .attr("stroke","#0d0f12").attr("stroke-width",2);

    const badgeG    = root.append("g");
    const badgeRect = badgeG.append("rect").attr("rx",4).attr("height",20);
    const badgeText = badgeG.append("text")
      .attr("dominant-baseline","middle").attr("font-size","11px")
      .attr("font-family","monospace").attr("font-weight","600")
      .attr("fill","#fff").attr("text-anchor","middle");

    function moveTip(tick: number) {
      const pt    = FULL_DATA[tick];
      const up    = pt.price >= TARGET_PRICE;
      const color = lineColor(up);
      const x     = xScale(pt.time);
      const y     = yScale(pt.price);

      tipG.attr("transform", `translate(${x},${y})`);
      ring.attr("stroke", color);
      dot.attr("fill", color);

      const label = `$${pt.price.toLocaleString("en-US",{minimumFractionDigits:2})}`;
      badgeText.text(label);
      const bw = (badgeText.node() as SVGTextElement).getComputedTextLength() + 14;
      badgeRect.attr("x", x+10).attr("y", y-10).attr("width", bw).attr("fill", color);
      badgeText.attr("x", x+10+bw/2).attr("y", y);
    }
    moveTip(SEED_TICKS);

    // ── y-axis (static — y-scale never changes) ───────────────────────────
    root.append("g").attr("transform",`translate(${W},0)`)
      .call(d3.axisRight(yScale).ticks(5)
        .tickFormat(v => `$${d3.format(",")(v as number)}`))
      .call(g => g.select(".domain").attr("stroke","none"))
      .call(g => g.selectAll(".tick line").attr("stroke","none"))
      .call(g => g.selectAll(".tick text")
        .attr("fill","#4b5563").attr("font-size","11px").attr("font-family","monospace"));

    // ── x-axis (slides with the window) ───────────────────────────────────
    const xAxisFn = d3.axisBottom(xScale).ticks(6)
      .tickFormat(d => {
        const dt = d as Date;
        const h = dt.getHours(), m = String(dt.getMinutes()).padStart(2,"0");
        return `${h%12||12}:${m} ${h>=12?"PM":"AM"}`;
      });

    const xAxisG = root.append("g").attr("transform",`translate(0,${H})`)
      .call(xAxisFn)
      .call(g => g.select(".domain").attr("stroke","none"))
      .call(g => g.selectAll(".tick line").attr("stroke","none"))
      .call(g => g.selectAll(".tick text")
        .attr("fill","#4b5563").attr("font-size","10px").attr("font-family","monospace"));

    // ── live update loop ──────────────────────────────────────────────────
    const interval = setInterval(() => {
      const next = tickRef.current + 1;
      if (next > TOTAL_TICKS) { clearInterval(interval); return; }
      tickRef.current = next;

      const slice = FULL_DATA.slice(0, next + 1);
      const price = FULL_DATA[next].price;
      const up    = price >= TARGET_PRICE;
      const color = lineColor(up);

      // Slide the x-window to keep head at center
      xScale.domain(headDomain(next));

      gradTop.attr("stop-color", color);
      gradBot.attr("stop-color", color);

      const t = d3.transition().duration(INTERVAL_MS - 10).ease(d3.easeLinear);

      // Redraw paths with updated xScale — curveLinear means
      // existing segment SLOPES never change (equal spacing preserved)
      areaPath.datum(slice).transition(t).attr("d", areaGen);
      linePath.datum(slice).attr("stroke", color).transition(t).attr("d", lineGen);

      // Slide x-axis labels
      xAxisG.transition(t).call(xAxisFn as never)
        .call(g => g.select(".domain").attr("stroke","none"))
        .call(g => g.selectAll(".tick line").attr("stroke","none"))
        .call(g => g.selectAll(".tick text")
          .attr("fill","#4b5563").attr("font-size","10px").attr("font-family","monospace"));

      moveTip(next);
      setLivePrice(price);
      setYesPct(yesPercent(price));
    }, INTERVAL_MS);

    return () => clearInterval(interval);
  }, []);

  const isUp      = livePrice >= TARGET_PRICE;
  const priceDiff = livePrice - TARGET_PRICE;

  return (
    <div className="flex flex-col w-full max-w-3xl rounded-2xl overflow-hidden bg-[#0d0f12] border border-[#1f2128]">
      <div className="flex items-center justify-between px-5 py-4 border-b border-[#1f2128]">
        <div className="flex items-center gap-3">
          <div className="flex items-center justify-center w-9 h-9 rounded-lg bg-[#f7931a]">
            <span className="text-white font-bold text-base">₿</span>
          </div>
          <div>
            <div className="text-white font-semibold text-sm">BTC Up or Down 5m</div>
            <div className="text-[#4b5563] text-xs mt-0.5">May 28 · 4:40–4:45 PM ET</div>
          </div>
        </div>
        <span className="flex items-center gap-1.5 text-xs text-green-400 bg-green-400/10 px-2.5 py-1 rounded-full border border-green-400/20">
          <span className="w-1.5 h-1.5 rounded-full bg-green-400 animate-pulse inline-block"/>
          LIVE
        </span>
      </div>

      <div className="flex items-center gap-8 px-5 py-3 border-b border-[#1f2128]">
        <div>
          <div className="text-[#4b5563] text-xs mb-1">Price to Beat</div>
          <div className="text-white font-mono font-semibold text-lg">
            ${TARGET_PRICE.toLocaleString("en-US",{minimumFractionDigits:2})}
          </div>
        </div>
        <div>
          <div className="text-[#4b5563] text-xs mb-1">Current Price</div>
          <div className={`font-mono font-semibold text-lg ${isUp?"text-green-400":"text-red-400"}`}>
            ${livePrice.toLocaleString("en-US",{minimumFractionDigits:2})}
            <span className="text-xs ml-1.5 opacity-70">
              {priceDiff>=0?"+":""}{priceDiff.toFixed(2)}
            </span>
          </div>
        </div>
        <div className="ml-auto flex items-center gap-3">
          <div className="text-center">
            <div className="text-[#4b5563] text-xs mb-1">YES</div>
            <div className="text-green-400 font-bold text-xl font-mono">{yesPct}¢</div>
          </div>
          <div className="w-px h-8 bg-[#1f2128]"/>
          <div className="text-center">
            <div className="text-[#4b5563] text-xs mb-1">NO</div>
            <div className="text-red-400 font-bold text-xl font-mono">{100-yesPct}¢</div>
          </div>
        </div>
      </div>

      <div ref={containerRef} className="relative w-full" style={{ height: 300 }}>
        <svg ref={svgRef} className="w-full h-full"/>
      </div>

      <div className="flex items-center justify-between px-5 py-3 border-t border-[#1f2128]">
        <div className="text-[#4b5563] text-xs">Settles via Chainlink · BTC/USD</div>
        <button className="flex items-center gap-2 bg-[#1a1d24] border border-[#2a2d35] text-white text-xs px-3 py-1.5 rounded-full hover:bg-[#222530] transition-colors">
          <span className={`w-1.5 h-1.5 rounded-full ${isUp?"bg-green-400":"bg-red-400"} inline-block`}/>
          {isUp?"Above target":"Below target"}
        </button>
      </div>
    </div>
  );
}
