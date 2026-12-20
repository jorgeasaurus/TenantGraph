export function AmbientGridBackground() {
  return (
    <div aria-hidden="true" className="network-background css-ambient-topology">
      <div className="ambient-grid-layer" />
      <div className="ambient-glow-primary" />
      <div className="ambient-glow-secondary" />
      <svg className="ambient-topology-svg" viewBox="0 0 1200 800" preserveAspectRatio="xMidYMid slice">
        <g stroke="rgba(102, 187, 255, 0.16)" strokeWidth="1" fill="none">
          <path d="M120 180 L340 260 L580 150 L860 240 L1080 140" />
          <path d="M160 580 L390 470 L620 560 L890 430 L1090 540" />
          <path d="M340 260 L390 470" />
          <path d="M580 150 L620 560" strokeDasharray="5 5" />
          <path d="M860 240 L890 430" />
        </g>
        <g fill="rgba(102, 187, 255, 0.42)">
          <circle cx="120" cy="180" r="3" />
          <circle cx="340" cy="260" r="4" />
          <circle cx="580" cy="150" r="3.5" />
          <circle cx="860" cy="240" r="4" />
          <circle cx="1080" cy="140" r="3" />
          <circle cx="160" cy="580" r="3" />
          <circle cx="390" cy="470" r="4" />
          <circle cx="620" cy="560" r="3.5" />
          <circle cx="890" cy="430" r="4" />
          <circle cx="1090" cy="540" r="3" />
        </g>
      </svg>
    </div>
  );
}
