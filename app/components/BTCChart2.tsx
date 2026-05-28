"use client";

/**
 * BTCChart — data-driven prediction chart (zero shadcn dependencies)
 *
 * Props
 * ─────────────────────────────────────────────────────────────────────────────
 * data          DataPoint[]   All historical + live ticks from your DB/feed.
 * targetPrice   number        The "price to beat" reference line.
 * label         string        Top-left title.
 * sublabel      string        Top-left subtitle.
 * settlesVia    string        Footer attribution text.
 * halfWindow    number        Ticks shown on each side of the live head (default 45).
 * isLive        boolean       Shows/hides the LIVE badge (default true).
 * yesLabel      string        Override YES label.
 * noLabel       string        Override NO label.
 * yesPriceFn    (price, target) => number   Custom YES-cents calculator.
 *
 * Feeding live data
 * ─────────────────────────────────────────────────────────────────────────────
 * Option A — pass an ever-growing `data` array via React state (simplest).
 * Option B — call `ref.current.appendPoint(pt)` to skip React re-renders
 *            (recommended for ≤500 ms tick intervals).
 */

import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import * as d3 from "d3";
import gsap from "gsap";

/* ─── public types ───────────────────────────────────────────────────────── */

export interface DataPoint {
  time:  Date;
  price: number;
}

export interface BTCChartProps {
  data:          DataPoint[];
  targetPrice:   number;
  label?:        string;
  sublabel?:     string;
  settlesVia?:   string;
  halfWindow?:   number;
  isLive?:       boolean;
  yesLabel?:     string;
  noLabel?:      string;
  yesPriceFn?:   (price: number, target: number) => number;
}

export interface BTCChartHandle {
  appendPoint: (pt: DataPoint) => void;
}

/* ─── helpers ───────────────────────────────────────────────────────────── */

function defaultYesFn(price: number, target: number): number {
  return Math.min(99, Math.max(1, Math.round(50 + (price - target) * 0.8)));
}

function lineColor(up: boolean) {
  return up ? "#22c55e" : "#ef4444";
}

function fmtHHMM(d: Date) {
  const h = d.getHours();
  const m = String(d.getMinutes()).padStart(2, "0");
  return `${h % 12 || 12}:${m} ${h >= 12 ? "PM" : "AM"}`;
}

/* ─── component ─────────────────────────────────────────────────────────── */

