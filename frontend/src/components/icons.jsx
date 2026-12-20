const stroke = { fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round" };

export function PinIcon() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" {...stroke}>
      <path d="M12 21s-6.500-5.800-6.500-11a6.500 6.500 0 0 1 13 0c0 5.200-6.500 11-6.500 11z" />
      <circle cx="12" cy="10" r="2.300" />
    </svg>
  );
}

const PATHS = {
  healthy_adult: (
    <>
      <circle cx="12" cy="5" r="2.6" />
      <path d="M12 8.500v6.500M7.500 11.500 12 9.500l4.500 2M12 15l-3 6M12 15l3 6" />
    </>
  ),
  child: (
    <>
      <circle cx="11" cy="9.500" r="2.800" />
      <path d="M11 12.500v4.500M7.500 15l3.500-1.500 3.500 1.500M11 17l-2 4M11 17l2 4" />
    </>
  ),
  elder: (
    <>
      <circle cx="10" cy="5" r="2.600" />
      <path d="M10 8.500 9 15l-2 6M9 15l3.500 2.500.500 3.500M9.800 10.500l5.700 2.500M17.500 21v-8a1.800 1.800 0 0 0-3.500-.500" />
    </>
  ),
  pregnant: (
    <>
      <circle cx="11" cy="5" r="2.6" />
      <path d="M10.5 8.500v6.500M10.500 9.500c3 .5 5 2 5 4s-2 2.500-5 2.500M10.500 15l-1.500 6M10.500 16l3 5" />
    </>
  ),
  asthma_heart: <path d="M12 20s-8-4.600-8-10.500A4.300 4.300 0 0 1 12 7.300a4.300 4.300 0 0 1 8 2.200C20 15.400 12 20 12 20zM4.500 12H9l1.500-2.500 2.500 5 1.500-2.500h5" />,
};

export function PersonIcon({ type, size = 22 }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" {...stroke}>
      {PATHS[type]}
    </svg>
  );
}

export function Logo() {
  return (
    <svg viewBox="0 0 40 34" width="46" height="39" aria-hidden="true">
      <path d="M9 18a11 11 0 0 1 22 0z" fill="currentColor" />
      <path d="M3 23h25a3.200 3.200 0 1 1 3.200 3.200M3 29h16" {...stroke} strokeWidth="2.600" />
    </svg>
  );
}

export function SpeakerIcon({ playing = false, size = 20 }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" {...stroke}>
      <path d="M4 9.500h3.500L12 5.500v13l-4.500-4H4z" fill="currentColor" stroke="none" />
      {playing ? <path d="M16 9v6M19.500 7v10" /> : <path d="M15.500 9a4 4 0 0 1 0 6M18.500 6.500a7.500 7.500 0 0 1 0 11" />}
    </svg>
  );
}

export function MicIcon({ size = 20 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7" />
    </svg>
  );
}

const small = { viewBox: "0 0 24 24", width: 18, height: 18, "aria-hidden": true, ...stroke };

export const ChevronIcon = () => <svg {...small} className="chevron"><path d="m6 9.500 6 6 6-6" /></svg>;
export const CheckIcon = () => <svg {...small} className="check" strokeWidth="2.600"><path d="m5 12.500 4.500 4.500L19 7.500" /></svg>;
export const CloseIcon = () => <svg {...small}><path d="M6 6l12 12M18 6 6 18" /></svg>;
export const PlusIcon = () => <svg {...small}><path d="M12 5v14M5 12h14" /></svg>;
export const TargetIcon = () => <svg {...small} width={20} height={20}><circle cx="12" cy="12" r="6" /><path d="M12 2.500V6M12 18v3.500M2.500 12H6M18 12h3.500" /></svg>;

const KIND_PATHS = {
  sport: <><circle cx="12" cy="12" r="8.500" /><path d="M6 6.200c3 3 3 8.600 0 11.600M18 6.200c-3 3-3 8.600 0 11.600" /></>,
  exercise: PATHS.healthy_adult,
  commute: <><circle cx="6" cy="16" r="3.800" /><circle cx="18" cy="16" r="3.800" /><path d="M6 16l3.500-7h6L18 16M9.500 9l3.500 7 2.500-7M8 9h3M15.500 9 15 6.500h2" /></>,
  other: <><rect x="4" y="5.500" width="16" height="14.500" rx="2.500" /><path d="M4 10.500h16M8.500 3.500v4M15.500 3.500v4" /></>,
};
export const KindIcon = ({ kind }) => <svg {...small} width={22} height={22}>{KIND_PATHS[kind] || KIND_PATHS.other}</svg>;

export function SearchIcon() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
      <circle cx="10.5" cy="10.5" r="6.5" fill="none" stroke="currentColor" strokeWidth="2" />
      <path d="m15.5 15.5 5 5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}
