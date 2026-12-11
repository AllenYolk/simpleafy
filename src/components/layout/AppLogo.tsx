import { useId } from "react";
import { cn } from "@/lib/utils";
import { appIconAccent, appIconInk, useSettingsStore } from "@/store/settings";

/**
 * The app mark: the tile of the bundled icon with the glasses, the leaf and the
 * page on it, in the coordinates of the 1024 px master. The viewBox is the tile,
 * so the mark fills its box. Only the tile's gradient and the ink follow the
 * chosen app icon; the leaf, the title bar and the page are the icon's own.
 */
const TILE = { x: 100, y: 100, size: 824, radius: 185.4 };
const PAGE = { x: 262, y: 372, width: 500, height: 620, radius: 18 };
const LENS = { y: 234, width: 228, height: 196, radius: 52, stroke: 44, left: 220, right: 576 };
const TILT = -4;
const BRIDGE = "M448 286 Q512 248 576 286";
const BRIDGE_CLIP = { x: 448, y: 154, width: 128, height: 356 };
const LEAF = "M0 0 C-49.6 -24 -41.6 -78.4 0 -104 C41.6 -78.4 49.6 -24 0 0 Z";
const LEAF_AT = { x: 781.6, y: 230.9, tilt: 20 };
const LEAF_CLIP =
  "M0 0 H1024 V1024 H0 Z M628 234 H752 A52 52 0 0 1 804 286 V378 A52 52 0 0 1 752 430 H628 A52 52 0 0 1 576 378 V286 A52 52 0 0 1 628 234 Z";
const BAR = { x: 308, y: 500, width: 212.2, height: 38 };
const LINES = [
  { y: 596, width: 408 },
  { y: 702, width: 408 },
  { y: 808, width: 236.6 },
];
const LINE_HEIGHT = 34;
const LEAF_GREEN = "#43A047";
const TITLE_RED = "#E4503A";

export function AppLogo({
  className,
  monochrome = false,
}: Readonly<{ className?: string; monochrome?: boolean }>) {
  const accent = useSettingsStore((state) => appIconAccent(state.appIcon));
  const ink = useSettingsStore((state) => appIconInk(state.appIcon));
  const uid = `mark-${useId()}`;
  const gradient = `${uid}-tile`;
  const sheet = `${uid}-sheet`;
  const shadow = `${uid}-shadow`;
  const clip = `${uid}-clip`;
  const leafClip = `${uid}-leaf`;
  const bridgeClip = `${uid}-bridge`;
  const tone = (colour: string, opacity?: number) =>
    monochrome ? { fill: "currentColor", fillOpacity: opacity } : { fill: colour };
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="100 100 824 824"
      className={cn("block", className)}
      aria-hidden="true"
    >
      <defs>
        {monochrome ? null : (
          <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
            {accent.map((colour, index) => (
              <stop key={colour} offset={index / (accent.length - 1)} stopColor={colour} />
            ))}
          </linearGradient>
        )}
        {monochrome ? null : (
          <linearGradient id={sheet} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#FFFFFF" />
            <stop offset="1" stopColor="#F7F5F0" />
          </linearGradient>
        )}
        {monochrome ? null : (
          <filter id={shadow} x="-30%" y="-30%" width="160%" height="170%" colorInterpolationFilters="sRGB">
            <feGaussianBlur in="SourceAlpha" stdDeviation="12" />
            <feOffset dy="14" />
            <feComponentTransfer>
              <feFuncA type="linear" slope="0.22" />
            </feComponentTransfer>
            <feMerge>
              <feMergeNode />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        )}
        <clipPath id={clip}>
          <rect x={TILE.x} y={TILE.y} width={TILE.size} height={TILE.size} rx={TILE.radius} />
        </clipPath>
        <clipPath id={leafClip}>
          <path clipRule="evenodd" transform={`rotate(${TILT} 512 332)`} d={LEAF_CLIP} />
        </clipPath>
        <clipPath id={bridgeClip}>
          <rect x={BRIDGE_CLIP.x} y={BRIDGE_CLIP.y} width={BRIDGE_CLIP.width} height={BRIDGE_CLIP.height} />
        </clipPath>
      </defs>
      <rect
        data-role="tile"
        x={TILE.x}
        y={TILE.y}
        width={TILE.size}
        height={TILE.size}
        rx={TILE.radius}
        {...tone(monochrome ? "currentColor" : `url(#${gradient})`, 0.14)}
      />
      <g clipPath={`url(#${clip})`}>
        <rect
          data-role="page"
          x={PAGE.x}
          y={PAGE.y}
          width={PAGE.width}
          height={PAGE.height}
          rx={PAGE.radius}
          filter={monochrome ? undefined : `url(#${shadow})`}
          {...tone(monochrome ? "currentColor" : `url(#${sheet})`, 0.26)}
        />
        <rect
          data-role="bar"
          x={BAR.x}
          y={BAR.y}
          width={BAR.width}
          height={BAR.height}
          rx={BAR.height / 2}
          {...tone(TITLE_RED, 0.55)}
        />
        {LINES.map((line) => (
          <rect
            key={line.y}
            data-role="ink-fill"
            x={PAGE.x + 46}
            y={line.y}
            width={line.width}
            height={LINE_HEIGHT}
            rx={LINE_HEIGHT / 2}
            {...tone(ink, monochrome ? 0.55 : 0.82)}
          />
        ))}
        <g clipPath={`url(#${leafClip})`}>
          <path
            data-role="leaf"
            transform={`translate(${LEAF_AT.x} ${LEAF_AT.y}) rotate(${LEAF_AT.tilt})`}
            d={LEAF}
            {...tone(LEAF_GREEN)}
          />
        </g>
        <g transform={`rotate(${TILT} 512 332)`}>
          {[LENS.left, LENS.right].map((x) => (
            <rect
              key={x}
              data-role="lens"
              x={x}
              y={LENS.y}
              width={LENS.width}
              height={LENS.height}
              rx={LENS.radius}
              {...tone("#FFFFFF", monochrome ? 0.1 : 0.25)}
            />
          ))}
          <path
            data-role="ink-stroke"
            clipPath={`url(#${bridgeClip})`}
            d={BRIDGE}
            fill="none"
            stroke={monochrome ? "currentColor" : ink}
            strokeWidth={LENS.stroke}
            strokeLinecap="round"
          />
          {[LENS.left, LENS.right].map((x) => (
            <rect
              key={x}
              data-role="ink-stroke"
              x={x}
              y={LENS.y}
              width={LENS.width}
              height={LENS.height}
              rx={LENS.radius}
              fill="none"
              stroke={monochrome ? "currentColor" : ink}
              strokeWidth={LENS.stroke}
            />
          ))}
        </g>
      </g>
    </svg>
  );
}
