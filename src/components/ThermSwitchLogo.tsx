interface ThermSwitchLogoProps {
  className?: string;
}

export function ThermSwitchLogo({ className = 'h-7 w-7' }: ThermSwitchLogoProps) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={className}
    >
      <rect x="1.5" y="1.5" width="29" height="29" rx="7.5" fill="#111827" stroke="#2563EB" strokeWidth="1.5" />
      {/* Precision twin thermal arc blades */}
      <path
        d="M9.5 19.5C9.5 13.7 13.5 9.5 19 9.5H22.5V12.75H19C15.2 12.75 12.75 15.3 12.75 19.5V22.5H9.5V19.5Z"
        fill="#3B82F6"
      />
      <path
        d="M22.5 15.5V19.2C22.5 21.05 21.05 22.5 19.2 22.5H15.5V19.5H18.8C19.2 19.5 19.5 19.2 19.5 18.8V15.5H22.5Z"
        fill="#93C5FD"
      />
      {/* Crisp central thermal core node */}
      <circle cx="16.2" cy="16.2" r="2.2" fill="#F8FAFC" />
    </svg>
  );
}
