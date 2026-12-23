export default function BrandMark() {
  return <span className="brand-mark" aria-hidden="true">
    <svg viewBox="0 0 48 48">
      <defs>
        <linearGradient id="sv-brand-gradient" x1="8" y1="5" x2="40" y2="44" gradientUnits="userSpaceOnUse">
          <stop stopColor="#D5FF9B"/>
          <stop offset=".52" stopColor="#9CF15C"/>
          <stop offset="1" stopColor="#58C83D"/>
        </linearGradient>
      </defs>
      <path d="M35.8 10.2c-3.1-3-7.2-4.5-12.1-4.5-8.2 0-14 4.6-14 11.1 0 5.5 3.9 8.4 11.8 10.3l5.1 1.2c3.1.8 4.5 1.7 4.5 3.4 0 2-2.2 3.3-5.8 3.3-4.2 0-7.9-1.7-11.2-4.8l-5.2 6.1c4 4 9.6 6.2 16.1 6.2 9.2 0 15.1-4.6 15.1-11.7 0-5.5-3.5-8.5-11.3-10.4l-5.6-1.4c-3.2-.8-4.6-1.6-4.6-3.2 0-1.8 2-2.9 5.2-2.9 3.6 0 6.8 1.2 9.8 3.6l2.2-6.3Z" fill="url(#sv-brand-gradient)"/>
      <path d="M12.4 10.2 8.9 16c-.5.9-.7 1.9-.4 2.9.8 2.7 3.5 4.7 8.1 6.2l8.1 2.4c3.1.9 4.4 1.8 4.4 3.5 0 1.1-.7 2-1.9 2.6 3.1-.3 5.5-1.8 6.4-4.1 1.1-2.9-.7-5.3-5.3-6.8l-9.7-3.1c-3.3-1.1-4.8-2.1-4.8-3.9 0-2 1.8-3.6 4.7-4.3-2.2-.6-4.3-.9-6.1-1.2Z" fill="#E5FFBF" opacity=".32"/>
    </svg>
  </span>;
}
