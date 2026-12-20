export default function Footer({ result }) {
  return (
    <footer className="footer">
      <p>
        <b>{result?.disclaimer || "Guidance based on a model forecast, not medical advice."}</b>
      </p>
      <p>
        Air-quality data: <a href="https://open-meteo.com/">Open-Meteo.com</a>,{" "}
        <a href="https://atmosphere.copernicus.eu/">Copernicus Atmosphere Monitoring Service (CAMS)</a>. Station readings:{" "}
        <a href="https://openaq.org/">OpenAQ</a>, from CPCB and other government monitors. Place search: Open-Meteo and <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>.
      </p>
    </footer>
  );
}
