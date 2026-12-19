const LANGUAGES = [
  ["hi", "हिंदी"],
  ["en", "English"],
];

/** Hindi or English for the spoken plan. Every copy on the page shares one choice, so `name` must be unique. */
export default function LanguagePick({ name, lang, onChange, label = "Voice language", className = "" }) {
  return (
    <div className={`segmented ${className}`} role="radiogroup" aria-label={label}>
      {LANGUAGES.map(([value, text]) => (
        <label key={value}>
          <input type="radio" name={name} value={value} checked={lang === value} onChange={() => onChange(value)} />
          <span lang={value}>{text}</span>
        </label>
      ))}
    </div>
  );
}
