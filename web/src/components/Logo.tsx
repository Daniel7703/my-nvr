import { cn } from "@/lib/utils";

type LogoProps = {
  className?: string;
};
export default function Logo({ className }: LogoProps) {
  return (
    <svg
      viewBox="0 0 64 64"
      data-testid="brand-logo"
      className={cn("fill-current text-selected", className)}
      aria-hidden="true"
    >
      <path
        d="M8 32C14 22.5 22 17 32 17C42 17 50 22.5 56 32C50 41.5 42 47 32 47C22 47 14 41.5 8 32Z M32 23a9 9 0 1 0 0 18a9 9 0 1 0 0-18Z"
        fill="currentColor"
        fillRule="evenodd"
      />
      <circle cx="32" cy="32" r="3.5" fill="currentColor" />
      <circle
        cx="32"
        cy="32"
        r="27.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="3.5"
        strokeLinecap="round"
        strokeDasharray="55.16 31.18"
        transform="rotate(-30 32 32)"
      />
    </svg>
  );
}
