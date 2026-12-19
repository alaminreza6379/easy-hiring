export function BrandMark({ className = 'w-6 h-6', dark = false }: { className?: string; dark?: boolean }) {
  const primary = dark ? '#FFFFFF' : '#101828';
  const accent = '#4169E1';
  const teal = '#14B8A6';
  return (
    <svg
      viewBox="0 0 28 28"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <rect x="2" y="2" width="24" height="24" rx="6" fill={primary} />
      <rect x="7" y="9" width="9" height="2.4" rx="1.2" fill="#FFFFFF" />
      <rect x="7" y="13.2" width="14" height="2.4" rx="1.2" fill={accent} />
      <rect x="7" y="17.4" width="11" height="2.4" rx="1.2" fill={teal} />
    </svg>
  );
}
