// What the nest holds says why a place is empty:
// "nest": nothing here, go and get something; "eggs": on its way from someone else;
// "bird": all caught up.
export type Art = "nest" | "eggs" | "bird";

type EmptyStateProps = {
  title: string;
  // h1 where the empty state is the whole page (styled as the default h3)
  heading?: "h1" | "h3";
  text?: React.ReactNode;
  art?: Art;
  compact?: boolean; // a slot inside a section (a table, a list) instead of a whole page or tab
  children?: React.ReactNode; // actions: buttons and links
  className?: string;
};

// A secondary action beside an empty state's button
export const emptyLink = "text-base font-medium tracking-wide text-lms-purple-600 underline-offset-4 hover:underline";

// The dashed outline marks a slot that will be filled: the same frame, large or small, everywhere.
const EmptyState = ({ title, heading: Heading = "h3", text, art, compact = false, children, className = "" }: EmptyStateProps) => (
  <section
    className={`flex w-full rounded-2xl border-2 border-dashed border-lms-purple-500/25 bg-white/40 ${
      compact ? "items-center gap-5 px-5 py-4 text-left" : "flex-col items-center gap-6 px-6 py-12 text-center"
    } ${className}`}
  >
    {art && <NestArt art={art} width={compact ? 76 : 168} />}
    <div className={`flex min-w-0 flex-col ${compact ? "gap-1" : "max-w-md items-center gap-2"}`}>
      {compact ? <p className="label-bold">{title}</p> : <Heading className={Heading === "h1" ? "text-lg sm:text-xl" : undefined}>{title}</Heading>}
      {text && <p className={`font-inter tracking-wide text-lms-black-200 ${compact ? "text-sm" : "text-base"}`}>{text}</p>}
      {children && (
        <div className={`flex flex-wrap items-center gap-x-6 gap-y-3 ${compact ? "pt-2" : "justify-center pt-4"}`}>{children}</div>
      )}
    </div>
  </section>
);

export default EmptyState;

const LINE = { stroke: "var(--purple-600)", strokeWidth: 2 };
const EGG = "M0 -20 C9 -20 15 -6 15 5 C15 14 8 20 0 20 C-8 20 -15 14 -15 5 C-15 -6 -9 -20 0 -20Z";
// How much blank sky to crop above each drawing
const TOP: Record<Art, number> = { nest: 22, eggs: 12, bird: 0 };

export const NestArt = ({ art, width = 168 }: { art: Art; width?: number }) => (
  <svg viewBox={`0 ${TOP[art]} 160 ${110 - TOP[art]}`} width={width} aria-hidden="true" fill="none" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">
    <Nest>{art === "eggs" ? <Eggs /> : art === "bird" ? <Bird /> : null}</Nest>
  </svg>
);

// The children sit in the nest: drawn over its back rim and behind its front wall.
const Nest = ({ children }: { children: React.ReactNode }) => (
  <>
    <ellipse cx="80" cy="100" rx="56" ry="5" fill="var(--purple-500)" opacity="0.12" />
    <ellipse cx="80" cy="50" rx="60" ry="14" fill="#c9cee6" />
    <ellipse cx="80" cy="53" rx="46" ry="8" fill="#b3b9dc" />
    <path d="M20 50 A60 14 0 0 1 140 50" {...LINE} />
    {children}
    <path d="M20 50 A60 14 0 0 0 140 50 Q136 94 80 94 Q24 94 20 50Z" fill="#dfe3f2" />
    <g stroke="var(--purple-500)" strokeWidth="2" opacity="0.55">
      <path d="M26 68 Q 80 90 134 68" />
      <path d="M36 80 Q 80 96 124 80" />
    </g>
    <g stroke="var(--black-200)" strokeWidth="2" opacity="0.45">
      <path d="M32 64 L 48 84" />
      <path d="M62 70 L 72 92" />
      <path d="M100 70 L 92 92" />
      <path d="M128 64 L 112 84" />
    </g>
    <path d="M20 50 A60 14 0 0 0 140 50" {...LINE} />
    <g stroke="var(--black-200)" strokeWidth="2">
      <path d="M21 46 L 8 39" />
      <path d="M139 47 L 152 41" />
      <path d="M130 72 L 146 78" />
    </g>
  </>
);

const Eggs = () => (
  <>
    <g fill="#fff" {...LINE}>
      <path d={EGG} transform="translate(55 53) rotate(-14)" />
      <path d={EGG} transform="translate(106 53) rotate(12)" />
      <path d={EGG} transform="translate(81 56) scale(1.08)" />
    </g>
    <g fill="#b3b9dc">
      <circle cx="76" cy="46" r="1.7" />
      <circle cx="86" cy="52" r="1.7" />
      <circle cx="79" cy="58" r="1.4" />
    </g>
  </>
);

// Asleep on the nest
const Bird = () => (
  <>
    <path d="M56 48 Q38 36 27 17 Q48 21 66 35Z" fill="var(--purple-600)" />
    <ellipse cx="80" cy="50" rx="33" ry="25" fill="var(--purple-500)" />
    <circle cx="103" cy="25" r="14" fill="var(--purple-500)" />
    <path d="M115 19 L129 25 L115 30Z" fill="#f0b45a" stroke="#f0b45a" strokeWidth="1.5" />
    <path d="M100 23 q4 3.5 8 0" stroke="var(--black-600)" strokeWidth="2" />
    <path d="M58 48 Q76 32 98 46 Q82 64 58 48Z" fill="var(--purple-600)" />
  </>
);
