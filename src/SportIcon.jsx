// Small line icons for the sports (24×24, drawn with the current color).
const PATHS = {
  // a runner in mid-stride
  run: (
    <>
      <circle cx="14.5" cy="4" r="2" />
      <path d="M13 7.5l-2 5.5 3 3-1 5M11 13l-3 3H5M12.5 8.5L9 10l-2-1M12.5 8.5L15 11l3-1" />
    </>
  ),
  // a bicycle
  ride: (
    <>
      <circle cx="5.5" cy="16.5" r="3.5" />
      <circle cx="18.5" cy="16.5" r="3.5" />
      <path d="M5.5 16.5L9 9h6l3.5 7.5M9 9l3.5 7.5L15 9M7.5 6h3M15 9l-1-3h2" />
    </>
  ),
  // mountains with a peak
  hike: <path d="M2 20l7-12 4 6 3-4 6 10zM7.5 10.5l1.5 1.5 1.5-1.5" />,
  // a swimmer over waves
  swim: (
    <>
      <circle cx="17" cy="7" r="2" />
      <path d="M4 12l5-3.5 4 3 2-1.5M2 16.5c2 0 2-1.5 4-1.5s2 1.5 4 1.5 2-1.5 4-1.5 2 1.5 4 1.5 2-1.5 4-1.5M2 20.5c2 0 2-1.5 4-1.5s2 1.5 4 1.5 2-1.5 4-1.5 2 1.5 4 1.5 2-1.5 4-1.5" />
    </>
  ),
  // a map pin
  other: (
    <>
      <path d="M12 21s-6.5-5.5-6.5-11a6.5 6.5 0 0 1 13 0c0 5.5-6.5 11-6.5 11z" />
      <circle cx="12" cy="10" r="2.2" />
    </>
  ),
  // a globe, for "All"
  all: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3c2.5 2.5 3.8 5.5 3.8 9s-1.3 6.5-3.8 9c-2.5-2.5-3.8-5.5-3.8-9S9.5 5.5 12 3z" />
    </>
  ),
}

export default function SportIcon({ sport, size = 16 }) {
  return (
    <svg
      className="sport-icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {PATHS[sport] || PATHS.other}
    </svg>
  )
}
