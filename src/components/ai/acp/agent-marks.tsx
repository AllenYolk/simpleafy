import { useId, type ReactElement, type SVGProps } from "react";

type MarkProps = { size: number; title?: string };

const svgProps = (size: number, title?: string): SVGProps<SVGSVGElement> => ({
  width: size,
  height: size,
  "aria-hidden": title ? undefined : true,
  focusable: false,
  style: { display: "block", flexShrink: 0 },
});

function CodexMark({ size, title }: Readonly<MarkProps>) {
  const id = useId();
  const gradient = `codex-${id}`;
  return (
    <svg viewBox="2 2 20 20" xmlns="http://www.w3.org/2000/svg" role="img" aria-label={title ?? "Codex CLI"} {...svgProps(size, title)}>
      <path fill={`url(#${gradient})`} d="M9.064 3.344a4.578 4.578 0 012.285-.312c1 .115 1.891.54 2.673 1.275.01.01.024.017.037.021a.09.09 0 00.043 0 4.55 4.55 0 013.046.275l.047.022.116.057a4.581 4.581 0 012.188 2.399c.209.51.313 1.041.315 1.595a4.24 4.24 0 01-.134 1.223.123.123 0 00.03.115c.594.607.988 1.33 1.183 2.17.289 1.425-.007 2.71-.887 3.854l-.136.166a4.548 4.548 0 01-2.201 1.388.123.123 0 00-.081.076c-.191.551-.383 1.023-.74 1.494-.9 1.187-2.222 1.846-3.711 1.838-1.187-.006-2.239-.44-3.157-1.302a.107.107 0 00-.105-.024c-.388.125-.78.143-1.204.138a4.441 4.441 0 01-1.945-.466 4.544 4.544 0 01-1.61-1.335c-.152-.202-.303-.392-.414-.617a5.81 5.81 0 01-.37-.961 4.582 4.582 0 01-.014-2.298.124.124 0 00.006-.056.085.085 0 00-.027-.048 4.467 4.467 0 01-1.034-1.651 3.896 3.896 0 01-.251-1.192 5.189 5.189 0 01.141-1.6c.337-1.112.982-1.985 1.933-2.618.212-.141.413-.251.601-.33.215-.089.43-.164.646-.227a.098.098 0 00.065-.066 4.51 4.51 0 01.829-1.615 4.535 4.535 0 011.837-1.388zm3.482 10.565a.637.637 0 000 1.272h3.636a.637.637 0 100-1.272h-3.636zM8.462 9.23a.637.637 0 00-1.106.631l1.272 2.224-1.266 2.136a.636.636 0 101.095.649l1.454-2.455a.636.636 0 00.005-.64L8.462 9.23z" />
      <defs>
        <linearGradient gradientUnits="userSpaceOnUse" id={gradient} x1="12" x2="12" y1="3" y2="21">
          <stop stopColor="#B1A7FF" />
          <stop offset=".5" stopColor="#7A9DFF" />
          <stop offset="1" stopColor="#3941FF" />
        </linearGradient>
      </defs>
    </svg>
  );
}

function PiMark({ size, title }: Readonly<MarkProps>) {
  return (
    <svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" role="img" aria-label={title ?? "Pi"} {...svgProps(size, title)}>
      <rect width="24" height="24" rx="5.3" fill="#000000" />
      <g fill="#FFFFFF" transform="translate(0.922 0.922) scale(0.027693)">
        <path fillRule="evenodd" d="M165.29 165.29H517.36V400H400V517.36H282.65V634.72H165.29ZM282.65 282.65V400H400V282.65Z" />
        <path d="M517.36 400H634.72V634.72H517.36Z" />
      </g>
    </svg>
  );
}

function AntigravityMark({ size, title }: Readonly<MarkProps>) {
  return (
    <svg fill="none" viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg" role="img" aria-label={title ?? "Google Antigravity"} {...svgProps(size, title)}>
      <path fill="currentColor" d="M14.1452 14.6818C14.9937 15.3182 16.2664 14.894 15.0997 13.7273C11.5998 10.3333 12.3421 1 7.99366 1C3.64518 1 4.3876 10.3333 0.887603 13.7273C-0.385123 15 0.993664 15.3182 1.84215 14.6818C5.13002 12.4545 4.9179 8.5303 7.99366 8.5303C11.0694 8.5303 10.8573 12.4545 14.1452 14.6818Z" />
    </svg>
  );
}

export const AGENT_MARKS: Record<string, (props: MarkProps) => ReactElement> = {
  codex: CodexMark,
  pi: PiMark,
  antigravity: AntigravityMark,
};

export const AGENT_MARK_IDS = Object.keys(AGENT_MARKS);
