import "./PremiumXField.css";

/** Premium Light X-Field: decorative only, token-based, no analytics or WebGL. */
export function PremiumXField({ className = "" }: { className?: string }) {
  return <div className={`premium-xfield ${className}`} aria-hidden="true" />;
}
