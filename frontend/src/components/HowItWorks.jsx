// What happens behind "Plan my day", in order. It's a real sequence, so it's numbered.
const STEPS = [
  {
    title: "Read the forecast",
    text: "Hourly PM2.5 for your city from the Copernicus (CAMS) air-quality model, through Open-Meteo. You can type your day or say it: Amazon Transcribe writes down English or Hindi as you speak.",
  },
  {
    title: "Score every start time with fixed rules",
    text: "India's CPCB air-quality bands, with stricter limits for children, elders and anyone with asthma or a heart condition. Busy times in your notes, like school hours, are kept free.",
  },
  {
    title: "Choose and explain with Amazon Nova Pro",
    text: "An agent built with Strands Agents runs Nova Pro on Amazon Bedrock. It picks among the safe times and writes each reason. The code checks every time and number it writes, and the plan still works on rules alone if the model is busy.",
  },
  {
    title: "Say it out loud and share it",
    text: "Amazon Polly reads the plan in Hindi or English. A share link, kept for 7 days in Amazon DynamoDB, sends it to the family on WhatsApp, and Amazon SNS can email everyone the day's plan each morning. For a walk or a jog, Amazon Location Service suggests a loop near you.",
  },
];

export default function HowItWorks() {
  return (
    <section className="how" aria-labelledby="how-title">
      <h2 id="how-title">How Saaf Saans plans your day</h2>
      <ol className="how-steps">
        {STEPS.map((s) => (
          <li key={s.title}>
            <h3>{s.title}</h3>
            <p>{s.text}</p>
          </li>
        ))}
      </ol>
      <p className="note">
        Runs on AWS Lambda behind Amazon API Gateway, deployed with AWS SAM, and this page is hosted on AWS Amplify. Guidance only,
        not medical advice.
      </p>
    </section>
  );
}
