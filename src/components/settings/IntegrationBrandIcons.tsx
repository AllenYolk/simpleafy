import type { ReactNode } from "react";

export type BrandIconProps = Readonly<{ className?: string; size?: number }>;

export function BrandSvg({
  className,
  size,
  viewBox,
  children,
}: BrandIconProps & Readonly<{ viewBox: string; children: ReactNode }>) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      viewBox={viewBox}
      width={size}
      height={size}
      className={className}
      fill="currentColor"
    >
      {children}
    </svg>
  );
}

export function LlamaCppBrandIcon({ className, size }: BrandIconProps) {
  return (
    <BrandSvg className={className} size={size} viewBox="0 0 600 600">
      <path d="M600 392L504.249 558L504.137 557.929C487.252 584.069 458.193 600 426.864 600H120L240 392H600Z" />
      <path d="M240 392H0L199.602 46.0254C216.032 17.5463 246.411 3.25756e-05 279.29 0H466.154L240 392Z" />
    </BrandSvg>
  );
}

export function AlphaXivBrandIcon({ className }: BrandIconProps) {
  return (
    <BrandSvg className={className} viewBox="0 0 718.41 504.47">
      <polygon points="591.15 258.54 718.41 385.73 663.72 440.28 536.57 313.62 591.15 258.54" />
      <path d="M273.86.3c34.56-2.41,67.66,9.73,92.51,33.54l94.64,94.63-55.11,54.55-96.76-96.55c-16.02-12.7-37.67-12.1-53.19,1.11L54.62,288.82,0,234.23,204.76,29.57C223.12,13.31,249.27,2.02,273.86.3Z" />
      <path d="M663.79,1.29l54.62,54.58-418.11,417.9c-114.43,95.94-263.57-53.49-167.05-167.52l160.46-160.33,54.62,54.58-157.88,157.77c-33.17,40.32,18.93,91.41,58.66,57.48L663.79,1.29Z" />
    </BrandSvg>
  );
}

export function ZoteroBrandIcon({ className }: BrandIconProps) {
  return (
    <BrandSvg className={className} viewBox="0 0 24 24">
      <path d="M21.231 2.462 7.18 20.923h14.564V24H2.256v-2.462L16.308 3.076H2.975V0h18.256v2.462z" />
    </BrandSvg>
  );
}

export function OverleafBrandIcon({ className }: BrandIconProps) {
  return (
    <BrandSvg className={className} viewBox="0 0 24 24">
      <path d="M22.3515.7484C19.1109-.5101 7.365-.982 7.3452 6.0266c-3.4272 2.194-5.6967 5.768-5.6967 9.598a8.373 8.373 0 0 0 13.1225 6.898 8.373 8.373 0 0 0-1.7668-14.7194c-.6062-.2339-1.9234-.6481-2.9753-.559-1.5007.9544-3.3308 2.9155-4.1949 4.8693 2.5894-3.082 7.5046-2.425 9.1937 1.2287 1.6892 3.6538-.9944 7.8237-5.0198 7.7998a5.4995 5.4995 0 0 1-4.1949-1.9328c-1.485-1.7483-1.8678-3.6444-1.5615-5.4975 1.057-6.4947 8.759-10.1894 14.486-11.6094-1.8677.989-5.2373 2.6134-7.5948 4.3837C18.015 9.1382 19.1308 3.345 22.3515.7484z" />
    </BrandSvg>
  );
}

export function GoogleScholarBrandIcon({ className }: BrandIconProps) {
  return (
    <BrandSvg className={className} viewBox="0 0 24 24">
      <path d="M5.242 13.769L0 9.5 12 0l12 9.5-5.242 4.269C17.548 11.249 14.978 9.5 12 9.5c-2.977 0-5.548 1.748-6.758 4.269zM12 10a7 7 0 1 0 0 14 7 7 0 0 0 0-14z" />
    </BrandSvg>
  );
}