const BTCChart = forwardRef<BTCChartHandle, BTCChartProps>(function BTCChart(
  {
    data,
    targetPrice,
    label      = "BTC Up or Down 5m",
    sublabel   = "",
    settlesVia = "Settles via Chainlink · BTC/USD",
    halfWindow = 45,
    isLive     = true,
    yesLabel   = "YES",
    noLabel    = "NO",
    yesPriceFn = defaultYesFn,
  },
  ref,
) {
  const svgRef       = useRef<SVGSVGElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const bufferRef    = useRef<DataPoint[]>([...data]);

  const [livePrice, setLivePrice] = useState<number>(
    data.length ? data[data.length - 1].price : targetPrice,
  );
  const [yesPct, setYesPct] = useState<number>(
    data.length ? yesPriceFn(data[data.length - 1].price, targetPrice) : 50,
  );

  const isUp      = livePrice >= targetPrice;
  const priceDiff = livePrice - targetPrice;

  /* imperative handle */
  useImperativeHandle(ref, () => ({
    appendPoint(pt: DataPoint) {
      bufferRef.current = [...bufferRef.current, pt];
      setLivePrice(pt.price);
      setYesPct(yesPriceFn(pt.price, targetPrice));
    },
  }));

  /* sync buffer on prop change */
  useEffect(() => {
    bufferRef.current = [...data];
    if (data.length) {
      const last = data[data.length - 1];
      setLivePrice(last.price);
      setYesPct(yesPriceFn(last.price, targetPrice));
    }
  }, [data, targetPrice, yesPriceFn]);

  /* ── D3 draw loop ──────────────────────────────────────────────────────── */
  useEffect(() => {
    const container = containerRef.current;
    const svg       = svgRef.current;
    if (!container || !svg) return;

    const totalW = container.clientWidth;
    const totalH = container.clientHeight;
    const margin  = { top: 24, right: 90, bottom: 36, left: 0 };
    const W       = totalW - margin.left - margin.right;
    const H       = totalH - margin.top  - margin.bottom;

    const svgSel = d3.select(svg).attr("width", totalW).attr("height", totalH);
    svgSel.selectAll("*").remove();

    /* defs */
    const defs = svgSel.append("defs");
    defs.append("clipPath").attr("id", "btc-clip")
      .append("rect").attr("width", W).attr("height", H + 4);

    svgSel.append("style").text(".domain { display: none; } .tick line { display: none; }");

    const grad    = defs.append("linearGradient")
      .attr("id", "btc-areaGrad").attr("x1", "0").attr("y1", "0")
      .attr("x2", "0").attr("y2", "1");
    const gradTop = grad.append("stop").attr("offset", "0%").attr("stop-opacity", 0.3);
    const gradBot = grad.append("stop").attr("offset", "100%").attr("stop-opacity", 0);

    const root      = svgSel.append("g").attr("transform", `translate(${margin.left},${margin.top})`);
    const chartArea = root.append("g").attr("clip-path", "url(#btc-clip)");

    /* scales */
    const allPrices0 = bufferRef.current.map((d) => d.price);
    const initYMin = allPrices0.length ? Math.min(d3.min(allPrices0)!, targetPrice) - 30 : targetPrice - 80;
    const initYMax = allPrices0.length ? Math.max(d3.max(allPrices0)!, targetPrice) + 30 : targetPrice + 80;

    const windowMs = halfWindow * 400 * 2;
    const rightPadMs = windowMs * 0.08; // small breathing room on the right
    function headDomain(rightMs: number): [Date, Date] {
      return [new Date(rightMs - windowMs), new Date(rightMs + rightPadMs)];
    }

    const initLast0  = bufferRef.current[bufferRef.current.length - 1];
    const initCenter = initLast0 ? initLast0.time.getTime() : Date.now();

    const xScale = d3.scaleTime().domain(headDomain(initCenter)).range([0, W]);
    const yScale = d3.scaleLinear().domain([initYMin, initYMax]).range([H, 0]);

    /* grid */
    const gridG = chartArea.append("g");
    gridG.selectAll("line").data(yScale.ticks(4)).join("line")
      .attr("x1", 0).attr("x2", W)
      .attr("y1", (d) => yScale(d)).attr("y2", (d) => yScale(d))
      .attr("stroke", "#1f2128").attr("stroke-width", 1);

    /* target line */
    const targetLineEl = chartArea.append("line")
      .attr("x1", 0).attr("x2", W)
      .attr("y1", yScale(targetPrice)).attr("y2", yScale(targetPrice))
      .attr("stroke", "#4b5563").attr("stroke-width", 1).attr("stroke-dasharray", "5 4");
    const targetLabelEl = chartArea.append("text")
      .attr("x", 6).attr("y", yScale(targetPrice) - 5)
      .attr("fill", "#6b7280").attr("font-size", "10px").attr("font-family", "monospace")
      .text(`Price to beat  $${targetPrice.toLocaleString()}`);

    /* generators */
    const areaGen = d3.area<DataPoint>()
      .x((d) => xScale(d.time)).y0(H).y1((d) => yScale(d.price))
      .curve(d3.curveMonotoneX);
    const lineGen = d3.line<DataPoint>()
      .x((d) => xScale(d.time)).y((d) => yScale(d.price))
      .curve(d3.curveMonotoneX);

    /* initial paths */
    const initSlice = bufferRef.current;
    const initLast  = initLast0;
    const initUp    = initLast ? initLast.price >= targetPrice : false;
    const initColor = lineColor(initUp);

    gradTop.attr("stop-color", initColor);
    gradBot.attr("stop-color", initColor);

    const areaPath = chartArea.append("path")
      .datum(initSlice).attr("fill", "url(#btc-areaGrad)").attr("d", areaGen);
    const linePath = chartArea.append("path")
      .datum(initSlice).attr("fill", "none")
      .attr("stroke", initColor).attr("stroke-width", 2).attr("d", lineGen);

    /* live tip */
    const tipG = root.append("g");
    const ring  = tipG.append("circle").attr("r", 5)
      .attr("fill", "none").attr("stroke-width", 1.5).attr("opacity", 0.6);

    function pulseRing() {
      ring.attr("r", 5).attr("opacity", 0.7)
        .transition().duration(1100).ease(d3.easeCubicOut)
        .attr("r", 14).attr("opacity", 0).on("end", pulseRing);
    }
    pulseRing();

    const dot = tipG.append("circle").attr("r", 4).attr("stroke", "#0d0f12").attr("stroke-width", 2);

    const badgeG    = root.append("g");
    const badgeRect = badgeG.append("rect").attr("rx", 4).attr("height", 20);
    const badgeText = badgeG.append("text")
      .attr("dominant-baseline", "middle").attr("font-size", "11px")
      .attr("font-family", "monospace").attr("font-weight", "600")
      .attr("fill", "#fff").attr("text-anchor", "middle");

    /* y-axis */
    const yAxisFn = d3.axisRight(yScale).ticks(5).tickFormat((v) => `$${d3.format(",")(v as number)}`);
    const yAxisG  = root.append("g").attr("transform", `translate(${W},0)`)
      .call(yAxisFn)
      .call((g) => g.select(".domain").remove())
      .call((g) => g.selectAll(".tick line").remove())
      .call((g) => g.selectAll(".tick text")
        .attr("fill", "#4b5563").attr("font-size", "11px").attr("font-family", "monospace"));

    /* x-axis */
    const xAxisFn = d3.axisBottom(xScale).ticks(6).tickFormat((d) => fmtHHMM(d as Date));
    const xAxisG  = root.append("g").attr("transform", `translate(0,${H})`)
      .call(xAxisFn)
      .call((g) => g.selectAll(".tick text")
        .attr("fill", "#4b5563").attr("font-size", "10px").attr("font-family", "monospace"));

    /* Real-time scroll: track when each tick arrives so we can extrapolate
       "data now" = lastTickDataMs + real-elapsed-since-that-tick.
       The x-domain right edge always equals dataNow(), giving continuous scroll. */
    const initPrice = initLast ? initLast.price : targetPrice;
    let lastTickWallMs = performance.now();
    let lastTickDataMs = initCenter;

    function dataNow() {
      return lastTickDataMs + (performance.now() - lastTickWallMs);
    }

    // Only tipPrice and y-bounds are lerped; scroll is driven by real time.
    const live = { tipPrice: initPrice, yMin: initYMin, yMax: initYMax };
    const tgt  = { tipPrice: initPrice, yMin: initYMin, yMax: initYMax };

    function render(pts: DataPoint[]) {
      const nowMs = dataNow();
      yScale.domain([live.yMin, live.yMax]);
      xScale.domain(headDomain(nowMs));

      gridG.selectAll("line").data(yScale.ticks(4)).join("line")
        .attr("x1", 0).attr("x2", W)
        .attr("y1", (d) => yScale(d as number)).attr("y2", (d) => yScale(d as number))
        .attr("stroke", "#1f2128").attr("stroke-width", 1);
      targetLineEl.attr("y1", yScale(targetPrice)).attr("y2", yScale(targetPrice));
      targetLabelEl.attr("y", yScale(targetPrice) - 5);
      yAxisG.call(yAxisFn as never)
        .call((g) => g.selectAll(".tick text")
          .attr("fill", "#4b5563").attr("font-size", "11px").attr("font-family", "monospace"));

      // Extend the line from the last real tick up to "now" at the live price,
      // so the tip always sits at the scrolling right edge.
      const drawPts = pts.length
        ? [...pts.slice(0, -1),
           { ...pts[pts.length - 1], price: live.tipPrice },
           { time: new Date(nowMs), price: live.tipPrice }]
        : pts;
      areaPath.datum(drawPts).attr("d", areaGen);
      linePath.datum(drawPts).attr("d", lineGen);
      xAxisG.call(xAxisFn as never);

      if (!pts.length) return;
      const tipX = xScale(new Date(nowMs));
      const tipY = yScale(live.tipPrice);
      tipG.attr("transform", `translate(${tipX},${tipY})`);
      const lbl = `$${live.tipPrice.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
      badgeText.text(lbl);
      const bw = (badgeText.node() as SVGTextElement).getComputedTextLength() + 14;
      badgeRect.attr("x", tipX + 10).attr("y", tipY - 10).attr("width", bw);
      badgeText.attr("x", tipX + 10 + bw / 2).attr("y", tipY);
    }

    render(initSlice);

    /* RAF — scroll is continuous (dataNow() advances every frame);
       lerp only moves tipPrice and y-bounds toward their targets. */
    let prevLen = bufferRef.current.length;
    let rafId: number;
    const K = 0.12;

    function frame() {
      const pts = bufferRef.current;

      if (pts.length !== prevLen) {
        prevLen = pts.length;
        const last   = pts[pts.length - 1];
        const up     = last.price >= targetPrice;
        const c      = lineColor(up);
        gradTop.attr("stop-color", c);
        gradBot.attr("stop-color", c);
        ring.attr("stroke", c);
        dot.attr("fill", c);
        linePath.attr("stroke", c);
        badgeRect.attr("fill", c);

        // Anchor the real-time clock to this new tick
        lastTickWallMs = performance.now();
        lastTickDataMs = last.time.getTime();

        const prices = pts.map((p) => p.price);
        tgt.tipPrice = last.price;
        tgt.yMin     = Math.min(d3.min(prices)!, targetPrice) - 30;
        tgt.yMax     = Math.max(d3.max(prices)!, targetPrice) + 30;
      }

      live.tipPrice += (tgt.tipPrice - live.tipPrice) * K;
      live.yMin     += (tgt.yMin     - live.yMin)     * K;
      live.yMax     += (tgt.yMax     - live.yMax)     * K;

      render(bufferRef.current);
      rafId = requestAnimationFrame(frame);
    }

    rafId = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(rafId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetPrice, halfWindow]);

  /* ── render — pure Tailwind, zero shadcn ────────────────────────────────── */
  return (
    <div className="w-full max-w-3xl rounded-2xl overflow-hidden bg-[#0d0f12] border border-[#1f2128]">

      {/* header */}
      <div className="flex items-center justify-between px-5 py-4 border-b border-[#1f2128]">
        <div className="flex items-center gap-3">
          <div className="flex items-center justify-center w-9 h-9 rounded-lg bg-[#f7931a] shrink-0">
            <span className="text-white font-bold text-base">₿</span>
          </div>
          <div>
            <p className="text-white font-semibold text-sm leading-none">{label}</p>
            {sublabel && <p className="text-[#4b5563] text-xs mt-1">{sublabel}</p>}
          </div>
        </div>

        {isLive && (
          <span className="flex items-center gap-1.5 text-xs text-green-400 bg-green-400/10 px-2.5 py-1 rounded-full border border-green-400/20">
            <span className="w-1.5 h-1.5 rounded-full bg-green-400 animate-pulse inline-block" />
            LIVE
          </span>
        )}
      </div>

      {/* stats row */}
      <div className="flex items-center gap-8 px-5 py-3 border-b border-[#1f2128] flex-wrap">
        <div>
          <p className="text-[#4b5563] text-xs mb-1">Price to Beat</p>
          <p className="text-white font-mono font-semibold text-lg">
            ${targetPrice.toLocaleString("en-US", { minimumFractionDigits: 2 })}
          </p>
        </div>

        <div className="w-px h-8 bg-[#1f2128]" />

        <div>
          <p className="text-[#4b5563] text-xs mb-1">Current Price</p>
          <p
            className="font-mono font-semibold text-lg"
            style={{ color: isUp ? "#22c55e" : "#ef4444" }}
          >
            ${livePrice.toLocaleString("en-US", { minimumFractionDigits: 2 })}
            <span className="text-xs ml-1.5 opacity-70">
              {priceDiff >= 0 ? "+" : ""}{priceDiff.toFixed(2)}
            </span>
          </p>
        </div>

        <div className="ml-auto flex items-center gap-3">
          <div className="text-center">
            <p className="text-[#4b5563] text-xs mb-1">{yesLabel}</p>
            <p className="text-green-400 font-bold text-xl font-mono">{yesPct}¢</p>
          </div>
          <div className="w-px h-8 bg-[#1f2128]" />
          <div className="text-center">
            <p className="text-[#4b5563] text-xs mb-1">{noLabel}</p>
            <p className="text-red-400 font-bold text-xl font-mono">{100 - yesPct}¢</p>
          </div>
        </div>
      </div>

      {/* chart */}
      <div ref={containerRef} className="relative w-full" style={{ height: 300 }}>
        <svg ref={svgRef} className="w-full h-full" />
      </div>

      {/* footer */}
      <div className="flex items-center justify-between px-5 py-3 border-t border-[#1f2128]">
        <p className="text-[#4b5563] text-xs">{settlesVia}</p>
        <button
          className="flex items-center gap-2 bg-[#1a1d24] border border-[#2a2d35] text-white text-xs px-3 py-1.5 rounded-full hover:bg-[#222530] transition-colors"
        >
          <span
            className="w-1.5 h-1.5 rounded-full inline-block"
            style={{ background: isUp ? "#22c55e" : "#ef4444" }}
          />
          {isUp ? "Above target" : "Below target"}
        </button>
      </div>
    </div>
  );
});

BTCChart.displayName = "BTCChart";
export default BTCChart;