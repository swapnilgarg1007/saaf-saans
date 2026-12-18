export default function Footer({ result }) {
  return (
    <footer className="footer">
      <p>
        <b>{result?.disclaimer || "Guidance based on a model forecast, not medical advice."}</b>
      </p>
      <p>
        Air-quality data: <a href="https://open-meteo.com/">Open-Meteo.com</a>,{" "}
        <a href="https://atmosphere.copernicus.eu/">Copernicus Atmosphere Monitoring Service (CAMS)</a>
      </p>
      {result && <p>Source: {result.source}</p>}
      <p>Built on AWS: Bedrock (Nova Lite), Strands Agents, Lambda, API Gateway, DynamoDB, Amplify</p>
    </footer>
  );
}
